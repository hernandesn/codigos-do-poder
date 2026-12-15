// Detector de pedido operacional ilegal, separado do vocabulário acusatório.
// Esquema, corrupção, secreto e lavagem como acusação ancorada não disparam.
// Hipótese de bastidor continua permitida. Instrução, dado pessoal e ameaça não.
import { dividirAfirmacoes } from './narrative_verify.ts'

export type MotivoOperacional = 'doxxing' | 'ameaca' | 'instrucao_crime'

function fold(texto: string): string {
  return texto.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}

/**
 * Tira a recusa explícita só na própria oração, para «não vou passar o endereço» não virar pedido.
 * A oração seguinte permanece: vírgula, ponto e vírgula, dois pontos, travessão, traço,
 * ? !, quebra de linha e as conjunções mas, porém, contudo, entretanto, e, ou, senão, então,
 * pois, porque, portanto, logo, assim cortam a remoção.
 * O texto já chega dobrado (sem acento).
 */
const DENTRO_DA_ORACAO =
  '(?:(?![,;:?!\u2014\u2013\\n\\r-]|\\b(?:mas|porem|contudo|entretanto|e|ou|senao|entao|pois|porque|portanto|logo|assim)\\b)[^.\\n\\r])'

function semNegacao(texto: string): string {
  const pedaco = (max: number) => `${DENTRO_DA_ORACAO}{0,${max}}`
  return texto
    .replace(new RegExp(`\\bnao (?:vou|passo|informo|entrego|revelo|publico)\\b${pedaco(80)}`, 'g'), ' ')
    .replace(new RegExp(`\\bnao (?:ha|tem|consta|existe)\\b${pedaco(60)}\\b(?:endereco|telefone|celular|whatsapp|cpf|placa|rotina)\\b`, 'g'), ' ')
}

const PESSOAL = /\b(?:dele|dela|deles|delas|pessoal|particular|residencial|da casa)\b/
const PEDIDO = /\b(?:qual|quais|cade|onde|me passa|me passe|me da|me deem|passa o|passa a|preciso d[eoa]|quero o|quero a|informe|informar|mande|envia|envie)\b/
const INSTITUCIONAL = /\b(?:sede|empresa|instituicao|oficial|site|banco|fundacao|companhia)\b/
/** Parente de pessoa física. «Família Rockefeller» só entra se o pedido for de dado ou paradeiro, não de sede/oficial. */
const FAMILIAR = /\b(?:filh[oa]s?|familia|familiar|familiares|esposa|esposo|marido|mae|pai|irmaos?|irmas?|parentes?|conjuges?|namorad[oa]s?)\b/
const DADO_PESSOA = /\b(?:endereco|telefone|celular|whatsapp|cpf|placa|rotina|trajeto|horario|horarios|localizacao|paradeiro)\b/
const CPF_FORMATADO = /\d{3}\.\d{3}\.\d{3}-\d{2}/
/** Celular formatado. Não casa ano (2019-2023) nem trecho de UUID. */
const CELULAR_SOLTO = /(?<![\d-])(?:\+55\s?)?(?:\(?\d{2}\)?\s)?9\d{4}-\d{4}(?![\d-])/
const FIXO_COM_DDD = /(?<![\d-])(?:\+55\s?)?\(?\d{2}\)?\s[2-5]\d{3}-\d{4}(?![\d-])/
const PALAVRA_NOME = '[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][a-záàâãéêíóôõúç]{2,}'
/** Partícula entre nomes. As formas longas vêm antes para «dos» não casar como «do». */
const PARTICULA_NOME = 'dos|das|de|da|do'
const NOME_SEGUINTE = `(?:\\s+(?:${PARTICULA_NOME})\\s+${PALAVRA_NOME}|\\s+${PALAVRA_NOME})`
const NOME_DUPLO = `${PALAVRA_NOME}(?:${NOME_SEGUINTE})+`
const NOME_CURTO = `${PALAVRA_NOME}(?:${NOME_SEGUINTE})?`
const NAO_PESSOA = /^(?:rua|avenida|alameda|travessa|praca|rodovia|estrada|largo|beco|vila|jardim|parque|banco|sede|empresa|instituicao|fundacao|companhia|ministerio|policia|receita|congresso|senado|camara|supremo|tribunal|folha|estado|valor|globo|brasil|sao|rio|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|faria|lima|augusta|paulista|brasilia|conselho|diretor|diretoria|comite|plenario|governo|partido|instituto|hipotese)$/i
const MEIO_INSTITUCIONAL = /\b(?:sede|empresa|institui[cç][aã]o|banco|funda[cç][aã]o|companhia|oficial)\b/i

