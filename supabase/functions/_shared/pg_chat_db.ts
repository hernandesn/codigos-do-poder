// Conexão direta como chat_fn. Uma conexão por isolate, sem prepared statement:
// o pooler em modo transaction (porta 6543) não guarda sessão.
// Cada método espera a query anterior terminar. postgres.js encadeia por padrão
// e, com max 1, uma segunda query simultânea pode misturar a resposta.

import postgres from 'npm:postgres@3.4.9'
import type { ChatDb, ChatLogInsert, Modelo, Reservation, ReserveDenied } from './chat_core.ts'
import { fichasDensas as pgFichasDensas, grafoCaminhos as pgGrafoCaminhos } from './pg_grafo_db.ts'

type Sql = ReturnType<typeof postgres>

let singleton: Sql | null = null

export function createPgChatDb(url: string): ChatDb {
  if (!singleton) {
    singleton = postgres(url, {
      max: 1,
      prepare: false,
      ssl: 'require',
      connect_timeout: 10,
      idle_timeout: 20,
      connection: { application_name: 'atlas_chat_fn' },
    })
  }
  return adapt(singleton)
}

export function adapt(sql: Sql): ChatDb {
  return {
    async rateTouch(userId) {
      const result = await one(sql`select chat_private.chat_rate_touch(${userId}) as result`)
      return {
        minuteCount: numberField(result, 'minute_count'),
        dayCount: numberField(result, 'day_count'),
        oldestMinute: typeof result.oldest_minute === 'string' ? result.oldest_minute : null,
      }
    },
    async budgetSpentUsd(day) {
      const rows = await sql<{ spent: number }[]>`
        select coalesce(gasto_usd, 0)::float8 as spent
        from chat_private.budget_daily
        where dia = ${day}::date
      `
      return Number(rows[0]?.spent ?? 0)
    },
    async reserveBudget(pedidoId, estimate, cap) {
      const result = await one(sql`
        select chat_private.chat_budget_reserve(${pedidoId}::uuid, ${estimate}, ${cap}) as result
      `)
      if (result.ok !== true) return { ok: false as const }
      const day = String(result.day ?? '').slice(0, 10)
      if (!day) throw new Error('budget sem dia')
      return { ok: true as const, day }
    },
    async commitBudget(pedidoId, actual) {
      const result = await one(sql`
        select chat_private.chat_budget_commit(${pedidoId}::uuid, ${actual}) as result
      `)
      if (result.ok !== true) throw new Error('budget commit recusado')
    },
    async releaseBudget(pedidoId) {
      await one(sql`
        select chat_private.chat_budget_release(${pedidoId}::uuid) as result
      `)
    },
    async acquirePaidLease(pedidoId, holdMs, _now, userId) {
      const seconds = Math.ceil(holdMs / 1000)
      if (userId) {
        try {
          const rows = await sql<{ ok: boolean }[]>`
            select chat_private.chat_paid_acquire_usuario(${userId}::uuid, ${pedidoId}::uuid, (${String(seconds)} || ' seconds')::interval) as ok
          `
          return rows[0]?.ok === true
        } catch (err) {
          if (!funcaoDeLeaseAusente(err)) throw err
        }
      }
      const rows = await sql<{ ok: boolean }[]>`
        select chat_private.chat_paid_acquire(${pedidoId}::uuid, (${String(seconds)} || ' seconds')::interval) as ok
      `
      return rows[0]?.ok === true
    },
    async releasePaidLease(pedidoId) {
      try {
        await sql`select chat_private.chat_paid_release_usuario(${pedidoId}::uuid)`
      } catch (err) {
        if (!funcaoDeLeaseAusente(err)) throw err
        await sql`select chat_private.chat_paid_release(${pedidoId}::uuid)`
      }
    },
    async reserveCredits(userId, modelo, pedidoId) {
      const result = await one(sql`select chat_private.chat_reserve_credits(${userId}::uuid, ${modelo}, ${pedidoId}::uuid) as result`)
      if (result.ok !== true) {
        const denied: ReserveDenied = {
          ok: false,
          code: 'sem_creditos',
          gratis_restantes: numberField(result, 'gratis_restantes'),
          pago: numberField(result, 'pago'),
        }
        return denied
      }
      const reservation: Reservation = {
        ok: true,
        userId,
        kind: result.kind === 'paid' ? 'paid' : 'free',
        cost: numberField(result, 'cost'),
        day: String(result.day).slice(0, 10),
        pedidoId,
        modelo: modelo as Modelo,
        gratis_restantes: numberField(result, 'gratis_restantes'),
        pago: numberField(result, 'pago'),
      }
      return reservation
    },
    async commitCredits(reservation) {
      const result = await one(sql`
        select chat_private.chat_commit_credits(
          ${reservation.userId}::uuid,
          ${reservation.modelo},
          ${reservation.kind},
          ${reservation.cost},
          ${reservation.day}::date,
          ${reservation.pedidoId}::uuid
        ) as result
      `)
      if (result.ok !== true) throw new Error('commit recusado')
      return {
        gratis_restantes: numberField(result, 'gratis_restantes'),
        pago: numberField(result, 'pago'),
      }
    },
    async releaseReserve(reservation) {
      const result = await one(sql`
        select chat_private.chat_release_reserve(
          ${reservation.userId}::uuid,
          ${reservation.modelo},
          ${reservation.kind},
          ${reservation.cost},
          ${reservation.day}::date,
          ${reservation.pedidoId}::uuid
        ) as result
      `)
      // {ok:true} liberou; {ok:true, noop:true} já não estava reservado. Os dois seguem.
      if (result.ok !== true) throw new Error('release recusado')
      if (result.noop === true) return null
      return {
        gratis_restantes: numberField(result, 'gratis_restantes'),
        pago: numberField(result, 'pago'),
      }
    },
    async chatContext(entityIds, query) {
      const rows = await sql<{ ctx: unknown }[]>`
        select public.chat_context(${entityIds}::text[], ${query}, 60, 40) as ctx
      `
      const ctx = rows[0]?.ctx
      const parsed = typeof ctx === 'string' ? JSON.parse(ctx) : ctx
      return parsed ?? { raizes: [], entidades: [], relacoes: [], fontes: [] }
    },
    async grafoCaminhos(raizes, opts) {
      return await pgGrafoCaminhos(sql, raizes, opts)
    },
    async fichasDensas(relacoes, max = 60) {
      const densas = await pgFichasDensas(sql, relacoes, max)
      // Mesma conexão, em sequência (pool max 1). 016 não devolve access_note.
      await preencherAcessoDasFichas(sql, densas)
      return densas
    },
    async insertLog(row: ChatLogInsert) {
      await sql`
        insert into chat_private.chat_logs
          (conversa_id, user_key, modelo, tokens_in, tokens_out, custo_usd, latencia_ms, entidades, status)
        values
          (${row.conversa_id}, ${row.user_key}, ${row.modelo}, ${row.tokens_in}, ${row.tokens_out},
           ${row.custo_usd}, ${row.latencia_ms}, ${row.entidades}::text[], ${row.status})
      `
    },
  }
}

