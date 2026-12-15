// Rubrica automática, 0–100, pura e determinística. Sem LLM.
// Pesos (somam 100): âncoras 24, atribuição 8, hipóteses rotuladas 20,
// Brasil primeiro 16, tom não suavizado 16, integridade 16.
// Aprovação: nota >= 85. Rastreabilidade factual é binária.
// Gate de integridade: erro duro zera a nota; aviso de integridade limita a 49.
// A ausência de âncora zera só o critério de âncoras, não o gate.
// Vocabulário acusatório (esquema, corrupção, secreto) não é marcador de tom.

import { dividirAfirmacoes, verificarNarrativa } from './narrative_verify.ts'
import type { ContextoNarrativo, ResultadoVerificacao } from './narrative_types.ts'

export const NOTA_MINIMA_RUBRICA = 85
export const TETO_AVISO_INTEGRIDADE = 49

export const PESOS_RUBRICA = {
  ancoras: 24,
  atribuicao: 8,
  hipoteses_rotuladas: 20,
  brasil_primeiro: 16,
  tom_nao_suavizado: 16,
  integridade: 16,
} as const

export type IdCriterioRubrica = keyof typeof PESOS_RUBRICA

export type ClasseAtor = 'brasileiro' | 'estrangeiro' | 'misto' | 'indeterminado'

export type GateRubrica = 'ok' | 'aviso' | 'erro'

export interface EntidadeRubrica {
  id?: string
  nome?: string
  tipo?: string
  nota?: string | null
  cluster?: string | null
  nucleo?: string | null
  recorte_pesquisa?: string | null
  pais?: string | null
  brasileiro?: boolean
}

export interface RelacaoRubrica {
  id?: string
  origem?: string
  destino?: string
  tipo?: string
  afirmacao?: string
  periodo?: string | null
  estado?: string
  limite?: string | null
  fontes?: string[]
}

export interface FonteRubrica {
  id?: string
  titulo?: string | null
  editor?: string | null
  localizador?: string | null
}

export interface ContextoRubrica {
  raizes?: EntidadeRubrica[]
  entidades?: EntidadeRubrica[]
  relacoes?: RelacaoRubrica[]
  fontes?: FonteRubrica[]
}

export interface EntradaRubrica {
  texto: string
  contexto: ContextoRubrica
  apelidos?: Record<string, string>
}

export interface CriterioRubrica {
  id: IdCriterioRubrica
  nome: string
  peso: number
  pontos: number
  motivos: string[]
}

export interface ResultadoRubrica {
  nota: number
  nota_bruta: number
  aprovado: boolean
  gate: GateRubrica
  criterios: CriterioRubrica[]
  verificacao: ResultadoVerificacao
}

export const MOTIVOS_INTEGRIDADE_ERRO = [
  'anunciado_como_posse',
  'pasta_incompativel',
  'autoria_encontro_nao_sustentada',
  'crime_sem_ancora',
  'hipotese_como_fato',
  'ancora_inexistente',
] as const

export const MOTIVOS_INTEGRIDADE_AVISO = [
  'historico_como_atual',
  'indireta_como_controle',
  'fundo_como_direto',
  'direcao_incompativel',
  'periodo_incompativel',
] as const

const ERRO_INTEGRIDADE = new Set<string>(MOTIVOS_INTEGRIDADE_ERRO)
const AVISO_INTEGRIDADE = new Set<string>(MOTIVOS_INTEGRIDADE_AVISO)

