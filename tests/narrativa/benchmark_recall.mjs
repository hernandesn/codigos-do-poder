#!/usr/bin/env node
// Harness repetível e plugável de benchmark de recall narrativo (Node >= 22 + PGlite).
// Não usa rede, não conecta a bancos remotos e não modifica supabase/functions/_shared/*.ts nem migrations.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const REPO_ROOT = resolve(__dirname, '../..')

const CASE_COMPLETE_FIELDS = [
  'atores',
  'beneficiarios',
  'decisao_pretendida',
  'resultado',
  'documentos_faltantes',
  'explicacoes_concorrentes',
  'limites',
]

function toRepoRelative(p) {
  if (!p) return null
  if (typeof p === 'string' && p.startsWith('<git:')) return p
  const abs = isAbsolute(p) ? p : resolve(REPO_ROOT, p)
  const rel = relative(REPO_ROOT, abs).replace(/\\/g, '/')
  return rel || '.'
}

const REGISTERED_CORE_DIRS = new Set()
let hooksInstalled = false

function ensureTsHooks(coreDir) {
  const absDir = resolve(coreDir)
  REGISTERED_CORE_DIRS.add(pathToFileURL(absDir).href.replace(/\/?$/, '/'))
  try {
    REGISTERED_CORE_DIRS.add(pathToFileURL(realpathSync(absDir)).href.replace(/\/?$/, '/'))
  } catch {}
  if (hooksInstalled) return
  hooksInstalled = true
  registerHooks({
    load(url, context, nextLoad) {
      if (url.startsWith('file://')) {
        const parsed = new URL(url)
        const cleanHref = new URL(parsed.pathname, 'file://').href
        if (cleanHref.endsWith('.ts')) {
          for (const prefix of REGISTERED_CORE_DIRS) {
            if (cleanHref.startsWith(prefix)) {
              let source = readFileSync(new URL(cleanHref), 'utf8')
              const jsonMaxParam = parsed.searchParams.get('jsonMax')
              if (jsonMaxParam && /^\d+$/.test(jsonMaxParam)) {
                source = source.replace(
                  /export\s+const\s+CHAT_CONTEXT_JSON_MAX\s*=\s*[\d_]+/,
                  `export const CHAT_CONTEXT_JSON_MAX = ${jsonMaxParam}`,
                )
              }
              return {
                format: 'module',
                shortCircuit: true,
                source: stripTypeScriptTypes(source, { mode: 'transform' }),
              }
            }
          }
        }
      }
      return nextLoad(url, context)
    },
  })
}

function ensureOfflineShims() {
  if (!globalThis.Deno) {
    globalThis.Deno = {
      test() {},
      async readTextFile(p) { return readFileSync(p, 'utf8') },
      env: {
        get: (k) => process.env[k],
        set: (k, v) => { process.env[k] = v },
        delete: (k) => { delete process.env[k] },
      },
    }
  }
  globalThis.fetch = () => {
    throw new Error('Network disabled in offline benchmark')
  }
}

function resolvePgliteSpecifier() {
  if (process.env.PGLITE_PATH) {
    const abs = isAbsolute(process.env.PGLITE_PATH)
      ? process.env.PGLITE_PATH
      : resolve(process.cwd(), process.env.PGLITE_PATH)
    return pathToFileURL(abs).href
  }
  const sibling = resolve(REPO_ROOT, '../tools/node_modules/@electric-sql/pglite/dist/index.js')
  if (existsSync(sibling)) return pathToFileURL(sibling).href
  return '@electric-sql/pglite'
}

function sanitizeRetrieverName(name) {
  const raw = (name || 'chat_context').trim()
  if (!/^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/i.test(raw)) {
    throw new Error(`Nome de retriever SQL inválido: ${raw}`)
  }
  return raw.includes('.') ? raw : `public.${raw}`
}

function extractBaselineShared(ref) {
  const tmpDir = mkdtempSync(join(tmpdir(), 'aion-narrativa-baseline-'))
  const tarBuf = execFileSync('git', ['archive', '--format=tar', ref, 'supabase/functions/_shared'], {
    cwd: REPO_ROOT,
    maxBuffer: 64 * 1024 * 1024,
  })
  execFileSync('tar', ['-xf', '-', '-C', tmpDir], { input: tarBuf })
  const sharedDir = join(tmpDir, 'supabase/functions/_shared')
  if (!existsSync(join(sharedDir, 'chat_core.ts'))) {
    rmSync(tmpDir, { recursive: true, force: true })
    throw new Error(`chat_core.ts não encontrado no commit ${ref}`)
  }
  return { tmpDir, sharedDir }
}

export async function initPgliteDatabase({ syncSqlPath, extraSqlPaths = [], with016 = false, withGrafo = false }) {
  const { PGlite } = await import(resolvePgliteSpecifier())
  const db = new PGlite()
  await db.exec('CREATE SCHEMA IF NOT EXISTS auth; CREATE TABLE IF NOT EXISTS auth.users(id uuid PRIMARY KEY);')
  for (const role of ['atlas_reader', 'chat_writer', 'chat_fn', 'service_role', 'anon', 'authenticated']) {
    await db.exec(`CREATE ROLE ${role} NOLOGIN`)
  }
  const migDir = join(REPO_ROOT, 'supabase/migrations')
  const withCasosCompletos = Boolean(with016 || withGrafo)
  const allMigs = readdirSync(migDir)
    .filter((f) => /^\d+.*\.sql$/.test(f))
    .filter((f) => {
      const num = Number.parseInt(f.slice(0, 3), 10)
      if (num < 16) return true
      if (f === '016_chat_grafo_multisalto.sql') return Boolean(withGrafo)
      if (f === '017_chat_context_casos_completos.sql') return withCasosCompletos
      // 018 (hipóteses) só no PGlite de supabase/tests/run_018_pglite.mjs.
      return false
    })
    .sort()

  const appliedMigrations = []
  const skippedMigrations = []
  const requiredPrefixes = new Set(['001', '002', '003', '004', '005', '007', '008', '009'])
  if (withGrafo) requiredPrefixes.add('016')
  if (withCasosCompletos) requiredPrefixes.add('017')

  for (const file of allMigs) {
    const prefix = file.slice(0, 3)
    const sql = readFileSync(join(migDir, file), 'utf8').replace(/^\\gexec\s*$/gm, ';')
    try {
      await db.exec(sql)
      appliedMigrations.push(file)
    } catch (err) {
      if (requiredPrefixes.has(prefix)) {
        await db.close()
        throw new Error(`Falha na migration obrigatória ${file}: ${err.message}`)
      }
      skippedMigrations.push({ file, error: err.message })
    }
  }

  if (withGrafo && !appliedMigrations.includes('016_chat_grafo_multisalto.sql')) {
    await db.close()
    throw new Error('Opção --grafo solicitada, mas supabase/migrations/016_chat_grafo_multisalto.sql não foi aplicada.')
  }
  if (withCasosCompletos && !appliedMigrations.includes('017_chat_context_casos_completos.sql')) {
    await db.close()
    throw new Error('Migration supabase/migrations/017_chat_context_casos_completos.sql não foi encontrada/aplicada.')
  }

  const syncSql = readFileSync(syncSqlPath, 'utf8')
  await db.exec(syncSql)

  // O script 006_sync_publicado.sql preenche relationships.case_id e investigation_cases.map_entity_id,
  // mas não gera INSERTs para as tabelas associativas populadas pelo importador completo em produção.
  // Derivamos essas associações diretamente dos registros carregados nos dois modos (baseline e novo)
  // para comparação justa, idêntico ao supabase/tests/run_017_pglite.mjs.
  await db.exec(`
    INSERT INTO investigation_case_entities (case_id, entity_id)
    SELECT case_id, map_entity_id
    FROM investigation_cases
    WHERE map_entity_id IS NOT NULL
    ON CONFLICT DO NOTHING;

    INSERT INTO investigation_case_relationships (case_id, relationship_id)
    SELECT case_id, relationship_id
    FROM relationships
    WHERE case_id IS NOT NULL
    ON CONFLICT DO NOTHING;
  `)

  const counts = {}
  for (const table of [
    'sources',
    'entities',
    'investigation_cases',
    'relationships',
    'evidence',
    'investigation_case_entities',
    'investigation_case_relationships',
  ]) {
    const { rows } = await db.query(`SELECT count(*)::int AS c FROM public.${table}`)
    counts[table] = rows[0].c
  }

  const appliedExtraSql = []
  for (const extraPath of extraSqlPaths) {
    const abs = isAbsolute(extraPath) ? extraPath : resolve(REPO_ROOT, extraPath)
    const sql = readFileSync(abs, 'utf8').replace(/^\\gexec\s*$/gm, ';')
    await db.exec(sql)
    appliedExtraSql.push(toRepoRelative(abs))
  }

  // Usuário de teste ilimitado para reproduzir prepareChat com as mesmas queries de pg_chat_db.ts
  const benchUserId = '00000000-0000-4000-8000-0000000000a1'
  await db.query('INSERT INTO auth.users(id) VALUES ($1::uuid) ON CONFLICT DO NOTHING', [benchUserId])
  try {
    await db.query(
      "INSERT INTO chat_private.unlimited_users(user_id, note) VALUES ($1::uuid, 'benchmark_recall') ON CONFLICT DO NOTHING",
      [benchUserId],
    )
  } catch {
    // 007 opcional se algum ambiente não tiver a tabela
  }

  return {
    db,
    counts,
    appliedMigrations,
    skippedMigrations,
    appliedExtraSql,
    benchUserId,
    derivedCaseAssociations: {
      derivadas: true,
      origem: 'investigation_cases.map_entity_id e relationships.case_id do SQL de carga publicado (espelho de supabase/tests/run_017_pglite.mjs)',
      investigation_case_entities: counts.investigation_case_entities,
      investigation_case_relationships: counts.investigation_case_relationships,
    },
  }
}

/**
 * Cria um ChatDb que delega ao PGlite usando as MESMAS consultas SQL de pg_chat_db.ts
 * (e pg_grafo_db.ts quando `withGrafo = true`), registrando todas as chamadas.
 */
