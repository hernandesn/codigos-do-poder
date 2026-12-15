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
  removerMetaFonteDoDado,
  lintRadarTexto,
  RadarLintError,
  semControleDocumentado,
  semFalsoCrime,
  nomesPropriosR5,
  violacoesAnalise,
  violacoesCincoPerguntas,
  violacoesEnchimento,
  violacoesResumo,
  sentencaCincoIsenta,
  violacoesFeitas,
  violacoesSegundaFrase,
  violacoesIngles,
  violacoesInglesManchete,
  violacoesRotulo,
  type Violacao,
} from './radar_lint.ts'

export const PERGUNTA_PADRAO = 'Quem autorizou os registros do dia, quanto eles somam, e qual documento guarda esses valores?'
const PRIMEIRA_MASTER = 'A PF diz ver indícios sobre Alexandre de Moraes, Dias Toffoli e Kassio Nunes Marques em relatórios enviados ao STF.'
const PERGUNTA_MASTER = 'Que trechos dos relatórios da PF sobre Moraes, Toffoli e Nunes Marques o STF tornará públicos, e o que Fachin e a PGR decidirão sobre pedir inquérito?'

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
  rotulo?: string
}

/** Link de redirecionamento da Folha («https://redir.folha.com.br/redir/.../*https://www1...») vira só a URL final. */
export function normalizarUrlFonte(url: string): string {
  const m = /^https?:\/\/redir\.folha\.com\.br\/.*?\*(https?:\/\/.+)$/i.exec(url.trim())
  return m ? m[1] : url
}

