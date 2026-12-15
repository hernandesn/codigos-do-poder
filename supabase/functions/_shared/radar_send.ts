// Uma parte de HTML por chamada. Não relê a mensagem e não registra token, URL ou corpo remoto.
const TOKEN = /^\d+:[A-Za-z0-9_-]+$/
const TETO_RETRY = 30

/** 429 do Telegram. A mensagem é só o código; retry_after, se houver, fica capado e fora do texto. */
export class Telegram429Error extends Error {
  readonly retry_after?: number
  constructor(retryAfter?: number) {
    super('telegram_429')
    this.name = 'Telegram429Error'
    if (retryAfter !== undefined) this.retry_after = retryAfter
  }
}

function retryAfterDe(corpo: unknown): number | undefined {
  if (!corpo || typeof corpo !== 'object') return undefined
  const params = (corpo as { parameters?: unknown }).parameters
  if (!params || typeof params !== 'object') return undefined
  const valor = (params as { retry_after?: unknown }).retry_after
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0) return undefined
  return Math.min(Math.floor(valor), TETO_RETRY)
}

async function falha429(response: Response): Promise<never> {
  let retry: number | undefined
  try {
    retry = retryAfterDe(await response.json())
  } catch { /* corpo ilegível não entra no erro */ }
  throw new Telegram429Error(retry)
}

export function createRadarHtmlSender(token: string, fetchImpl: typeof fetch) {
  if (!TOKEN.test(token)) throw new Error('configuracao_ausente')
  const url = `https://api.telegram.org/bot${token}/sendMessage`
  return async (chatId: string, html: string): Promise<void> => {
    if (!html || html.length > 4096) throw new Error('telegram_envio_falhou')
    let response: Response
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: html,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(10_000),
      })
    } catch {
      throw new Error('telegram_envio_falhou')
    }
    if (response.status === 429) await falha429(response)
    if (!response.ok) {
      void response.body?.cancel().catch(() => {})
      throw new Error('telegram_envio_falhou')
    }
    let ok = false
    try {
      ok = (await response.json()).ok === true
    } catch { /* fecha sem dados remotos */ }
    if (!ok) throw new Error('telegram_envio_falhou')
  }
}
