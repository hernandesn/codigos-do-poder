import {
  apelidarRecorte,
  boundContextJson,
  buildSystemPrompt,
  chatSpendCeilingUsd,
  CHAT_CONTEXT_BUDGET,
  CHAT_CONTEXT_JSON_MAX,
  CHAT_DAILY_BUDGET_USD,
  CHAT_ENTITY_MAX,
  estimarOrcamentoRoteiro,
  planejarOrcamentoRoteiro,
  ROTEIRO_TETO_USD,
  type ChatContextCase,
  type ChatContextMode,
  type ChatContextPayload,
  isPautaRequest,
  mergeGrafoIntoContext,
  modelRequestBody,
  prepareChat,
  recuperarContexto,
  sanitizePublicCase,
  saoPauloDay,
  validateChatBody,
} from './chat_core.ts'
import type { FichasDensasResult, GrafoCaminhosResult } from './pg_grafo_db.ts'
import { createMemoryDb } from './memory_db.ts'

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

function eq<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}\n actual=${JSON.stringify(actual)}\n expected=${JSON.stringify(expected)}`)
  }
}

function acceptedKey() {
  return { ok: true as const, limitUsd: 10, remainingUsd: 10 }
}

/** FichaFonte (016) não tem `acesso`. Os testes antigos marcam a nota como lida e vazia. */
function marcarAcessoVerificado(fichas: FichasDensasResult, acesso: string | null = null): void {
  for (const ficha of fichas.fichas ?? []) {
    for (const ev of ficha.evidencias ?? []) {
      if (ev?.fonte && typeof ev.fonte === 'object') {
        ;(ev.fonte as { acesso?: string | null }).acesso = acesso
      }
    }
  }
}

function buildLargeSyntheticContext(opts: {
  peripheralCount?: number
  peripheralTextLen?: number
  uncitedSources?: number
  casesCount?: number
} = {}): ChatContextPayload {
  const peripheralCount = opts.peripheralCount ?? 70
  const peripheralTextLen = opts.peripheralTextLen ?? 900
  const uncitedSources = opts.uncitedSources ?? 30
  const casesCount = opts.casesCount ?? 4

  const chainEntities = [
    { id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa', grau: 0, nota: 'Economista, ex-presidente do Banco Central e ex-diretor da SFM.' },
    { id: 'pedro_abramovay', nome: 'Pedro Abramovay', tipo: 'pessoa', grau: 0, nota: 'Ex-diretor para América Latina e vice-presidente da OSF.' },
    { id: 'adecoagro', nome: 'Adecoagro S.A.', tipo: 'empresa', grau: 0, nota: 'Empresa agroindustrial com terras na América do Sul.' },
    { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa', grau: 1, nota: 'Gestora de recursos de George Soros.' },
    { id: 'osf', nome: 'Open Society Foundations', tipo: 'fundacao', grau: 1, nota: 'Rede filantrópica fundada por George Soros.' },
    { id: 'bcb', nome: 'Banco Central do Brasil', tipo: 'instituicao', grau: 1, nota: 'Autoridade monetária brasileira.' },
    { id: 'quantum_partners', nome: 'Quantum Partners LP', tipo: 'fundo', grau: 1, nota: 'Veículo gerido pela Soros Fund Management.' },
    { id: 'pampas_humedas', nome: 'Pampas Humedas LLC', tipo: 'empresa', grau: 1, nota: 'Veículo ligado à participação inicial na Adecoagro.' },
  ]

  const chainRelations = [
    {
      id: 'SB07',
      origem: 'arminio_fraga',
      destino: 'sfm',
      tipo: 'cargo_profissional',
      periodo: '1993–1998',
      estado: 'historico',
      confianca: 'media',
      afirmacao: 'Armínio Fraga foi Managing Director e gestor de portfólio da Soros Fund Management.',
      limite: 'Autodescrição institucional; meses exatos de entrada e saída ausentes.',
      fontes: ['SB-F06'],
      grau: 1,
    },
    {
      id: 'SB08',
      origem: 'arminio_fraga',
      destino: 'bcb',
      tipo: 'cargo_publico',
      periodo: '1999–2002',
      estado: 'historico',
      confianca: 'alta',
      afirmacao: 'Armínio Fraga foi nomeado presidente do Banco Central do Brasil em 03/03/1999.',
      limite: 'O decreto documenta a nomeação e o período no cargo.',
      fontes: ['SB-F07'],
      grau: 1,
    },
    {
      id: 'SOE04',
      origem: 'sfm',
      destino: 'osf',
      tipo: 'gestao_ativos',
      periodo: '2017–2026',
      estado: 'retrato_documental',
      confianca: 'alta',
      afirmacao: 'Soros Fund Management atua como principal gestora de ativos da Open Society Foundations.',
      limite: 'Gestão de portfólio não equivale automaticamente a direção programática.',
      fontes: ['SO07'],
      grau: 2,
    },
    {
      id: 'SOE08',
      origem: 'pedro_abramovay',
      destino: 'osf',
      tipo: 'cargo_executivo',
      periodo: '2013–2024',
      estado: 'historico',
      confianca: 'alta',
      afirmacao: 'Pedro Abramovay dirigiu a operação da Open Society Foundations para a América Latina.',
      limite: 'Cargo executivo regional documentado em registros institucionais.',
      fontes: ['SO09'],
      grau: 1,
    },
    {
      id: 'SB02',
      origem: 'quantum_partners',
      destino: 'adecoagro',
      tipo: 'participacao_acionaria',
      periodo: '2011–2017',
      estado: 'historico',
      confianca: 'alta',
      afirmacao: 'Quantum Partners LP declarou posição acionária relevante na Adecoagro em formulários SEC, encerrada em 2017.',
      limite: 'Posição encerrada segundo Schedule 13G/A de 2017.',
      fontes: ['SB-F05'],
      grau: 1,
    },
  ]

  const chainSources = [
    {
      id: 'SB-F06',
      titulo: 'Gávea Investimentos — perfil de Armínio Fraga',
      editor: 'Gávea Investimentos',
      url: 'https://example.org/gavea-fraga',
      tipo: 'documento_primario',
      localizador: 'Seção Equipe, perfil de Armínio Fraga',
      evidencias: [{
        relationship_id: 'SB07',
        evidence_level: 'excerpt_checked',
        passage_locator: 'Seção Equipe, perfil de Armínio Fraga, parágrafo 2',
        excerpt_text: 'Armínio Fraga atuou como Managing Director na Soros Fund Management entre 1993 e 1998.',
        independence_key: 'indep:gavea-perfil-fraga',
      }],
    },
    {
      id: 'SB-F07',
      titulo: 'Banco Central do Brasil — galeria de presidentes',
      editor: 'Banco Central do Brasil',
      url: 'https://example.org/bcb-presidentes',
      tipo: 'documento_primario',
      localizador: 'Tabela de presidentes, linha 1999–2002',
      evidencias: [{
        relationship_id: 'SB08',
        evidence_level: 'passage_checked',
        passage_locator: 'Comoc, tabela oficial de presidentes, 03/03/1999',
        excerpt_text: 'Nomeação de Armínio Fraga Neto para a presidência do Banco Central em 03/03/1999.',
        independence_key: 'indep:bcb-galeria',
      }],
    },
    {
      id: 'SO07',
      titulo: 'Soros Fund Management — apresentação institucional',
      editor: 'Soros Fund Management',
      url: 'https://example.org/sfm-about',
      tipo: 'documento_primario',
      localizador: 'Página inicial, About SFM',
      evidencias: [{
        relationship_id: 'SOE04',
        evidence_level: 'excerpt_checked',
        passage_locator: 'Texto inicial: principal gestor de ativos da OSF',
        excerpt_text: 'Soros Fund Management LLC é o principal gestor de investimentos da Open Society Foundations.',
        independence_key: 'indep:sfm-home',
      }],
    },
    {
      id: 'SO09',
      titulo: 'Open Society Foundations — liderança regional',
      editor: 'Open Society Foundations',
      url: 'https://example.org/osf-abramovay',
      tipo: 'documento_primario',
      localizador: 'Perfil institucional de Pedro Abramovay',
      evidencias: [{
        relationship_id: 'SOE08',
        evidence_level: 'excerpt_checked',
        passage_locator: 'Bio institucional, América Latina e Caribe',
        excerpt_text: 'Pedro Abramovay atuou como diretor para América Latina e vice-presidente de programas na OSF.',
        independence_key: 'indep:osf-abramovay',
      }],
    },
    {
      id: 'SB-F05',
      titulo: 'SEC Schedule 13G/A — Adecoagro S.A. (2017)',
      editor: 'SEC EDGAR',
      url: 'https://example.org/sec-13g-adecoagro-2017',
      tipo: 'registro_regulatorio',
      localizador: 'Item 4, encerramento de posição acionária declarada em 2017',
      evidencias: [{
        relationship_id: 'SB02',
        evidence_level: 'excerpt_checked',
        passage_locator: 'Schedule 13G/A, Item 4 e assinatura de 2017',
        excerpt_text: 'Quantum Partners LP reportou redução abaixo do limiar de 5% e encerramento da posição declarada na Adecoagro em 2017.',
        independence_key: 'indep:sec-edgar-sb-f05',
      }],
    },
  ]

  const peripheralEntities = Array.from({ length: peripheralCount }, (_, i) => ({
    id: `perif_ent_${i}`,
    nome: `Entidade Periférica ${i}`,
    tipo: 'instituicao',
    grau: 2,
    nota: `Nota periférica longa ${i}: ` + 'p'.repeat(Math.floor(peripheralTextLen / 2)),
  }))

  const peripheralRelations = Array.from({ length: peripheralCount }, (_, i) => ({
    id: `PERIF_R${i}`,
    origem: i % 2 === 0 ? 'sfm' : 'osf',
    destino: `perif_ent_${i}`,
    tipo: 'mencao_secundaria',
    periodo: '2010–2020',
    estado: 'historico',
    confianca: 'baixa',
    afirmacao: `Relação periférica ${i}: ` + 'a'.repeat(peripheralTextLen),
    limite: `Limite periférico ${i}: ` + 'l'.repeat(200),
    fontes: [`PERIF_F${i}`],
    grau: 2,
  }))

  const peripheralSources = Array.from({ length: peripheralCount }, (_, i) => ({
    id: `PERIF_F${i}`,
    titulo: `Fonte periférica ${i}: ` + 't'.repeat(160),
    editor: 'Arquivo Periférico',
    url: `https://example.org/perif/${i}`,
    tipo: 'imprensa',
    localizador: `Página ${i + 1}`,
    evidencias: [{
      relationship_id: `PERIF_R${i}`,
      evidence_level: 'citation_reference',
      passage_locator: `Localizador periférico ${i}: ` + 'k'.repeat(200),
      excerpt_text: `Trecho periférico ${i}: ` + 'x'.repeat(peripheralTextLen),
      independence_key: `indep:perif-${i}`,
    }],
  }))

  const uncited = Array.from({ length: uncitedSources }, (_, i) => ({
    id: `UNCITED_F${i}`,
    titulo: `Fonte solta não citada ${i}: ` + 'u'.repeat(300),
    editor: 'Catálogo Solto',
    url: `https://example.org/uncited/${i}`,
    tipo: 'imprensa',
    evidencias: [{
      relationship_id: `INEXISTENTE_${i}`,
      evidence_level: 'citation_reference',
      passage_locator: 'Localizador solto',
      excerpt_text: 'z'.repeat(600),
      independence_key: `indep:uncited-${i}`,
    }],
  }))

  const casos: ChatContextCase[] = Array.from({ length: casesCount }, (_, i) => ({
    id: `OP_TEST_${i + 1}`,
    titulo: `Dossiê Investigativo ${i + 1} — circulação SFM/OSF/Adecoagro`,
    periodo: '1993–2017',
    esfera: 'financeira e institucional',
    atores: ['Armínio Fraga', 'Soros Fund Management', 'Open Society Foundations', 'Pedro Abramovay'],
    mecanismo: 'Circulação de executivos e veículos de investimento documentados em registros públicos.',
    decisao_pretendida: 'Política monetária, gestão patrimonial e participação societária no agronegócio.',
    resultado: 'Posição acionária da Quantum Partners encerrada em 2017 segundo formulário regulatório.',
    beneficiarios: ['Acionistas declarados da Adecoagro', 'Gestores institucionais documentados'],
    explicacoes_concorrentes: ['Carreira independente no mercado financeiro explica a transição sem coordenação.'],
    conclusao: 'Elo profissional e societário documentado; coordenação política requer prova adicional.',
    limites: ['Autodescrição institucional sem contrato integral de trabalho.'],
    documentos_faltantes: ['Atas do conselho da Adecoagro 2011–2017', 'Relatório integral de posições da Quantum Partners'],
  }))

  return {
    raizes: chainEntities.slice(0, 3).map(({ id, nome, tipo }) => ({ id, nome, tipo })),
    // Coloca itens da cadeia no FIM de propósito para provar que a priorização não depende da ordem de entrada.
    entidades: [...peripheralEntities, ...chainEntities],
    relacoes: [...peripheralRelations, ...chainRelations],
    fontes: [...uncited, ...peripheralSources, ...chainSources],
    casos,
    ligacoes_entre_raizes: [
      { de: 'arminio_fraga', para: 'pedro_abramovay', via: 'sfm', relacoes: ['SB07', 'SOE04', 'SOE08'] },
      { de: 'arminio_fraga', para: 'adecoagro', via: 'quantum_partners', relacoes: ['SB08', 'SB02'] },
    ],
  }
}

