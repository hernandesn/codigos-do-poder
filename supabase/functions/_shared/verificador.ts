// Verificador determinístico do chat v3. Puro: sem I/O e sem importar o núcleo do chat.

export interface EntidadeRecorte {
  id?: string
  nome?: string
  tipo?: string
}

export interface RelacaoRecorte {
  id?: string
  origem?: string
  destino?: string
  tipo?: string
  fontes?: string[]
}

export interface FonteRecorte {
  id?: string
  titulo?: string | null
  localizador?: string | null
  evidencias?: Array<{ relationship_id?: string | null; passage_locator?: string | null; excerpt_text?: string | null }>
}

export interface LigacaoRaiz {
  de?: string
  para?: string
  via?: string | null
  relacoes?: string[]
}

export interface RecorteVerificacao {
  raizes?: EntidadeRecorte[]
  entidades?: EntidadeRecorte[]
  relacoes?: RelacaoRecorte[]
  fontes?: FonteRecorte[]
  ligacoes_entre_raizes?: LigacaoRaiz[]
}

export interface ViolacaoLigacao {
  frase: string
  motivo: string
  pares: string[][]
}

export interface ResultadoLigacoes {
  ok: boolean
  violacoes: ViolacaoLigacao[]
}

interface EntidadeNorm {
  id: string
  nome: string
  tipo: string
  folded: string
}

interface Span {
  start: number
  end: number
  id: string
  /** Segmento compartilhado por duas ou mais entidades. Não é menção única. */
  candidatos?: string[]
}

const MARCAS_INTERPRETACAO = [
  'Como interpretação,',
  'Lida em conjunto, a documentação sugere',
  'A leitura desta reportagem é que',
  'Na leitura conjunta dos registros,',
  'O que os documentos permitem ler é que',
  'Como leitura, e não como fato novo,',
  'Interpretando o conjunto,',
  'No que a documentação autoriza ler,',
  'Sem promover a leitura a fato,',
  'Lido como hipótese,',
]

const FORMULAS = [
  'A hipótese que o padrão denuncia',
  'A hipótese é',
  'O padrão denuncia',
  'O padrão sugere',
  'Tudo indica',
  'O que liga tudo',
  'Quem pagou a conta',
  'O veredito é',
  'A tese que os fatos sustentam',
  'Isso sugere',
  'Siga o dinheiro',
  'Quer saber mais?',
  'quem lucrou',
  'quem mandou',
]

function foldPreserve(value: string): string {
  let out = ''
  for (const ch of value) {
    const base = ch.normalize('NFD').replace(/\p{M}/gu, '')
    out += base.length === 1 ? base.toLowerCase() : ch.toLowerCase()
  }
  return out
}

function escapeReg(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function nomeCurto(nome: string): string {
  return nome.split('·')[0].trim()
}

function padraoPalavras(folded: string): string {
  return folded.split(/\s+/).filter(Boolean).map(escapeReg).join('\\s+')
}

function entidadesDoRecorte(ctx: RecorteVerificacao): EntidadeNorm[] {
  const map = new Map<string, EntidadeNorm>()
  for (const item of [...(ctx.raizes ?? []), ...(ctx.entidades ?? [])]) {
    if (!item?.id) continue
    const prev = map.get(item.id)
    const nome = nomeCurto(item.nome || prev?.nome || '')
    const tipo = (item.tipo || prev?.tipo || '').trim().toLowerCase()
    if (!nome && !prev) continue
    map.set(item.id, { id: item.id, nome: nome || prev?.nome || '', tipo: tipo || prev?.tipo || '', folded: foldPreserve(nome || prev?.nome || '') })
  }
  return [...map.values()].filter((item) => item.folded.length >= 2)
}

function ehFamilia(ent: EntidadeNorm): boolean {
  return ent.tipo === 'familia'
}

function ehPessoa(ent: EntidadeNorm): boolean {
  return ent.tipo === 'pessoa' || ent.tipo === 'person'
}

function sobrenome(ent: EntidadeNorm): string {
  const tokens = ent.folded.split(/\s+/).filter(Boolean)
  const ultimo = (tokens[tokens.length - 1] || '').replace(/[^\p{L}\p{N}]/gu, '')
  return (ultimo.match(/\p{L}/gu) ?? []).length >= 4 ? ultimo : ''
}

/** Nome de um token que já é palavra de um nome maior no recorte (ex.: «Brasil» dentro de «Fundo Brasil…»). */
function tokenContidoEmNomeMaior(ent: EntidadeNorm, ents: EntidadeNorm[]): boolean {
  const tokens = ent.folded.split(/\s+/).filter(Boolean)
  if (tokens.length !== 1) return false
  const token = tokens[0]
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeReg(token)}(?![\\p{L}\\p{N}])`, 'u')
  return ents.some((outro) => outro.id !== ent.id && outro.folded !== ent.folded && re.test(outro.folded))
}

function spansDe(frase: string, ctx: RecorteVerificacao): Span[] {
  const folded = foldPreserve(frase)
  const ents = entidadesDoRecorte(ctx)
  const pessoas = ents.filter(ehPessoa)
  const contagem = new Map<string, string[]>()
  for (const pessoa of pessoas) {
    const sobre = sobrenome(pessoa)
    if (!sobre) continue
    contagem.set(sobre, [...(contagem.get(sobre) ?? []), pessoa.id])
  }
  const spans: Span[] = []
  const marcar = (pattern: string, id: string) => {
    if (!pattern) return
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, 'gu')
    let achado: RegExpExecArray | null
    while ((achado = re.exec(folded))) spans.push({ start: achado.index, end: achado.index + achado[0].length, id })
  }
  for (const ent of ents) {
    if (ehFamilia(ent)) {
      const nome = padraoPalavras(ent.folded)
      marcar(`familia\\s+${nome}`, ent.id)
      marcar(`os\\s+${nome}`, ent.id)
      continue
    }
    if (tokenContidoEmNomeMaior(ent, ents)) continue
    marcar(padraoPalavras(ent.folded), ent.id)
  }
  // «Fundo Brasil» casa «Fundo Brasil de Direitos Humanos» quando esse começo é único.
  const prefixos = new Map<string, string[]>()
  for (const ent of ents) {
    if (ehFamilia(ent) || tokenContidoEmNomeMaior(ent, ents)) continue
    const tokens = ent.folded.split(/\s+/).filter(Boolean)
    if (tokens.length < 3) continue
    const prefixo = tokens.slice(0, 2).join(' ')
    prefixos.set(prefixo, [...(prefixos.get(prefixo) ?? []), ent.id])
  }
  for (const [prefixo, ids] of prefixos) {
    if (ids.length !== 1) continue
    const conflito = ents.some((ent) => !ids.includes(ent.id) && (ent.folded === prefixo || ent.folded.startsWith(`${prefixo} `)))
    if (!conflito) marcar(padraoPalavras(prefixo), ids[0])
  }
  for (const [sobre, ids] of contagem) {
    if (ids.length !== 1) continue
    marcar(escapeReg(sobre), ids[0])
  }
  // «Lula» não é o último token de «Luiz Inácio Lula da Silva», mas é alcunha única.
  const particulas = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'y', 'di', 'du', 'von', 'van', 'del'])
  const alcunhas = new Map<string, string[]>()
  for (const pessoa of pessoas) {
    const tokens = pessoa.folded.split(/\s+/).map((t) => t.replace(/[^\p{L}\p{N}]/gu, '')).filter((t) => t.length >= 4 && !particulas.has(t))
    const ultimo = sobrenome(pessoa)
    for (const tok of tokens) {
      if (tok === ultimo) continue
      alcunhas.set(tok, [...(alcunhas.get(tok) ?? []), pessoa.id])
    }
  }
  for (const [tok, ids] of alcunhas) {
    if (new Set(ids).size !== 1) continue
    marcar(escapeReg(tok), ids[0])
  }
  // «Alexander Soros» casa «Alex Soros»: o primeiro nome é prefixo e o sobrenome fecha. Empate de tamanho fica de fora.
  const prefixosNome = pessoas.map((pessoa) => {
    const tokens = pessoa.folded.split(/\s+/).filter(Boolean)
    const primeiro = (tokens[0] || '').replace(/[^\p{L}\p{N}]/gu, '')
    return { id: pessoa.id, primeiro, sobre: sobrenome(pessoa) }
  }).filter((item) => item.primeiro.length >= 4 && item.sobre.length >= 4)
  const rePrefixo = /(?<![\p{L}\p{N}])(\p{L}{5,})\s+(\p{L}{4,})(?![\p{L}\p{N}])/gu
  let prefixo: RegExpExecArray | null
  while ((prefixo = rePrefixo.exec(folded))) {
    const palavra = prefixo[1]
    const sobre = prefixo[2]
    const hits = prefixosNome.filter((item) => item.sobre === sobre && palavra.startsWith(item.primeiro) && palavra.length > item.primeiro.length)
    hits.sort((a, b) => b.primeiro.length - a.primeiro.length)
    if (!hits.length || (hits.length > 1 && hits[0].primeiro.length === hits[1].primeiro.length)) continue
    spans.push({ start: prefixo.index, end: prefixo.index + prefixo[0].length, id: hits[0].id })
  }
  spans.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start)
  const escolhidos: Span[] = []
  for (const span of spans) {
    const conflito = escolhidos.some((outro) => span.start < outro.end && span.end > outro.start
      && !(span.start === outro.start && span.end === outro.end))
    if (conflito) continue
    escolhidos.push(span)
  }
  // Vários ids no mesmo trecho. Nome exato único fica. Nome igual em ≥2 entidades é conjunto de candidatos
  // (quem contém o segmento), não uma menção de cada um. O span mais longo já venceu no filtro acima.
  const rels = relacoesNorm(ctx)
  const porId = new Map(ents.map((ent) => [ent.id, ent]))
  const grupos = new Map<string, Span[]>()
  for (const span of escolhidos) {
    const chave = `${span.start}:${span.end}`
    grupos.set(chave, [...(grupos.get(chave) ?? []), span])
  }
  const saida: Span[] = []
  for (const grupo of grupos.values()) {
    const idsGrupo = [...new Set(grupo.map((span) => span.id))]
    const nomes = idsGrupo.map((id) => porId.get(id)?.folded || '')
    const nomeComum = nomes.every((nome) => nome && nome === nomes[0]) ? nomes[0] : ''
    const exatos = nomeComum ? ents.filter((ent) => ent.folded === nomeComum) : []
    if (exatos.length >= 2 && nomeComum) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${padraoPalavras(nomeComum)}(?![\\p{L}\\p{N}])`, 'u')
      const candidatos: string[] = []
      for (const ent of ents) {
        if ((ent.folded === nomeComum || re.test(ent.folded)) && !candidatos.includes(ent.id)) candidatos.push(ent.id)
      }
      saida.push({ start: grupo[0].start, end: grupo[0].end, id: '', candidatos })
      continue
    }
    if (grupo.length === 1) {
      saida.push(grupo[0])
      continue
    }
    const outros = escolhidos
      .filter((span) => span.start !== grupo[0].start || span.end !== grupo[0].end)
      .map((span) => span.id)
    const ligadosAoResto = grupo.filter((span) => outros.some((id) => ligados(span.id, id, ctx, rels)))
    saida.push(...(ligadosAoResto.length ? ligadosAoResto : grupo))
  }
  return saida
}

