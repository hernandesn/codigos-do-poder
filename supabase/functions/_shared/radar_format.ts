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
  sentencas,
  lintRadarPartes,
  lintRadarProsa,
  lintRadarTexto,
  RadarLintError,
  semControleDocumentado,
  nomesPropriosR5,
  violacoesFeitas,
  violacoesIngles,
  violacoesInglesManchete,
  violacoesRotulo,
  type Violacao,
} from './radar_lint.ts'

export const PERGUNTA_PADRAO = 'Que documento de fonte primária confirmaria a ligação destes registros com os fatos do dia?'
export const FRASE_REGISTROS = 'Nenhuma das ligações acima indica, por si só, relação com os fatos do dia; são registros anteriores da base para verificar.'

const TIPO_ROTULO: Record<string, string> = {
  cargo: 'Cargo',
  cargo_decisorio: 'Cargo',
  cargo_profissional: 'Cargo',
  doacao: 'Doação',
  financiamento: 'Financiamento',
  sucessao: 'Sucessão',
  programa: 'Programa',
  subordinacao: 'Subordinação',
  embaixador: 'Embaixada',
  parte_de: 'Vínculo',
  governanca: 'Governança',
  organizacao_de_evento: 'Evento',
  autoridade_decisora: 'Decisão',
  transacao_indenizatoria: 'Acordo',
}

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
  const titulos = [tituloPtDoItem(item), ...fontesDoItem(item).map((f) => f.titulo)]
  return comCurtos(nomesPropriosR5(nomesDeEntidades(item), titulos))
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
  const nomesR5 = nomesPropriosR5(nomes, [titulo])
  return lintRadarTexto(titulo).length > 0
    || violacoesInglesManchete(titulo, nomesR5).length > 0
    || violacoesIngles(titulo, nomesR5).length > 0
    || violacoesRotulo(titulo).length > 0
}

/**
 * Limpa título de fonte. Espaço depois de vírgula só antes de letra.
 * «2, 7» volta a «2,7»; «2023, 30» permanece.
 */
