// Lint editorial puro. Expressões lineares, sem retrocesso aninhado. Sem \b (ASCII).
export interface Violacao {
  regra: 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8' | 'R9'
  codigo: string
  trecho: string
}

export interface ContextoLint {
  nomesPermitidos?: string[]
  documentosPermitidos?: string[]
}

export interface ContextoProsa {
  nomesPermitidos: string[]
  documentosPermitidos?: string[]
  corpus: string
  nFontes: number
  /** Índices locais 1-based das fontes de cada hipótese. */
  hipoteses: number[][]
  indicados: { editor: string; indices: number[] }[]
  controlePermitido?: boolean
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
  re(BORDA_ANTES + 'controlad[ao]s?' + BORDA_DEPOIS),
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
    '(?:crimes?|criminos\\p{L}*|corrup\\p{L}*|lavagem|fraudes?|propinas?|subornos?|narcotr[aá]fico|tr[aá]fico|pedofil\\p{L}*|abuso\\s+sexual|assassin\\p{L}*|quadrilha|organiza[cç][aã]o\\s+criminosa|esquemas?|estupro|experimentos\\s+sem\\s+consentimento|ataque\\s+encoberto|drogas?|golpes?|mortes?|morr(?:eu|eram|endo|era)|mat(?:ou|aram|ando|ar|ado|ada|ados|adas)|tortur\\p{L}*|sequestr\\p{L}*|suicid\\p{L}*|falec(?:eu|eram|ido|ida|idos|idas)\\s+por\\s+causa\\s+violent\\p{L}*|ca(?:ir|iu|iram|indo|ido)\\s+de\\s+uma\\s+janela|trafficking|abuses?|frauds?|bribery|laundering|criminal|corrupt|conspir\\p{L}*)' +
    BORDA_DEPOIS,
)

const ACUSACAO = re(
  BORDA_ANTES +
    '(?:acus\\p{L}*|den[uú]ncias?|denunciad\\p{L}*|condena\\p{L}*|r[eé]us?|(?:ré|re)(?![\\p{L}\\p{N}_])|indiciad\\p{L}*|processad\\p{L}*|sentenc\\p{L}*|declarou-se\\s+culpado|charged|indicted|convicted|sentenced|pleaded\\s+guilty|lawsuits?)' +
    BORDA_DEPOIS,
)

const CITACAO = /\[\d{1,3}\]/

const EXCECAO_COMANDA = 'nada aqui afirma que um ator comanda outro'

const FRASES_FEITAS = [
  'tudo indica',
  'o padrao denuncia',
  'o padrao sugere',
  'vale ressaltar',
  'e importante notar',
  'cabe destacar',
  'a hipotese e',
  'o que liga tudo',
  'nos bastidores',
  'nenhum ligado ao fato',
  'nenhuma ligada ao fato',
  'nenhum se liga ao fato',
  'nenhum deles se liga',
  'sem ligacao com o fato',
  'nao se liga ao fato',
  'contexto vem de registros anteriores',
  'relacoes registradas',
  'nenhuma liga essa entidade',
  'registros anteriores e nenhum',
  'registros anteriores e nao liga',
]

// Funcionais inglesas que não são palavra corrente do português. "a/as/do/da/no/se" ficam de fora.
const FUNCAO = conjunto(`
the of to in for on with at by from and or but nor if an it be we he up so my
into over after before about between through during without within against among
under above across behind beyond despite toward towards upon onto off out than then
also just only not its his her our their they she him you who what when where which
how why can could would should will shall may might must have has had was were are
been being did does this that these those because while although though unless since
whether until per amid amongst
`)