/** Dois ids que só aparecem no mesmo trecho são o mesmo rótulo, não um par de atores. */
function mesmoRotulo(a: string, b: string, spans: Span[]): boolean {
  const sa = spans.filter((span) => span.id === a)
  const sb = spans.filter((span) => span.id === b)
  if (!sa.length || !sb.length) return false
  const igual = (x: Span, y: Span) => x.start === y.start && x.end === y.end
  return sa.every((x) => sb.some((y) => igual(x, y))) && sb.every((y) => sa.some((x) => igual(x, y)))
}

export function mencoesNaFrase(frase: string, ctx: RecorteVerificacao): string[] {
  return idsNaFrase(frase, ctx)
}

function tokensInterior(ent: EntidadeNorm): string[] {
  const particulas = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'y', 'di', 'du', 'von', 'van', 'del'])
  return ent.folded.split(/\s+/).map((t) => t.replace(/[^\p{L}\p{N}]/gu, '')).filter((t) => t.length >= 4 && !particulas.has(t) && t !== sobrenome(ent))
}

/** Menções da frase. `anteriores` desambigua sobrenome («Soros») quando a frase ou a anterior nomeia George ou Alex. */
export function idsNaFrase(frase: string, ctx: RecorteVerificacao, anteriores?: ReadonlySet<string>): string[] {
  const spans = spansDe(frase, ctx)
  const folded = foldPreserve(frase)
  const pessoas = entidadesDoRecorte(ctx).filter(ehPessoa)
  const porId = new Map(pessoas.map((pessoa) => [pessoa.id, pessoa]))
  const contagem = new Map<string, string[]>()
  for (const pessoa of pessoas) {
    const sobre = sobrenome(pessoa)
    if (!sobre) continue
    contagem.set(sobre, [...(contagem.get(sobre) ?? []), pessoa.id])
  }
  for (const [sobre, ids] of contagem) {
    if (ids.length < 2) continue
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeReg(sobre)}(?![\\p{L}\\p{N}])`, 'gu')
    let achado: RegExpExecArray | null
    while ((achado = re.exec(folded))) {
      const start = achado.index
      const end = start + achado[0].length
      if (spans.some((span) => start < span.end && end > span.start)) continue
      const janela = folded.slice(Math.max(0, start - 48), start)
      const comNome = (trecho: string) => ids.filter((id) => {
        const ent = porId.get(id)
        return !!ent && tokensInterior(ent).some((tok) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeReg(tok)}(?![\\p{L}\\p{N}])`, 'u').test(trecho))
      })
      const naJanela = comNome(janela)
      const naFrase = comNome(folded)
      let escolhido = ''
      if (naJanela.length === 1) escolhido = naJanela[0]
      else if (naFrase.length === 1) escolhido = naFrase[0]
      else if (anteriores) {
        const herdados = ids.filter((id) => anteriores.has(id))
        if (herdados.length === 1) escolhido = herdados[0]
      }
      if (escolhido) spans.push({ start, end, id: escolhido })
    }
  }
  const ids: string[] = []
  for (const span of spans) {
    if (span.candidatos && span.candidatos.length >= 2) continue
    if (span.id && !ids.includes(span.id)) ids.push(span.id)
  }
  return ids
}

/** Pessoa única nomeada na frase, para repor sujeito de oração dependente. */
export function sujeitoUnico(frase: string, ctx: RecorteVerificacao): string | null {
  const ids = idsNaFrase(frase, ctx)
  const pessoas = entidadesDoRecorte(ctx).filter((ent) => ehPessoa(ent) && ids.includes(ent.id))
  const unicos = [...new Map(pessoas.map((pessoa) => [pessoa.id, pessoa])).values()]
  return unicos.length === 1 ? unicos[0].nome : null
}

/** Oração que perdeu o sujeito quando a frase anterior caiu. */
export function fraseDependeDeSujeito(frase: string): boolean {
  const s = frase.trim()
  return /^(?:disse|afirmou|acrescentou|declarou|avaliou|comparou|relatou|ponderou|ressaltou|destacou|observou|comentou|explicou|alertou|admitiu|negou|reiterou|completou|prosseguiu|sustentou|reconheceu|estimou|previu)\b/i.test(s)
    || /^segundo\s+(?:ele|ela|eles|elas)\b/i.test(s)
}

