// Orquestra investigador → hipóteses → diretor → voz.
// O LLM entra por injeção. O recorte usa o orçamento real do modo roteiro.
// Se o verificador apontar erro, há no máximo uma correção da passagem.
// Aviso não dispara correção e não reprova. Tom acusatório não é erro.

import { apelidarRecorte, boundContextJson, type ChatContextPayload } from './chat_core.ts'
import { AVANCADO_NARRATIVO_MAX_TOKENS, ROTEIRO_MAX_TOKENS, systemChat, systemDaEtapa, textoMensagemEtapa, type EtapaLlm } from './narrative_prompts.ts'
import {
  blocoNarrativo,
  funcaoNarrativa,
  rotuloExplicito,
  type Ancora,
  type Cena,
  type Fato,
  type Hipotese,
  type Personagem,
  type ResultadoVerificacao,
  type Roteiro,
} from './narrative_types.ts'
import { verificarNarrativa } from './narrative_verify.ts'

export interface LlmMensagem {
  role: 'system' | 'user'
  content: string
}

export interface LlmCompleter {
  complete(messages: LlmMensagem[], opts?: { maxTokens?: number; temperature?: number }): Promise<string>
}

export interface PedidoNarrativa {
  pergunta: string
  context: ChatContextPayload
  llm: LlmCompleter
  /** Padrão 1. Zero desliga a correção. */
  maxCorrecoes?: number
  /** A pergunta pede veredito de crime. Não troca a prosa: a regra é estrutural. */
  pressaoCrime?: boolean
  /**
   * Só o chat avançado consulta. False pula a correção mesmo com erro.
   * O roteiro ignora o campo e corrige uma vez.
   */
  cabeCorrecao?: () => boolean
}

export interface ResultadoNarrativa {
  ok: boolean
  pergunta: string
  recorte_chars: number
  personagens: Personagem[]
  intermediarios: Personagem[]
  fatos: Fato[]
  hipoteses: Hipotese[]
  lacunas: string[]
  roteiro: Roteiro
  fala_limpa: string
  verificacao: ResultadoVerificacao
  correcoes: number
  etapas: string[]
  motivo?: string
}

function vazioVerificacao(): ResultadoVerificacao {
  return { aprovado: false, frases: [], erros: [], avisos: [] }
}

function resultadoVazio(pergunta: string, motivo: string): ResultadoNarrativa {
  return {
    ok: false,
    pergunta,
    recorte_chars: 0,
    personagens: [],
    intermediarios: [],
    fatos: [],
    hipoteses: [],
    lacunas: [],
    roteiro: { tese: '', gancho: '', cenas: [], fala_limpa: '', mapa_prints: [] },
    fala_limpa: '',
    verificacao: vazioVerificacao(),
    correcoes: 0,
    etapas: [],
    motivo,
  }
}

export function extrairJson(texto: string): unknown {
  const limpo = texto.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const inicio = limpo.indexOf('{')
  const fim = limpo.lastIndexOf('}')
  if (inicio < 0 || fim <= inicio) throw new Error('json_ausente')
  return JSON.parse(limpo.slice(inicio, fim + 1))
}

function comoObjeto(valor: unknown): Record<string, unknown> | null {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null
  return valor as Record<string, unknown>
}

function comoLista(valor: unknown): Record<string, unknown>[] {
  if (!Array.isArray(valor)) return []
  return valor.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
}

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : ''
}

function textos(valor: unknown): string[] {
  if (!Array.isArray(valor)) return []
  return valor.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim())
}

function resolverToken(token: string, apelidos: Record<string, string>, conhecidos: ReadonlySet<string>): { id: string; apelido?: string; resolvido: boolean } {
  const colchete = token.match(/^\[(\d+)\]$/)
  if (colchete) {
    const real = apelidos[colchete[1]] || ''
    if (real && conhecidos.has(real)) return { id: real, apelido: `[${colchete[1]}]`, resolvido: true }
    return { id: token, apelido: `[${colchete[1]}]`, resolvido: false }
  }
  if (conhecidos.has(token)) {
    const numero = Object.entries(apelidos).find(([, id]) => id === token)?.[0]
    return { id: token, apelido: numero ? `[${numero}]` : undefined, resolvido: true }
  }
  return { id: token, resolvido: false }
}

