// Payload compacto do Radar, versão 1. Validação estrita: o que não cabe no schema não segue.
export interface RadarFonte {
  titulo: string
  editor: string
  url: string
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
}

export interface RadarPayload {
  versao: 1
  dia: string
  gerado_em: string
  base: { entidades: number; relacoes: number; fontes: number }
  n_noticias: number
  itens: RadarItem[]
}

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

function fonte(v: unknown): RadarFonte | null {
  const o = obj(v)
  if (!o) return null
  const titulo = texto(o.titulo)
  const editor = o.editor === undefined || o.editor === null ? '' : texto(o.editor)
  const url = urlOk(o.url)
  if (titulo === null || editor === null || url === null || titulo.length === 0) return null
  return { titulo, editor, url }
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
  return { id, titulo, veiculo, data, link, tambem, quem, ligacoes, hipoteses }
}

/** Devolve só os campos conhecidos, ou null se a forma não fecha. */
export function validateRadarPayload(input: unknown): RadarPayload | null {
  const o = obj(input)
  if (!o || o.versao !== 1) return null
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
  return {
    versao: 1,
    dia,
    gerado_em: gerado,
    base: { entidades, relacoes, fontes },
    n_noticias: nNoticias,
    itens,
  }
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