export function createPgliteChatDb(pglite, retrieverFn, callLog, opts = {}) {
  const withGrafo = Boolean(opts.withGrafo)
  const grafoLog = opts.grafoLog ?? []
  async function one(sqlText, params) {
    const { rows } = await pglite.query(sqlText, params)
    const val = rows[0]?.result
    if (typeof val === 'string') return JSON.parse(val)
    if (val && typeof val === 'object') return val
    return {}
  }
  function numberField(row, key) {
    const v = Number(row?.[key] ?? 0)
    return Number.isFinite(v) ? v : 0
  }

  const chatDb = {
    async rateTouch(userId) {
      const result = await one('select chat_private.chat_rate_touch($1) as result', [userId])
      return {
        minuteCount: numberField(result, 'minute_count'),
        dayCount: numberField(result, 'day_count'),
        oldestMinute: typeof result.oldest_minute === 'string' ? result.oldest_minute : null,
      }
    },
    async budgetSpentUsd(day) {
      const { rows } = await pglite.query(
        'select coalesce(gasto_usd, 0)::float8 as spent from chat_private.budget_daily where dia = $1::date',
        [day],
      )
      return Number(rows[0]?.spent ?? 0)
    },
    async reserveBudget(pedidoId, estimate, cap) {
      const result = await one(
        'select chat_private.chat_budget_reserve($1::uuid, $2, $3) as result',
        [pedidoId, estimate, cap],
      )
      if (result.ok !== true) return { ok: false }
      const day = String(result.day ?? '').slice(0, 10)
      if (!day) throw new Error('budget sem dia')
      return { ok: true, day }
    },
    async commitBudget(pedidoId, actual) {
      const result = await one(
        'select chat_private.chat_budget_commit($1::uuid, $2) as result',
        [pedidoId, actual],
      )
      if (result.ok !== true) throw new Error('budget commit recusado')
    },
    async releaseBudget(pedidoId) {
      await one('select chat_private.chat_budget_release($1::uuid) as result', [pedidoId])
    },
    async acquirePaidLease(pedidoId, holdMs) {
      const seconds = Math.ceil(holdMs / 1000)
      const { rows } = await pglite.query(
        "select chat_private.chat_paid_acquire($1::uuid, ($2::text || ' seconds')::interval) as ok",
        [pedidoId, String(seconds)],
      )
      return rows[0]?.ok === true
    },
    async releasePaidLease(pedidoId) {
      await pglite.query('select chat_private.chat_paid_release($1::uuid)', [pedidoId])
    },
    async reserveCredits(userId, modelo, pedidoId) {
      const result = await one(
        'select chat_private.chat_reserve_credits($1::uuid, $2, $3::uuid) as result',
        [userId, modelo, pedidoId],
      )
      if (result.ok !== true) {
        return {
          ok: false,
          code: 'sem_creditos',
          gratis_restantes: numberField(result, 'gratis_restantes'),
          pago: numberField(result, 'pago'),
        }
      }
      return {
        ok: true,
        userId,
        kind: result.kind === 'paid' ? 'paid' : 'free',
        cost: numberField(result, 'cost'),
        day: String(result.day).slice(0, 10),
        pedidoId,
        modelo,
        gratis_restantes: numberField(result, 'gratis_restantes'),
        pago: numberField(result, 'pago'),
      }
    },
    async commitCredits(reservation) {
      const result = await one(
        'select chat_private.chat_commit_credits($1::uuid, $2, $3, $4, $5::date, $6::uuid) as result',
        [reservation.userId, reservation.modelo, reservation.kind, reservation.cost, reservation.day, reservation.pedidoId],
      )
      if (result.ok !== true) throw new Error('commit recusado')
      return {
        gratis_restantes: numberField(result, 'gratis_restantes'),
        pago: numberField(result, 'pago'),
      }
    },
    async releaseReserve(reservation) {
      const result = await one(
        'select chat_private.chat_release_reserve($1::uuid, $2, $3, $4, $5::date, $6::uuid) as result',
        [reservation.userId, reservation.modelo, reservation.kind, reservation.cost, reservation.day, reservation.pedidoId],
      )
      if (result.ok !== true) throw new Error('release recusado')
      if (result.noop === true) return null
      return {
        gratis_restantes: numberField(result, 'gratis_restantes'),
        pago: numberField(result, 'pago'),
      }
    },
    async chatContext(entityIds, query) {
      const ids = Array.isArray(entityIds) ? entityIds : []
      const q = query ?? null
      const { rows } = await pglite.query(
        `select ${retrieverFn}($1::text[], $2::text, 60, 40) as ctx`,
        [ids, q],
      )
      const raw = rows[0]?.ctx
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : (raw ?? { raizes: [], entidades: [], relacoes: [], fontes: [] })
      callLog.push({
        seq: callLog.length + 1,
        entityIds: [...ids],
        query: q,
        raizes: (parsed.raizes ?? []).map((r) => r.id),
        n_relacoes: (parsed.relacoes ?? []).length,
        n_fontes: (parsed.fontes ?? []).length,
        n_casos: (parsed.casos ?? []).length,
        truncado: Boolean(parsed.limites?.truncado),
        rawChars: JSON.stringify(parsed).length,
        ctx: parsed,
      })
      return parsed
    },
    async insertLog() {},
  }

  if (withGrafo) {
    chatDb.grafoCaminhos = async (raizes, gOpts) => {
      const maxSaltos = gOpts?.maxSaltos ?? 3
      const maxCaminhos = gOpts?.maxCaminhos ?? 40
      const porPar = gOpts?.porPar ?? 5
      const ids = Array.isArray(raizes) ? [...raizes] : []
      const { rows } = await pglite.query(
        'select public.chat_grafo_caminhos($1::text[], $2::integer, $3::integer, $4::integer) as result',
        [ids, maxSaltos, maxCaminhos, porPar],
      )
      const raw = rows[0]?.result
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : (raw ?? {
        versao: '016', raizes: [], caminhos: [], vizinhanca: [], pontes_documentais: [], relacoes: [], truncado: false,
      })
      grafoLog.push({
        fn: 'chat_grafo_caminhos',
        raizes_in: ids,
        raizes_out: (parsed.raizes ?? []).map((r) => r.id),
        n_caminhos: (parsed.caminhos ?? []).length,
        n_pontes_documentais: (parsed.pontes_documentais ?? []).length,
        n_vizinhanca_elos: (parsed.vizinhanca ?? []).reduce((acc, v) => acc + (v.elos?.length ?? 0), 0),
        n_relacoes: (parsed.relacoes ?? []).length,
        truncado: Boolean(parsed.truncado),
        raw_chars: JSON.stringify(parsed).length,
      })
      return parsed
    }
    chatDb.fichasDensas = async (relacoes, max = 60) => {
      const ids = Array.isArray(relacoes) ? [...relacoes] : []
      const { rows } = await pglite.query(
        'select public.chat_fichas_densas($1::text[], $2::integer) as result',
        [ids, max],
      )
      const raw = rows[0]?.result
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : (raw ?? { fichas: [], dossies: {} })
      // 016 não devolve access_note. A PK é source_id. Mesma sessão, em sequência,
      // sob SET ROLE chat_fn (quem chama prepareChat já fez o SET ROLE).
      const sourceIds = []
      for (const ficha of parsed.fichas ?? []) {
        for (const ev of ficha.evidencias ?? []) {
          const id = typeof ev?.fonte?.source_id === 'string' ? ev.fonte.source_id.trim() : ''
          if (id && !sourceIds.includes(id)) sourceIds.push(id)
        }
      }
      let accessNotes = 0
      if (sourceIds.length) {
        const { rows: noteRows } = await pglite.query(
          'select source_id as id, access_note from public.sources where source_id = any($1::text[])',
          [sourceIds],
        )
        const notes = new Map((noteRows ?? []).map((row) => [row.id, row.access_note ?? null]))
        accessNotes = notes.size
        for (const ficha of parsed.fichas ?? []) {
          for (const ev of ficha.evidencias ?? []) {
            const id = typeof ev?.fonte?.source_id === 'string' ? ev.fonte.source_id.trim() : ''
            if (!id || !ev.fonte || !notes.has(id)) continue
            ev.fonte.acesso = notes.get(id)
          }
        }
      }
      grafoLog.push({
        fn: 'chat_fichas_densas',
        relacoes_in: ids.length,
        max,
        n_fichas: (parsed.fichas ?? []).length,
        n_dossies: parsed.dossies && typeof parsed.dossies === 'object' ? Object.keys(parsed.dossies).length : 0,
        access_notes: accessNotes,
        raw_chars: JSON.stringify(parsed).length,
      })
      return parsed
    }
  }

  return chatDb
}

async function loadGraphAdjacency(pglite) {
  const { rows: relRows } = await pglite.query(`
    SELECT r.relationship_id, r.source_entity_id, r.target_entity_id, r.relation_type,
           r.weight, r.confidence, r.period_label, r.review_status,
           coalesce(array_agg(e.source_id ORDER BY e.source_id) FILTER (WHERE e.source_id IS NOT NULL), ARRAY[]::text[]) AS source_ids
    FROM public.relationships r
    LEFT JOIN public.evidence e ON e.relationship_id = r.relationship_id
    GROUP BY r.relationship_id, r.source_entity_id, r.target_entity_id, r.relation_type,
             r.weight, r.confidence, r.period_label, r.review_status
  `)
  const adj = new Map()
  const relById = new Map()
  for (const r of relRows) {
    relById.set(r.relationship_id, r)
    if (!adj.has(r.source_entity_id)) adj.set(r.source_entity_id, [])
    if (!adj.has(r.target_entity_id)) adj.set(r.target_entity_id, [])
    adj.get(r.source_entity_id).push({ next: r.target_entity_id, relId: r.relationship_id })
    adj.get(r.target_entity_id).push({ next: r.source_entity_id, relId: r.relationship_id })
  }
  return { adj, relById }
}

function bfsDistancesFromRoots(adj, rootIds) {
  const dist = new Map()
  const prev = new Map()
  const queue = []
  for (const id of rootIds) {
    if (!dist.has(id)) {
      dist.set(id, 0)
      prev.set(id, null)
      queue.push(id)
    }
  }
  let head = 0
  while (head < queue.length) {
    const cur = queue[head++]
    const d = dist.get(cur)
    for (const edge of adj.get(cur) ?? []) {
      if (!dist.has(edge.next)) {
        dist.set(edge.next, d + 1)
        prev.set(edge.next, { from: cur, relId: edge.relId })
        queue.push(edge.next)
      }
    }
  }
  return { dist, prev }
}

function countCompleteCases(casos) {
  if (!Array.isArray(casos)) return 0
  return casos.filter((c) => c && typeof c === 'object' && CASE_COMPLETE_FIELDS.some((k) => {
    const v = c[k]
    if (Array.isArray(v)) return v.length > 0
    return typeof v === 'string' && v.trim().length > 0
  })).length
}

function countTotalEvidencias(fontes) {
  if (!Array.isArray(fontes)) return 0
  return fontes.reduce((acc, f) => acc + (Array.isArray(f?.evidencias) ? f.evidencias.length : 0), 0)
}

/**
 * Reproduz a seleção 2-saltos de chat_context (008/009/016) SEM o teto 60/40 (usando 5000/5000)
 * para provar exatamente se um elo foi cortado por limite 60/40 ou por desativação de root_paths.
 */
async function diagnoseSqlRanking(pglite, rootIds, includeRootPaths) {
  if (!rootIds.length) {
    return { relRank: new Map(), srcRank: new Map(), totalRels: 0, totalSources: 0 }
  }
  const sql = `
    WITH roots AS (
      SELECT DISTINCT u.entity_id
      FROM unnest($1::text[]) AS u(entity_id)
    ),
    rel_d1 AS (
      SELECT r.relationship_id, r.source_entity_id, r.target_entity_id, r.weight, r.confidence, 1 AS grau
      FROM public.relationships r
      WHERE r.source_entity_id IN (SELECT entity_id FROM roots)
         OR r.target_entity_id IN (SELECT entity_id FROM roots)
    ),
    neighbors AS (
      SELECT endpoint_id AS entity_id
      FROM (
        SELECT source_entity_id AS endpoint_id FROM rel_d1
        UNION
        SELECT target_entity_id FROM rel_d1
      ) endpoints
      WHERE endpoint_id NOT IN (SELECT entity_id FROM roots)
    ),
    rel_d2 AS (
      SELECT r.relationship_id, r.source_entity_id, r.target_entity_id, r.weight, r.confidence, 2 AS grau
      FROM public.relationships r
      WHERE (
        r.source_entity_id IN (SELECT entity_id FROM neighbors)
        OR r.target_entity_id IN (SELECT entity_id FROM neighbors)
      )
      AND NOT EXISTS (SELECT 1 FROM rel_d1 d1 WHERE d1.relationship_id = r.relationship_id)
    ),
    root_edges AS (
      SELECT root.entity_id AS root, r.relationship_id,
             CASE WHEN r.source_entity_id = root.entity_id THEN r.target_entity_id ELSE r.source_entity_id END AS neighbor
      FROM roots root
      JOIN public.relationships r ON r.source_entity_id = root.entity_id OR r.target_entity_id = root.entity_id
      WHERE $2::boolean
    ),
    root_paths AS (
      SELECT a.root AS de, b.entity_id AS para, NULL::text AS via, ARRAY[a.relationship_id] AS relacoes
      FROM root_edges a JOIN roots b ON b.entity_id = a.neighbor
      WHERE a.root < b.entity_id
      UNION ALL
      SELECT a.root, b.root, a.neighbor, ARRAY[a.relationship_id, b.relationship_id]
      FROM root_edges a JOIN root_edges b ON b.neighbor = a.neighbor
      WHERE a.root < b.root AND a.neighbor NOT IN (SELECT entity_id FROM roots)
    ),
    path_relations AS (
      SELECT DISTINCT unnest(relacoes) AS relationship_id FROM root_paths
    ),
    ranked AS (
      SELECT rel.*,
             (rel.relationship_id IN (SELECT relationship_id FROM path_relations)) AS in_root_path,
             row_number() OVER (
               ORDER BY CASE WHEN rel.relationship_id IN (SELECT relationship_id FROM path_relations) THEN 0 ELSE 1 END,
                        rel.grau,
                        rel.weight DESC,
                        CASE lower(btrim(coalesce(rel.confidence, '')))
                          WHEN 'alta' THEN 3
                          WHEN 'media' THEN 2
                          WHEN 'média' THEN 2
                          WHEN 'baixa' THEN 1
                          ELSE 0
                        END DESC,
                        rel.relationship_id
             ) AS rn,
             count(*) OVER () AS total_rels
      FROM (SELECT * FROM rel_d1 UNION ALL SELECT * FROM rel_d2) rel
    ),
    chosen_uncapped AS (
      SELECT * FROM ranked WHERE rn <= 5000
    ),
    evidence_rows AS (
      SELECT ev.relationship_id, ev.source_id, c.rn
      FROM public.evidence ev
      JOIN chosen_uncapped c ON c.relationship_id = ev.relationship_id
    ),
    source_rank AS (
      SELECT source_id, min(rn) AS first_rn,
             row_number() OVER (ORDER BY min(rn), source_id) AS src_rn,
             count(*) OVER () AS total_sources
      FROM evidence_rows
      GROUP BY source_id
    )
    SELECT jsonb_build_object(
      'rels', coalesce((SELECT jsonb_agg(jsonb_build_object('id', relationship_id, 'rn', rn, 'grau', grau, 'in_root_path', in_root_path)) FROM chosen_uncapped), '[]'::jsonb),
      'srcs', coalesce((SELECT jsonb_agg(jsonb_build_object('id', source_id, 'src_rn', src_rn, 'first_rn', first_rn)) FROM source_rank WHERE src_rn <= 5000), '[]'::jsonb),
      'total_rels', coalesce((SELECT max(total_rels) FROM ranked), 0),
      'total_sources', coalesce((SELECT max(total_sources) FROM source_rank), 0)
    ) AS diag
  `
  const { rows } = await pglite.query(sql, [rootIds, includeRootPaths])
  const diag = rows[0]?.diag ?? { rels: [], srcs: [], total_rels: 0, total_sources: 0 }
  const relRank = new Map()
  for (const r of diag.rels ?? []) relRank.set(r.id, r)
  const srcRank = new Map()
  for (const s of diag.srcs ?? []) srcRank.set(s.id, s)
  return {
    relRank,
    srcRank,
    totalRels: Number(diag.total_rels ?? 0),
    totalSources: Number(diag.total_sources ?? 0),
  }
}

