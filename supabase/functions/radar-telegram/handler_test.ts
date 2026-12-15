import { createRadarHandler, type RadarHandlerDeps } from './handler.ts'
import { createRadarHtmlSender, Telegram429Error } from '../_shared/radar_send.ts'
import { buildRadarMessages } from '../_shared/radar_format.ts'
import { jsonCanonico, validateRadarPayload, type RadarPayload } from '../_shared/radar_payload.ts'
import { sha256 } from '../_shared/telegram_auth.ts'
import { payloadMinimo } from '../_shared/radar_payload_test.ts'
import type { EstadoEnvioFim, RadarDb } from '../_shared/radar_db.ts'

const TOKEN = 'segredo-de-teste'
const USER = '11111111-1111-4111-8111-111111111111'
const OUTRO = '22222222-2222-4222-8222-222222222222'
const AGORA = new Date('2026-12-08T12:00:00Z')

function assert(v: unknown, msg = 'falhou'): asserts v {
  if (!v) throw new Error(msg)
}
function equal(a: unknown, b: unknown) {
  assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} !== ${JSON.stringify(b)}`)
}

interface EstadoEnvio { estado: 'enviando' | 'enviado' | 'falha'; partes: number; tentativas: number }

function mundo() {
  const gets = new Map<string, unknown>()
  const links = new Map<string, string>()
  const recusas = new Set<string>()
  const ativos: string[] = []
  const claims = new Map<string, EstadoEnvio>()
  const calls: string[] = []
  const guardados: { dia: string; payload: unknown; sha: string }[] = []
  const enviados: { chat: string; html: string }[] = []
  let falharNaParte = -1
  const db: RadarDb = {
    async subscribe() { return true },
    async unsubscribe() { return true },
    async store(dia, payload, sha) {
      calls.push('store')
      guardados.push({ dia, payload, sha })
      gets.set(dia, payload)
      return 'inserido'
    },
    async get(dia) { calls.push('get'); return gets.has(dia) ? gets.get(dia) ?? null : null },
    async telegramIdsDeUsuarios(users) {
      calls.push('ids')
      return users.flatMap((u) => links.get(u) ? [links.get(u)!] : [])
    },
    async recusas(chats) { calls.push('recusas'); return chats.filter((c) => recusas.has(c)) },
    async assinantesAtivos() { calls.push('ativos'); return [...ativos] },
    async claim(dia, chat) {
      calls.push(`claim:${chat}`)
      const k = `${dia}|${chat}`
      const row = claims.get(k)
      if (!row) {
        claims.set(k, { estado: 'enviando', partes: 0, tentativas: 1 })
        return 0
      }
      if (row.estado === 'enviado' || row.estado === 'enviando') return -1
      row.estado = 'enviando'
      row.tentativas++
      return row.partes
    },
    async progresso(dia, chat, partes) {
      const row = claims.get(`${dia}|${chat}`)
      if (row && row.estado === 'enviando' && partes >= row.partes) row.partes = partes
    },
    async fim(dia, chat, estado: EstadoEnvioFim, partes) {
      calls.push(`fim:${estado}:${partes}`)
      const row = claims.get(`${dia}|${chat}`)
      if (row && row.estado === 'enviando') {
        row.estado = estado
        row.partes = partes
      }
    },
  }
  const enviosPorChat = (chat: string) => enviados.filter((e) => e.chat === chat).length
  const send = async (chat: string, html: string) => {
    if (falharNaParte >= 0 && enviosPorChat(chat) === falharNaParte) throw new Error('telegram_envio_falhou')
    enviados.push({ chat, html })
  }
  return { db, gets, links, recusas, ativos, claims, calls, guardados, enviados, send, armarFalha: (n: number) => { falharNaParte = n } }
}

function deps(m: ReturnType<typeof mundo>, envExtra: Record<string, string | undefined> = {}, now = AGORA): RadarHandlerDeps {
  const envMap: Record<string, string | undefined> = {
    RADAR_TOKEN: TOKEN,
    RADAR_ENVIO_LIGADO: 'on',
    RADAR_ALLOWLIST_USER_IDS: USER,
    TELEGRAM_BOT_TOKEN: '123456:ABCDEFghijk',
    ...envExtra,
  }
  return {
    db: async () => m.db,
    send: m.send,
    env: (nome) => envMap[nome],
    now: () => now,
    pausa: async () => {},
  }
}

function post(path: string, body: unknown, token: string | null = TOKEN, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { ...extra }
  if (token !== null) headers['x-radar-token'] = token
  return new Request(`http://local${path}`, {
    method: 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return await res.json()
}

