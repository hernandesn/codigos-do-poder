// Contratos do motor narrativo (plano, seções 3–5).
// A salvaguarda é estrutural: hipótese com rótulo e âncora; fato com elo/fonte do contexto.
// O tom acusatório não é um campo de censura.

export type FuncaoNarrativa =
  | 'alvo'
  | 'articulador'
  | 'peca'
  | 'financiador'
  | 'intermediario'
  | 'beneficiario'
  | 'adversario'
  | 'instituicao'
  | 'protagonista'

export type BlocoNarrativo =
  | 'gancho'
  | 'fato_ancora'
  | 'virada'
  | 'escalada'
  | 'rede'
  | 'cronologia'
  | 'revelacao'
  | 'motivo'
  | 'conclusao'
  | 'cta'

export type EstadoHipotese = 'aberta' | 'reforcada' | 'enfraquecida' | 'refutada'

export interface Fato {
  /** Id do elo (relação) no grafo. Alias "[n]" só enquanto não resolvido. */
  id: string
  /** Apelido "[n]" visto pelo modelo, quando o recorte foi apelidado. */
  apelido?: string
  fontes: string[]
  periodo: string
  afirmacao: string
  origem?: string
  destino?: string
  tipo?: string
  direcao?: string
  estado?: string
  resolvido?: boolean
}

export interface Ancora {
  elo_id?: string
  fato_id?: string
  fontes: string[]
}

export interface Hipotese {
  id: string
  /** Rótulo explícito na prosa, por exemplo "HIPÓTESE:". */
  rotulo: string
  enunciado: string
  mecanismo: string
  ancoras: Ancora[]
  previsao_verificavel: string
  o_que_derrubaria: string
  confianca?: 'baixa' | 'media' | 'alta'
  estado?: EstadoHipotese
}

export interface Personagem {
  id: string
  nome: string
  funcao: FuncaoNarrativa
  elos: string[]
}

export interface MapaPrint {
  cena: number
  fonte_id: string
  porque: string
  recorte?: string
  veiculo?: string
}

export interface Cena {
  ordem: number
  bloco: BlocoNarrativo
  fala: string
  gancho?: string
  escalada?: string
  revelacao?: string
  cta?: string
  personagens: string[]
  fatos: string[]
  fontes: string[]
  print?: { fonte_id: string; recorte?: string; veiculo?: string }
  duracao_s?: number
}

export interface Roteiro {
  tese: string
  gancho: string
  cenas: Cena[]
  fala_limpa: string
  mapa_prints: MapaPrint[]
  palavras?: number
}

export type SeveridadeVerificacao = 'ok' | 'aviso' | 'erro'

export type TipoFrase = 'fato' | 'hipotese' | 'gancho' | 'cta' | 'narrativa' | 'pergunta'

export interface FraseVerificada {
  indice: number
  frase: string
  tipo: TipoFrase
  ancoras: string[]
  ancoras_brutas: string[]
  severidade: SeveridadeVerificacao
  motivos: string[]
}

export interface ResultadoVerificacao {
  aprovado: boolean
  frases: FraseVerificada[]
  erros: FraseVerificada[]
  avisos: FraseVerificada[]
}

export interface ContextoNarrativo {
  raizes?: Array<{ id?: string; nome?: string }>
  entidades?: Array<{ id?: string; nome?: string }>
  relacoes?: Array<{
    id?: string
    origem?: string
    destino?: string
    tipo?: string
    afirmacao?: string
    periodo?: string | null
    estado?: string
    fontes?: string[]
  }>
  fontes?: Array<{ id?: string; titulo?: string | null; editor?: string | null; localizador?: string | null }>
}

export const FUNCOES_NARRATIVAS: readonly FuncaoNarrativa[] = [
  'alvo', 'articulador', 'peca', 'financiador', 'intermediario',
  'beneficiario', 'adversario', 'instituicao', 'protagonista',
]

export const BLOCOS_NARRATIVOS: readonly BlocoNarrativo[] = [
  'gancho', 'fato_ancora', 'virada', 'escalada', 'rede', 'cronologia',
  'revelacao', 'motivo', 'conclusao', 'cta',
]

export function rotuloExplicito(texto: string | undefined | null): boolean {
  return typeof texto === 'string' && /\bHIP[OÓ]TESE\s*:/i.test(texto)
}

export function funcaoNarrativa(valor: unknown): FuncaoNarrativa {
  return typeof valor === 'string' && (FUNCOES_NARRATIVAS as readonly string[]).includes(valor)
    ? valor as FuncaoNarrativa
    : 'peca'
}

export function blocoNarrativo(valor: unknown): BlocoNarrativo | null {
  return typeof valor === 'string' && (BLOCOS_NARRATIVOS as readonly string[]).includes(valor)
    ? valor as BlocoNarrativo
    : null
}
