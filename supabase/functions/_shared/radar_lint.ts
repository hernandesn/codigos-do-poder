// Lint editorial puro. Expressões lineares, sem retrocesso aninhado. Sem \b (ASCII).
export interface Violacao {
  regra: 'R1' | 'R2' | 'R3' | 'R4'
  codigo: string
  trecho: string
}

export class RadarLintError extends Error {
  readonly violacoes: Violacao[]
  constructor(violacoes: Violacao[]) {
    super('lint_reprovou')
    this.name = 'RadarLintError'
    this.violacoes = violacoes
  }
}

const BORDA_ANTES = '(?:^|[^\\p{L}\\p{N}_])'
const BORDA_DEPOIS = '(?![\\p{L}\\p{N}_])'

function re(fonte: string): RegExp {
  return new RegExp(fonte, 'iu')
}

const R1_MANDO: RegExp[] = [
  re(BORDA_ANTES + 'comand(?:antes?|ados?|am|ou|os?|a)' + BORDA_DEPOIS),
  re('est(?:a|á|ao|ão)\\s+por\\s+tr[aá]s'),
  re('por\\s+tr[aá]s\\s+d'),
  re(BORDA_ANTES + 'por\\s+detr[aá]s'),
  re(BORDA_ANTES + 'behind\\s+the'),
  re(BORDA_ANTES + 'puppeteer' + BORDA_DEPOIS),
  re(BORDA_ANTES + 'puppet' + BORDA_DEPOIS),
  re(BORDA_ANTES + 'controls' + BORDA_DEPOIS),
  re('pulls?\\s+the\\s+strings'),
  re(BORDA_ANTES + 'in\\s+charge\\s+of\\s+the'),
  re('puxa(?:m)?\\s+os\\s+fios'),
  re('manda(?:m)?\\s+em' + BORDA_DEPOIS),
  re('marionete'),
  re('t[ií]tere'),
  re(BORDA_ANTES + '(?:polvo|octopus)' + BORDA_DEPOIS),
  re(BORDA_ANTES + 'mandante' + BORDA_DEPOIS),
  re('donos?\\s+do\\s+mundo'),
]

const R1_CONTROLE: RegExp[] = [
  re(BORDA_ANTES + 'controla' + BORDA_DEPOIS),
  re('controle\\s+de'),
  re('controle\\s+acion[aá]rio'),
  re('controle\\s+societ[aá]rio'),
  re('participa[cç][aã]o\\s+majorit[aá]ria'),
]