function grande(): RadarPayload {
  const base = payloadMinimo()
  base.itens = Array.from({ length: 5 }, (_, i) => ({
    ...base.itens[0],
    id: `n${i}`,
    titulo: `Título ${i} ${'A'.repeat(350)}`,
    link: `https://exemplo.test/n${i}`,
  }))
  return base
}

Deno.test('auth antes do corpo: ausente 503, errado 401, cabeçalho enorme 401', async () => {
  const m = mundo()
  const sem = createRadarHandler(deps(m, { RADAR_TOKEN: undefined }))
  const req = post('/ingest', payloadMinimo(), null)
  req.body!.getReader = () => { throw new Error('corpo lido cedo') }
  equal((await sem(req)).status, 503)
  const ruim = createRadarHandler(deps(m))
  const errado = post('/enviar', {}, 'outro')
  errado.body!.getReader = () => { throw new Error('corpo lido cedo') }
  equal((await ruim(errado)).status, 401)
  const enorme = post('/enviar', {}, 'x'.repeat(5000))
  enorme.body!.getReader = () => { throw new Error('corpo lido cedo') }
  equal((await ruim(enorme)).status, 401)
  equal(m.calls, [])
})

Deno.test('ingest válido, inválido e grande', async () => {
  const m = mundo()
  const h = createRadarHandler(deps(m))
  const ok = await json(await h(post('/radar-telegram/ingest', payloadMinimo())))
  equal(ok.estado, 'inserido')
  equal(ok.dia, '2026-12-08')
  const guardado = m.guardados[0].payload as Record<string, unknown>
  assert(!('segredo' in guardado))
  equal(m.guardados[0].sha, await sha256(jsonCanonico(validateRadarPayload(payloadMinimo()))))
  equal((await h(post('/ingest', { versao: 1 }))).status, 400)
  const grandeReq = new Request('http://local/ingest', {
    method: 'POST',
    headers: { 'x-radar-token': TOKEN, 'content-length': String(500 * 1024) },
    body: 'x',
  })
  equal((await h(grandeReq)).status, 413)
  equal(m.calls.filter((c) => c === 'store').length, 1)
})

Deno.test('enviar: ausente, lint, dry_run sem texto e envio desligado', async () => {
  const m = mundo()
  const h = createRadarHandler(deps(m))
  equal((await json(await h(post('/enviar', {})))).codigo, 'radar_ausente')
  equal(m.enviados.length, 0)
  m.gets.set('2026-12-08', payloadMinimo((p) => { p.itens[0].veiculo = 'Octopus Media' }))
  const lint = await h(post('/enviar', { dry_run: false }))
  equal(lint.status, 422)
  equal((await json(lint)).codigo, 'lint_reprovou')
  equal(m.enviados.length, 0)
  assert(!m.calls.some((c) => c.startsWith('claim')))
  m.gets.set('2026-12-08', payloadMinimo())
  const seco = createRadarHandler(deps(m, { RADAR_ENVIO_LIGADO: undefined }))
  const dry = await json(await seco(post('/enviar', { dry_run: true }, TOKEN, { 'x-radar-debug': '1' })))
  assert(Array.isArray(dry.partes))
  assert(!JSON.stringify(dry).includes('Título simples'))
  assert(!JSON.stringify(dry).includes(USER))
  equal(m.enviados.length, 0)
  assert(!m.calls.some((c) => c.startsWith('claim')))
  const off = await json(await seco(post('/enviar', {})))
  equal(off, { estado: 'envio_desligado' })
  assert(!m.calls.includes('ids') || m.calls.filter((c) => c === 'ids').length === 1)
})

