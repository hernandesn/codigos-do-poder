// Produção: imports e ambiente só na hora do pedido. Não importa o núcleo do chat.
import { createRadarHandler } from './handler.ts'
import type { RadarDb } from '../_shared/radar_db.ts'

function readEnv(nome: string): string | undefined {
  const valor = Deno.env.get(nome)
  return valor ? valor : undefined
}

let banco: Promise<RadarDb> | null = null

Deno.serve(createRadarHandler({
  env: readEnv,
  now: () => new Date(),
  db: () => {
    if (!banco) {
      banco = (async () => {
        const url = readEnv('ATLAS_CHAT_DB_URL')
        if (!url) throw new Error('configuracao_ausente')
        const { createPgRadarDb } = await import('../_shared/pg_radar_db.ts')
        return createPgRadarDb(url)
      })().catch((e) => {
        banco = null
        throw e
      })
    }
    return banco
  },
  send: async (chatId, html) => {
    const token = readEnv('TELEGRAM_BOT_TOKEN')
    if (!token) throw new Error('configuracao_ausente')
    const { createRadarHtmlSender } = await import('../_shared/radar_send.ts')
    await createRadarHtmlSender(token, fetch)(chatId, html)
  },
}))
