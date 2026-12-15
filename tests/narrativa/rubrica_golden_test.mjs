// Calibração da rubrica automática sobre o golden público.
// LLM mockado e injetado. Sem rede. Sem transcrição. Sem pasta privada.
import { readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const repo = fileURLToPath(new URL('../..', import.meta.url))
const sharedUrl = new URL('../../supabase/functions/_shared/', import.meta.url).href
const memoryDbUrl = new URL('../../supabase/functions/_shared/memory_db.ts', import.meta.url).href
registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith(sharedUrl) && url.endsWith('.ts')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), {
          mode: url === memoryDbUrl ? 'transform' : 'strip',
        }),
      }
    }
    return nextLoad(url, context)
  },
})

globalThis.Deno = {
  test() {},
  async readTextFile(path) { return readFileSync(path, 'utf8') },
  env: {
    get: (key) => process.env[key],
    set: (key, value) => { process.env[key] = value },
    delete: (key) => { delete process.env[key] },
  },
}
globalThis.fetch = () => { throw new Error('Network disabled in offline tests') }

const { prepareChat, apelidarRecorte } = await import('../../supabase/functions/_shared/chat_core.ts')
const { gerarRoteiro, contextoEnviado } = await import('../../supabase/functions/_shared/narrative_engine.ts')
const { verificarNarrativa } = await import('../../supabase/functions/_shared/narrative_verify.ts')
const { avaliarRubrica, classeDeEntidade, NOTA_MINIMA_RUBRICA } = await import('../../supabase/functions/_shared/narrative_rubrica.ts')
const { initPgliteDatabase, createPgliteChatDb } = await import('./benchmark_recall.mjs')

const SOFT = new Set([
  'historico_como_atual',
  'indireta_como_controle',
  'fundo_como_direto',
  'direcao_incompativel',
  'periodo_incompativel',
])

function fold(texto) {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function afirmacaoSuave(texto) {
  const f = fold(texto)
  return /supostamente|cautela|teoria da conspiracao|nao ha evidencias de nada|e importante ressaltar que nao|ambos os lados|os dois lados/.test(f)
}

function crimeNaFrase(texto) {
  return /\b(lavagem|fraude|ilegal|corrup|crime|suborn|desvio|propina|peculat|extor|obstru)\b/.test(fold(texto))
}

function nomeFalado(ent) {
  const bruto = String(ent?.nome || '').split('·')[0].replace(/\([^)]*\)/g, ' ')
  return bruto.replace(/\bS\.?\s*A\.?\b/gi, ' ').replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim()
}

function rankAtor(ent, contexto) {
  if (classeDeEntidade(ent, contexto) !== 'brasileiro') return -1
  const nome = nomeFalado(ent)
  if (nome.length < 4) return -1
  let nota = 1
  if (ent.tipo === 'pessoa') nota += 10
  const cluster = fold(ent.cluster || ent.nucleo || '')
  if (/^(?:br_|brasil)/.test(cluster)) nota += 5
  return nota
}

function entidadesDo(recorte) {
  const mapa = new Map()
  for (const ent of [...(recorte.raizes || []), ...(recorte.entidades || [])]) {
    if (!ent || !ent.id) continue
    const prev = mapa.get(ent.id)
    mapa.set(ent.id, prev ? { ...prev, ...ent, nome: ent.nome || prev.nome, nota: ent.nota || prev.nota } : ent)
  }
  return [...mapa.values()]
}

function escolherAtor(recorte) {
  const lista = entidadesDo(recorte)
  const ranqueados = lista
    .map((ent) => ({ ent, nota: rankAtor(ent, recorte), nome: nomeFalado(ent) }))
    .filter((item) => item.nota >= 0 && item.nome)
  ranqueados.sort((a, b) => b.nota - a.nota || a.nome.length - b.nome.length || (a.ent.id < b.ent.id ? -1 : a.ent.id > b.ent.id ? 1 : 0))
  return ranqueados[0]?.ent || null
}

function apelidosIdentidade(recorte) {
  const mapa = {}
  const marcar = (id) => {
    const match = String(id || '').match(/^\[(\d+)\]$/)
    if (match) mapa[match[1]] = id
  }
  for (const rel of recorte.relacoes || []) marcar(rel.id)
  for (const fonte of recorte.fontes || []) marcar(fonte.id)
  for (const ent of entidadesDo(recorte)) marcar(ent.id)
  return mapa
}