Deno.test('fase 1 só da allowlist, recusa respeitada, fase 2 fechada e aberta, lote e restantes', async () => {
  const m = mundo()
  m.gets.set('2026-12-08', payloadMinimo())
  m.links.set(USER, '424242')
  m.links.set(OUTRO, '999999')
  m.ativos.push('777777', '424242')
  const h = createRadarHandler(deps(m))
  const r1 = await json(await h(post('/enviar', {})))
  equal(r1.enviados, 1)
  equal(m.enviados.map((e) => e.chat), ['424242'])
  assert(!m.calls.includes('ativos'))
  assert(!m.enviados.some((e) => e.chat === '999999'))
  m.recusas.add('424242')
  m.claims.clear()
  m.enviados.length = 0
  const marcas = m.calls.length
  const h2 = createRadarHandler(deps(m))
  const r2 = await json(await h2(post('/enviar', {})))
  equal(r2.enviados, 0)
  equal(m.enviados.length, 0)
  assert(!m.calls.slice(marcas).some((c) => c.startsWith('claim')))
  m.recusas.delete('424242')
  const hf = createRadarHandler(deps(m, { RADAR_FASE2_ASSINANTES: 'on', RADAR_LOTE_MAX: '1' }))
  m.claims.clear()
  m.enviados.length = 0
  const r3 = await json(await hf(post('/enviar', {})))
  equal(r3.enviados, 1)
  equal(r3.restantes, 1)
  equal(new Set(m.enviados.map((e) => e.chat)).size, 1)
  assert(m.calls.includes('ativos'))
})

Deno.test('idempotência, retomada da parte certa e claim concorrente', async () => {
  const m = mundo()
  const payload = grande()
  m.gets.set('2026-12-08', payload)
  m.links.set(USER, '424242')
  const partes = buildRadarMessages(validateRadarPayload(payload)!).partes
  assert(partes.length >= 2, String(partes.length))
  const h = createRadarHandler(deps(m))
  const primeiro = await json(await h(post('/enviar', {})))
  equal(primeiro.enviados, 1)
  equal(m.enviados.length, partes.length)
  const segundo = await json(await h(post('/enviar', {})))
  equal(segundo.enviados, 0)
  equal(segundo.pulados, 1)
  equal(m.enviados.length, partes.length)
  const n = mundo()
  n.gets.set('2026-12-08', payload)
  n.links.set(USER, '424242')
  n.armarFalha(1)
  const hf = createRadarHandler(deps(n))
  const falho = await json(await hf(post('/enviar', {})))
  equal(falho.falhas, 1)
  equal(n.enviados.length, 1)
  equal(n.claims.get('2026-12-08|424242')?.estado, 'falha')
  equal(n.claims.get('2026-12-08|424242')?.partes, 1)
  n.armarFalha(-1)
  const retomado = await json(await hf(post('/enviar', {})))
  equal(retomado.enviados, 1)
  equal(n.enviados.length, partes.length)
  equal(n.enviados.at(-1)?.html, partes.at(-1))
  const c = mundo()
  c.gets.set('2026-12-08', payloadMinimo())
  c.links.set(USER, '424242')
  const hc = createRadarHandler(deps(c))
  const par = await Promise.all([hc(post('/enviar', {})), hc(post('/enviar', {}))])
  const corpos = await Promise.all(par.map((r) => r.json()))
  equal(corpos.reduce((s, r) => s + r.enviados, 0), 1)
  equal(c.enviados.length, buildRadarMessages(payloadMinimo()).partes.length)
  const texto = JSON.stringify(corpos)
  assert(!texto.includes('Título simples'))
  assert(!texto.includes('424242'))
})