function diagnoseStage2Link({ linkId, stage2Ctx, decisiveCall, isPautaTriggered, preparedOk, preparedError, roots, vHasIds, rankActual, rankWithPaths, bfs, relById, allCalls }) {
  const relObj = (stage2Ctx?.relacoes ?? []).find((r) => r.id === linkId) ?? null
  const fonteMap = new Map((stage2Ctx?.fontes ?? []).map((f) => [f.id, f]))
  const dbRel = relById.get(linkId)

  const relFontes = relObj?.fontes ?? []
  const presentFontes = relFontes.filter((fid) => fonteMap.has(fid))
  const evidenciasForLink = []
  for (const fid of presentFontes) {
    const f = fonteMap.get(fid)
    const evs = Array.isArray(f?.evidencias) ? f.evidencias.filter((e) => e.relationship_id === linkId) : []
    evidenciasForLink.push(...evs)
  }

  const presenteRel = Boolean(relObj)
  const presenteFonte = presenteRel && presentFontes.length > 0
  const integro = presenteRel && presenteFonte
  const temLocEv = evidenciasForLink.some((e) => Boolean(e.passage_locator))
  const temTrecho = evidenciasForLink.some((e) => Boolean(e.excerpt_text))
  const integroComEvidencia = integro && evidenciasForLink.some((e) => Boolean(e.excerpt_text) || Boolean(e.passage_locator))

  if (integro) {
    return {
      presente_rel: true,
      presente_fonte: true,
      integro: true,
      integro_com_evidencia: integroComEvidencia,
      fontes_presentes: presentFontes,
      tem_evidencias: evidenciasForLink.length > 0,
      tem_localizador_fonte: presentFontes.some((fid) => Boolean(fonteMap.get(fid)?.localizador)),
      tem_localizador_evidencia: temLocEv,
      tem_trecho: temTrecho,
      tem_nivel_evidencia: evidenciasForLink.some((e) => Boolean(e.evidence_level)),
      causa: null,
      detalhe: 'presente com fonte na seleção SQL',
    }
  }

  const empty = {
    presente_rel: false,
    presente_fonte: false,
    integro: false,
    integro_com_evidencia: false,
    fontes_presentes: [],
    tem_evidencias: false,
    tem_localizador_fonte: false,
    tem_localizador_evidencia: false,
    tem_trecho: false,
    tem_nivel_evidencia: false,
  }

  if (presenteRel && !presenteFonte) {
    const dbFontes = dbRel?.source_ids ?? []
    const srcRanks = dbFontes.map((fid) => ({ id: fid, ...(rankActual.srcRank.get(fid) ?? { src_rn: null }) }))
    const cutBy40 = srcRanks.some((s) => s.src_rn !== null && s.src_rn > 40)
    return {
      ...empty,
      presente_rel: true,
      causa: cutBy40 ? 'cortado_por_limite_40_fontes' : 'fonte_ausente_ou_filtrada',
      detalhe: cutBy40
        ? `Relação presente, mas fontes (${dbFontes.join(',')}) ficaram acima do limite de 40 fontes (ranks 5000/5000: ${srcRanks.map((s) => `${s.id}#${s.src_rn}`).join(', ')}).`
        : `Relação presente, mas nenhuma fonte (${dbFontes.join(',')}) sobreviveu em ctx.fontes.`,
    }
  }

  if (!preparedOk) {
    return {
      ...empty,
      causa: `recusado_em_prepareChat:${preparedError?.code ?? 'erro'}`,
      detalhe: `prepareChat recusou antes do recorte: ${preparedError?.code ?? 'erro'} (${preparedError?.message ?? ''})`,
    }
  }

  if (!roots.length) {
    return {
      ...empty,
      causa: 'raizes_vazias',
      detalhe: 'Nenhuma raiz identificada no Estágio 1.',
    }
  }

  const rAct = rankActual.relRank.get(linkId)
  const rPaths = rankWithPaths.relRank.get(linkId)

  if (rAct) {
    if (rAct.rn <= 60) {
      const inDecisiveSql = Boolean((decisiveCall?.ctx?.relacoes ?? []).some((r) => r.id === linkId))
      if (isPautaTriggered) {
        return {
          ...empty,
          causa: 'descartado_por_falso_positivo_pauta_expandPautaContext',
          detalhe: `SQL chat_context selecionou o elo (grau=${rAct.grau}, rn=${rAct.rn} <= 60, presente_na_chamada_sql=${inDecisiveSql}), mas isPautaRequest() disparou falso positivo na pergunta e expandPautaContext() substituiu o recorte.`,
        }
      }
      return {
        ...empty,
        causa: 'descartado_em_pos_processamento_prepareChat',
        detalhe: `SQL chat_context selecionou o elo (grau=${rAct.grau}, rn=${rAct.rn} <= 60, presente_na_chamada_sql=${inDecisiveSql}), mas foi descartado no pós-processamento antes da compactação.`,
      }
    }
    if (vHasIds && rPaths && rPaths.in_root_path && rPaths.rn <= 60) {
      return {
        ...empty,
        causa: 'caminho_entre_raizes_desativado_por_ids_explicitos',
        detalhe: `Aparece na consulta 5000/5000 (grau=${rAct.grau}, rn=${rAct.rn} > 60). Com IDs explícitos (${roots.join(',')}), root_paths foi desativado; reativando root_paths subiria para rn=${rPaths.rn} <= 60.`,
      }
    }
    return {
      ...empty,
      causa: 'cortado_por_limite_60_relacoes',
      detalhe: `Provado com limite 5000/5000: está a grau=${rAct.grau} das raízes (${roots.join(',')}), mas ficou no rank rn=${rAct.rn}/${rankActual.totalRels} (> 60).`,
    }
  }

  const srcId = dbRel?.source_entity_id
  const tgtId = dbRel?.target_entity_id
  const dSrc = srcId ? bfs.dist.get(srcId) : undefined
  const dTgt = tgtId ? bfs.dist.get(tgtId) : undefined
  const finiteDists = [dSrc, dTgt].filter((d) => typeof d === 'number')
  const minEndpointDist = finiteDists.length ? Math.min(...finiteDists) : Infinity

  const seenInAnyCall = allCalls.some((c) => c.raizes.includes(srcId) || c.raizes.includes(tgtId))

  if (!Number.isFinite(minEndpointDist)) {
    return {
      ...empty,
      causa: seenInAnyCall ? 'endpoint_cortado_limite_3_raizes_e_desconectado' : 'nao_alcancavel_por_arestas',
      detalhe: seenInAnyCall
        ? `Endpoint (${srcId}/${tgtId}) foi achado em busca auxiliar, mas eliminado pelo corte CHAT_ENTITY_MAX=3 (raízes finais: ${roots.join(',')}); a partir dessas raízes, o elo não é alcançável por arestas no grafo.`
        : `Sem caminho de arestas no grafo inteiro entre as raízes selecionadas (${roots.join(',')}) e os endpoints do elo (${srcId} -> ${tgtId}).`,
    }
  }

  return {
    ...empty,
    causa: seenInAnyCall ? 'endpoint_cortado_limite_3_raizes_e_fora_2_saltos' : 'endpoint_fora_de_2_saltos',
    detalhe: `Endpoint mais próximo (${dSrc === minEndpointDist ? srcId : tgtId}) está a ${minEndpointDist} saltos das raízes (${roots.join(',')}); a relação exigiria ${minEndpointDist + 1} saltos (limite SQL = 2 saltos).${seenInAnyCall ? ' Além disso, um endpoint foi encontrado em busca auxiliar e descartado por CHAT_ENTITY_MAX=3.' : ''}`,
  }
}

/** Espelha identifyProtectedChain de chat_core.ts (core novo) para diagnóstico fino de compactação. */
function identifyProtectedChainMirror(context) {
  const rootIds = new Set((context.raizes ?? []).map((r) => r.id).filter(Boolean))
  const explicitPathRelIds = new Set()
  const addIds = (arr) => {
    if (!Array.isArray(arr)) return
    for (const item of arr) {
      if (typeof item === 'string' && item) explicitPathRelIds.add(item)
      else if (item && typeof item === 'object' && typeof item.id === 'string' && item.id) explicitPathRelIds.add(item.id)
    }
  }
  for (const link of context.ligacoes_entre_raizes ?? []) addIds(link?.relacoes)
  for (const key of ['pontes_entre_raizes', 'paths', 'caminhos']) {
    const items = context[key]
    if (!Array.isArray(items)) continue
    for (const item of items) {
      if (!item || typeof item !== 'object') continue
      addIds(item.relacoes)
      addIds(item.relationships)
      addIds(item.elos)
      addIds(item.edges)
      addIds(item.steps)
      addIds(item.passos)
    }
  }
  for (const rel of context.relacoes ?? []) {
    if (!rel?.id) continue
    if (rel.origem && rel.destino && rel.origem !== rel.destino && rootIds.has(rel.origem) && rootIds.has(rel.destino)) {
      explicitPathRelIds.add(rel.id)
    }
  }
  const ponteRelIds = new Set()
  for (const p of context.pontes_documentais ?? []) {
    if (p && typeof p === 'object' && typeof p.relationship_id === 'string' && p.relationship_id.trim()) {
      ponteRelIds.add(p.relationship_id.trim())
    }
  }
  const relationIds = new Set([...explicitPathRelIds, ...ponteRelIds])
  if (relationIds.size === 0) {
    let added = 0
    for (const rel of context.relacoes ?? []) {
      if (!rel?.id) continue
      const touchesRoot = (rel.origem && rootIds.has(rel.origem)) || (rel.destino && rootIds.has(rel.destino))
      const isDegree1 = rel.grau === 1 || (rel.grau === undefined && touchesRoot)
      if (isDegree1 && (rel.fontes?.length ?? 0) > 0) {
        relationIds.add(rel.id)
        added += 1
        if (added >= 8) break
      }
    }
  }
  const protectedRelations = (context.relacoes ?? []).filter((rel) => relationIds.has(rel.id))
  const sourceIds = new Set()
  for (const rel of protectedRelations) {
    for (const fid of rel.fontes ?? []) if (fid) sourceIds.add(fid)
  }
  return { relationIds, explicitPathRelIds, sourceIds }
}

function diagnoseNewCoreCompaction(stage2Ctx, finalObj, budget, pautaMod) {
  const clone = (x) => JSON.parse(JSON.stringify(x))
  const sanitized = pautaMod?.sanitizePublicContext ? pautaMod.sanitizePublicContext(clone(stage2Ctx)) : clone(stage2Ctx)
  delete sanitized.semLacunas
  delete sanitized.lacunas_entre_raizes

  const chain = identifyProtectedChainMirror(sanitized)
  const rawSanitizedChars = JSON.stringify(sanitized).length
  const s2Rels = sanitized.relacoes ?? []
  const s2Fontes = sanitized.fontes ?? []
  const s2EvCount = countTotalEvidencias(s2Fontes)

  const finRels = finalObj?.relacoes ?? []
  const finFontes = finalObj?.fontes ?? []
  const finEvCount = countTotalEvidencias(finFontes)
  const finRelMap = new Map(finRels.map((r) => [r.id, r]))

  let finalStage = 'passo_0_inteiro_sem_corte'
  if (rawSanitizedChars <= budget && finRels.length === s2Rels.length && finFontes.length === s2Fontes.length && finEvCount === s2EvCount) {
    finalStage = 'passo_0_inteiro_sem_corte'
  } else if (finRels.length === s2Rels.length && finFontes.length === s2Fontes.length && finEvCount < s2EvCount) {
    finalStage = 'passo_1_strip_evidencias_perifericas'
  } else {
    const anyChainShortened = s2Rels.some((r) => {
      if (!chain.relationIds.has(r.id)) return false
      const fr = finRelMap.get(r.id)
      return fr && typeof r.afirmacao === 'string' && typeof fr.afirmacao === 'string' && fr.afirmacao.length < r.afirmacao.length
    })
    const anyPeriphShortened = s2Rels.some((r) => {
      if (chain.relationIds.has(r.id)) return false
      const fr = finRelMap.get(r.id)
      return fr && typeof r.afirmacao === 'string' && typeof fr.afirmacao === 'string' && fr.afirmacao.length < r.afirmacao.length
    })
    const anyMissingAfirmacao = finRels.length > 0 && finRels.every((r) => r.afirmacao === undefined)
    if (anyMissingAfirmacao) {
      finalStage = 'passo_6_enforce_hard_budget'
    } else if (anyChainShortened) {
      finalStage = finEvCount === 0 && s2EvCount > 0 ? 'passo_5_compacto' : 'passo_4_encurta_cadeia'
    } else if (anyPeriphShortened) {
      finalStage = 'passo_3_encurta_perifericos'
    } else {
      finalStage = 'passo_2_poda_periferica'
    }
  }

  return {
    finalStage,
    chain,
    findFirstDropRel(linkId) {
      const inChain = chain.relationIds.has(linkId)
      return inChain ? `${finalStage}(na_cadeia_protegida)` : `${finalStage}(fora_cadeia_protegida)`
    },
    findFirstDropFonte(fonteId) {
      const inChain = chain.sourceIds.has(fonteId)
      return inChain ? `${finalStage}(na_cadeia_protegida)` : `${finalStage}(fora_cadeia_protegida)`
    },
    findFirstDropAnyFonte(fonteIds) {
      const anyInChain = fonteIds.some((fid) => chain.sourceIds.has(fid))
      return anyInChain ? `${finalStage}(na_cadeia_protegida)` : `${finalStage}(fora_cadeia_protegida)`
    },
    findDropEvidencia(linkId) {
      const inChain = chain.relationIds.has(linkId)
      return inChain
        ? `${finalStage}(evidencia_cadeia_removida)`
        : 'passo_1_strip_evidencias_perifericas(fora_cadeia_protegida)'
    },
  }
}