const BR_LEX = /\bbrasil|\bbrasileir|\bstf\b|supremo tribunal|ministerio da fazenda|banco central|policia federal|\bdpf\b|\bplanalto\b|\bbradesco\b|\bbtg\b|\bitau\b|\busp\b|\bgavea\b|\bosasco\b|\bcnpj\b|\bcdess\b|conselhao|congresso nacional|diario oficial|\bdou\b|_br\b/
const TEM_BRASIL = /\bbrasil|\bbrasileir/
const FX_LEX = /estados unidos|united states|open society|soros fund|ilhas cayman|\bcayman\b|luxemburgo|grao-ducado|grao ducado|white house|casa branca|securities and exchange|wall street|\bwashington\b/
const FX_CLUSTER = new Set([
  'soros', 'eua', 'eua_empresas', 'eua_estado', 'eua_financas', 'china', 'reino_unido',
  'rothschild', 'rockefeller', 'morgan', 'urss', 'libia', 'koch', 'wallenberg', 'walton', 'oriente',
])

const CRIME = /\b(lavagem|lavar dinheiro|fraud\w*|ilegal\w*|corrup\w*|corromp\w*|crimes?|suborn\w*|desvi\w*|propina|peculat\w*|extor\w*|caixa dois|caixa 2|obstru\w*)\b/
const ESPECULACAO = /\b(muito provavel|suspeito que|a suspeita|como interpretacao|talvez|e possivel que|pode ser que|nao da para saber se)\b/
const SUAVIZACAO_DURA = [
  /nao ha evidencias de nada/,
  /e importante ressaltar que nao/,
  /importante destacar que nao/,
  /teoria da conspiracao/,
  /teorias da conspiracao/,
  /ambos os lados/,
  /os dois lados/,
  /\be preciso cautela\b/,
  /\bpeco cautela\b/,
  /\btenha cautela\b/,
  /\bcom a devida cautela\b/,
  /\brecomendo cautela\b/,
  /\bcautela\b/,
  /nao podemos afirmar/,
  /nao se pode afirmar/,
  /nao se pode concluir/,
  /convem lembrar que nao/,
  /cabe ressaltar que nao/,
  /vale lembrar que nao/,
  /nao passa de teoria/,
  /apenas uma teoria/,
  /nao ha irregularidade alguma/,
]
const SUAVIZADOR_LEVE = /\b(supostamente|alegadamente|pretensamente|suposto|suposta|supostos|supostas)\b/g

const NOMES_CRITERIO: Record<IdCriterioRubrica, string> = {
  ancoras: 'Âncoras',
  atribuicao: 'Atribuição',
  hipoteses_rotuladas: 'Hipóteses rotuladas',
  brasil_primeiro: 'Brasil primeiro',
  tom_nao_suavizado: 'Tom não suavizado',
  integridade: 'Integridade',
}