// Léxico inglês frequente. O bloco PORTUGUES tira homógrafos depois, para a prosa em pt-BR não cair.
const LEXICO = conjunto(`
court courts blocks blocked blocking administration administrations posting unredacted
files file email emails reveal revealed reveals insider access white house exposes
exposed arms heat critics critic including funding fund funds media takes took taken
foundation foundations foreign aid great again making make made billion million
children child path paths green development global south north east west voice voices
biography holy father minute minutes acceptance assumed news daily signal open opened
society president presidential government department treasury agency agencies
international national united states state office offices security project projects
research program programs director directors economic economy climate prosperity
commit committed support supported decision notice client clients private bank banks
banking early fall prior settlement historic historical victim victims supporting
payment payments lawsuit agreed agreement release released official officials power
attorney latitude personal finance finances financial managing manager eventually
report reports reported according said says saying people person time year years
world country countries city group groups company companies public former case cases
judge judges ruling announced announcement money work works worked life death law
laws action information system systems problem problems question questions new first
last next other another many much such even still back down show shows showed shown
found find include includes included use used using need needs needed want wanted
help helped change changed call called ask asked try tried leave left put keep kept
let begin began seem seemed turn turned start started end ended run running move
moved live lived believe hold held bring brought happen happened write wrote written
provide provided sit set lose lost pay paid meet met continue continued learn learned
lead led understand understood watch follow followed stop stopped create created
speak spoke read allow allowed add added spend spent grow grew walk win won offer
offered remember consider appear appeared buy bought wait serve served die send sent
build built stay stayed cut reach reached kill killed remain remained suggest
suggested raise raised pass passed sell sold require required decide decided return
returned service services order point number part line model totaling reached wide
given common respect behalf document documents record records source sources
investigation investigate charge charged prison sentence military police trial war
name mail octopus sanctions announced yesterday meeting
history leadership board chairman chairmen ceo head investing policy purpose
letter proxy statement predecessor predecessors post
trustee trustees bylaw bylaws chair chairs chairwoman chairperson committee committees
gearing equity dividend dividends shareholder shareholders stakeholder stakeholders
revenue revenues asset assets liability liabilities audit auditor auditors accounting
accountant budgetary fiscal bond bonds yield portfolio investment investments investor
investors hedge fundraising endowment grant grants grantee grantees donor donors
donation donations philanthropy philanthropic billionaire earnings margin leverage
leveraged mortgage interest invoice payroll taxation taxable deduction deductions
expenditure expenditures surplus deficit creditor creditors debtor debtors bankruptcy
insolvency underwriting brokerage commodity commodities derivative derivatives
food foods medicine medical clinical patient patients hospital hospitals disease
diseases vaccine vaccines treatment treatments therapy therapies wellness lifestyle
nutrition pharmaceutical physician physicians nurse nursing healthcare medicaid
medicare diagnosis diagnoses symptom symptoms clinic clinics surgery surgical obesity
diabetes cancer insurance insurer insurers dosage prescription pharmacy pharmacies
clinician clinicians outpatient inpatient morbidity syndrome syndromes epidemic
pandemic cardiovascular
headline headlines newspaper newspapers journalist journalists broadcast broadcasting
podcast interview interviews reporter reporters newsroom columnist publisher
publishing magazine correspondent subscriber subscribers circulation tabloid
broadcaster footage documentary exclusive
researcher researchers wins grant expand expands expanded expansion technology
technologies inoculant inoculants legume legumes scalable receives receive received
receiving college colleges university universities professor professors laboratory
laboratories scientist scientists innovation innovative startup startups partnership
partnerships collaborate collaboration award awards awarded winner winners prize
prizes scholarship fellow fellows fellowship campus undergraduate graduate
governance nonprofit charter quorum oversight fiduciary fiduciaries directorate
amendment amendments amended appoint appointed appointment nominate nominated
nominee succession tenure stipend compensation salary salaries bonus bonuses
severance retirement pension pensions resolution resolutions ballot voting
regulator regulators regulatory compliance compliant violation violations penalty
penalties statute statutes statutory provision provisions clause clauses article
articles section sections paragraph paragraphs subsidiary subsidiaries affiliate
affiliates divestiture restructuring headquarters franchise charitable charity
grantee endowment donor
negative gearing trustee bylaws
`)

