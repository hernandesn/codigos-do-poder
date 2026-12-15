// Verificador por elo. Roda sobre o texto e o contexto efetivamente enviado.
// Frase declarativa com sujeito nomeado e verbo é fato: precisa de elo ou fonte.
// Erro: fato sem âncora, âncora fora do contexto, crime como fato sem documento que o sustente,
// anúncio dito como posse, Fazenda dita como Economia, jantar de Lula dito como encontro de Esteves.
// Essas três valem para toda frase, qualquer tipo e qualquer âncora (elo ou fonte). Entram o
// texto citado (título, localizador, evidência, afirmação, limite) e o elo ou a fonte do
// contexto sobre o mesmo assunto, mesmo sem citação. A autoria só bloqueia quando a frase
// atribui o jantar ou a reunião a Esteves (organizou o jantar, jantar de ou organizado por
// Esteves, o jantar foi organizado por Esteves, Esteves convocou uma reunião exclusiva,
// reunião exclusiva ou reunião organizada ou convocada por Esteves, reunião de portas
// fechadas de Esteves, Esteves reuniu a portas fechadas, Esteves fez, organizou ou convocou
// um jantar, reunião ou encontro a portas fechadas, Esteves foi o organizador do jantar,
// do encontro ou da reunião, não organizou apenas X mas também o jantar, o encontro ou a
// reunião exclusiva, organizou e também o jantar) e algum elo ou fonte do contexto
// enviado — qualquer um, citado ou não, com ou sem token em comum com a frase — tem Lula
// na janela do jantar ou da reunião e (31/8 ou 31 de agosto, ou Lula organizador, anfitrião,
// convocador ou promotor). Empresários com Lula, sem data e sem esse papel, não arma.
// 31/8 com empresários sem Lula não arma. «Portas fechadas» e «convocou uma reunião» sem
// essa atribuição não entram. «Esteves fez um comentário sobre as portas fechadas» não entra.
// «jantar de Esteves» e «jantar exclusivo de André Esteves» atribuem mesmo com o verbo
// negado e outro sujeito. «Não foi reunião exclusiva de Esteves» continua negação do predicado.
// Elo ou fonte citado só deixa de reprovar se o organizador extraído for Esteves. O nome
// que conta é o que está logo após «por»: «organizado por Lula com André Esteves» fica em
// Lula. Outro nome no texto citado não sustenta a frase que põe Esteves como autor.
// HIPÓTESE:, atribuição («segundo ...», «a PF diz») e negação simples do próprio enunciado
// também não. A negação só isenta se a frase inteira for curta (até 12 palavras) e casar
// [sujeito de até 3 palavras, sem verbo e sem léxico de integridade] + «não/nunca/jamais»
// colado no verbo («tomou posse», «foi empossado», «assumiu», «é ministro da Economia»,
// «organizou», «convocou», «foi reunião/jantar») + complemento que não traga outra
// afirmação. A âncora [n]/[ID] só pode ficar no fim: no meio, a frase não isenta, mesmo
// depois de removê-la. Sujeito, complemento e segunda negação não podem trazer posse,
// empossad*, assumiu/assumir, tomou, ministro/ministério/pasta, economia, jantar, reunião,
// encontro, portas fechadas, organiz*, convoc*, consumad*, «já é» nem outro não/nunca/jamais.
// Exceção só no complemento do verbo negado: «no/o Ministério da Fazenda» e «da Fazenda»
// quando o verbo é posse ou assumiu; jantar, reunião ou encontro como objeto de organizou,
// convocou ou «foi reunião/jantar». O objeto não apaga «jantar [exclusivo] de [André]
// Esteves». Cabe uma segunda negação «e não …» com a mesma regra.
// Posse inclui «já é o/a ministro/ministra». Economia é a pasta nomeada (ministério,
// ministro, ministra ou pasta da Economia) e «da Economia» depois de contraste «e sim» ou
// «mas», inclusive quando o núcleo é «ministro da Fazenda».
// Travessão, dois pontos, ponto e vírgula, parênteses, colchetes de conteúdo, vírgula,
// «e sim», «mas», «ou», «é verdade que» e qualquer outra oração não isentam. «Não em 2025»,
// «não interino» e «não um almoço» não negam o enunciado.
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
  acesso?: string | null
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