export function prepararTituloFonte(titulo: string): string {
  let t = titulo
  t = t.replace(/\bBylaws\b/gi, 'Estatuto')
  t = t.replace(/\bForm\s+990-PF\b/gi, 'Formulário 990-PF')
  t = t.replace(/\bForm\s+990\b/gi, 'Formulário 990')
  t = t.replace(/\bProxy Statement\b/gi, 'Declaração de procuração')
  t = t.replace(/\bFAQs\b/g, 'Perguntas frequentes')
  t = t.replace(/\bFAQ\b/g, 'Perguntas frequentes')
  t = t.replace(/\s*\(Decision Notice\)/gi, '')
  t = t.replace(/\bDecision Notice\b/gi, 'Notificação de decisão')
  t = t.replace(/\bBoard of Trustees\b/gi, 'Conselho de curadores')
  t = t.replace(/\bBoard of Directors\b/gi, 'Conselho de administração')
  t = t.replace(/\bano fiscal\b/gi, 'exercício')
  t = t.replace(/\b(\d+)\.(\d+)\s+billions?\b/gi, '$1,$2 bilhões')
  t = t.replace(/\b(\d+)\.(\d+)\s+millions?\b/gi, '$1,$2 milhões')
  t = t.replace(/(\d),\s+(\d)(?!\d)/g, '$1,$2')
  t = t.replace(/,(?=\p{L})/gu, ', ')
  return t.replace(/[ \t]{2,}/g, ' ').trim()
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Frase-feita que só repete «a base tem registros e nenhum liga ao fato de hoje». */
export function fraseFeitaBase(frase: string): boolean {
  const n = fold(frase).replace(/\s+/g, ' ')
  if (/nao tem/.test(n)) return false
  if (/contexto vem de registros anteriores/.test(n)) return true
  if (/registros anteriores e nenhum/.test(n)) return true
  if (/registros anteriores e nao liga/.test(n)) return true
  if (/nenhum deles se liga/.test(n)) return true
  if (/nenhuma liga essa entidade/.test(n)) return true
  if (/nenhum ligado ao fato/.test(n) || /nenhuma ligada ao fato/.test(n)) return true
  if (/nenhum se liga ao fato/.test(n) || /nao se liga ao fato/.test(n)) return true
  if (/sem ligacao com o fato/.test(n)) return true
  const fato = /fato (de hoje|do dia|deste dia)/.test(n)
    || /materia do dia/.test(n)
    || /fato noticiado hoje/.test(n)
  if (!fato) return false
  const desliga = /nenhum/.test(n) || /nao liga/.test(n) || /nao se liga/.test(n) || /sem ligacao/.test(n)
  if (!desliga) return false
  return /a base\b/.test(n)
    || /registros da base/.test(n)
    || /ha registros de/.test(n)
    || /registros anteriores/.test(n)
    || /relacoes registradas/.test(n)
    || /relacoes anteriores/.test(n)
}

/** Tira a frase-feita de cada item. Conserva «a base não tem o registro …». */
export function semFraseBase(prosa: string): string {
  const paras = prosa.replace(/\r\n/g, '\n').split(/\n\s*\n/)
  const saida: string[] = []
  for (const para of paras) {
    const kept = sentencas(para).map((f) => f.trim()).filter((f) => f && !fraseFeitaBase(f))
    const texto = kept.join(' ').trim()
    if (texto) saida.push(texto)
  }
  return saida.join('\n\n')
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
  if (quem.length > 0) return ''
  const i = indiceItem(itemId)
  const vazias = [
    'A base não tem entidade elegível neste item.',
    'Neste item a base não tem entidade elegível.',
  ]
  return vazias[i % vazias.length]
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
  const base = fraseBase(item.id, quem)
  const frases = [abertura(item, omitido, nArtigo)]
  if (base) frases.push(base)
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

function corpusDoDia(nomes: string[], docs: string[], titulos: string[]): { corpus: string; nomesDia: string[] } {
  const corpus = [...nomes, ...docs, ...titulos].join('\n')
  return { corpus, nomesDia: nomesPropriosR5(nomes, [corpus]) }
}

function violacoesDeTrecho(texto: string, nomesDia: string[], docs: string[]): Violacao[] {
  const vs: Violacao[] = []
  if (/\[\d{1,3}\]/.test(texto)) vs.push({ regra: 'R4', codigo: 'citacao', trecho: '[n]' })
  vs.push(...lintRadarTexto(texto))
  vs.push(...violacoesIngles(texto, nomesDia, docs))
  vs.push(...violacoesRotulo(texto))
  vs.push(...violacoesFeitas(texto))
  return vs
}

/** «Por que X rejeita/nega/diz…?» não investiga: só pede a reação de uma parte. */
export function perguntaReacao(pergunta: string): boolean {
  const n = fold(pergunta)
  return /^\s*por que\b/.test(n)
    && /\b(rejeita|rejeitam|nega|negam|diz|disse|dizem|afirma|afirmou|afirmam|alega|alegam|declara|declarou|declaram)\b/.test(n)
}

function perguntaInvestigativa(pergunta: string, corpus: string): boolean {
  if (perguntaReacao(pergunta)) return false
  const n = fold(pergunta)
  const fatos = fatosConcretos(pergunta, corpus)
  const doc = /\b(documento|formulari|ata|oficio|contrato|fonte primaria)\b/.test(n)
  return fatos >= 2 || (doc && fatos >= 1)
}

function violacoesDaTese(tese: string, nomes: string[], docs: string[], titulos: string[]): Violacao[] {
  const { corpus, nomesDia } = corpusDoDia(nomes, docs, titulos)
  const vs = violacoesDeTrecho(tese, nomesDia, docs)
  const frases = finsDeFrase(tese).length
  if (frases < 1 || frases > 2) vs.push({ regra: 'R4', codigo: 'tese', trecho: 'frases' })
  if (fatosConcretos(tese, corpus) < 2) vs.push({ regra: 'R4', codigo: 'fato', trecho: 'fato' })
  return vs
}

function violacoesDaPergunta(pergunta: string, nomes: string[], docs: string[], titulos: string[]): Violacao[] {
  const { corpus, nomesDia } = corpusDoDia(nomes, docs, titulos)
  const vs = violacoesDeTrecho(pergunta, nomesDia, docs)
  const perguntaLimpa = pergunta.trim()
  if (!perguntaLimpa.endsWith('?') || (perguntaLimpa.match(/\?/g) ?? []).length !== 1) {
    vs.push({ regra: 'R4', codigo: 'pergunta', trecho: 'sem ?' })
  } else if (/[.!…]/.test(perguntaLimpa.slice(0, -1))) {
    vs.push({ regra: 'R4', codigo: 'especifica', trecho: 'especifica' })
  } else if (perguntaReacao(perguntaLimpa)) {
    vs.push({ regra: 'R4', codigo: 'reacao', trecho: 'reacao' })
  } else if (!perguntaInvestigativa(perguntaLimpa, corpus)) {
    vs.push({ regra: 'R4', codigo: 'especifica', trecho: 'especifica' })
  }
  return vs
}

/** Tese de 1–2 frases com ≥2 fatos do dia; pergunta investigativa terminada em ?. */
export function violacoesDoDia(
  tese: string,
  pergunta: string,
  nomes: string[],
  docs: string[],
  titulos: string[] = [],
): Violacao[] {
  return [
    ...violacoesDaTese(tese, nomes, docs, titulos),
    ...violacoesDaPergunta(pergunta, nomes, docs, titulos),
  ]
}

const ABERTURA_TESE = new Set(['hoje', 'ontem', 'nesta', 'neste', 'esta', 'este', 'essa', 'esse'])

/** Nomes e siglas já escritos na tese, na ordem em que aparecem. */
function rotulosDaTese(tese: string): string[] {
  const hits: { i: number; rot: string }[] = []
  const ocupado = new Set<number>()
  const reSeq = /\p{Lu}[\p{L}\p{M}'’-]{1,}(?:\s+\p{Lu}[\p{L}\p{M}'’-]{1,})+/gu
  for (const m of tese.matchAll(reSeq)) {
    const rot = m[0]
    if (ABERTURA_TESE.has(fold(rot))) continue
    hits.push({ i: m.index ?? 0, rot })
    for (let i = m.index ?? 0; i < (m.index ?? 0) + rot.length; i++) ocupado.add(i)
  }
  for (const m of tese.matchAll(/\b\p{Lu}[\p{L}\p{M}'’-]{2,}\b/gu)) {
    if (ocupado.has(m.index ?? 0)) continue
    if (ABERTURA_TESE.has(fold(m[0]))) continue
    hits.push({ i: m.index ?? 0, rot: m[0] })
  }
  hits.sort((a, b) => a.i - b.i)
  const saida: string[] = []
  for (const hit of hits) if (!saida.includes(hit.rot)) saida.push(hit.rot)
  return saida
}

function siglaDe(nome: string): string {
  const m = nome.match(/\(([A-Z]{2,8})\)/)
  if (!m || m[1] === 'EIN') return ''
  return m[1]
}

export function perguntaDeContingencia(nomes: string[], tese = ''): string {
  const rotulo = (nome: string) => siglaDe(nome) || nomeCurto(nome) || nome.trim()
  const naTese = nomes.filter((nome) => {
    const sigla = siglaDe(nome)
    const curto = nomeCurto(nome)
    return tese.includes(nome) || (sigla.length > 1 && tese.includes(sigla)) || (curto.length > 3 && tese.includes(curto))
  })
  const partes: string[] = []
  const acrescentar = (rot: string) => {
    if (rot.length < 2 || partes.length === 2) return
    const n = fold(rot)
    const repete = partes.some((p) => {
      const f = fold(p)
      return f === n || f.startsWith(`${n} `) || n.startsWith(`${f} `)
    })
    if (repete) return
    partes.push(rot)
  }
  for (const nome of naTese) acrescentar(rotulo(nome))
  for (const rot of rotulosDaTese(tese)) acrescentar(rot)
  for (const nome of nomes) {
    if (!naTese.includes(nome)) acrescentar(rotulo(nome))
  }
  if (partes.length >= 2) {
    return `Que documento de fonte primária confirmaria a ligação entre ${partes[0]} e ${partes[1]}?`
  }
  if (partes.length === 1) {
    return `Que documento de fonte primária confirmaria a ligação de ${partes[0]} com o fato do dia?`
  }
  return PERGUNTA_PADRAO
}

function citaExcluido(tese: string, excluidos: RadarItem[], incluidos: RadarItem[]): string | null {
  const blob = incluidos.map((item) => corpusDoItem(item)).join('\n')
  for (const item of excluidos) {
    for (const q of item.quem) {
      const nome = q.nome.trim()
      const curto = nomeCurto(nome)
      const sigla = siglaDe(nome)
      const cita = (nome.length >= 4 && tese.includes(nome))
        || (curto.length >= 4 && tese.includes(curto))
        || (sigla.length >= 3 && new RegExp(`\\b${sigla}\\b`).test(tese))
      if (!cita) continue
      const ja = blob.includes(nome)
        || (curto.length >= 4 && blob.includes(curto))
        || (sigla.length >= 3 && blob.includes(sigla))
      if (!ja) return item.id
    }
  }
  return null
}

function fechoDoDia(
  payload: RadarPayload,
  nomesTese: string[],
  nomes: string[],
  docs: string[],
  titulos: string[],
  avisos: string[],
  excluidos: RadarItem[],
  incluidos: RadarItem[],
): { tese: string; pergunta: string } {
  const teseFb = tesePadrao(nomesTese)
  const rd = payload.redacao_dia
  if (!rd) {
    avisos.push('redacao_dia: ausente')
    return { tese: teseFb, pergunta: perguntaDeContingencia(nomesTese, teseFb) }
  }
  const vsT = violacoesDaTese(rd.tese, nomes, docs, titulos)
  const fora = citaExcluido(rd.tese, excluidos, incluidos)
  if (fora) {
    vsT.push({ regra: 'R8', codigo: 'item_sem_prosa', trecho: fora })
    avisos.push(`redacao_dia: cita_item_sem_prosa:${fora}`)
  }
  const vsP = violacoesDaPergunta(rd.pergunta, nomes, docs, titulos)
  const vs = [...vsT, ...vsP]
  if (vs.length) avisos.push(`redacao_dia: prosa_reprovada:${regras(vs)}`)
  const tese = vsT.length ? teseFb : rd.tese.trim()
  const pergunta = vsP.length ? perguntaDeContingencia(nomesTese, tese) : rd.pergunta.trim()
  return { tese, pergunta }
}

function linhaTitulo(numero: number, item: RadarItem, omitido: boolean, quem: RadarQuem[]): string {
  if (!omitido) return `<b>${numero}. ${esc(tituloExibido(item))}</b>`
  const nomes = quem.map((q) => nomeCurto(q.nome) || q.nome).join(', ') || 'entidades citadas na base'
  return `<b>${numero}.</b> ${esc(item.veiculo)} publicou matéria sobre ${esc(nomes)} (título omitido pelo filtro editorial).`
}

function anoDe(...textos: string[]): string {
  for (const texto of textos) {
    const m = texto.match(/\b(?:19|20)\d{2}\b/)
    if (m) return m[0]
  }
  return ''
}

function editorCurto(editor: string): string {
  const e = editor.trim()
  if (!e) return ''
  if (/propublica/i.test(e) && /irs/i.test(e)) return 'IRS/ProPublica'
  if (/edgar/i.test(e)) return 'U.S. SEC / EDGAR'
  return e.replace(/\s*\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
}

function ligacaoDaUrl(item: RadarItem, url: string): RadarLigacao | undefined {
  return [...item.ligacoes, ...item.hipoteses].find((lig) => lig.fontes.some((f) => f.url === url))
}

function rotuloDescritivo(f: FonteNum, item: RadarItem | undefined): string {
  const editor = editorCurto(f.editor)
  const noticia = !!item && f.url === item.link
  const lig = item ? ligacaoDaUrl(item, f.url) : undefined
  const titulo = f.titulo
  if (/990-PF/i.test(titulo) || /formul[aá]rio 990-pf/i.test(titulo)) {
    const ano = anoDe(lig?.periodo ?? '', titulo)
    const quem = nomeCurto(lig?.de || item?.quem[0]?.nome || '')
    const nucleo = ['Formulário 990-PF', ano, quem ? `da ${quem}` : ''].filter(Boolean).join(' ').replace(/\s+/g, ' ')
    return editor ? `${nucleo} — ${editor}` : nucleo
  }
  if (lig) {
    const tipo = TIPO_ROTULO[lig.tipo] ?? ''
    const ano = anoDe(lig.periodo)
    const de = nomeCurto(lig.de)
    const para = nomeCurto(lig.para)
    let nucleo = [tipo, ano].filter(Boolean).join(' ')
    if (de) nucleo = nucleo ? `${nucleo} de ${de}` : de
    if (para && para !== de) nucleo = `${nucleo} para ${para}`
    if (nucleo) return editor ? `${nucleo} — ${editor}` : nucleo
  }
  const entidade = nomeCurto(lig?.de || lig?.para || item?.quem[0]?.nome || '')
  if (noticia) {
    const veiculo = item?.veiculo.trim() ?? ''
    if (veiculo && lintRadarTexto(veiculo).length === 0) return `${veiculo}: reportagem do dia`
    return 'reportagem do dia'
  }
  if (editor && entidade) return `${editor}: documento citado na ligação sobre ${entidade}`
  if (editor) return `${editor}: documento citado na ligação`
  if (entidade) return `documento citado na ligação sobre ${entidade}`
  return 'documento citado na ligação'
}

function rotuloFonte(f: FonteNum, item: RadarItem | undefined): { texto: string; omitido: boolean } {
  const veiculo = item?.veiculo.trim() ?? ''
  const editor = f.editor.trim()
  const noticia = !!item && f.url === item.link
  const bruto = prepararTituloFonte(f.titulo.trim())
  const titulo = semSufixoNome(semSufixoNome(bruto, veiculo), editor)
  const pendente = item?.titulo_pt_pendente === true && noticia
  const residual = /\b(?:minutes|histories|history|files|file|courts?|statements?|notices?|boards?|directors?|trustees?|billion|billions|million|millions)\b/i.test(bruto)
  const ruim = pendente || titulo.length === 0 || residual || tituloRuim(bruto, item ? nomesDoItem(item) : [])
  if (!ruim) {
    if (editor && !terminaComNome(titulo, editor)) return { texto: `${titulo} — ${editor}`, omitido: false }
    return { texto: titulo, omitido: false }
  }
  return { texto: rotuloDescritivo({ ...f, titulo: bruto }, item), omitido: true }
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
    const texto = semFraseBase(item.redacao?.trim() ?? '')
    let prosa: string | null = null
    let reprovada: Violacao[] = []
    if (texto) {
      reprovada = avaliarRedacao({ ...item, redacao: texto }, nomesItem)
      if (reprovada.length === 0) prosa = texto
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

function tokensDe(frase: string): Set<string> {
  const n = fold(frase).replace(/\[\d{1,3}\]/g, ' ').replace(/[^\p{L}\p{N}\s]+/gu, ' ')
  const set = new Set<string>()
  for (const t of n.split(/\s+/)) if (t.length >= 3) set.add(t)
  return set
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let inter = 0
  for (const t of b) if (a.has(t)) inter++
  const uni = a.size + b.size - inter
  return uni === 0 ? 0 : inter / uni
}

function citacaoChave(frase: string): string {
  return [...frase.matchAll(/\[(\d{1,3})\]/g)].map((m) => m[1]).join(',')
}

function citacaoMarca(frase: string): string {
  return [...frase.matchAll(/\[(\d{1,3})\]/g)].map((m) => `[${m[1]}]`).join('')
}

function rotuloDoContexto(item: RadarItem, frase: string): string {
  const n = fold(frase)
  const partes: string[] = []
  for (const q of item.quem) {
    const sigla = siglaDe(q.nome)
    if (sigla && n.includes(sigla.toLowerCase()) && !partes.includes(sigla)) partes.push(sigla)
  }
  const repasse = /\bbrasil\b/.test(n) || /\b(?:usaspending|foreignassistance|rio negro)\b/.test(n)
  if (repasse && !partes.includes('repasses no Brasil')) partes.push('repasses no Brasil')
  for (const q of item.quem) {
    const curto = nomeCurto(q.nome)
    if (curto.length < 3 || partes.includes(curto) || !n.includes(fold(curto))) continue
    if (violacoesIngles(curto, nomesPropriosR5([curto], [curto])).length) continue
    partes.push(curto)
    if (partes.length >= 3) break
  }
  return partes.slice(0, 3).join(' e ') || 'registros anteriores'
}

function deduplicarProsas(prosas: string[], itens: RadarItem[]): string[] {
  const vistos: { nItem: number; tokens: Set<string>; cit: string; rotulo: string }[] = []
  return prosas.map((prosa, idx) => {
    const item = itens[idx]
    const nItem = idx + 1
    let primeira = true
    const paras = prosa.split(/\n\s*\n/).map((para) => {
      const kept: string[] = []
      for (const frase of sentencas(para)) {
        const limpa = frase.trim()
        if (!limpa) continue
        const tokens = tokensDe(limpa)
        const cit = citacaoChave(limpa)
        let troca = ''
        if (tokens.size >= 8) {
          for (const visto of vistos) {
            if (visto.nItem === nItem) continue
            const j = jaccard(visto.tokens, tokens)
            const mesmoCit = cit.length > 0 && cit === visto.cit && cit.split(',').length >= 2
            const teto = primeira ? 0.85 : 0.6
            if (j >= teto || (mesmoCit && j >= 0.45)) {
              const marca = citacaoMarca(limpa)
              troca = `O contexto é o mesmo do item ${visto.nItem} (${visto.rotulo})${marca ? ` ${marca}` : ''}.`
              break
            }
          }
        }
        if (troca) kept.push(troca)
        else {
          kept.push(limpa)
          if (tokens.size >= 8) vistos.push({ nItem, tokens, cit, rotulo: rotuloDoContexto(item, limpa) })
        }
        primeira = false
      }
      return kept.join(' ')
    }).filter((para) => para.trim())
    return paras.join('\n\n')
  })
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
  const idsEscolha = new Set(escolhas.map((escolha) => escolha.item.id))
  const excluidos = payload.itens.filter((item) => !idsEscolha.has(item.id))
  const fecho = fechoDoDia(restante, nomesTese, nomes, docs, titulos, avisos, excluidos, restante.itens)
  const num = new Numerador()
  const prosas: string[] = []
  for (const escolha of escolhas) {
    const item = escolha.item
    if (escolha.prosa) {
      prosas.push(remap(escolha.prosa, fontesDoItem(item), num, item.id))
    } else {
      if (escolha.reprovada.length) avisos.push(`item ${item.id}: prosa_reprovada:${regras(escolha.reprovada)}`)
      prosas.push(contingencia(
        item,
        escolha.omitido,
        escolha.quem,
        op,
        num,
        descartes,
        nomesDoItem(item),
        documentosDoItem(item),
      ))
    }
  }
  const dedup = deduplicarProsas(prosas, escolhas.map((escolha) => escolha.item))
  const blocos = escolhas.map((escolha, i) =>
    `${linhaTitulo(i + 1, escolha.item, escolha.omitido, escolha.quem)}\n${esc(dedup[i])}`
  )
  const unidades = [
    ['<b>Radar diário · Códigos do Poder</b>', dataExtensoPt(payload.dia), '', esc(fecho.tese)].join('\n'),
    ...blocos,
    esc(fecho.pergunta),
    esc(FRASE_REGISTROS),
  ]
  const fontes = num.lista()
  const itemDe = new Map(restante.itens.map((item) => [item.id, item]))
  fontes.forEach((f, i) => {
    const rot = rotuloFonte(f, itemDe.get(f.itemId))
    if (rot.omitido) avisos.push(`item ${f.itemId}: titulo_fonte_omitido`)
    const linha = `[${f.n}] <a href="${escHref(f.url)}">${esc(comPonto(rot.texto))}</a>`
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