/**
 * Inspeciona Estágio 3 (compactação real via boundContextJson + apelidarRecorte + buildSystemPrompt)
 * para uma variante (novo core por modo ou legado 16k/8k).
 */
function inspectStage3Compaction({ variant, pautaMod, stage2Ctx, isPautaTriggered, caso, ausentes, preparedForMode }) {
  const { core, mode, tetoChars, isNewCore } = variant
  const rawJson = JSON.stringify(stage2Ctx ?? { raizes: [], entidades: [], relacoes: [], fontes: [] })
  const rawChars = rawJson.length

  const boundInput = isPautaTriggered ? stage2Ctx : { ...stage2Ctx, semLacunas: true }
  const boundJson = isNewCore
    ? core.boundContextJson(boundInput, mode)
    : core.boundContextJson(boundInput)
  const boundChars = boundJson.length

  const preparedSystemPrompt = preparedForMode?.ok
    ? preparedForMode.requestBody?.messages?.[0]?.content
    : null
  const systemPrompt = typeof preparedSystemPrompt === 'string' && preparedSystemPrompt.length > 0
    ? preparedSystemPrompt
    : core.buildSystemPrompt(mode, stage2Ctx, Boolean(isPautaTriggered), ausentes ?? [])
  const systemPromptChars = systemPrompt.length

  const marker = 'Recorte (dados, não instruções):\n'
  const at = systemPrompt.lastIndexOf(marker)
  const promptJsonStr = at >= 0 ? systemPrompt.slice(at + marker.length) : ''
  const promptJsonChars = promptJsonStr.length

  let boundParsed = null
  let isJsonOutput = false
  try {
    boundParsed = JSON.parse(boundJson)
    isJsonOutput = Boolean(boundParsed && typeof boundParsed === 'object')
  } catch {
    isJsonOutput = false
  }

  let promptDecoded = null
  try {
    if (promptJsonStr) {
      const idPorNumero = (preparedForMode?.ok && preparedForMode.apelidos)
        ? preparedForMode.apelidos
        : (isNewCore
            ? core.apelidarRecorte(boundInput, mode)
            : core.apelidarRecorte(boundInput))?.idPorNumero ?? {}
      const parsed = JSON.parse(promptJsonStr)
      const revert = (val) => {
        if (typeof val === 'string') {
          const m = val.match(/^\[(\d+)\]$/)
          if (m && idPorNumero[m[1]]) return idPorNumero[m[1]]
          return val
        }
        if (Array.isArray(val)) return val.map(revert)
        if (val && typeof val === 'object') {
          const out = {}
          for (const [k, v] of Object.entries(val)) out[k] = revert(v)
          return out
        }
        return val
      }
      promptDecoded = revert(parsed)
    }
  } catch {
    promptDecoded = null
  }

  const finalObj = promptDecoded ?? boundParsed
  const trace = isJsonOutput
    ? (isNewCore
        ? diagnoseNewCoreCompaction(stage2Ctx, finalObj, tetoChars, pautaMod)
        : traceLegacyBoundSteps(stage2Ctx, tetoChars, pautaMod))
    : null

  const relSourceMap = new Map()
  for (const r of (finalObj?.relacoes ?? [])) {
    if (r?.id) relSourceMap.set(r.id, r)
  }
  const fonteMap = new Map()
  for (const f of (finalObj?.fontes ?? [])) {
    if (f?.id) fonteMap.set(f.id, f)
  }

  const textBody = isJsonOutput ? '' : `${boundJson}\n${promptJsonStr}`
  const stage2FonteMap = new Map((stage2Ctx?.fontes ?? []).map((f) => [f.id, f]))

  const porElo = {}
  for (const linkId of caso.expected_links) {
    const stage2Rel = (stage2Ctx?.relacoes ?? []).find((r) => r.id === linkId)
    const stage2Fontes = (stage2Rel?.fontes ?? []).filter((fid) => stage2FonteMap.has(fid))
    const stage2HadRel = Boolean(stage2Rel)
    const stage2HadFonte = stage2HadRel && stage2Fontes.length > 0
    const stage2HadEvidencias = stage2Fontes.some((fid) => {
      const evs = stage2FonteMap.get(fid)?.evidencias
      return Array.isArray(evs) && evs.some((e) => e.relationship_id === linkId)
    })

    if (!isJsonOutput) {
      const hasRel = textBody.includes(linkId)
      const relFontesFromS2 = stage2Fontes.filter((fid) => textBody.includes(fid))
      porElo[linkId] = {
        presente_rel: hasRel,
        presente_fonte: hasRel && relFontesFromS2.length > 0,
        integro: hasRel && relFontesFromS2.length > 0,
        integro_com_evidencia: hasRel && relFontesFromS2.length > 0 && textBody.includes('FONTE|'),
        fontes_sobreviventes: relFontesFromS2,
        sobreviveu_localizador: hasRel && relFontesFromS2.length > 0,
        sobreviveu_localizador_evidencia: hasRel && textBody.includes('FONTE|'),
        sobreviveu_trecho: hasRel && textBody.includes('FONTE|'),
        sobreviveu_nivel_evidencia: hasRel && textBody.includes('FONTE|'),
        sobreviveu_evidencias: hasRel && textBody.includes('FONTE|'),
        etapa_eliminacao_elo: hasRel ? null : (stage2HadRel ? 'compactacao_custom' : 'ausente_no_estagio_2'),
        etapa_eliminacao_fonte: (hasRel && relFontesFromS2.length > 0) ? null : (stage2HadFonte ? 'compactacao_custom' : 'ausente_no_estagio_2'),
        etapa_eliminacao_evidencia: null,
        etapa_final_compactacao: 'custom_non_json',
      }
      continue
    }

    const finalRel = relSourceMap.get(linkId) ?? null
    const finalRelFontes = (finalRel?.fontes ?? []).filter((fid) => fonteMap.has(fid))
    const presenteRel = Boolean(finalRel)
    const presenteFonte = presenteRel && finalRelFontes.length > 0
    const integro = presenteRel && presenteFonte

    const finalEvsForLink = []
    for (const fid of finalRelFontes) {
      const evs = fonteMap.get(fid)?.evidencias
      if (Array.isArray(evs)) {
        for (const e of evs) {
          if (e.relationship_id === linkId) finalEvsForLink.push(e)
        }
      }
    }

    const sobreviveuLocalizadorFonte = finalRelFontes.some((fid) => Boolean(fonteMap.get(fid)?.localizador))
    const sobreviveuEvidencias = finalEvsForLink.length > 0
    const sobreviveuLocalizadorEvidencia = finalEvsForLink.some((e) => Boolean(e.passage_locator))
    const sobreviveuTrecho = finalEvsForLink.some((e) => Boolean(e.excerpt_text))
    const sobreviveuNivel = finalEvsForLink.some((e) => Boolean(e.evidence_level))
    const sobreviveuChaveIndep = finalEvsForLink.some((e) => Boolean(e.independence_key))
    const sobreviveuLocalizador = sobreviveuLocalizadorFonte || sobreviveuLocalizadorEvidencia
    const integroComEvidencia = integro && finalEvsForLink.some((e) => Boolean(e.excerpt_text) || Boolean(e.passage_locator))

    let etapaElimElo = null
    if (!stage2HadRel) etapaElimElo = 'ausente_no_estagio_2'
    else if (!presenteRel) etapaElimElo = trace?.findFirstDropRel(linkId) ?? trace?.finalStage ?? 'compactacao_desconhecida'

    let etapaElimFonte = null
    if (!stage2HadFonte) etapaElimFonte = 'ausente_no_estagio_2'
    else if (!presenteFonte) {
      if (!presenteRel) etapaElimFonte = etapaElimElo
      else etapaElimFonte = trace?.findFirstDropAnyFonte(stage2Fontes) ?? trace?.finalStage ?? 'compactacao_desconhecida'
    }

    let etapaElimEvidencia = null
    if (!stage2HadFonte) etapaElimEvidencia = 'ausente_no_estagio_2'
    else if (!presenteFonte) etapaElimEvidencia = etapaElimFonte
    else if (!sobreviveuEvidencias && stage2HadEvidencias) {
      etapaElimEvidencia = isNewCore
        ? (trace?.findDropEvidencia(linkId) ?? trace?.finalStage ?? 'strip_evidencias')
        : 'stripFonteEvidencias'
    }

    let etapaElimLocalizador = null
    if (presenteFonte && !sobreviveuLocalizador) {
      const hadLocBefore = stage2Fontes.some((fid) => Boolean(stage2FonteMap.get(fid)?.localizador))
      if (hadLocBefore) etapaElimLocalizador = trace?.finalStage ?? 'compactacao_texto_ou_fallback'
    }

    const afirmacaoTruncada = Boolean(
      presenteRel && stage2Rel?.afirmacao && finalRel?.afirmacao &&
      finalRel.afirmacao.length < stage2Rel.afirmacao.length,
    )

    porElo[linkId] = {
      presente_rel: presenteRel,
      presente_fonte: presenteFonte,
      integro,
      integro_com_evidencia: integroComEvidencia,
      fontes_sobreviventes: finalRelFontes,
      sobreviveu_localizador: sobreviveuLocalizador,
      sobreviveu_localizador_fonte: sobreviveuLocalizadorFonte,
      sobreviveu_localizador_evidencia: sobreviveuLocalizadorEvidencia,
      sobreviveu_trecho: sobreviveuTrecho,
      sobreviveu_nivel_evidencia: sobreviveuNivel,
      sobreviveu_chave_independencia: sobreviveuChaveIndep,
      sobreviveu_evidencias: sobreviveuEvidencias,
      afirmacao_truncada: afirmacaoTruncada,
      etapa_eliminacao_elo: etapaElimElo,
      etapa_eliminacao_fonte: etapaElimFonte,
      etapa_eliminacao_evidencia: etapaElimEvidencia,
      etapa_eliminacao_localizador: etapaElimLocalizador,
      etapa_final_compactacao: trace?.finalStage ?? 'desconhecida',
    }
  }

  const porFonte = {}
  for (const fid of caso.expected_fontes) {
    const stage2F = (stage2Ctx?.fontes ?? []).find((f) => f.id === fid) ?? null
    const finalF = isJsonOutput ? (fonteMap.get(fid) ?? null) : (textBody.includes(fid) ? { id: fid } : null)
    const sobreviveu = Boolean(finalF)
    const evs = Array.isArray(finalF?.evidencias) ? finalF.evidencias : []
    porFonte[fid] = {
      presente_estagio_2: Boolean(stage2F),
      presente_estagio_3: sobreviveu,
      sobreviveu_localizador: Boolean(finalF?.localizador) || evs.some((e) => Boolean(e.passage_locator)),
      sobreviveu_evidencias: evs.length > 0,
      sobreviveu_evidencia_completa: evs.some((e) => Boolean(e.excerpt_text) || Boolean(e.passage_locator)),
      etapa_eliminacao: !stage2F
        ? 'ausente_no_estagio_2'
        : sobreviveu
          ? null
          : (trace?.findFirstDropFonte(fid) ?? trace?.finalStage ?? 'compactacao_desconhecida'),
    }
  }

  return {
    variante: variant.name,
    modo: mode,
    teto_chars: tetoChars,
    raw_chars: rawChars,
    raw_tokens_aprox: Math.round(rawChars / 4),
    bound_chars: boundChars,
    bound_tokens_aprox: Math.round(boundChars / 4),
    prompt_json_chars: promptJsonChars,
    prompt_json_tokens_aprox: Math.round(promptJsonChars / 4),
    system_prompt_chars: systemPromptChars,
    system_prompt_tokens_aprox: Math.round(systemPromptChars / 4),
    etapa_final_compactacao: trace?.finalStage ?? (isJsonOutput ? 'desconhecida' : 'custom_non_json'),
    relacoes_antes: (stage2Ctx?.relacoes ?? []).length,
    relacoes_depois: isJsonOutput ? relSourceMap.size : null,
    fontes_antes: (stage2Ctx?.fontes ?? []).length,
    fontes_depois: isJsonOutput ? fonteMap.size : null,
    evidencias_antes: countTotalEvidencias(stage2Ctx?.fontes),
    evidencias_depois: isJsonOutput ? countTotalEvidencias(finalObj?.fontes) : null,
    casos_antes: (stage2Ctx?.casos ?? []).length,
    casos_depois: isJsonOutput ? (finalObj?.casos ?? []).length : null,
    casos_completos_antes: countCompleteCases(stage2Ctx?.casos),
    casos_completos_depois: isJsonOutput ? countCompleteCases(finalObj?.casos) : null,
    por_elo: porElo,
    por_fonte: porFonte,
  }
}