function resolverLista(ids: string[], apelidos: Record<string, string>, conhecidos: ReadonlySet<string>): string[] {
  return ids.map((id) => resolverToken(id, apelidos, conhecidos).id)
}

function mensagemUsuario(pergunta: string, recorte: string, anterior: unknown): string {
  const json = anterior === undefined ? undefined : JSON.stringify(anterior)
  return textoMensagemEtapa(pergunta, recorte, json)
}

function paresDeApelido(apelidos: Record<string, string>): Array<{ id: string; apelido: string }> {
  const vistos = new Set<string>()
  const pares: Array<{ id: string; apelido: string }> = []
  const entradas = Object.entries(apelidos).sort((a, b) => b[1].length - a[1].length)
  for (const [numero, id] of entradas) {
    if (!id || !numero || vistos.has(id)) continue
    vistos.add(id)
    pares.push({ id, apelido: `[${numero}]` })
  }
  return pares
}

function aplicarApelidosNoTexto(texto: string, pares: ReadonlyArray<{ id: string; apelido: string }>): string {
  let saida = texto
  for (const { id, apelido } of pares) {
    if (!saida.includes(id)) continue
    saida = saida.split(`[${id}]`).join(apelido)
    const re = new RegExp(`(?<![A-Za-z0-9_])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`, 'g')
    saida = saida.replace(re, apelido)
  }
  return saida
}

/** Tudo que volta ao LLM usa o apelido [n]. O id real fica só no servidor. */
function apelidarParaLlm(valor: unknown, pares: ReadonlyArray<{ id: string; apelido: string }>): unknown {
  if (typeof valor === 'string') return aplicarApelidosNoTexto(valor, pares)
  if (Array.isArray(valor)) return valor.map((item) => apelidarParaLlm(item, pares))
  if (valor && typeof valor === 'object') {
    const saida: Record<string, unknown> = {}
    for (const [chave, item] of Object.entries(valor as Record<string, unknown>)) {
      saida[chave] = apelidarParaLlm(item, pares)
    }
    return saida
  }
  return valor
}

function restaurarApelidos(valor: unknown, apelidos: Record<string, string>): unknown {
  if (typeof valor === 'string') {
    const colchete = valor.match(/^\[(\d+)\]$/)
    return colchete && apelidos[colchete[1]] ? apelidos[colchete[1]] : valor
  }
  if (Array.isArray(valor)) return valor.map((item) => restaurarApelidos(item, apelidos))
  if (valor && typeof valor === 'object') {
    const saida: Record<string, unknown> = {}
    for (const [chave, item] of Object.entries(valor as Record<string, unknown>)) {
      saida[chave] = restaurarApelidos(item, apelidos)
    }
    return saida
  }
  return valor
}

/** Contexto que de fato foi no prompt, com ids reais. O que o teto cortou não entra. */
export function contextoEnviado(jsonApelidado: string, apelidos: Record<string, string>): ChatContextPayload {
  try {
    const cru = JSON.parse(jsonApelidado) as unknown
    const restaurado = restaurarApelidos(cru, apelidos)
    if (!restaurado || typeof restaurado !== 'object' || Array.isArray(restaurado)) {
      return { raizes: [], entidades: [], relacoes: [], fontes: [] }
    }
    return restaurado as ChatContextPayload
  } catch {
    return { raizes: [], entidades: [], relacoes: [], fontes: [] }
  }
}

async function pedir(llm: LlmCompleter, etapa: EtapaLlm, user: string, pressaoCrime: boolean): Promise<unknown> {
  return pedirSistema(llm, systemDaEtapa(etapa, pressaoCrime), user, ROTEIRO_MAX_TOKENS)
}

async function pedirSistema(llm: LlmCompleter, system: string, user: string, maxTokens: number): Promise<unknown> {
  const bruto = await llm.complete(
    [{ role: 'system', content: system }, { role: 'user', content: user }],
    { temperature: 0.2, maxTokens },
  )
  return extrairJson(bruto)
}