class Numerador {
  private mapa = new Map<string, FonteNum>()
  usar(fBruta: RadarFonte, itemId: string): number {
    const urlNorm = normalizarUrlFonte(fBruta.url)
    const f = urlNorm === fBruta.url ? fBruta : { ...fBruta, url: urlNorm }
    const ja = this.mapa.get(f.url)
    if (ja) return ja.n
    const n = this.mapa.size + 1
    this.mapa.set(f.url, {
      n,
      url: f.url,
      titulo: f.titulo,
      editor: f.editor,
      itemId,
      ...(f.rotulo ? { rotulo: f.rotulo } : {}),
    })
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
  const ctx = item.contexto_base
  if (ctx) {
    for (const ator of ctx.atores) {
      nomes.push(ator.nome)
      for (const no of ator.nos) nomes.push(no)
    }
    for (const nome of ctx.vazio) nomes.push(nome)
    for (const lig of ctx.ligacoes) nomes.push(lig.de, lig.para)
  }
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
    ...fontesDoItem(item).flatMap((f) => [f.titulo, f.editor, f.rotulo ?? '']),
    item.resumo ?? '',
    ...(item.contexto_pesquisa ? [
      ...item.contexto_pesquisa.linha_do_tempo.flatMap((m) => [m.data, m.fato, m.fonte, String(m.fonte_i)]),
      ...item.contexto_pesquisa.atribuido_pela_imprensa,
      ...item.contexto_pesquisa.divergencias_nao_resolvidas,
      item.contexto_pesquisa.relatorios_sigilosos,
      item.contexto_pesquisa.valor_contrato_resolvido ?? '',
    ] : []),
    ...(item.relacionadas ?? []).flatMap((r) => [r.veiculo, r.titulo, r.resumo, r.link]),
    ...(item.contexto_base ? [
      ...item.contexto_base.atores.flatMap((a) => [a.nome, ...a.nos]),
      ...item.contexto_base.vazio,
      ...item.contexto_base.ligacoes.flatMap((l) => [l.de, l.para, l.afirmacao, l.limite, l.periodo]),
    ] : []),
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
      descartes.push(`${item.id} — formatador — ligação descartada (${codigos(vs)})`)
      continue
    }
    if (!afirmacaoCompleta(lig.afirmacao) || !lig.de.trim() || !lig.para.trim()) continue
    const previa = fraseLigacao(candidata, [1])
    const vsFrase = fraseRuim(previa, candidata, nomes, docs)
    if (vsFrase.length) {
      descartes.push(`${item.id} — formatador — ligação descartada (${codigos(vsFrase)})`)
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

export function itemPrioritario(item: RadarItem): boolean {
  if (item.prioritario) return true
  if (item.contexto_pesquisa) return true
  if (item.aviso?.startsWith('base_sem_cobertura:')) return true
  return item.id.startsWith('x_')
}

export function focoDeItem(item: RadarItem): string {
  return [
    item.titulo_pt ?? '',
    item.titulo,
    item.resumo ?? '',
    item.aviso ?? '',
    ...item.quem.map((q) => q.nome),
  ].join('\n')
}

function textoPrioritario(item: RadarItem): string {
  const ctx = item.contexto_pesquisa
  return [
    focoDeItem(item),
    ctx?.relatorios_sigilosos ?? '',
    ...(ctx?.linha_do_tempo.map((m) => m.fato) ?? []),
  ].join('\n')
}

/** 2ª frase só com fato que tem fonte no item. */
export function segundaFrasePrioritaria(item: RadarItem): string {
  const n = fold(textoPrioritario(item))
  const sigilo = n.includes('sigilos') && n.includes('relatorio')
  const opina = n.includes('nao opina') && (n.includes('delito') || n.includes('inquerito'))
  if (sigilo && opina) {
    return 'São relatórios sigilosos, conhecidos pela imprensa; segundo a Folha, a PF não opina sobre delitos nem sobre abertura de inquérito.'
  }
  if (sigilo) return 'São relatórios sigilosos, conhecidos pela imprensa.'
  if (opina) return 'Segundo a Folha, a PF não opina sobre delitos nem sobre abertura de inquérito.'
  return 'Indícios não são prova nem acusação formal.'
}

function primeiraFrasePrioritaria(item: RadarItem): string {
  const foco = fold(focoDeItem(item))
  if (foco.includes('moraes') && foco.includes('toffoli')) return PRIMEIRA_MASTER
  const nome = item.quem.map((q) => q.nome.trim()).find((n) => {
    const chave = fold(n)
    return chave.length >= 5 && !GENERICOS_FOCO.has(chave)
  }) || 'o registro'
  return `A PF diz ver indícios sobre ${nome} no registro do dia.`
}

function aberturaPrioritaria(item: RadarItem): string {
  const segunda = segundaFrasePrioritaria(item).replace(/[.]+$/u, '')
  return `${primeiraFrasePrioritaria(item)} ${segunda}`
}

function abertura(item: RadarItem, _omitido: boolean, n: number): string {
  if (itemPrioritario(item)) return `${aberturaPrioritaria(item)} [${n}].`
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
  vs.push(...violacoesResumo(prosa, tituloPtDoItem(item), item.brasileiro === true))
  if (item.brasileiro) vs.push(...violacoesAnalise(prosa))
  const itemComum = item.brasileiro && !item.contexto_pesquisa && !item.prioritario
    && !item.aviso?.startsWith('base_sem_cobertura:') && !item.id.startsWith('x_')
  if (itemComum) {
    const temLigacao = item.ligacoes.length > 0 || (item.contexto_base?.ligacoes.length ?? 0) > 0
    vs.push(...violacoesEnchimento(prosa, corpusDoItem(item), temLigacao, item._curto === true))
  }
  if (item.aviso?.startsWith('base_sem_cobertura:')) vs.push(...violacoesImpacto(prosa))
  if (item.contexto_pesquisa) vs.push(...violacoesMaster(prosa, item.contexto_pesquisa))
  if (exigeCincoPerguntas(item, prosa)) vs.push(...violacoesCincoPerguntas(prosa, fontes.length))
  return vs
}

/** Análise do item brasileiro, fora do item curto e do parágrafo único. */
export function exigeCincoPerguntas(item: RadarItem, prosa: string): boolean {
  if (item.brasileiro !== true || item._curto === true) return false
  return prosa.replace(/\r\n/g, '\n').split(/\n\s*\n/).filter((p) => p.trim()).length >= 2
}

const LIMITE_REDACAO_MASTER = 2400

/** Caso Master com pesquisa: divergência, linha do tempo e teto de 2400 caracteres. */
export function violacoesMaster(
  prosa: string,
  ctx: NonNullable<RadarItem['contexto_pesquisa']>,
): Violacao[] {
  const saida: Violacao[] = []
  if (prosa.length > LIMITE_REDACAO_MASTER) {
    saida.push({ regra: 'R4', codigo: 'tamanho', trecho: String(LIMITE_REDACAO_MASTER) })
  }
  const datas = ctx.linha_do_tempo.map((m) => m.data).filter((d) => d.length >= 6)
  const assinaturas = new Set<string>()
  for (const marco of ctx.linha_do_tempo) {
    for (const m of marco.fato.matchAll(/\d{1,3}(?:\.\d{3})+,\d+|\d+,\d+/g)) assinaturas.add(m[0])
  }
  for (const frase of sentencas(prosa)) {
    const f = frase.trim()
    if (!f) continue
    const n = fold(f)
    const citada = /\[\d{1,3}\]/.test(f)
    const ausencia = /^a base nao (?:tem contexto documentado|traz registro) sobre\b|^a base nao tem cobertura d/.test(n)
    const linha = datas.some((d) => f.includes(d)) || [...assinaturas].some((a) => f.includes(a))
    if (!citada && !ausencia && !sentencaCincoIsenta(f)) {
      saida.push({
        regra: 'R4',
        codigo: linha ? 'linha_sem_fonte' : 'fato_sem_fonte',
        trecho: f.slice(0, 80),
      })
    }
    const ressalva = n.includes('diverg') || n.includes('segundo')
    const contrato = /\bcontrat/.test(n) && /\b(?:131|108)\b/.test(n)
    const prisao = /\b(?:pres[oa]s?|prisoes|prisao)\b/.test(n) && /\b(?:17|18)\s*\/\s*11\b/.test(n)
    const relator = /\brelator(?:a|es|as)?\b/.test(n)
    if ((contrato || prisao || relator) && !ressalva) {
      saida.push({ regra: 'R3', codigo: 'divergencia_sem_marca', trecho: f.slice(0, 80) })
    }
    if (/\bcontrat/.test(n) && /\brelatorio/.test(n) && conectivoTroca(n)) {
      saida.push({ regra: 'R9', codigo: 'troca', trecho: 'troca' })
    }
  }
  return saida
}

/** Troca ou causa entre contrato e relatórios. «a favor» sozinho não entra. */
function conectivoTroca(n: string): boolean {
  if (/\bem troca\b|\bpor causa\b|\bgracas\b|\bbeneficio ao\b|\bcontrapartida\b|\bem retribuicao\b/.test(n)) return true
  const sem = n.replace(/\ba favor\b/g, ' ')
  return /\bfavor\b/.test(sem)
}

function violacoesImpacto(prosa: string): Violacao[] {
  const saida: Violacao[] = []
  for (const frase of sentencas(prosa)) {
    const citado = /\[\d{1,3}\]/.test(frase)
    const n = fold(frase)
    if (!/(?:^|[^\p{L}\p{N}_])(?:inquerito|fgc|mercado)(?![\p{L}\p{N}_])/u.test(n)) continue
    if (/(?:^|[^\p{L}\p{N}_])(?:pode|podem|hipotese|eventual|possibilidade)(?![\p{L}\p{N}_])/u.test(n)) continue
    const efeito = /(?:^|[^\p{L}\p{N}_])(?:sente|sentir|afet\p{L}*|pression\p{L}*|efeito|impacto|reage|reagir|reacao|caminho)(?![\p{L}\p{N}_])/u.test(n)
    const negaOpiniao = /\bnao (?:opina|nomeia|aponta|indica)\b[^.]*\b(?:inquerito|delitos?)\b/.test(n)
    if (negaOpiniao && !efeito) continue
    if (n.includes('segundo') && !n.includes('inquerito') && !efeito) continue
    saida.push({ regra: 'R7', codigo: 'impacto_sem_marca', trecho: frase.trim().slice(0, 80) })
  }
  return saida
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

/** «O que … ainda confirmaria / confirmariam?» não aponta quem, quanto ou qual documento. */
export function perguntaConfirmacaoVaga(pergunta: string): boolean {
  const n = fold(pergunta)
  if (/\bconfirmariam\b/.test(n)) return true
  if (/ainda confirm/.test(n)) return true
  return /\bo que\b/.test(n) && /\bconfirm/.test(n)
}

/** Precisa de quem, quanto, ou qual/que documento. Sem isso a pergunta fica vaga. */
export function perguntaConcreta(pergunta: string): boolean {
  if (perguntaConfirmacaoVaga(pergunta)) return false
  const n = fold(pergunta)
  if (/\bquem\b/.test(n)) return true
  if (/\bquant[oa]s?\b/.test(n)) return true
  return /\b(?:qual|quais|que)\b/.test(n)
    && /\b(?:documentos?|formulari\p{L}*|atas?|oficios?|contratos?|registros?|relatorios?|portarias?|editais?|fonte primaria)\b/u.test(n)
}

function violacoesDaTese(tese: string, nomes: string[], docs: string[], titulos: string[]): Violacao[] {
  const { corpus, nomesDia } = corpusDoDia(nomes, docs, titulos)
  const vs = violacoesDeTrecho(tese, nomesDia, docs)
  const frases = finsDeFrase(tese).length
  if (frases < 1 || frases > 2) vs.push({ regra: 'R4', codigo: 'tese', trecho: 'frases' })
  if (fatosConcretos(tese, corpus) < 2) vs.push({ regra: 'R4', codigo: 'fato', trecho: 'fato' })
  vs.push(...violacoesSegundaFrase(tese))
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
  } else if (perguntaConfirmacaoVaga(perguntaLimpa)) {
    vs.push({ regra: 'R4', codigo: 'confirmar', trecho: 'confirmar' })
  } else if (!perguntaConcreta(perguntaLimpa) || fatosConcretos(perguntaLimpa, corpus) < 1) {
    vs.push({ regra: 'R4', codigo: 'vaga', trecho: 'vaga' })
  }
  return vs
}

const GENERICOS_FOCO = new Set(
  'pf stf pgr fgc brb folha g1 globo valor estadao cnn federal policia justica banco central segundo relatorio relatorios operacao caso ministro ministros'.split(' '),
)

function nomesDistintos(foco: string): string[] {
  const saida: string[] = []
  for (const m of foco.matchAll(/\p{Lu}[\p{L}\p{M}'’-]{3,}/gu)) {
    const chave = fold(m[0])
    if (chave.length < 5 || GENERICOS_FOCO.has(chave) || saida.includes(chave)) continue
    saida.push(chave)
  }
  return saida
}

/** Tese ou pergunta que ignora o item prioritário quando ele existe. */
export function ignoraPrioritario(tese: string, pergunta: string, foco: string): Violacao | null {
  if (!foco.trim()) return null
  const nTese = fold(tese)
  const nPerg = fold(pergunta)
  const nFoco = fold(foco)
  if (/\b(?:pf|policia federal)\b/.test(nFoco) && !/\b(?:pf|policia federal)\b/.test(nTese)) {
    return { regra: 'R4', codigo: 'prioritario', trecho: 'ignora_prioritario' }
  }
  const nomes = nomesDistintos(foco)
  const tem = (texto: string) => nomes.some((n) => texto.includes(n))
  if (nomes.length && (!tem(nTese) || !tem(nPerg))) {
    return { regra: 'R4', codigo: 'prioritario', trecho: 'ignora_prioritario' }
  }
  if (!/\b(?:relatorios?|documentos?|inqueritos?|decisoes|decisao|trechos?)\b/.test(nPerg)) {
    return { regra: 'R4', codigo: 'prioritario', trecho: 'ignora_prioritario' }
  }
  return null
}

/** Tese de 1–2 frases com ≥2 fatos do dia; pergunta investigativa terminada em ?. */
export function violacoesDoDia(
  tese: string,
  pergunta: string,
  nomes: string[],
  docs: string[],
  titulos: string[] = [],
  foco = '',
): Violacao[] {
  const vs = [
    ...violacoesDaTese(tese, nomes, docs, titulos),
    ...violacoesDaPergunta(pergunta, nomes, docs, titulos),
  ]
  const extra = ignoraPrioritario(tese, pergunta, foco)
  if (extra) vs.push(extra)
  return vs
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

/** Cláusula com valor: a origem é quem está em «junto ao/à»; o outro rótulo é o destino. */
function parDoValor(tese: string): [string, string] | null {
  const pedacos = tese.split(/[,;]|\s+\be\b/u).map((s) => s.trim()).filter(Boolean)
  for (const pedaco of pedacos) {
    const n = fold(pedaco)
    if (!/\br\$|\bmilh|\bbilh/.test(n)) continue
    const rotulos = rotulosDaTese(pedaco)
    if (rotulos.length < 2) continue
    const origem = rotulos.find((r) => n.includes(`junto ao ${fold(r)}`) || n.includes(`junto a ${fold(r)}`))
    if (origem) {
      const outro = rotulos.find((r) => r !== origem)
      if (outro) return [origem, outro]
    }
    return [rotulos[0], rotulos[1]]
  }
  return null
}

export function perguntaDeContingencia(nomes: string[], tese = ''): string {
  const parValor = parDoValor(tese)
  if (parValor) {
    return `Quanto o ${parValor[0]} já repassou à ${parValor[1]}, e qual documento registra a destinação?`
  }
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
    return `Quanto ${partes[0]} já destinou a ${partes[1]}, e qual documento registra a destinação?`
  }
  if (partes.length === 1) {
    return `Quanto se registra sobre ${partes[0]}, e qual documento guarda esse valor?`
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

function diaDoPrioritario(item: RadarItem): { tese: string; pergunta: string } {
  const foco = fold(focoDeItem(item))
  const tese = `${primeiraFrasePrioritaria(item)} ${segundaFrasePrioritaria(item)}`
  if (foco.includes('moraes') && foco.includes('toffoli')) {
    return { tese, pergunta: PERGUNTA_MASTER }
  }
  const nome = item.quem.map((q) => q.nome.trim()).find((n) => {
    const chave = fold(n)
    return chave.length >= 5 && !GENERICOS_FOCO.has(chave)
  }) || 'o registro'
  return {
    tese,
    pergunta: `Que documento sobre ${nome} será tornado público, e qual decisão a PGR anuncia?`,
  }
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
  const prio = incluidos.find(itemPrioritario)
  const foco = prio ? focoDeItem(prio) : ''
  const fallback = prio ? diaDoPrioritario(prio) : null
  const teseFb = fallback?.tese ?? tesePadrao(nomesTese)
  const perguntaFb = fallback?.pergunta ?? perguntaDeContingencia(nomesTese, teseFb)
  const rd = payload.redacao_dia
  if (!rd) {
    avisos.push('redacao_dia: ausente')
    return { tese: teseFb, pergunta: perguntaFb }
  }
  const vsT = violacoesDaTese(rd.tese, nomes, docs, titulos)
  const fora = citaExcluido(rd.tese, excluidos, incluidos)
  if (fora) {
    vsT.push({ regra: 'R8', codigo: 'item_sem_prosa', trecho: fora })
    avisos.push(`redacao_dia: cita_item_sem_prosa:${fora}`)
  }
  const ignora = ignoraPrioritario(rd.tese, rd.pergunta, foco)
  if (ignora) vsT.push(ignora)
  const vsP = violacoesDaPergunta(rd.pergunta, nomes, docs, titulos)
  if (ignora) vsP.push(ignora)
  const vs = [...vsT, ...vsP]
  if (vs.length) avisos.push(`redacao_dia: prosa_reprovada:${regras(vs)}`)
  const tese = vsT.length ? teseFb : rd.tese.trim()
  const pergunta = vsP.length ? perguntaFb : rd.pergunta.trim()
  return { tese, pergunta }
}

interface GlossarioSigla {
  extenso: string
  sigla: string
  /** Primeira menção pode ser «nome (sigla)»; as seguintes, só a sigla. */
  primeira: boolean
}

/** Nome oficial → sigla. Cade guarda a primeira menção; as outras entram já como sigla. */
const GLOSSARIO: GlossarioSigla[] = [
  { extenso: 'Central Intelligence Agency', sigla: 'CIA', primeira: false },
  { extenso: 'Federal Bureau of Investigation', sigla: 'FBI', primeira: false },
  { extenso: 'National Security Agency', sigla: 'NSA', primeira: false },
  { extenso: 'Organização das Nações Unidas', sigla: 'ONU', primeira: false },
  { extenso: 'United Nations', sigla: 'ONU', primeira: false },
  { extenso: 'União Europeia', sigla: 'UE', primeira: false },
  { extenso: 'European Union', sigla: 'UE', primeira: false },
  { extenso: 'Fundo Monetário Internacional', sigla: 'FMI', primeira: false },
  { extenso: 'International Monetary Fund', sigla: 'FMI', primeira: false },
  { extenso: 'Organização Mundial da Saúde', sigla: 'OMS', primeira: false },
  { extenso: 'World Health Organization', sigla: 'OMS', primeira: false },
  { extenso: 'Banco Nacional de Desenvolvimento Econômico e Social', sigla: 'BNDES', primeira: false },
  { extenso: 'United States Agency for International Development', sigla: 'USAID', primeira: false },
  { extenso: 'Conselho Administrativo de Defesa Econômica', sigla: 'Cade', primeira: true },
]

const GENERICOS_ENTIDADE = new Set(
  'agency agencies foundation foundations national united states state international development economic economy conselho banco instituto fundacao organization organisation department ministerio secretaria administrativo administrativa federal world health monetary security intelligence service services council committee'
    .split(/\s+/),
)

function escapeRe(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function publicacaoSemArtigo(nome: string): boolean {
  const t = nome.trim()
  if (!t) return false
  if (/^(?:The|El|Le|La|Il|Los|Las|Der|Die|Das)\s+\p{Lu}/u.test(t)) return true
  if (/^(?:o|a|os|as)\s+/i.test(t)) return false
  const f = fold(t)
  if (/^(?:folha|globo|estado|estadao|valor|veja|carta|g1|uol|agencia|brasil|senado|gazeta|jornal|correio|diario|piaui|metropoles|poder360|exame|bbc news brasil|cnn brasil)\b/.test(f)) {
    return false
  }
  if (/\b(?:de|da|do|das|dos)\b/i.test(t)) return false
  if (/\b(?:daily|newswire|times|post|journal|herald|tribune|review|press|guardian|bbc)\b/i.test(t)) return true
  const palavras = t.split(/\s+/)
  return palavras.length >= 3
    && palavras.every((p) => /^\p{Lu}[\p{L}'’.-]*$/u.test(p))
    && !/[àáâãéêíóôõúüç]/i.test(t)
}

/** Tira «O/A» colado em «The …» ou em publicação estrangeira. «O jornal The …» fica. */
export function semArtigoVeiculo(texto: string, veiculos: string[]): string {
  const guardados: string[] = []
  let s = texto.replace(
    /\b[OA]\s+(?:jornal|revista|site|portal|r[aá]dio)\s+The\s+\p{Lu}[\p{L}\p{M}'’.-]*(?:\s+\p{Lu}[\p{L}\p{M}'’.-]*)*/gu,
    (m) => {
      const i = guardados.push(m) - 1
      return `\u0000${i}\u0000`
    },
  )
  s = s.replace(/\b[OA]\s+(?=The\s+\p{Lu})/gu, '')
  const nomes = [...new Set(veiculos.map((v) => v.trim()).filter(Boolean))].sort((a, b) => b.length - a.length)
  for (const nome of nomes) {
    if (!publicacaoSemArtigo(nome)) continue
    s = s.replace(new RegExp(`\\b[OA]\\s+${escapeRe(nome)}(?![\\p{L}\\p{N}])`, 'gu'), nome)
  }
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => guardados[Number(i)])
  return s.replace(/[ \t]{2,}/g, ' ')
}

/**
 * Troca o nome oficial pela sigla na prosa e na manchete.
 * O estado vale a mensagem inteira: a primeira menção do Cade pode trazer o nome e a sigla.
 */
export function normalizarSiglas(texto: string, vistos: Set<string>): string {
  interface Hit { i: number; n: number; sigla: string; primeira: boolean; extenso: boolean; forma: string }
  const hits: Hit[] = []
  for (const g of GLOSSARIO) {
    const reExt = new RegExp(`${escapeRe(g.extenso)}(?:\\s*\\(${escapeRe(g.sigla)}\\))?`, 'giu')
    for (const m of texto.matchAll(reExt)) {
      hits.push({
        i: m.index ?? 0,
        n: m[0].length,
        sigla: g.sigla,
        primeira: g.primeira,
        extenso: true,
        forma: g.extenso,
      })
    }
    const reSig = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(g.sigla)}(?![\\p{L}\\p{N}])`, 'gu')
    for (const m of texto.matchAll(reSig)) {
      hits.push({
        i: m.index ?? 0,
        n: m[0].length,
        sigla: g.sigla,
        primeira: false,
        extenso: false,
        forma: g.sigla,
      })
    }
  }
  hits.sort((a, b) => a.i - b.i || b.n - a.n)
  let out = ''
  let cursor = 0
  for (const h of hits) {
    if (h.i < cursor) continue
    out += texto.slice(cursor, h.i)
    const ja = vistos.has(h.sigla)
    if (h.extenso && !ja && h.primeira) out += `${h.forma} (${h.sigla})`
    else out += h.sigla
    vistos.add(h.sigla)
    let fim = h.i + h.n
    if (h.extenso) {
      const resto = texto.slice(fim)
      const repete = resto.match(new RegExp(`^\\s*[–-]\\s*${escapeRe(h.sigla)}(?![\\p{L}\\p{N}])`, 'u'))
      if (repete) fim += repete[0].length
    }
    cursor = fim
  }
  out += texto.slice(cursor)
  return out
}

export function polirTextoEditorial(texto: string, veiculos: string[], vistos: Set<string>): string {
  return normalizarSiglas(semArtigoVeiculo(texto, veiculos), vistos)
}

function nucleoTitulo(item: RadarItem): { principal: string; secundario: string; bruto: string } {
  const bruto = semSufixoNome(prepararTituloFonte(tituloPtDoItem(item)), item.veiculo)
    .replace(/\s*\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const pedacos = bruto.split(/\s*:\s*/)
  return { principal: pedacos[0] ?? '', secundario: pedacos.slice(1).join(': '), bruto }
}

function sinaisDeEntidade(nome: string): { frases: string[]; siglas: string[]; tokens: string[] } {
  const curto = nomeCurto(nome).trim()
  const frases = curto.length >= 4 ? [curto] : []
  const siglas: string[] = []
  const paren = siglaDe(nome)
  if (paren) siglas.push(paren)
  for (const g of GLOSSARIO) {
    if (fold(curto) === fold(g.extenso)) siglas.push(g.sigla)
  }
  const tokens = curto.split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((t) => t.length >= 6 && !GENERICOS_ENTIDADE.has(fold(t)))
  return { frases, siglas: [...new Set(siglas)], tokens }
}

function textoTemEntidade(texto: string, nome: string): boolean {
  const n = fold(texto)
  const sinais = sinaisDeEntidade(nome)
  for (const frase of sinais.frases) {
    if (n.includes(fold(frase))) return true
  }
  for (const sigla of sinais.siglas) {
    if (new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(sigla)}(?![\\p{L}\\p{N}])`, 'u').test(texto)) return true
  }
  for (const token of sinais.tokens) {
    if (new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(token)}(?![\\p{L}\\p{N}])`, 'iu').test(texto)) return true
  }
  return false
}

function topicosDeLista(secundario: string): string[] {
  return secundario.split(/\s*,\s*|\s+\be\b\s+/u).map((s) => s.trim()).filter(Boolean)
}

function sobreQuem(cauda: string, quem: RadarQuem[]): string {
  for (const parte of topicosDeLista(cauda)) {
    for (const q of quem) {
      const nome = q.nome.trim()
      const pedacos = nome.split(/\s+/).filter((p) => /\p{L}/u.test(p) && p.length >= 4)
      const ultimo = pedacos[pedacos.length - 1]
      if (!ultimo) continue
      const reUltimo = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(ultimo)}(?![\\p{L}\\p{N}])`, 'iu')
      if (!reUltimo.test(parte)) continue
      let sobre = parte
      if (!fold(sobre).includes(fold(nome))) sobre = sobre.replace(reUltimo, nome)
      sobre = sobre.replace(/\b(arquivos|dossi[eê]|documentos?)\s+(?!de\b)/iu, '$1 de ')
      return sobre.replace(/\s+/g, ' ').trim()
    }
  }
  return ''
}

/**
 * Manchete curta em pt-BR quando o filtro omite o título.
 * Sai do assunto real (título traduzido), não da entidade da ligação.
 */
export function assuntoDeTituloOmitido(item: RadarItem): string | null {
  const { principal, secundario } = nucleoTitulo(item)
  let cabeca = principal
    .replace(/\s+\b(?:expost[oa]s?|revelad[oa]s?)\b/giu, '')
    .replace(/^(?:as|os)\s+principais\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cabeca) return null
  cabeca = cabeca.charAt(0).toLocaleUpperCase('pt-BR') + cabeca.slice(1)
  const sobre = sobreQuem(secundario, item.quem)
  if (sobre) {
    cabeca = cabeca.replace(/\s+em\s+(?:19|20)\d{2}\b/i, '').trim()
    cabeca = `${cabeca} sobre ${sobre}`
  }
  cabeca = cabeca.replace(/\s+/g, ' ').trim()
  if (cabeca.length < 12 || cabeca.length > 180) return null
  if (tituloRuim(cabeca, nomesDoItem(item))) return null
  return cabeca
}

function tituloFoiOmitido(item: RadarItem): boolean {
  const nomesItem = nomesDoItem(item)
  const preparado = prepararTituloFonte(tituloPtDoItem(item))
  return item.titulo_pt_pendente === true || tituloRuim(preparado, nomesItem)
}

/**
 * A notícia do dia não sustenta as ligações: a entidade delas só aparece de passagem
 * (item de uma lista) ou o título omitido não traz essa entidade no assunto principal.
 */
export function noticiaIncoerente(item: RadarItem): boolean {
  const entidades = [...item.ligacoes, ...item.hipoteses]
    .flatMap((lig) => [lig.de, lig.para])
    .map((nome) => nome.trim())
    .filter((nome) => nome.length >= 3)
  if (entidades.length === 0) return false
  const { principal, secundario, bruto } = nucleoTitulo(item)
  if (entidades.some((nome) => textoTemEntidade(principal, nome))) return false
  const topicos = topicosDeLista(secundario)
  if (topicos.length >= 3 && entidades.some((nome) => topicos.some((topico) => textoTemEntidade(topico, nome)))) {
    return true
  }
  if (!tituloFoiOmitido(item)) return false
  const lede = sentencas(item.redacao ?? '')[0] ?? ''
  const cita = entidades.some((nome) => textoTemEntidade(`${bruto}\n${lede}`, nome))
  if (cita) return true
  const assunto = assuntoDeTituloOmitido(item)
  if (!assunto) return false
  const cabeca = assunto.split(/\s+sobre\s+/i)[0] ?? assunto
  return !entidades.some((nome) => textoTemEntidade(cabeca, nome))
}

function linhaTitulo(numero: number, titulo: string): string {
  return `<b>${numero}. ${esc(titulo)}</b>`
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
  const proprio = (f.rotulo ?? '').trim()
  if (proprio) {
    const ruim = tituloRuim(proprio, item ? nomesDoItem(item) : [])
    if (!ruim) return { texto: proprio, omitido: false }
    const editor = editorCurto(f.editor)
    return { texto: editor ? `${editor}: registro` : 'registro', omitido: false }
  }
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
  assunto: string | null
  quem: RadarQuem[]
  prosa: string | null
  reprovada: Violacao[]
}

function linhaDescarte(id: string, etapa: string, motivo: string): string {
  return `${id} — ${etapa} — ${motivo}`
}

function escolher(payload: RadarPayload, avisos: string[], descartes: string[]): Escolha[] {
  const versao2 = payload.versao === 2
  const saida: Escolha[] = []
  for (const item of payload.itens) {
    const nomesItem = nomesDoItem(item)
    const texto = removerMetaFonteDoDado(semFraseBase(item.redacao?.trim() ?? ''))
    let prosa: string | null = null
    let reprovada: Violacao[] = []
    if (texto) {
      reprovada = avaliarRedacao({ ...item, redacao: texto }, nomesItem)
      if (reprovada.length === 0) prosa = texto
    }
    if (versao2 && !prosa) {
      avisos.push(`item_sem_prosa:${item.id}`)
      const extra = reprovada.length ? `:${regras(reprovada)}` : ''
      descartes.push(linhaDescarte(item.id, 'formatador', `item_sem_prosa${extra}`))
      continue
    }
    const quem = quemElegivel(item, avisos)
    const omitido = tituloFoiOmitido(item)
    if (noticiaIncoerente(item)) {
      avisos.push(`item_incoerente:${item.id}`)
      descartes.push(linhaDescarte(item.id, 'formatador', 'item_incoerente'))
      continue
    }
    let assunto: string | null = null
    if (omitido) {
      assunto = assuntoDeTituloOmitido(item)
      if (!assunto) {
        avisos.push(`item_sem_assunto:${item.id}`)
        descartes.push(linhaDescarte(item.id, 'formatador', 'item_sem_assunto'))
        continue
      }
    }
    if (item.brasileiro && prosa && !item._curto && !temParagrafoDeAnalise(prosa)) {
      avisos.push(`item_sem_analise:${item.id}`)
    }
    saida.push({ item, omitido, assunto, quem, prosa, reprovada })
  }
  return saida
}

function temParagrafoDeAnalise(prosa: string): boolean {
  return prosa.replace(/\r\n/g, '\n').split(/\n\s*\n/).filter((p) => p.trim()).length >= 2
}

/** BR primeiro. Abaixo de 4, não completa com o noticiário internacional. Teto 6. */
export function priorizarBrasil(escolhas: Escolha[], avisos: string[], limite = 6): Escolha[] {
  if (!escolhas.some((escolha) => escolha.item.brasileiro)) return escolhas
  const br = escolhas.filter((escolha) => escolha.item.brasileiro)
  const resto = escolhas.filter((escolha) => !escolha.item.brasileiro)
  if (br.length < 4) avisos.push(`brasil_insuficiente:${br.length}`)
  const fila = br.length < 4 ? br : [...br, ...resto]
  return fila.slice(0, limite)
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
        const ausencia = /^a base nao (?:tem contexto documentado|traz registro) sobre\b|^a base nao tem cobertura d/.test(fold(limpa))
        let troca = ''
        if (!ausencia && tokens.size >= 8) {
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
          if (!ausencia && tokens.size >= 8) vistos.push({ nItem, tokens, cit, rotulo: rotuloDoContexto(item, limpa) })
        }
        primeira = false
      }
      return kept.join(' ')
    }).filter((para) => para.trim())
    return paras.join('\n\n')
  })
}