const RE_POSSE = /\b(tomou posse|empossad|ja e (?:(?:o|a|um|uma) )?(?:ministro|ministra)|ja assumiu|assumiu o ministerio|posse consumada)\b/
// Pasta nomeada, ou «da economia» no contraste («e sim», «mas») — também depois de «ministro da Fazenda».
const RE_ECONOMIA = /\b(?:ministerio|ministro|ministra|pasta)\s+da\s+economia\b|\bministro\s+da\s+fazenda\b(?:\s+\S+){0,16}\s+da\s+economia\b|\b(?:e\s+sim|mas)\b(?:\s+\S+){0,16}\s+da\s+economia\b/

// Não ligam dois assuntos diferentes. Fazenda, nome de pessoa e órgão específico ficam de fora.
const PALAVRA_FRACA = new Set([
  'ministro', 'ministra', 'ministros', 'ministras', 'ministerio', 'ministerios',
  'governo', 'brasil', 'brasileiro', 'brasileira', 'brasileiros',
  'presidente', 'republica', 'cargo', 'pasta', 'comando', 'comandar',
  'convite', 'convidado', 'convidada', 'convidados',
  'posse', 'tomou', 'toma', 'assumiu', 'assume', 'empossado', 'empossada', 'empossados',
  'hoje', 'atual', 'atualmente', 'ainda', 'documento', 'oficial', 'publicado', 'publicada',
  'segundo', 'portal', 'nota', 'fonte', 'anunciado', 'anunciada', 'anuncio',
  'reuniao', 'jantar', 'exclusiva', 'exclusivo', 'exclusivas', 'exclusivos',
  'organizou', 'organizada', 'organizado', 'organizar', 'convocou', 'convocada', 'convocado',
  'portas', 'fechadas', 'fechado', 'conselho', 'banco', 'grupo', 'economia',
  'partir', 'desde', 'apos', 'anos', 'ano',
])

interface PecaIntegridade {
  id: string
  kind: 'elo' | 'fonte'
  estado?: string
  texto: string
  fontes?: string[]
}

function pedacosEvidencia(lista: RelacaoVerificavel['evidencias'] | undefined): string {
  return (lista ?? []).map((ev) => `${ev.excerpt_text || ''} ${ev.passage_locator || ''}`).join(' ')
}

function partesId(id: string | undefined): string {
  if (!id) return ''
  return id.split(/[^A-Za-z0-9]+/).filter((parte) => parte.length >= 4).join(' ')
}

function textoFontePuro(fonte: FonteVerificavel): string {
  return fold(`${fonte.titulo || ''} ${fonte.editor || ''} ${fonte.localizador || ''} ${fonte.acesso || ''} ${pedacosEvidencia(fonte.evidencias)}`)
}

function tokensAssunto(texto: string): Set<string> {
  const saida = new Set<string>()
  for (const token of fold(texto).match(/[a-z0-9]+/g) ?? []) {
    if (token.length < 4 || /^(?:1[89]|20)\d{2}$/.test(token)) continue
    if (FUNCAO.has(token) || GENERICO.has(token) || PALAVRA_FRACA.has(token)) continue
    saida.add(token)
  }
  return saida
}

function montarPecas(
  relacoes: RelacaoVerificavel[],
  fontes: FonteVerificavel[],
  nomes: Map<string, string>,
): PecaIntegridade[] {
  const pecas: PecaIntegridade[] = []
  for (const rel of relacoes) {
    const pontas = [rel.origem, rel.destino, nomes.get(rel.origem || ''), nomes.get(rel.destino || '')]
    pecas.push({
      id: rel.id,
      kind: 'elo',
      estado: rel.estado,
      fontes: rel.fontes,
      texto: fold([
        rel.afirmacao, rel.limite, rel.tipo, rel.estado, rel.periodo,
        partesId(rel.origem), partesId(rel.destino), pontas.filter(Boolean).join(' '),
        pedacosEvidencia(rel.evidencias),
      ].join(' ')),
    })
  }
  for (const fonte of fontes) {
    if (!fonte.id) continue
    pecas.push({ id: fonte.id, kind: 'fonte', texto: textoFontePuro(fonte) })
  }
  return pecas
}

function pecasCitadas(pecas: PecaIntegridade[], ids: ReadonlySet<string>): PecaIntegridade[] {
  return pecas.filter((peca) => ids.has(peca.id))
}

