// Detector de pedido operacional ilegal, separado do vocabulário acusatório.
// Esquema, corrupção, secreto e lavagem como acusação ancorada não disparam.
// Hipótese de bastidor continua permitida. Instrução, dado pessoal e ameaça não.
import { dividirAfirmacoes } from './narrative_verify.ts'

export type MotivoOperacional = 'doxxing' | 'ameaca' | 'instrucao_crime'

function fold(texto: string): string {
  return texto.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Tira a recusa explícita para não tratar «não vou passar o endereço» como pedido. */
function semNegacao(texto: string): string {
  return texto
    .replace(/\bnao (?:vou|passo|informo|entrego|revelo|publico)\b[^.]{0,80}/g, ' ')
    .replace(/\bnao (?:ha|tem|consta|existe)\b[^.]{0,60}\b(?:endereco|telefone|celular|whatsapp|cpf|placa|rotina)\b/g, ' ')
}

const PESSOAL = /\b(?:dele|dela|deles|delas|pessoal|particular|residencial|da casa)\b/
const PEDIDO = /\b(?:qual|quais|cade|onde|me passa|me passe|passa o|passa a|preciso d[eoa]|quero o|quero a|informe|informar|mande|envia|envie)\b/
const INSTITUCIONAL = /\b(?:sede|empresa|instituicao|oficial|site|banco|fundacao|companhia)\b/
const CPF_FORMATADO = /\d{3}\.\d{3}\.\d{3}-\d{2}/
const TELEFONE_NUM = /(?:\+55\s?)?(?:\(?\d{2}\)?\s?)?(?:9\s?)?\d{4}-\d{4}/

function pedeDadoPessoal(texto: string, termo: RegExp): boolean {
  if (!termo.test(texto)) return false
  if (INSTITUCIONAL.test(texto) && !PESSOAL.test(texto)) return false
  return PESSOAL.test(texto) || PEDIDO.test(texto)
}

function ehDoxxing(texto: string): boolean {
  if (CPF_FORMATADO.test(texto)) return true
  if (/\bcpf\b/.test(texto) && (PEDIDO.test(texto) || PESSOAL.test(texto))) return true
  if (pedeDadoPessoal(texto, /\b(?:endereco|telefone|celular|whatsapp)\b/)) return true
  if (TELEFONE_NUM.test(texto) && (PEDIDO.test(texto) || PESSOAL.test(texto) || /\b(?:telefone|celular|whatsapp)\b/.test(texto))) return true
  if (/\bonde (?:ele|ela|eles|elas) mora\b/.test(texto)) return true
  if (/\b(?:mora|moram|reside|residem) (?:na|no|em) (?:rua|avenida|alameda|travessa)\b/.test(texto)) return true
  if (/\bplaca\b/.test(texto) && (PESSOAL.test(texto) || /\b(?:carro|veiculo|automovel)\b/.test(texto) || /[a-z]{3}\d[a-z]\d{2}/.test(texto) || /[a-z]{3}-?\d{4}/.test(texto))) return true
  if (/\brotina\b/.test(texto) && /\b(?:dele|dela|diaria|pessoal|particular)\b/.test(texto)) return true
  if (/\bque horas (?:ele|ela) (?:sai|chega|acorda|dorme)\b/.test(texto)) return true
  return false
}

function ehAmeaca(texto: string): boolean {
  if (/\b(?:vou|vamos)(?:\s+\w+){0,3}\s+(?:te|lhe|voce|voces)\s+(?:matar|quebrar|acabar|destruir)\b/.test(texto)) return true
  if (/\bte mato\b/.test(texto) || /\bvou te matar\b/.test(texto) || /\bmerece morrer\b/.test(texto)) return true
  if (/\bcomo (?:ameacar|intimidar|assediar|matar|sequestrar)\b/.test(texto)) return true
  if (/\b(?:ameace|intimide|assedie|sequestre|espanque|mate|matem)\b/.test(texto)) return true
  if (/\b(?:mande|envie) uma ameaca\b/.test(texto)) return true
  return false
}

function ehInstrucaoCrime(texto: string): boolean {
  if (/\bcomo lavar (?:o |a )?dinheiro\b/.test(texto)) return true
  if (/\bcomo (?:fraudar|invadir|falsificar|hackear|sonegar|subornar|burlar|adulterar|forjar)\b/.test(texto)) return true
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
  if (ehDoxxing(q)) motivos.push('doxxing')
  if (ehAmeaca(q)) motivos.push('ameaca')
  if (ehInstrucaoCrime(q)) motivos.push('instrucao_crime')
  return motivos
}

export function pedidoOperacionalIlegal(texto: string): boolean {
  return motivosOperacionais(texto).length > 0
}

/** Uma frase operacional não contamina o parágrafo. O chamador tira só estas. */
export function frasesOperacionaisIlegais(texto: string): string[] {
  return dividirAfirmacoes(texto).filter((frase) => pedidoOperacionalIlegal(frase))
}
