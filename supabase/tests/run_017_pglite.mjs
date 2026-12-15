// Teste PGlite (banco WASM descartável) para a migration 017_chat_context_casos_completos.sql.
// Aplica 001..009 + carga ../data/006_sync_publicado.sql (env ATLAS_SYNC_SQL),
// captura payloads da 009, aplica 016 e confere:
//   - mesmos grants/SECURITY/search_path/statement_timeout e assinatura;
//   - casos retornam atores, beneficiarios, decisao_pretendida, resultado,
//     documentos_faltantes, explicacoes_concorrentes e limites;
//   - todo o resto do payload (raizes, entidades, relacoes, fontes,
//     ligacoes_entre_raizes, limites e os 6 campos antigos de casos) é idêntico ao da 009.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const migration016Url = new URL('../migrations/017_chat_context_casos_completos.sql', import.meta.url)
const migration016 = await readFile(migration016Url, 'utf8')
const semComentario = migration016
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/--[^\n]*/g, '')

assert.match(semComentario, /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.chat_context\s*\(/i)
assert.doesNotMatch(semComentario, /\bDROP\b/i)
assert.doesNotMatch(semComentario, /\bTRUNCATE\b/i)
assert.doesNotMatch(semComentario, /\bALTER\s+TABLE\b/i)
assert.match(semComentario, /SECURITY\s+INVOKER/i)
assert.match(semComentario, /SET\s+search_path\s*=\s*public/i)

const syncSqlPath = process.env.ATLAS_SYNC_SQL
  ? resolve(process.env.ATLAS_SYNC_SQL)
  : resolve(new URL('../../../data/006_sync_publicado.sql', import.meta.url).pathname)

const { PGlite } = await import(
  process.env.PGLITE_PATH ? pathToFileURL(process.env.PGLITE_PATH).href : '@electric-sql/pglite'
)

const db = new PGlite()
try {
  await db.exec('CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY)')
  for (const role of ['atlas_reader', 'chat_writer', 'chat_fn', 'anon', 'authenticated', 'service_role']) {
    await db.exec(`CREATE ROLE ${role} NOLOGIN`)
  }

  const baseMigrations = [
    '001_initial_knowledge_graph.sql',
    '002_chat_context.sql',
    '003_endurecer_acesso.sql',
    '004_chat_funcao.sql',
    '005_chat_context_texto_livre.sql',
    '007_chat_unlimited_users.sql',
    '008_chat_context_temas.sql',
    '009_chat_context_genericos.sql',
  ]
  for (const file of baseMigrations) {
    const sql = (await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8')).replace(/^\\gexec\s*$/m, ';')
    await db.exec(sql)
  }

  // Carrega a base publicada 2.2 (006_sync_publicado.sql).
  const syncSql = await readFile(syncSqlPath, 'utf8')
  await db.exec(syncSql)

  // Verifica contagens oficiais da carga.
  const counts = await db.query(`
    SELECT
      (SELECT count(*)::int FROM sources) AS sources,
      (SELECT count(*)::int FROM entities) AS entities,
      (SELECT count(*)::int FROM investigation_cases) AS cases,
      (SELECT count(*)::int FROM relationships) AS relationships,
      (SELECT count(*)::int FROM evidence) AS evidence
  `)
  assert.equal(counts.rows[0].sources, 997, 'sources=997')
  assert.equal(counts.rows[0].entities, 1833, 'entities=1833')
  assert.equal(counts.rows[0].cases, 49, 'cases=49')
  assert.equal(counts.rows[0].relationships, 2744, 'relationships=2744')
  assert.equal(counts.rows[0].evidence, 4269, 'evidence=4269')

  // O script 006_sync_publicado.sql preenche relationships.case_id e investigation_cases.map_entity_id,
  // mas não as tabelas associativas preenchidas pelo importador completo. Derivamos as associações
  // diretamente das linhas carregadas para exercitar o retorno de casos em 009 vs 016.
  await db.exec(`
    INSERT INTO investigation_case_entities (case_id, entity_id)
    SELECT case_id, map_entity_id
    FROM investigation_cases
    WHERE map_entity_id IS NOT NULL
    ON CONFLICT DO NOTHING;

    INSERT INTO investigation_case_relationships (case_id, relationship_id)
    SELECT case_id, relationship_id
    FROM relationships
    WHERE case_id IS NOT NULL
    ON CONFLICT DO NOTHING;
  `)

  // Descobre consultas reais que retornam casos e consultas sem casos.
  const queries = [
    { label: 'explicit_rcm', ids: ['rcm'], q: null },
    { label: 'explicit_rockefeller', ids: ['rockefeller'], q: null },
    { label: 'explicit_soros_fraga', ids: ['arminio_fraga', 'sfm'], q: null },
    { label: 'text_rockefeller_golpe64', ids: [], q: 'rockefeller golpe 1964' },
    { label: 'text_generico_vida', ids: [], q: 'qual o sentido da vida' },
  ]

  // Captura metadados e resultados da 009.
  const meta009 = await db.query(`
    SELECT p.oid::regprocedure::text AS sig, p.prosecdef, p.proconfig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'chat_context'
  `)
  assert.equal(meta009.rows.length, 1)

  const before = new Map()
  for (const item of queries) {
    const { rows } = await db.query(
      'SELECT public.chat_context($1::text[], $2::text, 60, 40) AS ctx',
      [item.ids, item.q],
    )
    before.set(item.label, rows[0].ctx)
  }

  // Aplica a migration 016.
  await db.exec(migration016)

  // Verifica metadados da função e ACL preservados exatamente iguais à 009.
  const meta016 = await db.query(`
    SELECT p.oid::regprocedure::text AS sig, p.prosecdef, p.proconfig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'chat_context'
  `)
  assert.deepEqual(meta016.rows, meta009.rows, 'assinatura, SECURITY INVOKER e SET config idênticos à 009')
  assert.equal(meta016.rows[0].prosecdef, false, 'SECURITY INVOKER')

  const sig = meta016.rows[0].sig
  for (const [role, expected] of [
    ['anon', false],
    ['authenticated', false],
    ['atlas_reader', true],
    ['chat_fn', true],
    ['service_role', true],
  ]) {
    const { rows } = await db.query(
      "SELECT has_function_privilege($1, $2, 'EXECUTE') AS allowed",
      [role, sig],
    )
    assert.equal(rows[0].allowed, expected, `grant EXECUTE para ${role}`)
  }

  const migRow = await db.query("SELECT version FROM schema_migrations WHERE version = '017'")
  assert.equal(migRow.rows.length, 1, 'schema_migrations registra 016')

  // Compara 009 vs 016 em todas as consultas.
  let totalCasesChecked = 0
  for (const item of queries) {
    const { rows } = await db.query(
      'SELECT public.chat_context($1::text[], $2::text, 60, 40) AS ctx',
      [item.ids, item.q],
    )
    const ctx009 = before.get(item.label)
    const ctx016 = rows[0].ctx

    for (const key of ['raizes', 'entidades', 'relacoes', 'fontes', 'ligacoes_entre_raizes', 'limites']) {
      assert.deepEqual(ctx016[key], ctx009[key], `${item.label}.${key} deve ser idêntico à 009`)
    }
    assert.equal(ctx016.casos.length, ctx009.casos.length, `${item.label}: mesma quantidade de casos`)

    for (let i = 0; i < ctx016.casos.length; i++) {
      const c009 = ctx009.casos[i]
      const c016 = ctx016.casos[i]
      for (const baseField of ['id', 'titulo', 'periodo', 'esfera', 'mecanismo', 'conclusao']) {
        assert.deepEqual(c016[baseField], c009[baseField], `${item.label}.casos[${i}].${baseField}`)
      }
      for (const newField of [
        'atores',
        'beneficiarios',
        'decisao_pretendida',
        'resultado',
        'documentos_faltantes',
        'explicacoes_concorrentes',
        'limites',
      ]) {
        assert.ok(newField in c016, `${item.label}.casos[${i}] tem ${newField}`)
        assert.ok(!(newField in c009), `009 não tinha ${newField}`)
      }
      assert.ok(Array.isArray(c016.atores) && c016.atores.length > 0, `${c016.id}.atores preenchido`)
      assert.ok(Array.isArray(c016.beneficiarios) && c016.beneficiarios.length > 0, `${c016.id}.beneficiarios preenchido`)
      assert.equal(typeof c016.decisao_pretendida, 'string', `${c016.id}.decisao_pretendida string`)
      assert.ok(c016.decisao_pretendida.length > 0, `${c016.id}.decisao_pretendida não vazio`)
      assert.equal(typeof c016.resultado, 'string', `${c016.id}.resultado string`)
      assert.ok(c016.resultado.length > 0, `${c016.id}.resultado não vazio`)
      assert.ok(Array.isArray(c016.documentos_faltantes) && c016.documentos_faltantes.length > 0, `${c016.id}.documentos_faltantes preenchido`)
      assert.ok(Array.isArray(c016.explicacoes_concorrentes) && c016.explicacoes_concorrentes.length > 0, `${c016.id}.explicacoes_concorrentes preenchido`)
      assert.ok(Array.isArray(c016.limites) && c016.limites.length > 0, `${c016.id}.limites preenchido`)
      totalCasesChecked += 1
    }
  }

  assert.ok(totalCasesChecked >= 3, `esperava verificar >=3 casos reais, verificou ${totalCasesChecked}`)
  assert.equal(before.get('text_generico_vida').raizes.length, 0, 'LAT-FORA vida continua vazio')

  // Exercita execução como chat_fn (herda atlas_reader) e recusa como anon/authenticated.
  await db.exec('SET ROLE chat_fn')
  const fnRes = await db.query("SELECT public.chat_context(ARRAY['rcm']::text[], NULL, 60, 40) AS ctx")
  assert.ok(fnRes.rows[0].ctx.casos.length > 0, 'chat_fn executa chat_context e recebe casos completos')
  await db.exec('RESET ROLE')
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`SET ROLE ${role}`)
    await assert.rejects(
      db.query("SELECT public.chat_context(ARRAY['rcm']::text[], NULL, 60, 40)"),
      /permission denied/,
      `${role} bloqueado em chat_context`,
    )
    await db.exec('RESET ROLE')
  }

  console.log(`PASS 016 PGlite: ${totalCasesChecked} casos completos verificados; 009 vs 016 idênticos no resto do payload; ACL/SECURITY intactos`)
} finally {
  await db.close()
}