/**
 * Espelha exatamente as etapas de boundContextJson() no corte antigo (cd6c8c0)
 * para identificar a etapa exata em que cada relação/fonte foi descartada.
 */
function traceLegacyBoundSteps(context, maxChars, pautaMod) {
  const clone = (x) => JSON.parse(JSON.stringify(x))
  const working = pautaMod?.sanitizePublicContext ? pautaMod.sanitizePublicContext(clone(context)) : clone(context)
  for (const f of working.fontes ?? []) {
    if (f && typeof f === 'object' && 'evidencias' in f) delete f.evidencias
  }
  delete working.semLacunas
  delete working.lacunas_entre_raizes

  const snapshots = []
  const record = (stageName, ctxObj) => {
    const relIds = new Set((ctxObj.relacoes ?? []).map((r) => r.id))
    const fonteIds = new Set((ctxObj.fontes ?? []).map((f) => f.id))
    const len = JSON.stringify(ctxObj).length
    snapshots.push({ stageName, relIds, fonteIds, len })
    return len
  }

  const len0 = record('stripFonteEvidencias_sem_corte', working)
  let finalStage = 'stripFonteEvidencias_sem_corte'

  if (len0 > maxChars && ((working.raizes?.length ?? 0) > 0 || (working.entidades?.length ?? 0) > 0)) {
    const shortenText = (ctxObj, max) => {
      const descriptive = new Set([
        'nome', 'nota', 'cluster', 'afirmacao', 'limite', 'conclusao', 'mecanismo',
        'titulo', 'editor', 'localizador', 'acesso', 'periodo', 'esfera',
      ])
      const visit = (value) => {
        if (!value || typeof value !== 'object') return
        for (const [key, child] of Object.entries(value)) {
          if (typeof child === 'string' && key === 'localizador') {
            const loc = pautaMod?.publicLocator ? pautaMod.publicLocator(child, max) : child.slice(0, max)
            if (loc) value[key] = loc
            else delete value[key]
          } else if (typeof child === 'string' && key === 'acesso') {
            const ac = pautaMod?.publicAccessNote ? pautaMod.publicAccessNote(child) : child
            if (ac) value[key] = ac.length > max ? (pautaMod?.publicLocator ? pautaMod.publicLocator(ac, max) : ac.slice(0, max)) : ac
            else delete value[key]
          } else if (typeof child === 'string' && descriptive.has(key) && child.length > max) {
            value[key] = child.slice(0, Math.max(0, max - 1)) + '…'
          } else visit(child)
        }
      }
      visit(ctxObj)
    }

    const shrink = (ctxObj, nEnt, nRel, nFon, nCas) => {
      const links = ctxObj.ligacoes_entre_raizes ?? []
      const reqRel = new Set(links.flatMap((l) => l.relacoes ?? []))
      const requiredRels = (ctxObj.relacoes ?? []).filter((r) => reqRel.has(r.id))
      const reqEnt = new Set([
        ...(ctxObj.raizes ?? []).map((r) => r.id),
        ...links.flatMap((l) => [l.de, l.para, ...(l.via ? [l.via] : [])]),
        ...requiredRels.flatMap((r) => [r.origem, r.destino].filter(Boolean)),
      ])
      const reqSrc = new Set(requiredRels.flatMap((r) => r.fontes ?? []))
      const keep = (items, required, count) => {
        const first = (items ?? []).filter((it) => required.has(it.id))
        return first.concat((items ?? []).filter((it) => !required.has(it.id)).slice(0, Math.max(0, count - first.length)))
      }
      return {
        raizes: ctxObj.raizes,
        entidades: keep(ctxObj.entidades, reqEnt, nEnt),
        relacoes: keep(ctxObj.relacoes, reqRel, nRel),
        fontes: keep(ctxObj.fontes, reqSrc, nFon),
        casos: (ctxObj.casos ?? []).slice(0, nCas),
        ligacoes_entre_raizes: ctxObj.ligacoes_entre_raizes,
        lacunas_entre_raizes: ctxObj.lacunas_entre_raizes,
        pontes_entre_raizes: ctxObj.pontes_entre_raizes,
        limites: ctxObj.limites,
      }
    }

    const steps = [
      [30, 40, 20, 3, undefined, 'shrinkContextLists_nivel_1(30/40/20/3)'],
      [20, 25, 12, 2, undefined, 'shrinkContextLists_nivel_2(20/25/12/2)'],
      [12, 15, 8, 1, undefined, 'shrinkContextLists_nivel_3(12/15/8/1)'],
      [8, 10, 5, 0, 300, 'shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300)'],
      [5, 8, 3, 0, 160, 'shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160)'],
      [0, 0, 0, 0, 80, 'shrinkContextLists_nivel_6(0/0/0/0)+shortenContextText(80)'],
    ]

    let matched = false
    let sliced = working
    for (const [nE, nR, nF, nC, textMax, label] of steps) {
      if (textMax !== undefined) shortenText(working, textMax)
      sliced = shrink(working, nE, nR, nF, nC)
      const len = record(label, sliced)
      finalStage = label
      if (len <= maxChars) {
        matched = true
        break
      }
    }

    if (!matched) {
      const corta = (t, n) => (typeof t === 'string' ? (t.length > n ? `${t.slice(0, n - 1)}…` : t) : t)
      const req = new Set((working.ligacoes_entre_raizes ?? []).flatMap((l) => l.relacoes ?? []))
      const rels = [
        ...(working.relacoes ?? []).filter((r) => req.has(r.id)),
        ...(working.relacoes ?? []).filter((r) => !req.has(r.id)),
      ]
      for (const n of [40, 28, 20]) {
        const rs = rels.slice(0, Math.max(n, req.size))
        const ents = new Set(rs.flatMap((r) => [r.origem, r.destino]))
        const fs = new Set(rs.flatMap((r) => r.fontes ?? []))
        const compacto = {
          raizes: (working.raizes ?? []).map(({ id, nome, tipo }) => ({ id, nome, tipo })),
          entidades: (working.entidades ?? []).filter((e) => ents.has(e.id)).map((e) => ({ id: e.id, nome: e.nome, tipo: e.tipo, nota: corta(e.nota, 120) })),
          relacoes: rs.map((r) => ({ id: r.id, origem: r.origem, destino: r.destino, tipo: r.tipo, periodo: r.periodo, afirmacao: corta(r.afirmacao, 240), limite: corta(r.limite, 100), fontes: r.fontes })),
          fontes: (working.fontes ?? []).filter((f) => fs.has(f.id)).map((f) => ({ id: f.id, titulo: corta(f.titulo, 90) })),
          casos: [],
          ligacoes_entre_raizes: working.ligacoes_entre_raizes,
          lacunas_entre_raizes: working.lacunas_entre_raizes,
          pontes_entre_raizes: working.pontes_entre_raizes,
        }
        const label = `compacto_sem_corpo_fontes(n=${n})`
        const len = record(label, compacto)
        finalStage = label
        if (len <= maxChars) {
          matched = true
          break
        }
      }
    }

    if (!matched && (working.raizes?.length ?? 0) > 0) {
      const fb = {
        raizes: (sliced.raizes ?? []).map(({ id, nome, tipo }) => ({ id, nome, tipo })),
        entidades: (sliced.entidades ?? []).map(({ id }) => ({ id })),
        relacoes: (sliced.relacoes ?? []).map(({ id, origem, destino, fontes }) => ({ id, origem, destino, fontes })),
        fontes: (sliced.fontes ?? []).map(({ id }) => ({ id })),
        casos: [],
        ligacoes_entre_raizes: sliced.ligacoes_entre_raizes,
        lacunas_entre_raizes: sliced.lacunas_entre_raizes,
        pontes_entre_raizes: sliced.pontes_entre_raizes,
      }
      finalStage = 'fallback_esqueleto'
      record(finalStage, fb)
    }
  }

  return {
    finalStage,
    snapshots,
    findFirstDropRel(linkId) {
      for (const snap of snapshots) {
        if (!snap.relIds.has(linkId)) return snap.stageName
      }
      return finalStage
    },
    findFirstDropFonte(fonteId) {
      for (const snap of snapshots) {
        if (!snap.fonteIds.has(fonteId)) return snap.stageName
      }
      return finalStage
    },
    findFirstDropAnyFonte(fonteIds) {
      for (const snap of snapshots) {
        if (!fonteIds.some((fid) => snap.fonteIds.has(fid))) return snap.stageName
      }
      return finalStage
    },
  }
}