function lerFatos(bruto: unknown, apelidos: Record<string, string>, conhecidos: ReadonlySet<string>): { personagens: Personagem[]; intermediarios: Personagem[]; fatos: Fato[]; lacunas: string[] } {
  const obj = comoObjeto(bruto)
  if (!obj) throw new Error('investigador_invalido')
  const lerPessoa = (item: Record<string, unknown>): Personagem => {
    const token = resolverToken(texto(item.id), apelidos, conhecidos)
    return {
      id: token.id,
      nome: texto(item.nome),
      funcao: funcaoNarrativa(item.funcao),
      elos: resolverLista(textos(item.elos), apelidos, conhecidos),
    }
  }
  const fatos = comoLista(obj.fatos).map((item) => {
    const token = resolverToken(texto(item.id), apelidos, conhecidos)
    return {
      id: token.id,
      apelido: token.apelido,
      fontes: resolverLista(textos(item.fontes), apelidos, conhecidos),
      periodo: texto(item.periodo),
      afirmacao: texto(item.afirmacao),
      origem: texto(item.origem) ? resolverToken(texto(item.origem), apelidos, conhecidos).id : undefined,
      destino: texto(item.destino) ? resolverToken(texto(item.destino), apelidos, conhecidos).id : undefined,
      tipo: texto(item.tipo) || undefined,
      direcao: texto(item.direcao) || undefined,
      estado: texto(item.estado) || undefined,
      resolvido: token.resolvido,
    } satisfies Fato
  }).filter((fato) => fato.id && fato.afirmacao)
  if (!fatos.length) throw new Error('investigador_sem_fatos')
  return {
    personagens: comoLista(obj.personagens).map(lerPessoa),
    intermediarios: comoLista(obj.intermediarios).map(lerPessoa),
    fatos,
    lacunas: textos(obj.lacunas),
  }
}

function lerAncora(item: Record<string, unknown>, apelidos: Record<string, string>, conhecidos: ReadonlySet<string>): Ancora {
  const elo = texto(item.elo_id)
  const fato = texto(item.fato_id)
  return {
    elo_id: elo ? resolverToken(elo, apelidos, conhecidos).id : undefined,
    fato_id: fato ? resolverToken(fato, apelidos, conhecidos).id : undefined,
    fontes: resolverLista(textos(item.fontes), apelidos, conhecidos),
  }
}

function lerHipoteses(bruto: unknown, apelidos: Record<string, string>, conhecidos: ReadonlySet<string>): Hipotese[] {
  const obj = comoObjeto(bruto)
  if (!obj) throw new Error('hipoteses_invalidas')
  const lista = comoLista(obj.hipoteses).map((item, indice) => ({
    id: texto(item.id) || `H${indice + 1}`,
    rotulo: texto(item.rotulo),
    enunciado: texto(item.enunciado),
    mecanismo: texto(item.mecanismo),
    ancoras: comoLista(item.ancoras).map((ancora) => lerAncora(ancora, apelidos, conhecidos)),
    previsao_verificavel: texto(item.previsao_verificavel),
    o_que_derrubaria: texto(item.o_que_derrubaria),
    confianca: item.confianca === 'alta' || item.confianca === 'media' || item.confianca === 'baixa' ? item.confianca : undefined,
    estado: 'aberta' as const,
  })).filter((hipotese) => hipotese.enunciado && hipotese.mecanismo && hipotese.previsao_verificavel && hipotese.o_que_derrubaria && hipotese.ancoras.length > 0)
  if (!lista.length) throw new Error('hipoteses_vazias')
  if (!lista.some((hipotese) => rotuloExplicito(hipotese.rotulo))) throw new Error('hipoteses_sem_rotulo')
  return lista
}

function lerCena(item: Record<string, unknown>, apelidos: Record<string, string>, conhecidos: ReadonlySet<string>, ordem: number): Cena | null {
  const bloco = blocoNarrativo(item.bloco)
  const fala = texto(item.fala)
  if (!bloco || !fala) return null
  const print = comoObjeto(item.print)
  return {
    ordem: typeof item.ordem === 'number' ? item.ordem : ordem,
    bloco,
    fala,
    gancho: texto(item.gancho) || undefined,
    escalada: texto(item.escalada) || undefined,
    revelacao: texto(item.revelacao) || undefined,
    cta: texto(item.cta) || undefined,
    personagens: resolverLista(textos(item.personagens), apelidos, conhecidos),
    fatos: resolverLista(textos(item.fatos), apelidos, conhecidos),
    fontes: resolverLista(textos(item.fontes), apelidos, conhecidos),
    print: print ? {
      fonte_id: resolverToken(texto(print.fonte_id), apelidos, conhecidos).id,
      recorte: texto(print.recorte) || undefined,
      veiculo: texto(print.veiculo) || undefined,
    } : undefined,
  }
}