/** Divide o item em unidades só na fronteira da frase. Uma frase maior que o teto permanece inteira. */
function unidadesDoItem(cabeca: string, corpo: string, teto: number): string[] {
  const html = esc(corpo)
  const inteiro = `${cabeca}\n${html}`
  if (inteiro.length <= teto) return [inteiro]
  const frases = sentencas(corpo).map((f) => f.trim()).filter(Boolean)
  if (frases.length <= 1) return [inteiro]
  const saida: string[] = []
  let atual = ''
  let primeiro = true
  const fechar = () => {
    if (!atual) return
    saida.push(primeiro ? `${cabeca}\n${esc(atual)}` : esc(atual))
    primeiro = false
    atual = ''
  }
  for (const frase of frases) {
    const junto = atual ? `${atual} ${frase}` : frase
    const candidato = primeiro ? `${cabeca}\n${esc(junto)}` : esc(junto)
    if (candidato.length <= teto) {
      atual = junto
      continue
    }
    fechar()
    const sozinha = `${esc(frase)}`
    if (primeiro) {
      const comCabeca = `${cabeca}\n${sozinha}`
      if (comCabeca.length <= teto) atual = frase
      else {
        saida.push(comCabeca)
        primeiro = false
      }
      continue
    }
    if (sozinha.length <= teto) atual = frase
    else saida.push(sozinha)
  }
  fechar()
  return saida.length ? saida : [inteiro]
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
  for (const item of payload.itens) {
    const aviso = item.aviso?.trim()
    if (aviso && !avisos.includes(aviso)) avisos.push(aviso)
  }
  const brutos = escolher(payload, avisos, descartes)
  const escolhas = priorizarBrasil(brutos, avisos)
  const idsFinais = new Set(escolhas.map((escolha) => escolha.item.id))
  for (const escolha of brutos) {
    if (!idsFinais.has(escolha.item.id)) descartes.push(linhaDescarte(escolha.item.id, 'teto', 'teto_itens'))
  }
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
  const siglasVistas = new Set<string>()
  const veiculos = payload.itens.map((item) => item.veiculo)
  const polir = (texto: string) => polirTextoEditorial(texto, veiculos, siglasVistas)
  const tesePol = polir(fecho.tese)
  const blocos = escolhas.flatMap((escolha, i) => {
    const bruto = escolha.omitido ? (escolha.assunto ?? '') : tituloExibido(escolha.item)
    return unidadesDoItem(linhaTitulo(i + 1, polir(bruto)), polir(dedup[i]), TETO_UNIDADE)
  })
  const perguntaPol = polir(fecho.pergunta)
  const unidades = [
    ['<b>Radar diário · Códigos do Poder</b>', dataExtensoPt(payload.dia), '', esc(tesePol)].join('\n'),
    ...blocos,
    esc(perguntaPol),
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

function prefixoParte(indice: number, n: number): string {
  return `<i>Radar · parte ${indice + 1}/${n}</i>\n`
}

/**
 * O guloso já dá o mínimo de partes e, com teto menor, repete o mesmo corte.
 * Aqui o corte muda: n faixas contíguas, cada uma ≤ TETO_UNIDADE já com o
 * cabeçalho, maximizando a menor — para a última não ficar minúscula.
 */
function equilibrar(unidades: string[], n: number): string[] | null {
  const total = unidades.length
  if (n < 2 || total < n) return null
  const soma = new Array<number>(total + 1).fill(0)
  for (let i = 0; i < total; i++) soma[i + 1] = soma[i] + unidades[i].length
  const sep = '\n\n'.length
  const faixa = (ini: number, fim: number) => soma[fim] - soma[ini] + sep * (fim - ini - 1)
  const tetoCorpo = (indice: number) => TETO_UNIDADE - prefixoParte(indice, n).length
  const vazio = -1
  const melhor: number[][] = Array.from({ length: n + 1 }, () => Array<number>(total + 1).fill(vazio))
  const corte: number[][] = Array.from({ length: n + 1 }, () => Array<number>(total + 1).fill(-1))
  melhor[0][0] = Number.POSITIVE_INFINITY
  for (let k = 1; k <= n; k++) {
    const teto = tetoCorpo(k - 1)
    for (let fim = k; fim <= total; fim++) {
      for (let ini = k - 1; ini < fim; ini++) {
        const anterior = melhor[k - 1][ini]
        if (anterior < 0) continue
        const tamanho = faixa(ini, fim)
        if (tamanho <= 0 || tamanho > teto) continue
        const valor = Math.min(anterior, tamanho)
        if (valor > melhor[k][fim]) {
          melhor[k][fim] = valor
          corte[k][fim] = ini
        }
      }
    }
  }
  if (!(melhor[n][total] > 0)) return null
  const limites = new Array<number>(n + 1)
  limites[n] = total
  let fim = total
  for (let k = n; k >= 1; k--) {
    const ini = corte[k][fim]
    if (ini < 0 || ini >= fim) return null
    limites[k - 1] = ini
    fim = ini
  }
  if (limites[0] !== 0) return null
  const partes: string[] = []
  for (let k = 0; k < n; k++) partes.push(unidades.slice(limites[k], limites[k + 1]).join('\n\n'))
  return partes
}

export function embalar(unidades: string[]): string[] {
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
  const guloso = pack(TETO_UNIDADE)
  const n = guloso.length
  const comCabecalho = (bins: string[]) => bins.map((b, i) => `${prefixoParte(i, n)}${b}`)
  const fino = equilibrar(unidades, n)
  if (!fino) return comCabecalho(guloso)
  const partes = comCabecalho(fino)
  if (partes.some((p) => p.length > TETO_UNIDADE)) return comCabecalho(guloso)
  return partes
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