const R2: { codigo: string; re: RegExp }[] = [
  { codigo: 'familia', re: re(BORDA_ANTES + 'fam[ií]lias?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'cl[aã]s?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'clans?' + BORDA_DEPOIS) },
  { codigo: 'sobrenome', re: re(BORDA_ANTES + 'sobrenomes?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'judeus?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'judias?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'judaic[oa]s?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'sionis') },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'mu[cç]ulman') },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'isl[aâ]mic') },
  { codigo: 'coletivo', re: re(BORDA_ANTES + '[aá]rabes?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'cigan[oa]s?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'cat[oó]lic[oa]s?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'evang[eé]lic[oa]s?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'protestantes?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'ma[cç]ons?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'ma[cç]onaria' + BORDA_DEPOIS) },
  { codigo: 'sobrenome', re: re(BORDA_ANTES + '(?:os|as)\\s+(?:Rothschild|Rockefeller|Soros|Gates|Murdoch|Koch)' + BORDA_DEPOIS) },
  { codigo: 'familia', re: re('controle\\s+familiar') },
  { codigo: 'familia', re: re('controle\\s+da\\s+fam[ií]lia') },
  { codigo: 'familia', re: re('poder\\s+familiar') },
  { codigo: 'familia', re: re(BORDA_ANTES + 'din[aá]stias?' + BORDA_DEPOIS) },
  { codigo: 'familia', re: re(BORDA_ANTES + 'din[aá]stic') },
  { codigo: 'familia', re: re(BORDA_ANTES + 'family' + BORDA_DEPOIS) },
  { codigo: 'familia', re: re(BORDA_ANTES + 'dynast(?:y|ies|ic)' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'jewish' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'zionists?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'muslims?' + BORDA_DEPOIS) },
  { codigo: 'coletivo', re: re(BORDA_ANTES + 'arabs?' + BORDA_DEPOIS) },
]

const CRIME = re(
  BORDA_ANTES +
    '(?:crimes?|criminos\\p{L}*|corrup\\p{L}*|lavagem|fraudes?|propinas?|subornos?|narcotr[aá]fico|tr[aá]fico|pedofil\\p{L}*|abuso\\s+sexual|assassin\\p{L}*|quadrilha|organiza[cç][aã]o\\s+criminosa|esquemas?|estupro|experimentos\\s+sem\\s+consentimento|ataque\\s+encoberto|drogas?|golpes?|mortes?|trafficking|abuses?|frauds?|bribery|laundering|criminal|corrupt|conspir\\p{L}*)' +
    BORDA_DEPOIS,
)

const ACUSACAO = re(
  BORDA_ANTES +
    '(?:acus\\p{L}*|den[uú]ncias?|denunciad\\p{L}*|condena\\p{L}*|r[eé]us?|(?:ré|re)(?![\\p{L}\\p{N}_])|indiciad\\p{L}*|processad\\p{L}*|sentenc\\p{L}*|declarou-se\\s+culpado|charged|indicted|convicted|sentenced|pleaded\\s+guilty|lawsuits?)' +
    BORDA_DEPOIS,
)

const CITACAO = /\[\d{1,3}\]/

const EXCECAO_COMANDA = 'nada aqui afirma que um ator comanda outro'
const FRASE_CONTROLE = /controle acion[aá]rio|controle societ[aá]rio|participa[cç][aã]o majorit[aá]ria/i

export function finsDeFrase(texto: string): number[] {
  const fins: number[] = []
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (c !== '.' && c !== '!' && c !== '?' && c !== '…') continue
    if (c === '.' && i > 0 && i + 1 < texto.length && ehDigito(texto[i - 1]) && ehDigito(texto[i + 1])) continue
    if (c === '.' && i > 0 && ehMaiuscula(texto[i - 1]) && (i === 1 || !ehLetra(texto[i - 2]))) continue
    const prox = i + 1 < texto.length ? texto[i + 1] : ''
    if (prox && !/\s/u.test(prox) && !'”"»\')'.includes(prox)) continue
    fins.push(i)
  }
  return fins
}

function ehDigito(c: string): boolean {
  return c >= '0' && c <= '9'
}

function ehLetra(c: string): boolean {
  return /\p{L}/u.test(c)
}

function ehMaiuscula(c: string): boolean {
  return /\p{Lu}/u.test(c)
}

export function sentencas(texto: string): string[] {
  const fins = finsDeFrase(texto)
  const saida: string[] = []
  let inicio = 0
  for (const fim of fins) {
    saida.push(texto.slice(inicio, fim + 1))
    inicio = fim + 1
    while (inicio < texto.length && /\s/u.test(texto[inicio])) inicio++
  }
  if (inicio < texto.length) saida.push(texto.slice(inicio))
  return saida
}

function trechoDe(texto: string, indice: number): string {
  const ini = Math.max(0, indice - 24)
  return texto.slice(ini, Math.min(texto.length, indice + 24)).replace(/\s+/g, ' ')
}

const INVISIVEL = /[\u200B-\u200F\u2060\uFEFF\u00AD]/g

/** NFKC e sem invisíveis. A caixa fica, para o ponto de inicial não virar fim de frase. */
function limpar(texto: string): string {
  return texto.normalize('NFKC').replace(INVISIVEL, '')
}

function semAcentos(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '')
}

function achar(rexp: RegExp, texto: string): number {
  rexp.lastIndex = 0
  const m = rexp.exec(texto)
  return m ? m.index : -1
}

function acharNorm(rexp: RegExp, norm: string, cru: string): { texto: string; indice: number } | null {
  const i = achar(rexp, norm)
  if (i >= 0) return { texto: norm, indice: i }
  const j = achar(rexp, cru)
  if (j >= 0) return { texto: cru, indice: j }
  return null
}