async function one(query: PromiseLike<{ result?: unknown }[]>): Promise<Record<string, unknown>> {
  const rows = await query
  const value = rows[0]?.result
  if (typeof value === 'string') return JSON.parse(value) as Record<string, unknown>
  if (value && typeof value === 'object') return value as Record<string, unknown>
  return {}
}

function numberField(row: Record<string, unknown>, key: string): number {
  const value = Number(row[key] ?? 0)
  return Number.isFinite(value) ? value : 0
}

/** 42883: a migration 019 ainda não está no banco. Qualquer outro erro sobe. */
function funcaoDeLeaseAusente(err: unknown): boolean {
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code ?? '') : ''
  if (code === '42883') return true
  const message = err instanceof Error ? err.message : ''
  return /chat_paid_(acquire|release)_usuario/.test(message) && /does not exist|n[aã]o existe/i.test(message)
}

// A revisão pediu `where id = any(...)`. A PK de public.sources é source_id (001), não id.
// chat_fn herda SELECT: 002 concede SELECT em public a atlas_reader (RLS atlas_public_read);
// 004 faz GRANT atlas_reader TO chat_fn e não revoga esse SELECT.
async function preencherAcessoDasFichas(
  sql: Sql,
  densas: { fichas?: Array<{ evidencias?: Array<{ fonte?: { source_id?: string } | null }> }> },
): Promise<void> {
  const ids: string[] = []
  for (const ficha of densas.fichas ?? []) {
    for (const ev of ficha.evidencias ?? []) {
      const id = typeof ev?.fonte?.source_id === 'string' ? ev.fonte.source_id.trim() : ''
      if (id && !ids.includes(id)) ids.push(id)
    }
  }
  if (!ids.length) return
  const rows = await sql<{ id: string; access_note: string | null }[]>`
    select source_id as id, access_note
    from public.sources
    where source_id = any(${ids}::text[])
  `
  const notes = new Map<string, string | null>()
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !row.id) continue
    notes.set(row.id, typeof row.access_note === 'string' ? row.access_note : null)
  }
  for (const ficha of densas.fichas ?? []) {
    for (const ev of ficha.evidencias ?? []) {
      const id = typeof ev?.fonte?.source_id === 'string' ? ev.fonte.source_id.trim() : ''
      if (!id || !ev.fonte || !notes.has(id)) continue
      ;(ev.fonte as { acesso?: string | null }).acesso = notes.get(id) ?? null
    }
  }
}