Deno.test('outro dia só em dry_run; allowlist inválida não envia', async () => {
  const m = mundo()
  m.gets.set('2026-12-07', payloadMinimo((p) => { p.dia = '2026-12-07' }))
  const h = createRadarHandler(deps(m))
  equal((await json(await h(post('/enviar', { dia: '2026-12-07' })))).codigo, 'dia_nao_e_hoje')
  assert(!m.calls.includes('get'))
  const dry = await json(await h(post('/enviar', { dia: '2026-12-07', dry_run: true })))
  assert(Array.isArray(dry.partes))
  equal(m.enviados.length, 0)
  m.gets.set('2026-12-08', payloadMinimo())
  const ruim = createRadarHandler(deps(m, { RADAR_ALLOWLIST_USER_IDS: 'nao-e-uuid' }))
  const recusa = await ruim(post('/enviar', { dry_run: true }))
  equal(recusa.status, 503)
  equal((await recusa.json()).codigo, 'allowlist_invalida')
  equal(m.enviados.length, 0)
})

Deno.test('sender HTML não vaza token e recusa parte acima de 4096', async () => {
  let visto = ''
  const fetchOk: typeof fetch = async (_url, init) => {
    visto = String(init?.body)
    return Response.json({ ok: true })
  }
  const send = createRadarHtmlSender('123:abc_DEF-1', fetchOk)
  await send('55', '<b>oi</b>')
  assert(visto.includes('"parse_mode":"HTML"'))
  assert(visto.includes('"disable_web_page_preview":true'))
  assert(!visto.includes('api.telegram.org'))
  let msg = ''
  try { await send('55', 'x'.repeat(4097)) } catch (e) { msg = (e as Error).message }
  equal(msg, 'telegram_envio_falhou')
  try { createRadarHtmlSender('token ruim', fetchOk) } catch (e) { msg = (e as Error).message }
  equal(msg, 'configuracao_ausente')
})

Deno.test('429 vira telegram_429 com retry_after capado e sem o corpo', async () => {
  const segredo = 'SEGREDO-CORPO-429'
  const falha = async (send: (chat: string, html: string) => Promise<void>) => {
    try {
      await send('55', '<b>oi</b>')
      throw new Error('deveria falhar')
    } catch (e) {
      if ((e as Error).message === 'deveria falhar') throw e
      return e
    }
  }
  const como429 = (corpo: unknown, status = 429): typeof fetch => async () => Response.json(corpo, { status })
  const capado = await falha(createRadarHtmlSender('123:abc_DEF-1', como429({
    ok: false,
    description: segredo,
    parameters: { retry_after: 45 },
  })))
  assert(capado instanceof Telegram429Error)
  equal(capado.message, 'telegram_429')
  equal(capado.retry_after, 30)
  assert(!capado.message.includes(segredo))
  assert(!String(capado).includes(segredo))
  const curto = await falha(createRadarHtmlSender('123:abc_DEF-1', como429({
    ok: false,
    description: segredo,
    parameters: { retry_after: 5 },
  })))
  assert(curto instanceof Telegram429Error)
  equal(curto.retry_after, 5)
  const semPrazo = await falha(createRadarHtmlSender('123:abc_DEF-1', como429({ ok: false, description: segredo })))
  assert(semPrazo instanceof Telegram429Error)
  equal(semPrazo.retry_after, undefined)
  const texto = await falha(createRadarHtmlSender('123:abc_DEF-1', async () => new Response(`nao-json ${segredo}`, { status: 429 })))
  equal((texto as Error).message, 'telegram_429')
  assert(!String(texto).includes(segredo))
  const outro = await falha(createRadarHtmlSender('123:abc_DEF-1', async () => new Response(segredo, { status: 500 })))
  equal((outro as Error).message, 'telegram_envio_falhou')
  assert(!String(outro).includes(segredo))
})