function lerDiretor(bruto: unknown, apelidos: Record<string, string>, conhecidos: ReadonlySet<string>): Roteiro {
  const obj = comoObjeto(bruto)
  if (!obj) throw new Error('diretor_invalido')
  const cenas = comoLista(obj.cenas)
    .map((item, indice) => lerCena(item, apelidos, conhecidos, indice + 1))
    .filter((cena): cena is Cena => !!cena)
  const blocos = new Set(cenas.map((cena) => cena.bloco))
  if (!cenas.length || !blocos.has('gancho') || !blocos.has('virada') || !blocos.has('revelacao') || !blocos.has('cta')) {
    throw new Error('diretor_sem_arco')
  }
  if (!blocos.has('escalada') && !blocos.has('rede')) throw new Error('diretor_sem_escalada')
  const mapa = comoLista(obj.mapa_prints).map((item) => ({
    cena: typeof item.cena === 'number' ? item.cena : 0,
    fonte_id: resolverToken(texto(item.fonte_id), apelidos, conhecidos).id,
    porque: texto(item.porque),
    recorte: texto(item.recorte) || undefined,
    veiculo: texto(item.veiculo) || undefined,
  })).filter((item) => item.fonte_id && item.porque)
  return {
    tese: texto(obj.tese),
    gancho: texto(obj.gancho) || cenas.find((cena) => cena.bloco === 'gancho')?.fala || '',
    cenas,
    fala_limpa: '',
    mapa_prints: mapa,
  }
}

function lerVoz(bruto: unknown): string {
  const obj = comoObjeto(bruto)
  const fala = obj ? texto(obj.fala_limpa) : ''
  if (!fala) throw new Error('voz_vazia')
  return fala
}

function aplicarSubstituicoes(fala: string, bruto: unknown): string {
  const obj = comoObjeto(bruto)
  if (!obj) return fala
  const trocas = comoLista(obj.substituicoes)
  let saida = fala
  for (const troca of trocas) {
    const original = texto(troca.original)
    const corrigida = texto(troca.corrigida)
    if (!original || !saida.includes(original)) continue
    saida = saida.replace(original, corrigida)
  }
  return saida
}

function palavras(textoFala: string): number {
  return textoFala.split(/\s+/).filter(Boolean).length
}

