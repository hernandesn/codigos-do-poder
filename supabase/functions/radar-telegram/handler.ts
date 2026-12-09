// Entrega do Radar. Autentica antes do corpo e do banco. Não devolve texto nem ids.
import { constantTimeTextEqual, sha256 } from '../_shared/telegram_auth.ts'
import { JsonBodyReadError, readJsonWithByteLimit } from '../_shared/read_json.ts'
import { jsonCanonico, validateRadarPayload } from '../_shared/radar_payload.ts'
import { buildRadarMessages, diaCuiaba, RadarVazioError } from '../_shared/radar_format.ts'
import { RadarLintError } from '../_shared/radar_lint.ts'
import type { RadarDb } from '../_shared/radar_db.ts'

const LIMITE_CORPO = 400 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DIA = /^\d{4}-\d{2}-\d{2}$/

export interface RadarHandlerDeps {
  db: () => Promise<RadarDb>
  send: (chatId: string, html: string) => Promise<void>
  env: (nome: string) => string | undefined
  now?: () => Date
  pausa?: () => Promise<void>
}

function responder(valor: unknown, status = 200): Response {
  return Response.json(valor, { status, headers: { 'cache-control': 'no-store' } })
}

function diaValido(dia: string): boolean {
  if (!DIA.test(dia)) return false
  const [ano, mes, d] = dia.split('-').map(Number)
  const dt = new Date(Date.UTC(ano, mes - 1, d))
  return dt.getUTCFullYear() === ano && dt.getUTCMonth() === mes - 1 && dt.getUTCDate() === d
}

function allowlist(bruta: string | undefined): string[] | null {
  if (!bruta?.trim()) return []
  const ids = bruta.split(',').map((s) => s.trim()).filter(Boolean)
  if (ids.some((id) => !UUID.test(id))) return null
  return ids
}

function loteMax(bruto: string | undefined): number {
  if (!bruto || !/^\d{1,3}$/.test(bruto)) return 20
  const n = Number(bruto)
  if (n < 1) return 20
  return Math.min(n, 50)
}

function dedup(ids: string[]): string[] {
  const vistos = new Set<string>()
  const saida: string[] = []
  for (const id of ids) {
    if (vistos.has(id)) continue
    vistos.add(id)
    saida.push(id)
  }
  return saida
}

async function corpoOpcional(req: Request): Promise<unknown> {
  const anunciado = req.headers.get('content-length')
  if (anunciado !== null && Number(anunciado) > LIMITE_CORPO) {
    void req.body?.cancel().catch(() => {})
    throw new JsonBodyReadError(413)
  }
  if (!req.body || anunciado === '0') return {}
  return await readJsonWithByteLimit(req, LIMITE_CORPO)
}

async function destinatarios(deps: RadarHandlerDeps, db: RadarDb): Promise<string[] | Response> {
  const users = allowlist(deps.env('RADAR_ALLOWLIST_USER_IDS'))
  if (users === null) return responder({ codigo: 'allowlist_invalida' }, 503)
  const daAllowlist = await db.telegramIdsDeUsuarios(users)
  const fase2 = deps.env('RADAR_FASE2_ASSINANTES') === 'on'
  const ativos = fase2 ? await db.assinantesAtivos(500) : []
  const todos = dedup([...daAllowlist, ...ativos])
  const recusas = new Set(await db.recusas(todos))
  return todos.filter((id) => !recusas.has(id))
}

export function createRadarHandler(deps: RadarHandlerDeps) {
  return async (req: Request): Promise<Response> => {
    const pedidoId = crypto.randomUUID()
    const log = (classificacao: string) => {
      console.log(JSON.stringify({ evento: 'radar_pedido', classificacao, pedido_id: pedidoId }))
    }
    const token = deps.env('RADAR_TOKEN')
    if (!token) {
      log('configuracao_ausente')
      return responder({ codigo: 'configuracao_ausente' }, 503)
    }
    const fornecido = req.headers.get('x-radar-token') ?? ''
    if (fornecido.length > 4096 || !await constantTimeTextEqual(fornecido, token)) {
      log('sem_autorizacao')
      return responder({ codigo: 'sem_autorizacao' }, 401)
    }
    const rota = new URL(req.url).pathname.replace(/\/+$/, '').split('/').pop()
    if (rota !== 'ingest' && rota !== 'enviar') return responder({ codigo: 'nao_encontrado' }, 404)
    if (req.method !== 'POST') return responder({ codigo: 'pedido_invalido' }, 405)
    try {
      if (rota === 'ingest') return await ingerir(req, deps, log)
      return await enviar(req, deps, log)
    } catch (e) {
      if (e instanceof JsonBodyReadError) return responder({ codigo: 'pedido_invalido' }, e.status)
      if (e instanceof SyntaxError) return responder({ codigo: 'pedido_invalido' }, 400)
      if (e instanceof RadarLintError) {
        log('lint_reprovou')
        return responder({ codigo: 'lint_reprovou' }, 422)
      }
      if (e instanceof RadarVazioError) {
        log('radar_sem_itens')
        return responder({ codigo: 'radar_sem_itens' }, 409)
      }
      if (e instanceof Error && e.message === 'formato_impossivel') return responder({ codigo: 'formato_impossivel' }, 422)
      log('falha_interna')
      return responder({ codigo: 'rede' }, 502)
    }
  }
}