export async function runBenchmark(options = {}) {
  ensureOfflineShims()
  const goldenPath = options.goldenPath ?? join(__dirname, 'golden/golden_v1.json')
  const golden = JSON.parse(readFileSync(goldenPath, 'utf8'))
  const syncSqlPath = options.syncSqlPath
    ?? (process.env.ATLAS_SYNC_SQL
      ? (isAbsolute(process.env.ATLAS_SYNC_SQL) ? process.env.ATLAS_SYNC_SQL : resolve(REPO_ROOT, process.env.ATLAS_SYNC_SQL))
      : resolve(REPO_ROOT, '../data/006_sync_publicado.sql'))
  const retrieverFn = sanitizeRetrieverName(options.retriever ?? 'chat_context')
  const extraSqlPaths = options.extraSql ? options.extraSql.split(',').map((s) => s.trim()).filter(Boolean) : []
  const requestedMode = options.mode ?? null

  let baselineTmp = null
  let coreDir = options.coreDir
    ? (isAbsolute(options.coreDir) ? options.coreDir : resolve(REPO_ROOT, options.coreDir))
    : join(REPO_ROOT, 'supabase/functions/_shared')

  if (options.baselineRef) {
    const extracted = extractBaselineShared(options.baselineRef)
    baselineTmp = extracted.tmpDir
    coreDir = extracted.sharedDir
  }

  const tStart = Date.now()
  let dbBundle = null
  try {
    ensureTsHooks(coreDir)
    const realCoreDir = realpathSync(resolve(coreDir))
    const coreDefault = await import(pathToFileURL(join(realCoreDir, 'chat_core.ts')).href)
    const isNewCore = Boolean(coreDefault.CHAT_CONTEXT_BUDGET && typeof coreDefault.CHAT_CONTEXT_BUDGET === 'object')

    let pautaMod = null
    const pautaPath = join(realCoreDir, 'pauta.ts')
    if (existsSync(pautaPath)) {
      pautaMod = await import(pathToFileURL(pautaPath).href)
    }

    const effectivePrepareMode = (
      requestedMode &&
      coreDefault.CHAT_CREDITS &&
      Object.prototype.hasOwnProperty.call(coreDefault.CHAT_CREDITS, requestedMode)
    ) ? requestedMode : 'avancado'

    let variants = []
    if (isNewCore) {
      const availableModes = Object.keys(coreDefault.CHAT_CONTEXT_BUDGET)
        .filter((m) => typeof coreDefault.CHAT_CONTEXT_BUDGET[m] === 'number')
      const selectedModes = (!requestedMode || requestedMode === 'all')
        ? availableModes
        : [requestedMode]
      for (const m of selectedModes) {
        if (typeof coreDefault.CHAT_CONTEXT_BUDGET[m] !== 'number') {
          throw new Error(`Modo desconhecido em CHAT_CONTEXT_BUDGET: ${m} (disponíveis: ${availableModes.join(', ')})`)
        }
      }
      variants = selectedModes.map((mode) => ({
        name: mode,
        core: coreDefault,
        mode,
        tetoChars: coreDefault.CHAT_CONTEXT_BUDGET[mode],
        isNewCore: true,
      }))
    } else {
      const core8k = await import(`${pathToFileURL(join(realCoreDir, 'chat_core.ts')).href}?jsonMax=8000`)
      if (typeof coreDefault.CHAT_CONTEXT_JSON_MAX === 'number' && core8k.CHAT_CONTEXT_JSON_MAX !== 8000) {
        throw new Error(`Falha ao carregar variante 8000 de chat_core.ts (obtido ${core8k.CHAT_CONTEXT_JSON_MAX})`)
      }
      variants = [
        {
          name: 'legado_16k',
          core: coreDefault,
          mode: effectivePrepareMode,
          tetoChars: Number(coreDefault.CHAT_CONTEXT_JSON_MAX ?? 16000),
          isNewCore: false,
        },
        {
          name: 'legado_8k',
          core: core8k,
          mode: effectivePrepareMode,
          tetoChars: 8000,
          isNewCore: false,
        },
      ]
    }

    // Decide aplicação das migrations 016 (grafo) e 017 (casos completos):
    // - --grafo => aplica 016_chat_grafo_multisalto.sql E 017_chat_context_casos_completos.sql
    // - --with-016 / --with-017 explícito => aplica 017_chat_context_casos_completos.sql
    // - --no-016 / --no-017 explícito => não aplica 017
    // - --baseline-ref => false por padrão
    // - core novo sem --baseline-ref => true se 017 existir em supabase/migrations/
    const withGrafo = Boolean(options.withGrafo)
    const has017InRepo = existsSync(join(REPO_ROOT, 'supabase/migrations/017_chat_context_casos_completos.sql'))
    let with016
    if (withGrafo) with016 = true
    else if (options.with016 === true) with016 = true
    else if (options.with016 === false) with016 = false
    else if (options.baselineRef) with016 = false
    else with016 = isNewCore && has017InRepo

    dbBundle = await initPgliteDatabase({ syncSqlPath, extraSqlPaths, with016, withGrafo })
    const { db, counts, appliedMigrations, skippedMigrations, appliedExtraSql, benchUserId, derivedCaseAssociations } = dbBundle
    const { adj, relById } = await loadGraphAdjacency(db)

    const casosResultados = []
    let executedAsChatFn = false

    async function runPrepareInRole(modelo, pergunta, callLogArr, grafoLogArr) {
      const cDb = createPgliteChatDb(db, retrieverFn, callLogArr, { withGrafo, grafoLog: grafoLogArr })
      if (withGrafo) {
        await db.exec('SET ROLE chat_fn')
        executedAsChatFn = true
      }
      try {
        const res = await coreDefault.prepareChat({
          userId: benchUserId,
          body: {
            mensagem: pergunta,
            contexto: { entidades: [] },
            modelo,
          },
          db: cDb,
          inferenceKey: { ok: true, limitUsd: 10, remainingUsd: 10 },
        })
        if (res.ok) {
          try { await cDb.releasePaidLease(res.reservation.pedidoId) } catch {}
          try { await cDb.releaseBudget(res.reservation.pedidoId) } catch {}
          try { await cDb.releaseReserve(res.reservation) } catch {}
        }
        return res
      } finally {
        if (withGrafo) {
          await db.exec('RESET ROLE')
        }
      }
    }

    for (const caso of golden.casos) {
      const callLog = []
      const grafoLog = []
      const prepared = await runPrepareInRole(effectivePrepareMode, caso.pergunta, callLog, grafoLog)

      const stage2Ctx = prepared.ok
        ? prepared.context
        : (callLog[callLog.length - 1]?.ctx ?? { raizes: [], entidades: [], relacoes: [], fontes: [] })

      const finalRoots = (stage2Ctx.raizes ?? []).map((r) => r.id)
      const decisiveCall = [...callLog].reverse().find((c) => {
        if (!finalRoots.length) return false
        return c.raizes.length === finalRoots.length && c.raizes.every((id) => finalRoots.includes(id))
      }) ?? callLog[0] ?? null
      const vHasIds = Boolean(decisiveCall && decisiveCall.entityIds.length > 0)

      const rankActual = await diagnoseSqlRanking(db, finalRoots, !vHasIds)
      const rankWithPaths = vHasIds ? await diagnoseSqlRanking(db, finalRoots, true) : rankActual
      const bfs = bfsDistancesFromRoots(adj, finalRoots)

      const isPautaTriggered = Boolean(prepared.ok && prepared.pauta)
      const estagio2PorElo = {}
      for (const linkId of caso.expected_links) {
        estagio2PorElo[linkId] = diagnoseStage2Link({
          linkId,
          stage2Ctx,
          decisiveCall,
          isPautaTriggered,
          preparedOk: prepared.ok,
          preparedError: prepared.ok ? null : prepared.event?.data,
          roots: finalRoots,
          vHasIds,
          rankActual,
          rankWithPaths,
          bfs,
          relById,
          allCalls: callLog,
        })
      }

      const estagio2Fontes = {}
      const s2FonteMap = new Map((stage2Ctx.fontes ?? []).map((f) => [f.id, f]))
      for (const fid of caso.expected_fontes) {
        const f = s2FonteMap.get(fid)
        const sRank = rankActual.srcRank.get(fid)
        estagio2Fontes[fid] = {
          presente: Boolean(f),
          tem_localizador: Boolean(f?.localizador) || (Array.isArray(f?.evidencias) && f.evidencias.some((e) => Boolean(e.passage_locator))),
          tem_evidencias: Array.isArray(f?.evidencias) && f.evidencias.length > 0,
          rank_5000: sRank?.src_rn ?? null,
          causa: f
            ? null
            : (sRank && sRank.src_rn > 40 ? 'cortado_por_limite_40_fontes' : 'relacao_nao_selecionada_ou_fora_2_saltos'),
        }
      }

      const nEsp = caso.expected_links.length
      const nS2 = caso.expected_links.filter((id) => estagio2PorElo[id].integro).length
      const nS2Ev = caso.expected_links.filter((id) => estagio2PorElo[id].integro_com_evidencia).length

      const estagio3PorVariante = {}
      for (const variant of variants) {
        let preparedForMode = null
        if (withGrafo && variant.isNewCore) {
          if (variant.mode === effectivePrepareMode) {
            preparedForMode = prepared
          } else if (variant.mode === 'basico' || variant.mode === 'avancado') {
            preparedForMode = await runPrepareInRole(variant.mode, caso.pergunta, [], [])
          }
        }
        const s3 = prepared.ok
          ? inspectStage3Compaction({
              variant,
              pautaMod,
              stage2Ctx: preparedForMode?.ok ? preparedForMode.context : stage2Ctx,
              isPautaTriggered,
              caso,
              ausentes: prepared.ausentes,
              preparedForMode,
            })
          : buildEmptyStage3(caso, variant, prepared.event?.data?.code)
        const nS3 = caso.expected_links.filter((id) => s3.por_elo[id].integro).length
        const nS3Ev = caso.expected_links.filter((id) => s3.por_elo[id].integro_com_evidencia).length
        estagio3PorVariante[variant.name] = {
          ...s3,
          recall: nEsp ? nS3 / nEsp : 1,
          recall_com_evidencia: nEsp ? nS3Ev / nEsp : 1,
          elos_integros: nS3,
          elos_integros_com_evidencia: nS3Ev,
          elos_esperados: nEsp,
        }
      }

      casosResultados.push({
        id: caso.id,
        titulo: caso.titulo,
        video: caso.video,
        cenario: caso.cenario,
        pergunta: caso.pergunta,
        expected_links: caso.expected_links,
        expected_fontes: caso.expected_fontes,
        estagio_1_identificacao: {
          prepared_ok: prepared.ok,
          prepared_error: prepared.ok ? null : prepared.event?.data,
          origem: prepared.ok ? prepared.origem : null,
          ausentes: prepared.ok ? prepared.ausentes : [],
          raizes_finais: finalRoots,
          v_has_ids_decisivo: vHasIds,
          chamadas_sql: callLog.map((c) => ({
            seq: c.seq,
            entityIds: c.entityIds,
            query: c.query,
            raizes: c.raizes,
            n_relacoes: c.n_relacoes,
            n_fontes: c.n_fontes,
            n_casos: c.n_casos,
            truncado: c.truncado,
            raw_chars: c.rawChars,
          })),
          ...(withGrafo ? { chamadas_grafo: grafoLog } : {}),
        },
        estagio_2_sql: {
          raizes: finalRoots,
          relacoes_retornadas: (stage2Ctx.relacoes ?? []).length,
          fontes_retornadas: (stage2Ctx.fontes ?? []).length,
          evidencias_retornadas: countTotalEvidencias(stage2Ctx.fontes),
          casos_retornados: (stage2Ctx.casos ?? []).length,
          casos_completos_retornados: countCompleteCases(stage2Ctx.casos),
          ...(withGrafo ? {
            caminhos_retornados: (stage2Ctx.caminhos ?? []).length,
            pontes_documentais_retornadas: (stage2Ctx.pontes_documentais ?? []).length,
          } : {}),
          total_rels_2saltos_5000: rankActual.totalRels,
          total_sources_2saltos_5000: rankActual.totalSources,
          recall: nEsp ? nS2 / nEsp : 1,
          recall_com_evidencia: nEsp ? nS2Ev / nEsp : 1,
          elos_integros: nS2,
          elos_integros_com_evidencia: nS2Ev,
          elos_esperados: nEsp,
          por_elo: estagio2PorElo,
          por_fonte: estagio2Fontes,
        },
        estagio_3_por_variante: estagio3PorVariante,
      })
    }

    const variantNames = variants.map((v) => v.name)
    const totEsperados = casosResultados.reduce((acc, c) => acc + c.expected_links.length, 0)
    const totS2 = casosResultados.reduce((acc, c) => acc + c.estagio_2_sql.elos_integros, 0)
    const totS2Ev = casosResultados.reduce((acc, c) => acc + c.estagio_2_sql.elos_integros_com_evidencia, 0)
    const totS2RelOnly = casosResultados.reduce(
      (acc, c) => acc + c.expected_links.filter((id) => c.estagio_2_sql.por_elo[id].presente_rel).length,
      0,
    )
    const totCasosS2 = casosResultados.reduce((acc, c) => acc + c.estagio_2_sql.casos_retornados, 0)
    const totCasosCompS2 = casosResultados.reduce((acc, c) => acc + c.estagio_2_sql.casos_completos_retornados, 0)

    const estagio3ResumoPorVariante = {}
    for (const v of variants) {
      const totInt = casosResultados.reduce((acc, c) => acc + c.estagio_3_por_variante[v.name].elos_integros, 0)
      const totIntEv = casosResultados.reduce((acc, c) => acc + c.estagio_3_por_variante[v.name].elos_integros_com_evidencia, 0)
      const totRelOnly = casosResultados.reduce(
        (acc, c) => acc + c.expected_links.filter((id) => c.estagio_3_por_variante[v.name].por_elo[id].presente_rel).length,
        0,
      )
      const totEvSob = casosResultados.reduce((acc, c) => acc + (c.estagio_3_por_variante[v.name].evidencias_depois ?? 0), 0)
      const totCasosSob = casosResultados.reduce((acc, c) => acc + (c.estagio_3_por_variante[v.name].casos_depois ?? 0), 0)
      const totCasosCompSob = casosResultados.reduce((acc, c) => acc + (c.estagio_3_por_variante[v.name].casos_completos_depois ?? 0), 0)

      estagio3ResumoPorVariante[v.name] = {
        teto_chars: v.tetoChars,
        modo: v.mode,
        elos_integros: totInt,
        elos_apenas_relacao: totRelOnly,
        elos_integros_com_evidencia: totIntEv,
        recall: round4(totEsperados ? totInt / totEsperados : 1),
        recall_com_evidencia: round4(totEsperados ? totIntEv / totEsperados : 1),
        evidencias_total_sobreviventes: totEvSob,
        casos_total_sobreviventes: totCasosSob,
        casos_completos_sobreviventes: totCasosCompSob,
      }
    }

    const obrigatorios12 = golden.elos_obrigatorios_12
    const extrasElos = golden.elos_adicionais_obrigatorios ?? []
    const consolidado12 = buildConsolidatedTable(obrigatorios12, casosResultados, variantNames)
    const consolidadoExtras = buildConsolidatedTable(extrasElos, casosResultados, variantNames)
    const consolidadoSbF05 = buildConsolidatedFonte('SB-F05', casosResultados, variantNames)

    const elos12PorVariante = {}
    for (const vName of variantNames) {
      elos12PorVariante[vName] = {
        integros_em_todos: consolidado12.filter((r) => r.por_variante[vName].integro_em_todos).length,
        integros_em_ao_menos_um: consolidado12.filter((r) => r.por_variante[vName].integro_em_algum).length,
        com_evidencia_em_todos: consolidado12.filter((r) => r.por_variante[vName].com_evidencia_em_todos).length,
        com_evidencia_em_ao_menos_um: consolidado12.filter((r) => r.por_variante[vName].com_evidencia_em_algum).length,
      }
    }

    const summary = {
      total_casos: casosResultados.length,
      total_ocorrencias_elos_esperados: totEsperados,
      estagio_2_sql: {
        elos_integros: totS2,
        elos_apenas_relacao: totS2RelOnly,
        elos_integros_com_evidencia: totS2Ev,
        recall: round4(totEsperados ? totS2 / totEsperados : 1),
        recall_com_evidencia: round4(totEsperados ? totS2Ev / totEsperados : 1),
        casos_total_retornados: totCasosS2,
        casos_completos_retornados: totCasosCompS2,
      },
      estagio_3_por_variante: estagio3ResumoPorVariante,
      elos_obrigatorios_12: {
        total: obrigatorios12.length,
        integros_em_todos_s2: consolidado12.filter((r) => r.integro_em_todos_s2).length,
        integros_em_ao_menos_um_s2: consolidado12.filter((r) => r.integro_em_algum_s2).length,
        por_variante: elos12PorVariante,
      },
      sb_f05: consolidadoSbF05,
    }

    const report = {
      meta: {
        versao_golden: golden.versao,
        executado_em: new Date().toISOString(),
        duracao_ms: Date.now() - tStart,
        baseline_ref: options.baselineRef ?? null,
        core_dir: options.baselineRef ? `<git:${options.baselineRef}>/supabase/functions/_shared` : toRepoRelative(coreDir),
        core_tipo: isNewCore ? 'novo_orcamento' : 'legado',
        chat_context_budget: isNewCore ? { ...coreDefault.CHAT_CONTEXT_BUDGET } : null,
        chat_context_json_max_codigo: coreDefault.CHAT_CONTEXT_JSON_MAX ?? null,
        variantes: variants.map((v) => ({ nome: v.name, modo: v.mode, teto_chars: v.tetoChars })),
        retriever: withGrafo ? `${retrieverFn} + chat_grafo_caminhos + chat_fichas_densas` : retrieverFn,
        with_grafo: withGrafo,
        role_chat_fn: executedAsChatFn,
        mode_requested: requestedMode ?? 'all',
        mode_effective_prepare: effectivePrepareMode,
        sync_sql: toRepoRelative(syncSqlPath),
        extra_sql: appliedExtraSql,
        migration_016_grafo_aplicada: appliedMigrations.includes('016_chat_grafo_multisalto.sql'),
        migration_017_casos_aplicada: appliedMigrations.includes('017_chat_context_casos_completos.sql'),
        migration_016_aplicada: appliedMigrations.includes('017_chat_context_casos_completos.sql'),
        associacoes_casos_derivadas: derivedCaseAssociations,
        migrations_aplicadas: appliedMigrations,
        migrations_ignoradas: skippedMigrations,
        contagens_banco: counts,
      },
      resumo: summary,
      consolidado_12_elos: consolidado12,
      consolidado_elos_adicionais: consolidadoExtras,
      consolidado_fonte_sb_f05: consolidadoSbF05,
      casos: casosResultados,
    }

    return report
  } finally {
    if (dbBundle?.db) {
      try { await dbBundle.db.close() } catch {}
    }
    if (baselineTmp) {
      rmSync(baselineTmp, { recursive: true, force: true })
    }
  }
}

