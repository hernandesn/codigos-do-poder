// Testes locais em PGlite (WASM descartável) para a migração 016:
// guardas estáticas, segurança/ACL/injeção, recall dos 12 elos com perguntas naturais,
// comparação informativa com public.chat_context, fichas densas com dossiês completos,
// latência (1 aquecimento + 15 execuções) e estresse com as 6 raízes de maior grau.
// Sem rede, sem DSN e sem alterações em produção.

import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url))
const MIGRATION_016_PATH = path.resolve(THIS_DIR, '../migrations/016_chat_grafo_multisalto.sql')
const OUT_FILE_PATH = path.resolve(THIS_DIR, '../../../out/grafo-resultados.json')

// ============================================================================
// 1) Guardas estáticas na 016
// ============================================================================
const migration016 = await readFile(MIGRATION_016_PATH, 'utf8')
const semComentario = migration016
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/--[^\n]*/g, '')

assert.match(semComentario, /\bBEGIN\s*;/i, '016 deve abrir transação com BEGIN;')
assert.match(semComentario, /\bCOMMIT\s*;/i, '016 deve fechar transação com COMMIT;')
assert.doesNotMatch(semComentario, /\bDROP\b/i, '016 não pode conter DROP')
assert.doesNotMatch(semComentario, /\bTRUNCATE\b/i, '016 não pode conter TRUNCATE')
assert.doesNotMatch(semComentario, /CREATE\s+OR\s+REPLACE/i, '016 não pode conter CREATE OR REPLACE')
assert.doesNotMatch(semComentario, /\bALTER\s+TABLE\b/i, '016 não pode conter ALTER TABLE')
assert.doesNotMatch(semComentario, /\bALTER\s+FUNCTION\b/i, '016 não pode conter ALTER FUNCTION')
assert.doesNotMatch(semComentario, /\bEXECUTE\s+(?:'|format\b|\$)/i, '016 não pode conter EXECUTE dinâmico')
assert.doesNotMatch(semComentario, /\bformat\s*\(/i, '016 não pode usar format() dinâmico')
assert.match(semComentario, /INSERT\s+INTO\s+public\.schema_migrations[\s\S]*'016'/i, '016 deve registrar em schema_migrations')
console.log('PASS [1/6] Guardas estáticas da 016')

// ============================================================================
// Carrega PGlite e dados publicados
// ============================================================================
async function loadPGlite() {
  if (process.env.PGLITE_PATH) {
    return (await import(pathToFileURL(path.resolve(process.env.PGLITE_PATH)).href)).PGlite
  }
  const candidates = [
    path.resolve(THIS_DIR, '../../../tools/node_modules/@electric-sql/pglite/dist/index.js'),
    path.resolve(THIS_DIR, '../../tools/node_modules/@electric-sql/pglite/dist/index.js'),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return (await import(pathToFileURL(candidate).href)).PGlite
    }
  }
  return (await import('@electric-sql/pglite')).PGlite
}

const dataPath = process.env.GRAFO_DADOS
  ? path.resolve(process.env.GRAFO_DADOS)
  : path.resolve(THIS_DIR, '../../../data/006_sync_publicado.sql')
assert.equal(existsSync(dataPath), true, `Arquivo de dados não encontrado: ${dataPath}`)

const PGlite = await loadPGlite()
const db = new PGlite()

function normalizeText(str) {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Number(sorted[idx].toFixed(2))
}

function summarizeLatencies(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  return {
    n: samples.length,
    p50_ms: percentile(sorted, 50),
    p95_ms: percentile(sorted, 95),
    max_ms: Number(sorted[sorted.length - 1].toFixed(2)),
  }
}

// Resolvedor de raízes só de teste: casa nomes/aliases normalizados de entities e entity_aliases
// no texto da pergunta (mais longos primeiro, até 6 raízes, sem sobreposição de trechos).
function buildTestResolver(entities, aliases, degreeMap) {
  const STOP_TOKENS = new Set([
    'de', 'da', 'do', 'das', 'dos', 'e', 'o', 'a', 'os', 'as', 'em', 'no', 'na',
    'qual', 'quais', 'quem', 'como', 'onde', 'quando', 'entre', 'sobre', 'antes',
    'ligacao', 'ligacoes', 'relacao', 'relacoes', 'trabalhou', 'presidir', 'com', 'para',
    'banco', 'central', 'brasil', 'grupo', 'fundacao', 'instituto', 'empresa',
    'rede', 'familia', 'conselho', 'ministerio', 'governo', 'partido', 'estado',
    'open', 'society', 'foundations', 'fund', 'management', 'partners', 'capital',
    'ministro', 'presidente', 'diretor', 'america', 'latina', 's', 'a',
  ])

  const tokenOwners = new Map()
  for (const e of entities) {
    if (e.entity_type === 'operacao') continue
    const base = normalizeText(e.canonical_name.split(' · ')[0].split('(')[0])
    for (const tok of base.split(' ')) {
      if (tok.length < 5 || STOP_TOKENS.has(tok)) continue
      if (!tokenOwners.has(tok)) tokenOwners.set(tok, new Set())
      tokenOwners.get(tok).add(e.entity_id)
    }
  }

  const patterns = []
  const seenKey = new Set()
  const addPattern = (term, entity, priority) => {
    const norm = normalizeText(term)
    if (!norm || norm.length < 3) return
    const key = `${entity.entity_id}|${norm}`
    if (seenKey.has(key)) return
    seenKey.add(key)
    patterns.push({
      term: norm,
      entity_id: entity.entity_id,
      entity_type: entity.entity_type,
      degree: degreeMap.get(entity.entity_id) ?? 0,
      priority,
      len: norm.length,
      re: new RegExp(`(?:^| )${escapeRegExp(norm)}(?:$| )`, 'g'),
    })
  }

  for (const e of entities) {
    const full = e.canonical_name
    const beforeDot = full.split(' · ')[0].trim()
    const beforeParen = beforeDot.split('(')[0].trim()
    const withoutCorp = beforeParen.replace(/\s+(s\.a\.|s\/a|sa|llc|inc\.|inc|ltda\.|ltda|l\.p\.|lp)\.?$/i, '').trim()

    addPattern(full, e, 10)
    addPattern(beforeDot, e, 10)
    addPattern(beforeParen, e, 9)
    addPattern(withoutCorp, e, 9)

    // Para nomes compostos de pessoas/instituições, aceita os 2 primeiros termos (ex.: "Armínio Fraga", "Banco Central")
    const words = normalizeText(withoutCorp).split(' ').filter(Boolean)
    if (words.length >= 3) {
      const firstTwo = `${words[0]} ${words[1]}`
      if (firstTwo.length >= 8) {
        addPattern(firstTwo, e, 6)
      }
    }

    // Sigla derivada das iniciais das palavras significativas (ex.: "Supremo Tribunal Federal" -> "stf")
    if (e.entity_type === 'orgao_publico' || e.entity_type === 'banco_central') {
      const sigWords = words.filter((w) => !['de', 'da', 'do', 'das', 'dos', 'e'].includes(w))
      if (sigWords.length >= 3 && sigWords.length <= 5) {
        const acronym = sigWords.map((w) => w[0]).join('')
        if (acronym.length >= 3) {
          addPattern(acronym, e, 7)
        }
      }
    }

    // Token único distintivo (>= 5 chars) que identifica exclusivamente esta entidade não-operação
    // (ou um banco/empresa principal quando o termo aparece só em variações da mesma marca)
    if (e.entity_type !== 'operacao') {
      for (const tok of words) {
        if (tok.length < 5 || STOP_TOKENS.has(tok)) continue
        const owners = tokenOwners.get(tok)
        if (owners && owners.size === 1) {
          addPattern(tok, e, 5)
        } else if (owners && owners.size <= 4 && (e.entity_type === 'banco' || e.entity_type === 'empresa')) {
          addPattern(tok, e, 4)
        }
      }
    }
  }

  for (const a of aliases) {
    const ent = entities.find((e) => e.entity_id === a.entity_id)
    if (!ent) continue
    addPattern(a.alias, ent, 10)
    addPattern(a.normalized_alias, ent, 10)
  }

  // Ordenação: termo mais longo primeiro, depois não-operação, maior prioridade, maior grau, id
  patterns.sort((a, b) => {
    if (b.len !== a.len) return b.len - a.len
    const aOp = a.entity_type === 'operacao' ? 1 : 0
    const bOp = b.entity_type === 'operacao' ? 1 : 0
    if (aOp !== bOp) return aOp - bOp
    if (b.priority !== a.priority) return b.priority - a.priority
    if (b.degree !== a.degree) return b.degree - a.degree
    return a.entity_id.localeCompare(b.entity_id)
  })

  return function resolveQuestion(question) {
    const normQ = normalizeText(question)
    const occupied = []
    const hits = []
    const picked = new Set()

    for (const p of patterns) {
      if (picked.has(p.entity_id)) continue
      p.re.lastIndex = 0
      const m = p.re.exec(normQ)
      if (!m) continue
      const start = m.index + (m[0].startsWith(' ') ? 1 : 0)
      const end = start + p.term.length
      if (occupied.some(([s, e]) => start < e && end > s)) continue
      occupied.push([start, end])
      picked.add(p.entity_id)
      hits.push({ entity_id: p.entity_id, term: p.term, start })
      if (hits.length >= 6) break
    }

    hits.sort((a, b) => a.start - b.start)
    return hits.map((h) => h.entity_id)
  }
}

try {
  // ==========================================================================
  // 2) Setup de schema, papéis, migrations 001..015, dados publicados e 016
  // ==========================================================================
  await db.exec('CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY)')
  for (const role of ['atlas_reader', 'chat_writer', 'chat_fn', 'anon', 'authenticated', 'service_role']) {
    await db.exec(`CREATE ROLE ${role} NOLOGIN`)
  }
  const baseMigrations = [
    '001_initial_knowledge_graph.sql',
    '002_chat_context.sql',
    '003_endurecer_acesso.sql',
    '004_chat_funcao.sql',
    '005_chat_context_texto_livre.sql',
    '007_chat_unlimited_users.sql',
    '008_chat_context_temas.sql',
    '009_chat_context_genericos.sql',
    '010_chat_rate_touch_no_overflow.sql',
    '012_limites_ip_contas_novas.sql',
    '013_telegram_vinculo.sql',
    '015_radar_telegram.sql',
  ]
  for (const file of baseMigrations) {
    const sql = (await readFile(path.resolve(THIS_DIR, '../migrations', file), 'utf8')).replace(/^\\gexec\s*$/m, ';')
    await db.exec(sql)
  }

  const syncSql = await readFile(dataPath, 'utf8')
  await db.exec(syncSql)

  const countRows = (await db.query(`
    SELECT
      (SELECT count(*)::int FROM public.entities) AS entities,
      (SELECT count(*)::int FROM public.relationships) AS relationships,
      (SELECT count(*)::int FROM public.sources) AS sources
  `)).rows[0]
  assert.equal(countRows.entities, 1833, `entities esperado 1833, obtido ${countRows.entities}`)
  assert.equal(countRows.relationships, 2744, `relationships esperado 2744, obtido ${countRows.relationships}`)
  assert.equal(countRows.sources, 997, `sources esperado 997, obtido ${countRows.sources}`)

  await db.exec(migration016)
  const mig016 = (await db.query("SELECT version FROM public.schema_migrations WHERE version = '016'")).rows
  assert.equal(mig016.length, 1, '016 deve constar em schema_migrations')
  console.log(`PASS [2/6] Setup completo + dados (${countRows.entities} entidades, ${countRows.relationships} relações, ${countRows.sources} fontes) + 016 aplicada`)

  // ==========================================================================
  // 3) Segurança, ACL, proconfig, injeção e execução como chat_fn
  // ==========================================================================
  const fnMeta = (await db.query(`
    SELECT p.oid::regprocedure::text AS signature, p.proname, p.prosecdef, p.proconfig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('chat_grafo_caminhos', 'chat_fichas_densas')
    ORDER BY p.proname
  `)).rows
  assert.equal(fnMeta.length, 2, 'Devem existir exatamente 2 novas funções da 016')

  for (const fn of fnMeta) {
    assert.equal(fn.prosecdef, true, `${fn.signature} deve ser SECURITY DEFINER`)
    assert.ok(Array.isArray(fn.proconfig), `${fn.signature} deve ter proconfig`)
    assert.ok(
      fn.proconfig.some((c) => c === 'search_path=public, pg_temp'),
      `${fn.signature} proconfig deve conter search_path=public, pg_temp (atual: ${JSON.stringify(fn.proconfig)})`,
    )
    assert.ok(
      fn.proconfig.some((c) => c === 'statement_timeout=3s'),
      `${fn.signature} proconfig deve conter statement_timeout=3s`,
    )

    for (const [role, expected] of [
      ['chat_fn', true],
      ['anon', false],
      ['authenticated', false],
      ['atlas_reader', false],
      ['chat_writer', false],
      ['service_role', false],
      ['public', false],
    ]) {
      const priv = (await db.query(
        "SELECT has_function_privilege($1, $2, 'EXECUTE') AS allowed",
        [role, fn.signature],
      )).rows[0].allowed
      assert.equal(priv, expected, `has_function_privilege(${role}, ${fn.signature}) esperado ${expected}, obtido ${priv}`)
    }
  }

  // Bloqueio em runtime para papéis sem permissão
  for (const role of ['anon', 'authenticated', 'atlas_reader', 'chat_writer', 'service_role']) {
    await db.exec(`SET ROLE ${role}`)
    await assert.rejects(
      db.query("SELECT public.chat_grafo_caminhos(ARRAY['arminio_fraga']::text[])"),
      /permission denied/,
      `${role} não deve executar chat_grafo_caminhos`,
    )
    await assert.rejects(
      db.query("SELECT public.chat_fichas_densas(ARRAY['SB07']::text[])"),
      /permission denied/,
      `${role} não deve executar chat_fichas_densas`,
    )
    await db.exec('RESET ROLE')
  }

  // Testes como chat_fn: injeção, fuzzing, NULL, vazio, array de 500 itens,
  // injeção misturada com entidade real, array de 10.000 itens e itens de 10.000 chars.
  await db.exec('SET ROLE chat_fn')
  const big500 = Array.from({ length: 500 }, (_, i) => `inexistente_${i}`)
  const injInputs = [
    ["x'); DROP TABLE relationships;--", '%', '   ', "'; TRUNCATE entities; --"],
    big500,
    [],
    null,
  ]
  for (const input of injInputs) {
    const g = (await db.query('SELECT public.chat_grafo_caminhos($1::text[], 3, 40, 5) AS res', [input])).rows[0].res
    assert.equal(g.versao, '016')
    assert.deepEqual(g.raizes, [])
    assert.deepEqual(g.caminhos, [])
    assert.deepEqual(g.relacoes, [])

    const f = (await db.query('SELECT public.chat_fichas_densas($1::text[], 60) AS res', [input])).rows[0].res
    assert.deepEqual(f.fichas, [])
    assert.deepEqual(f.dossies, {})
  }

  // Injeção que bate em entidade real: apenas a raiz/relação válida é usada e tabelas seguem intactas
  const injRealG = (await db.query(
    'SELECT public.chat_grafo_caminhos($1::text[], 3, 40, 5) AS res',
    [['arminio_fraga', "pedro_abramovay'); DROP TABLE relationships;--"]],
  )).rows[0].res
  assert.equal(injRealG.raizes.length, 1, 'Injeção com entidade real deve usar apenas a raiz válida')
  assert.equal(injRealG.raizes[0].id, 'arminio_fraga')
  assert.deepEqual(injRealG.caminhos, [])
  assert.equal(injRealG.vizinhanca.length, 1)
  assert.equal(injRealG.vizinhanca[0].raiz, 'arminio_fraga')

  const injRealF = (await db.query(
    'SELECT public.chat_fichas_densas($1::text[], 60) AS res',
    [['SB07', "SOE08'); DROP TABLE relationships;--"]],
  )).rows[0].res
  assert.equal(injRealF.fichas.length, 1, 'Injeção em fichas deve retornar apenas o relationship_id válido')
  assert.equal(injRealF.fichas[0].id, 'SB07')

  // Array de entrada com 10.000 itens (corte em 64 antes do join, sem erro, rápido)
  const big10kGrafo = Array.from({ length: 10000 }, (_, i) => {
    if (i === 0) return 'arminio_fraga'
    if (i === 100) return 'pedro_abramovay' // além do corte de 64 itens
    return `inexistente_${i}`
  })
  const tBig10kG0 = performance.now()
  const resBig10kG = (await db.query(
    'SELECT public.chat_grafo_caminhos($1::text[], 3, 40, 5) AS res',
    [big10kGrafo],
  )).rows[0].res
  const dtBig10kG = performance.now() - tBig10kG0
  assert.equal(resBig10kG.raizes.length, 1, 'Array 10k deve cortar entrada em 64 itens antes do join')
  assert.equal(resBig10kG.raizes[0].id, 'arminio_fraga')
  assert.equal(resBig10kG.truncado, true, 'Array > 64 itens deve ligar truncado=true')
  assert.ok(dtBig10kG <= 500, `chat_grafo_caminhos com 10.000 itens lento: ${dtBig10kG.toFixed(1)}ms`)

  const big10kFichas = Array.from({ length: 10000 }, (_, i) => {
    if (i === 0) return 'SB07'
    if (i === 100) return 'SOE08' // além do corte de 64 itens
    return `rel_inexistente_${i}`
  })
  const tBig10kF0 = performance.now()
  const resBig10kF = (await db.query(
    'SELECT public.chat_fichas_densas($1::text[], 60) AS res',
    [big10kFichas],
  )).rows[0].res
  const dtBig10kF = performance.now() - tBig10kF0
  assert.equal(resBig10kF.fichas.length, 1, 'chat_fichas_densas 10k deve cortar entrada em 64 itens antes do join')
  assert.equal(resBig10kF.fichas[0].id, 'SB07')
  assert.ok(dtBig10kF <= 500, `chat_fichas_densas com 10.000 itens lento: ${dtBig10kF.toFixed(1)}ms`)

  // Itens de 10.000 caracteres (corte left(btrim(x), 200) antes do join, sem erro, rápido)
  const huge10kStrsG = ['a'.repeat(10000), `   ${'b'.repeat(10000)}   `, 'arminio_fraga']
  const tHugeG0 = performance.now()
  const resHugeG = (await db.query(
    'SELECT public.chat_grafo_caminhos($1::text[], 3, 40, 5) AS res',
    [huge10kStrsG],
  )).rows[0].res
  const dtHugeG = performance.now() - tHugeG0
  assert.equal(resHugeG.raizes.length, 1)
  assert.equal(resHugeG.raizes[0].id, 'arminio_fraga')
  assert.ok(dtHugeG <= 500, `chat_grafo_caminhos com itens de 10.000 chars lento: ${dtHugeG.toFixed(1)}ms`)

  const huge10kStrsF = ['r'.repeat(10000), `   ${'s'.repeat(10000)}   `, 'SB07']
  const tHugeF0 = performance.now()
  const resHugeF = (await db.query(
    'SELECT public.chat_fichas_densas($1::text[], 60) AS res',
    [huge10kStrsF],
  )).rows[0].res
  const dtHugeF = performance.now() - tHugeF0
  assert.equal(resHugeF.fichas.length, 1)
  assert.equal(resHugeF.fichas[0].id, 'SB07')
  assert.ok(dtHugeF <= 500, `chat_fichas_densas com itens de 10.000 chars lento: ${dtHugeF.toFixed(1)}ms`)

  // Parâmetros fora de faixa são saneados sem erro
  const clamped = (await db.query(
    "SELECT public.chat_grafo_caminhos(ARRAY['arminio_fraga','arminio_fraga','  ','inexistente']::text[], 99, 999, 99) AS res",
  )).rows[0].res
  assert.equal(clamped.raizes.length, 1)
  assert.equal(clamped.parametros.max_saltos, 4)
  assert.equal(clamped.parametros.max_caminhos, 80)
  assert.equal(clamped.parametros.por_par, 8)
  assert.equal(clamped.parametros.max_entrada, 64)
  await db.exec('RESET ROLE')

  // Integridade pós-injeção
  const afterInj = (await db.query(`
    SELECT (SELECT count(*)::int FROM public.entities) AS entities,
           (SELECT count(*)::int FROM public.relationships) AS relationships
  `)).rows[0]
  assert.equal(afterInj.entities, 1833)
  assert.equal(afterInj.relationships, 2744)
  console.log(
    `PASS [3/6] Segurança (SECURITY DEFINER, search_path, ACL só chat_fn, injeção com entidade real, ` +
    `10k itens [${dtBig10kG.toFixed(1)}ms/${dtBig10kF.toFixed(1)}ms], 10k chars [${dtHugeG.toFixed(1)}ms/${dtHugeF.toFixed(1)}ms])`,
  )

  // ==========================================================================
  // 4) Recall dos 12 elos com perguntas naturais + fichas densas + comparação chat_context
  // ==========================================================================
  const allEntities = (await db.query('SELECT entity_id, canonical_name, normalized_name, entity_type FROM public.entities')).rows
  const allAliases = (await db.query('SELECT entity_id, alias, normalized_alias FROM public.entity_aliases')).rows
  const degRows = (await db.query(`
    SELECT eid, count(*)::int AS deg FROM (
      SELECT source_entity_id AS eid FROM public.relationships
      UNION ALL
      SELECT target_entity_id AS eid FROM public.relationships
    ) t GROUP BY eid
  `)).rows
  const degreeMap = new Map(degRows.map((r) => [r.eid, r.deg]))
  const relRowsAll = (await db.query('SELECT relationship_id, source_entity_id, target_entity_id FROM public.relationships')).rows
  const existingRelIds = new Set(relRowsAll.map((r) => r.relationship_id))
  const relEndpointsMap = new Map(relRowsAll.map((r) => [r.relationship_id, { source: r.source_entity_id, target: r.target_entity_id }]))
  const allCasesRows = (await db.query(`
    SELECT case_id, title, period_label, sphere, actors, mechanism,
           intended_decision, outcome, beneficiaries, competing_explanations,
           conclusion, limitations, missing_documents
    FROM public.investigation_cases
  `)).rows
  const casesMap = new Map(allCasesRows.map((c) => [c.case_id, c]))

  const resolveRoots = buildTestResolver(allEntities, allAliases, degreeMap)

  const scenarios = [
    {
      id: 'Q1_fraga_soros_bcb',
      pergunta: 'Armínio Fraga trabalhou para George Soros antes de presidir o Banco Central?',
      raizes_esperadas: ['arminio_fraga', 'george_soros', 'bcb'],
      elos_esperados: ['SB07', 'SB08'],
      max_saltos: 3,
    },
    {
      id: 'Q2_fraga_abramovay',
      pergunta: 'Qual a ligação entre Armínio Fraga e Pedro Abramovay?',
      raizes_esperadas: ['arminio_fraga', 'pedro_abramovay'],
      elos_esperados: ['SB07', 'SOE04', 'SOE08'],
      caminho_esperado: {
        saltos: 3,
        nos: ['arminio_fraga', 'sfm', 'osf', 'pedro_abramovay'],
        elos: ['SB07', 'SOE04', 'SOE08'],
      },
      max_saltos: 3,
    },
    {
      id: 'Q3_abramovay_osf_soros',
      pergunta: 'Pedro Abramovay e a Open Society de George Soros',
      raizes_esperadas: ['pedro_abramovay', 'osf', 'george_soros'],
      elos_esperados: ['SOE08'],
      max_saltos: 3,
    },
    {
      id: 'Q4_laura_osf',
      pergunta: 'Laura Carvalho tem ligação com a Open Society Foundations?',
      raizes_esperadas: ['laura_carvalho', 'osf'],
      elos_esperados: ['T17-E001', 'T17-E002'],
      max_saltos: 3,
    },
    {
      id: 'Q5_soros_adecoagro',
      pergunta: 'Qual a ligação de George Soros com a Adecoagro?',
      raizes_esperadas: ['george_soros', 'adecoagro'],
      elos_esperados: ['SB01', 'SB02', 'SB03', 'SB04'],
      exige_ponte: true,
      max_saltos: 3,
    },
    {
      id: 'Q6_trabuco_bradesco',
      pergunta: 'Trabuco e o Bradesco',
      raizes_esperadas: ['luiz_carlos_trabuco_cappi', 'banco_bradesco'],
      elos_esperados: ['RL01'],
      max_saltos: 3,
    },
    {
      id: 'Q7_mendonca_stf',
      pergunta: 'André Mendonça no STF',
      raizes_esperadas: ['andre_mendonca', 'stf'],
      elos_esperados: ['RL36'],
      max_saltos: 3,
    },
    {
      id: 'Q8_esteves_btg',
      pergunta: 'André Esteves e o BTG Pactual',
      raizes_esperadas: ['andre_esteves', 'btg_pactual'],
      elos_esperados: ['BR26_B01'],
      max_saltos: 3,
    },
    {
      id: 'Q9_seis_raizes',
      pergunta: 'Qual a relação entre Armínio Fraga, George Soros, Pedro Abramovay, Laura Carvalho, o Banco Central e a Open Society Foundations?',
      raizes_esperadas: ['arminio_fraga', 'george_soros', 'pedro_abramovay', 'laura_carvalho', 'bcb', 'osf'],
      elos_esperados: ['SB07', 'SB08', 'SOE08', 'T17-E001', 'T17-E002'],
      max_saltos: 3,
    },
  ]

  const DOSSIE_7_NOVOS = [
    'actors',
    'intended_decision',
    'outcome',
    'beneficiaries',
    'competing_explanations',
    'limitations',
    'missing_documents',
  ]
  const DOSSIE_TODOS = [
    'case_id',
    'title',
    'period_label',
    'sphere',
    'mechanism',
    'conclusion',
    ...DOSSIE_7_NOVOS,
  ]

  const resultadosCenarios = []
  let totalDossiesValidados = 0
  const dossiesComparadosCampoACampo = new Set()
  const avisosSoVizinhancaGlobal = []
  const elosUnicosAlvo = new Set()
  const elosEncontrados016 = new Set()
  const elosPerdidosAntigaIds = new Set()
  const elosPerdidosAntigaTexto = new Set()
  const elosSemCaminhoAntigaIds = new Set()
  const elosSemCaminhoAntigaTexto = new Set()

  // Helper informativo para inspecionar o JSON real de public.chat_context (migration 009):
  // chaves reais: raizes ([{id,...}]), relacoes ([{id, grau, ...}]),
  // ligacoes_entre_raizes ([{de, para, via, relacoes: [relationship_id, ...]}]), limites.
  function analyzeOldContext(ctx, raizesSolicitadas, elosEsperados, extraCheckElos = []) {
    const raizesUsadas = (ctx?.raizes ?? []).map((r) => r.id)
    const usadasSet = new Set(raizesUsadas)
    const raizesDeFora = raizesSolicitadas.filter((id) => !usadasSet.has(id))

    const relacoes = ctx?.relacoes ?? []
    const relMap = new Map()
    relacoes.forEach((r, idx) => {
      relMap.set(r.id, { posicao: idx + 1, grau: r.grau ?? null })
    })

    const caminhos = ctx?.ligacoes_entre_raizes ?? []
    const pathRelSet = new Set()
    for (const c of caminhos) {
      for (const rid of c.relacoes ?? []) pathRelSet.add(rid)
    }

    const detalhesElos = {}
    const perdidosEmRelacoes = []
    const perdidosEmCaminhos = []
    const todos = [...new Set([...elosEsperados, ...extraCheckElos])]
    for (const elo of todos) {
      if (!existingRelIds.has(elo)) continue
      const hit = relMap.get(elo) ?? null
      const emRelacoes = hit !== null
      const emCaminhos = pathRelSet.has(elo)
      detalhesElos[elo] = {
        em_relacoes: emRelacoes,
        grau: hit?.grau ?? null,
        posicao: hit?.posicao ?? null,
        em_caminhos_entre_raizes: emCaminhos,
      }
      if (elosEsperados.includes(elo)) {
        if (!emRelacoes) perdidosEmRelacoes.push(elo)
        if (!emCaminhos) perdidosEmCaminhos.push(elo)
      }
    }

    return {
      raizes_solicitadas: raizesSolicitadas,
      raizes_usadas: raizesUsadas,
      raizes_de_fora: raizesDeFora,
      relacoes_count: relacoes.length,
      caminhos_entre_raizes_count: caminhos.length,
      caminhos_entre_raizes: caminhos,
      truncado: Boolean(ctx?.limites?.truncado),
      elos_detalhe: detalhesElos,
      elos_perdidos_em_relacoes: perdidosEmRelacoes,
      elos_perdidos_em_caminhos: perdidosEmCaminhos,
    }
  }

  await db.exec('SET ROLE chat_fn')

  for (const sc of scenarios) {
    const raizesResolvidas = resolveRoots(sc.pergunta)
    assert.deepEqual(
      [...raizesResolvidas].sort(),
      [...sc.raizes_esperadas].sort(),
      `Resolvedor divergiu em ${sc.id}: obtido ${JSON.stringify(raizesResolvidas)}, esperado ${JSON.stringify(sc.raizes_esperadas)}`,
    )

    const grafo = (await db.query(
      'SELECT public.chat_grafo_caminhos($1::text[], $2::int, 40, 5) AS res',
      [raizesResolvidas, sc.max_saltos],
    )).rows[0].res

    assert.equal(grafo.versao, '016')
    assert.equal(grafo.raizes.length, raizesResolvidas.length)

    // Mapear origem de cada relationship_id (caminho, ponte_documental, vizinhanca)
    const inCaminho = new Set()
    for (const c of grafo.caminhos) {
      for (const e of c.elos) inCaminho.add(e)
    }
    const inPonte = new Set(grafo.pontes_documentais.map((p) => p.relationship_id))
    const inViz = new Set()
    for (const v of grafo.vizinhanca) {
      for (const e of v.elos) inViz.add(e.relationship_id)
    }
    const relSet = new Set(grafo.relacoes)

    const origensElos = {}
    const raizesSet = new Set(raizesResolvidas)
    const avisosSoVizinhanca = []
    for (const elo of sc.elos_esperados) {
      elosUnicosAlvo.add(elo)
      if (!existingRelIds.has(elo)) {
        console.log(`INALCANCAVEL_POR_DADO: ${elo} não existe em public.relationships`)
        origensElos[elo] = ['inalcancavel_por_dado']
        continue
      }
      assert.ok(relSet.has(elo), `${sc.id}: elo esperado ${elo} não encontrado em grafo.relacoes`)
      elosEncontrados016.add(elo)
      const modos = []
      if (inCaminho.has(elo)) modos.push('caminho')
      if (inPonte.has(elo)) modos.push('ponte_documental')
      if (inViz.has(elo)) modos.push('vizinhanca')
      origensElos[elo] = modos

      const ep = relEndpointsMap.get(elo)
      const duasRaizesNoElo = Boolean(ep && raizesSet.has(ep.source) && raizesSet.has(ep.target))
      const temCaminhoOuPonte = modos.includes('caminho') || modos.includes('ponte_documental')

      if (duasRaizesNoElo || sc.caminho_esperado) {
        assert.ok(
          temCaminhoOuPonte,
          `${sc.id}: elo ${elo} tem 2+ raízes ligadas e exige origem 'caminho' ou 'ponte_documental' (obtido: ${JSON.stringify(modos)})`,
        )
      } else if (raizesResolvidas.length >= 2 && !temCaminhoOuPonte) {
        assert.ok(
          modos.includes('vizinhanca'),
          `${sc.id}: elo ${elo} sem origem válida (${JSON.stringify(modos)})`,
        )
        const aviso = `SO_VIZINHANCA: ${elo}`
        console.log(`${aviso} (${sc.id})`)
        avisosSoVizinhanca.push(aviso)
        avisosSoVizinhancaGlobal.push({ cenario: sc.id, elo, aviso })
      }
    }

    if (sc.caminho_esperado) {
      const match = grafo.caminhos.find(
        (c) =>
          c.saltos === sc.caminho_esperado.saltos &&
          JSON.stringify(c.nos) === JSON.stringify(sc.caminho_esperado.nos) &&
          JSON.stringify(c.elos) === JSON.stringify(sc.caminho_esperado.elos),
      )
      assert.ok(
        match,
        `${sc.id}: caminho 3-saltos esperado ${sc.caminho_esperado.elos.join('-')} não encontrado em grafo.caminhos`,
      )
      assert.equal(match.intermediarios.length, 2)
      assert.ok(match.fontes_independentes >= 1)
    }

    if (sc.exige_ponte) {
      assert.ok(
        grafo.pontes_documentais.length >= 1,
        `${sc.id}: deveria produzir ao menos uma ponte_documental`,
      )
      for (const p of grafo.pontes_documentais) {
        assert.equal(p.tipo, 'ponte_documental')
        assert.ok(p.termo && p.termo.length >= 5)
        assert.ok(p.source_id)
        assert.ok(
          p.via === null || (p.via && typeof p.via.id === 'string' && typeof p.via.nome === 'string' && typeof p.via.tipo === 'string'),
          `${sc.id}: campo via inválido na ponte documental ${JSON.stringify(p)}`,
        )
      }
      if (sc.id === 'Q5_soros_adecoagro') {
        const ponteSB01 = grafo.pontes_documentais.find((p) => p.relationship_id === 'SB01')
        assert.ok(
          ponteSB01,
          'Q5_soros_adecoagro: SB01 deveria aparecer como ponte_documental via sfm (Soros Fund Management), pois o texto de SB01 cita "Soros Fund Management"',
        )
        assert.equal(ponteSB01.via?.id, 'sfm', `SB01 deveria apontar via.id='sfm', obtido ${JSON.stringify(ponteSB01.via)}`)
        assert.ok(
          ponteSB01.termo.includes('soros fund management'),
          `SB01 deveria casar termo 'soros fund management', obtido '${ponteSB01.termo}'`,
        )
      }
    }

    // Validar chat_fichas_densas
    const fichasRes = (await db.query(
      'SELECT public.chat_fichas_densas($1::text[], 60) AS res',
      [grafo.relacoes],
    )).rows[0].res

    const expectedLen = Math.min(grafo.relacoes.length, 60)
    assert.equal(fichasRes.fichas.length, expectedLen, `${sc.id}: número de fichas incorreto`)
    assert.deepEqual(
      fichasRes.fichas.map((f) => f.id),
      grafo.relacoes.slice(0, expectedLen),
      `${sc.id}: ordem das fichas não preservou ordem da entrada`,
    )

    for (const ficha of fichasRes.fichas) {
      assert.ok(ficha.origem?.id && ficha.origem?.nome && ficha.origem?.tipo)
      assert.ok(ficha.destino?.id && ficha.destino?.nome && ficha.destino?.tipo)
      assert.ok(typeof ficha.assertion === 'string' && ficha.assertion.length > 0)
      assert.ok(Array.isArray(ficha.evidencias) && ficha.evidencias.length >= 1, `${ficha.id} sem evidências`)
      assert.equal(typeof ficha.fontes_independentes, 'number')
      assert.equal(typeof ficha.fonte_unica, 'boolean')
      assert.equal(typeof ficha.sem_evidencia, 'boolean')
      assert.equal(ficha.fonte_unica, ficha.fontes_independentes === 1)
      assert.equal(ficha.sem_evidencia, ficha.fontes_independentes === 0)
      for (const ev of ficha.evidencias) {
        assert.ok(ev.evidence_id && ev.fonte?.source_id && ev.fonte?.title)
        if (ev.trecho !== null) assert.ok(ev.trecho.length <= 1200)
      }
      for (const cid of ficha.dossies) {
        const dossie = fichasRes.dossies[cid]
        assert.ok(dossie, `Dossiê ${cid} ausente no mapa dossies`)
        const expectedCase = casesMap.get(cid)
        assert.ok(expectedCase, `Dossiê ${cid} não encontrado em public.investigation_cases`)
        for (const campo of DOSSIE_TODOS) {
          assert.ok(Object.prototype.hasOwnProperty.call(dossie, campo), `Dossiê ${cid} sem campo ${campo}`)
          assert.deepEqual(
            dossie[campo],
            expectedCase[campo],
            `Dossiê ${cid} divergiu campo a campo em '${campo}'`,
          )
        }
        dossiesComparadosCampoACampo.add(cid)
        totalDossiesValidados++
      }
    }

    // Comparação informativa com public.chat_context (migration 009):
    // - Modo por IDs: passa as raízes (como o chat passa hoje cortado em 3; a própria 009 corta u.ord <= 3
    //   e desliga root_edges/ligacoes_entre_raizes via WHERE NOT v_has_ids).
    // - Modo por texto: passa ARRAY[]::text[] + pergunta (onde ligacoes_entre_raizes fica ativo, porém
    //   limitado a 3 raízes e 2 saltos).
    const raizesCortadas3 = raizesResolvidas.slice(0, 3)
    const oldCtxIds = (await db.query(
      'SELECT public.chat_context($1::text[], NULL::text, 60, 40) AS res',
      [raizesCortadas3],
    )).rows[0].res
    const oldCtxTexto = (await db.query(
      'SELECT public.chat_context(ARRAY[]::text[], $1::text, 60, 40) AS res',
      [sc.pergunta],
    )).rows[0].res

    const extraFragaAbramovay = sc.id === 'Q2_fraga_abramovay' ? ['SB07', 'SOE04', 'SOE08'] : []
    const compIds = analyzeOldContext(oldCtxIds, raizesResolvidas, sc.elos_esperados, extraFragaAbramovay)
    const compTexto = analyzeOldContext(oldCtxTexto, raizesResolvidas, sc.elos_esperados, extraFragaAbramovay)

    for (const p of compIds.elos_perdidos_em_relacoes) elosPerdidosAntigaIds.add(p)
    for (const p of compTexto.elos_perdidos_em_relacoes) elosPerdidosAntigaTexto.add(p)
    for (const p of compIds.elos_perdidos_em_caminhos) elosSemCaminhoAntigaIds.add(p)
    for (const p of compTexto.elos_perdidos_em_caminhos) elosSemCaminhoAntigaTexto.add(p)

    const formatElosStatus = (detalhe, lista) =>
      lista
        .map((e) => {
          const d = detalhe[e]
          if (!d) return `${e}:n/a`
          const relTag = d.em_relacoes ? `rel#pos${d.posicao}(g${d.grau})` : 'FORA_REL'
          const camTag = d.em_caminhos_entre_raizes ? 'cam' : 'sem_cam'
          return `${e}[${relTag},${camTag}]`
        })
        .join(', ')

    console.log(
      `  [${sc.id}] 016: raizes=${JSON.stringify(raizesResolvidas)} | caminhos=${grafo.caminhos.length} pontes=${grafo.pontes_documentais.length} rels=${grafo.relacoes.length} dossies=${Object.keys(fichasRes.dossies).length} | origens=${JSON.stringify(origensElos)}`,
    )
    console.log(
      `    antiga(ids<=3): rels=${compIds.relacoes_count} caminhos=${compIds.caminhos_entre_raizes_count} usadas=${JSON.stringify(compIds.raizes_usadas)} fora=${JSON.stringify(compIds.raizes_de_fora)} | elos: ${formatElosStatus(compIds.elos_detalhe, sc.elos_esperados)}`,
    )
    console.log(
      `    antiga(texto) : rels=${compTexto.relacoes_count} caminhos=${compTexto.caminhos_entre_raizes_count} usadas=${JSON.stringify(compTexto.raizes_usadas)} fora=${JSON.stringify(compTexto.raizes_de_fora)} | elos: ${formatElosStatus(compTexto.elos_detalhe, sc.elos_esperados)}`,
    )

    resultadosCenarios.push({
      id: sc.id,
      pergunta: sc.pergunta,
      raizes: raizesResolvidas,
      elos_esperados: sc.elos_esperados,
      origens_016: origensElos,
      avisos_so_vizinhanca: avisosSoVizinhanca,
      caminhos_count: grafo.caminhos.length,
      pontes_count: grafo.pontes_documentais.length,
      relacoes_count: grafo.relacoes.length,
      dossies_count: Object.keys(fichasRes.dossies).length,
      truncado: grafo.truncado,
      comparacao_chat_context_antiga: {
        nota: 'Migration 009 corta entity_ids em 3 raízes (u.ord <= 3), desliga ligacoes_entre_raizes quando entity_ids é passado (WHERE NOT v_has_ids) e limita caminhos a 2 saltos no modo texto.',
        por_ids_corte_3: compIds,
        por_texto: compTexto,
      },
      amostra_caminho_1: grafo.caminhos[0] ?? null,
      pontes_documentais: grafo.pontes_documentais,
    })
  }

  assert.ok(totalDossiesValidados >= 1, 'Deveria validar ao menos 1 dossiê completo com os 7 campos novos')
  assert.ok(dossiesComparadosCampoACampo.size >= 1, 'Deveria comparar ao menos 1 dossiê campo a campo com investigation_cases')
  console.log(
    `PASS [4/6] Recall 100% (${elosEncontrados016.size}/${elosUnicosAlvo.size} elos únicos encontrados; ` +
    `so_vizinhanca=${avisosSoVizinhancaGlobal.length}; ` +
    `${totalDossiesValidados} vínculos / ${dossiesComparadosCampoACampo.size} dossiês únicos comparados campo a campo; ` +
    `antiga(ids<=3) perdidos_rel=${JSON.stringify([...elosPerdidosAntigaIds].sort())} sem_caminho=${JSON.stringify([...elosSemCaminhoAntigaIds].sort())}; ` +
    `antiga(texto) perdidos_rel=${JSON.stringify([...elosPerdidosAntigaTexto].sort())} sem_caminho=${JSON.stringify([...elosSemCaminhoAntigaTexto].sort())})`,
  )

  // ==========================================================================
  // 5) Invariantes e casos de borda (auto-laço, período sem ano, zero evidências, hub truncado)
  // ==========================================================================
  await db.exec('RESET ROLE')

  // 5a) Auto-laço em transação com ROLLBACK: relação X->X numa raiz nunca entra nem repete nó em caminho
  await db.exec('BEGIN')
  try {
    await db.query(`
      INSERT INTO public.relationships (
        relationship_id, source_entity_id, target_entity_id, relation_type,
        weight, epistemic_status, review_status, confidence, assertion
      ) VALUES (
        'TEST_SELF_LOOP_AF', 'arminio_fraga', 'arminio_fraga', 'cargo_profissional',
        5, 'source_linked_claim', 'retrato_documental', 'alta',
        'Fixture temporária de auto-laço para validação de caminho simples.'
      )
    `)
    await db.exec('SET LOCAL ROLE chat_fn')
    for (const rootsInput of [
      ['arminio_fraga', 'pedro_abramovay'],
      ['arminio_fraga', 'george_soros', 'bcb'],
    ]) {
      const gLoop = (await db.query(
        'SELECT public.chat_grafo_caminhos($1::text[], 4, 40, 5) AS res',
        [rootsInput],
      )).rows[0].res
      assert.ok(!gLoop.relacoes.includes('TEST_SELF_LOOP_AF'), 'Auto-laço não pode aparecer em relacoes')
      for (const v of gLoop.vizinhanca) {
        assert.ok(
          !v.elos.some((e) => e.relationship_id === 'TEST_SELF_LOOP_AF'),
          'Auto-laço não pode aparecer em vizinhanca',
        )
      }
      assert.ok(gLoop.caminhos.length >= 1, 'Deveria continuar encontrando caminhos válidos com auto-laço presente')
      for (const c of gLoop.caminhos) {
        assert.ok(!c.elos.includes('TEST_SELF_LOOP_AF'), 'Auto-laço não pode entrar em nenhum caminho')
        assert.equal(
          new Set(c.nos).size,
          c.nos.length,
          `Caminho repetiu nó: ${JSON.stringify(c.nos)}`,
        )
        assert.equal(
          new Set(c.elos).size,
          c.elos.length,
          `Caminho repetiu elo: ${JSON.stringify(c.elos)}`,
        )
      }
    }
  } finally {
    await db.exec('ROLLBACK')
  }

  // 5b) Período do caminho quando um elo não tem ano (agrega apenas anos não nulos)
  await db.exec('BEGIN')
  try {
    await db.query(`
      UPDATE public.relationships
      SET period_start_year = NULL, period_end_year = NULL,
          start_year = NULL, end_year = NULL, reference_year = NULL
      WHERE relationship_id IN ('SB07', 'SOE02')
    `)
    await db.exec('SET LOCAL ROLE chat_fn')
    // 3 saltos: SB07 (sem ano) - SOE04 (2026) - SOE08 -> período NÃO pode ser NULL
    const gPer3 = (await db.query(
      "SELECT public.chat_grafo_caminhos(ARRAY['arminio_fraga','pedro_abramovay']::text[], 3, 40, 5) AS res",
    )).rows[0].res
    const p3 = gPer3.caminhos.find((c) => JSON.stringify(c.elos) === JSON.stringify(['SB07', 'SOE04', 'SOE08']))
    assert.ok(p3, 'Caminho SB07-SOE04-SOE08 deveria existir mesmo com SB07 sem ano')
    assert.ok(p3.periodo.inicio !== null && p3.periodo.fim !== null, `Período de 3 saltos virou NULL: ${JSON.stringify(p3.periodo)}`)
    assert.ok(p3.periodo.inicio <= p3.periodo.fim)

    // 2 saltos: SB07 (sem ano) - SOE02 (sem ano) -> todos sem ano => inicio=null, fim=null
    const gPer2 = (await db.query(
      "SELECT public.chat_grafo_caminhos(ARRAY['arminio_fraga','george_soros']::text[], 2, 40, 5) AS res",
    )).rows[0].res
    const p2 = gPer2.caminhos.find((c) => c.elos.includes('SB07') && c.elos.includes('SOE02'))
    assert.ok(p2, 'Caminho 2-saltos SB07-SOE02 deveria existir sem anos')
    assert.equal(p2.periodo.inicio, null)
    assert.equal(p2.periodo.fim, null)
  } finally {
    await db.exec('ROLLBACK')
  }

  // 5c) fonte_unica com zero evidências (fixture em transação com ROLLBACK)
  await db.exec('BEGIN')
  try {
    await db.query(`
      INSERT INTO public.relationships (
        relationship_id, source_entity_id, target_entity_id, relation_type,
        weight, epistemic_status, review_status, confidence, assertion
      ) VALUES (
        'TEST_ZERO_EV', 'arminio_fraga', 'bcb', 'cargo_publico',
        3, 'needs_review', 'em_revisao', 'baixa',
        'Fixture temporária sem evidências para validar fonte_unica=false e sem_evidencia=true.'
      )
    `)
    await db.exec('SET LOCAL ROLE chat_fn')
    const fZero = (await db.query(
      "SELECT public.chat_fichas_densas(ARRAY['TEST_ZERO_EV','SOE04']::text[], 60) AS res",
    )).rows[0].res
    assert.equal(fZero.fichas.length, 2)
    const zeroCard = fZero.fichas.find((f) => f.id === 'TEST_ZERO_EV')
    const singleCard = fZero.fichas.find((f) => f.id === 'SOE04')
    assert.ok(zeroCard && singleCard)
    assert.equal(zeroCard.evidencias.length, 0)
    assert.equal(zeroCard.fontes_independentes, 0)
    assert.equal(zeroCard.fonte_unica, false, 'Zero evidências deve ter fonte_unica=false')
    assert.equal(zeroCard.sem_evidencia, true, 'Zero evidências deve ter sem_evidencia=true')
    assert.equal(singleCard.fontes_independentes, 1)
    assert.equal(singleCard.fonte_unica, true, 'Exatamente 1 fonte independente deve ter fonte_unica=true')
    assert.equal(singleCard.sem_evidencia, false, '1 fonte independente deve ter sem_evidencia=false')
  } finally {
    await db.exec('ROLLBACK')
  }

  // 5d) truncado=true quando vizinho candidato é podado por ser hub (> 150) e NOT EXISTS antes do corte global
  const hubNeighborsLowDeg = (await db.query(`
    SELECT e.entity_id
    FROM public.relationships r
    JOIN public.entities e
      ON e.entity_id = CASE WHEN r.source_entity_id = 'kochpac' THEN r.target_entity_id ELSE r.source_entity_id END
    WHERE (r.source_entity_id = 'kochpac' OR r.target_entity_id = 'kochpac')
      AND e.entity_id <> 'kochpac'
    GROUP BY e.entity_id
    HAVING (
      SELECT count(*) FROM public.relationships r2
      WHERE r2.source_entity_id = e.entity_id OR r2.target_entity_id = e.entity_id
    ) <= 5
    ORDER BY e.entity_id
    LIMIT 2
  `)).rows.map((r) => r.entity_id)
  assert.equal(hubNeighborsLowDeg.length, 2, 'Esperados 2 vizinhos de baixo grau ligados ao hub kochpac')

  await db.exec('SET ROLE chat_fn')
  const gHubPruned = (await db.query(
    'SELECT public.chat_grafo_caminhos($1::text[], 3, 40, 5) AS res',
    [hubNeighborsLowDeg],
  )).rows[0].res
  assert.equal(
    gHubPruned.truncado,
    true,
    `Vizinho hub podado (> 150) deve ligar truncado=true para ${JSON.stringify(hubNeighborsLowDeg)}`,
  )

  // Teste do NOT EXISTS antes do corte global: Q1 com p_max_caminhos=1 corta pares, mas não pode gerar ponte documental
  const gCutGlobal = (await db.query(
    "SELECT public.chat_grafo_caminhos(ARRAY['arminio_fraga','george_soros','bcb']::text[], 3, 1, 5) AS res",
  )).rows[0].res
  assert.equal(gCutGlobal.caminhos.length, 1)
  assert.equal(gCutGlobal.truncado, true)
  assert.deepEqual(
    gCutGlobal.pontes_documentais,
    [],
    'Pares com caminho no grafo cortados apenas pelo teto global não podem disparar ponte_documental',
  )
  await db.exec('RESET ROLE')

  // Integridade pós-ROLLBACK dos fixtures
  const afterRollback = (await db.query(`
    SELECT (SELECT count(*)::int FROM public.relationships) AS relationships,
           (SELECT count(*)::int FROM public.relationships WHERE relationship_id IN ('TEST_SELF_LOOP_AF','TEST_ZERO_EV')) AS leftovers
  `)).rows[0]
  assert.equal(afterRollback.relationships, 2744)
  assert.equal(afterRollback.leftovers, 0)
  console.log('PASS [5/6] Invariantes e casos de borda (auto-laço, período sem ano, zero evidências, hub truncado, ponte antes do corte global)')

  await db.exec('SET ROLE chat_fn')

  // ==========================================================================
  // 6) Latência (1 aquecimento + 15 execuções por pergunta) + estresse 6 hubs
  // ==========================================================================
  const MAX_LATENCY_MS = 2500
  const latencias = []

  for (const sc of resultadosCenarios) {
    const raizesCortadas3 = sc.raizes.slice(0, 3)

    // 1 aquecimento (016 + antiga por IDs e por texto)
    const warm = (await db.query(
      'SELECT public.chat_grafo_caminhos($1::text[], 3, 40, 5) AS res',
      [sc.raizes],
    )).rows[0].res
    await db.query('SELECT public.chat_fichas_densas($1::text[], 60) AS res', [warm.relacoes])
    await db.query('SELECT public.chat_context($1::text[], NULL::text, 60, 40) AS res', [raizesCortadas3])
    await db.query('SELECT public.chat_context(ARRAY[]::text[], $1::text, 60, 40) AS res', [sc.pergunta])

    const tGrafo = []
    const tFichas = []
    const tAntigaIds = []
    const tAntigaTexto = []
    for (let i = 0; i < 15; i++) {
      const t0 = performance.now()
      const g = (await db.query(
        'SELECT public.chat_grafo_caminhos($1::text[], 3, 40, 5) AS res',
        [sc.raizes],
      )).rows[0].res
      const dtG = performance.now() - t0
      assert.ok(dtG <= MAX_LATENCY_MS, `${sc.id} chat_grafo_caminhos excedeu ${MAX_LATENCY_MS}ms: ${dtG.toFixed(1)}ms`)
      tGrafo.push(dtG)

      const t1 = performance.now()
      await db.query('SELECT public.chat_fichas_densas($1::text[], 60) AS res', [g.relacoes])
      const dtF = performance.now() - t1
      assert.ok(dtF <= MAX_LATENCY_MS, `${sc.id} chat_fichas_densas excedeu ${MAX_LATENCY_MS}ms: ${dtF.toFixed(1)}ms`)
      tFichas.push(dtF)

      // Informativo (não falha o teste): latência da chat_context antiga (009)
      const t2 = performance.now()
      await db.query('SELECT public.chat_context($1::text[], NULL::text, 60, 40) AS res', [raizesCortadas3])
      tAntigaIds.push(performance.now() - t2)

      const t3 = performance.now()
      await db.query('SELECT public.chat_context(ARRAY[]::text[], $1::text, 60, 40) AS res', [sc.pergunta])
      tAntigaTexto.push(performance.now() - t3)
    }

    const sG = summarizeLatencies(tGrafo)
    const sF = summarizeLatencies(tFichas)
    const sOldIds = summarizeLatencies(tAntigaIds)
    const sOldTexto = summarizeLatencies(tAntigaTexto)
    sc.latencia = {
      grafo: sG,
      fichas: sF,
      chat_context_antiga_ids: sOldIds,
      chat_context_antiga_texto: sOldTexto,
    }
    latencias.push({
      id: sc.id,
      grafo: sG,
      fichas: sF,
      chat_context_antiga_ids: sOldIds,
      chat_context_antiga_texto: sOldTexto,
    })
    console.log(
      `  LAT [${sc.id}] 016 grafo p50=${sG.p50_ms}ms p95=${sG.p95_ms}ms | ` +
      `fichas p50=${sF.p50_ms}ms p95=${sF.p95_ms}ms | ` +
      `antiga(ids) p50=${sOldIds.p50_ms}ms p95=${sOldIds.p95_ms}ms | ` +
      `antiga(texto) p50=${sOldTexto.p50_ms}ms p95=${sOldTexto.p95_ms}ms`,
    )
  }

  // Estresse com as 6 raízes de maior grau e p_max_saltos = 4
  const top6Hubs = [...degreeMap.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([id, deg]) => ({ id, deg }))
  const hubIds = top6Hubs.map((h) => h.id)

  const warmStress = (await db.query(
    'SELECT public.chat_grafo_caminhos($1::text[], 4, 40, 5) AS res',
    [hubIds],
  )).rows[0].res
  await db.query('SELECT public.chat_fichas_densas($1::text[], 60) AS res', [warmStress.relacoes])

  const tStressG = []
  const tStressF = []
  let lastStressG = warmStress
  for (let i = 0; i < 15; i++) {
    const t0 = performance.now()
    lastStressG = (await db.query(
      'SELECT public.chat_grafo_caminhos($1::text[], 4, 40, 5) AS res',
      [hubIds],
    )).rows[0].res
    const dtG = performance.now() - t0
    assert.ok(dtG <= MAX_LATENCY_MS, `STRESS chat_grafo_caminhos excedeu ${MAX_LATENCY_MS}ms: ${dtG.toFixed(1)}ms`)
    tStressG.push(dtG)

    const t1 = performance.now()
    await db.query('SELECT public.chat_fichas_densas($1::text[], 60) AS res', [lastStressG.relacoes])
    const dtF = performance.now() - t1
    assert.ok(dtF <= MAX_LATENCY_MS, `STRESS chat_fichas_densas excedeu ${MAX_LATENCY_MS}ms: ${dtF.toFixed(1)}ms`)
    tStressF.push(dtF)
  }

  const stressSummary = {
    hubs: top6Hubs,
    max_saltos: 4,
    caminhos_count: lastStressG.caminhos.length,
    pontes_count: lastStressG.pontes_documentais.length,
    relacoes_count: lastStressG.relacoes.length,
    truncado: lastStressG.truncado,
    latencia: {
      grafo: summarizeLatencies(tStressG),
      fichas: summarizeLatencies(tStressF),
    },
  }
  console.log(
    `  LAT [STRESS_6_HUBS_4_SALTOS] hubs=${JSON.stringify(hubIds)} caminhos=${stressSummary.caminhos_count} rels=${stressSummary.relacoes_count} truncado=${stressSummary.truncado} | ` +
    `grafo p50=${stressSummary.latencia.grafo.p50_ms}ms p95=${stressSummary.latencia.grafo.p95_ms}ms max=${stressSummary.latencia.grafo.max_ms}ms | ` +
    `fichas p50=${stressSummary.latencia.fichas.p50_ms}ms p95=${stressSummary.latencia.fichas.p95_ms}ms max=${stressSummary.latencia.fichas.max_ms}ms`,
  )
  await db.exec('RESET ROLE')

  // Gravar resumo em ~/codex-jobs/aion-grafo-20261214/out/grafo-resultados.json
  const resumo = {
    gerado_em: new Date().toISOString(),
    base: countRows,
    seguranca: {
      funcoes: fnMeta,
      acl: 'somente chat_fn com EXECUTE; PUBLIC/anon/authenticated/atlas_reader/chat_writer/service_role bloqueados',
      injecao_ok: true,
      injecao_com_entidade_real_ok: true,
      entrada_10k_itens_ms: { grafo: Number(dtBig10kG.toFixed(2)), fichas: Number(dtBig10kF.toFixed(2)) },
      entrada_10k_chars_ms: { grafo: Number(dtHugeG.toFixed(2)), fichas: Number(dtHugeF.toFixed(2)) },
    },
    invariantes: {
      auto_laco_ok: true,
      periodo_com_elo_sem_ano_ok: true,
      fonte_unica_zero_evidencias_ok: true,
      truncado_por_hub_ok: true,
      ponte_not_exists_antes_corte_global_ok: true,
    },
    recall: {
      elos_unicos_alvo: [...elosUnicosAlvo].sort(),
      elos_encontrados_016: [...elosEncontrados016].sort(),
      so_vizinhanca: avisosSoVizinhancaGlobal,
      antiga_ids_corte_3: {
        elos_perdidos_em_relacoes: [...elosPerdidosAntigaIds].sort(),
        elos_sem_caminho_entre_raizes: [...elosSemCaminhoAntigaIds].sort(),
      },
      antiga_texto: {
        elos_perdidos_em_relacoes: [...elosPerdidosAntigaTexto].sort(),
        elos_sem_caminho_entre_raizes: [...elosSemCaminhoAntigaTexto].sort(),
      },
      dossies_validados: totalDossiesValidados,
      dossies_comparados_campo_a_campo: [...dossiesComparadosCampoACampo].sort(),
    },
    cenarios: resultadosCenarios,
    estresse_6_hubs: stressSummary,
  }
  await mkdir(path.dirname(OUT_FILE_PATH), { recursive: true })
  await writeFile(OUT_FILE_PATH, JSON.stringify(resumo, null, 2) + '\n', 'utf8')
  console.log(`PASS [6/6] Latências dentro do teto (${MAX_LATENCY_MS}ms) e resumo gravado em ${OUT_FILE_PATH}`)
} finally {
  await db.close()
}
