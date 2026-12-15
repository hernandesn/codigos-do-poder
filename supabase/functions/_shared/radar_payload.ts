// Payload compacto do Radar, versões 1 e 2. Validação estrita: o que não cabe no schema não segue.
export interface RadarFonte {
  titulo: string
  editor: string
  url: string
  /** Texto nosso, no lugar do título da fonte. Sem URL e sem HTML. */
  rotulo?: string
}

export interface RadarLigacao {
  grau: 'documentado' | 'indicado' | 'hipotese'
  de: string
  para: string
  tipo: string
  periodo: string
  estado: string
  afirmacao: string
  limite: string
  peso: number
  fontes: RadarFonte[]
}

export interface RadarQuem {
  nome: string
  tipo: string
  n_relacoes: number
}

export interface RadarItem {
  id: string
  titulo: string
  veiculo: string
  data: string
  link: string
  tambem: string[]
  quem: RadarQuem[]
  ligacoes: RadarLigacao[]
  hipoteses: RadarLigacao[]
  /** Manchete em pt-BR. Ausente no v1: o formatador usa `titulo`. */
  titulo_pt?: string
  /** Índices locais 1-based. Ausente no v1: o formatador deriva. */
  fontes_item?: RadarFonte[]
  /** Prosa do item. No v1, ausência cai na contingência. No v2, o item sai da mensagem. */
  redacao?: string
  /** true quando `titulo_pt` ainda é o original em inglês. A função omite a manchete. */
  titulo_pt_pendente?: boolean
  /** Notícia brasileira pelo assunto (governo, Congresso, STF, estatais, bancos, agro). */
  brasileiro?: boolean
  /** Resumo da coleta. Entra no corpus da prosa e não vai para o Telegram. */
  resumo?: string
  /** Atores, ligações e nomes sem registro na base. Entra no corpus; não vai solto ao Telegram. */
  contexto_base?: RadarContextoBase
  /** Pauta sem nó. Vai ao relatório de avisos, não a uma frase extra ao leitor. */
  aviso?: string
  /** Pesquisa de contexto. Não é registro da base. `fonte_i` é o índice em `fontes_item`. */
  contexto_pesquisa?: RadarContextoPesquisa
  /** Extra confirmado ou pauta sem cobertura. O dia e o envio não podem ignorá-lo. */
  prioritario?: boolean
  /** Notícias do mesmo dia e do mesmo tema, de outro registro da coleta. */
  relacionadas?: RadarRelacionada[]
  /** Item sem substância para análise: um parágrafo, sem bloco de análise. */
  _curto?: boolean
}

export interface RadarRelacionada {
  veiculo: string
  titulo: string
  resumo: string
  link: string
}

export interface RadarMarco {
  data: string
  fato: string
  fonte: string
  fonte_i: number
}

export interface RadarContextoPesquisa {
  linha_do_tempo: RadarMarco[]
  atribuido_pela_imprensa: string[]
  divergencias_nao_resolvidas: string[]
  relatorios_sigilosos: string
  /** Bruto e líquido do mesmo contrato, quando a pesquisa resolve a divergência de valor. */
  valor_contrato_resolvido?: string
}

export interface RadarAtorBase {
  nome: string
  nos: string[]
}

export interface RadarContextoBase {
  atores: RadarAtorBase[]
  ligacoes: RadarLigacao[]
  vazio: string[]
}

export interface RadarRedacaoDia {
  tese: string
  pergunta: string
}

export interface RadarPayload {
  versao: 1 | 2
  dia: string
  gerado_em: string
  base: { entidades: number; relacoes: number; fontes: number }
  n_noticias: number
  itens: RadarItem[]
  redacao_dia?: RadarRedacaoDia
}

const LIMITE_MARCOS = 12
const LIMITE_MARCO_DATA = 20
const LIMITE_MARCO_FATO = 600
const LIMITE_MARCO_FONTE = 120
const LIMITE_ATRIBUICOES = 6
const LIMITE_ATRIBUICAO = 320
const LIMITE_DIVERGENCIAS = 6
const LIMITE_DIVERGENCIA = 320
const LIMITE_SIGILO = 240