async function ingerir(req: Request, deps: RadarHandlerDeps, log: (c: string) => void): Promise<Response> {
  const payload = validateRadarPayload(await readJsonWithByteLimit(req, LIMITE_CORPO))
  if (!payload) return responder({ codigo: 'pedido_invalido' }, 400)
  const sha = await sha256(jsonCanonico(payload))
  const estado = await (await deps.db()).store(payload.dia, payload, sha)
  log(estado)
  return responder({ estado, dia: payload.dia })
}

async function enviar(req: Request, deps: RadarHandlerDeps, log: (c: string) => void): Promise<Response> {
  const bruto = await corpoOpcional(req)
  if (bruto === null || typeof bruto !== 'object' || Array.isArray(bruto)) return responder({ codigo: 'pedido_invalido' }, 400)
  const corpo = bruto as Record<string, unknown>
  if (corpo.dry_run !== undefined && typeof corpo.dry_run !== 'boolean') return responder({ codigo: 'pedido_invalido' }, 400)
  if (corpo.dia !== undefined && (typeof corpo.dia !== 'string' || !diaValido(corpo.dia))) return responder({ codigo: 'pedido_invalido' }, 400)
  const hoje = diaCuiaba(deps.now?.() ?? new Date())
  const dia = typeof corpo.dia === 'string' ? corpo.dia : hoje
  const dry = corpo.dry_run === true
  if (!dry && dia !== hoje) return responder({ codigo: 'dia_nao_e_hoje' }, 409)
  const db = await deps.db()
  const guardado = validateRadarPayload(await db.get(dia))
  if (!guardado) return responder({ codigo: 'radar_ausente' }, 409)
  const mensagem = buildRadarMessages(guardado)
  if (dry) {
    const dest = await destinatarios(deps, db)
    if (dest instanceof Response) return dest
    log('dry_run')
    return responder({
      partes: mensagem.partes.map((p) => ({ caracteres: p.length })),
      destinatarios_elegiveis: dest.length,
    })
  }
  if (deps.env('RADAR_ENVIO_LIGADO') !== 'on') {
    log('envio_desligado')
    return responder({ estado: 'envio_desligado' })
  }
  if (!deps.env('TELEGRAM_BOT_TOKEN')) {
    log('configuracao_ausente')
    return responder({ codigo: 'configuracao_ausente' }, 503)
  }
  const dest = await destinatarios(deps, db)
  if (dest instanceof Response) return dest
  const lote = loteMax(deps.env('RADAR_LOTE_MAX'))
  const pausa = deps.pausa ?? (() => new Promise((resolve) => setTimeout(resolve, 60)))
  let enviados = 0
  let pulados = 0
  let falhas = 0
  let tentativas = 0
  let cursor = 0
  let limitado = false
  while (cursor < dest.length && tentativas < lote) {
    const chat = dest[cursor]
    cursor++
    let inicio: number
    try {
      inicio = await db.claim(dia, chat)
    } catch {
      falhas++
      tentativas++
      continue
    }
    if (inicio < 0) {
      pulados++
      continue
    }
    tentativas++
    let feitas = inicio
    try {
      for (let i = inicio; i < mensagem.partes.length; i++) {
        await deps.send(chat, mensagem.partes[i])
        feitas = i + 1
        await db.progresso(dia, chat, feitas)
        await pausa()
      }
      await db.fim(dia, chat, 'enviado', mensagem.partes.length)
      enviados++
    } catch (e) {
      try {
        await db.fim(dia, chat, 'falha', feitas)
      } catch { /* o fim não reabre o envio */ }
      falhas++
      // 429: este chat fica em falha com as partes já gravadas e o lote para.
      // Quem não foi tentado entra em restantes. Sem pausa além da que segue um envio ok.
      if (e instanceof Error && e.message === 'telegram_429') {
        limitado = true
        break
      }
    }
  }
  log('ok')
  return responder({
    estado: 'ok',
    dia,
    enviados,
    pulados,
    falhas,
    restantes: dest.length - cursor,
    ...(limitado ? { limitado: true } : {}),
  })
}