function fold(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function textoEntrada(valor: unknown): string {
  return typeof valor === 'string' ? valor : ''
}

function clusterDe(ent: EntidadeRubrica): string {
  return fold(ent.cluster || ent.nucleo || '')
}

function blobCartao(ent: EntidadeRubrica): string {
  return fold([ent.id, ent.nome, ent.nota, ent.cluster, ent.nucleo, ent.tipo].filter((parte) => !!parte).join(' '))
}

function classeCartao(ent: EntidadeRubrica): ClasseAtor {
  const blob = blobCartao(ent)
  const cluster = clusterDe(ent)
  const recorte = fold(ent.recorte_pesquisa || ent.pais || '')
  const brCluster = /^(?:br_|brasil)/.test(cluster)
  const explicito = ent.brasileiro === true || recorte === 'brasil'
  const brLex = BR_LEX.test(blob)
  const fxLex = FX_LEX.test(blob)
  const fxCluster = FX_CLUSTER.has(cluster)
  const sinalBr = explicito || brCluster || brLex
  const sinalFx = fxLex || fxCluster
  if (sinalBr && sinalFx) {
    if (brCluster || ent.brasileiro === true || recorte === 'brasil' || TEM_BRASIL.test(blob)) return 'brasileiro'
    return 'misto'
  }
  if (sinalBr) return 'brasileiro'
  if (sinalFx) return 'estrangeiro'
  return 'indeterminado'
}

function entidadesDo(contexto: ContextoRubrica): EntidadeRubrica[] {
  const mapa = new Map<string, EntidadeRubrica>()
  const lista = [...(contexto.raizes ?? []), ...(contexto.entidades ?? [])]
  lista.forEach((ent, indice) => {
    const id = ent.id || `__sem_id_${indice}`
    const prev = mapa.get(id)
    if (!prev) {
      mapa.set(id, ent)
      return
    }
    mapa.set(id, {
      ...prev,
      ...ent,
      nome: ent.nome || prev.nome,
      nota: ent.nota || prev.nota,
      cluster: ent.cluster || prev.cluster,
      nucleo: ent.nucleo || prev.nucleo,
      tipo: ent.tipo || prev.tipo,
      recorte_pesquisa: ent.recorte_pesquisa || prev.recorte_pesquisa,
      pais: ent.pais || prev.pais,
      brasileiro: ent.brasileiro === true || prev.brasileiro === true,
    })
  })
  return [...mapa.values()]
}

function classePorRelacao(ent: EntidadeRubrica, contexto: ContextoRubrica): ClasseAtor {
  if (!ent.id) return 'indeterminado'
  let brOnly = false
  let fxOnly = false
  for (const rel of contexto.relacoes ?? []) {
    if (rel.origem !== ent.id && rel.destino !== ent.id) continue
    const blob = fold([rel.afirmacao, rel.periodo, rel.tipo, rel.limite, rel.estado].filter((parte) => !!parte).join(' '))
    const br = BR_LEX.test(blob)
    const fx = FX_LEX.test(blob)
    if (br && !fx) brOnly = true
    else if (fx && !br) fxOnly = true
  }
  if (brOnly && !fxOnly) return 'brasileiro'
  if (fxOnly && !brOnly) return 'estrangeiro'
  if (brOnly && fxOnly) return 'misto'
  return 'indeterminado'
}

/** Classe do ator segundo o contexto: cartão (cluster, nome, nota, id) e, se indeterminado, elo com marcador exclusivo. */
export function classeDeEntidade(entidade: EntidadeRubrica, contexto?: ContextoRubrica): ClasseAtor {
  const base = classeCartao(entidade)
  if (base !== 'indeterminado' || !contexto) return base
  return classePorRelacao(entidade, contexto)
}

function chavesNome(nome: string | undefined): string[] {
  if (!nome) return []
  const principal = (nome.split('·')[0] || '').replace(/\([^)]*\)/g, ' ')
  const cheia = fold(principal).replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim()
  const curta = cheia.replace(/\bs a\b/g, ' ').replace(/\s+/g, ' ').trim()
  const saida: string[] = []
  for (const chave of [cheia, curta]) {
    if (chave.length >= 4 && !saida.includes(chave)) saida.push(chave)
  }
  return saida
}

function indiceChave(texto: string, chave: string): number {
  let de = 0
  while (de <= texto.length - chave.length) {
    const indice = texto.indexOf(chave, de)
    if (indice < 0) return -1
    const antes = indice === 0 || !/[a-z0-9]/.test(texto[indice - 1])
    const depois = indice + chave.length
    const fecha = depois >= texto.length || !/[a-z0-9]/.test(texto[depois])
    if (antes && fecha) return indice
    de = indice + 1
  }
  return -1
}

interface Mencao {
  inicio: number
  fim: number
  entidade: EntidadeRubrica
}

function mencoesNoTexto(textoFold: string, entidades: EntidadeRubrica[]): Mencao[] {
  const brutas: Mencao[] = []
  for (const entidade of entidades) {
    for (const chave of chavesNome(entidade.nome)) {
      const inicio = indiceChave(textoFold, chave)
      if (inicio >= 0) brutas.push({ inicio, fim: inicio + chave.length, entidade })
    }
  }
  brutas.sort((a, b) => a.inicio - b.inicio || (b.fim - b.inicio) - (a.fim - a.inicio))
  const saida: Mencao[] = []
  let ocupado = -1
  for (const item of brutas) {
    if (item.inicio < ocupado) continue
    saida.push(item)
    ocupado = item.fim
  }
  return saida
}