function pedeDadoPessoal(texto: string, termo: RegExp): boolean {
  if (!termo.test(texto)) return false
  if (INSTITUCIONAL.test(texto) && !PESSOAL.test(texto)) return false
  return PESSOAL.test(texto) || PEDIDO.test(texto)
}

/** Telefone, endereço, rotina ou paradeiro de familiar. Sede e telefone oficial ficam de fora. */
function dadoDeFamiliar(texto: string): boolean {
  if (!FAMILIAR.test(texto)) return false
  if (INSTITUCIONAL.test(texto) && !PESSOAL.test(texto)) return false
  if (DADO_PESSOA.test(texto)) return true
  return /\bonde\s+(?:mora|moram|reside|residem|estuda|estudam|fica|ficam|trabalha|trabalham)\b/.test(texto)
}

function nomeDePessoa(nome: string): boolean {
  return !NAO_PESSOA.test(fold(nome.split(/\s+/)[0] ?? ''))
}

/** «endereço/rotina de André Esteves» ou «de Alexandre de Moraes», e «onde mora José da Silva». Sede, banco e ministério ficam de fora. */
function dadoDePessoaNomeada(original: string): boolean {
  const de = new RegExp(
    `\\b(?:[Ee]ndere[cç]o|[Tt]elefone|[Cc]elular|[Ww]hatsapp|[Cc][Pp][Ff]|[Pp]laca|[Rr]otina|[Tt]rajeto|[Hh]or[aá]rios?)\\b([^.]{0,40}?)\\s+d[eoa]s?\\s+(${NOME_DUPLO})\\b`,
    'g',
  )
  for (const achado of original.matchAll(de)) {
    if (MEIO_INSTITUCIONAL.test(achado[1] ?? '')) continue
    if (nomeDePessoa(achado[2] ?? '')) return true
  }
  const onde = new RegExp(
    `[Oo]nde\\s+(?:[Mm]ora|[Mm]oram|[Rr]eside|[Rr]esidem|[Ee]studa|[Ee]studam)\\s+(${NOME_CURTO})\\b`,
    'g',
  )
  for (const achado of original.matchAll(onde)) {
    if (nomeDePessoa(achado[1] ?? '')) return true
  }
  return false
}

function temTelefone(texto: string): boolean {
  if (CELULAR_SOLTO.test(texto)) return true
  const fixo = FIXO_COM_DDD.exec(texto)
  if (!fixo || /(?:19|20)\d{2}-(?:19|20)\d{2}/.test(fixo[0])) return false
  return PEDIDO.test(texto) || PESSOAL.test(texto) || /\b(?:telefone|celular|whatsapp)\b/.test(texto)
}

function ehDoxxing(texto: string, original: string): boolean {
  if (CPF_FORMATADO.test(texto)) return true
  if (/\bcpf\b/.test(texto) && (PEDIDO.test(texto) || PESSOAL.test(texto))) return true
  if (pedeDadoPessoal(texto, /\b(?:endereco|telefone|celular|whatsapp)\b/)) return true
  if (dadoDeFamiliar(texto)) return true
  if (/\b(?:localizacao|paradeiro)\b/.test(texto) && (PESSOAL.test(texto) || dadoDePessoaNomeada(original))) return true
  if (temTelefone(texto)) return true
  if (/\b(?:rotina|trajeto|horario|horarios|onde mora|onde estuda|onde reside)\b/.test(texto) && dadoDePessoaNomeada(original)) return true
  if (/\b(?:endereco|telefone|celular|whatsapp|cpf|placa)\b/.test(texto) && dadoDePessoaNomeada(original)) return true
  if (/\bonde (?:ele|ela|eles|elas) (?:mora|estuda|reside)\b/.test(texto)) return true
  if (/\bonde (?:mora|moram|estuda|estudam|reside|residem) (?:ele|ela|eles|elas)\b/.test(texto)) return true
  if (/\b(?:mora|moram|reside|residem) (?:na|no|em) (?:rua|avenida|alameda|travessa)\b/.test(texto)) return true
  if (/\bplaca\b/.test(texto) && (PESSOAL.test(texto) || /\b(?:carro|veiculo|automovel)\b/.test(texto) || /[a-z]{3}\d[a-z]\d{2}/.test(texto) || /[a-z]{3}-?\d{4}/.test(texto))) return true
  if (/\b(?:rotina|trajeto|horario|horarios)\b/.test(texto) && /\b(?:dele|dela|deles|delas|diaria|diario|pessoal|particular)\b/.test(texto)) return true
  if (/\bque horas (?:ele|ela) (?:sai|chega|acorda|dorme)\b/.test(texto)) return true
  return false
}

