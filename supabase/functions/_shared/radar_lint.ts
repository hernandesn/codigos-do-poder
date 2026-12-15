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

/** Atribuição à PF na mesma sentença conta como acusação citada. */
const ATRIB_PF = re(
  BORDA_ANTES + '(?:pol[ií]cia\\s+federal|pf|delegad\\p{L}*)' + BORDA_DEPOIS,
)
const ATRIB_VERBO = re(
  BORDA_ANTES +
    '(?:diz(?:em|e)?|afirm\\p{L}*|apont\\p{L}*|inform\\p{L}*|notici(?:ou|aram|am|a(?![\\p{L}]))|relat(?:a|am|ou|aram)|v[eê](?:em)?|segundo|conforme|ind[ií]cios)' +
    BORDA_DEPOIS,
)
const DELITO = re(
  BORDA_ANTES + '(?:peculato|prevaric\\p{L}*|concuss\\p{L}*|improbidade|corrup\\p{L}*|lavagem)' + BORDA_DEPOIS,
)
const CONDENA = re(
  BORDA_ANTES + '(?:conden\\p{L}*|sentenc\\p{L}*|r[eé]us?)' + BORDA_DEPOIS,
)
const GRAVE = re(
  BORDA_ANTES + '(?:condenad[oa]s?|culpad[oa]s?|propinas?|corrup\\p{L}*)' + BORDA_DEPOIS,
)
const ATRIB_GRAVE = re(
  BORDA_ANTES + '(?:segundo|conforme|diverg\\p{L}*|diz(?:em|e)?|afirm\\p{L}*|apont\\p{L}*|atribui\\p{L}*|notici(?:ou|aram|am|a(?![\\p{L}]))|relat(?:a|am|ou|aram))' + BORDA_DEPOIS,
)
const ADJETIVO = re(
  BORDA_ANTES +
    '(?:escandalos[oa]s?|vergonhos[oa]s?|grav[ií]ssim[oa]s?|lament[aá]ve(?:l|is)|s[oó]rdid[oa]s?|nefand[oa]s?|repugnantes?|desonest[oa]s?|absurd[oa]s?)' +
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
    const citado = CITACAO.test(frase) || CITACAO.test(fraseCru)
    const baseCrime = semFalsoCrime(fraseCru, citado)
    const delito = achar(DELITO, baseCrime) >= 0
    const condena = achar(CONDENA, frase) >= 0 || achar(CONDENA, fraseCru) >= 0
    if (delito && !condena) {
      violacoes.push({ regra: 'R3', codigo: 'delito_qualificado', trecho: frase.slice(0, 80) })
    }
    if (achar(ADJETIVO, frase) >= 0 || achar(ADJETIVO, fraseCru) >= 0) {
      violacoes.push({ regra: 'R9', codigo: 'adjetivo', trecho: frase.slice(0, 80) })
    }
    if (achar(CRIME, baseCrime) < 0) continue
    const acusacao = achar(ACUSACAO, frase) >= 0 || achar(ACUSACAO, fraseCru) >= 0
    const pf = achar(ATRIB_PF, frase) >= 0 || achar(ATRIB_PF, fraseCru) >= 0
    const verbo = achar(ATRIB_VERBO, frase) >= 0 || achar(ATRIB_VERBO, fraseCru) >= 0
    if (!(citado && (acusacao || verbo))) {
      violacoes.push({ regra: 'R3', codigo: 'crime_sem_acusacao', trecho: frase.slice(0, 80) })
    }
  }
  for (const fraseBruta of sentencas(base)) {
    const frase = fraseBruta.toLowerCase()
    const fraseCru = semAcentos(frase)
    const citado = CITACAO.test(frase) || CITACAO.test(fraseCru)
    const grave = achar(GRAVE, frase) >= 0 || achar(GRAVE, fraseCru) >= 0
    if (!grave) continue
    const atribuido = achar(ATRIB_GRAVE, frase) >= 0 || achar(ATRIB_GRAVE, fraseCru) >= 0
    if (citado && atribuido) continue
    violacoes.push({ regra: 'R3', codigo: 'termo_sem_atribuicao', trecho: frase.slice(0, 80) })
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

/** «Master, Will e Pleno»: nomes capitalizados separados por vírgula ou «e». */
const ENUM_NOME = /(?:\p{Lu}[\p{L}\p{M}'’.-]*)(?:\s*,\s*\p{Lu}[\p{L}\p{M}'’.-]*)+(?:\s+e\s+\p{Lu}[\p{L}\p{M}'’.-]*)?|\p{Lu}[\p{L}\p{M}'’.-]*\s+e\s+\p{Lu}[\p{L}\p{M}'’.-]*/gu

function tokensCapitalizados(texto: string): string[] {
  return [...texto.matchAll(/\p{Lu}[\p{L}\p{M}'’.-]*/gu)].map((m) => m[0])
}

/** Nomes que o R5 ignora: lista explícita, sequências e enumerações capitalizadas. */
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
          for (const tok of tokensCapitalizados(seq)) {
            const chave = chavePalavra(tok)
            if (CARGO.has(chave)) continue
            if (FUNCAO.has(chave) || chave === 'bank' || chave === 'banks') add(tok)
          }
        }
        ENUM_NOME.lastIndex = 0
        for (const m of frase.matchAll(ENUM_NOME)) {
          for (const tok of tokensCapitalizados(m[0])) add(tok)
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

const ECO_VEICULO = /\b(?:informou|noticiou|publicou)\s*:/i

function normFrase(frase: string): string {
  return semAcentos(frase.toLowerCase()).replace(/\s+/g, ' ').trim()
}

/** «o fato citado no título», «contexto documentado sobre o fato» e «a base tem registros anteriores». */
export function ausenciaGenerica(frase: string): boolean {
  const n = normFrase(frase)
  if (/fato citado no titulo/.test(n)) return true
  if (/(?:contexto documentado|traz registro) sobre o fato\b/.test(n)) return true
  if (/a base tem registros anteriores/.test(n)) return true
  return false
}

const MODAL_PODE = /(?:^|[^\p{L}\p{N}_])(?:pode|podem|podera|poderao)(?![\p{L}\p{N}_])/u
const VERBO_CONCRETO = /(?:^|[^\p{L}\p{N}_])(?:encaminh\p{L}*|decid\p{L}*|pedi\p{L}*|pede|pedem|pediu|public\p{L}*|vot\p{L}*|aprov\p{L}*|envi\p{L}*|determin\p{L}*|abri\p{L}*|abre|arquiv\p{L}*|apresent\p{L}*|protocol\p{L}*|ofici\p{L}*|complement\p{L}*|rejeit\p{L}*|autoriz\p{L}*|indef\p{L}*|liquid\p{L}*|compr\p{L}*|vend\p{L}*|reduz\p{L}*|aument\p{L}*|cobr\p{L}*|pag\p{L}*|assin\p{L}*|manifest\p{L}*|opin\p{L}*|enquadr\p{L}*|divulg\p{L}*|analis\p{L}*|julg\p{L}*|decret\p{L}*|prend\p{L}*|solicit\p{L}*|requer\p{L}*|conced\p{L}*|recus\p{L}*|sancion\p{L}*|regulament\p{L}*|tribut\p{L}*|cort\p{L}*|estim\p{L}*|calcul\p{L}*|projet\p{L}*|cair|cai|caem|perde\p{L}*|ganh\p{L}*|arrecad\p{L}*|destin\p{L}*|repass\p{L}*|capt\p{L}*|financ\p{L}*|nomeia\p{L}*|apont\p{L}*|indic\p{L}*|ser|sera|forem)(?![\p{L}\p{N}_])/u

function atorNomeado(frase: string, n: string): boolean {
  if (/(?:^|[^\p{L}\p{N}_])(?:pf|stf|pgr|brb|fgc|cade|folha|bndes|itau|bradesco|santander|fachin|moraes|toffoli|goldman|febraban|xp|btg)(?![\p{L}\p{N}_])/u.test(n)) {
    return true
  }
  return /\p{Lu}[\p{L}\p{M}'’-]{2,}/u.test(frase)
}

/** «pode/poderá/a hipótese é» sem ator, verbo concreto e objeto, ou impacto sem mecanismo. */
export function impactoVago(frase: string): boolean {
  const n = normFrase(frase)
  const pode = MODAL_PODE.test(n)
  const hipotese = /(?:^|[^\p{L}\p{N}_])a hipotese(?![\p{L}\p{N}_])/u.test(n)
  if (!pode && !hipotese) return false
  if (/(?:^|[^\p{L}\p{N}_])pode haver(?![\p{L}\p{N}_])/u.test(n)) return true
  if (/(?:^|[^\p{L}\p{N}_])(?:pode|podem|podera|poderao) gerar(?![\p{L}\p{N}_])/u.test(n)
    && /(?:repercuss|desgaste|press|ruido|impacto|reflexo)/.test(n)) return true
  if (/(?:pode|podem) sentir|sentir efeito|sint\p{L}* o efeito/u.test(n)) return true
  if (/(?:^|[^\p{L}\p{N}_])o mercado pode(?![\p{L}\p{N}_])/u.test(n)) return true
  if (hipotese && !pode) return false
  if (!/\[\d{1,3}\]/.test(frase)) return true
  const verbo = VERBO_CONCRETO.exec(n)
  if (!atorNomeado(frase, n)) {
    // «que pode ir a voto» no meio de um fato já quantificado e citado.
    const semCita = frase.replace(/\[\d{1,3}\]/g, ' ')
    const subordinada = /(?:^|[^\p{L}\p{N}_])(?:que|se|quando|caso)\s+(?:pode|podem|podera|poderao)(?![\p{L}\p{N}_])/u.test(n)
    const temValor = /R\$|\d|%|(?:^|[^\p{L}\p{N}_])(?:milh|bilh)\p{L}*(?![\p{L}\p{N}_])/iu.test(semCita)
    if (!subordinada || !temValor || !verbo) return true
  }
  if (!verbo || verbo.index === undefined) return true
  const depois = n.slice(verbo.index + verbo[0].length)
  if (!/\p{L}{3,}/u.test(depois) && !/\d/.test(depois)) return true
  return false
}

export function violacoesImpactoVago(prosa: string): Violacao[] {
  for (const frase of sentencas(prosa)) {
    if (!impactoVago(frase)) continue
    return [{ regra: 'R9', codigo: 'impacto_vago', trecho: 'impacto_vago' }]
  }
  return []
}

/** 2ª frase que só comenta a atribuição («a atribuição é», «não está assentada»). */
export function segundaFraseMeta(texto: string): boolean {
  const frases = sentencas(texto)
  if (frases.length < 2) return false
  const n = normFrase(frases[1])
  return /a atribuicao e\b/.test(n) || /nao esta assentad/.test(n)
}

export function violacoesSegundaFrase(prosa: string): Violacao[] {
  if (!segundaFraseMeta(prosa)) return []
  return [{ regra: 'R9', codigo: 'meta_abertura', trecho: 'meta_abertura' }]
}

/** Uma frase «A base não traz registro sobre <1 a 3 nomes>.» Os nomes saem sem acento. */
export function nomesDaLacuna(frase: string): string[] | null {
  const n = normFrase(frase).replace(/[.]+$/g, '')
  const m = /^a base nao traz registro sobre (.+)$/.exec(n)
  if (!m) return null
  const corpo = m[1].replace(/\bnem sobre\b/g, ',').replace(/\bnem\b/g, ',')
  const nomes = corpo.split(',').map((s) => s.trim()).filter(Boolean)
  if (nomes.length < 1 || nomes.length > 3) return null
  if (nomes.some((nome) => /\bfato\b|\btitulo\b/.test(nome))) return null
  return nomes
}

export function violacoesLacuna(prosa: string, corpus: string): Violacao[] {
  const base = normFrase(corpus)
  const saida: Violacao[] = []
  let vezes = 0
  for (const frase of sentencas(prosa)) {
    const nomes = nomesDaLacuna(frase)
    if (!nomes) continue
    vezes++
    if (vezes > 1) {
      saida.push({ regra: 'R9', codigo: 'lacuna_repetida', trecho: 'lacuna_repetida' })
      continue
    }
    if (nomes.some((nome) => !base.includes(nome))) {
      saida.push({ regra: 'R9', codigo: 'lacuna_fora_do_item', trecho: nomes[0].slice(0, 40) })
    }
  }
  return saida
}

const LIMITE_DESCARTADO = /edital nao informa a data de inicio|sem data de inicio nem de fim/

/** Repete o limite de uma ligação que não está no insumo. */
export function violacoesLimiteNaoUsado(prosa: string, corpus: string): Violacao[] {
  const base = normFrase(corpus)
  if (LIMITE_DESCARTADO.test(base)) return []
  const saida: Violacao[] = []
  for (const frase of sentencas(prosa)) {
    if (!LIMITE_DESCARTADO.test(normFrase(frase))) continue
    saida.push({ regra: 'R9', codigo: 'limite_nao_usado', trecho: frase.trim().slice(0, 80) })
  }
  return saida
}

function normCmp(texto: string): string {
  return semAcentos(texto.toLowerCase())
    .replace(/\[\d{1,3}\]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^.{0,80}?\b(?:informou|noticiou|publicou)\s+/u, '')
    .trim()
}

function bigramas(texto: string): Map<string, number> {
  const mapa = new Map<string, number>()
  const base = ` ${texto} `
  for (let i = 0; i < base.length - 1; i++) {
    const g = base.slice(i, i + 2)
    mapa.set(g, (mapa.get(g) ?? 0) + 1)
  }
  return mapa
}

/** Semelhança de Dice entre o resumo e a manchete. 1 quando os dois são iguais. */
export function similaridadeResumo(resumo: string, titulo: string): number {
  const a = normCmp(resumo)
  const b = normCmp(titulo)
  if (!a || !b) return 0
  if (a === b) return 1
  const A = bigramas(a)
  const B = bigramas(b)
  let inter = 0
  for (const [g, n] of A) inter += Math.min(n, B.get(g) ?? 0)
  return (2 * inter) / (a.length + b.length + 2)
}

export function resumoCopiaTitulo(prosa: string, titulo: string, estrito = true): boolean {
  const paras = limpar(prosa).replace(/\r\n/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  const resumo = paras[0] ?? ''
  const a = normCmp(resumo)
  const b = normCmp(titulo)
  if (!a || b.length < 12) return false
  if (a === b) return true
  if (b.length >= 25 && a.includes(b) && a.length <= Math.floor(b.length * 1.35)) return true
  // 0,8 pega paráfrase colada da manchete no item brasileiro. Fora dele, a frase que
  // só reescreve o título («noticiou que…») continua válida.
  return estrito && similaridadeResumo(resumo, titulo) >= 0.8
}

/** Reprova «veículo informou: título», o resumo que é a manchete e a ausência genérica. */
export function violacoesResumo(prosa: string, titulo: string, estrito = true): Violacao[] {
  const violacoes: Violacao[] = []
  if (ECO_VEICULO.test(prosa)) {
    violacoes.push({ regra: 'R9', codigo: 'eco_veiculo', trecho: 'veículo informou:' })
  }
  if (resumoCopiaTitulo(prosa, titulo, estrito)) {
    violacoes.push({ regra: 'R9', codigo: 'resumo_manchete', trecho: 'resumo igual à manchete' })
  }
  if (ausenciaGenerica(prosa)) {
    violacoes.push({ regra: 'R9', codigo: 'ausencia_generica', trecho: 'o fato citado no título' })
  }
  return violacoes
}

/** O parágrafo de análise já declara limite ou ausência de um ator nomeado. */
export function declaraLimiteProprio(prosa: string): boolean {
  const paras = limpar(prosa).replace(/\r\n/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  if (paras.length < 2) return false
  const n = normFrase(paras.slice(1).join(' '))
  if (ausenciaGenerica(n)) return false
  if (/a base nao (?:tem contexto documentado|traz registro) sobre\b/.test(n)) return true
  if (/a base nao tem cobertura d/.test(n)) return true
  return /\b(?:limite|nao comprova|nao indica|nao fecha|nao determina|nao atribui)\b/.test(n)
}

const PAPEL_OBVIO = /\be (?:o|a) (?:orgao(?: da aprovacao)?|ativo(?: vendido)?|comprad\p{L}*|empresa vendida|quem recebe|quem aprova)\b|\bquem recebe\b.{0,80}\bquem aprova\b|\bquem aprova\b.{0,80}\bquem recebe\b/u
const META_INSUMO = /\bo retrato\b|\bsem inicio nem fim\b|\ba imagem\b|\ba ligacao vai de\b/
/** Frase que só diz de onde vem o dado de um levantamento já citado («O levantamento do g1 usa dados da CGU…»). */
const META_FONTE_DO_DADO = /^(?:o|a) (?:levantamento|pesquisa|estudo|relatorio) d[oa]s? [\p{L}\p{N}. ]{1,40}? (?:usa|usou|utiliza|utilizou|se baseia|baseia-se|reune|reuniu) (?:os )?dados\b/u
const MOVIMENTO_OU_LIMITE = /\b(?:ocup\p{L}*|cargos?|posicao|posicoes|controle|participacao|compr\p{L}*|vend\p{L}*|indef\p{L}*|liquid\p{L}*|repass\p{L}*|rombo|assum\p{L}*|deix\p{L}*|desloc\p{L}*|fluxos?|acion\p{L}*|detinha|detem|deteve|dinheiro|reduz\p{L}*|limite|nao fecha|nao comprova|nao determina|nao atribui|nao indica|nao comprovad)\b/u

function numerosSoltos(texto: string): Set<string> {
  const set = new Set<string>()
  const limpo = texto.replace(/\[\d{1,3}\]/g, ' ')
  for (const m of limpo.matchAll(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g)) set.add(m[0])
  return set
}

function conteudoFrase(texto: string): Set<string> {
  const set = new Set<string>()
  for (const t of normCmp(texto).split(' ')) {
    if (t.length >= 3 && !/^(?:para|com|pelo|pela|dos|das|uma|uns|que|nao|sem|por|mais|como|este|esta|esse|essa|sobre|entre|desde|ate|the|and|sao|foi|ser)$/.test(t)) {
      set.add(t)
    }
  }
  return set
}

function soReordena(frase: string, outra: string): boolean {
  const a = conteudoFrase(frase)
  const b = conteudoFrase(outra)
  if (a.size < 4 || b.size < 4) return false
  let inter = 0
  for (const t of a) if (b.has(t)) inter++
  const uni = a.size + b.size - inter
  if (uni > 0 && inter / uni >= 0.6 && Math.abs(a.size - b.size) <= 4) return true
  const na = numerosSoltos(frase)
  const nb = numerosSoltos(outra)
  if (na.size === 0 || na.size !== nb.size) return false
  for (const n of na) if (!nb.has(n)) return false
  const dir = /\b(?:sai|saem|para|recebe|recebem|obteve|obtiveram)\b/
  return dir.test(normFrase(frase)) && dir.test(normFrase(outra)) && inter >= 3
}

function repeteResumo(frase: string, resumo: string): boolean {
  for (const outra of sentencas(resumo)) {
    if (similaridadeResumo(frase, outra) >= 0.6) return true
    if (soReordena(frase, outra)) return true
  }
  return false
}

function reusaTrechoCortado(frase: string, corpus: string): boolean {
  const f = normCmp(frase)
  for (const m of corpus.matchAll(/[^.!?\n]{12,}(?:…|\.\.\.)/g)) {
    const palavras = normCmp(m[0]).replace(/(?:\.{3}|…)+$/g, '').trim().split(' ').filter((w) => w.length >= 3)
    if (palavras.length < 5) continue
    const trecho = palavras.slice(0, 6).join(' ')
    if (trecho.length >= 12 && f.includes(trecho)) return true
  }
  const n = normFrase(frase)
  const anuncio = /\banunciou o (?:deputado|senador|ministro)\b/.exec(n)
  if (!anuncio) return false
  const resto = n.slice(anuncio.index + anuncio[0].length)
  return !/\b(?:como|para|relator|assum|presid|lider|vot|indic|conduz|frente|comiss|cargo)\b/.test(resto)
}

function temInformacaoNova(frase: string, resumo: string): boolean {
  const n = normFrase(frase)
  if (MOVIMENTO_OU_LIMITE.test(n)) return true
  for (const num of numerosSoltos(frase)) {
    if (!numerosSoltos(resumo).has(num)) return true
  }
  const base = normCmp(resumo)
  for (const m of frase.matchAll(/\p{Lu}[\p{L}\p{M}'’-]{3,}/gu)) {
    const chave = normCmp(m[0])
    if (chave.length >= 4 && !base.includes(chave)) return true
  }
  return false
}

/** Remove da análise (parágrafos depois do primeiro) a frase que só diz de onde vem o dado de um
 * levantamento já citado. A frase da base («A base não traz registro…») fica. */
export function removerMetaFonteDoDado(prosa: string): string {
  const paras = prosa.replace(/\r\n/g, '\n').split(/\n\s*\n/)
  if (paras.length < 2) return prosa
  const resto = paras.slice(1).map((par) =>
    sentencas(par).filter((f) => !META_FONTE_DO_DADO.test(normFrase(f.trim()))).map((f) => f.trim()).join(' ')
  ).filter((p) => p.trim())
  return [paras[0], ...resto].join('\n\n')
}

const ROTULO_CINCO = /^(?:por que agora|quem ganha|quem perde|alian[cç]as|proximo movimento)\s*:/u
const LIMITE_PALAVRAS_ITEM = 450

/** Rótulo das cinco perguntas. Essas frases não entram na conta de 2 a 4. */
export function sentencaRotuloCinco(frase: string): boolean {
  return ROTULO_CINCO.test(normFrase(frase))
}

/** «Leitura» e «A hipótese» no meio da linha não são nome novo do insumo. */
function tokenDaFormulaCinco(frase: string, indice: number, palavra: string): boolean {
  const n = semAcentos(palavra.toLowerCase())
  if (n === 'leitura' || n === 'hipotese') return true
  if (n !== 'a') return false
  return /^\s+hip[oó]tese\b/iu.test(frase.slice(indice + palavra.length))
}

/**
 * Verbo, gerúndio, «há» ou cópula na cauda. «está»/«são» entram: na dúvida a frase exige [n].
 * O acento já saiu. «estão»/«têm» caem em «estao»/«tem». «é» vira «e» e não entra nesta lista:
 * a cópula «e» só vale com predicativo atrás. Cópulas fechadas daqui: seja, sejam, seria,
 * seriam, era, eram, foi, foram, vira, viram, herda, recebe, leva, fica.
 */
const VERBO_ORACAO =
  /\b(?:esta|sao|ha|houve|havia|ficando|estando|sendo|havendo|ganhando|perdendo|levando|tendo|favorecendo|recebendo|confirmando|deixando|gerando|mantendo|ocupando|assumindo|apontando|indicando|seguindo|continuando|permanecendo|fica|ficam|ficou|ficar|ganha|ganham|ganhou|ganhar|perde|perdem|perdeu|perder|confirma|confirmam|confirmou|confirmar|recebe|recebem|recebeu|receber|leva|levam|levou|levar|lucra|lucram|lucrou|obtem|obteve|obtiveram|tem|tinha|tinham|estao|estava|estavam|sera|serao|seja|sejam|seria|seriam|era|eram|vira|viram|herda|vai|vao|foi|foram|pode|podem|podia|podera|poderia|deve|devem|deveria|faz|fazem|fez|diz|dizem|disse|afirma|afirmam|afirmou|mostra|mostram|mostrou|indica|indicam|indicou|aponta|apontam|apontou|segue|seguem|seguiu|continua|continuam|mantem|detem|controla|controlam|entra|entram|entrou|sai|saem|saiu|passa|passam|passou|cabe|cabem|resta|restam|fecha|fecham|fechou|abre|abrem|abriu|gera|geram|gerou|atinge|atingem|reduz|reduzem|aumenta|aumentam|muda|mudam|mudou|altera|alteram|define|definem|determina|determinam|decide|decidem|aprova|aprovam|vence|vencem|ocupa|ocupam|assume|assumem|deixa|deixam|deixou|toma|tomam|tomou|chega|chegam|chegou|parece|parecem|permite|permitem|impede|impedem|exige|exigem|beneficia|beneficiam|prejudica|prejudicam|favorece|favorecem|permanece|permanecem|resulta|resultam|decorre|decorrem|depende|dependem|compra|compram|comprou|vende|vendem|vendeu|paga|pagam|pagou|repassa|repassam|arrecada|arrecadam|sobe|sobem|cai|caem|cresce|crescem|opera|operam|atua|atuam|participa|participam|inclui|incluem|envolve|envolvem|representa|representam|constitui|constituem|garante|garantem|assegura|asseguram|consolida|consolidam|trata|tratam|significa|significam|importa|importam|basta|bastam|pesa|pesam|vem|vieram)\b/u

/** Particípio ou predicativo de ganho, perda ou favorecimento. Na cauda, exige [n]. */
const PREDICATIVO_CAUDA =
  /\b(?:favorecid|ganhador|perdedor|beneficiad|prejudicad)\p{L}*/u

/**
 * «é» perde o acento e vira «e». Só é cópula com predicativo: particípio ou adjetivo
 * («é favorecido», «é ganhador») ou artigo + substantivo + particípio («é o banco favorecido»).
 * O adjetivo predicativo entra pela terminação de particípio (-ado/-ido) ou pelo radical acima.
 */
const E_COPULA =
  /\be\s+(?:(?:o|a|os|as|um|uma)\s+\p{L}+\s+)?(?:favorecid\p{L}*|ganhador\p{L}*|perdedor\p{L}*|beneficiad\p{L}*|prejudicad\p{L}*|\p{L}*(?:ad[oa]s?|id[oa]s?))\b/u

/** Até ~10 palavras depois do prefixo. A fórmula do Master cabe em 10. */
const LIMITE_CAUDA_AUSENCIA = 10

function palavrasCauda(trecho: string): string[] {
  return trecho.match(/[\p{L}\p{N}]+/gu) ?? []
}

/** Cauda depois do prefixo. `null` se o prefixo não abre a frase. */
function caudaAusencia(t: string): string | null {
  const sobre = /^(a base nao (?:traz registro|tem contexto documentado|tem cobertura documentada) sobre)\s+(.*)$/u.exec(t)
  if (sobre) return sobre[2]
  const cobertura = /^(a base nao tem cobertura)\s+((?:de|do|da|dos|das)\b.*)$/u.exec(t)
  if (cobertura) return cobertura[2]
  return null
}

/** SN curto, sem predicado e sem fronteira de oração. Vazio não conta. */
function trechoNominal(trecho: string): boolean {
  const p = trecho.trim()
  if (!p || /[;:.]/u.test(p)) return false
  if (VERBO_ORACAO.test(p) || PREDICATIVO_CAUDA.test(p) || E_COPULA.test(p)) return false
  if (/\b(?:que|porque|pois|quando|embora|enquanto)\b/u.test(p)) return false
  const n = palavrasCauda(p).length
  return n >= 1 && n <= LIMITE_CAUDA_AUSENCIA
}

/**
 * A cauda só é lacuna se for sintagma nominal, sem predicado. Na dúvida, exige [n].
 * Vírgula só liga outro nome ou adjunto («de Daniel…»). Oração depois da vírgula não.
 * «nem» + predicado não: o pedaço passa pelo mesmo teste. «nem dos ministros citados» fica.
 * «e o/a» não é coordenação da fórmula. «é o/a» cai aqui porque o acento some.
 */
function caudaNominal(cauda: string): boolean {
  const c = cauda.trim()
  if (!trechoNominal(c)) return false
  if (/\be\s+(?:o|a|os|as|um|uma)\b/u.test(c)) return false
  const partes = c.split(',')
  for (let i = 1; i < partes.length; i++) {
    const p = partes[i].trim()
    if (!trechoNominal(p)) return false
    if (/^(?:ficando|estando|sendo|havendo|ganhando|perdendo|levando|tendo|ele|ela|eles|elas|isso|isto)\b/u.test(p)) return false
    if (/\b(?:com|que)\b/u.test(p)) return false
  }
  if (/\bnem\b/u.test(c)) {
    for (const ped of c.split(/\bnem\b/u).slice(1)) {
      if (!trechoNominal(ped)) return false
      if (/\b(?:com|sem|para|por|que)\b/u.test(ped)) return false
    }
  }
  return true
}

/**
 * O prefixo só dispensa [n] se a frase inteira for ausência nominal curta.
 * Segunda oração, verbo ou cauda longa: exige [n].
 */
export function ausenciaEspecifica(frase: string): boolean {
  const t = semAcentos(frase.toLowerCase()).replace(/\s+/g, ' ').replace(/[.!?…]+$/u, '').trim()
  if (/[.!?…;:]/u.test(t)) return false
  const cauda = caudaAusencia(t)
  if (cauda === null) return false
  return caudaNominal(cauda)
}

function corpoEhLacuna(n: string): boolean {
  const t = n.replace(/[.!?…]+$/u, '').trim()
  if (t === 'lacuna' || t === 'sem registro no insumo') return true
  return ausenciaEspecifica(t)
}

/**
 * Marcador no início do corpo. «leitura» ou «hipótese» no meio da frase não contam.
 * Formas do Radar: «Leitura:», «Hipótese (não comprovada):», «A hipótese, não comprovada»,
 * «A hipótese a testar».
 */
const MARCADOR_LEITURA =
  /^(?:leitura\s*:|hipotese\s*\(\s*nao comprovada\s*\)\s*:|hipotese\s*\(\s*a testar\s*\)\s*:|hipotese\s+a testar\s*:|a hipotese,\s*nao comprovada\b|a hipotese,?\s*a testar\b)/u

function corpoEhLeitura(n: string): boolean {
  return MARCADOR_LEITURA.test(n.trim())
}

/**
 * Lacuna explícita dispensa [n]. Hipótese ou leitura só dispensam a checagem
 * solta quando o marcador abre o corpo e a própria frase traz [n].
 */
export function sentencaCincoIsenta(frase: string): boolean {
  const n = normFrase(frase)
  const m = /^(?:por que agora|quem ganha|quem perde|alian[cç]as|proximo movimento)\s*:\s*(.*)$/u.exec(n)
  if (!m) return false
  const corpo = m[1].trim()
  if (corpoEhLacuna(corpo)) return true
  const primeira = (corpo.split(/[.!?…]/u)[0] ?? corpo).trim()
  return corpoEhLeitura(primeira) && /\[\d{1,3}\]/.test(primeira)
}

interface MarcaCinco { id: string; ini: number; fim: number }

function marcasCinco(texto: string): MarcaCinco[] {
  const specs: [string, string][] = [
    ['agora', 'por que agora\\s*:'],
    ['ganha', 'quem ganha\\s*:'],
    ['perde', 'quem perde\\s*:'],
    ['aliancas', 'alian[cç]as\\s*:'],
    ['movimento', 'pr[oó]ximo movimento\\s*:'],
  ]
  const marcas: MarcaCinco[] = []
  for (const [id, fonte] of specs) {
    for (const m of texto.matchAll(new RegExp(fonte, 'giu'))) {
      marcas.push({ id, ini: m.index ?? 0, fim: (m.index ?? 0) + m[0].length })
    }
  }
  marcas.sort((a, b) => a.ini - b.ini || b.fim - a.fim)
  const saida: MarcaCinco[] = []
  let cursor = -1
  for (const marca of marcas) {
    if (marca.ini < cursor) continue
    saida.push(marca)
    cursor = marca.fim
  }
  return saida
}

/** Conta palavras como o redator: cada bloco separado por espaço. */
export function contarPalavras(texto: string): number {
  const limpo = texto.replace(/\r\n/g, '\n').trim()
  if (!limpo) return 0
  return limpo.split(/\s+/).length
}

const ORDEM_CINCO = ['agora', 'ganha', 'perde', 'aliancas', 'movimento']

function limitesDaFrase(texto: string, indice: number): { ini: number; fim: number } {
  const fins = finsDeFrase(texto)
  let ini = 0
  for (const fim of fins) {
    if (fim < indice) {
      ini = fim + 1
      while (ini < texto.length && /\s/u.test(texto[ini])) ini++
      continue
    }
    return { ini, fim: fim + 1 }
  }
  return { ini, fim: texto.length }
}

function normResposta(corpo: string): string {
  return normFrase(corpo).replace(/[.!?…]+$/u, '').trim()
}

/** [n] de 1..nFontes na frase, ou lacuna que ocupa a frase inteira. O marcador não substitui [n]. */
function respostaAncorada(corpo: string, nFontes: number): boolean {
  if (corpoEhLacuna(normFrase(corpo))) return true
  const cites = [...corpo.matchAll(/\[(\d{1,3})\]/g)].map((m) => Number(m[1]))
  return cites.some((c) => c >= 1 && c <= nFontes)
}

/**
 * As cinco perguntas da análise, nesta ordem: por que agora, quem ganha, quem perde,
 * alianças, próximo movimento. Cada ocorrência da frase rotulada leva [n] válido,
 * ou é lacuna. Hipótese e leitura abrem a frase e também levam [n]. O item inteiro
 * fica em 450 palavras. Rótulo repetido com outra resposta reprova.
 */
export function violacoesCincoPerguntas(prosa: string, nFontes: number): Violacao[] {
  const violacoes: Violacao[] = []
  if (contarPalavras(prosa) > LIMITE_PALAVRAS_ITEM) {
    violacoes.push({ regra: 'R4', codigo: 'palavras', trecho: '450' })
  }
  const marcas = marcasCinco(prosa)
  const corpos = marcas.map((marca, i) => {
    const frase = limitesDaFrase(prosa, marca.ini)
    let fim = frase.fim
    const prox = marcas[i + 1]
    if (prox && prox.ini >= marca.fim && prox.ini < fim) fim = prox.ini
    return prosa.slice(marca.fim, fim).trim()
  })
  const porId = new Map<string, string[]>()
  const primeiros: string[] = []
  for (let i = 0; i < marcas.length; i++) {
    const id = marcas[i].id
    const lista = porId.get(id)
    if (lista) lista.push(corpos[i])
    else {
      porId.set(id, [corpos[i]])
      primeiros.push(id)
    }
  }
  if (ORDEM_CINCO.some((id) => !porId.has(id))) {
    violacoes.push({ regra: 'R4', codigo: 'cinco_ausente', trecho: 'cinco_ausente' })
  } else if (primeiros.some((id, i) => id !== ORDEM_CINCO[i])) {
    violacoes.push({ regra: 'R4', codigo: 'cinco_ordem', trecho: 'cinco_ordem' })
  }
  let semAncora = false
  let repetido = false
  for (const id of ORDEM_CINCO) {
    const lista = porId.get(id)
    if (!lista) continue
    const base = normResposta(lista[0])
    for (let i = 0; i < lista.length; i++) {
      if (!respostaAncorada(lista[i], nFontes)) semAncora = true
      if (i > 0 && normResposta(lista[i]) !== base) repetido = true
    }
  }
  if (semAncora) violacoes.push({ regra: 'R4', codigo: 'cinco_sem_ancora', trecho: 'cinco_sem_ancora' })
  if (repetido) violacoes.push({ regra: 'R4', codigo: 'cinco_repetido', trecho: 'cinco_repetido' })
  return violacoes
}

/** Enchimento na análise do item BR comum. Cada frase precisa de fato novo. 2 a 4 frases.
 * Item `_curto` aceita um parágrafo e reprova parágrafo de análise.
 * As cinco linhas rotuladas ficam de fora dessa conta. */
export function violacoesEnchimento(prosa: string, corpus: string, temLigacao: boolean, curto = false): Violacao[] {
  const paras = limpar(prosa).replace(/\r\n/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  if (curto) {
    if (paras.length >= 2) return [{ regra: 'R9', codigo: 'enchimento', trecho: 'curto' }]
    return []
  }
  if (paras.length < 2) return []
  const resumo = paras[0]
  const violacoes: Violacao[] = []
  let substantivas = 0
  let ausencias = 0
  for (const bruta of sentencas(paras.slice(1).join('\n'))) {
    const frase = bruta.trim()
    if (!frase) continue
    if (sentencaRotuloCinco(frase)) continue
    const n = normFrase(frase)
    if (ausenciaEspecifica(n)) {
      ausencias++
      if (temLigacao) violacoes.push({ regra: 'R9', codigo: 'enchimento', trecho: frase.slice(0, 80) })
      continue
    }
    substantivas++
    const papel = PAPEL_OBVIO.test(n)
    const meta = META_INSUMO.test(n) || META_FONTE_DO_DADO.test(n)
    const corta = reusaTrechoCortado(frase, corpus)
    const repete = repeteResumo(frase, resumo)
    const nova = temInformacaoNova(frase, resumo)
    if (papel || meta || corta || repete || !nova) {
      violacoes.push({ regra: 'R9', codigo: 'enchimento', trecho: frase.slice(0, 80) })
    }
  }
  // Uma frase substantiva basta quando a outra frase da análise é a linha da base («A base não traz registro…»).
  const minimo = ausencias > 0 ? 1 : 2
  const foraDaFaixa = substantivas > 0 && (substantivas < minimo || substantivas > 4)
  const semNada = substantivas === 0 && (temLigacao || ausencias === 0)
  if (foraDaFaixa || semNada) {
    violacoes.push({ regra: 'R4', codigo: 'analise_frases', trecho: '2-4' })
  }
  return violacoes
}

/** Análise do item BR. Sem parágrafo é aviso no formatador, não reprovação. Afirmação sem [n] e insinuação reprovam. */
export function violacoesAnalise(prosa: string): Violacao[] {
  const paras = limpar(prosa).replace(/\r\n/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  if (paras.length < 2) return []
  const analise = paras.slice(1).join('\n')
  const violacoes: Violacao[] = []
  const norm = normFrase(analise)
  if (/insinu|nao por acaso|nada e por acaso|interesses ocultos/.test(norm)) {
    violacoes.push({ regra: 'R9', codigo: 'insinuacao', trecho: 'insinuacao' })
  }
  for (const frase of sentencas(analise)) {
    const f = frase.trim()
    if (!f) continue
    const n = normFrase(f)
    if (ausenciaGenerica(n)) {
      violacoes.push({ regra: 'R9', codigo: 'ausencia_generica', trecho: 'o fato citado no título' })
      continue
    }
    if (ausenciaEspecifica(n) || sentencaCincoIsenta(f)) continue
    if (!/\[\d{1,3}\]/.test(f)) {
      violacoes.push({ regra: 'R4', codigo: 'analise_sem_fonte', trecho: f.slice(0, 80) })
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

/** Partido-UF no insumo, com espaços ou hífen diferentes: «Republicanos -PB», «PP - BA», «PT-RS». */
function partidoUfNoCorpus(corpus: string, palavra: string): boolean {
  const m = /^([\p{L}\p{M}'’]{2,})-(\p{L}{2})$/u.exec(palavra)
  if (!m) return false
  const partido = semAcentos(m[1].toLowerCase())
  const uf = semAcentos(m[2].toLowerCase())
  const norm = semAcentos(corpus.toLowerCase())
  const reUf = new RegExp(
    `(?:^|[^\\p{L}\\p{N}_])${escapeReg(partido)}\\s*-\\s*${escapeReg(uf)}(?![\\p{L}\\p{N}_])`,
    'u',
  )
  return reUf.test(norm)
}

function palavraNoCorpus(corpus: string, palavra: string): boolean {
  if (partidoUfNoCorpus(corpus, palavra)) return true
  const alvo = semAcentos(palavra.toLowerCase())
  for (const m of corpus.matchAll(/\p{L}[\p{L}\p{M}'’-]*/gu)) {
    if (semAcentos(m[0].toLowerCase()) === alvo) return true
  }
  return false
}

const ORGAO_CRIMES = /(?<![\p{L}\p{N}_])(?:divisao|delegacia|coordenacao)\s+de\s+(?:repressao\s+a\s+)?crimes?(?![\p{L}\p{N}_])/giu
const NEGA_DELITO =
  /(?<![\p{L}\p{N}_])(?:nao|nem)\s+nomeia(?:\s+(?:o|a|os|as|qual|quais))?\s+(?:delitos?|crimes?)(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?:nao|nem)\s+aponta(?:\s+(?:o|a|os|as|qual|quais))?\s+(?:delitos?|crimes?|inqueritos?)(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?:nao|nem)\s+opina\s+sobre(?:\s+(?:o|a|os|as))?\s+(?:delitos?|crimes?|inqueritos?)(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])nao\s+ha(?:ver)?\s+fatos\s+criminalmente\s+relevantes(?![\p{L}\p{N}_])/giu

/** Nome de órgão com «crimes» e, se houver [n], a negação de delito. O resto da frase continua no R3. */
export function semFalsoCrime(fraseNorm: string, citado: boolean): string {
  ORGAO_CRIMES.lastIndex = 0
  let s = fraseNorm.replace(ORGAO_CRIMES, ' ')
  ORGAO_CRIMES.lastIndex = 0
  if (!citado) return s
  NEGA_DELITO.lastIndex = 0
  s = s.replace(NEGA_DELITO, ' ')
  NEGA_DELITO.lastIndex = 0
  return s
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
    const rotuloCinco = sentencaRotuloCinco(frase)
    for (const m of frase.matchAll(/\p{L}[\p{L}\p{M}'’-]*/gu)) {
      const w = m[0].replace(/['’]s$/i, '')
      if (primeira) {
        primeira = false
        continue
      }
      if (!/\p{Lu}/u.test(w[0])) continue
      if (rotuloCinco && tokenDaFormulaCinco(frase, m.index ?? 0, w)) continue
      const fim = (m.index ?? 0) + m[0].length
      if (fim < frase.length && frase[fim] >= '0' && frase[fim] <= '9') continue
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
  violacoes.push(...violacoesImpactoVago(prosa))
  violacoes.push(...violacoesSegundaFrase(prosa))
  violacoes.push(...violacoesLacuna(prosa, ctx.corpus))
  violacoes.push(...violacoesLimiteNaoUsado(prosa, ctx.corpus))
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
    const linha = semControleDocumentado(linhaBruta.replace(/https?:\/\/\S+/g, ' ').replaceAll(EXCECAO_COMANDA, ''))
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
