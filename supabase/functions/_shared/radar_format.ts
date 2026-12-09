// Monta o HTML do Telegram uma vez por execução. Texto determinístico, sem modelo.
import {
  fontesDoItem,
  tituloPtDoItem,
  type RadarFonte,
  type RadarItem,
  type RadarLigacao,
  type RadarPayload,
  type RadarQuem,
} from './radar_payload.ts'
import {
  finsDeFrase,
  lintRadarPartes,
  lintRadarProsa,
  lintRadarTexto,
  RadarLintError,
  semControleDocumentado,
  sequenciasCapitalizadas,
  violacoesFeitas,
  violacoesIngles,
  violacoesInglesManchete,
  violacoesRotulo,
  type Violacao,
} from './radar_lint.ts'

export const PERGUNTA_PADRAO = 'Qual destes registros pede a próxima checagem na base?'

export class RadarVazioError extends Error {
  constructor() {
    super('radar_sem_itens')
    this.name = 'RadarVazioError'
  }
}

const ORCAMENTO = 3900
const RESERVA = 40
const TETO_UNIDADE = ORCAMENTO - RESERVA
const ORDEM_GRAU = { documentado: 0, indicado: 1, hipotese: 2 } as const
const TIPOS_CONTROLE = new Set(['controle_acionario', 'controle_societario', 'participacao_majoritaria'])

export interface RadarMensagem {
  partes: string[]
  avisos: string[]
  descartes: string[]
}

interface OpcoesCorte {
  fontes: number
  lig: number
  hip: number
}

interface FonteNum {
  n: number
  url: string
  titulo: string
  editor: string
  itemId: string
}

class Numerador {
  private mapa = new Map<string, FonteNum>()
  usar(f: RadarFonte, itemId: string): number {
    const ja = this.mapa.get(f.url)
    if (ja) return ja.n
    const n = this.mapa.size + 1
    this.mapa.set(f.url, { n, url: f.url, titulo: f.titulo, editor: f.editor, itemId })
    return n
  }
  lista(): FonteNum[] {
    return [...this.mapa.values()].sort((a, b) => a.n - b.n)
  }
}

export function diaCuiaba(agora: Date): string {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Cuiaba',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(agora)
  const pegar = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === tipo)?.value ?? ''
  return `${pegar('year')}-${pegar('month')}-${pegar('day')}`
}

export function dataExtensoPt(dia: string): string {
  const [ano, mes, d] = dia.split('-').map(Number)
  const dt = new Date(Date.UTC(ano, mes - 1, d, 16, 0, 0))
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Cuiaba',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt)
}

function horaCuiaba(iso: string): string {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Cuiaba',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  const h = (partes.find((p) => p.type === 'hour')?.value ?? '00').padStart(2, '0')
  const m = (partes.find((p) => p.type === 'minute')?.value ?? '00').padStart(2, '0')
  return `${h}:${m}`
}

function dataItemPt(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10)
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Cuiaba',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dt)
}

function dataDiaMes(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10)
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Cuiaba',
    day: 'numeric',
    month: 'long',
  }).format(dt)
}

