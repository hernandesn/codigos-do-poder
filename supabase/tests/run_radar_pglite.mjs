// Somente banco WASM descartável. PGLITE_PATH aponta para pacote já instalado na box.
// Não lê DSN, não abre rede e não aplica nada em produção.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const migrationUrl = new URL('../migrations/015_radar_telegram.sql', import.meta.url)
const migration = await readFile(migrationUrl, 'utf8')
const semComentario = migration
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/--[^\n]*/g, '')
assert.doesNotMatch(semComentario, /CREATE\s+OR\s+REPLACE/i)
assert.doesNotMatch(semComentario, /\bDROP\b/i)
assert.doesNotMatch(semComentario, /\bTRUNCATE\b/i)
const alters = [...semComentario.matchAll(/\bALTER\b[^;]*/gi)].map((m) => m[0].trim())
assert.deepEqual(alters.map((a) => a.replace(/\s+/g, ' ')).sort(), [
  'ALTER TABLE chat_private.radar_assinantes ENABLE ROW LEVEL SECURITY',
  'ALTER TABLE chat_private.radar_diario ENABLE ROW LEVEL SECURITY',
  'ALTER TABLE chat_private.radar_envios ENABLE ROW LEVEL SECURITY',
].sort())
for (const nome of ['telegram_links', 'telegram_issue_code', 'chat_context', 'credit_balances']) {
  assert.equal(semComentario.includes(`ALTER TABLE chat_private.${nome}`), false, nome)
  assert.equal(semComentario.includes(`DROP FUNCTION chat_private.${nome}`), false, nome)
}

const { PGlite } = await import(process.env.PGLITE_PATH ? pathToFileURL(process.env.PGLITE_PATH).href : '@electric-sql/pglite')
const db = new PGlite()
try {
  await db.exec('CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY)')
  for (const role of ['atlas_reader', 'chat_writer', 'chat_fn', 'anon', 'authenticated', 'service_role']) {
    await db.exec(`CREATE ROLE ${role} NOLOGIN`)
  }
  // 006, 011 e 014 não estão neste repositório. 014 existe só em produção.
  const files = [
    '001_initial_knowledge_graph.sql',
    '002_chat_context.sql',
    '003_endurecer_acesso.sql',
    '004_chat_funcao.sql',
    '005_chat_context_texto_livre.sql',
    '007_chat_unlimited_users.sql',
    '008_chat_context_temas.sql',
    '009_chat_context_genericos.sql',
    '010_chat_rate_touch_no_overflow.sql',
    '012_limites_ip_contas_novas.sql',
    '013_telegram_vinculo.sql',
    '015_radar_telegram.sql',
  ]
  for (const file of files) {
    const sql = (await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8')).replace(/^\\gexec\s*$/m, ';')
    await db.exec(sql)
  }
  await db.exec(await readFile(new URL('015_radar_telegram_test.sql', import.meta.url), 'utf8'))

  const tables = ['radar_assinantes', 'radar_diario', 'radar_envios']
  for (const table of tables) {
    const { rows } = await db.query(`SELECT relrowsecurity FROM pg_class WHERE oid='chat_private.${table}'::regclass`)
    assert.equal(rows[0].relrowsecurity, true)
    for (const role of ['anon', 'authenticated', 'chat_fn', 'chat_writer']) {
      const priv = await db.query(`SELECT has_table_privilege('${role}','chat_private.${table}','SELECT,INSERT,UPDATE,DELETE') AS allowed`)
      assert.equal(priv.rows[0].allowed, false, `${role}/${table}`)
    }
  }
  const { rows: functions } = await db.query("SELECT p.oid::regprocedure::text AS signature, prosecdef, proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='chat_private' AND p.proname LIKE 'radar_%' ORDER BY 1")
  assert.equal(functions.length, 10)
  for (const fn of functions) {
    assert.equal(fn.prosecdef, true, fn.signature)
    assert.deepEqual(fn.proconfig, ['search_path=pg_catalog, chat_private'], fn.signature)
    for (const role of ['anon', 'authenticated', 'chat_writer', 'chat_fn']) {
      const { rows } = await db.query("SELECT has_function_privilege($1,$2,'EXECUTE') AS allowed", [role, fn.signature])
      assert.equal(rows[0].allowed, role === 'chat_fn', `${role}/${fn.signature}`)
    }
  }
  await db.exec('SET ROLE chat_fn')
  const { rows } = await db.query("SELECT chat_private.radar_subscribe(4242, 4242) AS ok")
  assert.equal(rows[0].ok, true)
  await db.exec('RESET ROLE')
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`SET ROLE ${role}`)
    await assert.rejects(db.query('SELECT * FROM chat_private.radar_diario'), /permission denied/)
    await assert.rejects(db.query('SELECT chat_private.radar_get(DATE \'2026-12-08\')'), /permission denied/)
    await db.exec('RESET ROLE')
  }
  console.log('PASS Radar SQL: RLS, ACL, subscribe/unsubscribe, store (4 estados), claim, allowlist e recusa')
} finally {
  await db.close()
}
