// Offline Node runner para chat_contexto_orcamento_test.ts (node >= 22).
// Uso: node supabase/functions/_shared/chat_contexto_orcamento_node_test.mjs
import { readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'

const sharedUrl = new URL('../', import.meta.url).href
const memoryDbUrl = new URL('./memory_db.ts', import.meta.url).href
registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith(sharedUrl) && url.endsWith('.ts')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), {
          mode: url === memoryDbUrl ? 'transform' : 'strip',
        }),
      }
    }
    return nextLoad(url, context)
  },
})

const tests = []
globalThis.Deno = {
  test(name, fn) { tests.push({ name, fn }) },
  async readTextFile(path) { return readFileSync(path, 'utf8') },
  env: {
    get: (key) => process.env[key],
    set: (key, value) => { process.env[key] = value },
    delete: (key) => { delete process.env[key] },
  },
}
globalThis.Deno.test.ignore = () => {}
globalThis.fetch = () => { throw new Error('Network disabled in offline tests') }

await import('./chat_contexto_orcamento_test.ts')

let passed = 0
let failed = 0
for (const { name, fn } of tests) {
  try {
    await fn()
    console.log(`PASS ${name}`)
    passed++
  } catch (error) {
    console.error(`FAIL ${name}`, error)
    failed++
  }
}
console.log(`${passed} passed, ${failed} failed`)
if (failed) process.exitCode = 1