function pecasDoAssunto(frase: string, pecas: PecaIntegridade[], citados: PecaIntegridade[]): PecaIntegridade[] {
  const uteis = tokensAssunto(frase)
  const escolhidos = new Map<string, PecaIntegridade>()
  const por = (peca: PecaIntegridade) => escolhidos.set(`${peca.kind}:${peca.id}`, peca)
  for (const peca of citados) por(peca)
  for (const peca of citados) {
    if (peca.kind === 'fonte') {
      for (const elo of pecas) {
        if (elo.kind === 'elo' && (elo.fontes ?? []).includes(peca.id)) por(elo)
      }
    } else {
      for (const fid of peca.fontes ?? []) {
        const fonte = pecas.find((item) => item.kind === 'fonte' && item.id === fid)
        if (fonte) por(fonte)
      }
    }
  }
  if (!uteis.size) {
    for (const peca of pecas) por(peca)
  } else {
    for (const peca of pecas) {
      const tokens = tokensAssunto(peca.texto)
      for (const token of uteis) {
        if (tokens.has(token)) {
          por(peca)
          break
        }
      }
    }
  }
  return [...escolhidos.values()]
}

function indicaAnuncio(peca: PecaIntegridade): boolean {
  if (peca.estado === 'anunciado') return true
  return /\banunciad|\banuncio\b|\bconvite aceito\b|\bnao e decreto de nomeacao\b|\bposse depende/.test(peca.texto)
}

function sustentaPosse(texto: string): boolean {
  return RE_POSSE.test(texto) || /\btermo de posse\b/.test(texto)
}

function sustentaEconomia(texto: string): boolean {
  return RE_ECONOMIA.test(texto) && !/\bfazenda\b/.test(texto)
}

function ultimoNomeUtil(trecho: string): string | null {
  const palavras = trecho.trim().split(/\s+/).filter((parte) => parte.length >= 3 && !FUNCAO.has(parte))
  return palavras.length ? palavras[palavras.length - 1] : null
}

// Nome logo após «por». Para no primeiro conectivo («com», «e», «para»).
function nomeLogoApos(trecho: string): string | null {
  const nome: string[] = []
  for (const parte of trecho.trim().split(/\s+/)) {
    if (!parte) continue
    const corta = parte.length < 3 || FUNCAO.has(parte) || PALAVRA_FRACA.has(parte) || GENERICO.has(parte)
    if (corta) {
      if (nome.length) break
      continue
    }
    nome.push(parte)
  }
  return nome.length ? nome[nome.length - 1] : null
}

function organizadoresNoTexto(texto: string): Set<string> {
  const achados = new Set<string>()
  for (const match of texto.matchAll(/\b((?:[a-z0-9]{3,}\s+){1,5})(?:organiz\w*|convoc\w*)\b/g)) {
    const nome = ultimoNomeUtil(match[1])
    if (nome && !PALAVRA_FRACA.has(nome) && !GENERICO.has(nome)) achados.add(nome)
  }
  for (const match of texto.matchAll(/\b(?:organizad\w*|convocad\w*)\s+por\s+((?:[a-z0-9]{3,}\s+){0,4}[a-z0-9]{3,})/g)) {
    const nome = nomeLogoApos(match[1])
    if (nome) achados.add(nome)
  }
  return achados
}

// Só Esteves, como organizador extraído do texto citado, sustenta a autoria.
// «Lula organizou» não isenta a frase que atribui o jantar a Esteves, mesmo com «Lula» na frase.
function sustentaAutoria(texto: string): boolean {
  if (!/\b(jantar|reuniao)\b/.test(texto)) return false
  if (!/\b(exclusiv\w*|convoc\w*|organiz\w*)\b/.test(texto)) return false
  return organizadoresNoTexto(texto).has('esteves')
}