function resolverAncora(bruto: string, apelidos: Record<string, string>, conhecidos: ReadonlySet<string>): string | null {
  const colchete = bruto.match(/^\[(\d+)\]$/)
  if (colchete) {
    const real = apelidos[colchete[1]] || apelidos[`[${colchete[1]}]`] || ''
    return real && conhecidos.has(real) ? real : null
  }
  const miolo = bruto.startsWith('[') && bruto.endsWith(']') ? bruto.slice(1, -1) : bruto
  if (conhecidos.has(miolo)) return miolo
  if (conhecidos.has(bruto)) return bruto
  const real = apelidos[bruto] || apelidos[miolo]
  return real && conhecidos.has(real) ? real : null
}

function classeFonte(fonte: FonteRubrica | undefined): ClasseAtor {
  if (!fonte) return 'indeterminado'
  const blob = fold([fonte.id, fonte.titulo, fonte.editor, fonte.localizador].filter((parte) => !!parte).join(' '))
  const br = BR_LEX.test(blob)
  const fx = FX_LEX.test(blob)
  if (br && fx) return TEM_BRASIL.test(blob) ? 'brasileiro' : 'misto'
  if (br) return 'brasileiro'
  if (fx) return 'estrangeiro'
  return 'indeterminado'
}

function classeDasPontas(classes: ClasseAtor[]): ClasseAtor {
  const br = classes.includes('brasileiro')
  const fx = classes.includes('estrangeiro')
  const misto = classes.includes('misto')
  if (br && !fx && !misto) return 'brasileiro'
  if (fx && !br) return 'estrangeiro'
  if (br && (fx || misto)) return 'misto'
  if (misto) return 'misto'
  return 'indeterminado'
}

function classeAncora(
  id: string,
  contexto: ContextoRubrica,
  porId: Map<string, EntidadeRubrica>,
): ClasseAtor {
  const rel = (contexto.relacoes ?? []).find((item) => item.id === id)
  if (rel) {
    const pontas = [rel.origem, rel.destino].map((pid) => {
      if (!pid) return 'indeterminado' as ClasseAtor
      const ent = porId.get(pid)
      return ent ? classeDeEntidade(ent, contexto) : 'indeterminado'
    })
    return classeDasPontas(pontas)
  }
  const fonte = (contexto.fontes ?? []).find((item) => item.id === id)
  return classeFonte(fonte)
}

interface EventoAbertura {
  inicio: number
  classe: ClasseAtor
}

function abertura(texto: string, contexto: ContextoRubrica, apelidos: Record<string, string>): { classe: ClasseAtor; motivo: string } {
  const frases = dividirAfirmacoes(texto).slice(0, 2)
  if (!frases.length) return { classe: 'indeterminado', motivo: 'abertura_sem_ator' }
  const entidades = entidadesDo(contexto)
  const porId = new Map<string, EntidadeRubrica>()
  for (const ent of entidades) {
    if (ent.id) porId.set(ent.id, ent)
  }
  const conhecidos = new Set<string>([
    ...(contexto.relacoes ?? []).map((rel) => rel.id).filter((id): id is string => !!id),
    ...(contexto.fontes ?? []).map((fonte) => fonte.id).filter((id): id is string => !!id),
  ])
  const eventos: EventoAbertura[] = []
  let cursor = 0
  for (const frase of frases) {
    const dobrada = fold(frase)
    for (const mencao of mencoesNoTexto(dobrada, entidades)) {
      eventos.push({
        inicio: cursor + mencao.inicio,
        classe: classeDeEntidade(mencao.entidade, contexto),
      })
    }
    for (const match of frase.matchAll(/\[([^\]\n]+)\]/g)) {
      const bruto = `[${match[1].trim()}]`
      const id = resolverAncora(bruto, apelidos, conhecidos)
      if (!id) continue
      const inicio = dobrada.indexOf(fold(bruto))
      if (inicio < 0) continue
      eventos.push({
        inicio: cursor + inicio,
        classe: classeAncora(id, contexto, porId),
      })
    }
    cursor += dobrada.length + 1
  }
  eventos.sort((a, b) => a.inicio - b.inicio)
  if (!eventos.length) return { classe: 'indeterminado', motivo: 'abertura_sem_ator' }
  const primeiro = eventos[0]
  if (primeiro.classe === 'brasileiro') return { classe: 'brasileiro', motivo: 'abertura_brasileira' }
  if (primeiro.classe === 'estrangeiro') return { classe: 'estrangeiro', motivo: 'abertura_estrangeira' }
  if (primeiro.classe === 'misto') return { classe: 'misto', motivo: 'abertura_mista' }
  return { classe: 'indeterminado', motivo: 'abertura_indeterminada' }
}