/** Tira parênteses e EIN para a tese. O nome completo continua no corpus. */
export function nomeCurto(nome: string): string {
  return nome
    .replace(/\s*\([^)]*\)/g, ' ')
    .replace(/\bEIN\b\s*[\d-]*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function comCurtos(nomes: string[]): string[] {
  const base = [...new Set(nomes.map((n) => n.trim()).filter((n) => n.length >= 3))]
  const extras: string[] = []
  for (const nome of base) {
    const curto = nomeCurto(nome)
    if (curto.length >= 3 && curto !== nome && !base.includes(curto) && !extras.includes(curto)) extras.push(curto)
  }
  return [...base, ...extras]
}

function semSufixoNome(titulo: string, nome: string): string {
  const n = nome.trim()
  let t = titulo.trim()
  if (!n || !t) return t
  for (const sep of [' — ', ' – ', ' - ']) {
    const fim = sep + n
    if (t.toLowerCase().endsWith(fim.toLowerCase())) {
      t = t.slice(0, t.length - fim.length).trim()
      break
    }
  }
  return t
}

function terminaComNome(titulo: string, nome: string): boolean {
  const n = nome.trim()
  const t = titulo.trim()
  if (n.length < 2 || !t) return false
  if (t.toLowerCase() === n.toLowerCase()) return true
  if (!t.toLowerCase().endsWith(n.toLowerCase())) return false
  const antes = t.slice(0, t.length - n.length)
  return /[\s—–\-]$/.test(antes)
}

function comPonto(texto: string): string {
  const t = texto.trim()
  if (!t) return t
  if (/\.+$/u.test(t)) return t.replace(/\.+$/u, '.')
  if (/[!?…]$/u.test(t)) return t
  return `${t}.`
}

function tituloExibido(item: RadarItem): string {
  return semSufixoNome(prepararTituloFonte(tituloPtDoItem(item)), item.veiculo)
}

function esc(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function escHref(s: string): string {
  return esc(s).replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function juntar(partes: string[]): string {
  if (partes.length <= 1) return partes[0] ?? ''
  if (partes.length === 2) return `${partes[0]} e ${partes[1]}`
  return `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`
}

function comparar(a: RadarLigacao, b: RadarLigacao): number {
  return ORDEM_GRAU[a.grau] - ORDEM_GRAU[b.grau]
    || b.peso - a.peso
    || (a.de < b.de ? -1 : a.de > b.de ? 1 : 0)
    || (a.para < b.para ? -1 : a.para > b.para ? 1 : 0)
}

function codigos(vs: Violacao[]): string {
  const unicos: string[] = []
  for (const v of vs) {
    const c = `${v.regra}:${v.codigo}`
    if (!unicos.includes(c)) unicos.push(c)
  }
  return unicos.join(',')
}

function regras(vs: Violacao[]): string {
  const unicos: string[] = []
  for (const v of vs) if (!unicos.includes(v.regra)) unicos.push(v.regra)
  return unicos.join(',')
}

function comMarca(frase: string, marca = '[1]'): string {
  const t = frase.trim()
  if (!t) return marca
  if (/\[\d{1,3}\]/.test(t)) return t
  const m = /^(.*?)([.!?…])$/u.exec(t)
  if (m) return `${m[1]} ${marca}${m[2]}`
  return `${t} ${marca}.`
}

function formaVelha(texto: string): boolean {
  return texto.includes('•') || /limite\s*:/i.test(texto)
}

/** Nomes próprios do payload que podem aparecer em inglês sem reprovar a frase. */
export function nomesPermitidosDoPayload(payload: RadarPayload): string[] {
  const nomes: string[] = []
  for (const item of payload.itens) {
    nomes.push(item.veiculo)
    for (const q of item.quem) nomes.push(q.nome)
    for (const lig of [...item.ligacoes, ...item.hipoteses]) {
      nomes.push(lig.de, lig.para)
      for (const f of lig.fontes) if (f.editor) nomes.push(f.editor)
    }
    for (const f of fontesDoItem(item)) if (f.editor) nomes.push(f.editor)
  }
  return comCurtos(nomes)
}

function nomesDeEntidades(item: RadarItem): string[] {
  const nomes = [item.veiculo]
  for (const q of item.quem) nomes.push(q.nome)
  for (const lig of [...item.ligacoes, ...item.hipoteses]) {
    nomes.push(lig.de, lig.para)
    for (const f of lig.fontes) if (f.editor) nomes.push(f.editor)
  }
  for (const f of fontesDoItem(item)) if (f.editor) nomes.push(f.editor)
  return comCurtos(nomes)
}

export function nomesDoItem(item: RadarItem): string[] {
  const titulos = [tituloPtDoItem(item), ...fontesDoItem(item).map((f) => f.titulo)].join('\n')
  return comCurtos([...nomesDeEntidades(item), ...sequenciasCapitalizadas(titulos)])
}

export function corpusDoItem(item: RadarItem): string {
  return [
    tituloPtDoItem(item),
    item.titulo,
    item.veiculo,
    item.data,
    dataItemPt(item.data),
    ...item.quem.flatMap((q) => [q.nome, String(q.n_relacoes)]),
    ...[...item.ligacoes, ...item.hipoteses].flatMap((l) => [l.de, l.para, l.afirmacao, l.limite, l.periodo]),
    ...fontesDoItem(item).flatMap((f) => [f.titulo, f.editor]),
  ].join('\n')
}

function indicesDe(ligs: RadarLigacao[], fontes: RadarFonte[]): number[] {
  const set = new Set<number>()
  for (const lig of ligs) {
    for (const f of lig.fontes) {
      const i = fontes.findIndex((x) => x.url === f.url)
      if (i >= 0) set.add(i + 1)
    }
  }
  return [...set]
}

function tituloRuim(titulo: string, nomes: string[] = []): boolean {
  return lintRadarTexto(titulo).length > 0
    || violacoesInglesManchete(titulo, nomes).length > 0
    || violacoesRotulo(titulo).length > 0
}

/** Vírgula antes de dígito ganha espaço; «Bylaws» vira «Estatuto» na linha de fonte. */
export function prepararTituloFonte(titulo: string): string {
  return titulo.replace(/\bBylaws\b/gi, 'Estatuto').replace(/,(?=\d)/g, ', ')
}

function documentosDoItem(item: RadarItem): string[] {
  const docs: string[] = []
  for (const f of fontesDoItem(item)) docs.push(f.titulo)
  for (const lig of [...item.ligacoes, ...item.hipoteses]) {
    for (const f of lig.fontes) docs.push(f.titulo)
  }
  return [...new Set(docs.map((t) => t.trim()).filter((t) => t.length >= 3))]
}

/** Nomes e títulos de documento que o lint final pode mascarar. */
export function contextoDaMensagem(payload: RadarPayload): { nomesPermitidos: string[]; documentosPermitidos: string[] } {
  return {
    nomesPermitidos: nomesPermitidosDoPayload(payload),
    documentosPermitidos: [...new Set(payload.itens.flatMap(documentosDoItem))],
  }
}

function afirmacaoCompleta(texto: string): boolean {
  const t = texto.trim().replace(/\s+/g, ' ')
  if (t.length < 80) return false
  if (/(?:^|[^\p{L}\p{N}_])(?:é|são|está|estão|foi|era|eram|será|tem|têm|tinha|havia|houve|há|teria|teriam|seria|seriam|poderia|segue|registra|descreve|define|inclui|declara|sustenta|preside|identifica|anuncia|anunciou|informa|informou|afirma|afirmou|ocupou|assinou|publicou|aprovou|recebeu|começa|começou|trocaram|lista|consta|aparece|indica|mostra|aponta|cita|estabelece|determina|confirma|relata|diz|deixou|deixaria|passariam|realizaria|alcançou|escreveu|manteve|encerrou|nomeia|conclui|concluiu|vendeu|comprou|financiou|doou|pagou|acordou)(?:$|[^\p{L}\p{N}_])/iu.test(t)) {
    return true
  }
  return /(?:^|[^\p{L}\p{N}_])\p{L}{3,}(?:ou|ei|aram|eram|iram|ando|endo|indo|ava|iam)(?:$|[^\p{L}\p{N}_])/u.test(t)
}

function ligacaoRuim(lig: RadarLigacao, nomes: string[], docs: string[]): Violacao[] {
  const afirmacao = lig.afirmacao.trim()
  if (!afirmacao || lig.fontes.length === 0) {
    return [{ regra: 'R4', codigo: 'vazia', trecho: lig.para.slice(0, 40) }]
  }
  const permitir = lig.grau === 'documentado' && TIPOS_CONTROLE.has(lig.tipo)
  let bruto = `${comMarca(afirmacao)} ${lig.limite.trim()}`
  if (permitir) bruto = semControleDocumentado(bruto)
  const vs = [
    ...lintRadarTexto(bruto),
    ...violacoesIngles(bruto, nomes, docs),
    ...violacoesRotulo(bruto),
    ...violacoesFeitas(bruto),
  ]
  if (formaVelha(bruto)) vs.push({ regra: 'R6', codigo: 'rotulo', trecho: 'formato antigo' })
  return vs
}

function filtrarLigacoes(item: RadarItem, op: OpcoesCorte, nomes: string[], docs: string[], descartes: string[]): RadarLigacao[] {
  const saida: RadarLigacao[] = []
  const usados = new Set<string>()
  let nLig = 0
  let nHip = 0
  for (const lig of [...item.ligacoes, ...item.hipoteses].sort(comparar)) {
    const hip = lig.grau === 'hipotese'
    if (hip ? nHip >= op.hip : nLig >= op.lig) continue
    if (usados.has(lig.para)) continue
    const fontes = lig.fontes.slice(0, op.fontes)
    const candidata = { ...lig, fontes }
    const vs = ligacaoRuim(candidata, nomes, docs)
    if (vs.length) {
      descartes.push(`item ${item.id}: ligação descartada (${codigos(vs)})`)
      continue
    }
    if (!afirmacaoCompleta(lig.afirmacao) || !lig.de.trim() || !lig.para.trim()) continue
    const previa = fraseLigacao(candidata, [1])
    const vsFrase = fraseRuim(previa, candidata, nomes, docs)
    if (vsFrase.length) {
      descartes.push(`item ${item.id}: ligação descartada (${codigos(vsFrase)})`)
      continue
    }
    usados.add(lig.para)
    saida.push(candidata)
    if (hip) nHip++
    else nLig++
  }
  return saida
}

function quemElegivel(item: RadarItem, avisos: string[]): RadarQuem[] {
  const saida: RadarQuem[] = []
  for (const q of item.quem) {
    if (q.tipo === 'familia') {
      avisos.push(`item ${item.id}: entidade de tipo familia omitida`)
      continue
    }
    if (lintRadarTexto(q.nome).length) {
      avisos.push(`item ${item.id}: nome omitido pelo filtro editorial`)
      continue
    }
    saida.push(q)
  }
  return saida
}

function indiceItem(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h + id.charCodeAt(i)) >>> 0
  return h
}

function fraseBase(itemId: string, quem: RadarQuem[]): string {
  const i = indiceItem(itemId)
  if (quem.length === 0) {
    const vazias = [
      'A base não tem entidade elegível neste item, e nenhum registro ligado ao fato de hoje.',
      'Neste item a base não tem entidade elegível, nem registro ligado ao fato de hoje.',
    ]
    return vazias[i % vazias.length]
  }
  const nomes = juntar(quem.map((q) => nomeCurto(q.nome) || q.nome))
  const modelos = [
    `A base tem registros de ${nomes}, mas nenhum ligado ao fato de hoje.`,
    `A base guarda registros de ${nomes}, nenhum deles ligado ao fato de hoje.`,
    `Há registros de ${nomes} na base, e nenhum se liga ao fato de hoje.`,
    `Os registros da base incluem ${nomes}, sem ligação com o fato de hoje.`,
  ]
  return modelos[i % modelos.length]
}

function comCitacao(frase: string, nums: number[]): string {
  return comMarca(frase, nums.map((n) => `[${n}]`).join(''))
}

function nucleoLigacao(lig: RadarLigacao): string {
  const de = lig.de.trim()
  const para = lig.para.trim()
  const corpo = lig.afirmacao.trim()
  if (!de || !para) return corpo
  return `${de} e ${para}: ${corpo}`
}

function fraseRuim(frase: string, lig: RadarLigacao, nomes: string[], docs: string[]): Violacao[] {
  const permitir = lig.grau === 'documentado' && TIPOS_CONTROLE.has(lig.tipo)
  const bruto = permitir ? semControleDocumentado(frase) : frase
  const vs = [
    ...lintRadarTexto(bruto),
    ...violacoesIngles(bruto, nomes, docs),
    ...violacoesRotulo(bruto),
    ...violacoesFeitas(bruto),
  ]
  if (formaVelha(bruto)) vs.push({ regra: 'R6', codigo: 'rotulo', trecho: 'formato antigo' })
  return vs
}

function fraseLigacao(lig: RadarLigacao, nums: number[]): string {
  const nucleo = nucleoLigacao(lig)
  if (lig.grau === 'hipotese') {
    const corpo = nucleo.replace(/[.!?…]+$/u, '')
    return comCitacao(`A hipótese, não comprovada, é que ${corpo}`, nums)
  }
  const citada = comCitacao(nucleo, nums)
  if (lig.grau !== 'indicado') return citada
  const editor = lig.fontes[0]?.editor.trim() ?? ''
  const norm = citada.toLowerCase()
  if (editor && norm.includes('segundo') && norm.includes(editor.toLowerCase())) return citada
  if (!editor) return `Segundo a fonte, ${citada}`
  return `Segundo ${editor}, ${citada}`
}

function abertura(item: RadarItem, _omitido: boolean, n: number): string {
  const data = dataDiaMes(item.data)
  return `${item.veiculo} publicou um registro em ${data} [${n}].`
}

function contingencia(
  item: RadarItem,
  omitido: boolean,
  quem: RadarQuem[],
  op: OpcoesCorte,
  num: Numerador,
  descartes: string[],
  nomes: string[],
  docs: string[],
): string {
  const artigo = fontesDoItem(item)[0] ?? {
    titulo: tituloPtDoItem(item),
    editor: item.veiculo,
    url: item.link,
  }
  const nArtigo = num.usar(artigo, item.id)
  const frases = [abertura(item, omitido, nArtigo), fraseBase(item.id, quem)]
  for (const lig of filtrarLigacoes(item, op, nomes, docs, descartes)) {
    const nums = lig.fontes.map((f) => num.usar(f, item.id))
    frases.push(fraseLigacao(lig, nums))
  }
  return frases.join(' ')
}

export function avaliarRedacao(item: RadarItem, nomes: string[]): Violacao[] {
  const prosa = item.redacao ?? ''
  const fontes = fontesDoItem(item)
  const vs = lintRadarProsa(prosa, {
    nomesPermitidos: nomes,
    corpus: corpusDoItem(item),
    nFontes: fontes.length,
    hipoteses: item.hipoteses.map((h) => indicesDe([h], fontes)),
    indicados: item.ligacoes.filter((l) => l.grau === 'indicado').map((l) => ({
      editor: l.fontes[0]?.editor ?? '',
      indices: indicesDe([l], fontes),
    })),
    controlePermitido: item.ligacoes.some((l) => l.grau === 'documentado' && TIPOS_CONTROLE.has(l.tipo)),
    documentosPermitidos: documentosDoItem(item),
  })
  if (formaVelha(prosa)) vs.push({ regra: 'R6', codigo: 'rotulo', trecho: 'formato antigo' })
  return vs
}

function remap(prosa: string, fontes: RadarFonte[], num: Numerador, itemId: string): string {
  return prosa.replace(/\[(\d{1,3})\]/g, (m, d: string) => {
    const f = fontes[Number(d) - 1]
    if (!f) return m
    return `[${num.usar(f, itemId)}]`
  })
}

function listaTese(nomes: string[], resto: number): string {
  if (resto <= 0) return juntar(nomes)
  if (nomes.length === 0) return `outros ${resto}`
  return `${nomes.join(', ')} e outros ${resto}`
}

function tesePadrao(nomes: string[]): string {
  const curtos = nomes.map(nomeCurto).filter((n) => n.length > 0)
  if (curtos.length === 0) return 'Hoje o noticiário não toca nome que a base já mapeia.'
  const mostrados = curtos.slice(0, 4)
  const resto = curtos.length - mostrados.length
  const palavra = curtos.length === 1 ? 'nome' : 'nomes'
  return `Hoje o noticiário toca ${curtos.length} ${palavra} que a base já mapeia: ${listaTese(mostrados, resto)}.`
}

function chavesConcretas(texto: string): Set<string> {
  const set = new Set<string>()
  for (const m of texto.matchAll(/\d{2,}/g)) set.add(m[0])
  for (const m of texto.matchAll(/\p{Lu}[\p{L}\p{M}'’-]{2,}/gu)) {
    set.add(m[0].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase())
  }
  return set
}

function fatosConcretos(texto: string, corpus: string): number {
  const base = chavesConcretas(corpus)
  const vistos = new Set<string>()
  for (const m of texto.matchAll(/\d{2,}/g)) if (base.has(m[0])) vistos.add(m[0])
  for (const m of texto.matchAll(/\p{Lu}[\p{L}\p{M}'’-]{2,}/gu)) {
    const chave = m[0].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    if (base.has(chave)) vistos.add(chave)
  }
  return vistos.size
}

/** Tese de 1–2 frases com ≥2 fatos do dia; pergunta específica terminada em ?. */
export function violacoesDoDia(
  tese: string,
  pergunta: string,
  nomes: string[],
  docs: string[],
  titulos: string[] = [],
): Violacao[] {
  const vs: Violacao[] = []
  const corpus = [...nomes, ...docs, ...titulos].join('\n')
  const nomesDia = [...nomes, ...sequenciasCapitalizadas(corpus)]
  for (const texto of [tese, pergunta]) {
    if (/\[\d{1,3}\]/.test(texto)) vs.push({ regra: 'R4', codigo: 'citacao', trecho: '[n]' })
    vs.push(...lintRadarTexto(texto))
    vs.push(...violacoesIngles(texto, nomesDia, docs))
    vs.push(...violacoesRotulo(texto))
    vs.push(...violacoesFeitas(texto))
  }
  const perguntaLimpa = pergunta.trim()
  if (!perguntaLimpa.endsWith('?') || (perguntaLimpa.match(/\?/g) ?? []).length !== 1) {
    vs.push({ regra: 'R4', codigo: 'pergunta', trecho: 'sem ?' })
  } else if (/[.!…]/.test(perguntaLimpa.slice(0, -1)) || fatosConcretos(perguntaLimpa, corpus) < 1) {
    vs.push({ regra: 'R4', codigo: 'especifica', trecho: 'especifica' })
  }
  const frases = finsDeFrase(tese).length
  if (frases < 1 || frases > 2) vs.push({ regra: 'R4', codigo: 'tese', trecho: 'frases' })
  if (fatosConcretos(tese, corpus) < 2) vs.push({ regra: 'R4', codigo: 'fato', trecho: 'fato' })
  return vs
}

function fechoDoDia(
  payload: RadarPayload,
  nomesTese: string[],
  nomes: string[],
  docs: string[],
  titulos: string[],
  avisos: string[],
): { tese: string; pergunta: string } {
  const tese = tesePadrao(nomesTese)
  const pergunta = PERGUNTA_PADRAO
  const rd = payload.redacao_dia
  if (!rd) {
    avisos.push('redacao_dia: ausente')
    return { tese, pergunta }
  }
  const vs = violacoesDoDia(rd.tese, rd.pergunta, nomes, docs, titulos)
  if (vs.length) {
    avisos.push(`redacao_dia: prosa_reprovada:${regras(vs)}`)
    return { tese, pergunta }
  }
  return { tese: rd.tese.trim(), pergunta: rd.pergunta.trim() }
}

function linhaTitulo(numero: number, item: RadarItem, omitido: boolean, quem: RadarQuem[]): string {
  if (!omitido) return `<b>${numero}. ${esc(tituloExibido(item))}</b>`
  const nomes = quem.map((q) => nomeCurto(q.nome) || q.nome).join(', ') || 'entidades citadas na base'
  return `<b>${numero}.</b> ${esc(item.veiculo)} publicou matéria sobre ${esc(nomes)} (título omitido pelo filtro editorial).`
}

function rotuloFonte(f: FonteNum, item: RadarItem | undefined): { texto: string; omitido: boolean } {
  const veiculo = item?.veiculo.trim() ?? ''
  const editor = f.editor.trim()
  const noticia = !!item && f.url === item.link
  const bruto = prepararTituloFonte(f.titulo.trim())
  const titulo = semSufixoNome(semSufixoNome(bruto, veiculo), editor)
  const pendente = item?.titulo_pt_pendente === true && noticia
  const nomesEntidade = item ? nomesDeEntidades(item) : []
  // Manchete ignora caixa alta. Na fonte, inglês residual capitalizado (Decision Notice) sai,
  // sem tratar a própria sequência do título como nome permitido.
  const ruim = pendente || titulo.length === 0
    || tituloRuim(bruto, item ? nomesDoItem(item) : [])
    || violacoesIngles(bruto, nomesEntidade).length > 0
  if (!ruim) {
    if (editor && !terminaComNome(titulo, editor)) return { texto: `${titulo} — ${editor}`, omitido: false }
    return { texto: titulo, omitido: false }
  }
  if (noticia) {
    if (veiculo && lintRadarTexto(veiculo).length === 0) return { texto: `matéria de ${veiculo}`, omitido: true }
    return { texto: 'matéria registrada', omitido: true }
  }
  if (editor && lintRadarTexto(editor).length === 0) return { texto: `documento de ${editor}`, omitido: true }
  return { texto: 'documento registrado', omitido: true }
}

interface Escolha {
  item: RadarItem
  omitido: boolean
  quem: RadarQuem[]
  prosa: string | null
  reprovada: Violacao[]
}

function escolher(payload: RadarPayload, avisos: string[]): Escolha[] {
  const versao2 = payload.versao === 2
  const saida: Escolha[] = []
  for (const item of payload.itens) {
    const nomesItem = nomesDoItem(item)
    const texto = item.redacao?.trim() ?? ''
    let prosa: string | null = null
    let reprovada: Violacao[] = []
    if (texto) {
      reprovada = avaliarRedacao(item, nomesItem)
      if (reprovada.length === 0) prosa = item.redacao ?? null
    }
    if (versao2 && !prosa) {
      avisos.push(`item_sem_prosa:${item.id}`)
      continue
    }
    const quem = quemElegivel(item, avisos)
    const preparado = prepararTituloFonte(tituloPtDoItem(item))
    const omitido = item.titulo_pt_pendente === true || tituloRuim(preparado, nomesItem)
    if (omitido) avisos.push(`item ${item.id}: título omitido pelo filtro editorial`)
    saida.push({ item, omitido, quem, prosa, reprovada })
  }
  return saida
}

function montar(payload: RadarPayload, op: OpcoesCorte): {
  ok: boolean
  unidades: string[]
  avisos: string[]
  descartes: string[]
  nomes: string[]
  docs: string[]
} {
  const avisos: string[] = []
  const descartes: string[] = []
  const escolhas = escolher(payload, avisos)
  if (escolhas.length === 0) throw new RadarVazioError()
  const restante: RadarPayload = { ...payload, itens: escolhas.map((escolha) => escolha.item) }
  const ctx = contextoDaMensagem(restante)
  const nomes = ctx.nomesPermitidos
  const docs = ctx.documentosPermitidos
  const titulos = restante.itens.map((item) => tituloPtDoItem(item))
  const nomesTese: string[] = []
  const vistos = new Set<string>()
  for (const escolha of escolhas) {
    for (const q of escolha.quem) {
      if (vistos.has(q.nome)) continue
      vistos.add(q.nome)
      nomesTese.push(q.nome)
    }
  }
  const fecho = fechoDoDia(restante, nomesTese, nomes, docs, titulos, avisos)
  const num = new Numerador()
  const blocos: string[] = []
  escolhas.forEach((escolha, i) => {
    const item = escolha.item
    const nomesItem = nomesDoItem(item)
    const docsItem = documentosDoItem(item)
    let prosa: string
    if (escolha.prosa) prosa = remap(escolha.prosa, fontesDoItem(item), num, item.id)
    else {
      if (escolha.reprovada.length) avisos.push(`item ${item.id}: prosa_reprovada:${regras(escolha.reprovada)}`)
      prosa = contingencia(item, escolha.omitido, escolha.quem, op, num, descartes, nomesItem, docsItem)
    }
    blocos.push(`${linhaTitulo(i + 1, item, escolha.omitido, escolha.quem)}\n${esc(prosa)}`)
  })
  const unidades = [
    ['<b>Radar diário · Códigos do Poder</b>', dataExtensoPt(payload.dia), '', esc(fecho.tese)].join('\n'),
    ...blocos,
    esc(fecho.pergunta),
  ]
  const fontes = num.lista()
  const itemDe = new Map(restante.itens.map((item) => [item.id, item]))
  fontes.forEach((f, i) => {
    const rot = rotuloFonte(f, itemDe.get(f.itemId))
    if (rot.omitido) avisos.push(`item ${f.itemId}: titulo_fonte_omitido`)
    const linha = `[${f.n}] ${esc(comPonto(rot.texto))} <a href="${escHref(f.url)}">fonte</a>`
    unidades.push(i === 0 ? `<b>Fontes</b>\n${linha}` : linha)
  })
  unidades.push(`Gerado às ${horaCuiaba(payload.gerado_em)} (Cuiabá). Para cancelar: /radar_off`)
  return { ok: unidades.every((u) => u.length <= TETO_UNIDADE), unidades, avisos, descartes, nomes, docs }
}

function embalar(unidades: string[]): string[] {
  const sep = '\n\n'
  const pack = (teto: number) => {
    const bins: string[] = []
    let cur = ''
    for (const u of unidades) {
      if (u.length > teto) throw new Error('formato_impossivel')
      const prox = cur ? `${cur}${sep}${u}` : u
      if (cur && prox.length > teto) {
        bins.push(cur)
        cur = u
      } else cur = prox
    }
    if (cur) bins.push(cur)
    return bins
  }
  const uma = pack(ORCAMENTO)
  if (uma.length <= 1) return uma
  const multi = pack(TETO_UNIDADE)
  const n = multi.length
  return multi.map((b, i) => `<i>Radar · parte ${i + 1}/${n}</i>\n${b}`)
}

function encolher(op: OpcoesCorte): OpcoesCorte | null {
  if (op.fontes > 1) return { ...op, fontes: 1 }
  if (op.hip > 0) return { ...op, hip: 0 }
  if (op.lig > 1) return { ...op, lig: 1 }
  if (op.lig > 0) return { ...op, lig: 0 }
  return null
}

export function buildRadarMessages(payload: RadarPayload, _opcoes?: { agora?: Date }): RadarMensagem {
  let op: OpcoesCorte = { fontes: 3, lig: 2, hip: 1 }
  for (let volta = 0; volta < 8; volta++) {
    const montado = montar(payload, op)
    if (montado.ok) {
      const partes = embalar(montado.unidades)
      if (partes.length <= 6 && partes.every((p) => p.length <= 4096)) {
        const violacoes = lintRadarPartes(partes, { nomesPermitidos: montado.nomes, documentosPermitidos: montado.docs })
        if (violacoes.length) throw new RadarLintError(violacoes)
        return { partes: partes, avisos: montado.avisos, descartes: montado.descartes }
      }
    }
    const prox = encolher(op)
    if (!prox) break
    op = prox
  }
  throw new Error('formato_impossivel')
}