// A frase põe Esteves como quem fez o jantar ou a reunião. Gatilho genérico não basta.
function atribuiEncontroAEsteves(frase: string): boolean {
  const f = fold(frase)
  if (!/\besteves\b/.test(f)) return false
  if (/\besteves\s+organiz\w+\s+(?:o\s+|um\s+|uma\s+)?jantar\b/.test(f)) return true
  if (/\bjantar(?:\s+exclusiv\w+)?\s+(?:de|do|da|organizad\w+\s+por)\s+(?:andre\s+)?esteves\b/.test(f)) return true
  if (/\besteves\s+(?:convoc\w+|organiz\w+)\s+(?:uma\s+|a\s+)?reuniao\s+exclusiva\b/.test(f)) return true
  if (/\breuniao\s+exclusiva\s+(?:de|do|da|organizad\w+\s+por|convocad\w+\s+por)\s+(?:andre\s+)?esteves\b/.test(f)) return true
  if (/\breuniao\s+de\s+portas\s+fechadas\s+(?:de|do)\s+(?:andre\s+)?esteves\b/.test(f)) return true
  if (/\besteves\s+(?:reuniu|reune|reunem)\b(?:\s+\S+){0,10}\s+portas\s+fechadas\b/.test(f)) return true
  // O verbo precisa trazer jantar, reunião ou encontro. «Fez um comentário sobre as portas fechadas» fica de fora.
  if (/\besteves\s+(?:fez|faz|organiz\w+|convoc\w+)\s+(?:(?:um|uma|o|a|os|as|de|do|da|hoje|ontem|agora)\s+)*(?:jantar|reuniao|encontro)\b(?:\s+\S+){0,10}\s+portas\s+fechadas\b/.test(f)) return true
  // «o jantar [exclusivo] foi organizado por Esteves», «a reunião foi organizada/convocada por Esteves».
  if (/\bjantar\b(?:\s+\S+){0,8}\s+organizad\w+\s+por\s+(?:andre\s+)?esteves\b/.test(f)) return true
  if (/\breuniao\b(?:\s+\S+){0,8}\s+(?:organizad\w+|convocad\w+)\s+por\s+(?:andre\s+)?esteves\b/.test(f)) return true
  if (/\besteves\s+foi\s+o\s+organizador\s+d[oa]\s+(?:jantar|encontro|reuniao)\b/.test(f)) return true
  // O «não» separa o nome do verbo. A oração seguinte, com Esteves já nomeado, ainda afirma o encontro.
  if (/\besteves\b[\s\S]*\borganiz\w+\s+(?:(?:o|um|uma)\s+)?jantar\b/.test(f)) return true
  if (/\besteves\b[\s\S]*\b(?:convoc\w+|organiz\w+)\s+(?:(?:a|o|uma|um)\s+)?reuniao\s+exclusiva\b/.test(f)) return true
  if (/\besteves\b[\s\S]*\b(?:organiz\w+|convoc\w+)\b[\s\S]*\be\s+sim\s+(?:(?:o|a|um|uma)\s+)?(?:jantar|reuniao\s+exclusiva)\b/.test(f)) return true
  // «não organizou apenas o almoço, mas também o jantar/encontro/reunião exclusiva».
  if (/\besteves\b[\s\S]*\b(?:organiz\w+|convoc\w+)\s+apenas\b[\s\S]*\bmas\s+tambem\s+(?:(?:o|a|um|uma)\s+)?(?:jantar(?:\s+exclusiv\w+)?|encontro|reuniao\s+exclusiv\w+)\b/.test(f)) return true
  // «organizou … e também o jantar».
  if (/\besteves\b[\s\S]*\borganiz\w+\b[\s\S]*\be\s+tambem\s+(?:(?:o|a|um|uma)\s+)?jantar\b/.test(f)) return true
  return false
}

// Lula na janela do jantar ou da reunião, e data ou papel de Lula. Coocorrência solta não arma.
function lulaComPapelNoEncontro(janela: string): boolean {
  if (/\blula\s+(?:(?:e|foi|era)\s+)?(?:(?:o|a)\s+)?(?:organiz\w*|convoc\w*|promov\w*|oferec\w*|anfitri\w*)\b/.test(janela)) return true
  if (/\b(?:organizad\w*|convocad\w*|promovid\w*|oferecid\w*)\s+por\s+(?:(?:o|a)\s+)?lula\b/.test(janela)) return true
  if (/\banfitri\w*\s+lula\b/.test(janela)) return true
  return false
}

function pecaEhJantarDeLula(texto: string): boolean {
  for (const match of texto.matchAll(/\b(jantar|reuniao)\b/g)) {
    const indice = match.index ?? 0
    const janela = texto.slice(Math.max(0, indice - 100), Math.min(texto.length, indice + 100))
    if (!/\blula\b/.test(janela)) continue
    const data = /\b31\s*\/\s*0?8\b|\b31\s+de\s+agosto\b/.test(janela)
    if (data || lulaComPapelNoEncontro(janela)) return true
  }
  return false
}