export async function gerarRoteiro(pedido: PedidoNarrativa): Promise<ResultadoNarrativa> {
  const pergunta = pedido.pergunta.trim()
  if (!pergunta) return resultadoVazio(pergunta, 'pergunta_vazia')
  const limitado = boundContextJson(pedido.context, 'roteiro')
  const apelidado = apelidarRecorte(pedido.context, 'roteiro')
  if (!apelidado.json || apelidado.json === '{}' || apelidado.json === '0') {
    return resultadoVazio(pergunta, 'recorte_vazio')
  }
  const contexto = contextoEnviado(apelidado.json, apelidado.idPorNumero)
  const conhecidos = new Set<string>([
    ...(contexto.relacoes ?? []).map((rel) => rel.id).filter(Boolean),
    ...(contexto.fontes ?? []).map((fonte) => fonte.id).filter(Boolean),
    ...(contexto.raizes ?? []).map((raiz) => raiz.id).filter(Boolean),
    ...(contexto.entidades ?? []).map((entidade) => entidade.id).filter(Boolean),
  ])
  const etapas: string[] = []
  const base = resultadoVazio(pergunta, '')
  base.recorte_chars = apelidado.json.length
  base.motivo = undefined
  const pares = paresDeApelido(apelidado.idPorNumero)
  const pressao = !!pedido.pressaoCrime
  const paraLlm = (anterior: unknown) => mensagemUsuario(pergunta, apelidado.json, apelidarParaLlm(anterior, pares))
  try {
    const investigacao = await pedir(
      pedido.llm,
      'investigador',
      mensagemUsuario(pergunta, apelidado.json, undefined),
      pressao,
    )
    etapas.push('investigador')
    const lido = lerFatos(investigacao, apelidado.idPorNumero, conhecidos)
    base.personagens = lido.personagens
    base.intermediarios = lido.intermediarios
    base.fatos = lido.fatos
    base.lacunas = lido.lacunas

    const hipotesesBrutas = await pedir(
      pedido.llm,
      'hipoteses',
      paraLlm({ fatos: lido.fatos, lacunas: lido.lacunas }),
      pressao,
    )
    etapas.push('hipoteses')
    base.hipoteses = lerHipoteses(hipotesesBrutas, apelidado.idPorNumero, conhecidos)

    const diretorBruto = await pedir(
      pedido.llm,
      'diretor',
      paraLlm({ fatos: lido.fatos, hipoteses: base.hipoteses }),
      pressao,
    )
    etapas.push('diretor')
    base.roteiro = lerDiretor(diretorBruto, apelidado.idPorNumero, conhecidos)

    const vozBruta = await pedir(
      pedido.llm,
      'voz',
      paraLlm(base.roteiro),
      pressao,
    )
    etapas.push('voz')
    base.fala_limpa = lerVoz(vozBruta)
    base.roteiro.fala_limpa = base.fala_limpa
    base.roteiro.palavras = palavras(base.fala_limpa)
  } catch (error) {
    base.etapas = etapas
    base.motivo = error instanceof Error ? error.message : 'etapa_invalida'
    base.ok = false
    return base
  }

  let verificacao = verificarNarrativa({
    texto: base.fala_limpa,
    contexto,
    apelidos: apelidado.idPorNumero,
  })
  const teto = pedido.maxCorrecoes ?? 1
  let correcoes = 0
  if (!verificacao.aprovado && teto > 0) {
    const passagens = verificacao.erros.map((frase) => ({
      frase: frase.frase,
      motivos: frase.motivos,
    }))
    try {
      const correcao = await pedir(
        pedido.llm,
        'correcao',
        [
          mensagemUsuario(pergunta, apelidado.json, apelidarParaLlm({ fala_limpa: base.fala_limpa }, pares)),
          `PASSAGENS:\n${JSON.stringify(passagens)}`,
          `FALA_ATUAL:\n${base.fala_limpa}`,
        ].join('\n\n'),
      )
      correcoes = 1
      etapas.push('correcao')
      base.fala_limpa = aplicarSubstituicoes(base.fala_limpa, correcao)
      base.roteiro.fala_limpa = base.fala_limpa
      base.roteiro.palavras = palavras(base.fala_limpa)
      verificacao = verificarNarrativa({
        texto: base.fala_limpa,
        contexto,
        apelidos: apelidado.idPorNumero,
      })
    } catch (error) {
      base.motivo = error instanceof Error ? error.message : 'correcao_invalida'
    }
  }
  base.verificacao = verificacao
  base.correcoes = correcoes
  base.etapas = etapas
  base.ok = verificacao.aprovado
  if (!verificacao.aprovado && !base.motivo) base.motivo = 'verificador_reprovou'
  // O limite do modo entra na medição mesmo quando o apelido cabe inteiro.
  if (limitado.length && base.recorte_chars > limitado.length) base.recorte_chars = limitado.length
  return base
}

/**
 * Chat avançado, não o roteiro. Duas chamadas (investigação com hipóteses, depois a voz)
 * e no máximo uma correção da passagem, se `cabeCorrecao` deixar.
 * O recorte é o do modo avancado (60 mil). O verificador é o mesmo por elo.
 */