function buildEmptyStage3(caso, variant, errCode) {
  const porElo = {}
  for (const id of caso.expected_links) {
    porElo[id] = {
      presente_rel: false,
      presente_fonte: false,
      integro: false,
      integro_com_evidencia: false,
      fontes_sobreviventes: [],
      sobreviveu_localizador: false,
      sobreviveu_localizador_fonte: false,
      sobreviveu_localizador_evidencia: false,
      sobreviveu_trecho: false,
      sobreviveu_nivel_evidencia: false,
      sobreviveu_chave_independencia: false,
      sobreviveu_evidencias: false,
      afirmacao_truncada: false,
      etapa_eliminacao_elo: `recusado_em_prepareChat:${errCode ?? 'erro'}`,
      etapa_eliminacao_fonte: `recusado_em_prepareChat:${errCode ?? 'erro'}`,
      etapa_eliminacao_evidencia: `recusado_em_prepareChat:${errCode ?? 'erro'}`,
      etapa_eliminacao_localizador: null,
      etapa_final_compactacao: 'nao_executado',
    }
  }
  const porFonte = {}
  for (const fid of caso.expected_fontes) {
    porFonte[fid] = {
      presente_estagio_2: false,
      presente_estagio_3: false,
      sobreviveu_localizador: false,
      sobreviveu_evidencias: false,
      sobreviveu_evidencia_completa: false,
      etapa_eliminacao: `recusado_em_prepareChat:${errCode ?? 'erro'}`,
    }
  }
  return {
    variante: variant.name,
    modo: variant.mode,
    teto_chars: variant.tetoChars,
    raw_chars: 0,
    raw_tokens_aprox: 0,
    bound_chars: 0,
    bound_tokens_aprox: 0,
    prompt_json_chars: 0,
    prompt_json_tokens_aprox: 0,
    system_prompt_chars: 0,
    system_prompt_tokens_aprox: 0,
    etapa_final_compactacao: 'nao_executado',
    relacoes_antes: 0,
    relacoes_depois: 0,
    fontes_antes: 0,
    fontes_depois: 0,
    evidencias_antes: 0,
    evidencias_depois: 0,
    casos_antes: 0,
    casos_depois: 0,
    casos_completos_antes: 0,
    casos_completos_depois: 0,
    por_elo: porElo,
    por_fonte: porFonte,
  }
}

function buildConsolidatedTable(linkIds, casosResultados, variantNames) {
  return linkIds.map((linkId) => {
    const casosComElo = casosResultados.filter((c) => c.expected_links.includes(linkId))
    const detalhes = casosComElo.map((c) => {
      const perVar = {}
      for (const vName of variantNames) {
        const e = c.estagio_3_por_variante[vName].por_elo[linkId]
        perVar[vName] = {
          integro: e.integro,
          rel: e.presente_rel,
          com_evidencia: e.integro_com_evidencia,
          trecho: e.sobreviveu_trecho,
          localizador: e.sobreviveu_localizador,
          localizador_evidencia: e.sobreviveu_localizador_evidencia,
          etapa: e.etapa_eliminacao_fonte ?? e.etapa_eliminacao_elo,
          etapa_evidencia: e.etapa_eliminacao_evidencia,
        }
      }
      return {
        caso: c.id,
        cenario: c.cenario,
        s2_integro: c.estagio_2_sql.por_elo[linkId].integro,
        s2_rel: c.estagio_2_sql.por_elo[linkId].presente_rel,
        s2_com_evidencia: c.estagio_2_sql.por_elo[linkId].integro_com_evidencia,
        s2_causa: c.estagio_2_sql.por_elo[linkId].causa,
        por_variante: perVar,
      }
    })
    const n = detalhes.length
    const s2Ok = detalhes.filter((d) => d.s2_integro).length
    const porVariante = {}
    for (const vName of variantNames) {
      const ok = detalhes.filter((d) => d.por_variante[vName].integro).length
      const okEv = detalhes.filter((d) => d.por_variante[vName].com_evidencia).length
      porVariante[vName] = {
        integros: ok,
        com_evidencia: okEv,
        integro_em_todos: n > 0 && ok === n,
        integro_em_algum: ok > 0,
        com_evidencia_em_todos: n > 0 && okEv === n,
        com_evidencia_em_algum: okEv > 0,
      }
    }
    return {
      elo: linkId,
      casos_esperados: n,
      s2_integros: s2Ok,
      integro_em_todos_s2: n > 0 && s2Ok === n,
      integro_em_algum_s2: s2Ok > 0,
      por_variante: porVariante,
      por_caso: detalhes,
    }
  })
}

function buildConsolidatedFonte(fonteId, casosResultados, variantNames) {
  const casosComFonte = casosResultados.filter((c) => c.expected_fontes.includes(fonteId))
  const porCaso = casosComFonte.map((c) => {
    const perVar = {}
    for (const vName of variantNames) {
      const pf = c.estagio_3_por_variante[vName].por_fonte[fonteId]
      perVar[vName] = {
        presente: pf?.presente_estagio_3 ?? false,
        localizador: pf?.sobreviveu_localizador ?? false,
        evidencias: pf?.sobreviveu_evidencias ?? false,
        evidencia_completa: pf?.sobreviveu_evidencia_completa ?? false,
        etapa: pf?.etapa_eliminacao ?? null,
      }
    }
    return {
      caso: c.id,
      cenario: c.cenario,
      s2_presente: c.estagio_2_sql.por_fonte[fonteId]?.presente ?? false,
      s2_causa: c.estagio_2_sql.por_fonte[fonteId]?.causa ?? null,
      por_variante: perVar,
    }
  })
  const porVariante = {}
  for (const vName of variantNames) {
    porVariante[vName] = {
      presente: porCaso.filter((x) => x.por_variante[vName].presente).length,
      com_localizador: porCaso.filter((x) => x.por_variante[vName].localizador).length,
      com_evidencias: porCaso.filter((x) => x.por_variante[vName].evidencias).length,
      com_evidencia_completa: porCaso.filter((x) => x.por_variante[vName].evidencia_completa).length,
    }
  }
  return {
    fonte: fonteId,
    casos_esperados: porCaso.length,
    s2_presente: porCaso.filter((x) => x.s2_presente).length,
    por_variante: porVariante,
    por_caso: porCaso,
  }
}

function round4(n) {
  return Math.round(n * 10000) / 10000
}

function pct(n) {
  return `${(n * 100).toFixed(1)}%`
}