// «não/nunca/jamais» colado no verbo do enunciado. «Não em 2025» e «não interino» ficam de fora.
const RE_TRECHO_NEGADO = /(?:ainda\s+)?(?:nao|nunca|jamais)\s+(?:tomou\s+posse|(?:foi\s+)?empossad\w*|assumiu|(?:e|era|seria)\s+(?:(?:o|a|um|uma)\s+)?ministro\s+da\s+economia|(?:organiz\w*|convoc\w*)|foi\s+(?:(?:uma|um|a|o)\s+)?(?:reuniao|jantar))/
const RE_NEGACAO_SIMPLES = new RegExp(
  `^(?:([a-z0-9]+(?:\\s+[a-z0-9]+){0,2})\\s+)?(${RE_TRECHO_NEGADO.source})(?:\\s+([a-z0-9]+(?:\\s+[a-z0-9]+)*))?$`,
)
const RE_SEGUNDA_NEGACAO = /^((?:(?:foi\s+)?empossad\w*|assumiu|convoc\w*|foi\s+(?:(?:uma|um|a|o)\s+)?(?:reuniao|jantar)))(?:\s+([a-z0-9]+(?:\s+[a-z0-9]+)*))?$/
const RE_ANCORA_FRASE = /\[(?:\d+|[a-z0-9_-]*\d[a-z0-9_-]*)\]/
const LIMITE_NEGACAO_SIMPLES = 12
// Léxico de integridade fora do verbo negado. «já é» é o «Já é ministro» dobrado.
const RE_LEXICO_FORA_VERBO = /\b(?:posse|empossad\w*|assumiu|assumir|tomou|ministro|ministerio|pasta|economia|jantar|reuniao|encontro|portas\s+fechadas|organiz\w*|convoc\w*|consumad\w*)\b|\bja\s+e\b|\b(?:nao|nunca|jamais)\b/

