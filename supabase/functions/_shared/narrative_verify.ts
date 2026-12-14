// Verificador por elo. Roda sobre o texto e o contexto efetivamente enviado.
// Frase declarativa com sujeito nomeado e verbo é fato: precisa de elo ou fonte.
// Erro: fato sem âncora, âncora fora do contexto, crime como fato sem documento que o sustente,
// anúncio dito como posse, Fazenda dita como Economia, encontro de terceiro dito como
// reunião exclusiva ou jantar de Esteves. Essas três não reprovam HIPÓTESE:, atribuição
// («segundo ...») nem negação («não foi ...»).
// Aviso: hipótese sem rótulo, rótulo sem âncora, e o resto da âncora que não sustenta
// (histórico como atual, indireta como controle, fundo como direto, período, direção).
// Hipótese dita como certeza no fechamento é erro.
// Tom acusatório ancorado não é motivo de reprovação. Código solto (B3, G20, PL 2720) não é âncora.

import type {
  ContextoNarrativo,
  FraseVerificada,
  ResultadoVerificacao,
  SeveridadeVerificacao,
  TipoFrase,
} from './narrative_types.ts'

export interface RelacaoVerificavel {
  id: string
  origem?: string
  destino?: string
  tipo?: string
  afirmacao?: string
  limite?: string | null
  periodo?: string
  estado?: string
  fontes?: string[]
  evidencias?: Array<{ excerpt_text?: string | null; passage_locator?: string | null }>
}

interface FonteVerificavel {
  id?: string
  titulo?: string | null
  editor?: string | null
  localizador?: string | null
  evidencias?: Array<{ excerpt_text?: string | null; passage_locator?: string | null }>
}

export interface EntradaVerificacao {
  texto: string
  contexto: ContextoNarrativo
  /** "1" ou "[1]" → id real no contexto. */
  apelidos?: Record<string, string>
}

interface AncoraResolvida {
  bruto: string
  id: string | null
}

