// Somente banco WASM descartável. Não lê DSN, não abre rede e não aplica em produção.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const sql019 = await readFile(new URL('../migrations/019_chat_lease_por_usuario.sql', import.meta.url), 'utf8')
const semComentario = sql019.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '')
assert.doesNotMatch(semComentario, /\bDROP\b/i)
assert.doesNotMatch(semComentario, /\bTRUNCATE\b/i)
assert.match(semComentario, /ENABLE ROW LEVEL SECURITY/i)
assert.match(semComentario, /SECURITY DEFINER/i)
assert.match(semComentario, /search_path\s*=\s*pg_catalog,\s*chat_private/i)
assert.match(semComentario, /GRANT EXECUTE ON FUNCTION %s TO chat_fn/i)
assert.match(sql019, /paid_lease_usuario/)
assert.doesNotMatch(semComentario, /paid_lease\s/)

const { PGlite } = await import(process.env.PGLITE_PATH ? pathToFileURL(process.env.PGLITE_PATH).href : '@electric-sql/pglite')
const db = new PGlite()
const u = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const p = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`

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
    '019_chat_lease_por_usuario.sql',
  ]
  for (const file of files) {
    const sql = (await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8')).replace(/^\\gexec\s*$/gm, ';')
    await db.exec(sql)
  }

  const antiga = await db.query(`SELECT to_regclass('chat_private.paid_lease') AS nome`)
  assert.equal(antiga.rows[0].nome, 'chat_private.paid_lease')
  const nova = await db.query(`SELECT relrowsecurity FROM pg_class WHERE oid = 'chat_private.paid_lease_usuario'::regclass`)
  assert.equal(nova.rows[0].relrowsecurity, true)
  for (const role of ['anon', 'authenticated', 'chat_fn', 'chat_writer']) {
    const priv = await db.query(
      `SELECT has_table_privilege('${role}', 'chat_private.paid_lease_usuario', 'SELECT,INSERT,UPDATE,DELETE') AS allowed`,
    )
    assert.equal(priv.rows[0].allowed, false, role)
  }

  const funcoes = await db.query(`
    SELECT p.oid::regprocedure::text AS signature, p.prosecdef, p.proconfig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'chat_private'
      AND p.proname IN ('chat_paid_acquire_usuario', 'chat_paid_release_usuario')
  `)
  assert.equal(funcoes.rows.length, 2)
  for (const fn of funcoes.rows) {
    assert.equal(fn.prosecdef, true, fn.signature)
    assert.deepEqual(fn.proconfig, ['search_path=pg_catalog, chat_private'], fn.signature)
    for (const role of ['anon', 'authenticated', 'chat_writer', 'chat_fn']) {
      const priv = await db.query(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS allowed`, [role, fn.signature])
      assert.equal(priv.rows[0].allowed, role === 'chat_fn', `${role}/${fn.signature}`)
    }
  }

  const mig = await db.query("SELECT version FROM public.schema_migrations WHERE version = '019'")
  assert.equal(mig.rows.length, 1)

  await db.exec('SET ROLE chat_fn')
  await assert.rejects(db.query('SELECT * FROM chat_private.paid_lease_usuario'), /permission denied/)
  const ok = async (user, pedido) => {
    const r = await db.query(
      `SELECT chat_private.chat_paid_acquire_usuario($1::uuid, $2::uuid, interval '60 seconds') AS ok`,
      [user, pedido],
    )
    return r.rows[0].ok === true
  }
  assert.equal(await ok(u(1), p(1)), true)
  assert.equal(await ok(u(2), p(2)), true)
  assert.equal(await ok(u(1), p(9)), false, 'mesmo usuário')
  assert.equal(await ok(u(3), p(3)), true)
  assert.equal(await ok(u(4), p(4)), true)
  assert.equal(await ok(u(5), p(5)), false, 'quinta vaga')
  await db.query(`SELECT chat_private.chat_paid_release_usuario($1::uuid)`, [p(2)])
  assert.equal(await ok(u(5), p(5)), true, 'vaga liberada')
  await db.exec('RESET ROLE')
  await db.exec(`UPDATE chat_private.paid_lease_usuario SET expires_at = clock_timestamp() - interval '1 second' WHERE user_id = '${u(1)}'`)
  await db.exec('SET ROLE chat_fn')
  assert.equal(await ok(u(1), p(11)), true, 'lease vencido reaproveitado')
  await db.exec('RESET ROLE')

  for (const role of ['anon', 'authenticated']) {
    await db.exec(`SET ROLE ${role}`)
    await assert.rejects(
      db.query(`SELECT chat_private.chat_paid_acquire_usuario('${u(1)}'::uuid, '${p(1)}'::uuid, interval '60 seconds')`),
      /permission denied/,
    )
    await db.exec('RESET ROLE')
  }
  console.log('PASS 019 lease por usuário: RLS, 4 vagas, vencido reaproveitado')
} finally {
  await db.close()
}
