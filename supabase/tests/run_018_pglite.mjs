// Somente banco WASM descartável. Não lê DSN, não abre rede e não aplica em produção.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const sql018 = await readFile(new URL('../migrations/018_narrativa_hipoteses.sql', import.meta.url), 'utf8')
const semComentario = sql018.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '')
assert.doesNotMatch(semComentario, /\bDROP\b/i)
assert.doesNotMatch(semComentario, /\bTRUNCATE\b/i)
assert.match(semComentario, /ENABLE ROW LEVEL SECURITY/i)
assert.match(semComentario, /SECURITY DEFINER/i)
assert.match(semComentario, /search_path\s*=\s*pg_catalog,\s*chat_private/i)
assert.match(semComentario, /GRANT EXECUTE ON FUNCTION %s TO chat_fn/i)

const { PGlite } = await import(process.env.PGLITE_PATH ? pathToFileURL(process.env.PGLITE_PATH).href : '@electric-sql/pglite')
const db = new PGlite()
try {
  await db.exec('CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY)')
  for (const role of ['atlas_reader', 'chat_writer', 'chat_fn', 'anon', 'authenticated', 'service_role']) {
    await db.exec(`CREATE ROLE ${role} NOLOGIN`)
  }
  const files = [
    '001_initial_knowledge_graph.sql',
    '002_chat_context.sql',
    '003_endurecer_acesso.sql',
    '004_chat_funcao.sql',
    '018_narrativa_hipoteses.sql',
  ]
  for (const file of files) {
    const sql = (await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8')).replace(/^\\gexec\s*$/gm, ';')
    await db.exec(sql)
  }

  const tabelas = [
    'news_items',
    'news_entity_links',
    'narrative_claims',
    'hypotheses',
    'hypothesis_evidence',
    'relationship_candidates',
    'actor_positions',
    'narrative_runs',
    'script_scenes',
  ]
  for (const table of tabelas) {
    const rls = await db.query(`SELECT relrowsecurity FROM pg_class WHERE oid = 'chat_private.${table}'::regclass`)
    assert.equal(rls.rows[0].relrowsecurity, true, table)
    for (const role of ['anon', 'authenticated', 'chat_fn', 'chat_writer']) {
      const priv = await db.query(
        `SELECT has_table_privilege('${role}', 'chat_private.${table}', 'SELECT,INSERT,UPDATE,DELETE') AS allowed`,
      )
      assert.equal(priv.rows[0].allowed, false, `${role}/${table}`)
    }
  }

  const funcoes = await db.query(`
    SELECT p.oid::regprocedure::text AS signature, p.prosecdef, p.proconfig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'chat_private'
      AND p.proname IN (
        'hypothesis_get',
        'hypothesis_save',
        'narrative_run_save',
        'news_item_save',
        'relationship_candidate_save',
        'actor_position_save'
      )
  `)
  assert.equal(funcoes.rows.length, 6)
  for (const fn of funcoes.rows) {
    assert.equal(fn.prosecdef, true, fn.signature)
    assert.deepEqual(fn.proconfig, ['search_path=pg_catalog, chat_private'], fn.signature)
    for (const role of ['anon', 'authenticated', 'chat_writer', 'chat_fn']) {
      const priv = await db.query(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS allowed`, [role, fn.signature])
      assert.equal(priv.rows[0].allowed, role === 'chat_fn', `${role}/${fn.signature}`)
    }
  }

  const mig = await db.query("SELECT version FROM public.schema_migrations WHERE version = '018'")
  assert.equal(mig.rows.length, 1)

  await db.exec('SET ROLE chat_fn')
  await assert.rejects(db.query('SELECT * FROM chat_private.hypotheses'), /permission denied/)
  await assert.rejects(
    db.query(`SELECT chat_private.hypothesis_save('{}'::jsonb)`),
    /hypothesis_save_invalido/,
  )
  const salvo = await db.query(
    `SELECT chat_private.hypothesis_save($1::jsonb) AS h`,
    [JSON.stringify({
      tese: 'O assento muda a disputa.',
      rotulo: 'HIPÓTESE:',
      mecanismo: 'Cargo e cadeira alteram a correlação.',
      previsao: 'O documento do conselho continua citando o cargo.',
      condicao_refutacao: 'O documento não traz o cargo.',
      confianca: 'baixa',
      estado: 'aberta',
      ancoras: [{ elo_id: 'BR26_B01', fonte_ids: ['BP10'], natureza: 'apoio' }],
    })],
  )
  const bruto = salvo.rows[0].h
  const hipotese = typeof bruto === 'string' ? JSON.parse(bruto) : bruto
  assert.equal(hipotese.rotulo, 'HIPÓTESE:')
  assert.equal(hipotese.estado, 'aberta')
  assert.equal(hipotese.ancoras.length, 1)
  assert.equal(hipotese.ancoras[0].elo_id, 'BR26_B01')
  assert.deepEqual(hipotese.ancoras[0].fonte_ids, ['BP10'])

  const comClaim = await db.query(
    `SELECT chat_private.hypothesis_save($1::jsonb) AS h`,
    [JSON.stringify({
      tese: 'O convite não é posse.',
      rotulo: 'HIPÓTESE:',
      mecanismo: 'Anúncio de pasta não coloca o nome no cargo.',
      previsao: 'A nota segue como convite.',
      condicao_refutacao: 'Sai decreto de posse.',
      ancoras: [{
        enunciado: 'Convite aceito para a pasta, sem decreto.',
        elo_id: 'RL11',
        fonte_ids: ['RLBR-F03'],
        natureza: 'apoio',
      }],
    })],
  )
  const claimBruto = comClaim.rows[0].h
  const comEnunciado = typeof claimBruto === 'string' ? JSON.parse(claimBruto) : claimBruto
  assert.ok(comEnunciado.ancoras[0].claim_id)
  assert.equal(comEnunciado.ancoras[0].enunciado, 'Convite aceito para a pasta, sem decreto.')

  const lido = await db.query(`SELECT chat_private.hypothesis_get($1::uuid) AS h`, [hipotese.id])
  const deNovo = typeof lido.rows[0].h === 'string' ? JSON.parse(lido.rows[0].h) : lido.rows[0].h
  assert.equal(deNovo.id, hipotese.id)

  const runId = await db.query(
    `SELECT chat_private.narrative_run_save($1::jsonb) AS id`,
    [JSON.stringify({
      pauta: 'disputa na corte',
      modelo: 'avancado',
      tese: 'O assento muda a disputa.',
      cenas: [{ ordem: 1, bloco: 'gancho', fala: 'A disputa abre pelo assento.' }],
    })],
  )
  assert.match(String(runId.rows[0].id), /^[0-9a-f-]{36}$/i)
  const newsId = await db.query(
    `SELECT chat_private.news_item_save($1::jsonb) AS id`,
    [JSON.stringify({ titulo: 'Nota de bastidor', veiculo: 'base' })],
  )
  assert.ok(newsId.rows[0].id)
  const candId = await db.query(
    `SELECT chat_private.relationship_candidate_save($1::jsonb) AS id`,
    [JSON.stringify({ origem: 'a', destino: 'b', afirmacao: 'Rascunho de elo, ainda sem publicação.' })],
  )
  assert.ok(candId.rows[0].id)
  const posId = await db.query(
    `SELECT chat_private.actor_position_save($1::jsonb) AS id`,
    [JSON.stringify({ ator: 'a', assunto: 'corte', posicao: 'pressiona' })],
  )
  assert.ok(posId.rows[0].id)
  await db.exec('RESET ROLE')

  for (const role of ['anon', 'authenticated']) {
    await db.exec(`SET ROLE ${role}`)
    await assert.rejects(db.query('SELECT * FROM chat_private.hypotheses'), /permission denied/)
    await assert.rejects(
      db.query(`SELECT chat_private.hypothesis_get('${hipotese.id}'::uuid)`),
      /permission denied/,
    )
    await db.exec('RESET ROLE')
  }
  console.log('PASS 018 narrativa: RLS, ACL, hipótese com âncora e claim')
} finally {
  await db.close()
}
