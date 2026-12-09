// Monta o HTML do Telegram uma vez por execução. Texto determinístico, sem modelo.
import type { RadarItem, RadarLigacao, RadarPayload, RadarQuem } from './radar_payload.ts'
import { finsDeFrase, lintRadarPartes, lintRadarTexto, RadarLintError, type Violacao } from './radar_lint.ts'

export const TEXTO_CONTEXTO = 'Contexto da base: a base não liga essas entidades ao fato do dia; as ligações abaixo são registros históricos já documentados, não prova de envolvimento no fato noticiado.'
export const TEXTO_RODAPE = 'Radar de pesquisa: não é acusação; sem prova formal, nada aqui afirma que um ator comanda outro. /radar_off para cancelar.'

const ORCAMENTO = 3900
const RESERVA = 40
const TETO_UNIDADE = ORCAMENTO - RESERVA
const GRAU_ROTULO = { documentado: 'Documentado', indicado: 'Indicado', hipotese: 'Hipótese' } as const
const ORDEM_GRAU = { documentado: 0, indicado: 1, hipotese: 2 } as const
const TIPOS_CONTROLE = new Set(['controle_acionario', 'controle_societario', 'participacao_majoritaria'])
const TIPO_LEGIVEL: Record<string, string> = {
  sucessao: 'sucessão',
  fundacao: 'fundação',
  controle_acionario: 'controle acionário',
  controle_societario: 'controle societário',
  participacao_majoritaria: 'participação majoritária',
  relacao_profissional_relato: 'relação profissional relatada',
  'relação_profissional_relato': 'relação profissional relatada',
  presidencia_de_fundacao: 'presidência de fundação',
  transacao_indenizatoria: 'transação indenizatória',
  doacao: 'doação',
  associacao_empresarial: 'associação empresarial',
  identificacao: 'identificação',
  cargo_decisorio: 'cargo decisório',
  experimentacao_humana: 'experimentação humana',
  gestao_de_ativos: 'gestão de ativos',
  autoridade_decisora: 'autoridade decisora',
  assessoria_financeira: 'assessoria financeira',
  direcao_programas: 'direção de programas',
  supervisao_institucional: 'supervisão institucional',
  contrato_comercial: 'contrato comercial',
  governanca: 'governança',
}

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

interface Selecao {
  item: RadarItem
  tituloOmitido: boolean
  quem: RadarQuem[]
  ligacoes: RadarLigacao[]
}

interface FonteGlobal {
  url: string
  rotulo: string
  n: number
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

function ddmm(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10)
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Cuiaba',
    day: '2-digit',
    month: '2-digit',
  }).formatToParts(dt)
  const dia = partes.find((p) => p.type === 'day')?.value ?? '01'
  const mes = partes.find((p) => p.type === 'month')?.value ?? '01'
  return `${dia}/${mes}`
}

function milhar(n: number): string {
  return new Intl.NumberFormat('pt-BR').format(n)
}

