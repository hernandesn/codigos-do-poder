// Adaptador mínimo para as RPCs de busca em grafo multissalto e fichas densas (migração 016).
// Usa a conexão postgres.js (chat_fn) com template sql parametrizado, sem alterar chat_core.ts nem ChatDb.

import type postgres from 'npm:postgres@3.4.9'

export type GrafoSql = ReturnType<typeof postgres>

export interface GrafoRaiz {
  id: string
  nome: string
  tipo: string
}

export interface GrafoParametros {
  max_saltos: number
  max_caminhos: number
  por_par: number
  max_raizes: number
  max_entrada: number
  vizinhanca_por_raiz: number
  leque_max: number
  hub_grau_max: number
}

export interface GrafoPeriodo {
  inicio: number | null
  fim: number | null
}

export interface GrafoCaminho {
  par: [string, string]
  saltos: number
  pontuacao: number
  nos: string[]
  elos: string[]
  intermediarios: GrafoRaiz[]
  confianca_minima: string
  periodo: GrafoPeriodo
  fontes_independentes: number
}

export interface GrafoVizinhancaElo {
  relationship_id: string
  vizinho: string
  relation_type: string
  weight: number
  confidence: string | null
  periodo: string | null
  pontuacao: number
}

export interface GrafoVizinhanca {
  raiz: string
  elos: GrafoVizinhancaElo[]
}

export interface GrafoPonteDocumental {
  tipo: 'ponte_documental'
  par: [string, string]
  relationship_id: string
  termo: string
  via: GrafoRaiz | null
  source_id: string
}

export interface GrafoCaminhosResult {
  versao: string
  raizes: GrafoRaiz[]
  parametros: GrafoParametros
  caminhos: GrafoCaminho[]
  vizinhanca: GrafoVizinhanca[]
  pontes_documentais: GrafoPonteDocumental[]
  relacoes: string[]
  truncado: boolean
}

export interface GrafoCaminhosOpts {
  maxSaltos?: number
  maxCaminhos?: number
  porPar?: number
}

export interface FichaEntidade {
  id: string
  nome: string
  tipo: string
}

export interface FichaPeriodo {
  label: string | null
  inicio: number | null
  fim: number | null
  start_raw: string | null
  end_raw: string | null
}

export interface FichaValor {
  amount: number | null
  currency: string | null
  amount_nature: string | null
  capital_pct: number | null
}

export interface FichaFonte {
  source_id: string
  title: string
  url: string
  publisher: string | null
  author: string | null
  source_type: string | null
  published_on: string | null
  published_year: number | null
  independence_assessment: string
}

export interface FichaEvidencia {
  evidence_id: string
  evidence_level: string
  trecho: string | null
  resumo: string | null
  localizador: string | null
  chave_independencia: string | null
  nota_verificacao: string | null
  fonte: FichaFonte
}

export interface FichaDensa {
  id: string
  origem: FichaEntidade
  destino: FichaEntidade
  relation_type: string
  weight: number
  periodo: FichaPeriodo
  epistemic_status: string
  review_status: string
  confidence: string | null
  assertion: string
  limitation: string | null
  valor: FichaValor | null
  evidencias: FichaEvidencia[]
  fontes_independentes: number
  fonte_unica: boolean
  sem_evidencia: boolean
  dossies: string[]
}

export interface DossieCompleto {
  case_id: string
  title: string
  period_label: string | null
  sphere: string | null
  actors: unknown[]
  mechanism: string | null
  intended_decision: string | null
  outcome: string | null
  beneficiaries: unknown[]
  competing_explanations: unknown[]
  conclusion: string | null
  limitations: unknown[]
  missing_documents: unknown[]
}

export interface FichasDensasResult {
  fichas: FichaDensa[]
  dossies: Record<string, DossieCompleto>
}

function parseJsonb<T>(value: unknown, fallback: T): T {
  if (typeof value === 'string') return JSON.parse(value) as T
  if (value && typeof value === 'object') return value as T
  return fallback
}

export async function grafoCaminhos(
  sql: GrafoSql,
  raizes: readonly string[],
  opts?: GrafoCaminhosOpts,
): Promise<GrafoCaminhosResult> {
  const maxSaltos = opts?.maxSaltos ?? 3
  const maxCaminhos = opts?.maxCaminhos ?? 40
  const porPar = opts?.porPar ?? 5
  const ids = [...raizes]
  const rows = await sql<{ result: unknown }[]>`
    select public.chat_grafo_caminhos(
      ${ids}::text[],
      ${maxSaltos}::integer,
      ${maxCaminhos}::integer,
      ${porPar}::integer
    ) as result
  `
  return parseJsonb<GrafoCaminhosResult>(rows[0]?.result, {
    versao: '016',
    raizes: [],
    parametros: {
      max_saltos: maxSaltos,
      max_caminhos: maxCaminhos,
      por_par: porPar,
      max_raizes: 6,
      max_entrada: 64,
      vizinhanca_por_raiz: 15,
      leque_max: 40,
      hub_grau_max: 150,
    },
    caminhos: [],
    vizinhanca: [],
    pontes_documentais: [],
    relacoes: [],
    truncado: false,
  })
}

export async function fichasDensas(
  sql: GrafoSql,
  relacoes: readonly string[],
  max = 60,
): Promise<FichasDensasResult> {
  const ids = [...relacoes]
  const rows = await sql<{ result: unknown }[]>`
    select public.chat_fichas_densas(
      ${ids}::text[],
      ${max}::integer
    ) as result
  `
  return parseJsonb<FichasDensasResult>(rows[0]?.result, {
    fichas: [],
    dossies: {},
  })
}