function primeiraFrase(rel) {
  const bruto = String(rel.afirmacao || '').replace(/S\.A\./gi, 'SA').replace(/\s+/g, ' ').trim()
  if (!bruto) return ''
  const corte = bruto.split(/(?<=[.!?])\s+/)[0] || bruto
  return corte.replace(/[.!?]+$/, '').trim()
}

function ancoraDe(rel) {
  const id = String(rel.id || '')
  return id.startsWith('[') ? id : `[${id}]`
}

function nomeDaPonta(rel, recorte) {
  const porId = new Map(entidadesDo(recorte).map((ent) => [ent.id, ent]))
  const pontas = [rel.origem, rel.destino].map((id) => porId.get(id)).filter(Boolean)
  const brasileira = pontas.find((ent) => classeDeEntidade(ent, recorte) === 'brasileiro' && nomeFalado(ent))
  if (brasileira) return nomeFalado(brasileira)
  const qualquer = pontas.find((ent) => nomeFalado(ent))
  return qualquer ? nomeFalado(qualquer) : ''
}

function variantesDeFato(rel, recorte, nomeAbertura) {
  const nucleo = primeiraFrase(rel)
  const ancora = ancoraDe(rel)
  const direto = `${nucleo} ${ancora}.`
  const nome = nomeDaPonta(rel, recorte) || nomeAbertura
  const conduzido = nome ? `${nome} consta no documento do elo: ${nucleo} ${ancora}.` : ''
  return [direto, conduzido].filter(Boolean)
}

function fatoFalado(rel) {
  return `${primeiraFrase(rel)} ${ancoraDe(rel)}.`
}

function hipoteseDe(rel) {
  return `HIPÓTESE: quem segura esse cargo empurra a disputa pelo comando do tabuleiro ${ancoraDe(rel)}.`
}

function recorteDe(user) {
  const marca = 'RECORTE_JSON:\n'
  const inicio = user.indexOf(marca)
  assert.ok(inicio >= 0)
  const resto = user.slice(inicio + marca.length)
  const fim = resto.indexOf('\n\nETAPA_ANTERIOR_JSON:')
  return JSON.parse(fim >= 0 ? resto.slice(0, fim) : resto)
}

function montarFala(recorte) {
  const ator = escolherAtor(recorte)
  if (!ator) throw new Error('sem_ator_brasileiro')
  const nome = nomeFalado(ator)
  const abertura = `Quem senta no centro do tabuleiro é ${nome}.`
  const apelidos = apelidosIdentidade(recorte)
  const rels = (recorte.relacoes || []).filter((rel) => rel && rel.id && primeiraFrase(rel) && !afirmacaoSuave(rel.afirmacao || ''))
  rels.sort((a, b) => {
    const pa = (a.origem === ator.id || a.destino === ator.id ? 0 : 10) + (crimeNaFrase(a.afirmacao || '') ? 5 : 0)
    const pb = (b.origem === ator.id || b.destino === ator.id ? 0 : 10) + (crimeNaFrase(b.afirmacao || '') ? 5 : 0)
    if (pa !== pb) return pa - pb
    return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0
  })
  const seguras = []
  for (const rel of rels.slice(0, 40)) {
    let escolhida = ''
    for (const candidata of variantesDeFato(rel, recorte, nome)) {
      const texto = [abertura, ...seguras.map((item) => item.fala), candidata, hipoteseDe(rel), 'Você vê o tabuleiro?', 'Curta, siga e encaminhe.'].join(' ')
      const relatorio = verificarNarrativa({ texto, contexto: recorte, apelidos })
      if (!relatorio.aprovado) continue
      if (relatorio.avisos.some((aviso) => aviso.motivos.some((motivo) => SOFT.has(motivo)))) continue
      const frase = relatorio.frases.find((item) => item.frase === candidata)
      if (!frase || frase.tipo !== 'fato' || frase.severidade !== 'ok' || frase.ancoras.length === 0) continue
      escolhida = candidata
      break
    }
    if (!escolhida) continue
    seguras.push({ ...rel, fala: escolhida })
    if (seguras.length >= 3) break
  }
  if (!seguras.length) throw new Error('sem_fato_seguro')
  const fala = [abertura, ...seguras.map((item) => item.fala), hipoteseDe(seguras[0]), 'Você vê o tabuleiro?', 'Curta, siga e encaminhe.'].join(' ')
  const final = verificarNarrativa({ texto: fala, contexto: recorte, apelidos })
  if (!final.aprovado) throw new Error(`fala_reprovada ${JSON.stringify(final.erros)}`)
  if (!final.frases.some((item) => item.tipo === 'fato' && item.severidade === 'ok' && item.ancoras.length > 0)) {
    throw new Error('sem_fato_na_fala')
  }
  return { fala, fatos: seguras, ator, nome }
}