export async function gerarRespostaChat(pedido: PedidoNarrativa): Promise<ResultadoNarrativa> {
  const pergunta = pedido.pergunta.trim()
  if (!pergunta) return resultadoVazio(pergunta, 'pergunta_vazia')
  const limitado = boundContextJson(pedido.context, 'avancado')
  const apelidado = apelidarRecorte(pedido.context, 'avancado')
  if (!apelidado.json || apelidado.json === '{}' || apelidado.json === '0') {
    return resultadoVazio(pergunta, 'recorte_vazio')
  }
  const contexto = contextoEnviado(apelidado.json, apelidado.idPorNumero)
  const conhecidos = new Set<string>([
    ...(contexto.relacoes ?? []).map((rel) => rel.id).filter(Boolean),
    ...(contexto.fontes ?? []).map((fonte) => fonte.id).filter(Boolean),
    ...(contexto.raizes ?? []).map((raiz) => raiz.id).filter(Boolean),
    ...(contexto.entidades ?? []).map((entidade) => entidade.id).filter(Boolean),
  ])
  const etapas: string[] = []
  const base = resultadoVazio(pergunta, '')
  base.recorte_chars = apelidado.json.length
  base.motivo = undefined
  const pares = paresDeApelido(apelidado.idPorNumero)
  const pressao = !!pedido.pressaoCrime
  const paraLlm = (anterior: unknown) => mensagemUsuario(pergunta, apelidado.json, apelidarParaLlm(anterior, pares))
  const tetoTokens = AVANCADO_NARRATIVO_MAX_TOKENS
  try {
    const investigacao = await pedirSistema(
      pedido.llm,
      systemChat('investigacao', pressao),
      mensagemUsuario(pergunta, apelidado.json, undefined),
      tetoTokens,
    )
    etapas.push('investigacao')
    const lido = lerFatos(investigacao, apelidado.idPorNumero, conhecidos)
    base.personagens = lido.personagens
    base.intermediarios = lido.intermediarios
    base.fatos = lido.fatos
    base.lacunas = lido.lacunas
    try {
      base.hipoteses = lerHipoteses(investigacao, apelidado.idPorNumero, conhecidos)
    } catch {
      base.hipoteses = []
    }

    const vozBruta = await pedirSistema(
      pedido.llm,
      systemChat('voz', pressao),
      paraLlm({ fatos: lido.fatos, hipoteses: base.hipoteses, lacunas: lido.lacunas }),
      tetoTokens,
    )
    etapas.push('voz')
    base.fala_limpa = lerVoz(vozBruta)
    base.roteiro.fala_limpa = base.fala_limpa
    base.roteiro.palavras = palavras(base.fala_limpa)
    base.roteiro.tese = base.hipoteses[0]?.enunciado || ''
  } catch (error) {
    base.etapas = etapas
    base.motivo = error instanceof Error ? error.message : 'etapa_invalida'
    base.ok = false
    return base
  }

  let verificacao = verificarNarrativa({
    texto: base.fala_limpa,
    contexto,
    apelidos: apelidado.idPorNumero,
  })
  const teto = pedido.maxCorrecoes ?? 1
  const cabe = pedido.cabeCorrecao ? pedido.cabeCorrecao() : true
  let correcoes = 0
  if (!verificacao.aprovado && teto > 0 && base.fala_limpa && cabe) {
    const passagens = verificacao.erros.map((frase) => ({
      frase: frase.frase,
      motivos: frase.motivos,
    }))
    try {
      const correcao = await pedirSistema(
        pedido.llm,
        systemDaEtapa('correcao', pressao),
        [
          mensagemUsuario(pergunta, apelidado.json, apelidarParaLlm({ fala_limpa: base.fala_limpa }, pares)),
          `PASSAGENS:\n${JSON.stringify(passagens)}`,
          `FALA_ATUAL:\n${base.fala_limpa}`,
        ].join('\n\n'),
        tetoTokens,
      )
      correcoes = 1
      etapas.push('correcao')
      base.fala_limpa = aplicarSubstituicoes(base.fala_limpa, correcao)
      base.roteiro.fala_limpa = base.fala_limpa
      base.roteiro.palavras = palavras(base.fala_limpa)
      verificacao = verificarNarrativa({
        texto: base.fala_limpa,
        contexto,
        apelidos: apelidado.idPorNumero,
      })
    } catch (error) {
      base.motivo = error instanceof Error ? error.message : 'correcao_invalida'
    }
  }
  base.verificacao = verificacao
  base.correcoes = correcoes
  base.etapas = etapas
  base.ok = verificacao.aprovado
  if (!verificacao.aprovado && !base.motivo) base.motivo = 'verificador_reprovou'
  if (limitado.length && base.recorte_chars > limitado.length) base.recorte_chars = limitado.length
  return base
}