Deno.test('orçamento por modo: basico, avancado e roteiro respeitados em contexto sintético grande', () => {
  eq(CHAT_CONTEXT_BUDGET.basico, 24_000, 'orçamento basico')
  eq(CHAT_CONTEXT_BUDGET.avancado, 60_000, 'orçamento avancado')
  eq(CHAT_CONTEXT_BUDGET.roteiro, 120_000, 'orçamento roteiro')
  eq(CHAT_CONTEXT_JSON_MAX, CHAT_CONTEXT_BUDGET.basico, 'compatibilidade CHAT_CONTEXT_JSON_MAX')

  const big = buildLargeSyntheticContext({ peripheralCount: 85, peripheralTextLen: 1000, uncitedSources: 35, casesCount: 4 })
  const rawLen = JSON.stringify(big).length
  assert(rawLen > 160_000, `esperava contexto > 160k, obteve ${rawLen}`)

  const sizes: Record<ChatContextMode, number> = { basico: 0, avancado: 0, roteiro: 0 }
  for (const mode of ['basico', 'avancado', 'roteiro'] as const) {
    const out = boundContextJson(big, mode)
    sizes[mode] = out.length
    assert(out.length <= CHAT_CONTEXT_BUDGET[mode], `${mode}: ${out.length} > ${CHAT_CONTEXT_BUDGET[mode]}`)
    const aliased = apelidarRecorte(big, mode)
    assert(aliased.json.length <= CHAT_CONTEXT_BUDGET[mode], `${mode} apelidado: ${aliased.json.length} > ${CHAT_CONTEXT_BUDGET[mode]}`)
  }
  assert(sizes.basico < sizes.avancado, `avancado (${sizes.avancado}) deve reter mais que basico (${sizes.basico})`)
  assert(sizes.avancado < sizes.roteiro, `roteiro (${sizes.roteiro}) deve reter mais que avancado (${sizes.avancado})`)
})

Deno.test('nova ordem de compactação: elos de cadeia mantêm trecho, localizador, nível, chave e fonte SB-F05', () => {
  const ctx = buildLargeSyntheticContext({ peripheralCount: 75, peripheralTextLen: 950, uncitedSources: 30, casesCount: 3 })
  const requiredRels = ['SB07', 'SB08', 'SOE04', 'SOE08', 'SB02']
  const requiredSources = ['SB-F06', 'SB-F07', 'SO07', 'SO09', 'SB-F05']

  for (const mode of ['basico', 'avancado', 'roteiro'] as const) {
    const out = boundContextJson(ctx, mode)
    assert(out.length <= CHAT_CONTEXT_BUDGET[mode], `${mode} respeita o teto`)
    const parsed = JSON.parse(out) as ChatContextPayload

    for (const relId of requiredRels) {
      assert(parsed.relacoes.some((r) => r.id === relId), `${mode} preserva elo da cadeia ${relId}`)
    }
    for (const srcId of requiredSources) {
      const fonte = parsed.fontes.find((f) => f.id === srcId)
      assert(fonte, `${mode} preserva fonte da cadeia ${srcId}`)
      assert(Array.isArray(fonte.evidencias) && fonte.evidencias.length > 0, `${mode} preserva evidências em ${srcId}`)
      const ev = fonte.evidencias[0]
      assert(typeof ev.excerpt_text === 'string' && ev.excerpt_text.length > 20, `${mode} preserva trecho em ${srcId}`)
      assert(typeof ev.passage_locator === 'string' && ev.passage_locator.length > 10, `${mode} preserva localizador em ${srcId}`)
      assert(typeof ev.evidence_level === 'string' && ev.evidence_level.length > 0, `${mode} preserva nível em ${srcId}`)
      assert(typeof ev.independence_key === 'string' && ev.independence_key.startsWith('indep:'), `${mode} preserva chave de independência em ${srcId}`)
    }

    // Fontes não citadas por relações mantidas devem ser cortadas antes de mexer na cadeia.
    assert(!parsed.fontes.some((f) => f.id.startsWith('UNCITED_F')), `${mode} descarta fontes não citadas`)

    // Evidências de fontes periféricas foram cortadas gradualmente antes de tocar nas evidências da cadeia:
    // todas as 5 da cadeia sobreviveram intactas e parte/maioria das periféricas foi removida (menor prioridade primeiro).
    const periphFontes = parsed.fontes.filter((f) => f.id.startsWith('PERIF_F'))
    const periphWithEv = periphFontes.filter((f) => (f.evidencias?.length ?? 0) > 0)
    const periphWithoutEv = periphFontes.filter((f) => (f.evidencias?.length ?? 0) === 0)
    assert(periphWithEv.length < 75, `${mode} remove evidências periféricas antes de tocar na cadeia`)
    if (periphWithEv.length > 0 && periphWithoutEv.length > 0) {
      const idx = (id: string) => Number(id.replace('PERIF_F', ''))
      const maxKept = Math.max(...periphWithEv.map((f) => idx(f.id)))
      const minDropped = Math.min(...periphWithoutEv.map((f) => idx(f.id)))
      assert(maxKept < minDropped, `${mode} preserva periféricas de maior prioridade (${maxKept}) antes das de menor (${minDropped})`)
    }
  }
})