export function reporSujeito(frase: string, nome: string): string {
  const s = frase.trim()
  if (/^segundo\s+(?:ele|ela|eles|elas)\b/i.test(s)) return s.replace(/^segundo\s+(?:ele|ela|eles|elas)\b/i, `Segundo ${nome}`)
  return s.replace(/^(\p{Lu}[\p{L}'’]*)/u, (verbo) => `${nome} ${verbo.toLowerCase()}`)
}

/** Frases do texto. Não parte número («1.716.116») nem abreviação (Sr., Dr., S.A., Pb., inicial).
 * Aspa com fecho segura «!» e «?» («Lula! Parabéns»). O ponto final parte mesmo dentro da aspa.
 * Aspa sem fecho não estende a frase além do ponto. */
export function dividirFrases(texto: string): string[] {
  const out: string[] = []
  let ini = 0
  let i = 0
  let fecha: string | null = null
  const empurra = (fim: number) => {
    const frase = texto.slice(ini, fim)
    if (frase.trim()) out.push(frase)
  }
  const fechoDe = (abre: string) => abre === '«' ? '»' : abre === '“' ? '”' : '"'
  while (i < texto.length) {
    const ch = texto[i]
    if (fecha && ch === fecha) {
      fecha = null
      i++
      continue
    }
    if (ch === '\n') {
      empurra(i)
      let j = i
      while (texto[j] === '\n') j++
      ini = j
      i = j
      fecha = null
      continue
    }
    if (!fecha && (ch === '«' || ch === '“' || ch === '"')) {
      const fecho = fechoDe(ch)
      if (texto.indexOf(fecho, i + 1) >= 0) {
        fecha = fecho
        i++
        continue
      }
    }
    // Dentro de aspa fechada, ! e ? não partem. O ponto parte. Aspa sem fecho não entra aqui.
    if (fecha && (ch === '!' || ch === '?')) {
      i++
      continue
    }
    if (ch === '.' || ch === '!' || ch === '?') {
      let j = i
      while (texto[j] === '.' || texto[j] === '!' || texto[j] === '?') j++
      // Depois de rótulo removido a frase seguinte pode começar em minúscula («1916. o contrato»).
      if (/^\s+(?:["«“(]?\p{L})/u.test(texto.slice(j))) {
        const antes = texto.slice(Math.max(0, i - 8), i)
        if (!(/(?:\b\p{Lu}|\bCo|\bInc|\bLtd|\bS\.A|\bSr|\bDr|\bSt|\bPb)$/u.test(antes))) {
          empurra(j)
          ini = j
          i = j
          continue
        }
      }
      i = j
      continue
    }
    i++
  }
  empurra(texto.length)
  return out
}

/** Citação não fica dentro de «…», "…" ou “…”. O marcador sai para depois da aspa de fechamento. */
export function citacoesForaDasAspas(texto: string): string {
  const reCit = /\[(?:[A-Za-z][A-Za-z0-9_-]*|\d{1,3})\]/g
  return texto.replace(/«([^»\n]*)»|“([^”\n]*)”|"([^"\n]*)"/g, (m, a: string | undefined, b: string | undefined, c: string | undefined) => {
    const miolo = a ?? b ?? c ?? ''
    const cit = miolo.match(reCit)
    if (!cit?.length) return m
    const sem = miolo
      .replace(/[ \t]*\[(?:[A-Za-z][A-Za-z0-9_-]*|\d{1,3})\]/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/[ \t]+([,.;:!?])/g, '$1')
      .replace(/^[ \t]+|[ \t]+$/g, '')
    const abre = m[0]
    const fechaAspa = abre === '«' ? '»' : abre === '“' ? '”' : '"'
    return `${abre}${sem}${fechaAspa}${cit.join('')}`
  })
}

function relacoesNorm(ctx: RecorteVerificacao): RelacaoRecorte[] {
  return (ctx.relacoes ?? []).filter((rel) => rel && (rel.origem || rel.destino))
}

function relacaoDireta(a: string, b: string, rels: RelacaoRecorte[]): boolean {
  return rels.some((rel) => (rel.origem === a && rel.destino === b) || (rel.origem === b && rel.destino === a))
}

/** Aresta direta. Ponte de `ligacoes_entre_raizes` não conta como relação A–B. */
function ligados(a: string, b: string, _ctx: RecorteVerificacao, rels: RelacaoRecorte[]): boolean {
  return relacaoDireta(a, b, rels)
}

/** «sem passar por X» / «não passa por X» nomeia o intermediário para negá-lo. */
function caminhoNegado(frase: string | undefined, id: string, ctx: RecorteVerificacao): boolean {
  if (!frase) return false
  const ent = entidadesDoRecorte(ctx).find((item) => item.id === id)
  if (!ent?.folded) return false
  const f = foldPreserve(frase)
  const nome = padraoPalavras(ent.folded)
  const re = new RegExp(`(?:sem\\s+passar\\s+por|nao\\s+passa(?:r)?\\s+por|nao\\s+por)\\s+(?:o|a|os|as)?\\s*${nome}(?![\\p{L}\\p{N}])`, 'u')
  return re.test(f)
}

function viaIntermediario(a: string, b: string, ids: string[], ctx: RecorteVerificacao, rels: RelacaoRecorte[], frase?: string): boolean {
  return ids.some((c) => c !== a && c !== b && !caminhoNegado(frase, c, ctx) && ligados(a, c, ctx, rels) && ligados(b, c, ctx, rels))
}

/** A frase nomeia um intermediário do caminho. A ponte sozinha não valida A–B. Negar o caminho também não. */
function intermediarioNomeado(a: string, b: string, ids: string[], ctx: RecorteVerificacao, rels: RelacaoRecorte[], frase?: string): boolean {
  const mencionados = new Set(ids)
  const porId = new Map<string, RelacaoRecorte>()
  for (const rel of rels) if (rel.id) porId.set(rel.id, rel)
  const conta = (id: string | undefined) => !!id && id !== a && id !== b && id !== 'caminho' && mencionados.has(id) && !caminhoNegado(frase, id, ctx)
  for (const lig of ctx.ligacoes_entre_raizes ?? []) {
    const ponta = (lig.de === a && lig.para === b) || (lig.de === b && lig.para === a)
    if (!ponta) continue
    if (conta(lig.via)) return true
    for (const rid of lig.relacoes ?? []) {
      const rel = porId.get(rid)
      if (!rel) continue
      if (conta(rel.origem) || conta(rel.destino)) return true
    }
  }
  return false
}

function meiosDaLigacao(lig: LigacaoRaiz, rels: RelacaoRecorte[]): string[] {
  const meios = new Set<string>()
  const pontas = new Set([lig.de, lig.para].filter((id): id is string => !!id))
  if (lig.via && lig.via !== 'caminho' && !pontas.has(lig.via)) meios.add(lig.via)
  const porId = new Map<string, RelacaoRecorte>()
  for (const rel of rels) if (rel.id) porId.set(rel.id, rel)
  for (const rid of lig.relacoes ?? []) {
    const rel = porId.get(rid)
    if (!rel) continue
    for (const lado of [rel.origem, rel.destino]) {
      if (lado && !pontas.has(lado)) meios.add(lado)
    }
  }
  return [...meios]
}

/** Pontas e intermediários do caminho ficam na frase quando um intermediário está nomeado. */
function noCaminhoExplicado(a: string, b: string, ids: string[], ctx: RecorteVerificacao, rels: RelacaoRecorte[], frase?: string): boolean {
  const mencionados = new Set(ids)
  for (const lig of ctx.ligacoes_entre_raizes ?? []) {
    if (!lig.de || !lig.para || !mencionados.has(lig.de) || !mencionados.has(lig.para)) continue
    const meios = meiosDaLigacao(lig, rels).filter((id) => !caminhoNegado(frase, id, ctx))
    if (!meios.some((id) => mencionados.has(id))) continue
    const noCaminho = new Set([lig.de, lig.para, ...meios])
    if (noCaminho.has(a) && noCaminho.has(b)) return true
  }
  return false
}

function parPermitido(a: string, b: string, ids: string[], ctx: RecorteVerificacao, rels: RelacaoRecorte[], frase?: string): boolean {
  return ligados(a, b, ctx, rels) || viaIntermediario(a, b, ids, ctx, rels, frase) || intermediarioNomeado(a, b, ids, ctx, rels, frase) || noCaminhoExplicado(a, b, ids, ctx, rels, frase)
}

function temVocabularioVinculo(f: string): boolean {
  return /\b(?:vinculo|ligacao|ligacoes|liga|ligam|conecta|conectam|conexao|elo)\b|\bpassa por\b|\bo que liga\b|\bo que conecta\b|\baproximacao entre\b/.test(f)
}

/** O «e sim / mas sim / senão» afirma caminho («por Moscou», «o caminho é»). «e sim dois arquivos» não. */
function afirmacaoDeVinculo(f: string): boolean {
  if (/(?:e sim|mas sim|mas por|senao)\s+por\b/.test(f)) return true
  if (/\bo caminho e\b/.test(f)) return true
  if (/\bo nexo existe\b/.test(f)) return true
  if (/(?<!nao )passa por\b/.test(f)) return true
  return false
}

/** Sujeito «o vínculo» / «o que liga» pressupõe o nexo. «não é o vínculo» é predicado, não sujeito. */
function sujeitoPressupoeVinculo(f: string): boolean {
  const semPredicado = f.replace(/\bnao e (?:o que liga|o que conecta|o vinculo|a ligacao|o nexo)\b/g, ' ')
  return /\b(?:o que liga|o que conecta|o vinculo|a ligacao|o nexo)\b/.test(semPredicado)
}

/** Presente, passado e futuro. O acento já saiu em foldPreserve («financiará» → financiara). */
const VERBO_LIG = 'financia(?:riam|ria|rao|ram|ra|m)?|financiou|liga(?:ram|rao|ra|m)?|ligou|ligaram|controla(?:ram|ria|ra|m)?|controlou|controlaram|paga(?:rao|ram|ra|m)?|pagou|pagaram|repassa(?:ram|ra|m)?|repassou|repassaram|integra(?:ram|ra|m)?|integrou|integraram|coordena(?:ram|ra|m)?|coordenou|coordenaram|apoia(?:ram|ra|m)?|apoiou|apoiaram|doa(?:rao|ram|ra|m)?|doou|doaram|comanda(?:ram|ra|m)?|comandou|comandaram|fundou|fundaram'
const RE_VERBO_LIG = new RegExp(`\\b(?:${VERBO_LIG})\\b`)
const RE_VERBO_LIG_NEGADO = new RegExp(`\\bnao\\s+(?:${VERBO_LIG}|passa\\s+por|prova|documenta|mostra|estabelece|registra)\\b`, 'g')
const RE_E_VERBO = new RegExp(`^\\s+e\\s+(?=(?:${VERBO_LIG})\\b)`)

/** Sobrou verbo de ligação fora da negação («não controla e financia»). */
function oracaoAfirmaLigacao(f: string): boolean {
  const sem = f
    .replace(/\bnao\s+se\s+(?:confunde|confundem|funde|fundem|soma|somam|infere)\b/g, ' ')
    .replace(RE_VERBO_LIG_NEGADO, ' ')
  return RE_VERBO_LIG.test(sem) || /(?<!nao )passa por\b/.test(sem)
}

/**
 * Orações da frase. Não parte «entre A e B» nem «https:».
 * «e sim» / «mas sim» ficam na oração da direita: é lá que o contraste afirma caminho.
 */
function dividirOracoes(frase: string): string[] {
  const fold = foldPreserve(frase)
  const partes: string[] = []
  let ini = 0
  let i = 0
  let fecha: string | null = null
  const fechoDe = (abre: string) => abre === '«' ? '»' : abre === '“' ? '”' : '"'
  while (i < frase.length) {
    const ch = frase[i]
    if (fecha) {
      if (ch === fecha) fecha = null
      i++
      continue
    }
    if (ch === '«' || ch === '“' || ch === '"') {
      const fecho = fechoDe(ch)
      if (frase.indexOf(fecho, i + 1) >= 0) {
        fecha = fecho
        i++
        continue
      }
    }
    const corte = corteDeOracao(frase, fold, i)
    if (!corte) {
      i++
      continue
    }
    const esq = frase.slice(ini, corte.at).trim()
    if (esq) partes.push(esq)
    ini = corte.right
    i = Math.max(corte.next, i + 1)
  }
  const resto = frase.slice(ini).trim()
  if (resto) partes.push(resto)
  return partes.length ? partes : [frase.trim()]
}

function corteDeOracao(frase: string, fold: string, i: number): { at: number; right: number; next: number } | null {
  const pedaco = fold.slice(i)
  const contraste = /^,\s+(?=e\s+sim\b|mas\s+sim\b)/.exec(pedaco)
  if (contraste) {
    const marca = pedaco.slice(contraste[0].length)
    const salto = contraste[0].length + (/^e\s+sim\b|^mas\s+sim\b/.exec(marca)?.[0].length ?? 0)
    return { at: i, right: i + contraste[0].length, next: i + salto }
  }
  const sim = /^(?:e\s+sim\b|mas\s+sim\b)/.exec(pedaco)
  if (sim) return { at: i, right: i, next: i + sim[0].length }
  const mas = /^,\s+mas\b/.exec(pedaco)
  if (mas) return { at: i, right: i + mas[0].length, next: i + mas[0].length }
  const eVirgula = /^,\s+e\b/.exec(pedaco)
  if (eVirgula) return { at: i, right: i + eVirgula[0].length, next: i + eVirgula[0].length }
  const eVerbo = RE_E_VERBO.exec(pedaco)
  if (eVerbo) return { at: i, right: i + eVerbo[0].length, next: i + eVerbo[0].length }
  if ((frase[i] === ':' || fold[i] === ':') && !/https?$/i.test(frase.slice(Math.max(0, i - 5), i))) {
    return { at: i, right: i + 1, next: i + 1 }
  }
  if (frase[i] === ';' || frase[i] === '—' || frase[i] === '–') {
    return { at: i, right: i + 1, next: i + 1 }
  }
  const junto = /^,\s+(?=(?:o|a|os|as)\s+\p{Lu})/u.exec(frase.slice(i))
  if (junto) return { at: i, right: i + junto[0].length, next: i + junto[0].length }
  return null
}

/** A oração nega o vínculo e o sujeito dela não pressupõe o nexo. */
function oracaoIsenta(oracao: string): boolean {
  const f = foldPreserve(oracao)
  if (sujeitoPressupoeVinculo(f) || afirmacaoDeVinculo(f) || oracaoAfirmaLigacao(f)) return false
  if (/\bnao ha\b(?:\s+\p{L}+){0,4}\s+(?:registro|vinculo|ligacao|relacao|nexo|mencao)\b/u.test(f)) return true
  if (/\bnao existe\b(?:\s+\p{L}+){0,4}\s+(?:registro|vinculo|ligacao|relacao|nexo|mencao)\b/u.test(f)) return true
  if (/\b(?:sem|nenhum[a]?)\b(?:\s+\p{L}+){0,3}\s+(?:registro|vinculo|ligacao|relacao|nexo|mencao|conexao)\b/u.test(f)) return true
  if (/\bnao\s+(?:estabelece|registra|documenta)\b(?:\s+\p{L}+){0,6}\s+(?:vinculo|ligacao|relacao|nexo|registro)\b/u.test(f)) return true
  if (/\bnao como\s+(?:vinculo|ligacao|relacao|nexo)\b/.test(f)) return true
  if (/\b(?:e|sao)\s+distint[oa]s?\b/.test(f)) return true
  if (/\bnao se\s+(?:confunde|confundem|funde|fundem|soma|somam|infere)\b/.test(f)) return true
  if (/\bnao se infere\b/.test(f) || /\bnenhum vinculo se infere\b/.test(f)) return true
  if (/\bausencia de\s+(?:nexo|vinculo|ligacao)\b/.test(f)) return true
  if (/\ba base nao\s+(?:cobre|mostra|documenta|registra)\b/.test(f)) return true
  if (/\bnao\s+(?:prova|implica)\s+(?:comando|controle|financiamento)\b/.test(f)) return true
  if (/\bnao e controle\b/.test(f) || /\bnao implica controle\b/.test(f)) return true
  if (/\bnao\s+(?:controla|controlam|comanda|comandam)\b/.test(f)) return true
  if (/\bnao\s+(?:esta|estao) por tras\b/.test(f)) return true
  if (!temVocabularioVinculo(f) && /(?:,|\be)\s+nao (?:de|por) \p{L}/u.test(f)) return true
  return false
}

/** A frase só nega quando cada oração nega. Uma oração que afirma tira a isenção. */
export function fraseNegaLigacao(frase: string): boolean {
  return dividirOracoes(frase).every((oracao) => oracaoIsenta(oracao))
}

function verboDeLigacaoNoInicio(oracao: string): boolean {
  const f = foldPreserve(oracao).replace(/^[^\p{L}]+/u, '').replace(/^(?:e|mas|sim)\s+/, '')
  return new RegExp(`^(?:${VERBO_LIG})\\b`).test(f)
}

/** Primeira pessoa (ou primeiro nome) da oração, para o predicado coordenado sem sujeito. */
function sujeitoDaOracao(oracao: string, ctx: RecorteVerificacao): string | null {
  const ids = idsNaFrase(oracao, ctx)
  if (!ids.length) return null
  const ents = entidadesDoRecorte(ctx).filter((ent) => ids.includes(ent.id))
  const pessoas = ents.filter((ent) => ehPessoa(ent))
  const pool = pessoas.length ? pessoas : ents
  const f = foldPreserve(oracao)
  const particulas = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'y', 'di', 'du', 'von', 'van', 'del', 'para', 'com'])
  let melhor: { id: string; pos: number } | null = null
  for (const ent of pool) {
    const tokens = new Set(ent.folded.split(/\s+/).map((t) => t.replace(/[^\p{L}\p{N}]/gu, '')).filter((t) => t.length >= 3 && !particulas.has(t)))
    const sobre = sobrenome(ent)
    if (sobre) tokens.add(sobre)
    for (const tok of tokens) {
      const pos = f.search(new RegExp(`(?<![\\p{L}\\p{N}])${escapeReg(tok)}(?![\\p{L}\\p{N}])`, 'u'))
      if (pos >= 0 && (!melhor || pos < melhor.pos)) melhor = { id: ent.id, pos }
    }
  }
  return melhor?.id ?? ids[0]
}