function esc(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function escHref(s: string): string {
  return esc(s).replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

export function cortarNaFrase(texto: string, limite: number): string | null {
  const t = texto.trim()
  if (!t) return null
  if (t.length <= limite) return t
  const fins = finsDeFrase(t).filter((i) => i < limite)
  if (fins.length === 0) return null
  return t.slice(0, fins[fins.length - 1] + 1).trim()
}

function citar(texto: string, nums: number[]): string {
  const marca = nums.map((n) => `[${n}]`).join('')
  const fins = finsDeFrase(texto)
  if (fins.length === 0) return `${texto} ${marca}`
  const fim = fins[fins.length - 1]
  return `${texto.slice(0, fim)} ${marca}${texto.slice(fim)}`
}

function tipoLegivel(tipo: string): string {
  return TIPO_LEGIVEL[tipo] ?? tipo.replaceAll('_', ' ')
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

function linhaPlana(lig: RadarLigacao, nums: number[]): string | null {
  const afirmacao = cortarNaFrase(lig.afirmacao, 320)
  const limite = cortarNaFrase(lig.limite.trim() || 'Limite não informado no registro.', 320)
  if (!afirmacao || !limite || nums.length === 0) return null
  const grau = GRAU_ROTULO[lig.grau]
  const periodo = lig.periodo.trim() || 'sem período'
  return `• ${grau} — ${lig.de} → ${lig.para} (${tipoLegivel(lig.tipo)}, ${periodo}): ${citar(afirmacao, nums)} Limite: ${limite}`
}

function filtrarLigacoes(item: RadarItem, op: OpcoesCorte, descartes: string[]): RadarLigacao[] {
  const saida: RadarLigacao[] = []
  const usados = new Set<string>()
  let nLig = 0
  let nHip = 0
  for (const lig of [...item.ligacoes, ...item.hipoteses].sort(comparar)) {
    const hip = lig.grau === 'hipotese'
    if (hip ? nHip >= op.hip : nLig >= op.lig) continue
    if (usados.has(lig.para) || lig.fontes.length === 0) continue
    const fontes = lig.fontes.slice(0, op.fontes)
    const plana = linhaPlana(lig, fontes.map((_, i) => i + 1))
    if (!plana) {
      descartes.push(`item ${item.id}: ligação descartada (corte)`)
      continue
    }
    const vs = lintRadarTexto(textoParaLint(plana, lig))
    if (vs.length) {
      descartes.push(`item ${item.id}: ligação descartada (${codigos(vs)})`)
      continue
    }
    usados.add(lig.para)
    saida.push({ ...lig, fontes })
    if (hip) nHip++
    else nLig++
  }
  return saida
}

function selecionar(payload: RadarPayload, op: OpcoesCorte): { selecoes: Selecao[]; avisos: string[]; descartes: string[] } {
  const avisos: string[] = []
  const descartes: string[] = []
  const selecoes: Selecao[] = []
  for (const item of payload.itens) {
    const tituloOmitido = lintRadarTexto(item.titulo).length > 0
    if (tituloOmitido) avisos.push(`item ${item.id}: título omitido pelo filtro editorial`)
    const quem: RadarQuem[] = []
    for (const q of item.quem) {
      if (q.tipo === 'familia') {
        avisos.push(`item ${item.id}: entidade de tipo familia omitida`)
        continue
      }
      if (lintRadarTexto(q.nome).length) {
        avisos.push(`item ${item.id}: nome omitido pelo filtro editorial`)
        continue
      }
      quem.push(q)
    }
    selecoes.push({ item, tituloOmitido, quem, ligacoes: filtrarLigacoes(item, op, descartes) })
  }
  return { selecoes, avisos, descartes }
}

function textoParaLint(plana: string, lig: RadarLigacao): string {
  if (lig.grau !== 'documentado' || !TIPOS_CONTROLE.has(lig.tipo)) return plana
  const corte = plana.indexOf('):')
  if (corte < 0) return plana
  const cabeca = plana.slice(0, corte).replace(/controle acion[aá]rio|controle societ[aá]rio|participa[cç][aã]o majorit[aá]ria/gi, '')
  return cabeca + plana.slice(corte)
}

function rotuloFonte(titulo: string, editor: string, reserva: string): string {
  const bruto = editor ? `${titulo} — ${editor}` : titulo
  if (lintRadarTexto(bruto).length === 0) return bruto
  if (lintRadarTexto(reserva).length === 0) return reserva
  return 'Fonte registrada'
}

function indiceFontes(selecoes: Selecao[]): Map<string, FonteGlobal> {
  const mapa = new Map<string, FonteGlobal>()
  const porUrl = new Map<string, FonteGlobal>()
  const registrar = (url: string, rotulo: string) => {
    const ja = porUrl.get(url)
    if (ja) return ja
    const fonte: FonteGlobal = { url, rotulo, n: porUrl.size + 1 }
    porUrl.set(url, fonte)
    return fonte
  }
  for (const sel of selecoes) {
    const reserva = sel.tituloOmitido ? 'Matéria do dia' : 'Matéria do dia'
    const rotulo = sel.tituloOmitido
      ? rotuloFonte('Matéria do dia', sel.item.veiculo, 'Fonte registrada')
      : rotuloFonte(sel.item.titulo, sel.item.veiculo, 'Matéria do dia')
    registrar(sel.item.link, rotulo)
    for (const lig of sel.ligacoes) {
      for (const f of lig.fontes) registrar(f.url, rotuloFonte(f.titulo, f.editor, 'Fonte registrada'))
    }
  }
  for (const fonte of porUrl.values()) mapa.set(fonte.url, fonte)
  return mapa
}

function linhaHtml(lig: RadarLigacao, nums: number[]): string {
  const plana = linhaPlana(lig, nums)
  if (!plana) throw new Error('formato_impossivel')
  const afirmacao = cortarNaFrase(lig.afirmacao, 320)!
  const limite = cortarNaFrase(lig.limite.trim() || 'Limite não informado no registro.', 320)!
  const grau = GRAU_ROTULO[lig.grau]
  const periodo = lig.periodo.trim() || 'sem período'
  const citada = citar(afirmacao, nums)
  return `• <i>${grau}</i> — ${esc(lig.de)} → ${esc(lig.para)} (${esc(tipoLegivel(lig.tipo))}, ${esc(periodo)}): ${esc(citada)} Limite: ${esc(limite)}`
}

function htmlItem(sel: Selecao, fontes: Map<string, FonteGlobal>, numero: number): string {
  const item = sel.item
  const linhas: string[] = []
  if (sel.tituloOmitido) {
    const nomes = sel.quem.map((q) => q.nome).join(', ') || 'entidades citadas na base'
    linhas.push(`<b>${numero}.</b> ${esc(item.veiculo)} publicou matéria sobre ${esc(nomes)} (título omitido pelo filtro editorial).`)
  } else {
    linhas.push(`<b>${numero}. «${esc(item.titulo)}»</b>`)
  }
  const nNoticia = fontes.get(item.link)?.n
  if (!nNoticia) throw new Error('formato_impossivel')
  const cobertos = item.tambem.filter((nome) => lintRadarTexto(nome).length === 0)
  let fato = `${esc(item.veiculo)} noticiou em ${ddmm(item.data)} [${nNoticia}]`
  if (cobertos.length === 1) fato += `; também cobriram: ${esc(cobertos[0])}`
  else if (cobertos.length === 2) fato += `; também cobriram: ${esc(cobertos[0])}, ${esc(cobertos[1])}`
  else if (cobertos.length > 2) fato += `; também cobriram: ${esc(cobertos[0])}, ${esc(cobertos[1])} (+${cobertos.length - 2})`
  linhas.push(`${fato}.`)
  if (sel.quem.length) {
    const nomes = sel.quem.map((q) => `${esc(q.nome)} (${q.n_relacoes} relações registradas)`).join(', ')
    linhas.push(`Na base: ${nomes}.`)
  } else {
    linhas.push('Na base: nenhuma entidade elegível.')
  }
  if (sel.ligacoes.length === 0) linhas.push('sem ligação documentada elegível hoje.')
  for (const lig of sel.ligacoes) {
    const nums = lig.fontes.map((f) => fontes.get(f.url)?.n).filter((n): n is number => typeof n === 'number')
    linhas.push(linhaHtml(lig, nums))
  }
  return linhas.join('\n')
}

function cabecalho(payload: RadarPayload): string {
  return [
    '<b>Radar diário · Códigos do Poder</b>',
    dataExtensoPt(payload.dia),
    '',
    `<b>Como ler.</b> <i>Documentado</i> (fonte primária/institucional). <i>Indicado</i> (fonte secundária ou confiança média). <i>Hipótese</i> (leitura a testar, nunca afirmada como fato).`,
    TEXTO_CONTEXTO,
  ].join('\n')
}

function rodape(payload: RadarPayload): string {
  const b = payload.base
  return `Gerado às ${horaCuiaba(payload.gerado_em)} (Cuiabá). Base: ${milhar(b.entidades)} entidades, ${milhar(b.relacoes)} relações, ${milhar(b.fontes)} fontes.\n${TEXTO_RODAPE}`
}

function montarUnidades(payload: RadarPayload, selecoes: Selecao[]): string[] {
  const fontes = indiceFontes(selecoes)
  const unidades = [cabecalho(payload)]
  selecoes.forEach((sel, i) => unidades.push(htmlItem(sel, fontes, i + 1)))
  unidades.push('<b>Fontes</b>')
  const lista = [...fontes.values()].sort((a, b) => a.n - b.n)
  for (const f of lista) {
    const rotulo = esc(f.rotulo)
    unidades.push(`[${f.n}] <a href="${escHref(f.url)}">${rotulo}</a>`)
  }
  unidades.push(rodape(payload))
  return unidades
}

function ajustar(payload: RadarPayload, selecoes: Selecao[]): string[] | null {
  const atual = selecoes.map((s) => ({ ...s, ligacoes: [...s.ligacoes] }))
  for (let volta = 0; volta < 80; volta++) {
    const unidades = montarUnidades(payload, atual)
    const idx = unidades.findIndex((u) => u.length > TETO_UNIDADE)
    if (idx < 0) return unidades
    const itemIdx = idx - 1
    if (itemIdx < 0 || itemIdx >= atual.length || atual[itemIdx].ligacoes.length === 0) return null
    atual[itemIdx].ligacoes.pop()
  }
  return null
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
  for (let volta = 0; volta < 6; volta++) {
    const { selecoes, avisos, descartes } = selecionar(payload, op)
    const unidades = ajustar(payload, selecoes)
    if (unidades) {
      const partes = embalar(unidades)
      if (partes.length <= 6 && partes.every((p) => p.length <= 4096)) {
        const violacoes = lintRadarPartes(partes)
        if (violacoes.length) throw new RadarLintError(violacoes)
        return { partes, avisos, descartes }
      }
    }
    const prox = encolher(op)
    if (!prox) break
    op = prox
  }
  throw new Error('formato_impossivel')
}