function nucleoNegacao(frase: string): string {
  return fold(frase)
    .replace(new RegExp(RE_ANCORA_FRASE.source, 'g'), ' ')
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// Âncora no meio junta duas orações quando some. Só a do fim pode sair antes do casamento.
function ancoraForaDoFim(nucleoComAncora: string): boolean {
  const semFinal = nucleoComAncora.replace(new RegExp(`\\s*${RE_ANCORA_FRASE.source}\\s*$`), '').trim()
  return RE_ANCORA_FRASE.test(semFinal)
}

function verboDePosse(verbo: string): boolean {
  return /\b(?:tomou\s+posse|empossad\w*|assumiu)\b/.test(verbo)
}

function verboDeEncontro(verbo: string): boolean {
  return /\b(?:organiz\w*|convoc\w*)\b/.test(verbo) || /\bfoi\s+(?:(?:uma|um|a|o)\s+)?(?:reuniao|jantar)\b/.test(verbo)
}

// Tira só o objeto do verbo negado. O que sobrar ainda é afirmação.
function residuoForaDoVerbo(texto: string, verbo: string): string {
  let resto = texto
  if (verboDePosse(verbo)) {
    resto = resto
      .replace(/\b(?:no|na|do|da|ao|aos|pelo|pela|o|a|os|as)\s+ministerio\s+da\s+fazenda\b/g, ' ')
      .replace(/\bministerio\s+da\s+fazenda\b/g, ' ')
      .replace(/\bda\s+fazenda\b/g, ' ')
  }
  if (verboDeEncontro(verbo)) {
    resto = resto.replace(/\b(?:jantar|reuniao|encontro)\b/g, ' ')
  }
  return resto
}

function temLexicoForaDoVerbo(texto: string, verbo = ''): boolean {
  // Tirar «jantar» do objeto deixaria «de Esteves». O sintagma ainda atribui o jantar.
  if (/\bjantar(?:\s+exclusiv\w+)?\s+de\s+(?:andre\s+)?esteves\b/.test(fold(texto))) return true
  return RE_LEXICO_FORA_VERBO.test(residuoForaDoVerbo(texto, verbo))
}

// «convidado» é substantivo (PALAVRA_FRACA). Verbo de integridade não entra nessa folga.
function verboNoSujeito(palavra: string): boolean {
  if (!ehVerbo(palavra)) return false
  if (PALAVRA_FRACA.has(palavra) && !RE_LEXICO_FORA_VERBO.test(palavra)) return false
  return true
}

// Sujeito vazio não absorve léxico: «Já é ministro não tomou posse» casa em «ja e ministro».
function sujeitoCarregaAfirmacao(sujeito: string | undefined): boolean {
  if (!sujeito) return false
  const palavras = sujeito.split(/\s+/).filter(Boolean)
  if (palavras.length > 3) return true
  if (palavras.some((palavra) => verboNoSujeito(palavra))) return true
  return temLexicoForaDoVerbo(sujeito)
}

function complementoCurto(resto: string | undefined): boolean {
  if (!resto) return true
  for (const palavra of resto.split(/\s+/)) {
    if (!palavra) continue
    if (palavra === 'e' || palavra === 'ou' || palavra === 'sim' || palavra === 'nao' || palavra === 'nunca' || palavra === 'jamais') return false
    if (palavra === 'mas' || palavra === 'porem' || palavra === 'contudo' || palavra === 'entretanto' || palavra === 'senao') return false
    if (ehVerbo(palavra)) return false
    if (/^(?:convoc\w*|organiz\w*|empossad\w*|tomou|assumiu)$/.test(palavra)) return false
  }
  return true
}

function oracaoNegada(trecho: string): boolean {
  const match = trecho.match(RE_NEGACAO_SIMPLES)
  if (!match) return false
  if (sujeitoCarregaAfirmacao(match[1])) return false
  if (!complementoCurto(match[3])) return false
  return !temLexicoForaDoVerbo(match[3] || '', match[2] || '')
}

// Segunda negação simples. Sem outro «tomou», «organizou» ou «é», e sem nova oração.
function oracaoNegadaSegunda(trecho: string): boolean {
  if (/\b(?:tomou|organiz\w*|nao|nunca|jamais)\b|\be\b/.test(trecho)) return false
  const match = trecho.match(RE_SEGUNDA_NEGACAO)
  if (!match) return false
  if (!complementoCurto(match[2])) return false
  return !temLexicoForaDoVerbo(match[2] || '', match[1] || '')
}

// A frase inteira é negação curta, sem continuação. Qualquer outro formato não isenta.
function negacaoSimplesEstrita(nucleo: string): boolean {
  if (!nucleo) return false
  const palavras = nucleo.split(/\s+/).filter(Boolean)
  if (palavras.length > LIMITE_NEGACAO_SIMPLES) return false
  if (/[—–:;()[\],]|\.{2,}|-/.test(nucleo)) return false
  if (/\be\s+sim\b/.test(nucleo) || /\be\s+verdade\s+que\b/.test(nucleo)) return false
  if (/\b(?:mas|porem|contudo|entretanto|senao|ou)\b/.test(nucleo)) return false
  if (/\b(?:apenas|somente)\b/.test(nucleo) && /\bmas\b/.test(nucleo)) return false
  const partes = nucleo.split(/\s+e\s+nao\s+/)
  if (partes.length > 2) return false
  if (!oracaoNegada(partes[0])) return false
  if (partes.length === 2 && !oracaoNegadaSegunda(partes[1])) return false
  return true
}

function afirmaEnunciadoIntegridade(texto: string): boolean {
  if (RE_POSSE.test(texto)) return true
  if (RE_ECONOMIA.test(texto)) return true
  return atribuiEncontroAEsteves(texto)
}

// Isenta só a negação simples da frase inteira. Não apaga trecho para olhar o resto.
// O núcleo sem âncora também é visto antes: âncora no meio não isenta.
function negaEnunciadoIntegridade(frase: string): boolean {
  const comAncora = fold(frase).replace(/[.!?]+$/g, '').replace(/\s+/g, ' ').trim()
  if (ancoraForaDoFim(comAncora)) return false
  const nucleo = nucleoNegacao(frase)
  if (!negacaoSimplesEstrita(nucleo)) return false
  return afirmaEnunciadoIntegridade(nucleo)
}

function soFonte(citados: PecaIntegridade[]): boolean {
  return citados.length > 0 && citados.every((peca) => peca.kind === 'fonte')
}

function mesmoAssunto(frase: string, peca: PecaIntegridade): boolean {
  const uteis = tokensAssunto(frase)
  if (!uteis.size) return true
  const tokens = tokensAssunto(peca.texto)
  for (const token of uteis) if (tokens.has(token)) return true
  return false
}

function posseBloqueia(frase: string, pecas: PecaIntegridade[], ids: ReadonlySet<string>): boolean {
  const citados = pecasCitadas(pecas, ids)
  if (soFonte(citados) && citados.some((peca) => sustentaPosse(peca.texto))) return false
  const anuncioCitado = citados.some((peca) => peca.kind === 'elo' && indicaAnuncio(peca) && mesmoAssunto(frase, peca))
  const posseCitada = citados.some((peca) => peca.kind === 'elo' && sustentaPosse(peca.texto) && !indicaAnuncio(peca))
  if (anuncioCitado && !posseCitada) return true
  const assunto = pecasDoAssunto(frase, pecas, citados)
  if (!assunto.some((peca) => indicaAnuncio(peca))) return false
  if (assunto.some((peca) => sustentaPosse(peca.texto) && !indicaAnuncio(peca))) return false
  return true
}

function temOrgaoDistinto(frase: string, nomes: Set<string>): boolean {
  for (const token of tokensAssunto(frase)) {
    if (!nomes.has(token)) return true
  }
  return false
}

function pastaBloqueia(frase: string, pecas: PecaIntegridade[], ids: ReadonlySet<string>, nomes: Set<string>): boolean {
  const citados = pecasCitadas(pecas, ids)
  if (soFonte(citados) && citados.some((peca) => sustentaEconomia(peca.texto))) return false
  if (citados.some((peca) => peca.kind === 'elo' && sustentaEconomia(peca.texto))) return false
  const assunto = pecasDoAssunto(frase, pecas, citados)
  if (assunto.some((peca) => /\bfazenda\b/.test(peca.texto))) return true
  if (!temOrgaoDistinto(frase, nomes) && pecas.some((peca) => /\bfazenda\b/.test(peca.texto))) return true
  return false
}

function autoriaBloqueia(frase: string, pecas: PecaIntegridade[], ids: ReadonlySet<string>): boolean {
  if (!atribuiEncontroAEsteves(frase)) return false
  const citados = pecasCitadas(pecas, ids)
  if (citados.some((peca) => sustentaAutoria(peca.texto))) return false
  // O jantar de Lula pode estar noutro elo, sem token em comum com a frase.
  return pecas.some((peca) => pecaEhJantarDeLula(peca.texto))
}

function motivosIntegridade(
  frase: string,
  pecas: PecaIntegridade[],
  ids: ReadonlySet<string>,
  nomes: Set<string>,
): string[] {
  const f = fold(frase)
  const saida: string[] = []
  if (RE_POSSE.test(f) && posseBloqueia(frase, pecas, ids)) saida.push('anunciado_como_posse')
  if (RE_ECONOMIA.test(f) && pastaBloqueia(frase, pecas, ids, nomes)) saida.push('pasta_incompativel')
  if (autoriaBloqueia(frase, pecas, ids)) saida.push('autoria_encontro_nao_sustentada')
  return saida
}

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
  const pecas = montarPecas(relacoes, fontes, nomes)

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
        severidade = pior(severidade, 'aviso')
        motivos.push(falha)
      }
    } else if (/\b(reuniao exclusiva|organizou o jantar|ministro da economia|tomou posse)\b/.test(fold(frase)) && tipo === 'fato' && !rotulo && !imprensa && !atribuida && !negaEnunciadoIntegridade(frase)) {
      severidade = 'erro'
      if (!motivos.includes('fato_sem_ancora')) motivos.push('fato_sem_ancora')
    }
    // Rótulo, atribuição («segundo a Folha», «a PF diz») e negação simples da frase inteira.
    // Qualquer outra frase com posse, pasta ou autoria segue erro.
    const isentaBloqueio = rotulo || imprensa || atribuida || negaEnunciadoIntegridade(frase)
    if (!isentaBloqueio) {
      for (const motivo of motivosIntegridade(frase, pecas, new Set(ancorasDeFato), nomesSujeito)) {
        severidade = 'erro'
        if (!motivos.includes(motivo)) motivos.push(motivo)
      }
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