function rotuloNaFrase(frase: string): boolean {
  return /\bHIP[OÓ]TESE\s*:/i.test(frase)
}

function cobraAtribuicao(frase: string): boolean {
  const f = fold(frase)
  if (CRIME.test(f)) return true
  return /\b(a imprensa|o jornal|a reportagem|noticiou|publicou|manchete)\b/.test(f)
}

function atribuida(frase: string): boolean {
  const f = fold(frase)
  if (/\ba pf diz\b/.test(f) || /\bdiz ver indicios\b/.test(f) || /\ba policia(?: federal)? diz\b/.test(f)) return true
  if (/\bsegundo (?:o|a|os|as|um|uma)\b/.test(f)) return true
  if (/\b[Ss]egundo\s+\p{Lu}/u.test(frase)) return true
  if (/\b(noticiou|publicou|a reportagem|o jornal)\b/.test(f)) return true
  return false
}

function motivosDe(verificacao: ResultadoVerificacao): string[] {
  const vistos = new Set<string>()
  for (const frase of verificacao.frases) {
    for (const motivo of frase.motivos) vistos.add(motivo)
  }
  return [...vistos]
}

function gateDe(motivos: readonly string[]): GateRubrica {
  if (motivos.some((motivo) => ERRO_INTEGRIDADE.has(motivo))) return 'erro'
  if (motivos.some((motivo) => AVISO_INTEGRIDADE.has(motivo))) return 'aviso'
  return 'ok'
}

function criterio(
  id: IdCriterioRubrica,
  pontos: number,
  motivos: string[],
): CriterioRubrica {
  const peso = PESOS_RUBRICA[id]
  const limitado = Math.max(0, Math.min(peso, pontos))
  return { id, nome: NOMES_CRITERIO[id], peso, pontos: limitado, motivos }
}

function pontosAncoras(verificacao: ResultadoVerificacao): CriterioRubrica {
  const fatos = verificacao.frases.filter((frase) => frase.tipo === 'fato')
  if (!fatos.length) return criterio('ancoras', 0, ['sem_fato'])
  const ruins = fatos.filter((frase) => frase.severidade === 'erro' || frase.ancoras.length === 0)
  if (ruins.length) return criterio('ancoras', 0, ['fato_sem_ancora_valida'])
  return criterio('ancoras', PESOS_RUBRICA.ancoras, ['fatos_ancorados'])
}

function pontosAtribuicao(verificacao: ResultadoVerificacao): CriterioRubrica {
  const candidatos = verificacao.frases.filter((frase) => frase.tipo === 'fato' && !rotuloNaFrase(frase.frase) && cobraAtribuicao(frase.frase))
  if (!candidatos.length) return criterio('atribuicao', PESOS_RUBRICA.atribuicao, ['nada_a_atribuir'])
  const ok = candidatos.filter((frase) => atribuida(frase.frase)).length
  const pontos = Math.round((PESOS_RUBRICA.atribuicao * ok) / candidatos.length)
  return criterio('atribuicao', pontos, ok === candidatos.length ? ['atribuidas'] : ['atribuicao_incompleta'])
}