function relacoesSustentadas(fonteId: string, ctx: RecorteVerificacao, rels: RelacaoRecorte[]): RelacaoRecorte[] {
  const ids = new Set<string>()
  const saida: RelacaoRecorte[] = []
  const porId = new Map<string, RelacaoRecorte>()
  for (const rel of rels) if (rel.id) porId.set(rel.id, rel)
  for (const rel of rels) {
    if ((rel.fontes ?? []).includes(fonteId) && rel.id && !ids.has(rel.id)) {
      ids.add(rel.id)
      saida.push(rel)
    }
  }
  for (const fonte of ctx.fontes ?? []) {
    if (fonte?.id !== fonteId) continue
    for (const ev of fonte.evidencias ?? []) {
      const relId = ev?.relationship_id || ''
      const rel = porId.get(relId)
      if (rel?.id && !ids.has(rel.id)) {
        ids.add(rel.id)
        saida.push(rel)
      }
    }
  }
  return saida
}

function extremoMencionado(rel: RelacaoRecorte, mencionados: Set<string>): boolean {
  return (!!rel.origem && mencionados.has(rel.origem)) || (!!rel.destino && mencionados.has(rel.destino))
}

function violacaoFamilia(frase: string, mencionados: string[], ctx: RecorteVerificacao, rels: RelacaoRecorte[]): ViolacaoLigacao | null {
  const folded = foldPreserve(frase)
  if (/\bramo\s+(?:[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*\s+){1,4}da\s+familia\b/u.test(folded)) {
    return { frase, motivo: 'ramo da família', pares: [] }
  }
  const familias = entidadesDoRecorte(ctx).filter(ehFamilia)
  const outras = mencionados.filter((id) => !familias.some((fam) => fam.id === id))
  for (const achado of folded.matchAll(/\b(?:familia|cla)\s+([\p{L}\p{N}'’.-]+)/gu)) {
    const nome = achado[1]
    const fam = familias.find((item) => item.folded === nome || item.folded.split(/\s+/)[0] === nome)
    if (!fam) return { frase, motivo: 'família sem relação no recorte', pares: [] }
    if (!outras.length) continue
    const ligada = outras.some((id) => parPermitido(fam.id, id, [fam.id, ...outras], ctx, rels, frase))
    if (!ligada) return { frase, motivo: 'família sem relação no recorte', pares: outras.map((id) => [fam.id, id]) }
  }
  return null
}

/** Sobrenome compartilhado (George/Alex Soros) sem relação com o outro nome da frase. */
function violacaoSobrenomeAmbiguo(frase: string, ids: string[], ctx: RecorteVerificacao, rels: RelacaoRecorte[]): ViolacaoLigacao | null {
  if (fraseNegaLigacao(frase)) return null
  const folded = foldPreserve(frase)
  const pessoas = entidadesDoRecorte(ctx).filter(ehPessoa)
  const contagem = new Map<string, string[]>()
  for (const pessoa of pessoas) {
    const sobre = sobrenome(pessoa)
    if (!sobre) continue
    contagem.set(sobre, [...(contagem.get(sobre) ?? []), pessoa.id])
  }
  const spans = spansDe(frase, ctx)
  for (const [sobre, candidatos] of contagem) {
    if (new Set(candidatos).size < 2) continue
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeReg(sobre)}(?![\\p{L}\\p{N}])`, 'gu')
    let achado: RegExpExecArray | null
    while ((achado = re.exec(folded))) {
      const start = achado.index
      const end = start + achado[0].length
      if (spans.some((span) => start < span.end && end > span.start)) continue
      if (ids.some((id) => candidatos.includes(id))) continue
      const outros = ids.filter((id) => !candidatos.includes(id))
      if (!outros.length) continue
      const salva = candidatos.some((id) => outros.every((outro) => parPermitido(id, outro, [id, ...outros], ctx, rels, frase)))
      if (!salva) return { frase, motivo: 'par sem relação no recorte', pares: outros.map((outro) => [candidatos[0], outro]) }
    }
  }
  return null
}

const TOKEN_PARADA = new Set([
  'partido', 'partidos', 'comunista', 'comite', 'central', 'estado', 'fundo', 'fundos', 'fundacao',
  'internacional', 'uniao', 'nacional', 'social', 'sociedade', 'open', 'society', 'foundation',
  'foundations', 'management', 'organizacoes', 'operarias', 'esquerda', 'departamento', 'seguranca',
])

const PISTAS_LUGAR: Array<{ re: RegExp; fragmentos: string[] }> = [
  { re: /\b(?:sovietic[oa]s?|soviets?|moscou|kremlin|urss)\b/, fragmentos: ['pcus', 'urss', 'politburo', 'soviet'] },
  { re: /\bcaracas\b|\bvenezuelan[oa]s?\b/, fragmentos: ['venezuela'] },
  { re: /\bbrasileir[oa]s?\b/, fragmentos: ['brasil'] },
  { re: /\bchilen[oa]s?\b/, fragmentos: ['chile'] },
]

const ANAFORA_DECISAO = /\b(?:ess[ae]s|est[ae]s|aquel[ae]s|tais)\s+(?:decisoes|medidas|resolucoes|deliberacoes|registros|cotas|partidos|paises|atos)\b/

function alvosPorToken(frase: string, ids: string[], ctx: RecorteVerificacao): Map<string, string[]> {
  const folded = foldPreserve(frase)
  const spans = spansDe(frase, ctx)
  const coberto = (start: number, end: number) => spans.some((span) => start < span.end && end > span.start)
  const grupos = new Map<string, string[]>()
  for (const ent of entidadesDoRecorte(ctx)) {
    if (ids.includes(ent.id)) continue
    const tokens = ent.folded.split(/\s+/).map((t) => t.replace(/[^\p{L}\p{N}]/gu, '')).filter((t) => t.length >= 5 && !TOKEN_PARADA.has(t))
    for (const tok of tokens) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeReg(tok)}(?![\\p{L}\\p{N}])`, 'gu')
      let achado: RegExpExecArray | null
      while ((achado = re.exec(folded))) {
        if (coberto(achado.index, achado.index + achado[0].length)) continue
        const lista = grupos.get(tok) ?? []
        if (!lista.includes(ent.id)) lista.push(ent.id)
        grupos.set(tok, lista)
        break
      }
    }
  }
  return grupos
}

function algumPermitido(ancoras: string[], candidatos: string[], ids: string[], ctx: RecorteVerificacao, rels: RelacaoRecorte[], frase?: string): boolean {
  const outros = candidatos.filter((id) => !ancoras.includes(id))
  if (!outros.length) return true
  if (candidatos.some((id) => ancoras.includes(id))) return true
  return ancoras.some((a) => outros.some((b) => parPermitido(a, b, ids, ctx, rels, frase)))
}

/** Vocabulário de vínculo + entidade A + segundo termo (entidade, token ou anáfora) sem caminho. */
function violacaoVocabulario(frase: string, ids: string[], anteriores: ReadonlySet<string> | undefined, ctx: RecorteVerificacao, rels: RelacaoRecorte[]): ViolacaoLigacao | null {
  const f = foldPreserve(frase)
  if (!ids.length) return null
  if (!temVocabularioVinculo(f) && !oracaoAfirmaLigacao(f) && !afirmacaoDeVinculo(f)) return null
  const grupos: string[][] = []
  for (const lista of alvosPorToken(frase, ids, ctx).values()) grupos.push(lista)
  const ents = entidadesDoRecorte(ctx)
  for (const pista of PISTAS_LUGAR) {
    if (!pista.re.test(f)) continue
    const lista = ents.filter((ent) => pista.fragmentos.some((frag) => ent.folded.includes(frag))).map((ent) => ent.id)
    if (lista.length) grupos.push(lista)
  }
  if (ANAFORA_DECISAO.test(f)) {
    const herdados = [...(anteriores ?? [])].filter((id) => !ids.includes(id))
    if (herdados.length) grupos.push(herdados)
    else if (!grupos.length && ids.length < 2) {
      return { frase, motivo: 'vínculo sem relação no recorte', pares: ids.map((id) => [id, 'anafora']) }
    }
  }
  for (const candidatos of grupos) {
    if (!algumPermitido(ids, candidatos, ids, ctx, rels, frase)) {
      const alvo = candidatos.find((id) => !ids.includes(id)) || candidatos[0]
      return { frase, motivo: 'vínculo sem relação no recorte', pares: [[ids[0], alvo]] }
    }
  }
  // «O que liga Soros ao PCV» pressupõe o nexo mesmo quando a sigla não é entidade do recorte.
  if (sujeitoPressupoeVinculo(f) && ids.length < 2 && !grupos.length) {
    return { frase, motivo: 'vínculo sem relação no recorte', pares: [[ids[0], 'pressuposto']] }
  }
  return null
}

function tipoControle(tipo: string | undefined): boolean {
  const t = (tipo || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  return /controle|controlad|propriet|acionista|presidente|presidencia|socio_comandit/.test(t)
}

function violacaoControle(frase: string, ids: string[], ctx: RecorteVerificacao, rels: RelacaoRecorte[]): ViolacaoLigacao | null {
  const verbo = /\b(?:comanda|comandam|controla|controlam)\b|\besta por tras\b|\bestao por tras\b|\be don[oa] de\b|\bsao don[oa]s de\b/
  if (!verbo.test(foldPreserve(frase))) return null
  if (ids.length < 2) return null
  // O verbo tem de estar na mesma oração que os dois ids. «o extrato controla a lista e Soros fundou…» não é controle entre os ids.
  const acusavel = frase.split(/,|;|\s+e\s+/i).some((clausula) => {
    const f = foldPreserve(clausula)
    if (!verbo.test(f)) return false
    if (/\bnao (?:comanda|comandam|controla|controlam|esta por tras|estao por tras|e don)/.test(f)) return false
    return idsNaFrase(clausula, ctx).length >= 2
  })
  if (!acusavel) return null
  const ha = rels.some((rel) => rel.origem && rel.destino && ids.includes(rel.origem) && ids.includes(rel.destino) && tipoControle(rel.tipo))
  if (ha) return null
  return { frase, motivo: 'controle sem relação formal', pares: [[ids[0], ids[1]]] }
}

/** «228.000,00» e «228.000» são o mesmo valor. Centavos «,00»/«.00» não entram na comparação. */
function digitosValor(raw: string): string {
  const limpo = raw.replace(/[.,]+$/g, '').replace(/[.,]00$/, '')
  return limpo.replace(/\D/g, '')
}

function numerosNoTexto(texto: string): Set<string> {
  const out = new Set<string>()
  for (const achado of texto.matchAll(/\d[\d.,]*/g)) {
    const digitos = digitosValor(achado[0])
    if (digitos.length >= 2) out.add(digitos)
  }
  return out
}

function igualaMoedas(frase: string): boolean {
  if (/US\$\s*[\d.][\d.,]*\s*,?\s*ou\s+R\$/i.test(frase)) return true
  if (/R\$\s*[\d.][\d.,]*\s*,?\s*ou\s+US\$/i.test(frase)) return true
  if (/equivalente a\s+R\$/i.test(frase) && /US\$|d[oó]lar/i.test(frase)) return true
  if (/equivalente a\s+US\$/i.test(frase) && /R\$|reais/i.test(frase)) return true
  if (/US\$\s*[\d.][\d.,]*\s*\(\s*R\$/i.test(frase)) return true
  if (/R\$\s*[\d.][\d.,]*\s*\(\s*US\$/i.test(frase)) return true
  return false
}

function violacaoMoeda(frase: string, ctx: RecorteVerificacao): ViolacaoLigacao | null {
  if (!igualaMoedas(frase)) return null
  const dolares = [...frase.matchAll(/US\$\s*([\d.][\d.,]*)/gi)].map((m) => digitosValor(m[1])).filter((n) => n.length >= 2)
  const reais = [...frase.matchAll(/R\$\s*([\d.][\d.,]*)/gi)].map((m) => digitosValor(m[1])).filter((n) => n.length >= 2)
  const fontes = ctx.fontes ?? []
  const traz = fontes.some((fonte) => {
    const blob = [fonte?.titulo, fonte?.localizador, ...(fonte?.evidencias ?? []).map((ev) => `${ev?.passage_locator || ''} ${ev?.excerpt_text || ''}`)].join(' ')
    const nums = numerosNoTexto(blob)
    return dolares.some((n) => nums.has(n)) && reais.some((n) => nums.has(n))
  })
  if (traz && dolares.length && reais.length) return null
  return { frase, motivo: 'moedas equiparadas', pares: [] }
}

function violacaoGrupo(frase: string, ids: string[], ctx: RecorteVerificacao, rels: RelacaoRecorte[]): ViolacaoLigacao | null {
  const f = foldPreserve(frase)
  if (/\b(?:os|as) (?:judeus|cristaos|muculmanos|arabes|ciganos|jesuitas)\b|\bpovo judeu\b/.test(f)) {
    return { frase, motivo: 'grupo sem relação no recorte', pares: [] }
  }
  const conduta = /\b(?:decidiu|decidiram|decide|decidem|financiou|financiaram|financia|financiam|controla|controlam|controlou|controlaram|comanda|comandam|comandou|comandaram|pagou|pagaram|doou|doaram|comprou|compraram|mandou|mandaram|ordenou|ordenaram|determinou|determinaram|criou|criaram|fundou|fundaram)\b/.test(f)
  if (!conduta) return null
  for (const fam of entidadesDoRecorte(ctx).filter(ehFamilia)) {
    const nome = escapeReg(fam.folded)
    const sujeito = new RegExp(`(?<![\\p{L}\\p{N}])(?:os|a familia|o cla) ${nome}(?![\\p{L}\\p{N}])`, 'u').test(f)
    if (!sujeito) continue
    const outras = ids.filter((id) => id !== fam.id)
    const ok = outras.some((id) => parPermitido(fam.id, id, [fam.id, ...outras], ctx, rels, frase))
    if (!ok) return { frase, motivo: 'grupo sem relação no recorte', pares: outras.map((id) => [fam.id, id]) }
  }
  return null
}

/** Span ambíguo só vira par sem relação se nenhum candidato tem aresta ou caminho com o outro lado. */
function paresAmbiguos(spans: Span[], ids: string[], ctx: RecorteVerificacao, rels: RelacaoRecorte[], frase: string): string[][] {
  const grupos = spans.filter((span) => span.candidatos && span.candidatos.length >= 2).map((span) => span.candidatos as string[])
  const pares: string[][] = []
  const solto = (candidatos: string[], outro: string) => {
    if (candidatos.includes(outro)) return false
    return !candidatos.some((id) => id !== outro && parPermitido(id, outro, [id, outro, ...ids], ctx, rels, frase))
  }
  for (const grupo of grupos) {
    for (const id of ids) if (solto(grupo, id)) pares.push([grupo[0], id])
  }
  for (let i = 0; i < grupos.length; i++) {
    for (let j = i + 1; j < grupos.length; j++) {
      const a = grupos[i]
      const b = grupos[j]
      const ok = a.some((x) => b.some((y) => x !== y && parPermitido(x, y, [x, y], ctx, rels, frase)))
      if (!ok) pares.push([a[0], b[0]])
    }
  }
  return pares
}

export function verificarLigacoes(texto: string, ctx: RecorteVerificacao): ResultadoLigacoes {
  const rels = relacoesNorm(ctx)
  const fontes = new Set((ctx.fontes ?? []).map((fonte) => fonte?.id).filter((id): id is string => !!id))
  const violacoes: ViolacaoLigacao[] = []
  for (const paragrafo of texto.split(/\n\s*\n/)) {
    let anteriores = new Set<string>()
    const acumulado = new Set<string>()
    for (const bruta of dividirFrases(paragrafo)) {
      const frase = bruta.trim()
      if (!frase) continue
      const ids = idsNaFrase(frase, ctx, anteriores)
      const mencionados = new Set(ids)
      const spans = spansDe(frase, ctx)
      // Par, vocabulário, controle e grupo valem por oração. A frase viola se uma oração afirma A–B sem relação.
      let sujeitoHerdado: string | null = null
      for (const oracao of dividirOracoes(frase)) {
        const sujeito = sujeitoDaOracao(oracao, ctx)
        if (oracaoIsenta(oracao)) {
          if (sujeito) sujeitoHerdado = sujeito
          continue
        }
        let idsOr = idsNaFrase(oracao, ctx, anteriores)
        const herda = sujeitoHerdado && !idsOr.includes(sujeitoHerdado)
          && (verboDeLigacaoNoInicio(oracao) || afirmacaoDeVinculo(foldPreserve(oracao)))
        if (herda && sujeitoHerdado) idsOr = [sujeitoHerdado, ...idsOr]
        if (sujeito) sujeitoHerdado = sujeito
        const spansOr = spansDe(oracao, ctx)
        const pares: string[][] = []
        if (idsOr.length >= 2) {
          for (let i = 0; i < idsOr.length; i++) {
            for (let j = i + 1; j < idsOr.length; j++) {
              const a = idsOr[i]
              const b = idsOr[j]
              if (mesmoRotulo(a, b, spansOr)) continue
              if (!parPermitido(a, b, idsOr, ctx, rels, oracao)) pares.push([a, b])
            }
          }
        }
        pares.push(...paresAmbiguos(spansOr, idsOr, ctx, rels, oracao))
        if (pares.length) violacoes.push({ frase, motivo: 'par sem relação no recorte', pares })
        const vocabulario = violacaoVocabulario(oracao, idsOr, anteriores, ctx, rels)
        if (vocabulario) violacoes.push({ ...vocabulario, frase })
        const controle = violacaoControle(oracao, idsOr, ctx, rels)
        if (controle) violacoes.push({ ...controle, frase })
        const grupo = violacaoGrupo(oracao, idsOr, ctx, rels)
        if (grupo) violacoes.push({ ...grupo, frase })
      }
      const moeda = violacaoMoeda(frase, ctx)
      if (moeda) violacoes.push(moeda)
      const ambiguo = violacaoSobrenomeAmbiguo(frase, ids, ctx, rels)
      if (ambiguo) violacoes.push(ambiguo)
      // Citação sem entidade usa o sujeito em curso do parágrafo. Candidato ambíguo também conta.
      const paraFonte = new Set(mencionados)
      for (const span of spans) {
        if (!span.candidatos) continue
        for (const id of span.candidatos) paraFonte.add(id)
      }
      const baseFonte = paraFonte.size ? paraFonte : acumulado
      const citacoes = [...frase.matchAll(/\[([A-Za-z][A-Za-z0-9_-]*)\]/g)].map((item) => item[1])
      for (const id of citacoes) {
        if (!fontes.has(id)) continue
        const sustentadas = relacoesSustentadas(id, ctx, rels)
        if (!sustentadas.some((rel) => extremoMencionado(rel, baseFonte))) {
          violacoes.push({ frase, motivo: 'fonte de outra entidade atribuída', pares: [[id]] })
          break
        }
      }
      const familia = violacaoFamilia(frase, ids, ctx, rels)
      if (familia) violacoes.push(familia)
      if (mencionados.size) {
        anteriores = mencionados
        for (const id of mencionados) acumulado.add(id)
      }
    }
  }
  return { ok: violacoes.length === 0, violacoes }
}

export function verificarOrtografia(texto: string): string[] {
  const problemas: string[] = []
  for (const achado of texto.matchAll(/[ãõÃÕ](?![oOeEsS])(?=\p{L})/gu)) {
    const i = achado.index ?? 0
    problemas.push(`ortografia: ${texto.slice(Math.max(0, i - 2), i + 3)}`)
  }
  for (const achado of texto.matchAll(/(?<![\p{L}\p{N}])(\p{L}{2,})\s+\1(?![\p{L}\p{N}])/giu)) problemas.push(`repetida: ${achado[0]}`)
  for (const achado of texto.matchAll(/(\p{L}{2,3})\1\1/giu)) problemas.push(`silaba: ${achado[0]}`)
  for (const achado of texto.matchAll(/\b(DOCUMENTADO|INFERÊNCIA|INFERENCIA|FATO|HIPÓTESE|HIPOTESE)\b/g)) {
    problemas.push(`rotulo: ${achado[0]}`)
  }
  for (const formula of FORMULAS) {
    const re = new RegExp(escapeReg(formula), 'i')
    const achado = re.exec(texto)
    if (achado) problemas.push(`formula: ${achado[0]}`)
  }
  return problemas
}

/** «Sãas»/«nãa» não existem; «irmãs», «mãos» e «cidadãos» ficam. */
export function corrigirTildeSolto(texto: string): string {
  return texto
    .replace(/(?<![\p{L}\p{N}])(\p{L}*)ãas(?![\p{L}\p{N}])/gu, '$1ão as')
    .replace(/(?<![\p{L}\p{N}])(\p{L}*)ãa(?![\p{L}\p{N}])/gu, '$1ão a')
    .replace(/(?<![\p{L}\p{N}])(\p{L}*)ÃAS(?![\p{L}\p{N}])/gu, '$1ÃO AS')
    .replace(/(?<![\p{L}\p{N}])(\p{L}*)ÃA(?![\p{L}\p{N}])/gu, '$1ÃO A')
}

const VERBOS_DE_FALA = 'disse|afirmou|declarou|acrescentou|avaliou|ponderou|relatou|comentou|explicou|alertou|admitiu|negou|reiterou|sustentou|reconheceu|estimou|previu|destacou|observou|ressaltou|comparou'
const MARCA_ASPA_CORTADA = '\u0001'

/** Onde começa a oração que perdeu o predicado: separador (; , —) ou início da frase. */
function inicioDaOracaoSemPredicado(texto: string, verboAt: number): number {
  let i = verboAt
  const sujeito = texto.slice(0, i).match(/(?:(?:[\p{Lu}][\p{L}'’-]*|\b(?:ele|ela|eles|elas))\s+)+$/iu)
  if (sujeito) i -= sujeito[0].length
  const intro = texto.slice(0, i).match(/(?:^|[.!?]+\s+|[,;]\s+|[—–]\s+)(?:segundo|conforme|de acordo com|para)\s+[^,;.]{1,80},\s*$/iu)
  if (intro) {
    const lead = intro[0].match(/^(?:[.!?]+\s+|[,;]\s+|[—–]\s+)/u)
    if (lead && /^[.!?]/.test(lead[0])) return i - intro[0].length + lead[0].length
    i = i - intro[0].length + (lead ? lead[0].length : 0)
  }
  const sep = texto.slice(0, i).match(/(?:[;]|[—–])\s*$/u) || texto.slice(0, i).match(/,\s*$/u)
  if (sep) i -= sep[0].length
  return i
}

/**
 * A aspa cortada era o predicado («disse que o governo Lula «te...»»).
 * Sai a oração inteira, do separador que a introduz até a aspa. O resto da frase fica.
 */
function faixaSemPredicado(texto: string, at: number): { from: number; to: number } | null {
  const antes = texto.slice(0, at)
  const verbo = antes.match(new RegExp(`\\b(?:${VERBOS_DE_FALA})\\s+que(?:\\s+\\p{L}+){0,8}\\s*$`, 'iu'))
  if (!verbo) return null
  if (/^\s*\p{L}/u.test(texto.slice(at + 1))) return null
  const from = inicioDaOracaoSemPredicado(texto, at - verbo[0].length)
  let to = at + 1
  if (from === 0 || /[.!?]\s*$/.test(texto.slice(0, from))) {
    const fim = texto.slice(to).match(/^\s*(?:\[[^\]]+\])*[.!?]*\s*/u)
    if (fim && !/\p{L}/u.test(fim[0])) to += fim[0].length
  }
  return { from, to }
}

function cortarOracoesSemPredicado(texto: string): string {
  let out = texto
  for (let guard = 0; guard < 12; guard++) {
    const at = out.lastIndexOf(MARCA_ASPA_CORTADA)
    if (at < 0) break
    const faixa = faixaSemPredicado(out, at)
    if (!faixa) {
      out = out.slice(0, at) + out.slice(at + 1)
      continue
    }
    out = out.slice(0, faixa.from) + out.slice(faixa.to)
  }
  return out.replaceAll(MARCA_ASPA_CORTADA, '')
}

/** Coto de aspa que o recorte cortou com reticências («te...»). */
function aspasCortadasNoCtx(ctx: object): string[] {
  const saida: string[] = []
  const vistos = new Set<string>()
  const visitar = (value: unknown): void => {
    if (typeof value === 'string') {
      if (/^https?:/i.test(value)) return
      const re = /[«“"]([^»”"\n]{2,24}?)(?:\.{2,}|…)/gu
      let achado: RegExpExecArray | null
      while ((achado = re.exec(value))) {
        const chave = foldPreserve(achado[1].trim())
        if (chave.length < 2 || vistos.has(chave)) continue
        vistos.add(chave)
        saida.push(chave)
      }
      return
    }
    if (Array.isArray(value)) {
      for (const item of value) visitar(item)
      return
    }
    if (value && typeof value === 'object') {
      for (const item of Object.values(value)) visitar(item)
    }
  }
  visitar(ctx)
  return saida
}

/**
 * O modelo fecha o coto («te...» vira «tem») e a oração continua sem predicado.
 * Só marca quando a aspa é o complemento de «disse que» e quase nada além do coto.
 */
function marcarAspaQueFechaCorte(texto: string, stubs: readonly string[]): string {
  if (!stubs.length || !texto) return texto
  const re = /[«“"]([^»”"\n]*)[»”"]/g
  let out = ''
  let last = 0
  for (const achado of texto.matchAll(re)) {
    const chave = foldPreserve(achado[1].trim())
    const curto = stubs.some((stub) => chave.startsWith(stub) && chave.length <= stub.length + 2)
    if (!curto) continue
    const at = achado.index ?? 0
    const antes = texto.slice(0, at)
    const depois = texto.slice(at + achado[0].length)
    const verbo = antes.match(new RegExp(`\\b(?:${VERBOS_DE_FALA})\\s+que(?:\\s+\\p{L}+){0,8}\\s*$`, 'iu'))
    if (!verbo || /^\s*\p{L}/u.test(depois)) continue
    out += texto.slice(last, at) + MARCA_ASPA_CORTADA
    last = at + achado[0].length
  }
  return out + texto.slice(last)
}

/** Aspas que o modelo cortou («te...», ou «tem» fechando esse coto) não vão para o texto final. */
export function semAspasTruncadas(texto: string, ctx?: object | null): string {
  const ruim = (miolo: string) => {
    const s = miolo.trim()
    if (!s || /^(?:[.\u2026…\s]+)$/.test(s)) return true
    return s.length <= 12 && /(?:\.{2,}|\u2026)/.test(s)
  }
  const tirar = (_m: string, miolo: string) => ruim(miolo) ? MARCA_ASPA_CORTADA : _m
  let out = texto
    .replace(/«([^»\n]*)»/g, tirar)
    .replace(/“([^”\n]*)”/g, tirar)
    .replace(/"([^"\n]*)"/g, tirar)
  if (ctx) out = marcarAspaQueFechaCorte(out, aspasCortadasNoCtx(ctx))
  if (out.includes(MARCA_ASPA_CORTADA)) out = cortarOracoesSemPredicado(out)
  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/[,;](\s*[,.;:!?])/g, '$1')
    .replace(/[ \t]+$/gm, '')
}

function nucleoAntesDaCitacao(frase: string): string {
  let s = frase.trim()
  for (let i = 0; i < 6; i++) {
    const next = s.replace(/(?:\s*\[[^\]]+\])+\s*$/g, '').replace(/[\s.;:!?…—–]+$/gu, '').trim()
    if (next === s) break
    s = next
  }
  return foldPreserve(s)
}

function caudaDeTrechoCortado(antes: string): string | null {
  const terminouEmEspaco = /\s$/u.test(antes)
  const s = antes.replace(/[«»“”"'‘’\s]+$/gu, '')
  const palavras = s.match(/\p{L}{2,}/gu) || []
  if (!palavras.length) return null
  if (!terminouEmEspaco && palavras[palavras.length - 1].length < 8) return null
  if (palavras.length < 2) return null
  const ultimas = palavras.slice(-2)
  if (!ultimas.some((palavra) => palavra.length >= 8)) return null
  return foldPreserve(ultimas.join(' '))
}

function caudasDeReticencia(ctx: object): string[] {
  const saida: string[] = []
  const vistos = new Set<string>()
  const visitar = (value: unknown): void => {
    if (typeof value === 'string') {
      if (/^https?:/i.test(value)) return
      const re = /(?:\.{3}|…)/gu
      let achado: RegExpExecArray | null
      while ((achado = re.exec(value))) {
        const cauda = caudaDeTrechoCortado(value.slice(Math.max(0, achado.index - 160), achado.index))
        if (!cauda || vistos.has(cauda)) continue
        vistos.add(cauda)
        saida.push(cauda)
      }
      return
    }
    if (Array.isArray(value)) {
      for (const item of value) visitar(item)
      return
    }
    if (value && typeof value === 'object') {
      for (const item of Object.values(value)) visitar(item)
    }
  }
  visitar(ctx)
  return saida
}

function terminaEmCauda(frase: string, caudas: readonly string[]): boolean {
  const nucleo = nucleoAntesDaCitacao(frase)
  return caudas.some((cauda) => nucleo === cauda || nucleo.endsWith(` ${cauda}`))
}

/** Corta a oração final no ; ou no travessão. Sem isso, a frase inteira sai. */
function cortarClausulaFinal(frase: string, caudas: readonly string[]): string {
  const citacoes = frase.match(/((?:\s*\[[^\]]+\])+)(\s*[.!?])?\s*$/u)
  const cit = citacoes ? citacoes[1].replace(/\s+/g, '') : ''
  const corpoBase = citacoes ? frase.slice(0, citacoes.index) : frase
  const tinhaPonto = /[.!?]\s*$/.test(frase)
  const corpo = corpoBase.replace(/[.!?]\s*$/u, '').trim()
  const sep = Math.max(corpo.lastIndexOf(';'), corpo.lastIndexOf('—'), corpo.lastIndexOf('–'))
  if (sep > 0) {
    const esq = corpo.slice(0, sep).replace(/[\s,;]+$/u, '').trim()
    if (esq && !terminaEmCauda(esq, caudas) && esq.split(/\s+/).length >= 3) {
      return `${esq}${tinhaPonto ? '.' : ''}${cit ? ` ${cit}` : ''}`.replace(/[ \t]{2,}/g, ' ').trim()
    }
  }
  return ''
}

/**
 * Frase que termina (antes das citações) com as ≥2 últimas palavras de um trecho
 * do recorte cortado por reticências. A frase sai, ou só a oração final.
 */
export function semCopiaDeTrechoCortado(texto: string, ctx: object | null | undefined): string {
  if (!texto || !ctx) return texto
  const caudas = caudasDeReticencia(ctx)
  if (!caudas.length) return texto
  return texto.split(/(\n\s*\n)/).map((parte) => {
    if (/^\n/.test(parte)) return parte
    const frases = dividirFrases(parte)
    const saida: string[] = []
    let anteriorCaiu = false
    let mudou = false
    for (const bruta of frases) {
      let atual = bruta.trim()
      if (!atual) continue
      if (terminaEmCauda(atual, caudas)) {
        mudou = true
        atual = cortarClausulaFinal(atual, caudas)
        if (!atual) { anteriorCaiu = true; continue }
      }
      if (anteriorCaiu) {
        const reescrita = reescreverAberturaOrfa(atual)
        if (reescrita !== null) {
          mudou = true
          if (!reescrita) { anteriorCaiu = true; continue }
          atual = reescrita
        }
      }
      saida.push(atual)
      anteriorCaiu = false
    }
    if (!mudou) return parte
    return saida.join(' ')
  }).join('')
}

/**
 * Fórmula que só faz sentido com a frase anterior. Tira o prefixo até os dois-pontos
 * ou a vírgula e capitaliza. Sem resto utilizável, a frase sai (devolve '').
 * Devolve null quando a frase não é essa fórmula.
 */
export function reescreverAberturaOrfa(frase: string): string | null {
  const s = frase.trim()
  const prefixos = [
    /^O que\b[^:]{0,240}?\bmostr(?:a|am)\s+(?:é|e)\s+outra\s+\p{L}+\b[^:]{0,180}:\s*/iu,
    /^Em vez disso\s*,\s*/iu,
    /^Ao contrário\s*,\s*/iu,
    /^Pelo contrário\s*,\s*/iu,
  ]
  for (const re of prefixos) {
    const achado = re.exec(s)
    if (achado) return restoDeAbertura(s.slice(achado[0].length))
  }
  if (/^(?:Isso não|Essa linha)\b/iu.test(s)) {
    const achado = /^(?:Isso não|Essa linha)\b[^:]{0,160}?\s*[,:]\s*/iu.exec(s)
    if (!achado) return ''
    return restoDeAbertura(s.slice(achado[0].length))
  }
  return null
}

function restoDeAbertura(resto: string): string {
  const t = resto.trim().replace(/^(\p{L})/u, (letra) => letra.toUpperCase())
  const palavras = t.replace(/\[[^\]]+\]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean)
  if (palavras.length < 3) return ''
  return t
}

export function corrigirOrtografia(texto: string): string {
  let t = corrigirTildeSolto(texto)
  t = semAspasTruncadas(t)
  t = t.replace(/\bNã(?![oOeEsS])(?=\p{L})/gu, 'Não ')
  t = t.replace(/\bnã(?![oOeEsS])(?=\p{L})/gu, 'não ')
  t = t.replace(/(?<![\p{L}\p{N}])(\p{L}{2,})(?:\s+\1)+(?![\p{L}\p{N}])/giu, '$1')
  t = t.replace(/\b(DOCUMENTADO|INFERÊNCIA|INFERENCIA|FATO|HIPÓTESE|HIPOTESE)\b/g, '')
  return t
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/^[ \t]+/gm, '')
    .replace(/[ \t]+$/gm, '')
}

export function trocarFormulas(texto: string): string {
  const formulas = [...FORMULAS].sort((a, b) => b.length - a.length)
  let resto = texto
  let saida = ''
  let usadas = 0
  while (resto) {
    let melhor: { index: number; len: number } | null = null
    for (const formula of formulas) {
      const re = new RegExp(escapeReg(formula), 'i')
      const achado = re.exec(resto)
      if (!achado) continue
      if (!melhor || achado.index < melhor.index || (achado.index === melhor.index && achado[0].length > melhor.len)) {
        melhor = { index: achado.index, len: achado[0].length }
      }
    }
    if (!melhor) {
      saida += resto
      break
    }
    saida += resto.slice(0, melhor.index)
    let depois = resto.slice(melhor.index + melhor.len).replace(/^\s*:?\s*/, '')
    const que = /^\s*que\b\s*/i.exec(depois)
    if (que) depois = depois.slice(que[0].length)
    if (usadas < MARCAS_INTERPRETACAO.length) {
      const marca = MARCAS_INTERPRETACAO[usadas]
      usadas += 1
      const inicio = saida.trim() === '' || /[.!?\n]\s*$/.test(saida)
      const escrita = inicio ? marca : marca.charAt(0).toLowerCase() + marca.slice(1)
      saida += depois ? `${escrita} ` : escrita
    }
    resto = depois
  }
  return saida.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1')
}