function fold(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export function dividirAfirmacoes(texto: string): string[] {
  const limpo = texto.replace(/\s+/g, ' ').trim()
  if (!limpo) return []
  return limpo.split(/(?<=[.!?])\s+/).map((parte) => parte.trim()).filter(Boolean)
}

function temRotulo(frase: string): boolean {
  return /\bHIP[OÓ]TESE\s*:/i.test(frase)
}

const FUNCAO = new Set([
  'o', 'a', 'os', 'as', 'um', 'uma', 'uns', 'umas', 'ele', 'ela', 'eles', 'elas',
  'isso', 'isto', 'esse', 'essa', 'esses', 'essas', 'este', 'esta', 'estes', 'estas',
  'aquele', 'aquela', 'voce', 'voces', 'eu', 'tu', 'nos', 'quem', 'que', 'qual', 'quais',
  'quando', 'onde', 'como', 'se', 'mas', 'porem', 'contudo', 'entretanto', 'embora',
  'e', 'ou', 'nao', 'sim', 'tambem', 'ja', 'ainda', 'hoje', 'agora', 'ontem', 'entao',
  'assim', 'portanto', 'depois', 'antes', 'aqui', 'ali', 'la', 'porque', 'pois',
  'por', 'para', 'com', 'sem', 'de', 'do', 'da', 'dos', 'das', 'no', 'na', 'nos', 'nas',
  'em', 'ao', 'aos', 'muito', 'pouco', 'outro', 'outra', 'mesmo', 'mesma', 'todo', 'toda',
  'cada', 'nenhum', 'nenhuma', 'algum', 'alguma', 'bem', 'mal', 'so', 'apenas',
  'hipotese', 'curta', 'curtir', 'siga', 'seguir', 'encaminhe', 'encaminhar',
  'compartilhe', 'compartilhar', 'inscreva', 'inscrever',
])

const GENERICO = new Set([
  'banco', 'grupo', 'fundo', 'empresa', 'ministerio', 'conselho', 'corte', 'governo',
  'policia', 'partido', 'estado', 'uniao', 'casa', 'poder', 'pessoa', 'organizacao',
])

const VERBO_EXATO = new Set([
  'foi', 'era', 'eram', 'sao', 'somos', 'esta', 'estao', 'estamos', 'tem', 'tinha', 'tinham',
  'fica', 'ficou', 'parece', 'consta', 'constam', 'sentou', 'senta', 'articulou', 'articula',
  'controla', 'controlou', 'derrubou', 'derruba', 'isolou', 'isola', 'pressionou', 'pressiona',
  'segurou', 'segura', 'mudou', 'muda', 'empurra', 'empurrou', 'quer', 'queria', 'tirou', 'tira',
  've', 'viu', 'diz', 'disse', 'aponta', 'apontou', 'cometeu', 'comete', 'praticou', 'pratica',
  'lava', 'lavou', 'lavava', 'lavam', 'lavar', 'nasceu', 'entrou', 'saiu', 'assumiu', 'assume',
  'anunciou', 'anuncia', 'convidou', 'convida', 'organizou', 'organiza', 'financiou', 'financia',
  'comanda', 'comandou', 'manda', 'mandou', 'ganha', 'ganhou', 'decide', 'decidiu', 'abriu', 'abre',
  'fechou', 'fecha', 'paga', 'pagou', 'recebe', 'recebeu', 'nomeou', 'nomeia', 'indica', 'identifica',
  'identificou', 'mostra', 'mostrou', 'revela', 'revelou', 'liga', 'ligou', 'une', 'uniu', 'usa', 'usou',
  'faz', 'fez', 'vai', 'vao', 'foram', 'sera', 'serao', 'pode', 'podem', 'deve', 'devem',
  'houve', 'havia', 'trata', 'tratou', 'sustenta', 'documenta', 'registra', 'registrou',
  'cita', 'citou', 'apurou', 'apura', 'investiga', 'investigou', 'denuncia', 'denunciou',
  'prende', 'prendeu', 'blinda', 'blindou', 'rompe', 'rompeu', 'troca', 'trocou',
  'ocupa', 'ocupou', 'deixa', 'deixou', 'continua', 'continuou', 'permanece', 'permaneceu',
  'vira', 'virou', 'passa', 'passou', 'chega', 'chegou', 'volta', 'voltou', 'cai', 'caiu',
  'sobe', 'subiu', 'monta', 'montou', 'pede', 'pediu', 'cobra', 'cobrou', 'acusa', 'acusou',
  'condena', 'condenou', 'seria', 'estava', 'estavam', 'segue', 'seguiu', 'sentaram', 'articularam',
  'tomou', 'toma', 'fraudou', 'fraudaram', 'fraudar', 'subornou', 'suborna', 'corrompeu', 'corrompe',
  'desviou', 'desvia', 'desviam', 'sonegou', 'sonega', 'extorquiu', 'extorque', 'obstruiu', 'obstrui',
])

// Sufixo sozinho não é verbo: «quando», «comando», «bando», «Fernando» e «demando» caem aqui.
const NAO_VERBO = new Set([
  'quando', 'comando', 'bando', 'fernando', 'demando', 'mando',
  'orlando', 'armando', 'hernando', 'rolando', 'alejando',
  'lindo', 'oitava', 'escrava', 'adendo', 'estupendo', 'horrendo',
])

const LEMAS = [
  'sentar', 'articular', 'controlar', 'derrubar', 'isolar', 'pressionar', 'segurar', 'mudar',
  'empurrar', 'tirar', 'apontar', 'cometer', 'praticar', 'lavar', 'nascer', 'entrar', 'sair',
  'assumir', 'anunciar', 'convidar', 'organizar', 'financiar', 'comandar', 'mandar', 'ganhar',
  'decidir', 'abrir', 'fechar', 'pagar', 'receber', 'nomear', 'indicar', 'identificar', 'mostrar',
  'revelar', 'ligar', 'unir', 'usar', 'tratar', 'sustentar', 'documentar', 'registrar', 'citar',
  'apurar', 'investigar', 'denunciar', 'prender', 'blindar', 'romper', 'trocar', 'ocupar',
  'deixar', 'continuar', 'permanecer', 'virar', 'passar', 'chegar', 'voltar', 'cair', 'subir',
  'montar', 'pedir', 'cobrar', 'acusar', 'condenar', 'seguir', 'tomar', 'aparecer', 'faltar',
  'andar', 'achar', 'mover', 'colocar', 'buscar', 'tentar', 'falar', 'chamar', 'levar',
  'fraudar', 'subornar', 'corromper', 'desviar', 'sonegar', 'extorquir', 'obstruir',
  'aceitar', 'publicar', 'noticiar', 'constar', 'empossar', 'disputar', 'criar', 'comprar',
  'vender', 'doar', 'repassar', 'negociar', 'operar', 'administrar', 'presidir', 'comandar',
]

function formasRegulares(lema: string): string[] {
  let radical = ''
  let vogal: 'a' | 'e' | 'i' | '' = ''
  if (lema.endsWith('ar')) { radical = lema.slice(0, -2); vogal = 'a' }
  else if (lema.endsWith('er')) { radical = lema.slice(0, -2); vogal = 'e' }
  else if (lema.endsWith('ir')) { radical = lema.slice(0, -2); vogal = 'i' }
  else return [lema]
  if (vogal === 'a') {
    return [
      lema, radical + 'ando', radical + 'ou', radical + 'aram', radical + 'ava', radical + 'avam',
      radical + 'a', radical + 'am', radical + 'o', radical + 'ado', radical + 'ada', radical + 'ados', radical + 'adas',
    ]
  }
  if (vogal === 'e') {
    return [
      lema, radical + 'endo', radical + 'eu', radical + 'eram', radical + 'ia', radical + 'iam',
      radical + 'e', radical + 'em', radical + 'o', radical + 'ido', radical + 'ida', radical + 'idos', radical + 'idas',
    ]
  }
  return [
    lema, radical + 'indo', radical + 'iu', radical + 'iram', radical + 'ia', radical + 'iam',
    radical + 'e', radical + 'em', radical + 'o', radical + 'ido', radical + 'ida', radical + 'idos', radical + 'idas',
  ]
}

const VERBO_GERADO = new Set<string>()
for (const lema of LEMAS) {
  for (const forma of formasRegulares(lema)) {
    if (forma.length < 4 || FUNCAO.has(forma) || NAO_VERBO.has(forma)) continue
    VERBO_GERADO.add(forma)
  }
}

// Tema na frase e no texto da âncora. Conjugação conta; o elo precisa trazer o mesmo tema.
const CRIME_TEMAS: Array<{ re: RegExp; temas: string[] }> = [
  { re: /\blavagem\b|\blavar dinheiro\b|\blav(?:agem|ar|ou|ava|avam|am|ando|aram|ad[oa]s?|a)\b/, temas: ['lavagem', 'lavar', 'lavou', 'lavava', 'lavavam', 'lavam', 'lavando', 'lavaram', 'lavado', 'lavada', 'lava'] },
  { re: /\bfraud(?:e|es|ar|ou|aram|ava|avam|ando|ad[oa]s?|a)?\b/, temas: ['fraude', 'fraudes', 'fraudar', 'fraudou', 'fraudaram', 'fraudava', 'fraudando', 'fraudado'] },
  { re: /\bilegal/, temas: ['ilegal'] },
  { re: /\bcorrup|\bcorromp/, temas: ['corrup', 'corromp'] },
  { re: /\bcrimes?\b/, temas: ['crime'] },
  { re: /\bsuborn/, temas: ['suborn'] },
  { re: /\bdesvi(?:ou|a|am|ar|o|aram|ava|ando|ad[oa]s?)?\b/, temas: ['desvi'] },
  { re: /\bsoneg/, temas: ['soneg'] },
  { re: /\bpropina\b/, temas: ['propina'] },
  { re: /\bpeculat/, temas: ['peculat'] },
  { re: /\bextor/, temas: ['extor'] },
  { re: /\bcaixa\s+dois\b|\bcaixa\s+2\b/, temas: ['caixa dois', 'caixa 2'] },
  { re: /\bobstru/, temas: ['obstru'] },
]

function tokensDaFrase(frase: string): string[] {
  return frase.match(/\p{L}[\p{L}'’-]*|\d+/gu) ?? []
}

function ehVerbo(token: string): boolean {
  if (/^é$/iu.test(token)) return true
  const f = fold(token)
  if (f === 'e' || f === 'ha') return false
  if (NAO_VERBO.has(f)) return false
  if (VERBO_EXATO.has(f)) return true
  if (FUNCAO.has(f)) return false
  return VERBO_GERADO.has(f)
}

function indiceVerbo(tokens: string[]): number {
  for (let i = 0; i < tokens.length; i++) {
    if (ehVerbo(tokens[i])) return i
  }
  return -1
}

function abreComAdjunto(frase: string): boolean {
  const f = fold(frase).replace(/^[^a-z0-9]+/, '')
  return /^(?:quando|depois que|depois de|enquanto|no comando de|no comando|apos|assim que|logo que|desde que|sempre que|cada vez que|ainda que|mesmo quando)\b/.test(f)
}

function nomesDoContexto(entrada: EntradaVerificacao): Set<string> {
  const nomes = new Set<string>()
  const lista = [...(entrada.contexto.raizes ?? []), ...(entrada.contexto.entidades ?? [])]
  for (const entidade of lista) {
    const base = fold((entidade.nome || '').split('·')[0] || '')
    for (const parte of base.split(/[^a-z0-9]+/)) {
      if (parte.length >= 3 && !FUNCAO.has(parte) && !GENERICO.has(parte)) nomes.add(parte)
    }
  }
  return nomes
}

function tokenNomeado(token: string, nomes: Set<string>): boolean {
  const f = fold(token)
  if (!f || FUNCAO.has(f) || GENERICO.has(f)) return false
  if (nomes.has(f)) return true
  return f.length >= 3 && /^\p{Lu}/u.test(token)
}

function sujeitoNomeado(frase: string, nomes: Set<string>): boolean {
  const tokens = tokensDaFrase(frase)
  const verbo = indiceVerbo(tokens)
  if (verbo < 0) return false
  if (verbo > 0 && tokens.slice(0, verbo).some((token) => tokenNomeado(token, nomes))) return true
  // «Quando Esteves sentou», «No comando Esteves articulou»: o nome pode vir depois da abertura.
  return abreComAdjunto(frase) && tokens.some((token) => tokenNomeado(token, nomes))
}

function temVerbo(frase: string): boolean {
  return indiceVerbo(tokensDaFrase(frase)) >= 0
}

function temNomeProprio(frase: string, nomes: Set<string>): boolean {
  return tokensDaFrase(frase).some((token) => tokenNomeado(token, nomes))
}

function ehCtaPuro(frase: string, nomes: Set<string>): boolean {
  const f = fold(frase)
  if (!/\b(curta|curtir|siga|seguir|encaminhe|encaminhar|compartilhe|compartilhar|inscreva|inscrever)\b/.test(f)) return false
  if (f.split(/\s+/).filter(Boolean).length > 16) return false
  if (sujeitoNomeado(frase, nomes) || temNomeProprio(frase, nomes)) return false
  return true
}

function ehPergunta(frase: string): boolean {
  return frase.trim().endsWith('?')
}

function temasCrime(frase: string): string[][] {
  const f = fold(frase)
  return CRIME_TEMAS.filter((item) => item.re.test(f)).map((item) => item.temas)
}

function afirmaCrime(frase: string): boolean {
  return temasCrime(frase).length > 0
}

function textoTemTema(base: string, temas: string[]): boolean {
  return temas.some((tema) => {
    if (tema.includes(' ')) return base.includes(tema)
    return new RegExp(`(?:^|[^a-z0-9])${tema}`).test(base)
  })
}

function atribuidaCrime(frase: string): boolean {
  const f = fold(frase)
  if (/\ba pf diz\b/.test(f) || /\bdiz ver indicios\b/.test(f) || /\ba policia(?: federal)? diz\b/.test(f)) return true
  if (/\bsegundo (?:o|a|os|as|um|uma)\b/.test(f)) return true
  // «segundo André», não «o segundo mandato».
  return /\b[Ss]egundo\s+\p{Lu}/u.test(frase)
}

function atribuidaImprensa(frase: string): boolean {
  const f = fold(frase)
  return /\b(segundo o|segundo a|segundo os|segundo as|a imprensa|o jornal|noticiou|publicou|a reportagem)\b/.test(f)
}

/** CTA curto, sem nome. Serve para decidir se o que sobrou depois do corte ainda é fala. */
export function falaCurtaDemais(texto: string): boolean {
  const frases = dividirAfirmacoes(texto).filter((frase) => {
    const f = fold(frase)
    const cta = /\b(curta|curtir|siga|seguir|encaminhe|encaminhar|compartilhe|inscreva)\b/.test(f)
    return !(cta && f.split(/\s+/).filter(Boolean).length <= 16)
  })
  return frases.join(' ').split(/\s+/).filter(Boolean).length < 8
}

export function juntarFrasesAprovadas(texto: string, erros: readonly { frase: string }[]): string {
  const ruins = new Set(erros.map((erro) => erro.frase))
  return dividirAfirmacoes(texto).filter((frase) => !ruins.has(frase)).join(' ').trim()
}

const MARCA_SUAVE = /\b(muito provavel|suspeito que|a suspeita|como interpretacao)\b/
const CERTEZA = /\b(decide quem manda|vai expulsar|queda e iminente|o sistema vai|a briga real|quem ganha forca|quem ganha o comando)\b/

// Estas três tiram a frase do roteiro. As outras falhas de suporte continuam aviso.
const SUPORTE_QUE_BLOQUEIA = new Set([
  'anunciado_como_posse',
  'pasta_incompativel',
  'autoria_encontro_nao_sustentada',
])

function extrairBrutos(frase: string, idsEloOuFonte: ReadonlySet<string>): string[] {
  const achados: string[] = []
  const vistos = new Set<string>()
  const marcar = (bruto: string) => {
    if (!bruto || vistos.has(bruto)) return
    vistos.add(bruto)
    achados.push(bruto)
  }
  for (const match of frase.matchAll(/\[([^\]\n]+)\]/g)) {
    const miolo = match[1].trim()
    if (/^\d+$/.test(miolo)) marcar(`[${miolo}]`)
    else if (idsEloOuFonte.has(miolo)) marcar(`[${miolo}]`)
  }
  return achados
}

function resolverUm(bruto: string, apelidos: Record<string, string>, conhecidos: ReadonlySet<string>): string | null {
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

function anosDe(texto: string): number[] {
  return [...texto.matchAll(/\b(?:1[89]\d{2}|20\d{2})\b/g)].map((match) => Number(match[0]))
}

function nomeCurto(nome: string | undefined): string {
  if (!nome) return ''
  const base = fold(nome.split('·')[0] || '')
  const partes = base.split(/[^a-z0-9]+/).filter((parte) => parte.length >= 4)
  return partes[0] || ''
}

function indiceNome(frase: string, nome: string | undefined): number {
  const curto = nomeCurto(nome)
  if (!curto) return -1
  return fold(frase).indexOf(curto)
}

function suporte(frase: string, rels: RelacaoVerificavel[], nomes: Map<string, string>): string | null {
  if (!rels.length) return null
  const f = fold(frase)
  const textoRel = (rel: RelacaoVerificavel) => fold(`${rel.tipo || ''} ${rel.estado || ''} ${rel.periodo || ''} ${rel.afirmacao || ''} ${rel.destino || ''} ${rel.origem || ''}`)

  const dizPosse = /\b(tomou posse|empossad|ja e ministro|ja assumiu|assumiu o ministerio|posse consumada)\b/.test(f)
  const citaAnuncio = rels.some((rel) => rel.estado === 'anunciado' || /\banunci/.test(textoRel(rel)))
  if (dizPosse && citaAnuncio && !/\bnao\b/.test(f)) return 'anunciado_como_posse'

  const dizAtual = /\b(hoje|atualmente|posicao atual|carteira aberta|ainda e acionista|ainda controla)\b/.test(f)
  const historico = rels.some((rel) => rel.estado === 'historico')
  if (dizAtual && historico && !/\b(historico|encerrou|deixou|zero|nao e mais)\b/.test(f)) return 'historico_como_atual'

  const dizControle = /\b(controla|controlou|e o dono|comanda|esta por tras)\b/.test(f)
  const relControle = rels.some((rel) => /controle|propriedade|acion/.test(textoRel(rel)))
  if (dizControle && !relControle) return 'indireta_como_controle'

  if (/\b(financiamento direto|financiou diretamente)\b/.test(f)) {
    const fundo = rels.some((rel) => /\bfundo\b/.test(textoRel(rel)))
    const direto = rels.some((rel) => /direto|diretamente/.test(fold(rel.afirmacao || '')))
    if (fundo && !direto) return 'fundo_como_direto'
  }

  if (/\b(ministerio da economia|ministro da economia)\b/.test(f)) {
    const fazenda = rels.some((rel) => /\bfazenda\b/.test(textoRel(rel)))
    if (fazenda) return 'pasta_incompativel'
  }

  if (/\b(reuniao exclusiva|convocou uma reuniao|organizou o jantar|jantar exclusivo|portas fechadas)\b/.test(f)) {
    const sustenta = rels.some((rel) => {
      const afirmacao = fold(rel.afirmacao || '')
      return /jantar|reuniao/.test(afirmacao) && /exclusiv|convoc|organiz/.test(afirmacao)
    })
    if (!sustenta) return 'autoria_encontro_nao_sustentada'
  }

  for (const rel of rels) {
    if (!/controle/.test(fold(rel.tipo || ''))) continue
    const iOrigem = indiceNome(frase, nomes.get(rel.origem || ''))
    const iDestino = indiceNome(frase, nomes.get(rel.destino || ''))
    if (iOrigem < 0 || iDestino < 0 || iDestino >= iOrigem) continue
    const meio = f.slice(iDestino, iOrigem)
    if (/\bcontrol/.test(meio)) return 'direcao_incompativel'
  }

  const anosFrase = anosDe(frase)
  if (anosFrase.length) {
    const incompativel = rels.some((rel) => {
      const anosRel = anosDe(`${rel.periodo || ''} ${rel.afirmacao || ''}`)
      if (!anosRel.length) return false
      const minimo = Math.min(...anosRel)
      const maximo = Math.max(...anosRel)
      return anosFrase.every((ano) => ano < minimo - 1 || ano > maximo + 1)
    })
    if (incompativel) return 'periodo_incompativel'
  }
  return null
}

function pior(atual: SeveridadeVerificacao, nova: SeveridadeVerificacao): SeveridadeVerificacao {
  if (atual === 'erro' || nova === 'erro') return 'erro'
  if (atual === 'aviso' || nova === 'aviso') return 'aviso'
  return 'ok'
}

export function verificarNarrativa(entrada: EntradaVerificacao): ResultadoVerificacao {
  const apelidos = entrada.apelidos ?? {}
  const relacoes = (entrada.contexto.relacoes ?? []).filter((rel): rel is RelacaoVerificavel => !!rel?.id)
  const fontes = ((entrada.contexto.fontes ?? []) as FonteVerificavel[]).filter((fonte) => !!fonte?.id)
  const entidades = [
    ...(entrada.contexto.raizes ?? []),
    ...(entrada.contexto.entidades ?? []),
  ].filter((entidade) => !!entidade?.id)
  const idsElo = new Set(relacoes.map((rel) => rel.id))
  const idsFonte = new Set(fontes.map((fonte) => fonte.id as string))
  const idsEloOuFonte = new Set<string>([...idsElo, ...idsFonte])
  const conhecidos = new Set<string>([
    ...idsEloOuFonte,
    ...entidades.map((entidade) => entidade.id as string),
  ])
  const relPorId = new Map(relacoes.map((rel) => [rel.id, rel]))
  const fontePorId = new Map(fontes.filter((fonte) => fonte.id).map((fonte) => [fonte.id as string, fonte]))
  const nomes = new Map<string, string>()
  for (const entidade of entidades) {
    if (entidade.id && entidade.nome) nomes.set(entidade.id, entidade.nome)
  }
  const nomesSujeito = nomesDoContexto(entrada)

  const frases = dividirAfirmacoes(entrada.texto)
  const conteudo = frases
    .map((frase, indice) => ({ frase, indice }))
    .filter((item) => !ehCtaPuro(item.frase, nomesSujeito))
  const fechamento = conteudo.length ? conteudo[conteudo.length - 1].indice : -1
  const saida: FraseVerificada[] = []

  const textoDaAncora = (id: string): string => {
    const pedacosEv = (lista: RelacaoVerificavel['evidencias'] | undefined) => (lista ?? []).map((ev) => `${ev.excerpt_text || ''} ${ev.passage_locator || ''}`)
    const rel = relPorId.get(id)
    if (rel) {
      const fontesRel = (rel.fontes ?? []).map((fid) => fontePorId.get(fid)).filter((fonte) => !!fonte)
      return fold([
        rel.afirmacao,
        rel.limite,
        rel.tipo,
        rel.estado,
        rel.periodo,
        ...pedacosEv(rel.evidencias),
        ...fontesRel.map((fonte) => `${fonte?.titulo || ''} ${fonte?.editor || ''} ${fonte?.localizador || ''} ${pedacosEv(fonte?.evidencias).join(' ')}`),
      ].join(' '))
    }
    const fonte = fontePorId.get(id)
    return fonte ? fold(`${fonte.titulo || ''} ${fonte.editor || ''} ${fonte.localizador || ''} ${pedacosEv(fonte.evidencias).join(' ')}`) : ''
  }

  frases.forEach((frase, indice) => {
    const motivos: string[] = []
    let severidade: SeveridadeVerificacao = 'ok'
    const brutos = extrairBrutos(frase, idsEloOuFonte)
    const resolvidas: AncoraResolvida[] = brutos.map((bruto) => ({
      bruto,
      id: resolverUm(bruto, apelidos, conhecidos),
    }))
    const validos = resolvidas.filter((ancora) => ancora.id).map((ancora) => ancora.id as string)
    const invalidos = resolvidas.filter((ancora) => !ancora.id)
    const ancorasDeFato = validos.filter((id) => idsElo.has(id) || idsFonte.has(id))
    const rels = ancorasDeFato.map((id) => relPorId.get(id)).filter((rel): rel is RelacaoVerificavel => !!rel)
    const rotulo = temRotulo(frase)
    const suave = MARCA_SUAVE.test(fold(frase))
    const certeza = CERTEZA.test(fold(frase))
    const fechamentoAqui = indice === fechamento
    const cta = ehCtaPuro(frase, nomesSujeito)
    const pergunta = ehPergunta(frase)
    const crime = afirmaCrime(frase)
    const atribuida = atribuidaCrime(frase)
    const imprensa = atribuidaImprensa(frase)
    const formaDeFato = sujeitoNomeado(frase, nomesSujeito) && temVerbo(frase)
    const ancoraFonte = ancorasDeFato.some((id) => idsFonte.has(id))

    let tipo: TipoFrase
    if (cta) tipo = 'cta'
    else if (pergunta) tipo = 'pergunta'
    else if (rotulo || suave) tipo = 'hipotese'
    else if ((crime && !atribuida) || formaDeFato) tipo = 'fato'
    else if (indice === 0) tipo = 'gancho'
    else if (fechamentoAqui && certeza) tipo = 'hipotese'
    else tipo = 'narrativa'

    if (invalidos.length) {
      severidade = 'erro'
      motivos.push('ancora_inexistente')
    }
    const isenta = rotulo || pergunta || cta || (imprensa && ancoraFonte)
    if (!isenta && tipo === 'fato' && ancorasDeFato.length === 0 && invalidos.length === 0) {
      severidade = 'erro'
      motivos.push('fato_sem_ancora')
    }
    if (crime && !rotulo && !atribuida && !pergunta && !cta) {
      const base = ancorasDeFato.map((id) => textoDaAncora(id)).join(' ')
      const sustenta = temasCrime(frase).every((temas) => textoTemTema(base, temas))
      if (!sustenta) {
        severidade = 'erro'
        if (!motivos.includes('crime_sem_ancora')) motivos.push('crime_sem_ancora')
      }
    }
    if ((rotulo || tipo === 'hipotese') && !rotulo) {
      if (fechamentoAqui && certeza && !suave) {
        severidade = 'erro'
        motivos.push('hipotese_como_fato')
      } else if (suave || tipo === 'hipotese') {
        severidade = pior(severidade, 'aviso')
        motivos.push('hipotese_sem_rotulo')
      }
    }
    if (rotulo && ancorasDeFato.length === 0) {
      severidade = pior(severidade, 'aviso')
      motivos.push('rotulo_sem_ancora')
    }
    if (ancorasDeFato.length) {
      const falha = suporte(frase, rels, nomes)
      if (falha) {
        // Rótulo, atribuição («segundo a Folha») e negação («não foi reunião exclusiva») não reprovam.
        const isentaBloqueio = rotulo || imprensa || atribuida || /\bnao\b/.test(fold(frase))
        if (SUPORTE_QUE_BLOQUEIA.has(falha) && !isentaBloqueio) {
          severidade = 'erro'
          motivos.push(falha)
        } else if (!SUPORTE_QUE_BLOQUEIA.has(falha)) {
          severidade = pior(severidade, 'aviso')
          motivos.push(falha)
        }
      }
    } else if (/\b(reuniao exclusiva|organizou o jantar|ministro da economia|tomou posse)\b/.test(fold(frase)) && tipo === 'fato' && !rotulo && !imprensa && !atribuida && !/\bnao\b/.test(fold(frase))) {
      severidade = 'erro'
      if (!motivos.includes('fato_sem_ancora')) motivos.push('fato_sem_ancora')
    }
    if (fechamentoAqui && !rotulo && certeza) {
      severidade = 'erro'
      if (!motivos.includes('hipotese_como_fato')) motivos.push('hipotese_como_fato')
    }

    saida.push({
      indice,
      frase,
      tipo,
      ancoras: ancorasDeFato,
      ancoras_brutas: brutos,
      severidade,
      motivos,
    })
  })

  const erros = saida.filter((frase) => frase.severidade === 'erro')
  const avisos = saida.filter((frase) => frase.severidade === 'aviso')
  return { aprovado: erros.length === 0, frases: saida, erros, avisos }
}