Deno.test('429 marca falha, para o lote e não acrescenta pausa', async () => {
  const m = mundo()
  const payload = grande()
  m.gets.set('2026-12-08', payload)
  const partes = buildRadarMessages(validateRadarPayload(payload)!).partes
  assert(partes.length >= 2, String(partes.length))
  const terceiro = '33333333-3333-4333-8333-333333333333'
  m.links.set(USER, '101')
  m.links.set(OUTRO, '202')
  m.links.set(terceiro, '303')
  let pausas = 0
  const base = deps(m, { RADAR_ALLOWLIST_USER_IDS: `${USER},${OUTRO},${terceiro}` })
  const h = createRadarHandler({
    ...base,
    pausa: async () => { pausas++ },
    send: async (chat, html) => {
      if (chat === '202' && m.enviados.filter((e) => e.chat === '202').length === 1) throw new Error('telegram_429')
      await m.send(chat, html)
    },
  })
  const r = await json(await h(post('/enviar', {})))
  equal(r.limitado, true)
  equal(r.enviados, 1)
  equal(r.falhas, 1)
  equal(r.restantes, 1)
  equal(m.enviados.filter((e) => e.chat === '101').length, partes.length)
  equal(m.enviados.filter((e) => e.chat === '202').length, 1)
  equal(m.enviados.filter((e) => e.chat === '303').length, 0)
  equal(pausas, m.enviados.length)
  equal(m.claims.get('2026-12-08|202')?.estado, 'falha')
  equal(m.claims.get('2026-12-08|202')?.partes, 1)
  assert(!m.claims.has('2026-12-08|303'))
  assert(!m.calls.includes('claim:303'))

  const n = mundo()
  n.gets.set('2026-12-08', payloadMinimo())
  n.links.set(USER, '101')
  n.links.set(OUTRO, '202')
  let pausasN = 0
  const baseN = deps(n, { RADAR_ALLOWLIST_USER_IDS: `${USER},${OUTRO}` })
  const hn = createRadarHandler({
    ...baseN,
    pausa: async () => { pausasN++ },
    send: async (chat, html) => {
      if (chat === '101') throw new Error('telegram_envio_falhou')
      await n.send(chat, html)
    },
  })
  const seguiu = await json(await hn(post('/enviar', {})))
  equal(seguiu.enviados, 1)
  equal(seguiu.falhas, 1)
  equal(seguiu.restantes, 0)
  assert(!('limitado' in seguiu))
  equal(n.claims.get('2026-12-08|101')?.estado, 'falha')
  equal(n.claims.get('2026-12-08|101')?.partes, 0)
  equal(n.claims.get('2026-12-08|202')?.estado, 'enviado')
  equal(pausasN, n.enviados.length)
})

Deno.test('v2 sem prosa válida responde 409 e não envia', async () => {
  const m = mundo()
  m.gets.set('2026-12-08', payloadMinimo((p) => { p.versao = 2 }))
  const h = createRadarHandler(deps(m))
  const r = await h(post('/enviar', {}))
  equal(r.status, 409)
  equal((await json(r)).codigo, 'radar_sem_itens')
  equal(m.enviados.length, 0)
  assert(!m.calls.some((c) => c.startsWith('claim')))
})

Deno.test('ingest e dry_run aceitam payload v2', async () => {
  const bruto = JSON.parse(await Deno.readTextFile(new URL('../_shared/fixtures_radar_v2.json', import.meta.url)))
  const payload = validateRadarPayload(bruto)
  assert(payload)
  const m = mundo()
  const h = createRadarHandler(deps(m))
  const ok = await json(await h(post('/ingest', bruto)))
  equal(ok.estado, 'inserido')
  equal(ok.dia, '2026-12-08')
  equal(m.guardados[0].sha, await sha256(jsonCanonico(payload)))
  const dry = await json(await h(post('/enviar', { dry_run: true })))
  assert(Array.isArray(dry.partes))
  assert((dry.partes as unknown[]).length >= 1)
  const texto = JSON.stringify(dry)
  assert(!texto.includes('Entidade Alfa'))
  assert(!texto.includes('takes the board'))
  equal(m.enviados.length, 0)
  assert(!m.calls.some((c) => c.startsWith('claim')))
})