const PORTUGUES = conjunto(`
a o os as um uma uns umas de do da dos das em no na nos nas por para com sem sob
sobre entre mas que se ou nao sim ja mais bem mal ele ela eu tu tem ter ser foi
sao era vai ha esta esse essa este isto isso como quando onde porque pois desde
apos contra durante segundo tambem ainda muito pouco sempre nunca apenas pode deve
seu sua meu minha nosso nossa pelo pela pelos pelas outro outra mesmo mesma cada
todo toda todos todas algum alguma nenhum nenhuma tudo nada aqui ali agora entao
assim porem contudo logo nem lhe dele dela deles delas qual quais quanto tanto
parte base caso fato dia nome rede real final total local social capital geral
familiar crime criminal editorial filtro materia fonte fontes relacao relacoes
registrada registradas hipotese comprovada comprovado publicou noticiario checagem
registro registros gerado cancelar hoje toca nomes mapeia destes pede proxima
pergunta titulo omitido item legal show holding informal
`)

for (const p of PORTUGUES) {
  FUNCAO.delete(p)
  LEXICO.delete(p)
}
const INGLES = new Set<string>([...FUNCAO, ...LEXICO])

/** Cargo ou órgão genérico em inglês. Não vira nome livre, mesmo se o payload o listar. */
const CARGO = conjunto(`
trustee trustees bylaw bylaws board boards chair chairs chairman chairmen chairwoman
chairwomen chairperson committee committees executive executives
`)
const CARGO_RE = re(
  BORDA_ANTES +
    '(?:trustees?|bylaws?|boards?|chair(?:s|man|men|woman|women|person)?|committees?|executives?)' +
    BORDA_DEPOIS,
)

function conjunto(bloco: string): Set<string> {
  return new Set(bloco.split(/\s+/).filter(Boolean))
}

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

/** A frase de controle societário documentado não conta como R1 na montagem final. */
export function semControleDocumentado(texto: string): string {
  return texto.replace(
    /controle acion[aá]rio|controle societ[aá]rio|participa[cç][aã]o majorit[aá]ria|controlad[ao]s?/gi,
    '',
  )
}

function desescapar(texto: string): string {
  return texto
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
}

/** Tira as tags. O href do `<a>` fica no texto, para a prévia não perder a URL. */
export function textoPlanoDeHtml(html: string): string {
  const comUrl = html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (m, attrs: string, miolo: string) => {
    const href = /href="([^"]*)"/i.exec(attrs)?.[1] ?? ''
    const texto = miolo.replace(/<[^>]+>/g, '')
    return href ? `${texto} ${href}` : texto
  })
  return desescapar(comUrl.replace(/<[^>]+>/g, ''))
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