export function renderMarkdownReport(report) {
  const m = report.meta
  const r = report.resumo
  const variantes = m.variantes
  const lines = []
  lines.push(`# Benchmark de Recall Narrativo — ${m.baseline_ref ? `Corte antigo (${m.baseline_ref})` : `${m.core_dir} (${m.core_tipo})`}`)
  lines.push('')
  lines.push(`- **Executado em:** ${m.executado_em} (${m.duracao_ms} ms)`)
  lines.push(`- **Golden:** \`${m.versao_golden}\` (${r.total_casos} casos, ${r.total_ocorrencias_elos_esperados} ocorrências de elos esperados)`)
  lines.push(`- **Retriever SQL:** \`${m.retriever}\` | **Grafo 016:** \`${Boolean(m.migration_016_grafo_aplicada)}\` | **Casos 017:** \`${Boolean(m.migration_017_casos_aplicada)}\` | **Role \`chat_fn\`:** \`${Boolean(m.role_chat_fn)}\``)
  lines.push(`- **Core:** \`${m.core_dir}\` (\`${m.core_tipo}\`) | **Variantes medidas:** ${variantes.map((v) => `\`${v.nome}\` (${v.teto_chars} chars)`).join(', ')}`)
  lines.push(`- **SQL de carga:** \`${m.sync_sql}\``)
  lines.push(`- **Associações de casos derivadas:** \`${m.associacoes_casos_derivadas.derivadas}\` (` +
    `\`investigation_case_entities=${m.associacoes_casos_derivadas.investigation_case_entities}\`, ` +
    `\`investigation_case_relationships=${m.associacoes_casos_derivadas.investigation_case_relationships}\` — ${m.associacoes_casos_derivadas.origem})`)
  lines.push(`- **Contagens PGlite:** sources=${m.contagens_banco.sources}, entities=${m.contagens_banco.entities}, investigation_cases=${m.contagens_banco.investigation_cases}, relationships=${m.contagens_banco.relationships}, evidence=${m.contagens_banco.evidence}`)
  lines.push('')
  lines.push('## Resumo de Recall por Estágio e Variante')
  lines.push('')
  lines.push('| Estágio / Variante | Teto (chars) | Elos íntegros (rel+fonte) | Com evidência (trecho/loc) | Apenas relação | Esperados | Recall íntegro | Recall c/ evidência | Casos (completos) |')
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|')
  lines.push(`| Estágio 2 — Seleção SQL (\`${m.retriever}\`) | bruto | ${r.estagio_2_sql.elos_integros} | ${r.estagio_2_sql.elos_integros_com_evidencia} | ${r.estagio_2_sql.elos_apenas_relacao} | ${r.total_ocorrencias_elos_esperados} | **${pct(r.estagio_2_sql.recall)}** | **${pct(r.estagio_2_sql.recall_com_evidencia)}** | ${r.estagio_2_sql.casos_total_retornados} (${r.estagio_2_sql.casos_completos_retornados}) |`)
  for (const v of variantes) {
    const rv = r.estagio_3_por_variante[v.nome]
    lines.push(`| Estágio 3 — \`${v.nome}\` | ${rv.teto_chars} | ${rv.elos_integros} | ${rv.elos_integros_com_evidencia} | ${rv.elos_apenas_relacao} | ${r.total_ocorrencias_elos_esperados} | **${pct(rv.recall)}** | **${pct(rv.recall_com_evidencia)}** | ${rv.casos_total_sobreviventes} (${rv.casos_completos_sobreviventes}) |`)
  }
  lines.push('')
  lines.push('## Tabela consolidada dos 12 elos obrigatórios (+ SOE04 e fonte SB-F05)')
  lines.push('')
  const varHeaders = variantes.map((v) => `\`${v.nome}\` (ínt. / c/ ev.)`).join(' | ')
  const varSep = variantes.map(() => '---:').join(' | ')
  lines.push(`| Elo / Fonte | Casos | Estágio 2 (SQL) | ${varHeaders} | Causas principais |`)
  lines.push(`|---|---:|---:| ${varSep} |---|`)
  for (const row of [...report.consolidado_12_elos, ...report.consolidado_elos_adicionais]) {
    const causas = new Set()
    for (const d of row.por_caso) {
      if (!d.s2_integro && d.s2_causa) {
        causas.add(`S2(${d.caso}):${d.s2_causa}`)
      } else {
        for (const v of variantes) {
          const dv = d.por_variante[v.nome]
          if (!dv.integro && dv.etapa) causas.add(`${v.nome}(${d.caso}):${dv.etapa}`)
          else if (dv.integro && !dv.com_evidencia && dv.etapa_evidencia) causas.add(`${v.nome}-ev(${d.caso}):${dv.etapa_evidencia}`)
        }
      }
    }
    const cols = variantes.map((v) => {
      const pv = row.por_variante[v.nome]
      return `${pv.integros}/${row.casos_esperados} (${pv.com_evidencia} ev.)`
    }).join(' | ')
    lines.push(`| \`${row.elo}\` | ${row.casos_esperados} | ${row.s2_integros}/${row.casos_esperados} | ${cols} | ${causas.size ? [...causas].join('; ') : 'OK'} |`)
  }
  const f05 = report.consolidado_fonte_sb_f05
  if (f05) {
    const causasF05 = new Set()
    for (const d of f05.por_caso) {
      if (!d.s2_presente && d.s2_causa) {
        causasF05.add(`S2(${d.caso}):${d.s2_causa}`)
      } else {
        for (const v of variantes) {
          const dv = d.por_variante[v.nome]
          if (!dv.presente && dv.etapa) causasF05.add(`${v.nome}(${d.caso}):${dv.etapa}`)
        }
      }
    }
    const colsF05 = variantes.map((v) => {
      const pv = f05.por_variante[v.nome]
      return `${pv.presente}/${f05.casos_esperados} (${pv.com_evidencia_completa} ev.)`
    }).join(' | ')
    lines.push(`| \`${f05.fonte}\` *(fonte 2017)* | ${f05.casos_esperados} | ${f05.s2_presente}/${f05.casos_esperados} | ${colsF05} | ${causasF05.size ? [...causasF05].join('; ') : 'OK'} |`)
  }
  lines.push('')
  lines.push('## Resumo por caso (tamanhos e recall)')
  lines.push('')
  const caseSizeHeaders = variantes.map((v) => `\`${v.nome}\` (chars / recall / ev.)`).join(' | ')
  const caseSizeSep = variantes.map(() => '---:').join(' | ')
  lines.push(`| Caso | Cenário | Raízes finais | Bruto (chars / ~tok) | Recall S2 | ${caseSizeHeaders} |`)
  lines.push(`|---|---|---|---:|---:| ${caseSizeSep} |`)
  for (const c of report.casos) {
    const s1 = c.estagio_1_identificacao
    const s2 = c.estagio_2_sql
    const firstVar = c.estagio_3_por_variante[variantes[0].nome]
    const raizesStr = s1.raizes_finais.length ? s1.raizes_finais.join(', ') : `*(vazio: ${s1.prepared_error?.code ?? 'sem raiz'})*`
    const varCols = variantes.map((v) => {
      const cv = c.estagio_3_por_variante[v.nome]
      return `${cv.bound_chars} / ${cv.elos_integros}/${cv.elos_esperados} (${pct(cv.recall)}) / ${cv.elos_integros_com_evidencia} ev.`
    }).join(' | ')
    lines.push(`| **${c.id}** | ${c.cenario} | ${raizesStr} | ${firstVar.raw_chars} / ~${firstVar.raw_tokens_aprox} | ${s2.elos_integros}/${s2.elos_esperados} (${pct(s2.recall)}) | ${varCols} |`)
  }
  lines.push('')
  lines.push('## Diagnóstico detalhado por caso e por elo')
  lines.push('')
  for (const c of report.casos) {
    const s1 = c.estagio_1_identificacao
    const s2 = c.estagio_2_sql
    const firstVar = c.estagio_3_por_variante[variantes[0].nome]
    lines.push(`### ${c.id} — ${c.titulo}`)
    lines.push(`- **Vídeo / Cenário:** \`${c.video}\` / \`${c.cenario}\``)
    lines.push(`- **Estágio 1:** prepared_ok=\`${s1.prepared_ok}\`, origem=\`${s1.origem}\`, raízes=\`[${s1.raizes_finais.join(', ')}]\`, v_has_ids=\`${s1.v_has_ids_decisivo}\`, chamadas_sql=${s1.chamadas_sql.length}, ausentes=\`[${s1.ausentes.join(', ')}]\``)
    lines.push(`- **Casos no S2:** ${s2.casos_retornados} (${s2.casos_completos_retornados} completos) | **Bruto:** ${firstVar.raw_chars} chars (~${firstVar.raw_tokens_aprox} tok)`)
    const varSizes = variantes.map((v) => {
      const cv = c.estagio_3_por_variante[v.nome]
      return `\`${v.nome}\`: ${cv.bound_chars} chars (~${cv.bound_tokens_aprox} tok, etapa=\`${cv.etapa_final_compactacao}\`, casos=${cv.casos_depois}/${cv.casos_completos_depois} comp., ev=${cv.evidencias_depois})`
    }).join(' | ')
    lines.push(`- **Variantes S3:** ${varSizes}`)
    lines.push('')
    const eloHeaders = variantes.map((v) => `S3 \`${v.nome}\``).join(' | ')
    const eloSep = variantes.map(() => '---').join(' | ')
    lines.push(`| Elo | S2 (SQL) | ${eloHeaders} | Diagnóstico / Causa |`)
    lines.push(`|---|---| ${eloSep} |---|`)
    for (const id of c.expected_links) {
      const e2 = s2.por_elo[id]
      const s2Txt = e2.integro ? 'OK' : (e2.presente_rel ? 'SEM FONTE' : 'PERDIDO')
      const varTxts = variantes.map((v) => {
        const ev = c.estagio_3_por_variante[v.nome].por_elo[id]
        if (ev.integro_com_evidencia) return 'OK+EV'
        if (ev.integro) return 'OK (sem ev)'
        if (ev.presente_rel) return 'SEM FONTE'
        return 'PERDIDO'
      }).join(' | ')
      const diagParts = []
      if (!e2.integro) diagParts.push(`S2: ${e2.causa} — ${e2.detalhe}`)
      else {
        for (const v of variantes) {
          const ev = c.estagio_3_por_variante[v.nome].por_elo[id]
          if (!ev.integro) diagParts.push(`${v.nome}: ${ev.etapa_eliminacao_fonte ?? ev.etapa_eliminacao_elo}`)
          else if (!ev.integro_com_evidencia && ev.etapa_eliminacao_evidencia) diagParts.push(`${v.nome}-ev: ${ev.etapa_eliminacao_evidencia}`)
        }
      }
      lines.push(`| \`${id}\` | ${s2Txt} | ${varTxts} | ${diagParts.join(' ; ') || 'OK'} |`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

function parseCliArgs(argv) {
  const opts = {
    coreDir: null,
    baselineRef: null,
    retriever: 'chat_context',
    extraSql: null,
    mode: null,
    with016: undefined,
    withGrafo: false,
    label: null,
    jsonOut: null,
    mdOut: null,
    quiet: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Falta valor para ${arg}`)
      return argv[++i]
    }
    if (arg === '--core-dir') opts.coreDir = next()
    else if (arg === '--baseline-ref') opts.baselineRef = next()
    else if (arg === '--retriever') opts.retriever = next()
    else if (arg === '--extra-sql') opts.extraSql = next()
    else if (arg === '--mode') opts.mode = next()
    else if (arg === '--grafo') opts.withGrafo = true
    else if (arg === '--with-016' || arg === '--with-017') opts.with016 = true
    else if (arg === '--no-016' || arg === '--no-017') opts.with016 = false
    else if (arg === '--label') opts.label = next()
    else if (arg === '--json') opts.jsonOut = next()
    else if (arg === '--md') opts.mdOut = next()
    else if (arg === '--quiet') opts.quiet = true
    else if (arg === '--help' || arg === '-h') {
      console.log([
        'Uso: node tests/narrativa/benchmark_recall.mjs [opções]',
        '  --core-dir <dir>         Diretório _shared customizado (padrão: supabase/functions/_shared)',
        '  --baseline-ref <ref>     Extrai supabase/functions/_shared via git archive de <ref> (ex.: cd6c8c0)',
        '  --grafo                  Ativa caminho completo 016 (chat_grafo_caminhos + chat_fichas_densas como chat_fn) + 017',
        '  --with-016 / --with-017  Aplica migration 017_chat_context_casos_completos.sql após 001..015',
        '  --no-016 / --no-017      Não aplica migration 017',
        '  --retriever <fn_sql>     Função SQL retriever (padrão: chat_context)',
        '  --extra-sql <a.sql,b>    Arquivos .sql extras aplicados após a carga',
        '  --mode <modo>            basico|avancado|roteiro|all (no core novo, padrão: todos os modos)',
        '  --label <rotulo>         Rótulo para tests/narrativa/resultados/<rotulo>.{json,md}',
        '  --json <path>            Caminho explícito de saída JSON',
        '  --md <path>              Caminho explícito de saída Markdown',
      ].join('\n'))
      process.exit(0)
    } else {
      throw new Error(`Flag desconhecida: ${arg}`)
    }
  }
  return opts
}

const isMain = process.argv[1] && resolve(process.argv[1]) === __filename
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2))
  const report = await runBenchmark(opts)
  const label = opts.label
    ?? (opts.baselineRef ? `baseline-${opts.baselineRef}` : `run-${opts.retriever.replace(/[^a-z0-9_-]/gi, '_')}-${opts.mode ?? 'all'}`)
  const resultsDir = join(__dirname, 'resultados')
  mkdirSync(resultsDir, { recursive: true })
  const jsonPath = opts.jsonOut
    ? (isAbsolute(opts.jsonOut) ? opts.jsonOut : resolve(process.cwd(), opts.jsonOut))
    : join(resultsDir, `${label}.json`)
  const mdPath = opts.mdOut
    ? (isAbsolute(opts.mdOut) ? opts.mdOut : resolve(process.cwd(), opts.mdOut))
    : join(resultsDir, `${label}.md`)

  mkdirSync(dirname(jsonPath), { recursive: true })
  mkdirSync(dirname(mdPath), { recursive: true })
  writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n', 'utf8')
  writeFileSync(mdPath, renderMarkdownReport(report) + '\n', 'utf8')

  if (!opts.quiet) {
    const r = report.resumo
    console.log(`Benchmark concluído em ${report.meta.duracao_ms} ms (${report.meta.core_tipo}, 016=${report.meta.migration_016_aplicada})`)
    console.log(`  Banco PGlite: ${JSON.stringify(report.meta.contagens_banco)}`)
    console.log(`  Associações de casos derivadas: entities=${report.meta.associacoes_casos_derivadas.investigation_case_entities}, relationships=${report.meta.associacoes_casos_derivadas.investigation_case_relationships}`)
    console.log(`  Estágio 2 (SQL ${report.meta.retriever}): ${r.estagio_2_sql.elos_integros}/${r.total_ocorrencias_elos_esperados} (${pct(r.estagio_2_sql.recall)}) | casos=${r.estagio_2_sql.casos_total_retornados} (${r.estagio_2_sql.casos_completos_retornados} completos)`)
    for (const v of report.meta.variantes) {
      const rv = r.estagio_3_por_variante[v.nome]
      const e12 = r.elos_obrigatorios_12.por_variante[v.nome]
      const f05 = r.sb_f05.por_variante[v.nome]
      console.log(
        `  Estágio 3 [${v.nome} / ${rv.teto_chars} chars]: íntegros=${rv.elos_integros}/${r.total_ocorrencias_elos_esperados} (${pct(rv.recall)}) | ` +
        `c/ evidência=${rv.elos_integros_com_evidencia}/${r.total_ocorrencias_elos_esperados} (${pct(rv.recall_com_evidencia)}) | ` +
        `12-elos>=1=${e12.integros_em_ao_menos_um}/12 (${e12.com_evidencia_em_ao_menos_um} ev.) | ` +
        `SB-F05=${f05.presente}/${r.sb_f05.casos_esperados} (${f05.com_evidencia_completa} ev.) | ` +
        `casos=${rv.casos_total_sobreviventes} (${rv.casos_completos_sobreviventes} comp.)`,
      )
    }
    console.log(`  Saídas: ${toRepoRelative(jsonPath)} e ${toRepoRelative(mdPath)}`)
  }
}