const DIA = /^\d{4}-\d{2}-\d{2}$/
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const URL = /^https?:\/\/\S+$/
const GRAUS = new Set(['documentado', 'indicado', 'hipotese'])

function obj(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
}

function texto(v: unknown, max = 1200): string | null {
  if (typeof v !== 'string' || v.length > max) return null
  return v
}

function urlOk(v: unknown): string | null {
  if (typeof v !== 'string' || v.length < 8 || v.length > 600) return null
  if (!URL.test(v) || /[\s<>"']/.test(v)) return null
  return v
}

function inteiro(v: unknown, min: number, max: number): number | null {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) return null
  return v
}

function diaOk(v: string): boolean {
  if (!DIA.test(v)) return false
  const [ano, mes, dia] = v.split('-').map(Number)
  const dt = new Date(Date.UTC(ano, mes - 1, dia))
  return dt.getUTCFullYear() === ano && dt.getUTCMonth() === mes - 1 && dt.getUTCDate() === dia
}

function sanearRotulo(valor: unknown): string | null {
  if (valor === undefined || valor === null) return ''
  if (typeof valor !== 'string') return null
  let texto = valor.replace(/<[^>]*>/g, ' ').replace(/&\w+;/g, ' ').replace(/\s+/g, ' ').trim()
  if (/https?:\/\//i.test(texto) || /[<>]/.test(texto)) return ''
  if (texto.length > 200) {
    const corte = texto.slice(0, 200).replace(/\s+\S*$/, '').trim()
    texto = corte || texto.slice(0, 200).trim()
  }
  return texto
}

function fonte(v: unknown): RadarFonte | null {
  const o = obj(v)
  if (!o) return null
  const titulo = texto(o.titulo)
  const editor = o.editor === undefined || o.editor === null ? '' : texto(o.editor)
  const url = urlOk(o.url)
  if (titulo === null || editor === null || url === null || titulo.length === 0) return null
  const rotulo = sanearRotulo(o.rotulo)
  if (rotulo === null) return null
  const saida: RadarFonte = { titulo, editor, url }
  if (rotulo) saida.rotulo = rotulo
  return saida
}

function ligacao(v: unknown, grauForcado: RadarLigacao['grau'] | null): RadarLigacao | null {
  const o = obj(v)
  if (!o) return null
  const grauBruto = texto(o.grau, 20)
  if (!grauBruto || !GRAUS.has(grauBruto)) return null
  const grau = grauBruto as RadarLigacao['grau']
  if (grauForcado && grau !== grauForcado) return null
  const de = texto(o.de)
  const para = texto(o.para)
  const tipo = texto(o.tipo, 80)
  const periodo = texto(o.periodo)
  const estado = texto(o.estado, 80)
  const afirmacao = texto(o.afirmacao)
  const limite = texto(o.limite)
  if (!de || !para || !tipo || periodo === null || estado === null || !afirmacao || limite === null) return null
  if (typeof o.peso !== 'number' || !Number.isFinite(o.peso)) return null
  if (!Array.isArray(o.fontes) || o.fontes.length < 1 || o.fontes.length > 3) return null
  const fontes: RadarFonte[] = []
  for (const f of o.fontes) {
    const ok = fonte(f)
    if (!ok) return null
    fontes.push(ok)
  }
  return { grau, de, para, tipo, periodo, estado, afirmacao, limite, peso: o.peso, fontes }
}

function fontesItem(v: unknown, link: string): RadarFonte[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 12) return null
  const fontes: RadarFonte[] = []
  const vistas = new Set<string>()
  for (const f of v) {
    const ok = fonte(f)
    if (!ok || vistas.has(ok.url)) return null
    vistas.add(ok.url)
    fontes.push(ok)
  }
  if (fontes[0].url !== link) return null
  return fontes
}

function item(v: unknown): RadarItem | null {
  const o = obj(v)
  if (!o) return null
  const id = texto(o.id, 80)
  const titulo = texto(o.titulo)
  const veiculo = texto(o.veiculo, 200)
  const data = texto(o.data, 40)
  const link = urlOk(o.link)
  if (!id || !titulo || !veiculo || !data || !link) return null
  if (!Array.isArray(o.tambem) || o.tambem.length > 5) return null
  const tambem: string[] = []
  for (const nome of o.tambem) {
    const t = texto(nome, 200)
    if (!t) return null
    tambem.push(t)
  }
  if (!Array.isArray(o.quem) || o.quem.length > 20) return null
  const quem: RadarQuem[] = []
  for (const q of o.quem) {
    const row = obj(q)
    if (!row) return null
    const nome = texto(row.nome)
    const tipo = texto(row.tipo, 80)
    const n = inteiro(row.n_relacoes, 0, 1_000_000)
    if (!nome || !tipo || n === null) return null
    quem.push({ nome, tipo, n_relacoes: n })
  }
  if (!Array.isArray(o.ligacoes) || !Array.isArray(o.hipoteses)) return null
  if (o.ligacoes.length + o.hipoteses.length > 6 || o.ligacoes.length > 6 || o.hipoteses.length > 6) return null
  const ligacoes: RadarLigacao[] = []
  for (const lig of o.ligacoes) {
    const ok = ligacao(lig, null)
    if (!ok || ok.grau === 'hipotese') return null
    ligacoes.push(ok)
  }
  const hipoteses: RadarLigacao[] = []
  for (const lig of o.hipoteses) {
    const ok = ligacao(lig, 'hipotese')
    if (!ok) return null
    hipoteses.push(ok)
  }
  const saida: RadarItem = { id, titulo, veiculo, data, link, tambem, quem, ligacoes, hipoteses }
  if ('titulo_pt' in o && o.titulo_pt !== undefined) {
    const tituloPt = texto(o.titulo_pt, 300)
    if (tituloPt === null || tituloPt.trim().length === 0) return null
    saida.titulo_pt = tituloPt
  }
  if ('fontes_item' in o && o.fontes_item !== undefined) {
    const fontes = fontesItem(o.fontes_item, link)
    if (!fontes) return null
    saida.fontes_item = fontes
  }
  if ('redacao' in o && o.redacao !== undefined) {
    if (o.redacao === null || typeof o.redacao !== 'string' || o.redacao.length > 2400) return null
    if (o.redacao.trim().length > 0) saida.redacao = o.redacao
  }
  if ('titulo_pt_pendente' in o && o.titulo_pt_pendente !== undefined) {
    if (typeof o.titulo_pt_pendente !== 'boolean') return null
    if (o.titulo_pt_pendente) saida.titulo_pt_pendente = true
  }
  if ('brasileiro' in o && o.brasileiro !== undefined) {
    if (typeof o.brasileiro !== 'boolean') return null
    if (o.brasileiro) saida.brasileiro = true
  }
  if ('resumo' in o && o.resumo !== undefined) {
    const resumo = texto(o.resumo, 4000)
    if (resumo === null) return null
    if (resumo.trim().length > 0) saida.resumo = resumo
  }
  if ('contexto_base' in o && o.contexto_base !== undefined) {
    const ctx = contextoBase(o.contexto_base)
    if (!ctx) return null
    saida.contexto_base = ctx
  }
  if ('aviso' in o && o.aviso !== undefined) {
    const aviso = texto(o.aviso, 120)
    if (aviso === null || !/^base_sem_cobertura:\S/.test(aviso)) return null
    saida.aviso = aviso
  }
  if ('contexto_pesquisa' in o && o.contexto_pesquisa !== undefined) {
    const ctx = contextoPesquisa(o.contexto_pesquisa, saida.fontes_item?.length ?? 12)
    if (!ctx) return null
    saida.contexto_pesquisa = ctx
  }
  if ('prioritario' in o && o.prioritario !== undefined) {
    if (o.prioritario !== true && o.prioritario !== false) return null
    if (o.prioritario === true) saida.prioritario = true
  }
  if ('relacionadas' in o && o.relacionadas !== undefined) {
    const relacionadas = relacionadasItem(o.relacionadas)
    if (!relacionadas) return null
    if (relacionadas.length) saida.relacionadas = relacionadas
  }
  if ('_curto' in o && o._curto !== undefined) {
    if (o._curto !== true && o._curto !== false) return null
    if (o._curto === true) saida._curto = true
  }
  return saida
}

function relacionadasItem(v: unknown): RadarRelacionada[] | null {
  if (!Array.isArray(v) || v.length > 8) return null
  const saida: RadarRelacionada[] = []
  for (const bruto of v) {
    const row = obj(bruto)
    if (!row) return null
    const veiculo = texto(row.veiculo, 200)
    const titulo = texto(row.titulo)
    const resumo = texto(row.resumo, 600)
    const link = urlOk(row.link)
    if (!veiculo || !titulo || resumo === null || !link) return null
    saida.push({ veiculo, titulo, resumo, link })
  }
  return saida
}

function listaTextos(v: unknown, maxItens: number, maxTexto: number): string[] | null {
  if (!Array.isArray(v) || v.length > maxItens) return null
  const saida: string[] = []
  for (const item of v) {
    const t = texto(item, maxTexto)
    if (t === null || t.trim().length === 0) return null
    saida.push(t)
  }
  return saida
}

function contextoPesquisa(v: unknown, nFontes: number): RadarContextoPesquisa | null {
  const o = obj(v)
  if (!o) return null
  if (!Array.isArray(o.linha_do_tempo) || o.linha_do_tempo.length > LIMITE_MARCOS) return null
  const linha: RadarMarco[] = []
  for (const bruto of o.linha_do_tempo) {
    const row = obj(bruto)
    if (!row) return null
    const data = texto(row.data, LIMITE_MARCO_DATA)
    const fato = texto(row.fato, LIMITE_MARCO_FATO)
    const fonteRotulo = texto(row.fonte, LIMITE_MARCO_FONTE)
    const indice = inteiro(row.fonte_i, 0, Math.max(nFontes, 0))
    if (!data || !fato || fonteRotulo === null || indice === null) return null
    if (data.trim().length === 0 || fato.trim().length === 0) return null
    linha.push({ data, fato, fonte: fonteRotulo, fonte_i: indice })
  }
  const atribuicoes = listaTextos(o.atribuido_pela_imprensa, LIMITE_ATRIBUICOES, LIMITE_ATRIBUICAO)
  const divergencias = listaTextos(o.divergencias_nao_resolvidas, LIMITE_DIVERGENCIAS, LIMITE_DIVERGENCIA)
  const sigilo = texto(o.relatorios_sigilosos, LIMITE_SIGILO)
  if (!atribuicoes || !divergencias || sigilo === null) return null
  let valor = ''
  if ('valor_contrato_resolvido' in o && o.valor_contrato_resolvido !== undefined && o.valor_contrato_resolvido !== null) {
    const bruto = texto(o.valor_contrato_resolvido, 600)
    if (bruto === null) return null
    valor = bruto.trim()
  }
  if (linha.length === 0 && atribuicoes.length === 0 && divergencias.length === 0 && sigilo.trim().length === 0 && !valor) {
    return null
  }
  const saida: RadarContextoPesquisa = {
    atribuido_pela_imprensa: atribuicoes,
    divergencias_nao_resolvidas: divergencias,
    linha_do_tempo: linha,
    relatorios_sigilosos: sigilo,
  }
  if (valor) saida.valor_contrato_resolvido = valor
  return saida
}

function contextoBase(v: unknown): RadarContextoBase | null {
  const o = obj(v)
  if (!o) return null
  if (!Array.isArray(o.atores) || o.atores.length > 6) return null
  if (!Array.isArray(o.ligacoes) || o.ligacoes.length > 4) return null
  if (!Array.isArray(o.vazio) || o.vazio.length > 8) return null
  const atores: RadarAtorBase[] = []
  for (const bruto of o.atores) {
    const row = obj(bruto)
    if (!row) return null
    const nome = texto(row.nome, 80)
    if (!nome) return null
    if (!Array.isArray(row.nos) || row.nos.length > 4) return null
    const nos: string[] = []
    for (const no of row.nos) {
      const n = texto(no, 120)
      if (!n) return null
      nos.push(n)
    }
    atores.push({ nome, nos })
  }
  const ligacoes: RadarLigacao[] = []
  for (const lig of o.ligacoes) {
    const ok = ligacao(lig, null)
    if (!ok) return null
    ligacoes.push(ok)
  }
  const vazio: string[] = []
  for (const nome of o.vazio) {
    const n = texto(nome, 80)
    if (!n) return null
    vazio.push(n)
  }
  return { atores, ligacoes, vazio }
}

function redacaoDia(v: unknown): RadarRedacaoDia | null {
  const o = obj(v)
  if (!o) return null
  const tese = texto(o.tese, 400)
  const pergunta = texto(o.pergunta, 240)
  if (tese === null || pergunta === null || tese.trim().length === 0 || pergunta.trim().length === 0) return null
  return { tese, pergunta }
}

/** Devolve só os campos conhecidos, ou null se a forma não fecha. v1 não ganha chave derivada. */
export function validateRadarPayload(input: unknown): RadarPayload | null {
  const o = obj(input)
  if (!o || (o.versao !== 1 && o.versao !== 2)) return null
  const dia = texto(o.dia, 10)
  const gerado = texto(o.gerado_em, 40)
  if (!dia || !diaOk(dia) || !gerado || !ISO.test(gerado) || Number.isNaN(Date.parse(gerado))) return null
  const base = obj(o.base)
  if (!base) return null
  const entidades = inteiro(base.entidades, 0, 10_000_000)
  const relacoes = inteiro(base.relacoes, 0, 10_000_000)
  const fontes = inteiro(base.fontes, 0, 10_000_000)
  const nNoticias = inteiro(o.n_noticias, 0, 1_000_000)
  if (entidades === null || relacoes === null || fontes === null || nNoticias === null) return null
  if (!Array.isArray(o.itens) || o.itens.length > 12) return null
  const itens: RadarItem[] = []
  for (const bruto of o.itens) {
    const ok = item(bruto)
    if (!ok) return null
    itens.push(ok)
  }
  const saida: RadarPayload = {
    versao: o.versao,
    dia,
    gerado_em: gerado,
    base: { entidades, relacoes, fontes },
    n_noticias: nNoticias,
    itens,
  }
  if ('redacao_dia' in o && o.redacao_dia !== undefined) {
    const rd = redacaoDia(o.redacao_dia)
    if (!rd) return null
    saida.redacao_dia = rd
  }
  return saida
}

/** Manchete que vai à mensagem. v1 sem `titulo_pt` cai no título original. */
export function tituloPtDoItem(item: RadarItem): string {
  const t = item.titulo_pt?.trim()
  return t ? t : item.titulo
}

/**
 * Fontes locais do item. v1 sem `fontes_item`: índice 1 é a notícia do dia;
 * 2.. são as fontes das ligações e hipóteses, na ordem, sem URL repetida.
 */
export function fontesDoItem(item: RadarItem): RadarFonte[] {
  if (item.fontes_item && item.fontes_item.length > 0) return item.fontes_item
  const lista: RadarFonte[] = [{
    titulo: tituloPtDoItem(item),
    editor: item.veiculo,
    url: item.link,
  }]
  const vistas = new Set<string>([item.link])
  for (const lig of [...item.ligacoes, ...item.hipoteses]) {
    for (const f of lig.fontes) {
      if (vistas.has(f.url) || lista.length >= 12) continue
      vistas.add(f.url)
      lista.push({ titulo: f.titulo, editor: f.editor, url: f.url })
    }
  }
  return lista
}

/** Mesma ordem de chaves do json.dumps(..., sort_keys=True, separators=(',', ':')). */
export function jsonCanonico(value: unknown): string {
  return JSON.stringify(ordenar(value))
}

function ordenar(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordenar)
  if (value !== null && typeof value === 'object') {
    const o = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const chave of Object.keys(o).sort()) out[chave] = ordenar(o[chave])
    return out
  }
  return value
}