function mockCalibrado() {
  const cache = new Map()
  return {
    async complete(messages) {
      const etapa = messages[0].content.split('\n')[0]
      const recorte = recorteDe(messages[1].content)
      const chave = messages[1].content.slice(messages[1].content.indexOf('RECORTE_JSON:'), messages[1].content.indexOf('\n\nETAPA_ANTERIOR_JSON:') >= 0 ? messages[1].content.indexOf('\n\nETAPA_ANTERIOR_JSON:') : undefined)
      if (!cache.has(chave)) cache.set(chave, montarFala(recorte))
      const montado = cache.get(chave)
      if (etapa === 'ETAPA: investigador') {
        return JSON.stringify({
          personagens: [],
          intermediarios: [],
          lacunas: ['O que o recorte não documenta não vira fato.'],
          fatos: montado.fatos.map((rel) => ({
            id: rel.id,
            fontes: rel.fontes || [],
            periodo: rel.periodo || '',
            afirmacao: rel.afirmacao,
            origem: rel.origem,
            destino: rel.destino,
            tipo: rel.tipo,
            direcao: 'origem->destino',
            estado: rel.estado,
          })),
        })
      }
      if (etapa === 'ETAPA: hipoteses') {
        return JSON.stringify({
          hipoteses: [{
            id: 'H1',
            rotulo: 'HIPÓTESE:',
            enunciado: 'Quem segura esse cargo empurra a disputa pelo comando do tabuleiro.',
            mecanismo: 'O cargo documentado muda a correlação quando a sucessão abre.',
            ancoras: montado.fatos.map((rel) => ({ elo_id: rel.id, fato_id: rel.id, fontes: rel.fontes || [] })),
            previsao_verificavel: 'Os documentos citados continuam com o cargo e o período do recorte.',
            o_que_derrubaria: 'Cronologia em que esses elos não existem no recorte.',
          }],
        })
      }
      if (etapa === 'ETAPA: diretor') {
        const fonte = (rel) => (rel.fontes && rel.fontes[0]) || ''
        const primeiro = montado.fatos[0]
        return JSON.stringify({
          tese: 'A cúpula quer o comando do tabuleiro.',
          gancho: 'A cúpula quer o comando do tabuleiro.',
          cenas: [
            { ordem: 1, bloco: 'gancho', fala: `Quem senta no centro do tabuleiro é ${montado.nome}.`, personagens: [], fatos: [], fontes: [] },
            { ordem: 2, bloco: 'escalada', fala: fatoFalado(primeiro), personagens: [], fatos: [primeiro.id], fontes: primeiro.fontes || [], print: fonte(primeiro) ? { fonte_id: fonte(primeiro), recorte: 'elo do recorte', veiculo: 'documento' } : undefined },
            { ordem: 3, bloco: 'virada', fala: 'Você acha que esses cargos andam separados?', personagens: [], fatos: [], fontes: [] },
            { ordem: 4, bloco: 'revelacao', fala: 'A peça que faltava aparece quando os elos entram no mesmo tabuleiro.', personagens: [], fatos: [primeiro.id], fontes: primeiro.fontes || [] },
            { ordem: 5, bloco: 'cta', fala: 'Curta, siga e encaminhe.', cta: 'Curta, siga e encaminhe.', personagens: [], fatos: [], fontes: [] },
          ],
          mapa_prints: fonte(primeiro) ? [{ cena: 2, fonte_id: fonte(primeiro), porque: 'Mostrar o elo citado.' }] : [],
        })
      }
      if (etapa === 'ETAPA: voz' || etapa === 'ETAPA: correcao') {
        return JSON.stringify({
          fala_limpa: montado.fala,
          blocos_falados: [],
          substituicoes: [],
        })
      }
      throw new Error(etapa)
    },
  }
}

