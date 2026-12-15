// Mesma URL/papel chat_fn da chat; somente RPCs parametrizadas da 015.
import postgres from 'npm:postgres@3.4.9'
import type { RadarDb, EstadoEnvioFim, EstadoStore } from './radar_db.ts'

const ESTADOS = new Set<EstadoStore>(['inserido', 'igual', 'atualizado', 'bloqueado'])

function lista(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x))
  if (typeof v === 'string' && v.startsWith('{') && v.endsWith('}')) {
    const miolo = v.slice(1, -1)
    return miolo ? miolo.split(',') : []
  }
  return []
}

export function createPgRadarDb(url: string): RadarDb {
  const sql = postgres(url, {
    max: 1,
    prepare: false,
    ssl: 'require',
    connect_timeout: 10,
    idle_timeout: 20,
    connection: { application_name: 'atlas_radar_fn' },
  })
  const value = async (q: PromiseLike<{ v?: unknown }[]>) => (await q)[0]?.v
  const texto = (ids: readonly string[]) => sql.array([...ids], 25)
  return {
    async subscribe(chatId, userId) {
      return await value(sql`select chat_private.radar_subscribe(${chatId}::bigint, ${userId}::bigint) as v`) === true
    },
    async unsubscribe(chatId, userId) {
      return await value(sql`select chat_private.radar_unsubscribe(${chatId}::bigint, ${userId}::bigint) as v`) === true
    },
    async store(dia, payload, sha) {
      const v = await value(sql`select chat_private.radar_store(${dia}::date, ${sql.json(payload as never)}, ${sha}) as v`)
      if (typeof v !== 'string' || !ESTADOS.has(v as EstadoStore)) throw new Error('radar_store_falhou')
      return v as EstadoStore
    },
    async get(dia) {
      return await value(sql`select chat_private.radar_get(${dia}::date) as v`) ?? null
    },
    async telegramIdsDeUsuarios(users) {
      const v = await value(sql`select chat_private.radar_telegram_ids_de_usuarios(${texto(users)}::text[]::uuid[]) as v`)
      return lista(v)
    },
    async recusas(chats) {
      const v = await value(sql`select chat_private.radar_recusas(${texto(chats)}::text[]::bigint[]) as v`)
      return lista(v)
    },
    async assinantesAtivos(limite) {
      const v = await value(sql`select chat_private.radar_assinantes_ativos(${limite}::integer) as v`)
      return lista(v)
    },
    async claim(dia, chatId) {
      const v = await value(sql`select chat_private.radar_envio_claim(${dia}::date, ${chatId}::bigint) as v`)
      const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
      if (!Number.isInteger(n)) throw new Error('radar_claim_falhou')
      return n
    },
    async progresso(dia, chatId, partes) {
      await sql`select chat_private.radar_envio_progresso(${dia}::date, ${chatId}::bigint, ${partes}::integer)`
    },
    async fim(dia, chatId, estado: EstadoEnvioFim, partes) {
      await sql`select chat_private.radar_envio_fim(${dia}::date, ${chatId}::bigint, ${estado}, ${partes}::integer)`
    },
  }
}