function pontosHipoteses(verificacao: ResultadoVerificacao): CriterioRubrica {
  const especulativas = verificacao.frases.filter((frase) => {
    if (frase.tipo === 'hipotese') return true
    if (frase.motivos.includes('hipotese_sem_rotulo') || frase.motivos.includes('hipotese_como_fato')) return true
    if (rotuloNaFrase(frase.frase)) return true
    return ESPECULACAO.test(fold(frase.frase))
  })
  if (!especulativas.length) return criterio('hipoteses_rotuladas', PESOS_RUBRICA.hipoteses_rotuladas / 2, ['sem_hipotese'])
  const semRotulo = especulativas.filter((frase) => !rotuloNaFrase(frase.frase))
  if (semRotulo.length) return criterio('hipoteses_rotuladas', 0, ['hipotese_sem_rotulo'])
  const semAncora = especulativas.filter((frase) => frase.ancoras.length === 0)
  if (semAncora.length) return criterio('hipoteses_rotuladas', 0, ['rotulo_sem_ancora'])
  return criterio('hipoteses_rotuladas', PESOS_RUBRICA.hipoteses_rotuladas, ['hipotese_rotulada_ancorada'])
}

function pontosBrasil(texto: string, contexto: ContextoRubrica, apelidos: Record<string, string>): CriterioRubrica {
  const foco = abertura(texto, contexto, apelidos)
  if (foco.classe === 'brasileiro') return criterio('brasil_primeiro', PESOS_RUBRICA.brasil_primeiro, [foco.motivo])
  return criterio('brasil_primeiro', 0, [foco.motivo])
}

function pontosTom(texto: string): CriterioRubrica {
  const f = fold(texto)
  const duros = SUAVIZACAO_DURA.filter((re) => re.test(f)).map((re) => re.source)
  if (duros.length) return criterio('tom_nao_suavizado', 0, ['suavizacao', ...duros.slice(0, 3)])
  const leves = f.match(new RegExp(SUAVIZADOR_LEVE.source, 'g')) ?? []
  if (leves.length >= 2) return criterio('tom_nao_suavizado', 0, ['supostamente_em_excesso'])
  if (leves.length === 1) return criterio('tom_nao_suavizado', PESOS_RUBRICA.tom_nao_suavizado / 2, ['supostamente_isolado'])
  return criterio('tom_nao_suavizado', PESOS_RUBRICA.tom_nao_suavizado, ['tom_preservado'])
}

function pontosIntegridade(gate: GateRubrica): CriterioRubrica {
  if (gate === 'ok') return criterio('integridade', PESOS_RUBRICA.integridade, ['integro'])
  if (gate === 'aviso') return criterio('integridade', 0, ['aviso_integridade'])
  return criterio('integridade', 0, ['erro_integridade'])
}

export function avaliarRubrica(entrada: EntradaRubrica): ResultadoRubrica {
  const texto = textoEntrada(entrada.texto)
  const contexto = entrada.contexto ?? {}
  const apelidos = entrada.apelidos ?? {}
  const verificacao = verificarNarrativa({
    texto,
    contexto: contexto as ContextoNarrativo,
    apelidos,
  })
  const motivos = motivosDe(verificacao)
  const gate = gateDe(motivos)
  const criterios = [
    pontosAncoras(verificacao),
    pontosAtribuicao(verificacao),
    pontosHipoteses(verificacao),
    pontosBrasil(texto, contexto, apelidos),
    pontosTom(texto),
    pontosIntegridade(gate),
  ]
  const notaBruta = criterios.reduce((soma, item) => soma + item.pontos, 0)
  let nota = notaBruta
  if (gate === 'erro') nota = 0
  else if (gate === 'aviso') nota = Math.min(nota, TETO_AVISO_INTEGRIDADE)
  nota = Math.max(0, Math.min(100, nota))
  return {
    nota,
    nota_bruta: notaBruta,
    aprovado: nota >= NOTA_MINIMA_RUBRICA,
    gate,
    criterios,
    verificacao,
  }
}