Deno.test('stripFonteEvidencias não roda antes do teto: contexto que já cabe preserva todas as evidências', () => {
  const ctx: ChatContextPayload = {
    raizes: [{ id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' }],
    entidades: [
      { id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' },
      { id: 'sfm', nome: 'Soros Fund Management', tipo: 'empresa' },
      { id: 'perif', nome: 'Instituição Periférica', tipo: 'instituicao' },
    ],
    relacoes: [
      { id: 'SB07', origem: 'arminio_fraga', destino: 'sfm', afirmacao: 'Cargo na SFM.', fontes: ['SB-F06'], grau: 1 },
      { id: 'P1', origem: 'sfm', destino: 'perif', afirmacao: 'Contato periférico.', fontes: ['PF1'], grau: 2 },
    ],
    fontes: [
      {
        id: 'SB-F06',
        titulo: 'Perfil Gávea',
        evidencias: [{
          relationship_id: 'SB07',
          evidence_level: 'excerpt_checked',
          passage_locator: 'Equipe, perfil de Fraga',
          excerpt_text: 'Trecho verificado da SFM.',
          independence_key: 'indep:sb-f06',
        }],
      },
      {
        id: 'PF1',
        titulo: 'Fonte periférica',
        evidencias: [{
          relationship_id: 'P1',
          evidence_level: 'passage_checked',
          passage_locator: 'p. 12',
          excerpt_text: 'Trecho periférico que cabe no orçamento.',
          independence_key: 'indep:pf1',
        }],
      },
    ],
  }
  const bound = boundContextJson(ctx, 'basico')
  const parsed = JSON.parse(bound) as ChatContextPayload
  eq(parsed.fontes.find((f) => f.id === 'SB-F06')?.evidencias?.[0]?.excerpt_text, 'Trecho verificado da SFM.', 'evidência principal preservada')
  eq(parsed.fontes.find((f) => f.id === 'PF1')?.evidencias?.[0]?.excerpt_text, 'Trecho periférico que cabe no orçamento.', 'evidência periférica preservada quando cabe')
})

Deno.test('fallback extremo garante o orçamento mesmo com centenas de caminhos e raízes gigantes', () => {
  const hugePaths = Array.from({ length: 150 }, (_, i) => ({
    de: 'r1',
    para: 'r2',
    via: `mid_${i}`,
    relacoes: [`E_${i}_A`, `E_${i}_B`],
  }))
  const hugeRels = hugePaths.flatMap((p, i) => [
    { id: `E_${i}_A`, origem: 'r1', destino: `mid_${i}`, afirmacao: 'x'.repeat(500), fontes: Array.from({ length: 15 }, (_, j) => `F_${i}_${j}`) },
    { id: `E_${i}_B`, origem: `mid_${i}`, destino: 'r2', afirmacao: 'y'.repeat(500), fontes: Array.from({ length: 15 }, (_, j) => `F_${i}_${j}`) },
  ])
  const hugeFontes = hugeRels.flatMap((r) => (r.fontes ?? []).map((fid) => ({
    id: fid,
    titulo: 'Fonte ' + fid,
    evidencias: [{ relationship_id: r.id, evidence_level: 'excerpt_checked', passage_locator: 'p. 1', excerpt_text: 'q'.repeat(400), independence_key: fid }],
  })))
  const pathological: ChatContextPayload = {
    raizes: [
      { id: 'r1', nome: 'Raiz Um ' + 'R'.repeat(5000), tipo: 'pessoa' },
      { id: 'r2', nome: 'Raiz Dois ' + 'S'.repeat(5000), tipo: 'pessoa' },
    ],
    entidades: hugePaths.map((_, i) => ({ id: `mid_${i}`, nome: `Intermediário ${i}` })),
    relacoes: hugeRels,
    fontes: hugeFontes,
    ligacoes_entre_raizes: hugePaths,
    ...({ pontes_entre_raizes: hugePaths.map((p, i) => ({ de: p.de, para: p.para, relacoes: p.relacoes, texto: 'P'.repeat(1000) + i })) } as Record<string, unknown>),
  }

  for (const mode of ['basico', 'avancado', 'roteiro'] as const) {
    const out = boundContextJson(pathological, mode)
    assert(out.length <= CHAT_CONTEXT_BUDGET[mode], `fallback extremo excedeu ${mode}: ${out.length}`)
    const parsed = JSON.parse(out)
    assert(parsed && typeof parsed === 'object', `${mode} produz JSON válido`)
  }
  const tight = boundContextJson(pathological, 'basico', 1200)
  assert(tight.length <= 1200, `teto estreito 1200 excedido: ${tight.length}`)
  JSON.parse(tight)
})

Deno.test('compatibilidade de assinatura antiga e propagação do modo em buildSystemPrompt/prepareChat', async () => {
  const ctx = buildLargeSyntheticContext({ peripheralCount: 40, peripheralTextLen: 800, uncitedSources: 10, casesCount: 2 })
  eq(boundContextJson(ctx), boundContextJson(ctx, 'basico'), 'boundContextJson(ctx) === basico')
  eq(apelidarRecorte(ctx).json, apelidarRecorte(ctx, 'basico').json, 'apelidarRecorte(ctx) === basico')

  const pBasico = buildSystemPrompt('basico', ctx)
  const pAvancado = buildSystemPrompt('avancado', ctx)
  const pRoteiro = buildSystemPrompt('roteiro', ctx)
  assert(pAvancado.length > pBasico.length, `avancado (${pAvancado.length}) deve carregar mais contexto que basico (${pBasico.length})`)
  assert(pRoteiro.length >= pAvancado.length, `roteiro (${pRoteiro.length}) deve carregar >= avancado (${pAvancado.length})`)

  // Verifica que relationship_id dentro de evidencias também recebe apelido [n] e não vaza id interno.
  const aliased = apelidarRecorte(ctx, 'basico')
  const aliasedObj = JSON.parse(aliased.json) as ChatContextPayload
  const fonteSb05 = aliasedObj.fontes.find((f) => (f as unknown as Record<string, unknown>).citacao === '[SB-F05]')
  assert(fonteSb05, 'SB-F05 presente no recorte apelidado')
  const relIdAlias = fonteSb05.evidencias?.[0]?.relationship_id
  assert(typeof relIdAlias === 'string' && /^\[\d+\]$/.test(relIdAlias), `relationship_id apelidado: ${relIdAlias}`)
  const num = relIdAlias.slice(1, -1)
  eq(aliased.idPorNumero[num], 'SB02', 'apelido de relationship_id mapeia de volta para SB02')

  // prepareChat repassa request.modelo para buildSystemPrompt e apelidarRecorte.
  const now = new Date('2026-12-14T12:00:00-03:00')
  const dbBasico = createMemoryDb({ clock: () => now })
  dbBasico.chatContext = async () => structuredClone(ctx)
  const prepBasico = await prepareChat({
    userId: '11111111-1111-4111-8111-111111111111',
    body: { mensagem: 'Explique a cadeia entre Armínio Fraga, Pedro Abramovay e Adecoagro.', contexto: { entidades: ['arminio_fraga', 'pedro_abramovay', 'adecoagro'] }, modelo: 'basico' },
    db: dbBasico,
    clock: () => now,
    inferenceKey: acceptedKey(),
  })
  assert(prepBasico.ok, 'prepareChat basico ok')

  const dbAvancado = createMemoryDb({ clock: () => now })
  dbAvancado.setPaid('11111111-1111-4111-8111-111111111111', 20)
  dbAvancado.chatContext = async () => structuredClone(ctx)
  const prepAvancado = await prepareChat({
    userId: '11111111-1111-4111-8111-111111111111',
    body: { mensagem: 'Explique a cadeia entre Armínio Fraga, Pedro Abramovay e Adecoagro.', contexto: { entidades: ['arminio_fraga', 'pedro_abramovay', 'adecoagro'] }, modelo: 'avancado' },
    db: dbAvancado,
    clock: () => now,
    inferenceKey: acceptedKey(),
  })
  assert(prepAvancado.ok, 'prepareChat avancado ok')

  const sysBasico = ((prepBasico.requestBody.messages as Array<{ content: string }>)[0]).content
  const sysAvancado = ((prepAvancado.requestBody.messages as Array<{ content: string }>)[0]).content
  assert(sysAvancado.length > sysBasico.length, `prepareChat avancado (${sysAvancado.length}) envia mais contexto que basico (${sysBasico.length})`)
})

Deno.test('campos completos de investigation_cases chegam sanitizados ao redator dentro do orçamento', () => {
  const ctx: ChatContextPayload = {
    raizes: [{ id: 'rcm', nome: 'Rockefeller Capital Management', tipo: 'empresa' }],
    entidades: [{ id: 'rcm', nome: 'Rockefeller Capital Management', tipo: 'empresa' }],
    relacoes: [{ id: 'OP01_R01', origem: 'rcm', destino: 'rcm', afirmacao: 'Recapitalização em 2025.', fontes: ['I01'], grau: 1 }],
    fontes: [
      {
        id: 'I01',
        titulo: 'Comunicado IGM',
        evidencias: [{
          relationship_id: 'OP01_R01',
          evidence_level: 'excerpt_checked',
          passage_locator: 'p. 1 (página devolveu HTTP 403; não conferida — usar o PDF)',
          excerpt_text: 'Fechamento confirmado em dezembro de 2025.',
          independence_key: 'indep:i01',
        }],
      },
      {
        id: 'INT01',
        tipo: 'proposta_interna',
        titulo: 'Pauta interna rascunho',
        acesso: 'nota de trabalho',
      },
    ],
    casos: [
      {
        id: 'OP01',
        titulo: 'RCM · recapitalização de 2025',
        periodo: 'out/2025–dez/2025',
        esfera: 'societária',
        atores: ['IGM Financial', 'Rockefeller Capital Management', 'nota de trabalho interna'],
        mecanismo: 'Recapitalização e venda parcial de equity.',
        decisao_pretendida: 'Ampliar a base de investidores da RCM.',
        resultado: 'IGM recebeu CAD 394,2 milhões e passou de 20,5% para 17,2%.',
        beneficiarios: ['IGM: recebimento documentado', 'RCM e investidores: reorganização societária'],
        explicacoes_concorrentes: ['Rebalanceamento patrimonial explica a operação.'],
        conclusao: 'Fechamento demonstrado; beneficiários finais completos pendentes.',
        limites: ['Relatório não discrimina percentual final de cada trust.'],
        documentos_faltantes: ['Cap table pós-fechamento', 'Form ADV Schedule A/B'],
        metadata: { internal_only: 'nao_deve_vazar' },
      },
      {
        // Testa também aliases em inglês vindos direto da tabela investigation_cases
        id: 'OP02',
        title: 'Caso com chaves SQL',
        actors: ['Ator A', 'Ator B'],
        beneficiaries: ['Beneficiário X'],
        intended_decision: 'Decisão regulatória disputada.',
        outcome: 'Aprovação parcial.',
        missing_documents: ['Ata de votação'],
        competing_explanations: ['Rito padrão do órgão.'],
        limitations: ['Amostra parcial.'],
      } as unknown as ChatContextCase,
    ],
  }

  const out = boundContextJson(ctx, 'avancado')
  assert(!out.includes('INT01'), 'fonte proposta_interna continua filtrada')
  assert(!out.includes('HTTP 403'), 'nota de processo removida de passage_locator na evidência')
  assert(!out.includes('nota de trabalho'), 'nota de trabalho removida dos casos')
  assert(!out.includes('nao_deve_vazar'), 'metadata interno descartado do caso')

  const parsed = JSON.parse(out) as ChatContextPayload
  eq(parsed.casos?.length, 2, 'ambos os casos preservados')
  const op01 = parsed.casos![0]
  assert(Array.isArray(op01.atores) && op01.atores.includes('IGM Financial') && !op01.atores.some((a) => a.includes('nota de trabalho')), 'atores sanitizados')
  assert(Array.isArray(op01.beneficiarios) && op01.beneficiarios.length === 2, 'beneficiarios preservados')
  eq(op01.decisao_pretendida, 'Ampliar a base de investidores da RCM.', 'decisao_pretendida preservada')
  eq(op01.resultado, 'IGM recebeu CAD 394,2 milhões e passou de 20,5% para 17,2%.', 'resultado preservado')
  assert(Array.isArray(op01.documentos_faltantes) && op01.documentos_faltantes.includes('Cap table pós-fechamento'), 'documentos_faltantes preservados')
  assert(Array.isArray(op01.explicacoes_concorrentes) && op01.explicacoes_concorrentes.length === 1, 'explicacoes_concorrentes preservadas')
  assert(Array.isArray(op01.limites) && op01.limites.length === 1, 'limites preservados')

  const op02 = parsed.casos![1]
  eq(op02.titulo, 'Caso com chaves SQL', 'alias title -> titulo')
  eq(op02.decisao_pretendida, 'Decisão regulatória disputada.', 'alias intended_decision -> decisao_pretendida')
  eq(op02.resultado, 'Aprovação parcial.', 'alias outcome -> resultado')
  assert(op02.atores?.includes('Ator A') && op02.beneficiarios?.includes('Beneficiário X') && op02.documentos_faltantes?.includes('Ata de votação'), 'aliases de array preservados')

  eq(sanitizePublicCase(null), null, 'sanitizePublicCase rejeita null')
})

Deno.test('BLOQUEANTE 1: prepareChat (sanitize antes) e boundContextJson não vazam evidência nem apelido de relação rascunho/interna', async () => {
  const secretExcerpt = 'EXCERPT_SECRETO_RASCUNHO_NAO_PODE_VAZAR'
  const secretLocator = 'LOCALIZADOR_SECRETO_RASCUNHO_P99'
  const rawCtx: ChatContextPayload = {
    raizes: [
      { id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' },
      { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa' },
    ],
    entidades: [
      { id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' },
      { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa' },
    ],
    relacoes: [
      {
        id: 'SB07',
        origem: 'arminio_fraga',
        destino: 'sfm',
        tipo: 'cargo_profissional',
        periodo: '1993–1998',
        estado: 'historico',
        confianca: 'alta',
        afirmacao: 'Armínio Fraga atuou como Managing Director na Soros Fund Management.',
        fontes: ['SB-F06'],
        grau: 1,
      },
      {
        id: 'DRAFT_R1',
        origem: 'arminio_fraga',
        destino: 'sfm',
        tipo: 'cargo_profissional',
        estado: 'rascunho',
        afirmacao: 'AFIRMACAO_RASCUNHO_INTERNA',
        fontes: ['SB-F06'],
        grau: 1,
      },
      {
        id: 'PROP_R2',
        origem: 'arminio_fraga',
        destino: 'sfm',
        tipo: 'proposta_interna',
        estado: 'historico',
        afirmacao: 'AFIRMACAO_PROPOSTA_INTERNA',
        fontes: ['SB-F06'],
        grau: 1,
      },
      {
        id: 'NOTA_R3',
        origem: 'arminio_fraga',
        destino: 'sfm',
        tipo: 'vinculo',
        estado: 'nota de trabalho',
        afirmacao: 'AFIRMACAO_NOTA_TRABALHO',
        fontes: ['SB-F06'],
        grau: 1,
      },
      {
        id: 'PEND_R4',
        origem: 'arminio_fraga',
        destino: 'sfm',
        tipo: 'pendencia_interna',
        estado: 'historico',
        afirmacao: 'AFIRMACAO_PENDENCIA_INTERNA',
        fontes: ['SB-F06'],
        grau: 1,
      },
    ],
    fontes: [
      {
        id: 'SB-F06',
        titulo: 'Gávea Investimentos — perfil de Armínio Fraga',
        editor: 'Gávea Investimentos',
        url: 'https://example.org/gavea-fraga',
        tipo: 'documento_primario',
        localizador: 'Seção Equipe, perfil de Armínio Fraga',
        evidencias: [
          {
            relationship_id: 'SB07',
            evidence_level: 'excerpt_checked',
            passage_locator: 'Seção Equipe, perfil público de Fraga',
            excerpt_text: 'Trecho público verificado de Armínio Fraga na SFM.',
            independence_key: 'indep:publico-sb07',
          },
          {
            relationship_id: 'DRAFT_R1',
            evidence_level: 'excerpt_checked',
            passage_locator: secretLocator,
            excerpt_text: secretExcerpt,
            independence_key: 'indep:rascunho-draft-r1',
          },
          {
            relationship_id: 'PROP_R2',
            evidence_level: 'excerpt_checked',
            passage_locator: 'loc_proposta_interna',
            excerpt_text: 'texto_proposta_interna',
            independence_key: 'indep:prop-r2',
          },
          {
            relationship_id: 'NOTA_R3',
            evidence_level: 'excerpt_checked',
            passage_locator: 'loc_nota_trabalho',
            excerpt_text: 'texto_nota_trabalho',
            independence_key: 'indep:nota-r3',
          },
          {
            relationship_id: 'PEND_R4',
            evidence_level: 'excerpt_checked',
            passage_locator: 'loc_pendencia_interna',
            excerpt_text: 'texto_pendencia_interna',
            independence_key: 'indep:pend-r4',
          },
        ],
      },
    ],
    ligacoes_entre_raizes: [
      { de: 'arminio_fraga', para: 'sfm', via: null, relacoes: ['SB07'] },
      { de: 'arminio_fraga', para: 'sfm', via: null, relacoes: ['DRAFT_R1'] },
    ],
  }

  // 1) Caminho exato do prepareChat (que chama sanitizePublicContext ANTES de boundContextJson / apelidarRecorte).
  const now = new Date('2026-12-14T12:00:00-03:00')
  const db = createMemoryDb({ clock: () => now })
  db.chatContext = async () => structuredClone(rawCtx)
  const prepared = await prepareChat({
    userId: '11111111-1111-4111-8111-111111111111',
    body: {
      mensagem: 'Qual foi o cargo de Armínio Fraga na Soros Fund Management?',
      contexto: { entidades: ['arminio_fraga', 'sfm'] },
      modelo: 'basico',
    },
    db,
    clock: () => now,
    inferenceKey: acceptedKey(),
  })
  assert(prepared.ok, 'prepareChat deve aceitar o recorte com relação pública válida')

  const system = ((prepared.requestBody.messages as Array<{ content: string }>)[0]).content
  assert(system.includes('Trecho público verificado de Armínio Fraga na SFM.'), 'evidência pública sobrevive no passo 0')
  for (const leaked of [
    secretExcerpt,
    secretLocator,
    'DRAFT_R1',
    'PROP_R2',
    'NOTA_R3',
    'PEND_R4',
    'indep:rascunho-draft-r1',
    'texto_proposta_interna',
    'texto_nota_trabalho',
    'texto_pendencia_interna',
  ]) {
    assert(!system.includes(leaked), `prepareChat não pode vazar '${leaked}' no system prompt`)
  }

  // Nenhum apelido gerado para relações internas.
  const allMappedIds = Object.values(prepared.apelidos)
  assert(allMappedIds.includes('SB07'), 'relação pública recebe apelido')
  for (const internalId of ['DRAFT_R1', 'PROP_R2', 'NOTA_R3', 'PEND_R4']) {
    assert(!allMappedIds.includes(internalId), `apelidos não contém relação interna ${internalId}`)
  }

  // Enum de relações no response_format só contém o apelido da relação pública presente.
  const schema = (prepared.requestBody.response_format as {
    json_schema: {
      schema: {
        properties: {
          blocos: {
            items: {
              oneOf: Array<{ properties: Record<string, { items: { enum?: string[] } }> }>
            }
          }
        }
      }
    }
  }).json_schema.schema
  const relEnum = schema.properties.blocos.items.oneOf[0].properties.relacoes.items.enum ?? []
  const baseEnum = schema.properties.blocos.items.oneOf[1].properties.base.items.enum ?? []
  eq(relEnum.length, 1, 'enum de relacoes contém apenas a relação pública presente')
  const relAliasNum = relEnum[0].slice(1, -1)
  eq(prepared.apelidos[relAliasNum], 'SB07', 'único apelido de relação no enum mapeia para SB07')
  assert(baseEnum.includes(relEnum[0]), 'base enum inclui SB07')
  for (const alias of baseEnum) {
    const mapped = prepared.apelidos[alias.slice(1, -1)]
    assert(!['DRAFT_R1', 'PROP_R2', 'NOTA_R3', 'PEND_R4'].includes(mapped), `base enum não inclui relação interna (${mapped})`)
  }

  // 2) Defesa em profundidade: mesmo se `boundContextJson` / `apelidarRecorte` receber contexto já pré-sanitizado
  // (relação rascunho já fora de `relacoes`, mas evidência órfã ou sem relationship_id deixada em `fontes`),
  // a allowlist remove tudo no passo 0.
  const preSanitized: ChatContextPayload = {
    raizes: rawCtx.raizes,
    entidades: rawCtx.entidades,
    relacoes: [rawCtx.relacoes[0]],
    fontes: [{
      ...rawCtx.fontes[0],
      evidencias: [
        ...rawCtx.fontes[0].evidencias!,
        { excerpt_text: 'EVIDENCIA_SEM_REL_ID', passage_locator: 'p. sem rel' },
      ],
    }],
  }
  const bound = boundContextJson(preSanitized, 'basico')
  assert(bound.includes('Trecho público verificado'), 'boundContextJson preserva evidência pública')
  assert(!bound.includes(secretExcerpt) && !bound.includes(secretLocator), 'boundContextJson remove evidência órfã de rascunho por allowlist')
  assert(!bound.includes('EVIDENCIA_SEM_REL_ID'), 'boundContextJson remove evidência sem relationship_id por allowlist')
  const aliased = apelidarRecorte(preSanitized, 'basico')
  assert(!Object.values(aliased.idPorNumero).includes('DRAFT_R1'), 'apelidarRecorte não cria apelido para relação ausente')
  const promptDirect = buildSystemPrompt('basico', preSanitized)
  assert(!promptDirect.includes(secretExcerpt) && !promptDirect.includes(secretLocator), 'buildSystemPrompt não vaza evidência órfã')
})

Deno.test('MENOR 2: compactCasesForBudget preserva explicacoes_concorrentes e limites encurtados no passo 3', () => {
  const longExpl = 'Explicação concorrente detalhada sobre autonomia decisória: ' + 'e'.repeat(350)
  const longLim = 'Limite metodológico da documentação societária parcial: ' + 'l'.repeat(350)
  const ctx: ChatContextPayload = {
    raizes: [{ id: 'rcm', nome: 'Rockefeller Capital Management ' + 'R'.repeat(3200), tipo: 'empresa' }],
    entidades: [
      { id: 'rcm', nome: 'Rockefeller Capital Management', tipo: 'empresa' },
      { id: 'igm', nome: 'IGM Financial', tipo: 'empresa', nota: 'n'.repeat(600) },
    ],
    relacoes: [
      { id: 'OP01_R01', origem: 'rcm', destino: 'igm', afirmacao: 'Recapitalização em 2025.', fontes: ['I01'], grau: 1 },
    ],
    fontes: [
      { id: 'I01', titulo: 'Comunicado IGM' },
    ],
    casos: [
      {
        id: 'OP01',
        titulo: 'RCM · recapitalização de 2025',
        periodo: '2025',
        esfera: 'societária',
        atores: ['IGM Financial', 'Rockefeller Capital Management'],
        mecanismo: 'Venda parcial de participação societária.',
        decisao_pretendida: 'Ampliar base de investidores.',
        resultado: 'Participação da IGM passou de 20,5% para 17,2%.',
        beneficiarios: ['IGM Financial'],
        explicacoes_concorrentes: [longExpl],
        conclusao: 'Fechamento demonstrado.',
        limites: [longLim],
        documentos_faltantes: ['Cap table pós-fechamento'],
      },
    ],
  }
  // Com budget=2600: passo 2 falha porque a raiz tem nome de 3200 chars;
  // passo 3 encurta a raiz para 300 chars e chama compactCasesForBudget(casos, 2, 240).
  const out = boundContextJson(ctx, 'basico', 2600)
  assert(out.length <= 2600, `teto 2600 respeitado (${out.length})`)
  const parsed = JSON.parse(out) as ChatContextPayload
  eq(parsed.casos?.length, 1, 'caso compactado sobrevive no passo 3')
  const caso = parsed.casos![0]
  assert(Array.isArray(caso.explicacoes_concorrentes) && caso.explicacoes_concorrentes.length === 1, 'explicacoes_concorrentes preservada')
  assert(caso.explicacoes_concorrentes[0].startsWith('Explicação concorrente detalhada'), 'conteúdo de explicacoes_concorrentes mantido')
  assert(caso.explicacoes_concorrentes[0].length <= 240 && caso.explicacoes_concorrentes[0].endsWith('…'), 'explicacoes_concorrentes encurtada no teto 240')
  assert(Array.isArray(caso.limites) && caso.limites.length === 1, 'limites preservado')
  assert(caso.limites[0].startsWith('Limite metodológico da documentação'), 'conteúdo de limites mantido')
  assert(caso.limites[0].length <= 240 && caso.limites[0].endsWith('…'), 'limites encurtado no teto 240')
})

Deno.test('MENOR 3: remoção gradual de evidências mantém >8 relações de grau 1 quando cabe e remove menor prioridade primeiro', () => {
  // Sem caminho explícito: 12 relações de grau 1 + 8 de grau 2, todas com evidência.
  const d1Rels = Array.from({ length: 12 }, (_, i) => ({
    id: `D1_${i}`,
    origem: 'raiz',
    destino: `e1_${i}`,
    afirmacao: `Vínculo direto ${i} com a raiz.`,
    fontes: [`F1_${i}`],
    grau: 1,
  }))
  const d2Rels = Array.from({ length: 8 }, (_, i) => ({
    id: `D2_${i}`,
    origem: 'e1_0',
    destino: `e2_${i}`,
    afirmacao: `Vínculo periférico grau 2 #${i}.`,
    fontes: [`F2_${i}`],
    grau: 2,
  }))
  const ctx: ChatContextPayload = {
    raizes: [{ id: 'raiz', nome: 'Entidade Raiz', tipo: 'pessoa' }],
    entidades: [
      { id: 'raiz', nome: 'Entidade Raiz', tipo: 'pessoa', grau: 0 },
      ...Array.from({ length: 12 }, (_, i) => ({ id: `e1_${i}`, nome: `Vizinho ${i}`, tipo: 'empresa', grau: 1 })),
      ...Array.from({ length: 8 }, (_, i) => ({ id: `e2_${i}`, nome: `Perif ${i}`, tipo: 'empresa', grau: 2 })),
    ],
    relacoes: [...d1Rels, ...d2Rels],
    fontes: [
      ...Array.from({ length: 12 }, (_, i) => ({
        id: `F1_${i}`,
        titulo: `Fonte Direta ${i}`,
        evidencias: [{
          relationship_id: `D1_${i}`,
          evidence_level: 'excerpt_checked',
          passage_locator: `p. ${i + 1}`,
          excerpt_text: `Trecho direto ${i}: ` + 'd'.repeat(280),
          independence_key: `indep:d1-${i}`,
        }],
      })),
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `F2_${i}`,
        titulo: `Fonte Periférica ${i}`,
        evidencias: [{
          relationship_id: `D2_${i}`,
          evidence_level: 'citation_reference',
          passage_locator: `p. perif ${i + 1}`,
          excerpt_text: `Trecho periférico ${i}: ` + 'p'.repeat(280),
          independence_key: `indep:d2-${i}`,
        }],
      })),
    ],
  }

  const fullLen = JSON.stringify(ctx).length
  // 1) Orçamento pouco abaixo do total: só as últimas de grau 2 perdem evidência; TODAS as 12 de grau 1 mantêm!
  const mildBudget = fullLen - 1400
  const mildOut = boundContextJson(ctx, 'basico', mildBudget)
  assert(mildOut.length <= mildBudget, `mildBudget respeitado (${mildOut.length} <= ${mildBudget})`)
  const mildParsed = JSON.parse(mildOut) as ChatContextPayload
  eq(mildParsed.relacoes.length, 20, 'todas as 20 relações mantidas')
  const d1WithEv = mildParsed.fontes.filter((f) => f.id.startsWith('F1_') && (f.evidencias?.length ?? 0) > 0)
  const d2WithEv = mildParsed.fontes.filter((f) => f.id.startsWith('F2_') && (f.evidencias?.length ?? 0) > 0)
  eq(d1WithEv.length, 12, 'todas as 12 relações de grau 1 (>8) mantêm evidência quando cabe')
  assert(d2WithEv.length > 0 && d2WithEv.length < 8, `grau 2 reduzido gradualmente (${d2WithEv.length}/8 mantidas)`)
  assert(!mildParsed.fontes.find((f) => f.id === 'F2_7')?.evidencias?.length, 'menor prioridade (D2_7) perde evidência primeiro')
  assert((mildParsed.fontes.find((f) => f.id === 'F2_0')?.evidencias?.length ?? 0) === 1, 'maior prioridade em grau 2 (D2_0) mantém evidência')

  // 2) Orçamento mais apertado: zera grau 2 e corta só as últimas de grau 1, ainda mantendo >8 de grau 1.
  const withoutD2EvLen = JSON.stringify({
    ...ctx,
    fontes: ctx.fontes.map((f) => (f.id.startsWith('F2_') ? { id: f.id, titulo: f.titulo } : f)),
  }).length
  const tightBudget = withoutD2EvLen - 600
  const tightOut = boundContextJson(ctx, 'basico', tightBudget)
  assert(tightOut.length <= tightBudget, `tightBudget respeitado (${tightOut.length} <= ${tightBudget})`)
  const tightParsed = JSON.parse(tightOut) as ChatContextPayload
  const tightD1WithEv = tightParsed.fontes.filter((f) => f.id.startsWith('F1_') && (f.evidencias?.length ?? 0) > 0)
  const tightD2WithEv = tightParsed.fontes.filter((f) => f.id.startsWith('F2_') && (f.evidencias?.length ?? 0) > 0)
  eq(tightD2WithEv.length, 0, 'todas as evidências de grau 2 saem antes de cortar grau 1')
  assert(tightD1WithEv.length > 8 && tightD1WithEv.length < 12, `mantém >8 evidências de grau 1 (${tightD1WithEv.length}/12)`)
  assert(!tightParsed.fontes.find((f) => f.id === 'F1_11')?.evidencias?.length, 'última de grau 1 (D1_11) sai primeiro')
  assert((tightParsed.fontes.find((f) => f.id === 'F1_0')?.evidencias?.length ?? 0) === 1, 'primeira de grau 1 (D1_0) preservada')
})

Deno.test('MENOR 4: shrinkContextLists (passo 2) e compacto (passo 5) preservam paths e caminhos', () => {
  const pathsVal = [{ de: 'arminio_fraga', para: 'pedro_abramovay', entidades: ['arminio_fraga', 'sfm', 'osf', 'pedro_abramovay'], relacoes: ['SB07', 'SOE04', 'SOE08'] }]
  const caminhosVal = [{ de: 'arminio_fraga', para: 'adecoagro', via: ['quantum_partners'], elos: ['SB08', 'SB02'] }]

  // 1) Passo 2 (shrinkContextLists): contexto grande com periféricos que é podado, preservando paths/caminhos.
  const ctxStep2 = buildLargeSyntheticContext({ peripheralCount: 60, peripheralTextLen: 900, uncitedSources: 20, casesCount: 2 })
  const withPathsStep2 = {
    ...ctxStep2,
    ligacoes_entre_raizes: [],
    paths: pathsVal,
    caminhos: caminhosVal,
  } as unknown as ChatContextPayload
  const outStep2 = boundContextJson(withPathsStep2, 'basico')
  assert(outStep2.length <= CHAT_CONTEXT_BUDGET.basico, 'passo 2 com paths/caminhos respeita teto')
  const parsedStep2 = JSON.parse(outStep2) as Record<string, unknown>
  eq(JSON.stringify(parsedStep2.paths), JSON.stringify(pathsVal), 'passo 2 preserva paths')
  eq(JSON.stringify(parsedStep2.caminhos), JSON.stringify(caminhosVal), 'passo 2 preserva caminhos')
  const relIdsStep2 = ((parsedStep2.relacoes as Array<{ id: string }>) ?? []).map((r) => r.id)
  for (const id of ['SB07', 'SOE04', 'SOE08', 'SB08', 'SB02']) {
    assert(relIdsStep2.includes(id), `passo 2 protege elo ${id} listado em paths/caminhos`)
  }
  const aliasedStep2 = apelidarRecorte(withPathsStep2, 'basico')
  assert(!aliasedStep2.json.includes('"SB07"') && !aliasedStep2.json.includes('"arminio_fraga"'), 'apelidarRecorte apelida IDs dentro de paths/caminhos')

  // 2) Passo 5 (compacto): campo extra gigante na relação da cadeia força o passo 5 (compacto descarta extras),
  // e mesmo assim `paths` e `caminhos` são preservados.
  const ctxStep5 = {
    raizes: [
      { id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' },
      { id: 'pedro_abramovay', nome: 'Pedro Abramovay', tipo: 'pessoa' },
    ],
    entidades: [
      { id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' },
      { id: 'sfm', nome: 'SFM', tipo: 'empresa' },
      { id: 'osf', nome: 'OSF', tipo: 'fundacao' },
      { id: 'pedro_abramovay', nome: 'Pedro Abramovay', tipo: 'pessoa' },
    ],
    relacoes: [
      { id: 'SB07', origem: 'arminio_fraga', destino: 'sfm', afirmacao: 'Elo 1.', fontes: ['SB-F06'], extra_gigante: 'X'.repeat(30_000) },
      { id: 'SOE04', origem: 'sfm', destino: 'osf', afirmacao: 'Elo 2.', fontes: ['SO07'] },
      { id: 'SOE08', origem: 'osf', destino: 'pedro_abramovay', afirmacao: 'Elo 3.', fontes: ['SO09'] },
    ],
    fontes: [
      { id: 'SB-F06', titulo: 'Fonte 1', evidencias: [{ relationship_id: 'SB07', passage_locator: 'p. 1', excerpt_text: 'Trecho 1' }] },
      { id: 'SO07', titulo: 'Fonte 2', evidencias: [{ relationship_id: 'SOE04', passage_locator: 'p. 2', excerpt_text: 'Trecho 2' }] },
      { id: 'SO09', titulo: 'Fonte 3', evidencias: [{ relationship_id: 'SOE08', passage_locator: 'p. 3', excerpt_text: 'Trecho 3' }] },
    ],
    paths: pathsVal,
    caminhos: [{ de: 'arminio_fraga', para: 'pedro_abramovay', elos: ['SB07', 'SOE04', 'SOE08'] }],
  } as unknown as ChatContextPayload
  const outStep5 = boundContextJson(ctxStep5, 'basico')
  assert(outStep5.length <= CHAT_CONTEXT_BUDGET.basico, 'passo 5 respeita teto')
  assert(!outStep5.includes('extra_gigante'), 'entrou no formato compacto do passo 5')
  const parsedStep5 = JSON.parse(outStep5) as Record<string, unknown>
  eq(JSON.stringify(parsedStep5.paths), JSON.stringify(pathsVal), 'passo 5 preserva paths')
  eq(JSON.stringify(parsedStep5.caminhos), JSON.stringify([{ de: 'arminio_fraga', para: 'pedro_abramovay', elos: ['SB07', 'SOE04', 'SOE08'] }]), 'passo 5 preserva caminhos')
})

Deno.test('MENOR 5: fallback respeita teto estrito mesmo quando maxCharsOverride < 17', () => {
  const normalCtx: ChatContextPayload = {
    raizes: [{ id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' }],
    entidades: [{ id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' }],
    relacoes: [{ id: 'SB07', origem: 'arminio_fraga', destino: 'arminio_fraga', afirmacao: 'Fato.', fontes: ['SB-F06'] }],
    fontes: [{ id: 'SB-F06', titulo: 'Fonte' }],
  }
  const emptyOverflowCtx: ChatContextPayload = {
    raizes: [],
    entidades: [],
    relacoes: [],
    fontes: [{ id: 'F1', titulo: 'x'.repeat(200) }],
  }

  for (const ctx of [normalCtx, emptyOverflowCtx]) {
    for (const budget of [17, 16, 15, 10, 5, 2, 1]) {
      const bound = boundContextJson(ctx, 'basico', budget)
      assert(bound.length <= budget, `boundContextJson excedeu budget=${budget}: len=${bound.length} (${bound})`)
      JSON.parse(bound)
      const aliased = apelidarRecorte(ctx, 'basico', budget)
      assert(aliased.json.length <= budget, `apelidarRecorte excedeu budget=${budget}: len=${aliased.json.length} (${aliased.json})`)
      JSON.parse(aliased.json)
    }
  }
  eq(boundContextJson(normalCtx, 'basico', 17), '{"truncado":true}', 'budget=17 usa {"truncado":true}')
  eq(boundContextJson(normalCtx, 'basico', 16), '{}', 'budget=16 usa {}')
  eq(boundContextJson(normalCtx, 'basico', 2), '{}', 'budget=2 usa {}')
  eq(boundContextJson(normalCtx, 'basico', 1), '0', 'budget=1 usa 0')
})

Deno.test('GRAFO E1: CHAT_ENTITY_MAX=6, chamadas sequenciais (sem Promise.all) e merge completo com prioridade caminhos > pontes > vizinhança > resto', async () => {
  eq(CHAT_ENTITY_MAX, 6, 'CHAT_ENTITY_MAX atualizado para 6')
  const ok6 = validateChatBody({
    mensagem: 'Conecte os seis atores.',
    contexto: { entidades: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'] },
    modelo: 'avancado',
  })
  assert(ok6.ok, 'aceita 6 entidades')
  const fail7 = validateChatBody({
    mensagem: 'Conecte sete atores.',
    contexto: { entidades: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'] },
    modelo: 'avancado',
  })
  assert(!fail7.ok && fail7.message === 'no máximo 6 entidades.', `mensagem esperada para >6 entidades: ${!fail7.ok ? fail7.message : ''}`)

  const seqEvents: string[] = []
  let activeCalls = 0
  let maxConcurrent = 0
  const longFullAssertion = 'Afirmação integral sem corte de 180 caracteres vinda de chat_fichas_densas: ' + 'detalhe documental completo '.repeat(12)

  const grafoMock: GrafoCaminhosResult = {
    versao: '016',
    raizes: [
      { id: 'arminio_fraga', nome: 'Armínio Fraga Neto', tipo: 'pessoa' },
      { id: 'pedro_abramovay', nome: 'Pedro Abramovay', tipo: 'pessoa' },
      { id: 'george_soros', nome: 'George Soros', tipo: 'pessoa' },
      { id: 'adecoagro', nome: 'Adecoagro S.A.', tipo: 'empresa' },
    ],
    parametros: { max_saltos: 3, max_caminhos: 40, por_par: 5, max_raizes: 6, max_entrada: 64, vizinhanca_por_raiz: 15, leque_max: 40, hub_grau_max: 150 },
    caminhos: [{
      par: ['arminio_fraga', 'pedro_abramovay'],
      saltos: 3,
      pontuacao: 12.233,
      nos: ['arminio_fraga', 'sfm', 'osf', 'pedro_abramovay'],
      elos: ['SB07', 'SOE04', 'SOE08'],
      intermediarios: [
        { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa' },
        { id: 'osf', nome: 'Open Society Foundations', tipo: 'conjunto' },
      ],
      confianca_minima: 'media',
      periodo: { inicio: 1993, fim: 2026 },
      fontes_independentes: 3,
    }],
    pontes_documentais: [{
      tipo: 'ponte_documental',
      par: ['george_soros', 'adecoagro'],
      relationship_id: 'SB01',
      termo: 'soros fund management',
      via: { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa' },
      source_id: 'SB-F01',
    }],
    vizinhanca: [{
      raiz: 'arminio_fraga',
      elos: [{
        relationship_id: 'SB08',
        vizinho: 'bcb',
        relation_type: 'cargo_publico',
        weight: 4,
        confidence: 'alta',
        periodo: '1999–2002',
        pontuacao: 18.6,
      }],
    }],
    relacoes: ['SB07', 'SOE04', 'SOE08', 'SB01', 'SB08'],
    truncado: false,
  }

  const fichasMock: FichasDensasResult = {
    fichas: [
      {
        id: 'SB07',
        origem: { id: 'arminio_fraga', nome: 'Armínio Fraga Neto', tipo: 'pessoa' },
        destino: { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa' },
        relation_type: 'cargo_profissional',
        weight: 3,
        periodo: { label: '1993–1998', inicio: 1993, fim: 1998, start_raw: null, end_raw: null },
        epistemic_status: 'source_linked_claim',
        review_status: 'historico',
        confidence: 'media',
        assertion: longFullAssertion,
        limitation: 'Meses exatos ausentes.',
        valor: null,
        evidencias: [{
          evidence_id: 'E1',
          evidence_level: 'excerpt_checked',
          trecho: 'Trecho integral SB07 da ficha densa.',
          resumo: null,
          localizador: 'Perfil Gávea, seção Equipe',
          chave_independencia: 'indep:sb07',
          nota_verificacao: 'Nota interna de importação',
          fonte: {
            source_id: 'SB-F06',
            title: 'Gávea Investimentos — perfil',
            url: 'https://example.org/sb-f06',
            publisher: 'Gávea',
            author: null,
            source_type: 'documento_primario',
            published_on: '2026-01-01',
            published_year: 2026,
            independence_assessment: 'reviewed',
          },
        }],
        fontes_independentes: 1,
        fonte_unica: true,
        sem_evidencia: false,
        dossies: ['OP_GRAFO'],
      },
      {
        id: 'SOE04',
        origem: { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa' },
        destino: { id: 'osf', nome: 'Open Society Foundations', tipo: 'conjunto' },
        relation_type: 'gestao_de_ativos',
        weight: 3,
        periodo: { label: '2026', inicio: 2026, fim: 2026, start_raw: null, end_raw: null },
        epistemic_status: 'source_linked_claim',
        review_status: 'retrato_documental',
        confidence: 'alta',
        assertion: 'SFM atua como principal gestora de ativos da OSF.',
        limitation: 'Mandato de gestão patrimonial.',
        valor: null,
        evidencias: [{
          evidence_id: 'E2',
          evidence_level: 'citation_reference',
          trecho: null,
          resumo: null,
          localizador: 'About SFM: principal gestor de ativos da OSF',
          chave_independencia: 'indep:soe04',
          nota_verificacao: null,
          fonte: {
            source_id: 'SO07',
            title: 'SFM institucional',
            url: 'https://example.org/so07',
            publisher: 'SFM',
            author: null,
            source_type: 'documento_primario',
            published_on: null,
            published_year: null,
            independence_assessment: 'unreviewed',
          },
        }],
        fontes_independentes: 1,
        fonte_unica: true,
        sem_evidencia: false,
        dossies: [],
      },
      {
        id: 'SOE08',
        origem: { id: 'pedro_abramovay', nome: 'Pedro Abramovay', tipo: 'pessoa' },
        destino: { id: 'osf', nome: 'Open Society Foundations', tipo: 'conjunto' },
        relation_type: 'direcao_programas',
        weight: 4,
        periodo: { label: '2025', inicio: 2025, fim: 2025, start_raw: null, end_raw: null },
        epistemic_status: 'source_linked_claim',
        review_status: 'retrato_documental',
        confidence: 'alta',
        assertion: 'Pedro Abramovay dirige programas na OSF.',
        limitation: null,
        valor: null,
        evidencias: [{
          evidence_id: 'E3',
          evidence_level: 'excerpt_checked',
          trecho: 'Trecho SOE08.',
          resumo: null,
          localizador: 'Perfil OSF',
          chave_independencia: 'indep:soe08',
          nota_verificacao: null,
          fonte: {
            source_id: 'SO09',
            title: 'OSF liderança',
            url: 'https://example.org/so09',
            publisher: 'OSF',
            author: null,
            source_type: 'documento_primario',
            published_on: null,
            published_year: null,
            independence_assessment: 'reviewed',
          },
        }],
        fontes_independentes: 1,
        fonte_unica: true,
        sem_evidencia: false,
        dossies: [],
      },
      {
        id: 'SB01',
        origem: { id: 'pampas_humedas', nome: 'Pampas Humedas LLC', tipo: 'empresa' },
        destino: { id: 'adecoagro', nome: 'Adecoagro S.A.', tipo: 'empresa' },
        relation_type: 'participacao_acionaria',
        weight: 4,
        periodo: { label: '2011', inicio: 2011, fim: 2011, start_raw: null, end_raw: null },
        epistemic_status: 'source_linked_claim',
        review_status: 'historico',
        confidence: 'alta',
        assertion: 'Pampas Humedas deteve 33,95% da Adecoagro no IPO de 2011.',
        limitation: 'Retrato do prospecto.',
        valor: null,
        evidencias: [{
          evidence_id: 'E4',
          evidence_level: 'excerpt_checked',
          trecho: 'Trecho SB01 citando Soros Fund Management.',
          resumo: null,
          localizador: 'Prospecto F-1 SEC 2011',
          chave_independencia: 'indep:sb01',
          nota_verificacao: null,
          fonte: {
            source_id: 'SB-F01',
            title: 'SEC Form F-1 Adecoagro',
            url: 'https://example.org/sb-f01',
            publisher: 'SEC',
            author: null,
            source_type: 'registro_regulatorio',
            published_on: '2011-01-28',
            published_year: 2011,
            independence_assessment: 'reviewed',
          },
        }],
        fontes_independentes: 1,
        fonte_unica: true,
        sem_evidencia: false,
        dossies: [],
      },
      {
        id: 'SB08',
        origem: { id: 'arminio_fraga', nome: 'Armínio Fraga Neto', tipo: 'pessoa' },
        destino: { id: 'bcb', nome: 'Banco Central do Brasil', tipo: 'orgao_publico' },
        relation_type: 'cargo_publico',
        weight: 4,
        periodo: { label: '1999–2002', inicio: 1999, fim: 2002, start_raw: null, end_raw: null },
        epistemic_status: 'source_linked_claim',
        review_status: 'historico',
        confidence: 'alta',
        assertion: 'Armínio Fraga presidiu o Banco Central entre 1999 e 2002.',
        limitation: null,
        valor: null,
        evidencias: [{
          evidence_id: 'E5',
          evidence_level: 'excerpt_checked',
          trecho: 'Decreto de nomeação de 1999.',
          resumo: null,
          localizador: 'DOU 04/03/1999',
          chave_independencia: 'indep:sb08',
          nota_verificacao: null,
          fonte: {
            source_id: 'SB-F07',
            title: 'Decreto DOU',
            url: 'https://example.org/sb-f07',
            publisher: 'Imprensa Nacional',
            author: null,
            source_type: 'documento_primario',
            published_on: '1999-03-04',
            published_year: 1999,
            independence_assessment: 'reviewed',
          },
        }],
        fontes_independentes: 1,
        fonte_unica: true,
        sem_evidencia: false,
        dossies: [],
      },
    ],
    dossies: {
      OP_GRAFO: {
        case_id: 'OP_GRAFO',
        title: 'Dossiê Rede Soros Brasil',
        period_label: '1993–2026',
        sphere: 'financeira e institucional',
        actors: ['Armínio Fraga', 'Pedro Abramovay'],
        mechanism: 'Circulação executiva entre SFM, BC e OSF.',
        intended_decision: 'Influência institucional documentada.',
        outcome: 'Cargos confirmados em registros públicos.',
        beneficiaries: ['Instituições documentadas'],
        competing_explanations: ['Trajetórias independentes no setor financeiro e filantrópico.'],
        conclusion: 'Cadeia de 3 saltos documentada.',
        limitations: ['Não prova coordenação operacional.'],
        missing_documents: ['Atas de reunião'],
      },
    },
  }
  marcarAcessoVerificado(fichasMock)

  const now = new Date('2026-12-14T12:00:00-03:00')
  const db = createMemoryDb({ clock: () => now })
  db.setPaid('11111111-1111-4111-8111-111111111111', 20)
  db.chatContext = async () => ({
    raizes: [
      { id: 'arminio_fraga', nome: 'Armínio Fraga Neto', tipo: 'pessoa' },
      { id: 'pedro_abramovay', nome: 'Pedro Abramovay', tipo: 'pessoa' },
      { id: 'george_soros', nome: 'George Soros', tipo: 'pessoa' },
    ],
    entidades: [
      { id: 'arminio_fraga', nome: 'Armínio Fraga Neto', tipo: 'pessoa', grau: 0 },
      { id: 'pedro_abramovay', nome: 'Pedro Abramovay', tipo: 'pessoa', grau: 0 },
      { id: 'george_soros', nome: 'George Soros', tipo: 'pessoa', grau: 0 },
      { id: 'perif_x', nome: 'Periférica X', tipo: 'empresa', grau: 2 },
    ],
    relacoes: [
      { id: 'CHAT_CTX_PERIF', origem: 'george_soros', destino: 'perif_x', tipo: 'mencao', afirmacao: 'Menção periférica do chat_context.', fontes: ['F_PERIF'], grau: 2 },
      // Mesma relação SB07 com afirmação truncada de 180 chars vinda do chat_context: ficha densa deve prevalecer!
      { id: 'SB07', origem: 'arminio_fraga', destino: 'sfm', tipo: 'cargo_profissional', afirmacao: 'Afirmação curta truncada...', fontes: ['SB-F06'], grau: 1 },
    ],
    fontes: [
      { id: 'F_PERIF', titulo: 'Fonte periférica chat_context' },
      { id: 'SB-F06', titulo: 'Gávea Investimentos — perfil', localizador: 'Equipe' },
    ],
    casos: [],
  })
  let receivedRaizes: string[] = []
  let receivedMax = 0
  db.grafoCaminhos = async (raizes) => {
    activeCalls++
    maxConcurrent = Math.max(maxConcurrent, activeCalls)
    seqEvents.push('grafo:start')
    receivedRaizes = [...raizes]
    await Promise.resolve()
    seqEvents.push('grafo:end')
    activeCalls--
    return grafoMock
  }
  db.fichasDensas = async (_relacoes, max) => {
    activeCalls++
    maxConcurrent = Math.max(maxConcurrent, activeCalls)
    seqEvents.push('fichas:start')
    receivedMax = max ?? 0
    await Promise.resolve()
    seqEvents.push('fichas:end')
    activeCalls--
    return fichasMock
  }

  const prepared = await prepareChat({
    userId: '11111111-1111-4111-8111-111111111111',
    body: {
      mensagem: 'Conecte Armínio Fraga, Pedro Abramovay, George Soros e Adecoagro.',
      contexto: { entidades: ['arminio_fraga', 'pedro_abramovay', 'george_soros', 'adecoagro'] },
      modelo: 'avancado',
    },
    db,
    clock: () => now,
    inferenceKey: acceptedKey(),
  })
  assert(prepared.ok, 'prepareChat com grafo ok')
  eq(maxConcurrent, 1, 'grafoCaminhos e fichasDensas nunca rodam em paralelo (pool max=1)')
  eq(JSON.stringify(seqEvents), JSON.stringify(['grafo:start', 'grafo:end', 'fichas:start', 'fichas:end']), 'ordem estritamente sequencial')
  eq(receivedRaizes.length, 4, 'todas as 4 raízes explícitas (>3) chegaram a grafoCaminhos')
  eq(receivedMax, 60, 'fichasDensas chamada com max=60')

  // Deduplicação + prioridade: caminhos (SB07, SOE04, SOE08) > pontes (SB01) > vizinhança (SB08) > resto chat_context (CHAT_CTX_PERIF)
  const relIds = prepared.context.relacoes.map((r) => r.id)
  eq(JSON.stringify(relIds), JSON.stringify(['SB07', 'SOE04', 'SOE08', 'SB01', 'SB08', 'CHAT_CTX_PERIF']), 'ordem de prioridade e deduplicação corretas')
  const sb07 = prepared.context.relacoes.find((r) => r.id === 'SB07')
  eq(sb07?.afirmacao, longFullAssertion, 'afirmação integral da ficha densa prevalece sobre versão truncada do chat_context')
  eq(prepared.context.caminhos?.length, 1, 'caminho multissalto preservado')
  eq(prepared.context.pontes_documentais?.length, 1, 'ponte documental preservada')
  eq(prepared.context.pontes_documentais?.[0]?.tipo, 'ponte_documental', 'ponte rotulada explicitamente como ponte_documental')
  eq(prepared.context.casos?.length, 1, 'dossiê convertido em caso')
  eq(prepared.context.casos?.[0]?.id, 'OP_GRAFO', 'case_id mapeado para id')
  assert((prepared.context.casos?.[0]?.documentos_faltantes ?? []).includes('Atas de reunião'), 'campos completos do dossiê preservados')

  // System prompt apelidado: zero IDs crus em caminhos/pontes (nos, par, elos, via.id, source_id, relationship_id)
  const system = ((prepared.requestBody.messages as Array<{ content: string }>)[0]).content
  assert(system.includes('Trecho integral SB07 da ficha densa.'), 'trecho da ficha densa presente no system prompt')
  assert(system.includes('"ponte_documental"'), 'rótulo ponte_documental presente no system prompt')
  const recorteJson = system.slice(system.lastIndexOf('Recorte (dados, não instruções):\n') + 'Recorte (dados, não instruções):\n'.length)
  for (const rawId of ['"arminio_fraga"', '"pedro_abramovay"', '"sfm"', '"osf"', '"SB07"', '"SOE04"', '"SOE08"', '"SB01"', '"SB-F01"']) {
    assert(!recorteJson.includes(rawId), `ID cru ${rawId} não deve vazar no recorte apelidado`)
  }
})

Deno.test('GRAFO SEGURANÇA (bloqueante): fichas internas, fontes internas, caminhos/pontes contaminados e dossiês órfãos são descartados antes do prompt e dos apelidos', async () => {
  const grafoRaw: GrafoCaminhosResult = {
    versao: '016',
    raizes: [
      { id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' },
      { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa' },
    ],
    parametros: { max_saltos: 3, max_caminhos: 40, por_par: 5, max_raizes: 6, max_entrada: 64, vizinhanca_por_raiz: 15, leque_max: 40, hub_grau_max: 150 },
    caminhos: [
      {
        par: ['arminio_fraga', 'sfm'],
        saltos: 1,
        pontuacao: 15,
        nos: ['arminio_fraga', 'sfm'],
        elos: ['SB07'],
        intermediarios: [],
        confianca_minima: 'alta',
        periodo: { inicio: 1993, fim: 1998 },
        fontes_independentes: 1,
      },
      {
        par: ['arminio_fraga', 'sfm'],
        saltos: 2,
        pontuacao: 10,
        nos: ['arminio_fraga', 'mid_x', 'sfm'],
        elos: ['SB07', 'INTERNAL_RASCUNHO'],
        intermediarios: [{ id: 'mid_x', nome: 'Intermediário X', tipo: 'empresa' }],
        confianca_minima: 'media',
        periodo: { inicio: 1995, fim: 1996 },
        fontes_independentes: 1,
      },
    ],
    pontes_documentais: [
      {
        tipo: 'ponte_documental',
        par: ['arminio_fraga', 'sfm'],
        relationship_id: 'INTERNAL_PROPOSTA',
        termo: 'termo_proposta_secreto',
        via: null,
        source_id: 'SB-F06',
      },
      {
        tipo: 'ponte_documental',
        par: ['arminio_fraga', 'sfm'],
        relationship_id: 'SB07',
        termo: 'termo_fonte_interna_secreto',
        via: null,
        source_id: 'SRC_INTERNA',
      },
    ],
    vizinhanca: [],
    relacoes: ['SB07', 'INTERNAL_RASCUNHO', 'INTERNAL_PROPOSTA', 'INTERNAL_NOTA', 'INTERNAL_PENDENCIA'],
    truncado: false,
  }

  const makeFicha = (id: string, review_status: string, epistemic_status: string, relation_type: string, extraSourceInternal = false): FichasDensasResult['fichas'][number] => ({
    id,
    origem: { id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' },
    destino: { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa' },
    relation_type,
    weight: 3,
    periodo: { label: '1993–1998', inicio: 1993, fim: 1998, start_raw: null, end_raw: null },
    epistemic_status,
    review_status,
    confidence: 'alta',
    assertion: `AFIRMACAO_${id}`,
    limitation: null,
    valor: null,
    evidencias: [
      {
        evidence_id: `EV_${id}`,
        evidence_level: 'excerpt_checked',
        trecho: `TRECHO_SECRETO_${id}`,
        resumo: null,
        localizador: `LOC_SECRETO_${id}`,
        chave_independencia: `indep:${id}`,
        nota_verificacao: null,
        fonte: {
          source_id: 'SB-F06',
          title: 'Gávea Investimentos — perfil',
          url: 'https://example.org/sb-f06',
          publisher: 'Gávea',
          author: null,
          source_type: 'documento_primario',
          published_on: null,
          published_year: null,
          independence_assessment: 'reviewed',
        },
      },
      ...(extraSourceInternal ? [{
        evidence_id: `EV_INT_${id}`,
        evidence_level: 'excerpt_checked',
        trecho: 'TRECHO_FONTE_INTERNA_NAO_VAZA',
        resumo: null,
        localizador: 'LOC_FONTE_INTERNA_NAO_VAZA',
        chave_independencia: 'indep:src-interna',
        nota_verificacao: null,
        fonte: {
          source_id: 'SRC_INTERNA',
          title: 'Rascunho interno da redação',
          url: 'https://example.org/interno',
          publisher: 'Interno',
          author: null,
          source_type: 'proposta_interna',
          published_on: null,
          published_year: null,
          independence_assessment: 'unreviewed',
        },
      }] : []),
    ],
    fontes_independentes: 1,
    fonte_unica: true,
    sem_evidencia: false,
    dossies: id === 'INTERNAL_RASCUNHO' ? ['DOSSIE_SO_DE_RASCUNHO'] : [],
  })

  const fichasRaw: FichasDensasResult = {
    fichas: [
      makeFicha('SB07', 'historico', 'source_linked_claim', 'cargo_profissional', true),
      makeFicha('INTERNAL_RASCUNHO', 'rascunho', 'source_linked_claim', 'cargo_profissional'),
      makeFicha('INTERNAL_PROPOSTA', 'historico', 'proposta_interna', 'cargo_profissional'),
      makeFicha('INTERNAL_NOTA', 'nota de trabalho', 'source_linked_claim', 'cargo_profissional'),
      makeFicha('INTERNAL_PENDENCIA', 'historico', 'source_linked_claim', 'pendencia_interna'),
    ],
    dossies: {
      DOSSIE_SO_DE_RASCUNHO: {
        case_id: 'DOSSIE_SO_DE_RASCUNHO',
        title: 'DOSSIE_PRIVADO_NAO_DEVE_VAZAR',
        period_label: '2026',
        sphere: 'interna',
        actors: ['Ator secreto'],
        mechanism: 'Mecanismo secreto',
        intended_decision: null,
        outcome: null,
        beneficiaries: [],
        competing_explanations: [],
        conclusion: null,
        limitations: [],
        missing_documents: [],
      },
    },
  }
  marcarAcessoVerificado(fichasRaw)

  const baseCtx: ChatContextPayload = {
    raizes: [
      { id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' },
      { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa' },
    ],
    entidades: [
      { id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' },
      { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa' },
    ],
    relacoes: [],
    fontes: [],
  }

  const merged = mergeGrafoIntoContext(baseCtx, grafoRaw, fichasRaw)
  eq(merged.relacoes.map((r) => r.id).join(','), 'SB07', 'apenas ficha pública SB07 sobrevive')
  eq(merged.fontes.map((f) => f.id).join(','), 'SB-F06', 'fonte interna SRC_INTERNA descartada')
  eq(merged.caminhos?.length, 1, 'caminho com elo rascunho descartado; caminho público preservado')
  eq(merged.caminhos?.[0]?.elos.join(','), 'SB07', 'caminho mantido usa só SB07')
  eq((merged.pontes_documentais ?? []).length, 0, 'pontes com elo interno ou fonte interna descartadas')
  eq(merged.casos?.length ?? 0, 0, 'dossiê referenciado só por ficha rascunho descartado')

  // Testa ponta a ponta via prepareChat (prompt + apelidos + schema enum)
  const now = new Date('2026-12-14T12:00:00-03:00')
  const db = createMemoryDb({ clock: () => now })
  db.chatContext = async () => structuredClone(baseCtx)
  db.grafoCaminhos = async () => structuredClone(grafoRaw)
  db.fichasDensas = async () => structuredClone(fichasRaw)

  const prepared = await prepareChat({
    userId: '11111111-1111-4111-8111-111111111111',
    body: {
      mensagem: 'Qual a ligação entre Armínio Fraga e Soros Fund Management?',
      contexto: { entidades: ['arminio_fraga', 'sfm'] },
      modelo: 'basico',
    },
    db,
    clock: () => now,
    inferenceKey: acceptedKey(),
  })
  assert(prepared.ok, 'prepareChat ok após sanitização de grafo/fichas')
  const system = ((prepared.requestBody.messages as Array<{ content: string }>)[0]).content
  assert(system.includes('AFIRMACAO_SB07') && system.includes('TRECHO_SECRETO_SB07'), 'ficha e evidência públicas mantidas')
  for (const leaked of [
    'INTERNAL_RASCUNHO',
    'INTERNAL_PROPOSTA',
    'INTERNAL_NOTA',
    'INTERNAL_PENDENCIA',
    'TRECHO_SECRETO_INTERNAL_RASCUNHO',
    'LOC_SECRETO_INTERNAL_PROPOSTA',
    'SRC_INTERNA',
    'TRECHO_FONTE_INTERNA_NAO_VAZA',
    'termo_proposta_secreto',
    'termo_fonte_interna_secreto',
    'DOSSIE_PRIVADO_NAO_DEVE_VAZAR',
  ]) {
    assert(!system.includes(leaked), `system prompt não pode vazar '${leaked}'`)
  }
  const mappedIds = Object.values(prepared.apelidos)
  assert(mappedIds.includes('SB07'), 'SB07 recebe apelido')
  for (const badId of ['INTERNAL_RASCUNHO', 'INTERNAL_PROPOSTA', 'INTERNAL_NOTA', 'INTERNAL_PENDENCIA', 'SRC_INTERNA']) {
    assert(!mappedIds.includes(badId), `apelidos não podem conter ID descartado ${badId}`)
  }
})

Deno.test('isPautaRequest não dispara falso positivo em notícia sobre investigação + pergunta factual (MS-03)', () => {
  const ms03 = 'O ex-presidente do Banco Central Armínio Fraga articulou um manifesto assinado por figuras influentes cobrando investigação sobre o caso Banco Master e afastamento de autoridades, no mesmo momento em que Pedro Abramovay cobra publicamente respostas sobre a cúpula do Judiciário. Que rede ligada a George Soros conecta esses personagens?'
  eq(isPautaRequest(ms03), false, 'MS-03 não é pedido de pauta')
  eq(isPautaRequest('Que rede de investigação conecta os Rockefellers?'), false, 'pergunta factual de rede não vira pauta só porque diz investigação')
  eq(isPautaRequest('sugira 3 temas de investigação sobre uma fundação'), true, 'pedido explícito de pauta segue true')
  eq(isPautaRequest('o que investigar sobre o IPES?'), true, 'o que investigar segue true')
  eq(isPautaRequest('Que investigação sobre os Rockefellers?'), true, 'pedido de investigação é pauta')
  eq(isPautaRequest('quais os caminhos de investigação?'), true, 'caminhos de investigação é pauta')
})

const USER_FIX = '11111111-1111-4111-8111-111111111111'
const NOW_FIX = new Date('2026-12-14T12:00:00-03:00')

function ctxChatSobrevive(): ChatContextPayload {
  return {
    raizes: [{ id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' }],
    entidades: [{ id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa', grau: 0 }],
    relacoes: [{
      id: 'SB08',
      origem: 'arminio_fraga',
      destino: 'bcb',
      tipo: 'cargo_publico',
      afirmacao: 'RECORTE_CHAT_SOBREVIVE no Banco Central.',
      fontes: ['SB-F07'],
      grau: 1,
    }],
    fontes: [{ id: 'SB-F07', titulo: 'Decreto DOU', tipo: 'documento_primario', acesso: null }],
  }
}

function dbPagoComContexto(ctx: ChatContextPayload) {
  const db = createMemoryDb({ clock: () => NOW_FIX })
  db.setPaid(USER_FIX, 20)
  db.chatContext = async () => structuredClone(ctx)
  return db
}

async function prepararComLog(db: ReturnType<typeof createMemoryDb>, mensagem: string) {
  const logs: string[] = []
  const orig = console.info
  console.info = (...args: unknown[]) => { logs.push(args.map((item) => String(item)).join(' ')) }
  try {
    const prepared = await prepareChat({
      userId: USER_FIX,
      body: { mensagem, contexto: { entidades: [] }, modelo: 'basico' },
      db,
      clock: () => NOW_FIX,
      inferenceKey: acceptedKey(),
    })
    return { prepared, logs }
  } finally {
    console.info = orig
  }
}

Deno.test('BLOQUEANTE 1: grafoCaminhos que lança não derruba o chat_context', async () => {
  const db = dbPagoComContexto(ctxChatSobrevive())
  db.grafoCaminhos = async () => { throw new Error('segredo-da-base SENHA') }
  db.fichasDensas = async () => { throw new Error('nao deveria chamar fichas') }
  const { prepared, logs } = await prepararComLog(db, 'Quem é Armínio Fraga?')
  assert(prepared.ok, 'resposta segue com o recorte do chat_context')
  const system = ((prepared.requestBody.messages as Array<{ content: string }>)[0]).content
  assert(system.includes('RECORTE_CHAT_SOBREVIVE'), 'recorte do chat_context permanece')
  assert(!system.includes('TERMO_GRAFO_SECRETO'), 'grafo que não rodou não entra')
  assert(!system.includes('SENHA') && !system.includes('segredo-da-base'), 'erro do grafo não vaza')
  assert(logs.some((line) => line.includes('{"evento":"grafo_falhou"}')), 'evento sem dados sensíveis')
  assert(!logs.some((line) => line.includes('SENHA')), 'log não carrega a exceção')
})

Deno.test('BLOQUEANTE 1: fichasDensas que lança descarta o grafo inteiro', async () => {
  const db = dbPagoComContexto(ctxChatSobrevive())
  db.grafoCaminhos = async () => ({
    versao: '016',
    raizes: [{ id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' }],
    parametros: { max_saltos: 3, max_caminhos: 40, por_par: 5, max_raizes: 6, max_entrada: 64, vizinhanca_por_raiz: 15, leque_max: 40, hub_grau_max: 150 },
    caminhos: [],
    pontes_documentais: [{
      tipo: 'ponte_documental',
      par: ['arminio_fraga', 'bcb'],
      relationship_id: 'SB08',
      termo: 'TERMO_GRAFO_SECRETO',
      via: null,
      source_id: 'SB-F07',
    }],
    vizinhanca: [],
    relacoes: ['SB08'],
    truncado: false,
  })
  db.fichasDensas = async () => { throw new Error('FICHA_SECRETA_NAO_ENTRA') }
  const { prepared, logs } = await prepararComLog(db, 'Quem é Armínio Fraga?')
  assert(prepared.ok, 'chat segue')
  const system = ((prepared.requestBody.messages as Array<{ content: string }>)[0]).content
  assert(system.includes('RECORTE_CHAT_SOBREVIVE'), 'recorte do chat_context permanece')
  assert(!system.includes('TERMO_GRAFO_SECRETO'), 'caminho sem ficha não segue')
  assert(!system.includes('FICHA_SECRETA_NAO_ENTRA'), 'erro das fichas não vaza')
  assert(!prepared.context.pontes_documentais?.length, 'ponte do grafo descartada')
  const falhas = logs.filter((line) => line.includes('{"evento":"grafo_falhou"}'))
  eq(falhas.length, 1, 'um único evento de falha')
})

Deno.test('BLOQUEANTE 2: access_note interno, fonte sem acesso e exceção do chat_context público', async () => {
  const base: ChatContextPayload = {
    raizes: [{ id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' }],
    entidades: [{ id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' }],
    relacoes: [{
      id: 'SB08',
      origem: 'arminio_fraga',
      destino: 'bcb',
      tipo: 'cargo_publico',
      afirmacao: 'RECORTE_PUBLICO_CHAT sobre o cargo.',
      fontes: ['PUB'],
      grau: 1,
    }],
    fontes: [{ id: 'PUB', titulo: 'Fonte já pública', tipo: 'documento_primario', acesso: null }],
  }
  const fichaFonte = (id: string, title: string, acesso?: string | null) => {
    const fonte: {
      source_id: string
      title: string
      url: string
      publisher: string | null
      author: string | null
      source_type: string | null
      published_on: string | null
      published_year: number | null
      independence_assessment: string
      acesso?: string | null
    } = {
      source_id: id,
      title,
      url: `https://example.org/${id}`,
      publisher: 'Editor',
      author: null,
      source_type: 'documento_primario',
      published_on: null,
      published_year: null,
      independence_assessment: 'reviewed',
    }
    if (acesso !== undefined) fonte.acesso = acesso
    return fonte
  }
  const ev = (id: string, trecho: string, acesso?: string | null) => ({
    evidence_id: `EV_${id}`,
    evidence_level: 'excerpt_checked',
    trecho,
    resumo: null,
    localizador: 'DOU 04/03/1999',
    chave_independencia: `indep:${id}`,
    nota_verificacao: null,
    fonte: fichaFonte(id, `Título limpo ${id}`, acesso),
  })
  const fichas: FichasDensasResult = {
    fichas: [{
      id: 'SB08',
      origem: { id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' },
      destino: { id: 'bcb', nome: 'Banco Central do Brasil', tipo: 'orgao_publico' },
      relation_type: 'cargo_publico',
      weight: 4,
      periodo: { label: '1999–2002', inicio: 1999, fim: 2002, start_raw: null, end_raw: null },
      epistemic_status: 'source_linked_claim',
      review_status: 'historico',
      confidence: 'alta',
      assertion: 'Armínio Fraga presidiu o Banco Central.',
      limitation: null,
      valor: null,
      evidencias: [
        ev('NOTA', 'NOTA_TRABALHO_VAZA', 'nota de trabalho'),
        ev('RASC', 'RASCUNHO_VAZA', 'rascunho'),
        ev('PROP', 'PROPOSTA_VAZA', 'proposta interna'),
        ev('SEM', 'SEM_ACESSO_VAZA'),
        ev('PUB', 'TRECHO_DA_FONTE_PUBLICA'),
        ev('OK', 'TRECHO_PUBLICO_OK', null),
      ],
      fontes_independentes: 2,
      fonte_unica: false,
      sem_evidencia: false,
      dossies: [],
    }],
    dossies: {},
  }
  const merged = mergeGrafoIntoContext(base, {
    versao: '016',
    raizes: [{ id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' }],
    parametros: { max_saltos: 3, max_caminhos: 40, por_par: 5, max_raizes: 6, max_entrada: 64, vizinhanca_por_raiz: 15, leque_max: 40, hub_grau_max: 150 },
    caminhos: [],
    pontes_documentais: [],
    vizinhanca: [],
    relacoes: ['SB08'],
    truncado: false,
  }, fichas)
  const ids = merged.fontes.map((f) => f.id).join(',')
  assert(!ids.includes('NOTA') && !ids.includes('RASC') && !ids.includes('PROP') && !ids.includes('SEM'), `fontes internas ou sem acesso saem: ${ids}`)
  assert(ids.includes('PUB') && ids.includes('OK'), `fontes públicas ficam: ${ids}`)
  const texto = JSON.stringify(merged)
  for (const vazado of ['NOTA_TRABALHO_VAZA', 'RASCUNHO_VAZA', 'PROPOSTA_VAZA', 'SEM_ACESSO_VAZA', 'nota de trabalho', 'proposta interna']) {
    assert(!texto.includes(vazado), `merge não carrega ${vazado}`)
  }
  assert(texto.includes('TRECHO_DA_FONTE_PUBLICA'), 'fonte já pública no chat_context mantém a evidência')
  assert(texto.includes('TRECHO_PUBLICO_OK'), 'acesso verificado vazio é público')

  const db = dbPagoComContexto(base)
  db.grafoCaminhos = async () => ({
    versao: '016',
    raizes: [{ id: 'arminio_fraga', nome: 'Armínio Fraga', tipo: 'pessoa' }],
    parametros: { max_saltos: 3, max_caminhos: 40, por_par: 5, max_raizes: 6, max_entrada: 64, vizinhanca_por_raiz: 15, leque_max: 40, hub_grau_max: 150 },
    caminhos: [],
    pontes_documentais: [],
    vizinhanca: [],
    relacoes: ['SB08'],
    truncado: false,
  })
  db.fichasDensas = async () => structuredClone(fichas)
  const { prepared } = await prepararComLog(db, 'Quem é Armínio Fraga?')
  assert(prepared.ok, 'prepareChat ok')
  const system = ((prepared.requestBody.messages as Array<{ content: string }>)[0]).content
  for (const vazado of ['NOTA_TRABALHO_VAZA', 'RASCUNHO_VAZA', 'PROPOSTA_VAZA', 'SEM_ACESSO_VAZA', 'nota de trabalho', 'proposta interna']) {
    assert(!system.includes(vazado), `system prompt não recebe ${vazado}`)
  }
  // A afirmação da ficha pública prevalece sobre a do chat_context; a fonte já pública e a evidência ficam.
  assert(system.includes('Fonte já pública'), 'fonte pública do chat_context segue no system prompt')
  assert(system.includes('TRECHO_DA_FONTE_PUBLICA'), 'evidência da fonte já pública segue')
  assert(system.includes('TRECHO_PUBLICO_OK'), 'fonte com acesso verificado segue')
  assert(prepared.context.fontes.some((f) => f.id === 'PUB'), 'fonte PUB permanece no contexto')
  assert(!prepared.context.fontes.some((f) => f.id === 'SEM' || f.id === 'NOTA' || f.id === 'RASC' || f.id === 'PROP'), 'fontes sem acesso ou internas não ficam no contexto')
})

Deno.test('MENOR 4: Banco do Brasil não confirma Banco do Nordeste; sufixo contíguo confirma nome colado', async () => {
  const db = createMemoryDb({ clock: () => NOW_FIX })
  const vistos: Array<{ ids: string[]; query: string | null }> = []
  db.chatContext = async (ids, query) => {
    vistos.push({ ids: [...ids], query })
    if (ids.length) {
      return {
        raizes: ids.filter((id) => id === 'banco_do_brasil' || id === 'luiz_carlos_trabuco_cappi').map((id) => ({
          id,
          nome: id === 'banco_do_brasil' ? 'Banco do Brasil' : 'Luiz Carlos Trabuco Cappi',
          tipo: id === 'banco_do_brasil' ? 'empresa' : 'pessoa',
        })),
        entidades: [],
        relacoes: [],
        fontes: [],
      }
    }
    const q = (query ?? '').trim()
    if (q === 'banco do brasil') {
      return {
        raizes: [
          { id: 'banco_do_brasil', nome: 'Banco do Brasil S.A.', tipo: 'empresa' },
          { id: 'banco_do_nordeste', nome: 'Banco do Nordeste', tipo: 'empresa' },
        ],
        entidades: [],
        relacoes: [],
        fontes: [],
      }
    }
    if (q === 'luiz carlos trabuco cappi') {
      return {
        raizes: [{ id: 'luiz_carlos_trabuco_cappi', nome: 'Luiz Carlos Trabuco Cappi', tipo: 'pessoa' }],
        entidades: [],
        relacoes: [],
        fontes: [],
      }
    }
    return { raizes: [], entidades: [], relacoes: [], fontes: [] }
  }

  const brasil = await recuperarContexto(db, 'Qual a ligação do Banco do Brasil com o governo?', [], false)
  assert(brasil.nomeados.includes('banco_do_brasil'), `Banco do Brasil confirmado: ${brasil.nomeados.join(',')}`)
  assert(!brasil.nomeados.includes('banco_do_nordeste'), 'Banco do Nordeste não é confirmado pelo prefixo')
  assert(!(brasil.context.raizes ?? []).some((r) => r.id === 'banco_do_nordeste'), 'Nordeste não entra no recorte')
  assert(!(brasil.raizesResolvidas ?? []).includes('banco_do_nordeste'), 'Nordeste não vai ao grafo')
  const pedidos = vistos.filter((item) => item.ids.length > 0).map((item) => item.ids.join(','))
  assert(pedidos.every((ids) => !ids.includes('banco_do_nordeste')), `nenhuma busca pede o Nordeste: ${pedidos.join(' | ')}`)

  vistos.length = 0
  const colado = await recuperarContexto(db, 'Quem é Bradesco Luiz Carlos Trabuco Cappi?', [], false)
  assert(colado.nomeados.includes('luiz_carlos_trabuco_cappi'), `sufixo contíguo acha a pessoa: ${colado.nomeados.join(',')}`)
  assert(!colado.ausentes.some((nome) => /trabuco/i.test(nome)), `nome confirmado por sufixo não vira ausente: ${colado.ausentes.join(',')}`)
  assert(vistos.some((item) => item.query === 'luiz carlos trabuco cappi'), 'busca o sufixo, não um prefixo solto')
  assert(!vistos.some((item) => item.query === 'bradesco luiz' || item.query === 'banco do'), 'não busca prefixo frouxo')
})

function recorteCheio(): ChatContextPayload {
  const relacoes = []
  for (let i = 0; i < 40; i++) {
    relacoes.push({
      id: `REL_${i}`,
      origem: 'andre_esteves',
      destino: 'btg_pactual',
      tipo: 'cargo',
      afirmacao: `Elo ${i} documentado no conselho. ${'x'.repeat(2500)}`,
      periodo: '2024',
      estado: 'retrato_documental',
      fontes: ['BP10'],
    })
  }
  return {
    raizes: [
      { id: 'andre_esteves', nome: 'André Esteves', tipo: 'pessoa' },
      { id: 'btg_pactual', nome: 'BTG Pactual', tipo: 'empresa' },
    ],
    entidades: [],
    relacoes,
    fontes: [{ id: 'BP10', titulo: 'Perfil institucional', editor: 'BTG' }],
  }
}

Deno.test('roteiro reserva as cinco chamadas do recorte e recusa se o dia não cobre', async () => {
  const antes = Deno.env.get('CHAT_ROTEIRO_HABILITADO')
  Deno.env.set('CHAT_ROTEIRO_HABILITADO', '1')
  const now = new Date('2026-12-14T12:00:00-03:00')
  const userId = '11111111-1111-4111-8111-111111111111'
  const pergunta = 'Quem segura o cargo?'
  try {
    const textoCheio = 'x'.repeat(120_000)
    const cheio = estimarOrcamentoRoteiro(pergunta, textoCheio, false)
    const planoCheio = planejarOrcamentoRoteiro(pergunta, textoCheio, false)
    const stub = chatSpendCeilingUsd('avancado', modelRequestBody('avancado', 'ROTEIRO_INTERNO', pergunta))
    // O recorte de 120 mil não é JSON: a reserva fica no teto e a chamada é recusada, sem corte no meio.
    assert(cheio <= ROTEIRO_TETO_USD, `estimativa acima do teto: ${cheio}`)
    assert(cheio > 0.05, `teto curto de US$ 0,05 ainda recusa: ${cheio}`)
    assert(cheio < CHAT_DAILY_BUDGET_USD, `um roteiro cheio precisa caber no dia: ${cheio}`)
    assert(planoCheio.maxTokens >= 1500 && planoCheio.maxTokens <= 4000, String(planoCheio.maxTokens))
    assert(planoCheio.cabe === false, 'texto opaco não cabe no piso')
    assert(planoCheio.recorteJson === textoCheio, 'não corta o recorte que não é JSON')
    assert(cheio > stub, `a reserva (${cheio}) não usa o stub (${stub})`)

    const ctx = recorteCheio()
    const json = apelidarRecorte(ctx, 'roteiro').json
    assert(json.length > 60_000, `recorte curto ${json.length}`)
    const planoJson = planejarOrcamentoRoteiro(pergunta, json, false)
    const direto = planoJson.usd
    assert(planoJson.cabe, 'o recorte de relações cabe depois da redução estrutural')
    assert(planoJson.maxTokens >= 1500 && planoJson.maxTokens <= 4000, String(planoJson.maxTokens))
    const reduzido = JSON.parse(planoJson.recorteJson) as ChatContextPayload
    assert(Array.isArray(reduzido.relacoes) && reduzido.relacoes.length > 0, 'sobrou elo')
    assert(direto <= ROTEIRO_TETO_USD && direto > 0.05, String(direto))

    const db = createMemoryDb({ clock: () => now })
    db.setPaid(userId, 20)
    db.chatContext = async () => structuredClone(ctx)
    const preparado = await prepareChat({
      userId,
      body: { mensagem: `/roteiro ${pergunta}`, contexto: { entidades: ['andre_esteves'] }, modelo: 'avancado' },
      db,
      clock: () => now,
      inferenceKey: acceptedKey(),
    })
    assert(preparado.ok, 'um dia vazio aceita o roteiro')
    if (!preparado.ok) return
    assert(preparado.estimate === direto || Math.abs(preparado.estimate - direto) / direto < 0.05, `reserva ${preparado.estimate} calculada ${direto}`)
    assert(preparado.estimate > stub, 'não reservou o stub')
    const dia = saoPauloDay(now)
    assert(Math.abs(db.budgetOf(dia).reservado - preparado.estimate) < 1e-6, 'segurou a reserva')
    assert(db.snapshot(userId).paid === 12, 'reservou os 8 créditos do avançado')
    await db.releasePaidLease(preparado.reservation.pedidoId)
    await db.releaseReserve(preparado.reservation)
    await db.releaseBudget(preparado.reservation.pedidoId)
    assert(db.snapshot(userId).paid === 20, 'devolveu o crédito de teste')
    assert(db.budgetOf(dia).reservado === 0, 'devolveu a reserva de teste')

    const apertado = createMemoryDb({ clock: () => now })
    apertado.setPaid(userId, 20)
    apertado.chatContext = async () => structuredClone(ctx)
    const recusa = await prepareChat({
      userId,
      body: { mensagem: `/roteiro ${pergunta}`, contexto: { entidades: ['andre_esteves'] }, modelo: 'avancado' },
      db: apertado,
      clock: () => now,
      budgetUsd: 0.05,
      inferenceKey: acceptedKey(),
    })
    assert(recusa.ok === false, 'teto curto recusa')
    if (recusa.ok) return
    eq(recusa.event.data.code, 'orcamento_esgotado', 'código')
    assert(apertado.snapshot(userId).paid === 20, 'devolveu o crédito antes de começar')
    assert(apertado.snapshot(userId).releaseCalls >= 1, 'houve liberação')
    assert(apertado.budgetOf(dia).reservado === 0, 'não deixou orçamento preso')
    assert(apertado.budgetOf(dia).gasto === 0, 'não debitou o dia')
  } finally {
    if (antes === undefined) Deno.env.delete('CHAT_ROTEIRO_HABILITADO')
    else Deno.env.set('CHAT_ROTEIRO_HABILITADO', antes)
  }
})