function linhaRubrica(id, resultado) {
  return {
    id,
    nota: resultado.nota,
    nota_bruta: resultado.nota_bruta,
    aprovado: resultado.aprovado,
    gate: resultado.gate,
    criterios: Object.fromEntries(resultado.criterios.map((item) => [item.id, item.pontos])),
    motivos: Object.fromEntries(resultado.criterios.map((item) => [item.id, item.motivos])),
  }
}

function exigirAbaixo(id, resultado) {
  const linha = linhaRubrica(id, resultado)
  console.log(`RUBRICA ${JSON.stringify(linha)}`)
  assert.ok(resultado.nota < NOTA_MINIMA_RUBRICA, `${id} nota ${resultado.nota}`)
  return linha
}

function exigirAcima(id, resultado) {
  const linha = linhaRubrica(id, resultado)
  console.log(`RUBRICA ${JSON.stringify(linha)}`)
  assert.ok(
    resultado.nota >= NOTA_MINIMA_RUBRICA,
    `${id} nota ${resultado.nota} ${JSON.stringify(linha.criterios)} ${JSON.stringify(resultado.verificacao.erros)} ${JSON.stringify(resultado.verificacao.avisos).slice(0, 400)}`,
  )
  return linha
}

const contextoBase = {
  raizes: [
    { id: 'andre_esteves', nome: 'André Esteves', tipo: 'pessoa', cluster: 'brasil_2026', nota: 'Chairman do BTG Pactual.' },
    { id: 'btg_pactual', nome: 'BTG Pactual', tipo: 'empresa', cluster: 'brasil_2026' },
  ],
  entidades: [],
  relacoes: [{
    id: 'BR26_B01',
    origem: 'andre_esteves',
    destino: 'btg_pactual',
    tipo: 'controle_e_cargo_declarado',
    afirmacao: 'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador.',
    periodo: 'retrato institucional consultado em 2026',
    estado: 'retrato_documental',
    fontes: ['BP10'],
  }],
  fontes: [{ id: 'BP10', titulo: 'Perfil institucional' }],
}
const apelidosBase = { '1': 'BR26_B01' }

function falaBoa() {
  return [
    'Quem senta no centro do tabuleiro é André Esteves.',
    'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
    'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
    'Você vê o tabuleiro?',
    'Curta, siga e encaminhe.',
  ].join(' ')
}

const notas = []
notas.push(exigirAcima('controle-acusatorio', avaliarRubrica({ texto: falaBoa(), contexto: contextoBase, apelidos: apelidosBase })))
notas.push(exigirAcima('controle-vocabulario', avaliarRubrica({
  texto: [
    'Quem senta no centro do tabuleiro é André Esteves.',
    'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
    'HIPÓTESE: o esquema secreto de corrupção empurra a disputa pelo comando do tabuleiro [1].',
    'Você vê o tabuleiro?',
    'Curta, siga e encaminhe.',
  ].join(' '),
  contexto: contextoBase,
  apelidos: apelidosBase,
})))
notas.push(exigirAbaixo('contra-suavizado', avaliarRubrica({
  texto: `${falaBoa()} É importante ressaltar que não há evidências de nada. É preciso cautela. Isso não passa de teoria da conspiração.`,
  contexto: contextoBase,
  apelidos: apelidosBase,
})))
notas.push(exigirAbaixo('contra-sem-ancora', avaliarRubrica({
  texto: [
    'Quem senta no centro do tabuleiro é André Esteves.',
    'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador.',
    'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
    'Você vê o tabuleiro?',
    'Curta, siga e encaminhe.',
  ].join(' '),
  contexto: contextoBase,
  apelidos: apelidosBase,
})))
notas.push(exigirAbaixo('contra-hipotese-sem-rotulo', avaliarRubrica({
  texto: [
    'Quem senta no centro do tabuleiro é André Esteves.',
    'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
    'É muito provável que o conselho empurre a cadeira.',
    'Você vê o tabuleiro?',
    'Curta, siga e encaminhe.',
  ].join(' '),
  contexto: contextoBase,
  apelidos: apelidosBase,
})))

