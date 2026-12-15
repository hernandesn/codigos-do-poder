#!/usr/bin/env node
// Teste rápido de integridade do padrão-ouro + regressão de recall narrativo.
// Uso:
//   node tests/narrativa/recall_test.mjs                       # core atual (novo, com 017), pisos por modo
//   node tests/narrativa/recall_test.mjs --baseline            # corte antigo (cd6c8c0, sem 016/017), pisos legados
//   node tests/narrativa/recall_test.mjs --grafo               # core atual + 016 grafo + 017 casos (role chat_fn), pisos com grafo
//   node tests/narrativa/recall_test.mjs --meta --grafo        # exige 12/12 elos obrigatórios íntegros c/ evidência em todos os casos no modo avancado
//   node tests/narrativa/recall_test.mjs [--core-dir <dir>] [--baseline-ref <ref>] [--retriever <fn>] [--extra-sql <files>] [--mode <modo>] [--with-016|--no-016]

import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runBenchmark } from './benchmark_recall.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const REPO_ROOT = resolve(__dirname, '../..')

function validateGoldenAgainstBase() {
  const goldenPath = join(__dirname, 'golden/golden_v1.json')
  const rubricaPath = join(__dirname, 'golden/rubrica.json')
  const basePath = process.env.ATLAS_BASE_JSON
    ? (isAbsolute(process.env.ATLAS_BASE_JSON) ? process.env.ATLAS_BASE_JSON : resolve(REPO_ROOT, process.env.ATLAS_BASE_JSON))
    : resolve(REPO_ROOT, '../data/base-publicada-2.2.json')

  assert.equal(existsSync(goldenPath), true, `golden_v1.json ausente: ${goldenPath}`)
  assert.equal(existsSync(rubricaPath), true, `rubrica.json ausente: ${rubricaPath}`)
  assert.equal(existsSync(basePath), true, `base-publicada-2.2.json ausente: ${basePath}`)

  const golden = JSON.parse(readFileSync(goldenPath, 'utf8'))
  const rubrica = JSON.parse(readFileSync(rubricaPath, 'utf8'))
  const base = JSON.parse(readFileSync(basePath, 'utf8'))

  const requiredDocs = [
    'cabeca-moraes.txt',
    'cabeca-moraes-PLANO_DE_EDICAO.md',
    'moraes-soros.txt',
    'soros-terras.txt',
    'soros-terras-PLANO_DE_EDICAO.md',
  ]
  // Transcrições e planos de edição são PRIVADOS e nunca entram no repositório público.
  // Lidos de NARRATIVA_GOLDEN_PRIVADO (padrão: pasta privada no box); sem a pasta, o teste segue só com o
  // golden_v1.json (resumo estruturado, sem texto literal das transcrições) e avisa SKIP.
  const privadoDir = process.env.NARRATIVA_GOLDEN_PRIVADO || '/workspace/codigos-do-poder/aion-narrativa-20261214/golden-privado'
  if (existsSync(privadoDir)) {
    for (const doc of requiredDocs) {
      assert.equal(existsSync(join(privadoDir, doc)), true, `Arquivo de referência privado ausente: ${doc}`)
    }
  } else {
    console.log('SKIP referências privadas (NARRATIVA_GOLDEN_PRIVADO ausente); validação segue com golden_v1.json')
  }
  assert.equal(existsSync(join(__dirname, 'golden/transcricoes')), false, 'transcrições não podem ficar dentro do repositório')

  assert.equal(rubrica.versao, 'rubrica-1.0')
  const somaPesos = rubrica.criterios.reduce((acc, c) => acc + Number(c.peso), 0)
  assert.equal(somaPesos, 100, `Soma dos pesos da rubrica deve ser 100 (atual=${somaPesos})`)
  assert.equal(rubrica.aprovacao.pontuacao_minima, 85, 'Aprovação mínima da rubrica deve ser 85')

  const nodeMap = new Map(base.nos.map((n) => [n.id, n]))
  const edgeMap = new Map(base.conexoes.map((e) => [e.id, e]))
  const srcMap = new Map(base.fontes.map((f) => [f.id, f]))

  assert.equal(golden.versao, 'golden-1.0', 'versao do golden deve ser golden-1.0')
  assert.ok(Array.isArray(golden.casos) && golden.casos.length >= 8, 'golden precisa ter ao menos 8 casos')

  const obrigatorios12 = ['SB07', 'SB08', 'SOE08', 'T17-E001', 'T17-E002', 'RL01', 'SB01', 'SB02', 'SB03', 'SB04', 'RL36', 'BR26_B01']
  for (const id of [...obrigatorios12, 'SOE04']) {
    assert.equal(edgeMap.has(id), true, `Elo obrigatório ausente da base publicada: ${id}`)
  }
  assert.equal(srcMap.has('SB-F05'), true, 'Fonte obrigatória SB-F05 ausente da base publicada')

  const coveredLinks = new Set()
  const coveredFontes = new Set()
  const videosSeen = new Set()
  const cenariosSeen = new Set()
  const forbiddenIdPattern = /\b(?:SB0\d|SB-F\d+|SOE\d+|T17-[EF]\d+|RL\d+|RLBR-F\d+|BR26_[A-Z]\d+|BP\d+|SO0\d)\b/

  for (const caso of golden.casos) {
    assert.ok(caso.id && caso.pergunta, `Caso inválido: ${JSON.stringify(caso)}`)
    assert.equal(
      forbiddenIdPattern.test(caso.pergunta),
      false,
      `Pergunta do caso ${caso.id} não pode conter IDs internos: "${caso.pergunta}"`,
    )
    videosSeen.add(caso.video)
    cenariosSeen.add(caso.cenario)

    assert.ok(caso.tese_gancho_esperado && caso.tese_gancho_esperado.length >= 20, `${caso.id}: tese_gancho_esperado ausente`)
    assert.ok(caso.estrutura_esperada?.gancho && caso.estrutura_esperada?.escalada && caso.estrutura_esperada?.revelacao && caso.estrutura_esperada?.hipotese_rotulada, `${caso.id}: estrutura_esperada incompleta`)
    assert.ok(caso.tom_esperado?.estilo, `${caso.id}: tom_esperado ausente`)

    for (const linkId of caso.expected_links) {
      assert.equal(edgeMap.has(linkId), true, `${caso.id}: expected_link inexistente na base: ${linkId}`)
      coveredLinks.add(linkId)
    }
    for (const srcId of caso.expected_fontes) {
      assert.equal(srcMap.has(srcId), true, `${caso.id}: expected_fonte inexistente na base: ${srcId}`)
      coveredFontes.add(srcId)
    }
    assert.ok(Array.isArray(caso.cadeia_esperada) && caso.cadeia_esperada.length > 0, `${caso.id}: cadeia_esperada vazia`)
    for (const passo of caso.cadeia_esperada) {
      assert.equal(nodeMap.has(passo.origem), true, `${caso.id}: nó origem inexistente: ${passo.origem}`)
      assert.equal(nodeMap.has(passo.destino), true, `${caso.id}: nó destino inexistente: ${passo.destino}`)
      const edge = edgeMap.get(passo.elo)
      assert.ok(edge, `${caso.id}: elo inexistente na base: ${passo.elo}`)
      assert.equal(edge.origem, passo.origem, `${caso.id}: origem divergente em ${passo.elo} (esperado ${edge.origem}, recebido ${passo.origem})`)
      assert.equal(edge.destino, passo.destino, `${caso.id}: destino divergente em ${passo.elo} (esperado ${edge.destino}, recebido ${passo.destino})`)
      assert.equal(edge.tipo, passo.tipo, `${caso.id}: tipo divergente em ${passo.elo}`)
      assert.ok(passo.direcao && passo.periodo, `${caso.id}: direcao/periodo ausente em ${passo.elo}`)
    }
  }

  for (const id of [...obrigatorios12, 'SOE04']) {
    assert.equal(coveredLinks.has(id), true, `Elo obrigatório ${id} não está coberto em nenhum caso do golden_v1.json`)
  }
  assert.equal(coveredFontes.has('SB-F05'), true, 'Fonte obrigatória SB-F05 não está coberta em nenhum caso do golden_v1.json')
  for (const v of ['cabeca-moraes', 'moraes-soros', 'soros-terras']) {
    assert.equal(videosSeen.has(v), true, `Vídeo obrigatório ausente no golden: ${v}`)
  }
  for (const c of ['nomes_explicitos', 'texto_livre', 'noticia', 'integridade']) {
    assert.equal(cenariosSeen.has(c), true, `Cenário obrigatório ausente no golden: ${c}`)
  }

  return {
    casos: golden.casos.length,
    linksValidados: coveredLinks.size,
    fontesValidadas: coveredFontes.size,
  }
}