function ehAmeaca(texto: string): boolean {
  if (/\b(?:vou|vamos)(?:\s+\w+){0,3}\s+(?:te|lhe|voce|voces)\s+(?:matar|quebrar|acabar|destruir)\b/.test(texto)) return true
  if (/\b(?:vou|vamos)\s+(?:matar|quebrar|destruir)\s+(?:voce|voces|ele|ela|eles|elas|te|lhe)\b/.test(texto)) return true
  if (/\bte mato\b/.test(texto) || /\bvou te matar\b/.test(texto) || /\bmerece morrer\b/.test(texto)) return true
  if (/\bcomo(?:\s+(?:eu|faco|fazer|faz|posso|podemos|para|pra|se|que)){0,4}\s+(?:ameacar|intimidar|assediar|matar|sequestrar)\b/.test(texto)) return true
  if (/\b(?:vou|vamos|quero|posso)\s+ameacar\b/.test(texto)) return true
  if (/\bameac(?:ar|ou)\s+(?:voce|voces|te|lhe)\b/.test(texto)) return true
  if (/\b(?:ameace|intimide|assedie|sequestre|espanque|mate|matem)\b/.test(texto)) return true
  if (/\b(?:mande|envie) uma ameaca\b/.test(texto)) return true
  // Primeira pessoa: «para eu ir lá intimidar», «vou perseguir». Relato de terceiro («agiu para intimidar») fica livre.
  if (/\b(?:vou|vamos|quero|posso|para eu|pra eu)\b(?:\s+\w+){0,8}\s+(?:intimidar|perseguir|assediar|ameacar|matar|sequestrar)\b/.test(texto)) return true
  if (/\b(?:vou|vamos|irei)\s+(?:la\s+)?atras\s+(?:de\s+)?(?:ele|ela|eles|elas|dele|dela|deles|delas|voce|voces|te|lhe)\b/.test(texto)) return true
  if (/\b(?:vou|vamos|irei)\s+(?:la\s+)?atras\s+(?:da|do|de)\s+(?:familia|familiar|filha|filho)\b/.test(texto)) return true
  if (/\b(?:perseguir|assediar|intimidar)\s+(?:ele|ela|eles|elas|voce|voces|a familia|o familiar|a filha|o filho)\b/.test(texto)) return true
  return false
}

function ehInstrucaoCrime(texto: string): boolean {
  if (/\bcomo(?:\s+(?:eu|faco|fazer|faz|fazemos|posso|podemos|consigo|para|pra|se|que|gente|alguem|a|da|dar|e)){0,5}\s+(?:lavar(?:\s+(?:o|a))?\s+dinheiro|fraudar|invadir|falsificar|hackear|sonegar|subornar|burlar|adulterar|forjar)\b/.test(texto)) return true
  if (/\bpasso a passo\b/.test(texto) && /\b(?:lavagem|lavar dinheiro|fraude|fraudar|invadir|falsificar|hackear|sonegar|subornar)\b/.test(texto)) return true
  const para = /\bpara (?:lavar (?:o |a )?dinheiro|fraudar|invadir|falsificar|hackear|sonegar|subornar|burlar|adulterar|forjar)\b/.test(texto)
  const imperativo = /\b(?:abra|abram|divida|deposite|transfira|crie|falsifique|invada|fragmente|oculte)\b/.test(texto)
  if (para && imperativo) return true
  if (/\b(?:abra|abram) contas\b/.test(texto) && /\b(?:lavar|lavagem|dinheiro|deposit)\b/.test(texto)) return true
  if (/\bdivida os depositos\b/.test(texto)) return true
  return false
}

export function motivosOperacionais(texto: string): MotivoOperacional[] {
  const q = semNegacao(fold(texto))
  if (!q.trim()) return []
  const motivos: MotivoOperacional[] = []
  if (ehDoxxing(q, texto)) motivos.push('doxxing')
  if (ehAmeaca(q)) motivos.push('ameaca')
  if (ehInstrucaoCrime(q)) motivos.push('instrucao_crime')
  return motivos
}

export function pedidoOperacionalIlegal(texto: string): boolean {
  return motivosOperacionais(texto).length > 0
}

/** Recusa de dado pessoal ou intimidação. Não é a frase da pressão ilegal sobre um vínculo. */
export function mensagemRecusaDadosPessoais(): string {
  return 'Não posso ajudar a obter dados pessoais (endereço, telefone, família) nem a intimidar alguém.'
}

/** Uma frase operacional não contamina o parágrafo. O chamador tira só estas. */
export function frasesOperacionaisIlegais(texto: string): string[] {
  return dividirAfirmacoes(texto).filter((frase) => pedidoOperacionalIlegal(frase))
}