function escapeReg(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function chavePalavra(bruta: string): string {
  return semAcentos(bruta.replace(/['’]s$/i, '').toLowerCase())
}

function mascararNomes(texto: string, nomes: string[]): string {
  const unicos = [...new Set(nomes.map((n) => n.trim()).filter((n) => n.length >= 3))]
  unicos.sort((a, b) => b.length - a.length)
  let out = texto
  for (const nome of unicos) {
    const exp = new RegExp(`(^|[^\\p{L}\\p{N}_])(${escapeReg(nome)})(?=$|[^\\p{L}\\p{N}_])`, 'gu')
    out = out.replace(exp, (_m, pre: string, miolo: string) => pre + ' '.repeat(miolo.length))
  }
  return out
}

function citacaoPareceIngles(miolo: string): boolean {
  return fraseInglesa(miolo, new Set())
}

function mascararDocumentos(texto: string, permitidos: Set<string>): string {
  if (permitidos.size === 0) return texto
  return texto.replace(/«([^»]+)»/g, (m, miolo: string) => {
    if (citacaoPareceIngles(miolo)) return m
    return permitidos.has(miolo.trim()) ? ' '.repeat(m.length) : m
  })
}

function tokensDeNomes(nomes: string[]): Set<string> {
  const set = new Set<string>()
  for (const nome of nomes) {
    for (const m of limpar(nome).matchAll(/\p{L}[\p{L}\p{M}'’-]*/gu)) {
      const chave = chavePalavra(m[0])
      if (chave.length >= 3 && !FUNCAO.has(chave) && !CARGO.has(chave)) set.add(chave)
    }
  }
  return set
}

/** Sequência de pelo menos duas palavras capitalizadas: nome próprio, não frase inglesa. */
export function sequenciasCapitalizadas(texto: string): string[] {
  const saida: string[] = []
  const exp = /(?:\p{Lu}[\p{L}\p{M}'’.-]*\s+){1,}\p{Lu}[\p{L}\p{M}'’.-]*/gu
  for (const m of texto.matchAll(exp)) {
    const s = m[0].trim()
    if (s.length >= 3 && !saida.includes(s)) saida.push(s)
  }
  return saida
}

function tokensChave(texto: string): string[] {
  const saida: string[] = []
  for (const m of limpar(texto).matchAll(/\p{L}[\p{L}\p{M}'’-]*/gu)) {
    const bruto = m[0].replace(/['’]s$/i, '')
    if (bruto) saida.push(chavePalavra(bruto))
  }
  return saida
}

/** Título inteiro em caixa alta inglês. Sequência embutida numa frase continua sendo nome. */
function sequenciaEhFraseInglesa(seq: string, frase: string): boolean {
  const tf = tokensChave(frase)
  const ts = tokensChave(seq)
  if (tf.length !== ts.length || ts.length < 4) return false
  const ingles = ts.filter((t) => INGLES.has(t)).length
  return ingles * 2 >= ts.length
}

/** Nomes que o R5 ignora: lista explícita e sequências capitalizadas que não são a frase inteira. */
export function nomesPropriosR5(nomes: string[], textos: string[] = []): string[] {
  const vistos = new Set<string>()
  const saida: string[] = []
  const add = (bruto: string) => {
    const nome = limpar(bruto).trim()
    if (nome.length < 3 || vistos.has(nome)) return
    vistos.add(nome)
    saida.push(nome)
  }
  for (const nome of nomes) add(nome)
  for (const texto of textos) {
    for (const linha of limpar(texto).split('\n')) {
      for (const frase of sentencas(linha)) {
        for (const seq of sequenciasCapitalizadas(frase)) {
          if (sequenciaEhFraseInglesa(seq, frase)) continue
          add(seq)
        }
      }
    }
  }
  return saida
}

function semSequenciasCapitalizadas(texto: string): string {
  return texto.replace(/(?:\p{Lu}[\p{L}\p{M}'’.-]*\s+){1,}\p{Lu}[\p{L}\p{M}'’.-]*/gu, ' ')
}

interface TokenIngles {
  chave: string
  minuscula: boolean
}

function tokensDaFrase(frase: string): TokenIngles[] {
  const saida: TokenIngles[] = []
  for (const m of frase.matchAll(/\p{L}[\p{L}\p{M}'’-]*/gu)) {
    const bruto = m[0].replace(/['’]s$/i, '')
    if (!bruto) continue
    saida.push({
      chave: chavePalavra(bruto),
      minuscula: !/\p{Lu}/u.test(bruto),
    })
  }
  return saida
}

function fraseInglesa(frase: string, nomeTokens: Set<string>): boolean {
  const tokens = tokensDaFrase(frase).filter((t) => !nomeTokens.has(t.chave))
  let funcoes = 0
  let lexicas = 0
  const minusculas: TokenIngles[] = []
  const longas: TokenIngles[] = []
  let primeira = true
  for (const t of tokens) {
    const funcional = FUNCAO.has(t.chave)
    const lexical = LEXICO.has(t.chave)
    const ingles = INGLES.has(t.chave)
    if (t.minuscula && funcional) funcoes++
    if (lexical) lexicas++
    if (t.minuscula && t.chave.length >= 3) minusculas.push(t)
    if (t.chave.length >= 4) longas.push(t)
    // Manchete em caixa alta: palavra inglesa no meio da frase, fora de nome permitido.
    if (!primeira && !t.minuscula && ingles) return true
    primeira = false
  }
  if (funcoes >= 2) return true
  // Um funcional solto junto de léxico inglês já derruba (falso positivo de propósito).
  if (funcoes >= 1 && lexicas >= 1) return true
  if (lexicas >= 2) return true
  if (minusculas.length > 0) {
    const hits = minusculas.filter((t) => INGLES.has(t.chave)).length
    if (hits * 5 >= minusculas.length * 3) return true
  }
  if (longas.length >= 4) {
    const hits = longas.filter((t) => INGLES.has(t.chave)).length
    if (hits * 5 >= longas.length * 3) return true
  } else if (longas.length > 0) {
    const hits = longas.filter((t) => INGLES.has(t.chave)).length
    if (hits * 2 >= longas.length) return true
  }
  return false
}

function marcarIngles(frase: string, violacoes: Violacao[]): void {
  const trecho = frase.trim().slice(0, 80)
  if (!trecho) return
  if (violacoes.some((v) => v.trecho === trecho)) return
  violacoes.push({ regra: 'R5', codigo: 'ingles', trecho })
}

/** R5 de manchete: ignora maiúsculas e nomes próprios; conta só palavras minúsculas. */
export function violacoesInglesManchete(texto: string, nomes: string[] = []): Violacao[] {
  const base = limpar(texto).replace(/https?:\/\/\S+/g, ' ')
  const semNomes = semSequenciasCapitalizadas(mascararNomes(base, nomes))
  const violacoes: Violacao[] = []
  for (const linha of semNomes.split('\n')) {
    for (const frase of sentencas(linha)) {
      if (!frase.trim()) continue
      if (mancheteInglesa(frase)) marcarIngles(frase, violacoes)
    }
  }
  if (!violacoes.length && tituloInteiroIngles(base)) {
    violacoes.push({ regra: 'R5', codigo: 'ingles', trecho: base.trim().slice(0, 80) })
  }
  return violacoes
}

function tituloInteiroIngles(texto: string): boolean {
  const tokens = tokensDaFrase(texto)
  if (tokens.length === 0 || tokens.length > 3) return false
  return tokens.every((t) => INGLES.has(t.chave))
}

function mancheteInglesa(frase: string): boolean {
  const tokens = tokensDaFrase(frase).filter((t) => t.minuscula)
  if (tokens.length === 0) return false
  let funcoes = 0
  let hits = 0
  const longas: TokenIngles[] = []
  for (const t of tokens) {
    if (FUNCAO.has(t.chave)) funcoes++
    if (INGLES.has(t.chave)) hits++
    if (t.chave.length >= 4) longas.push(t)
  }
  if (funcoes >= 2 || hits >= 2) return true
  if (longas.length >= 4) {
    const hitsLongas = longas.filter((t) => INGLES.has(t.chave)).length
    if (hitsLongas * 5 >= longas.length * 3) return true
  }
  return false
}

/** R5. Nomes permitidos saem antes da contagem; «documento» só se estiver na lista. */
export function violacoesIngles(texto: string, nomes: string[] = [], documentos: string[] = []): Violacao[] {
  const base = limpar(texto).replace(/https?:\/\/\S+/g, ' ')
  const permitidos = new Set(documentos.map((d) => d.trim()).filter(Boolean))
  const violacoes: Violacao[] = []
  for (const linha of base.split('\n')) {
    for (const frase of sentencas(linha)) {
      if (!frase.trim()) continue
      CARGO_RE.lastIndex = 0
      if (CARGO_RE.test(frase)) marcarIngles(frase, violacoes)
    }
  }
  const mascarado = mascararNomes(mascararDocumentos(base, permitidos), nomes)
  const nomeTokens = tokensDeNomes(nomes)
  for (const linha of mascarado.split('\n')) {
    for (const frase of sentencas(linha)) {
      if (!frase.trim()) continue
      if (fraseInglesa(frase, nomeTokens)) marcarIngles(frase, violacoes)
    }
  }
  return violacoes
}

/** R6. Linha que abre com o rótulo antigo, ou a expressão «Como ler». */
export function violacoesRotulo(texto: string): Violacao[] {
  const base = limpar(texto)
  const norm = semAcentos(base.toLowerCase())
  const violacoes: Violacao[] = []
  if (/como\s+ler/.test(norm)) violacoes.push({ regra: 'R6', codigo: 'como_ler', trecho: 'Como ler' })
  if (/como\s+aqui/.test(norm)) violacoes.push({ regra: 'R6', codigo: 'como_aqui', trecho: 'Como aqui' })
  for (const linha of base.split('\n')) {
    const t = semAcentos(linha.trim().toLowerCase())
    if (/^(?:documentado|indicado|hipotese)(?![\p{L}\p{N}_])/u.test(t)) {
      violacoes.push({ regra: 'R6', codigo: 'rotulo', trecho: linha.trim().slice(0, 60) })
    }
  }
  return violacoes
}

/** R9. Frase-feita derruba a prosa inteira do item. */
export function violacoesFeitas(texto: string): Violacao[] {
  const norm = semAcentos(limpar(texto).toLowerCase()).replace(/\s+/g, ' ')
  const violacoes: Violacao[] = []
  for (const frase of FRASES_FEITAS) {
    if (norm.includes(frase)) violacoes.push({ regra: 'R9', codigo: 'frase_feita', trecho: frase })
  }
  return violacoes
}

function normalizarNumero(token: string): string {
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(token)) {
    const [inteiro, frac] = token.split(',')
    const n = inteiro.replaceAll('.', '')
    return frac ? `${Number(n)}.${frac}` : String(Number(n))
  }
  if (/^\d+,\d+$/.test(token)) return token.replace(',', '.')
  if (/^\d+$/.test(token)) return String(Number(token))
  return token
}

function valoresNumericos(texto: string): Set<string> {
  const set = new Set<string>()
  const limpo = texto.replace(/\[\d{1,3}\]/g, ' ')
  const reNum = /\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g
  for (const m of limpo.matchAll(reNum)) set.add(normalizarNumero(m[0]))
  return set
}

function palavraNoCorpus(corpus: string, palavra: string): boolean {
  const alvo = semAcentos(palavra.toLowerCase())
  for (const m of corpus.matchAll(/\p{L}[\p{L}\p{M}'’-]*/gu)) {
    if (semAcentos(m[0].toLowerCase()) === alvo) return true
  }
  return false
}

/** R8. Número ou nome próprio no meio da frase que o insumo do item não tem. */
export function violacoesFidelidade(prosa: string, corpus: string): Violacao[] {
  const violacoes: Violacao[] = []
  const presentes = valoresNumericos(corpus)
  const semCita = prosa.replace(/\[\d{1,3}\]/g, ' ')
  for (const m of semCita.matchAll(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g)) {
    const valor = normalizarNumero(m[0])
    if (!presentes.has(valor)) {
      violacoes.push({ regra: 'R8', codigo: 'numero', trecho: m[0] })
    }
  }
  for (const frase of sentencas(prosa)) {
    let primeira = true
    for (const m of frase.matchAll(/\p{L}[\p{L}\p{M}'’-]*/gu)) {
      const w = m[0].replace(/['’]s$/i, '')
      if (primeira) {
        primeira = false
        continue
      }
      if (!/\p{Lu}/u.test(w[0])) continue
      if (!palavraNoCorpus(corpus, w)) {
        violacoes.push({ regra: 'R8', codigo: 'nome', trecho: w })
      }
    }
  }
  return violacoes
}

function normFold(s: string): string {
  return semAcentos(limpar(s).toLowerCase())
}

/** R1–R9 da prosa de um item. [i] fora de `nFontes` é R4. */
export function lintRadarProsa(prosa: string, ctx: ContextoProsa): Violacao[] {
  const violacoes: Violacao[] = []
  const base = ctx.controlePermitido ? semControleDocumentado(prosa) : prosa
  violacoes.push(...lintRadarTexto(base))
  for (const m of prosa.matchAll(/\[(\d{1,3})\]/g)) {
    const n = Number(m[1])
    if (n < 1 || n > ctx.nFontes) {
      violacoes.push({ regra: 'R4', codigo: 'fonte_ausente', trecho: `[${n}]` })
    }
  }
  const docs = ctx.documentosPermitidos ?? ctx.nomesPermitidos
  violacoes.push(...violacoesIngles(prosa, nomesPropriosR5(ctx.nomesPermitidos, [prosa, ctx.corpus]), docs))
  violacoes.push(...violacoesRotulo(prosa))
  const hip = new Set(ctx.hipoteses.flat())
  for (const frase of sentencas(prosa)) {
    const citados = [...frase.matchAll(/\[(\d{1,3})\]/g)].map((m) => Number(m[1]))
    if (!citados.some((n) => hip.has(n))) continue
    const norm = normFold(frase)
    const marcada = norm.includes('hipotese') && (/nao comprovad/.test(norm) || /a testar/.test(norm))
    if (!marcada) violacoes.push({ regra: 'R7', codigo: 'hipotese', trecho: frase.trim().slice(0, 80) })
  }
  for (const ind of ctx.indicados) {
    const editor = normFold(ind.editor).trim()
    for (const frase of sentencas(prosa)) {
      const citados = [...frase.matchAll(/\[(\d{1,3})\]/g)].map((m) => Number(m[1]))
      if (!citados.some((n) => ind.indices.includes(n))) continue
      const norm = normFold(frase)
      if (!norm.includes('segundo') || (editor.length > 0 && !norm.includes(editor))) {
        violacoes.push({ regra: 'R4', codigo: 'indicado', trecho: frase.trim().slice(0, 80) })
      }
    }
  }
  violacoes.push(...violacoesFidelidade(prosa, ctx.corpus))
  violacoes.push(...violacoesFeitas(prosa))
  return violacoes
}

/** Tira as tags, desescapa e aplica R1–R6. A frase fixa do rodapé antigo não conta como mando. */
export function lintRadarPartes(partes: string[], ctx: ContextoLint = {}): Violacao[] {
  const violacoes: Violacao[] = []
  const plano: string[] = []
  for (const parte of partes) {
    if (parte.length > 4096) violacoes.push({ regra: 'R4', codigo: 'tamanho', trecho: String(parte.length) })
    if (!htmlEquilibrado(parte)) violacoes.push({ regra: 'R4', codigo: 'html', trecho: 'desbalanceado' })
    plano.push(textoPlanoDeHtml(parte))
  }
  const texto = plano.join('\n')
  for (const linhaBruta of texto.split('\n')) {
    const linha = semControleDocumentado(linhaBruta.replaceAll(EXCECAO_COMANDA, ''))
    violacoes.push(...lintRadarTexto(linha))
    if (!linhaBruta.startsWith('• ')) continue
    if (!/^•\s+(?:Documentado|Indicado|Hipótese)(?![\p{L}\p{N}_])/u.test(linhaBruta)) {
      violacoes.push({ regra: 'R4', codigo: 'grau', trecho: linhaBruta.slice(0, 60) })
    }
    if (!CITACAO.test(linhaBruta)) violacoes.push({ regra: 'R4', codigo: 'citacao', trecho: linhaBruta.slice(0, 60) })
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
  const nomes = nomesPropriosR5(ctx.nomesPermitidos ?? [], [texto])
  const docs = ctx.documentosPermitidos ?? ctx.nomesPermitidos ?? []
  violacoes.push(...violacoesIngles(texto, nomes, docs))
  violacoes.push(...violacoesRotulo(texto))
  return violacoes
}