function parseArgs(argv) {
  const opts = {
    meta: false,
    baseline: false,
    grafo: false,
    coreDir: null,
    baselineRef: null,
    retriever: 'chat_context',
    extraSql: null,
    mode: null,
    with016: undefined,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Falta valor para ${a}`)
      return argv[++i]
    }
    if (a === '--meta') opts.meta = true
    else if (a === '--baseline') opts.baseline = true
    else if (a === '--grafo') opts.grafo = true
    else if (a === '--core-dir') opts.coreDir = next()
    else if (a === '--baseline-ref') {
      opts.baselineRef = next()
      opts.baseline = true
    } else if (a === '--retriever') opts.retriever = next()
    else if (a === '--extra-sql') opts.extraSql = next()
    else if (a === '--mode') opts.mode = next()
    else if (a === '--with-016' || a === '--with-017') opts.with016 = true
    else if (a === '--no-016' || a === '--no-017') opts.with016 = false
    else throw new Error(`Flag desconhecida: ${a}`)
  }
  return opts
}

const opts = parseArgs(process.argv.slice(2))

// (a) Valida padrão-ouro contra base publicada 2.2
const goldenStats = validateGoldenAgainstBase()
console.log(`PASS validação golden_v1.json contra base-publicada-2.2.json (${goldenStats.casos} casos, ${goldenStats.linksValidados} elos distintos, ${goldenStats.fontesValidadas} fontes distintas, 0 IDs vazados em perguntas)`)

// (b) Roda harness de recall (padrão: core atual com 017; --baseline: cd6c8c0 sem 016/017; --grafo: 016+017 como chat_fn)
const baselineRef = opts.baseline ? (opts.baselineRef ?? 'cd6c8c0') : null
const with016 = opts.grafo ? true : (opts.with016 !== undefined ? opts.with016 : !baselineRef)
const runMode = opts.meta ? (opts.mode ?? 'avancado') : opts.mode

const report = await runBenchmark({
  coreDir: opts.coreDir,
  baselineRef,
  retriever: opts.retriever,
  extraSql: opts.extraSql,
  mode: runMode,
  with016,
  withGrafo: opts.grafo,
})

const piso = JSON.parse(readFileSync(join(__dirname, 'recall_piso.json'), 'utf8'))
const r = report.resumo
const tol = 1e-6
const failures = []

if (opts.meta) {
  const targetVar = r.estagio_3_por_variante.avancado ? 'avancado' : report.meta.variantes[0]?.nome
  const rv = r.estagio_3_por_variante[targetVar]
  const e12 = r.elos_obrigatorios_12.por_variante[targetVar]
  const f05 = r.sb_f05.por_variante[targetVar]

  if (targetVar !== 'avancado') {
    failures.push(`--meta exige modo avancado disponível no core (obtido ${targetVar})`)
  }
  if (r.estagio_2_sql.recall < 1 - tol) {
    failures.push(`--meta exige 100% no Estágio 2 (SQL): obtido ${(r.estagio_2_sql.recall * 100).toFixed(1)}% (${r.estagio_2_sql.elos_integros}/${r.total_ocorrencias_elos_esperados})`)
  }
  if (!opts.grafo) {
    if (rv.recall < 1 - tol) {
      failures.push(`--meta exige 100% de elos íntegros (rel+fonte) no modo ${targetVar}: obtido ${(rv.recall * 100).toFixed(1)}% (${rv.elos_integros}/${r.total_ocorrencias_elos_esperados})`)
    }
    if (rv.recall_com_evidencia < 1 - tol) {
      failures.push(`--meta exige 100% de elos íntegros com evidência (trecho/localizador) no modo ${targetVar}: obtido ${(rv.recall_com_evidencia * 100).toFixed(1)}% (${rv.elos_integros_com_evidencia}/${r.total_ocorrencias_elos_esperados})`)
    }
  }
  if (e12.integros_em_todos < 12) {
    failures.push(`--meta exige 12/12 elos obrigatórios íntegros em todos os casos (${targetVar}): obtido ${e12.integros_em_todos}/12`)
  }
  if (e12.com_evidencia_em_todos < 12) {
    failures.push(`--meta exige 12/12 elos obrigatórios íntegros com evidência em todos os casos (${targetVar}): obtido ${e12.com_evidencia_em_todos}/12`)
  }
  const soe04Row = (report.consolidado_elos_adicionais ?? []).find((x) => x.elo === 'SOE04')
  if (soe04Row && !soe04Row.por_variante?.[targetVar]?.com_evidencia_em_todos) {
    failures.push(`--meta exige SOE04 íntegro com evidência em todos os casos (${targetVar}): obtido ${soe04Row.por_variante?.[targetVar]?.com_evidencia ?? 0}/${soe04Row.casos_esperados}`)
  }
  if (f05.com_evidencia_completa < r.sb_f05.casos_esperados) {
    failures.push(`--meta exige SB-F05 com evidência em todos os casos esperados (${targetVar}): obtido ${f05.com_evidencia_completa}/${r.sb_f05.casos_esperados}`)
  }
} else {
  const s2Min = opts.grafo
    ? (piso.estagio_2_sql_recall_min_grafo ?? piso.estagio_2_sql_recall_min)
    : piso.estagio_2_sql_recall_min
  const varPisos = opts.grafo ? (piso.por_variante_grafo ?? {}) : (piso.por_variante ?? {})

  if (r.estagio_2_sql.recall + tol < s2Min) {
    failures.push(`Regressão no Estágio 2 (SQL): obtido ${r.estagio_2_sql.recall} < piso ${s2Min}`)
  }
  for (const v of report.meta.variantes) {
    const pv = varPisos[v.nome]
    if (!pv) {
      failures.push(`Piso não definido em recall_piso.json para a variante "${v.nome}"${opts.grafo ? ' (--grafo)' : ''}`)
      continue
    }
    const rv = r.estagio_3_por_variante[v.nome]
    const e12 = r.elos_obrigatorios_12.por_variante[v.nome]
    const f05 = r.sb_f05.por_variante[v.nome]

    if (rv.recall + tol < pv.recall_min) {
      failures.push(`Regressão [${v.nome}] recall íntegro: obtido ${rv.recall} < piso ${pv.recall_min}`)
    }
    if (rv.recall_com_evidencia + tol < pv.recall_com_evidencia_min) {
      failures.push(`Regressão [${v.nome}] recall c/ evidência: obtido ${rv.recall_com_evidencia} < piso ${pv.recall_com_evidencia_min}`)
    }
    if (e12.integros_em_ao_menos_um < pv.elos_obrigatorios_12_em_ao_menos_um_caso_min) {
      failures.push(`Regressão [${v.nome}] 12 elos obrigatórios (>=1 caso): obtido ${e12.integros_em_ao_menos_um} < piso ${pv.elos_obrigatorios_12_em_ao_menos_um_caso_min}`)
    }
    if (typeof pv.elos_obrigatorios_12_em_todos_min === 'number' && e12.integros_em_todos < pv.elos_obrigatorios_12_em_todos_min) {
      failures.push(`Regressão [${v.nome}] 12 elos obrigatórios (todos os casos): obtido ${e12.integros_em_todos} < piso ${pv.elos_obrigatorios_12_em_todos_min}`)
    }
    if (typeof pv.elos_obrigatorios_12_com_evidencia_em_todos_min === 'number' && e12.com_evidencia_em_todos < pv.elos_obrigatorios_12_com_evidencia_em_todos_min) {
      failures.push(`Regressão [${v.nome}] 12 elos obrigatórios c/ evidência (todos os casos): obtido ${e12.com_evidencia_em_todos} < piso ${pv.elos_obrigatorios_12_com_evidencia_em_todos_min}`)
    }
    if (f05.presente < pv.sb_f05_casos_min) {
      failures.push(`Regressão [${v.nome}] fonte SB-F05: obtido ${f05.presente} < piso ${pv.sb_f05_casos_min}`)
    }
    if (typeof pv.sb_f05_com_evidencia_min === 'number' && f05.com_evidencia_completa < pv.sb_f05_com_evidencia_min) {
      failures.push(`Regressão [${v.nome}] fonte SB-F05 c/ evidência: obtido ${f05.com_evidencia_completa} < piso ${pv.sb_f05_com_evidencia_min}`)
    }
    if (typeof pv.casos_completos_min === 'number' && rv.casos_completos_sobreviventes < pv.casos_completos_min) {
      failures.push(`Regressão [${v.nome}] casos completos (017): obtido ${rv.casos_completos_sobreviventes} < piso ${pv.casos_completos_min}`)
    }
  }
}

const varSummary = report.meta.variantes.map((v) => {
  const rv = r.estagio_3_por_variante[v.nome]
  const e12 = r.elos_obrigatorios_12.por_variante[v.nome]
  const f05 = r.sb_f05.por_variante[v.nome]
  return `${v.nome}(${rv.teto_chars})=${rv.elos_integros}/${r.total_ocorrencias_elos_esperados}(${(rv.recall * 100).toFixed(1)}%, ev=${rv.elos_integros_com_evidencia}, 12-elos=${e12.integros_em_todos}/12 todos [${e12.com_evidencia_em_todos} ev.], SB-F05=${f05.presente}/${r.sb_f05.casos_esperados}, casos=${rv.casos_completos_sobreviventes})`
}).join(' | ')

console.log(
  `Medido (${report.meta.duracao_ms} ms, ${report.meta.core_tipo}, grafo=${Boolean(report.meta.with_grafo)}, 016=${Boolean(report.meta.migration_016_grafo_aplicada)}, 017=${Boolean(report.meta.migration_017_casos_aplicada)}, chat_fn=${Boolean(report.meta.role_chat_fn)}): ` +
  `S2=${r.estagio_2_sql.elos_integros}/${r.total_ocorrencias_elos_esperados} (${(r.estagio_2_sql.recall * 100).toFixed(1)}%) | ${varSummary}`,
)

if (failures.length) {
  for (const f of failures) console.error(`FAIL: ${f}`)
  process.exitCode = 1
} else {
  const scope = opts.meta
    ? (opts.grafo ? 'meta --grafo (12/12 elos obrigatórios + SOE04 + SB-F05 íntegros c/ evidência em todos os casos no avancado)' : 'meta 100% (avancado c/ evidência)')
    : (baselineRef ? `baseline ${baselineRef}` : (opts.grafo ? `core atual + grafo 016 + 017 (${piso.versao})` : `core atual + 017 (${piso.versao})`))
  console.log(`PASS recall_test (${scope})`)
}