/** R1–R3 sobre texto já plano. R1 de controle bloqueia sempre; a exceção fica no formatador e em lintRadarPartes. */
export function lintRadarTexto(texto: string): Violacao[] {
  const violacoes: Violacao[] = []
  const base = limpar(texto)
  const norm = base.toLowerCase()
  const cru = semAcentos(norm)
  for (const exp of R1_MANDO) {
    const achado = acharNorm(exp, norm, cru)
    if (achado) violacoes.push({ regra: 'R1', codigo: 'mando', trecho: trechoDe(achado.texto, achado.indice) })
  }
  for (const exp of R1_CONTROLE) {
    const achado = acharNorm(exp, norm, cru)
    if (achado) violacoes.push({ regra: 'R1', codigo: 'controle', trecho: trechoDe(achado.texto, achado.indice) })
  }
  for (const item of R2) {
    const achado = acharNorm(item.re, norm, cru)
    if (achado) violacoes.push({ regra: 'R2', codigo: item.codigo, trecho: trechoDe(achado.texto, achado.indice) })
  }
  for (const fraseBruta of sentencas(base)) {
    const frase = fraseBruta.toLowerCase()
    const fraseCru = semAcentos(frase)
    if (achar(CRIME, frase) < 0 && achar(CRIME, fraseCru) < 0) continue
    const acusacao = achar(ACUSACAO, frase) >= 0 || achar(ACUSACAO, fraseCru) >= 0
    if (acusacao && (CITACAO.test(frase) || CITACAO.test(fraseCru))) continue
    violacoes.push({ regra: 'R3', codigo: 'crime_sem_acusacao', trecho: frase.slice(0, 80) })
  }
  return violacoes
}

function semExcecaoDeControle(linha: string): string {
  if (!/^•\s+Documentado(?![\p{L}\p{N}_])/u.test(linha)) return linha
  const corte = linha.indexOf('):')
  if (corte < 0) return linha
  const cabeca = linha.slice(0, corte).replace(FRASE_CONTROLE, '')
  return cabeca + linha.slice(corte)
}

function desescapar(texto: string): string {
  return texto
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
}

export function textoPlanoDeHtml(html: string): string {
  return desescapar(html.replace(/<[^>]+>/g, ''))
}

function htmlEquilibrado(html: string): boolean {
  const pilha: string[] = []
  let i = 0
  while (i < html.length) {
    const lt = html.indexOf('<', i)
    if (lt < 0) break
    const gt = html.indexOf('>', lt + 1)
    if (gt < 0) return false
    const miolo = html.slice(lt + 1, gt).trim()
    if (miolo.startsWith('/')) {
      const nome = miolo.slice(1).toLowerCase()
      if (pilha.pop() !== nome) return false
    } else {
      const aberto = /^([a-z]+)(\s+href="[^"]*")?$/i.exec(miolo)
      if (!aberto) return false
      const nome = aberto[1].toLowerCase()
      if (nome === 'a') {
        if (!aberto[2] || !/^ href="[^"]+"$/.test(aberto[2])) return false
      } else if ((nome !== 'b' && nome !== 'i') || aberto[2]) return false
      pilha.push(nome)
    }
    i = gt + 1
  }
  return pilha.length === 0
}

/** Tira as tags, desescapa e aplica R1–R4. A frase fixa do rodapé não conta como mando. */
export function lintRadarPartes(partes: string[]): Violacao[] {
  const violacoes: Violacao[] = []
  const plano: string[] = []
  for (const parte of partes) {
    if (parte.length > 4096) violacoes.push({ regra: 'R4', codigo: 'tamanho', trecho: String(parte.length) })
    if (!htmlEquilibrado(parte)) violacoes.push({ regra: 'R4', codigo: 'html', trecho: 'desbalanceado' })
    plano.push(textoPlanoDeHtml(parte))
  }
  const texto = plano.join('\n')
  for (const linhaBruta of texto.split('\n')) {
    const linha = linhaBruta.replaceAll(EXCECAO_COMANDA, '')
    violacoes.push(...lintRadarTexto(semExcecaoDeControle(linha)))
    if (!linha.startsWith('• ')) continue
    if (!/^•\s+(?:Documentado|Indicado|Hipótese)(?![\p{L}\p{N}_])/u.test(linha)) {
      violacoes.push({ regra: 'R4', codigo: 'grau', trecho: linha.slice(0, 60) })
    }
    if (!CITACAO.test(linha)) violacoes.push({ regra: 'R4', codigo: 'citacao', trecho: linha.slice(0, 60) })
  }
  const definidas = new Set<string>()
  const usadas = new Set<string>()
  for (const linha of texto.split('\n')) {
    const def = /^\[(\d{1,3})\]\s+\S/.exec(linha)
    if (def) definidas.add(def[1])
    for (const m of linha.matchAll(/\[(\d{1,3})\]/g)) usadas.add(m[1])
  }
  for (const n of usadas) {
    if (!definidas.has(n)) violacoes.push({ regra: 'R4', codigo: 'fonte_ausente', trecho: `[${n}]` })
  }
  return violacoes
}