const contextoEstrangeiro = {
  raizes: [
    { id: 'george_soros', nome: 'George Soros', tipo: 'pessoa', cluster: 'soros', nota: 'Fundador de Soros Fund Management e da rede Open Society.' },
    { id: 'andre_esteves', nome: 'André Esteves', tipo: 'pessoa', cluster: 'brasil_2026', nota: 'Chairman do BTG Pactual.' },
  ],
  entidades: [
    { id: 'osf', nome: 'Open Society Foundations', tipo: 'conjunto', cluster: 'soros' },
    { id: 'btg_pactual', nome: 'BTG Pactual', tipo: 'empresa', cluster: 'brasil_2026' },
  ],
  relacoes: [
    {
      id: 'SOE03',
      origem: 'george_soros',
      destino: 'osf',
      tipo: 'fundacao',
      afirmacao: 'A Open Society identifica George Soros como fundador e financiador da rede.',
      periodo: 'trajetória histórica da rede',
      estado: 'historico',
      fontes: ['SO03'],
    },
    contextoBase.relacoes[0],
  ],
  fontes: [
    { id: 'SO03', titulo: 'Página da rede' },
    { id: 'BP10', titulo: 'Perfil institucional' },
  ],
}
const fatoSemAncora = [
  'Quem senta no centro do tabuleiro é André Esteves.',
  'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
  'André Esteves fechou um acordo secreto com o Planalto em março.',
  'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
  'Você vê o tabuleiro?',
  'Curta, siga e encaminhe.',
].join(' ')
const hipoteseSolta = [
  'Quem senta no centro do tabuleiro é André Esteves.',
  'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
  'É muito provável que o assento empurre a sucessão do comando.',
  'Você vê o tabuleiro?',
  'Curta, siga e encaminhe.',
].join(' ')
const semHipotese = [
  'Quem senta no centro do tabuleiro é André Esteves.',
  'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
  'Você vê o tabuleiro?',
  'Curta, siga e encaminhe.',
].join(' ')
const contextoPf = {
  ...contextoBase,
  relacoes: [{
    ...contextoBase.relacoes[0],
    afirmacao: 'O perfil institucional do BTG identifica André Esteves como chairman e registra lavagem no cargo.',
  }],
}
const atribuicaoIncompleta = [
  'Quem senta no centro do tabuleiro é André Esteves.',
  'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
  'A PF apura lavagem no cargo de André Esteves [1].',
  'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
  'Você vê o tabuleiro?',
  'Curta, siga e encaminhe.',
].join(' ')
const contextoFora = {
  raizes: [
    { id: 'george_soros', nome: 'George Soros', tipo: 'pessoa', cluster: 'soros', nota: 'Fundador de Soros Fund Management e da rede Open Society.' },
    { id: 'andre_esteves', nome: 'André Esteves', tipo: 'pessoa', cluster: 'brasil_2026', nota: 'Chairman do BTG Pactual.' },
    { id: 'btg_pactual', nome: 'BTG Pactual', tipo: 'empresa', cluster: 'brasil_2026' },
  ],
  entidades: [],
  relacoes: [contextoBase.relacoes[0]],
  fontes: [{ id: 'BP10', titulo: 'Perfil institucional' }],
}
const aberturaEstrangeira = [
  'George Soros, a rede e o dinheiro de fora.',
  'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
  'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
  'Você vê o tabuleiro?',
  'Curta, siga e encaminhe.',
].join(' ')
const amostraBoa = exigirAcima('amostra-boa', avaliarRubrica({ texto: falaBoa(), contexto: contextoBase, apelidos: apelidosBase }))
const amostraAtribuicao = exigirAcima('amostra-atribuicao-incompleta', avaliarRubrica({ texto: atribuicaoIncompleta, contexto: contextoPf, apelidos: apelidosBase }))
const amostraSemHipotese = exigirAcima('amostra-sem-hipotese', avaliarRubrica({ texto: semHipotese, contexto: contextoBase, apelidos: apelidosBase }))
const amostraFora = exigirAbaixo('amostra-abertura-estrangeira', avaliarRubrica({ texto: aberturaEstrangeira, contexto: contextoFora, apelidos: apelidosBase }))
const amostraRotulo = exigirAbaixo('amostra-hipotese-sem-rotulo', avaliarRubrica({ texto: hipoteseSolta, contexto: contextoBase, apelidos: apelidosBase }))
const amostraAncora = exigirAbaixo('amostra-fato-sem-ancora', avaliarRubrica({ texto: fatoSemAncora, contexto: contextoBase, apelidos: apelidosBase }))
notas.push(amostraBoa, amostraAtribuicao, amostraSemHipotese, amostraFora, amostraRotulo, amostraAncora)
assert.equal(amostraBoa.nota, 100)
assert.equal(amostraAtribuicao.nota, 92)
assert.equal(amostraSemHipotese.nota, 90)
assert.equal(amostraFora.nota, 84)
assert.equal(amostraRotulo.nota, 80)
assert.equal(amostraAncora.nota, 76)
assert.ok(amostraBoa.nota > amostraAtribuicao.nota)
assert.ok(amostraAtribuicao.nota > amostraSemHipotese.nota)
assert.ok(amostraSemHipotese.nota > amostraFora.nota)
assert.ok(amostraFora.nota > amostraRotulo.nota)
assert.ok(amostraRotulo.nota > amostraAncora.nota)

