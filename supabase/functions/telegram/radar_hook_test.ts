import { createTelegramHandler, LINK_INSTRUCTIONS } from './handler.ts'
import { TEXTO_RADAR_OFF, TEXTO_RADAR_ON, type RadarSubsDb } from '../_shared/radar_commands.ts'

function assert(v: unknown, msg = 'falhou'): asserts v {
  if (!v) throw new Error(msg)
}
function equal(a: unknown, b: unknown) {
  assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} !== ${JSON.stringify(b)}`)
}

const SECRET = 'segredo-de-teste'
const REMOVIDO = 'Vínculo removido do @aion_codigosdopoder_bot. Para vincular novamente, gere outro código na página de vínculo.'
const CODIGO_RUIM = 'Código inválido, expirado ou já usado. Gere outro em https://aion.hernandesnogueira.com.br/vincular.html e envie /start <código> ao @aion_codigosdopoder_bot.'
const BEM_VINDO = `Bem-vindo ao @aion_codigosdopoder_bot. ${LINK_INSTRUCTIONS}`

function radarMem() {
  const calls: string[] = []
  const db: RadarSubsDb = {
    async subscribe(c, u) { calls.push(`on:${c}:${u}`); return true },
    async unsubscribe(c, u) { calls.push(`off:${c}:${u}`); return true },
  }
  return { calls, db }
}

function fixture(radar?: RadarSubsDb) {
  const calls: string[] = []
  const sent: { id: string, text: string }[] = []
  const asked: { user: string, body: unknown }[] = []
  const logs: string[] = []
  const claimed = new Set<number>()
  let rateOk = true
  let linked: string | null = 'user-1'
  let dbCalls = 0
  const db = {
    async issueCode() { return false },
    async revokeCodes() {},
    async consumeCode(t: string) { calls.push(`consume:${t}`); return false },
    async unlink(t: string) { calls.push(`unlink:${t}`) },
    async linkedUser(t: string) { calls.push(`linked:${t}`); return linked },
    async claimUpdate(i: number) {
      calls.push(`claim:${i}`)
      if (claimed.has(i)) return false
      claimed.add(i)
      return true
    },
    async rateTouch(t: string) { calls.push(`rate:${t}`); return rateOk },
    async beginSession() { return false },
    async sessionUser() { return { ok: false, userId: null } },
  }
  const handler = createTelegramHandler({
    webhookSecret: () => SECRET,
    botToken: () => 'token',
    linkPepper: () => 'p'.repeat(32),
    db: async () => { dbCalls++; return db },
    send: async (id, text) => { sent.push({ id, text }) },
    ask: async (user, body) => {
      asked.push({ user, body })
      return { status: 422, code: 'fora_da_base', message: 'Não encontrei isso na base do atlas.' }
    },
    log: e => { logs.push(e.classificacao) },
    ...(radar ? { radar } : {}),
  })
  const update = (text: string, n: number, message: Record<string, unknown> = {}) => ({
    update_id: n,
    message: { chat: { id: 101, type: 'private' }, from: { id: 101 }, text, ...message },
  })
  const webhook = (body: unknown) => handler(new Request('http://local/telegram', {
    method: 'POST',
    headers: { 'x-telegram-bot-api-secret-token': SECRET },
    body: JSON.stringify(body),
  }))
  return {
    calls, sent, asked, logs, update, webhook,
    dbCalls: () => dbCalls,
    rates: () => calls.filter(c => c.startsWith('rate:')),
    setRateOk(v: boolean) { rateOk = v },
    setLinked(v: string | null) { linked = v },
  }
}

Deno.test('radar privado liga e desliga sem modelo', async () => {
  const mem = radarMem()
  const f = fixture(mem.db)
  equal((await f.webhook(f.update('/radar_on', 1))).status, 200)
  equal(f.sent.map(s => s.text), [TEXTO_RADAR_ON])
  equal(f.sent[0].id, '101')
  equal(mem.calls, ['on:101:101'])
  equal(f.asked, [])
  equal(f.rates(), ['rate:101'])
  equal(f.logs, ['processado'])
  await f.webhook(f.update('/RADAR_OFF', 2))
  equal(f.sent[1].text, TEXTO_RADAR_OFF)
  equal(mem.calls[1], 'off:101:101')
  equal(f.rates(), ['rate:101'])
  equal(f.asked, [])
  await f.webhook(f.update('/radar_on@aion_codigosdopoder_bot', 3))
  equal(mem.calls[2], 'on:101:101')
  equal(f.asked, [])
  await f.webhook(f.update('/radar_on agora', 4))
  equal(mem.calls.length, 3)
  equal(f.asked.length, 1)
  equal(f.asked[0].body, { mensagem: '/radar_on agora', modelo: 'basico', contexto: { entidades: [] } })
})

Deno.test('grupo e bot são ignorados sem db, radar ou modelo', async () => {
  const mem = radarMem()
  const f = fixture(mem.db)
  const grupo = await f.webhook({ update_id: 1, message: { chat: { id: 101, type: 'group' }, from: { id: 101 }, text: '/radar_on' } })
  const bot = await f.webhook({ update_id: 2, message: { chat: { id: 101, type: 'private' }, from: { id: 101, is_bot: true }, text: '/radar_off' } })
  equal(grupo.status, 200)
  equal(bot.status, 200)
  equal(f.dbCalls(), 0)
  equal(f.sent, [])
  equal(f.asked, [])
  equal(mem.calls, [])
  equal(f.logs, [])
})

Deno.test('update duplicado não reinscreve', async () => {
  const mem = radarMem()
  const f = fixture(mem.db)
  await f.webhook(f.update('/radar_on', 9))
  equal((await f.webhook(f.update('/radar_on', 9))).status, 200)
  equal(f.sent.length, 1)
  equal(mem.calls, ['on:101:101'])
  equal(f.asked, [])
  equal(f.logs, ['processado', 'duplicado'])
  equal(f.rates(), ['rate:101'])
})

Deno.test('radar_off com rate esgotado cancela sem gastar rate; radar_on não passa', async () => {
  const mem = radarMem()
  const f = fixture(mem.db)
  f.setRateOk(false)
  equal((await f.webhook(f.update('/radar_off', 1))).status, 200)
  equal(f.sent.map(s => s.text), [TEXTO_RADAR_OFF])
  equal(mem.calls, ['off:101:101'])
  equal(f.rates(), [])
  equal(f.asked, [])
  equal((await f.webhook(f.update('/radar_on', 2))).status, 200)
  equal(mem.calls, ['off:101:101'])
  equal(f.sent.length, 1)
  equal(f.asked, [])
  equal(f.rates(), ['rate:101'])
  equal(f.logs.at(-1), 'rate_limit')
})

Deno.test('sem dependência de radar, /radar_on e /radar_off seguem como mensagem', async () => {
  const f = fixture()
  await f.webhook(f.update('/radar_on', 1))
  await f.webhook(f.update('/radar_off', 2))
  equal(f.asked.map(a => a.user), ['user-1', 'user-1'])
  equal(f.asked.map(a => (a.body as { mensagem: string }).mensagem), ['/radar_on', '/radar_off'])
  equal(f.sent.map(s => s.text), ['Não encontrei isso na base do atlas.', 'Não encontrei isso na base do atlas.'])
  equal(f.rates(), ['rate:101', 'rate:101'])
  f.setLinked(null)
  await f.webhook(f.update('/radar_on', 3))
  equal(f.asked.length, 2)
  equal(f.sent[2].text, LINK_INSTRUCTIONS)
})

Deno.test('/start e /desvincular continuam com e sem a dep de radar', async () => {
  for (const mem of [null, radarMem()]) {
    const f = fixture(mem?.db)
    f.setRateOk(false)
    equal((await f.webhook(f.update('/desvincular', 1))).status, 200)
    equal(f.sent[0].text, REMOVIDO)
    equal(f.calls.includes('unlink:101'), true)
    equal(f.rates(), [])
    equal(f.asked, [])
    await f.webhook(f.update('/desvincular extra', 2))
    equal(f.calls.filter(c => c.startsWith('unlink:')), ['unlink:101', 'unlink:101'])
    equal(f.rates(), [])
    f.setRateOk(true)
    await f.webhook(f.update('/start', 3))
    equal(f.sent[2].text, BEM_VINDO)
    await f.webhook(f.update('/start@aion_codigosdopoder_bot', 4))
    equal(f.sent[3].text, BEM_VINDO)
    await f.webhook(f.update('/start ABCDE', 5))
    equal(f.sent[4].text, CODIGO_RUIM)
    equal(f.calls.includes('consume:101'), false)
    equal(f.asked, [])
    equal(f.rates().length, 3)
    equal(mem?.calls ?? [], [])
  }
})