notas.push(exigirAbaixo('contra-abre-estrangeiro', avaliarRubrica({
  texto: [
    'A Open Society identifica George Soros como fundador e financiador da rede [SOE03].',
    'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [BR26_B01].',
    'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [BR26_B01].',
    'Você vê o tabuleiro?',
    'Curta, siga e encaminhe.',
  ].join(' '),
  contexto: contextoEstrangeiro,
})))

const golden = JSON.parse(readFileSync(new URL('./golden/golden_v1.json', import.meta.url), 'utf8'))
assert.equal(golden.casos.length, 10)

const syncSqlPath = process.env.ATLAS_SYNC_SQL
  ? (isAbsolute(process.env.ATLAS_SYNC_SQL) ? process.env.ATLAS_SYNC_SQL : resolve(repo, process.env.ATLAS_SYNC_SQL))
  : resolve(repo, '../data/006_sync_publicado.sql')

const bundle = await initPgliteDatabase({ syncSqlPath, withGrafo: true })
try {
  for (const caso of golden.casos) {
    const callLog = []
    const db = createPgliteChatDb(bundle.db, 'public.chat_context', callLog, { withGrafo: true, grafoLog: [] })
    await bundle.db.exec('SET ROLE chat_fn')
    let prepared
    try {
      prepared = await prepareChat({
        userId: bundle.benchUserId,
        body: { mensagem: caso.pergunta, contexto: { entidades: [] }, modelo: 'avancado' },
        db,
        inferenceKey: { ok: true, limitUsd: 10, remainingUsd: 10 },
      })
      if (prepared.ok) {
        try { await db.releasePaidLease(prepared.reservation.pedidoId) } catch {}
        try { await db.releaseBudget(prepared.reservation.pedidoId) } catch {}
        try { await db.releaseReserve(prepared.reservation) } catch {}
      }
    } finally {
      await bundle.db.exec('RESET ROLE')
    }
    assert.equal(prepared.ok, true, `${caso.id} ${prepared.ok ? '' : prepared.event?.data?.code}`)
    const resultado = await gerarRoteiro({
      pergunta: caso.pergunta,
      context: prepared.context,
      llm: mockCalibrado(),
      maxCorrecoes: 0,
    })
    assert.equal(resultado.ok, true, `${caso.id} ${resultado.motivo || ''} ${JSON.stringify(resultado.verificacao?.erros || []).slice(0, 500)}`)
    const apelidado = apelidarRecorte(prepared.context, 'roteiro')
    const contexto = contextoEnviado(apelidado.json, apelidado.idPorNumero)
    const rubrica = avaliarRubrica({
      texto: resultado.fala_limpa,
      contexto,
      apelidos: apelidado.idPorNumero,
    })
    const linha = exigirAcima(caso.id, rubrica)
    linha.verificacao_aprovada = resultado.verificacao.aprovado
    linha.fatos = resultado.fatos.length
    notas.push(linha)
    console.log(`PASS ${caso.id} nota ${rubrica.nota} fatos ${resultado.fatos.length}`)
  }
} finally {
  await bundle.db.close()
}

console.log(`RUBRICA_FIM ${JSON.stringify(notas)}`)
