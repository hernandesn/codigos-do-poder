// Regra de ausência (nunca documentado, sem afirmar inexistência), recorte Brasil (SOE30–32)
// e fallback de busca web atrás de flag desligada por padrão.
// Compatível com `deno test` e com o runner Node (chat_core_node_test.mjs).
import {
  assessInferenceKey,
  capBasicWords,
  CHAT_MAX_WORDS,
  corrigirConcordancia,
  nomesProprios,
  sanitizarAusentes,
  buildSystemPrompt,
  type ChatContextPayload,
  type ChatBloco,
  type ChatDb,
  type ChatFinal,
  type ChatSseEvent,
  createFetchWebSearch,
  ehConclusaoDeAusencia,
  EXTERNA_NAO_VERIFICADA,
  fallbackSemLigacao,
  fraseInexistencia,
  isWebFallbackEnabled,
  modelRequestBody,
  ordenarRecortePorPergunta,
  perguntaEstrutural,
  recuperarContexto,
  prepareChat,
  runChat,
  sanitizeAnswer,
  saoAliasPublicos,
  streamPrepared,
  type WebSearchClient,
} from './chat_core.ts'
import { assertBloco, assertFinal } from './contrato_ux3a_test.ts'
import { createMemoryDb, type MemoryChatDb } from './memory_db.ts'



import { comLegado } from './chat_env_fixture.ts'

function testLegado(name: string, fn: () => void | Promise<void>): void {
  Deno.test(name, () => comLegado(fn))
}

const USER = '11111111-1111-4111-8111-111111111111'
const CLOCK = () => new Date('2026-11-19T12:00:00-03:00')
const PERGUNTA_SOROS_BRASIL = 'Qual a relação de Soros com o Brasil?'
const FALE_SOROS_BRASIL = 'Fale sobre a relação de soros com o Brasil'

const FIXTURE_R2 = JSON.parse(await Deno.readTextFile(
  new URL('../chat/fixtures/ctx_r2.json', import.meta.url),
)) as Record<string, ChatContextPayload>

const FIXTURE_SOROS_FINANCEIRO = JSON.parse(await Deno.readTextFile(
  new URL('../chat/fixtures/ctx_soros_selecao.json', import.meta.url),
)) as Record<string, ChatContextPayload>

const FIXTURE_HOTFIX1 = JSON.parse(await Deno.readTextFile(
  new URL('../chat/fixtures/ctx_hotfix1.json', import.meta.url),
)) as Record<string, ChatContextPayload>

function assertFinalValido(final: ChatFinal): void {
  assert(typeof final.conversa_id === 'string' && final.conversa_id.length > 0, 'final.conversa_id')
  assert(Array.isArray(final.blocos) && final.blocos.length > 0, 'final.blocos')
  for (const bloco of final.blocos) assertBloco(bloco)
  assert(final.blocos.some((b) => b.tipo === 'documentado'), 'ao menos um bloco documentado')
  assert(Array.isArray(final.entidades), 'final.entidades')
  assert(Array.isArray(final.fontes), 'final.fontes')
  assert(final.fontes_detalhe && typeof final.fontes_detalhe === 'object', 'fontes_detalhe')
  for (const id of final.fontes) {
    const detalhe = final.fontes_detalhe[id]
    assert(detalhe && typeof detalhe.titulo === 'string', `detalhe ${id}`)
  }
  assert(Array.isArray(final.avisos), 'final.avisos')
  assert(typeof final.custo_real === 'number' && final.custo_real >= 0, 'final.custo_real')
  assert(typeof final.gratis_restantes === 'number', 'final.gratis_restantes')
  assert(typeof final.saldo_pago === 'number', 'final.saldo_pago')
}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

function eq(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) {
    throw new Error(`${message}\n actual=${JSON.stringify(actual)}\n expected=${JSON.stringify(expected)}`)
  }
}

function vazio(): ChatContextPayload {
  return { raizes: [], entidades: [], relacoes: [], fontes: [] }
}

function chave(ids: readonly string[], query: string | null): string {
  return `${ids.join(',')}|${query ?? ''}`
}

function acceptedKey() {
  return assessInferenceKey({
    data: { limit: 3, limit_reset: 'daily', limit_remaining: 2.5, include_byok_in_limit: false },
  })
}

function memoryFrom(map: Record<string, ChatContextPayload>): { store: MemoryChatDb; calls: string[] } {
  const calls: string[] = []
  const store = createMemoryDb({ clock: CLOCK })
  store.chatContext = async (ids, query) => {
    const k = chave(ids, query)
    calls.push(k)
    const hit = map[k] ?? (ids.length === 0 && (query ?? '').includes('soros') ? map['|soros'] : undefined)
    return hit ? JSON.parse(JSON.stringify(hit)) as ChatContextPayload : vazio()
  }
  return { store, calls }
}

function finalOf(events: ChatSseEvent[]): ChatFinal {
  const event = events.find((item) => item.event === 'final')
  assert(event && event.event === 'final', `sem final: ${events.map((item) => item.event).join(',')}`)
  return event.data
}

function relacoesNoPrompt(prepared: Extract<Awaited<ReturnType<typeof prepareChat>>, { ok: true }>): string[] {
  const messages = prepared.requestBody.messages as Array<{ content: string }>
  const texto = messages[0].content
  const json = texto.slice(texto.lastIndexOf('\n') + 1)
  const parsed = JSON.parse(json) as { relacoes?: Array<{ id?: string }> }
  return (parsed.relacoes ?? []).map((rel) => {
    const numero = String(rel.id ?? '').replace(/\D/g, '')
    return prepared.apelidos[numero] || String(rel.id ?? '')
  })
}

function entidadesNoPrompt(prepared: Extract<Awaited<ReturnType<typeof prepareChat>>, { ok: true }>): string[] {
  const messages = prepared.requestBody.messages as Array<{ content: string }>
  const texto = messages[0].content
  const json = texto.slice(texto.lastIndexOf('\n') + 1)
  const parsed = JSON.parse(json) as { entidades?: Array<{ id?: string }> }
  return (parsed.entidades ?? []).map((ent) => {
    const numero = String(ent.id ?? '').replace(/\D/g, '')
    return prepared.apelidos[numero] || String(ent.id ?? '')
  })
}

function fontesNoPrompt(prepared: Extract<Awaited<ReturnType<typeof prepareChat>>, { ok: true }>): string[] {
  const messages = prepared.requestBody.messages as Array<{ content: string }>
  const texto = messages[0].content
  const json = texto.slice(texto.lastIndexOf('\n') + 1)
  const parsed = JSON.parse(json) as { fontes?: Array<{ id?: string }> }
  return (parsed.fontes ?? []).map((f) => {
    const numero = String(f.id ?? '').replace(/\D/g, '')
    return prepared.apelidos[numero] || String(f.id ?? '')
  })
}

testLegado('1 conclusão de ausência nunca sai como bloco documentado', async () => {
  const ctx = FIXTURE_SOROS_FINANCEIRO['|soros']
  const entradas = [
    'Lula não está na base do atlas.',
    'A base ainda não cobre a relação de Soros com o Brasil.',
    'O atlas não documenta ligação direta entre Soros e o Brasil.',
    'Não há registro na base sobre atuação direta nesse ponto.',
  ]
  for (const texto of entradas) {
    assert(ehConclusaoDeAusencia(texto), `deveria detectar conclusão de ausência: ${texto}`)
    const { answer } = sanitizeAnswer({
      blocos: [{
        tipo: 'documentado',
        texto,
        entidades: ['soros'],
        relacoes: ['SOE01'],
        fontes: ['SO05'],
      }],
      sem_base: false,
    }, ctx)
    assert(answer.blocos.length === 1, `bloco preservado para: ${texto}`)
    assert(answer.blocos[0].tipo !== 'documentado', `não pode ser documentado: ${texto}`)
    eq(answer.blocos[0].tipo, 'inferencia', `convertido para inferencia: ${texto}`)
    assertBloco(answer.blocos[0])
  }

  // avisoAusente empurrado pelo pós-processamento (ex.: Lula ausente em Soros/Lula) também não sai como documentado.
  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  const { events } = await runChat({
    userId: USER,
    body: {
      mensagem: 'qual a ligação de Soros e Lula? pq Soros comemorou a vitória de Lula?',
      contexto: { entidades: [] },
      modelo: 'basico',
    },
    db: store,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    openrouter: {
      async *stream() {
        yield {
          delta: JSON.stringify({
            blocos: [{
              tipo: 'documentado',
              texto: 'George Soros fundou a Open Society Foundations e a Soros Fund Management.',
              entidades: ['soros', 'george_soros', 'osf', 'sfm'],
              relacoes: ['SOE01', 'SOE02', 'SOE03'],
              fontes: ['SO05', 'SO07'],
            }],
            sem_base: false,
            em_aberto: null,
          }),
        }
        yield { usage: { prompt_tokens: 20, completion_tokens: 20, cost: 0.0001 } }
      },
    },
  })
  const final = finalOf(events)
  assertFinal(final)
  const blocoAusente = final.blocos.find((b) => b.texto.includes('Lula não está na base do atlas.'))
  assert(blocoAusente, 'bloco de ausente presente')
  assert(blocoAusente.texto.includes('O que a base não prova:'), 'avisoAusente fica marcado como lacuna no corpo')
  assert(blocoAusente.texto.indexOf('O que a base não prova:') < blocoAusente.texto.indexOf('Lula não está na base do atlas.'), 'ausência depois do marcador')

  // fallbackSemLigacao também não rotula a frase de lacuna como documentado.
  const doisTemas: ChatContextPayload = {
    raizes: [{ id: 'a', nome: 'Tema A' }, { id: 'b', nome: 'Tema B' }],
    entidades: [{ id: 'a', nome: 'Tema A' }, { id: 'b', nome: 'Tema B' }],
    relacoes: [
      { id: 'r1', origem: 'a', destino: 'a', afirmacao: 'Fato A documentado.', fontes: ['f1'] },
      { id: 'r2', origem: 'b', destino: 'b', afirmacao: 'Fato B documentado.', fontes: ['f2'] },
    ],
    fontes: [{ id: 'f1', titulo: 'Fonte 1' }, { id: 'f2', titulo: 'Fonte 2' }],
  }
  const fb = fallbackSemLigacao(doisTemas)
  assert(fb, 'fallback gerado')
  const blocoLacuna = fb.blocos.find((b) => b.texto.includes('não documenta ligação direta'))
  assert(blocoLacuna && blocoLacuna.tipo !== 'documentado', 'lacuna do fallback não é documentado')
})

testLegado('2a pergunta Soros com o Brasil conserva Fundo Brasil, SOE30–32, SOE48 e SO09/SO10 quando a base tem', async () => {
  for (const pergunta of [PERGUNTA_SOROS_BRASIL, FALE_SOROS_BRASIL]) {
    const { store } = memoryFrom(FIXTURE_R2)
    const prepared = await prepareChat({
      userId: USER,
      body: { mensagem: pergunta, contexto: { entidades: [] }, modelo: 'basico' },
      db: store,
      clock: CLOCK,
      inferenceKey: acceptedKey(),
    })
    assert(prepared.ok, `prepare falhou em ${pergunta}`)
    const rels = relacoesNoPrompt(prepared)
    const ents = entidadesNoPrompt(prepared)
    const fontes = fontesNoPrompt(prepared)
    for (const relId of ['SOE30', 'SOE31', 'SOE32', 'SOE48']) {
      assert(rels.includes(relId), `${pergunta}: faltou relação ${relId} em ${rels.join(',')}`)
    }
    for (const entId of ['fundobrasil', 'osi_fundo_br', 'osf_latam_2025', 'caso_op17', 'caso_op18', 'pedro_abramovay']) {
      assert(ents.includes(entId), `${pergunta}: faltou entidade ${entId} em ${ents.join(',')}`)
    }
    for (const fId of ['SO09', 'SO10']) {
      assert(fontes.includes(fId), `${pergunta}: faltou fonte ${fId} em ${fontes.join(',')}`)
    }
  }

  // Também quando SOE30–32 já vêm misturadas num mesmo contexto com o núcleo financeiro:
  const misto: ChatContextPayload = {
    raizes: [...FIXTURE_R2['|soros'].raizes],
    entidades: [
      ...FIXTURE_R2['|soros'].entidades,
      ...FIXTURE_R2['|open society foundations brasil'].entidades.filter(
        (e) => !FIXTURE_R2['|soros'].entidades.some((s) => s.id === e.id),
      ),
    ],
    relacoes: [
      ...FIXTURE_R2['|soros'].relacoes,
      ...FIXTURE_R2['|open society foundations brasil'].relacoes.filter(
        (r) => !FIXTURE_R2['|soros'].relacoes.some((s) => s.id === r.id),
      ),
    ],
    fontes: [
      ...FIXTURE_R2['|soros'].fontes,
      ...FIXTURE_R2['|open society foundations brasil'].fontes.filter(
        (f) => !FIXTURE_R2['|soros'].fontes.some((s) => s.id === f.id),
      ),
    ],
  }
  const ordenado = ordenarRecortePorPergunta(misto, PERGUNTA_SOROS_BRASIL, ['soros'])
  const topo = ordenado.relacoes.slice(0, 12).map((r) => r.id)
  for (const relId of ['SOE30', 'SOE31', 'SOE32', 'SOE48']) {
    assert(topo.includes(relId), `ordenação conservou ${relId} no topo: ${topo.join(',')}`)
  }
})

testLegado('2b recorte só financeiro de Soros nunca afirma que não há vínculo ou que circula sem lastro', async () => {
  assert(fraseInexistencia('Tudo indica que não há vínculo entre George Soros e o Brasil.'), 'detecta não há vínculo')
  assert(fraseInexistencia('A associação entre Soros e o Brasil circula sem lastro.'), 'detecta circula sem lastro')
  assert(fraseInexistencia('Os documentos provam a inexistência de vínculo com o Brasil.'), 'detecta inexistência de vínculo')

  // Simula exatamente a resposta ruim do v21 ao vivo (citando só SO05, SO07, SO17, SO18 para afirmar inexistência):
  const respostaRuimV21 = JSON.stringify({
    blocos: [
      {
        tipo: 'documentado',
        texto: 'Tudo indica que não há vínculo entre George Soros e o Brasil, e essa associação circula sem lastro. George Soros é o fundador identificado da Soros Fund Management e da Open Society Foundations.',
        entidades: ['soros', 'george_soros', 'sfm', 'osf'],
        relacoes: ['SOE01', 'SOE02', 'SOE03'],
        fontes: ['SO05', 'SO07'],
      },
      {
        tipo: 'documentado',
        texto: 'O que liga tudo: a trajetória documentada concentra-se no Quantum Fund criado em 1973 e na atuação com Nils Taube. Não existe relação com o Brasil e a narrativa circula sem lastro documental.',
        entidades: ['george_soros', 'quantum_fund_nv', 'nils_taube'],
        relacoes: ['SOE35', 'SOE37'],
        fontes: ['SO17', 'SO18'],
      },
    ],
    sem_base: false,
    em_aberto: null,
  })

  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  const { events } = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
    db: store,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    openrouter: {
      async *stream() {
        yield { delta: respostaRuimV21 }
        yield { usage: { prompt_tokens: 30, completion_tokens: 40, cost: 0.0002 } }
      },
    },
  })
  const final = finalOf(events)
  assertFinalValido(final)
  const textoTodo = final.blocos.map((b) => b.texto).join('\n')
  assert(!/n[aã]o\s+h[aá]\s+v[ií]nculo/i.test(textoTodo), `afirmou não há vínculo: ${textoTodo}`)
  assert(!/n[aã]o\s+existe\s+rela[cç][aã]o/i.test(textoTodo), `afirmou não existe relação: ${textoTodo}`)
  assert(!/circula(?:m)?\s+sem\s+lastro/i.test(textoTodo), `afirmou circula sem lastro: ${textoTodo}`)
  assert(!/sem\s+lastro/i.test(textoTodo), `afirmou sem lastro: ${textoTodo}`)
  assert(!/base ainda n[aã]o cobre/i.test(textoTodo), `não injeta recusa seca enlatada: ${textoTodo}`)
  assert(textoTodo.includes('Soros Fund Management') || textoTodo.includes('Open Society'), 'preservou o que a base tem sobre Soros')
})

testLegado('3 flag web off: nenhum fetch de busca; resposta usa o mais próximo da base sem recusa seca', async () => {
  Deno.env.delete('CHAT_WEB_FALLBACK')
  eq(isWebFallbackEnabled(), false, 'padrão desligado')
  eq(isWebFallbackEnabled('0'), false, '0 desligado')
  eq(isWebFallbackEnabled('false'), false, 'false desligado')

  let chamadasWeb = 0
  const mockWeb: WebSearchClient = {
    async search() {
      chamadasWeb += 1
      return [{ titulo: 'Nunca chamado', url: 'https://example.org/nunca' }]
    },
  }

  // Mesmo se o modelo devolver apenas sentenças de inexistência sobre Soros no Brasil:
  const soInexistencia = JSON.stringify({
    blocos: [{
      tipo: 'documentado',
      texto: 'Não há vínculo entre George Soros e o Brasil. A associação circula sem lastro.',
      entidades: ['soros', 'george_soros'],
      relacoes: ['SOE01', 'SOE02', 'SOE35', 'SOE37'],
      fontes: ['SO05', 'SO07', 'SO17', 'SO18'],
    }],
    sem_base: false,
    em_aberto: null,
  })

  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  const { events } = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
    db: store,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: false,
    webSearch: mockWeb,
    openrouter: {
      async *stream() {
        yield { delta: soInexistencia }
        yield { usage: { prompt_tokens: 25, completion_tokens: 25, cost: 0.0002 } }
      },
    },
  })

  eq(chamadasWeb, 0, 'flag off não chama busca web')
  const final = finalOf(events)
  assertFinalValido(final)
  const docs = final.blocos.filter((b) => b.tipo === 'documentado')
  assert(docs.length >= 1, 'complementa com o que a base tem em bloco documentado')
  const textoTodo = final.blocos.map((b) => b.texto).join('\n')
  assert(!/base ainda n[aã]o cobre/i.test(textoTodo), `sem recusa seca enlatada: ${textoTodo}`)
  assert(!/n[aã]o\s+h[aá]\s+v[ií]nculo|circula\s+sem\s+lastro/i.test(textoTodo), 'sem veredito de inexistência')
})

testLegado('4 flag web on + mock de busca: fontes externas citadas e marcadas; sem promover a documentado da base', async () => {
  eq(isWebFallbackEnabled('1'), true, '1 ligado')
  eq(isWebFallbackEnabled('true'), true, 'true ligado')
  eq(isWebFallbackEnabled(true), true, 'boolean true ligado')

  // Contrato de preço do completion continua intocado: max_price.request === 0 e sem plugins.
  const prompt = buildSystemPrompt('basico', FIXTURE_SOROS_FINANCEIRO['|soros'])
  const reqBody = modelRequestBody('basico', prompt, PERGUNTA_SOROS_BRASIL)
  const provider = reqBody.provider as { max_price?: { request?: number } }
  eq(provider?.max_price?.request, 0, 'max_price.request continua 0')
  assert(!('plugins' in reqBody) && !('tools' in reqBody), 'sem plugins ou tools no completion body')

  // Testa também o cliente HTTP separado createFetchWebSearch com mock local de fetchImpl (sem rede real):
  let fetchUrl = ''
  const braveClient = createFetchWebSearch({
    provider: 'brave',
    apiKey: 'mock-local-key',
    fetchImpl: async (url) => {
      fetchUrl = String(url)
      return new Response(JSON.stringify({
        web: {
          results: [
            {
              title: 'Nova estratégia latino-americana com foco no Brasil',
              url: 'https://www.opensocietyfoundations.org/newsroom/latin-america-strategy',
              description: 'Estratégia de oito anos da Open Society no Brasil.',
              profile: { name: 'Open Society Foundations' },
            },
            {
              title: 'Demonstrações financeiras do Fundo Brasil',
              url: 'https://www.fundobrasil.org.br/balanco-2022.pdf',
              description: 'Rubrica Open Society Institute nas receitas internacionais.',
              profile: { name: 'Fundo Brasil de Direitos Humanos' },
            },
          ],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  })

  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  const { events } = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
    db: store,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: true,
    webSearch: braveClient,
    openrouter: {
      async *stream() {
        yield {
          delta: JSON.stringify({
            blocos: [{
              tipo: 'documentado',
              texto: 'George Soros fundou a Soros Fund Management e a Open Society Foundations.',
              entidades: ['soros', 'george_soros', 'sfm', 'osf'],
              relacoes: ['SOE01', 'SOE02', 'SOE03'],
              fontes: ['SO05', 'SO07'],
            }],
            sem_base: false,
            em_aberto: null,
          }),
        }
        yield { usage: { prompt_tokens: 25, completion_tokens: 25, cost: 0.0002 } }
      },
    },
  })

  assert(fetchUrl.includes('api.search.brave.com'), `chamou HTTP separado de busca: ${fetchUrl}`)
  const final = finalOf(events)
  assertFinal(final)

  // A busca externa entra na lacuna do único bloco, marcada como não verificada, e não vira fato da base.
  const docs = final.blocos.filter((b) => b.tipo === 'documentado')
  eq(docs.length, 1, 'um bloco narrativo')
  const doc = docs[0]
  assert(!doc.fontes.some((id) => id.startsWith('ext_')), `fonte externa não entra nos metadados do fato: ${doc.fontes.join(',')}`)
  const paragrafosFato = doc.texto.split(/\n\s*\n/).filter((p) => !p.includes('O que a base não prova:') && !p.startsWith('Fontes:'))
  const fato = paragrafosFato.join('\n')
  assert(!fato.includes('https://www.opensocietyfoundations.org/newsroom/latin-america-strategy'), `URL externa não é fato da base: ${fato}`)
  assert(doc.texto.includes(EXTERNA_NAO_VERIFICADA), 'marca de fonte externa no corpo')
  assert(doc.texto.includes('https://www.opensocietyfoundations.org/newsroom/latin-america-strategy'), 'cita URL externa 1')
  assert(doc.texto.includes('https://www.fundobrasil.org.br/balanco-2022.pdf'), 'cita URL externa 2')
  assert(doc.texto.includes('Open Society Foundations'), 'cita editor 1')
  assert(doc.texto.includes('Fundo Brasil de Direitos Humanos'), 'cita editor 2')

  // Fontes externas registradas em fontes_detalhe com a marca de não verificada na base.
  assert(final.fontes.includes('ext_1') && final.fontes.includes('ext_2'), `fontes externas listadas: ${final.fontes.join(',')}`)
  assert(final.fontes_detalhe.ext_1.titulo.includes(EXTERNA_NAO_VERIFICADA), 'detalhe ext_1 marcado')
  eq(final.fontes_detalhe.ext_1.url, 'https://www.opensocietyfoundations.org/newsroom/latin-america-strategy', 'URL ext_1')
  eq(final.fontes_detalhe.ext_1.localizador, EXTERNA_NAO_VERIFICADA, 'localizador ext_1 marcado')
})

testLegado('5 flag web on + busca falha: degradação segura sem inventar fato nem fonte', async () => {
  let tentativasWeb = 0
  const failingWeb: WebSearchClient = {
    async search() {
      tentativasWeb += 1
      throw new Error('timeout_provedor_busca')
    },
  }

  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  const { events } = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
    db: store,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: true,
    webSearch: failingWeb,
    openrouter: {
      async *stream() {
        yield {
          delta: JSON.stringify({
            blocos: [{
              tipo: 'documentado',
              texto: 'George Soros fundou a Soros Fund Management e a Open Society Foundations.',
              entidades: ['soros', 'george_soros', 'sfm', 'osf'],
              relacoes: ['SOE01', 'SOE02', 'SOE03'],
              fontes: ['SO05', 'SO07'],
            }],
            sem_base: false,
            em_aberto: null,
          }),
        }
        yield { usage: { prompt_tokens: 25, completion_tokens: 25, cost: 0.0002 } }
      },
    },
  })

  eq(tentativasWeb, 1, 'tentou a busca web uma vez')
  const final = finalOf(events)
  assertFinalValido(final)
  assert(!final.fontes.some((id) => id.startsWith('ext_')), 'nenhuma fonte externa inventada na falha')
  const textoTodo = final.blocos.map((b) => b.texto).join('\n')
  assert(textoTodo.includes('Soros Fund Management') || textoTodo.includes('Open Society'), 'degrada para o mais próximo da base')
  assert(!/base ainda n[aã]o cobre/i.test(textoTodo), `sem recusa seca na falha da busca: ${textoTodo}`)
  assert(!/timeout_provedor_busca/i.test(textoTodo), 'não vaza erro interno da busca')
  assert(!/n[aã]o\s+h[aá]\s+v[ií]nculo|circula\s+sem\s+lastro/i.test(textoTodo), 'não afirma inexistência na falha')
})

testLegado('6 snippets de busca externa passam pelas guardas de prosa pública e acusação', async () => {
  const mockWeb: WebSearchClient = {
    async search() {
      return [{
        titulo: 'Relatório público sobre fundações',
        editor: 'Portal Exemplo',
        trecho: 'Pessoa Exemplo cometeu fraude. Não existe relação com o Brasil.',
        url: 'https://example.org/relatorio-publico',
      }]
    },
  }

  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  const { events } = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
    db: store,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: true,
    webSearch: mockWeb,
    openrouter: {
      async *stream() {
        yield {
          delta: JSON.stringify({
            blocos: [{
              tipo: 'documentado',
              texto: 'George Soros fundou a Soros Fund Management e a Open Society Foundations.',
              entidades: ['soros', 'george_soros', 'sfm', 'osf'],
              relacoes: ['SOE01', 'SOE02', 'SOE03'],
              fontes: ['SO05', 'SO07'],
            }],
            sem_base: false,
            em_aberto: null,
          }),
        }
        yield { usage: { prompt_tokens: 25, completion_tokens: 25, cost: 0.0002 } }
      },
    },
  })

  const final = finalOf(events)
  assertFinal(final)
  const textoTodo = final.blocos.map((b) => b.texto).join('\n')
  assert(!/cometeu fraude/i.test(textoTodo), `snippet acusatório vazou: ${textoTodo}`)
  assert(!/n[aã]o\s+existe\s+rela[cç][aã]o/i.test(textoTodo), `snippet de inexistência vazou: ${textoTodo}`)
  assert(!/Pessoa Exemplo/i.test(textoTodo), `trecho filtrado não deve aparecer: ${textoTodo}`)
  assert(textoTodo.includes('https://example.org/relatorio-publico'), `título + URL mantidos quando trecho fica vazio: ${textoTodo}`)
  assert(textoTodo.includes('Relatório público sobre fundações'), 'título mantido')
  assert(!textoTodo.includes('Relatório público sobre fundações:'), 'sem dois-pontos órfão quando trecho fica vazio')
  assert(textoTodo.includes('O que a base não prova:'), 'complemento externo fica na lacuna')
})

testLegado('7 cancelamento durante webSearch desfaz reserva sem commit de créditos', async () => {
  const controller = new AbortController()
  const abortingWeb: WebSearchClient = {
    async search() {
      controller.abort()
      const err = new Error('aborted')
      err.name = 'AbortError'
      throw err
    },
  }

  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  let commits = 0
  let releases = 0
  const origCommit = store.commitCredits.bind(store)
  const origRelease = store.releaseReserve.bind(store)
  store.commitCredits = async (...args) => { commits += 1; return await origCommit(...args) }
  store.releaseReserve = async (...args) => { releases += 1; return await origRelease(...args) }

  const { events } = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
    db: store,
    clock: CLOCK,
    signal: controller.signal,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: true,
    webSearch: abortingWeb,
    openrouter: {
      async *stream() {
        yield {
          delta: JSON.stringify({
            blocos: [{
              tipo: 'documentado',
              texto: 'George Soros fundou a Soros Fund Management e a Open Society Foundations.',
              entidades: ['soros', 'george_soros', 'sfm', 'osf'],
              relacoes: ['SOE01', 'SOE02', 'SOE03'],
              fontes: ['SO05', 'SO07'],
            }],
            sem_base: false,
            em_aberto: null,
          }),
        }
        yield { usage: { prompt_tokens: 25, completion_tokens: 25, cost: 0.0002 } }
      },
    },
  })

  eq(commits, 0, 'aborto durante webSearch não pode commitar créditos')
  eq(releases, 1, 'aborto durante webSearch deve liberar a reserva uma vez')
  const erro = events.find((ev) => ev.event === 'error')
  assert(erro && erro.event === 'error', `deve emitir evento error: ${events.map((e) => e.event).join(',')}`)
  eq(erro.data.code, 'abortado', 'código de erro deve ser abortado')
  assert(!events.some((ev) => ev.event === 'final'), 'não deve emitir final após aborto')
})

testLegado('8 citação entre aspas com frase interna de inexistência sai intacta', () => {
  const ctx = FIXTURE_SOROS_FINANCEIRO['|soros']
  const entrada = 'O relatório registra: "A atuação foi revisada. Não existe relação entre os temas." O grupo publicou o relatório.'
  const { answer } = sanitizeAnswer({
    blocos: [{
      tipo: 'documentado',
      texto: entrada,
      entidades: ['soros', 'george_soros'],
      relacoes: ['SOE01'],
      fontes: ['SO05'],
    }],
    sem_base: false,
  }, ctx)
  eq(answer.blocos.length, 1, 'bloco com citação preservado')
  eq(answer.blocos[0].texto, entrada, 'citação entre aspas sai intacta sem quebrar frases internas')
})

testLegado('9 plurais em -ão/-ões são detectados por fraseInexistencia', () => {
  assert(fraseInexistencia('Não existem relações entre George Soros e o Brasil.'), 'detecta Não existem relações')
  assert(fraseInexistencia('Inexistem ligações comprovadas com o país.'), 'detecta Inexistem ligações')
  assert(fraseInexistencia('Não possui conexões ou operações registradas.'), 'detecta conexões/operações')
  assert(fraseInexistencia('Ausência total de atuações no país.'), 'detecta atuações')
})

testLegado('10 frases reais do v21 ao vivo são removidas e preservam o mais próximo da base sem bloco enlatado', async () => {
  const respostaRealV21 = JSON.stringify({
    blocos: [
      {
        tipo: 'documentado',
        texto: 'George Soros fundou a Soros Fund Management e a Open Society Foundations. A trajetória documentada segue sem qualquer registro de atuação no Brasil. Nenhum desses movimentos aparece associado ao território brasileiro. A hipótese de uma atuação direta no Brasil não se sustenta.',
        entidades: ['soros', 'george_soros', 'sfm', 'osf'],
        relacoes: ['SOE01', 'SOE02', 'SOE03'],
        fontes: ['SO05', 'SO07'],
      },
      {
        tipo: 'documentado',
        texto: 'O Quantum Fund foi criado em 1973 e atuou com Nils Taube. A hipótese de uma relação direta com o país não encontra apoio. Quem procurar um vínculo brasileiro neste conjunto de fatos não o encontra. Quem procurou um vínculo brasileiro encontrou apenas o silêncio dos documentos.',
        entidades: ['george_soros', 'quantum_fund_nv', 'nils_taube'],
        relacoes: ['SOE35', 'SOE37'],
        fontes: ['SO17', 'SO18'],
      },
    ],
    sem_base: false,
    em_aberto: null,
  })

  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  const { events } = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
    db: store,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: false,
    openrouter: {
      async *stream() {
        yield { delta: respostaRealV21 }
        yield { usage: { prompt_tokens: 30, completion_tokens: 50, cost: 0.0002 } }
      },
    },
  })

  const final = finalOf(events)
  assertFinalValido(final)
  const textoTodo = final.blocos.map((b) => b.texto).join('\n')
  const proibidas = [
    /sem qualquer registro de atua[cç][aã]o no brasil/i,
    /nenhum desses movimentos aparece associado ao territ[oó]rio brasileiro/i,
    /hip[oó]tese de uma atua[cç][aã]o direta no brasil n[aã]o se sustenta/i,
    /hip[oó]tese de uma rela[cç][aã]o direta com o pa[ií]s n[aã]o encontra apoio/i,
    /quem procurar um v[ií]nculo brasileiro/i,
    /quem procurou um v[ií]nculo brasileiro/i,
    /sil[eê]ncio dos documentos/i,
    /base ainda n[aã]o cobre/i,
  ]
  for (const re of proibidas) {
    assert(!re.test(textoTodo), `frase proibida vazou (${re}): ${textoTodo}`)
  }
  assert(textoTodo.includes('Soros Fund') && textoTodo.includes('Open Society'), `preserva frase documentada sobre SFM/OSF: ${textoTodo}`)
  // Quantum Fund e Nils Taube não têm aresta direta e a frase não nomeia George Soros. A v3 tira o par.
})

testLegado('11 pergunta estrutural não monta relação entre aliases (George Soros e Soros) mas preserva entidades distintas', async () => {
  // 1) Recorte financeiro (ctx_soros_selecao) com a prosa ruim do v21 do teste 10:
  const respostaRealV21 = JSON.stringify({
    blocos: [
      {
        tipo: 'documentado',
        texto: 'George Soros fundou a Soros Fund Management e a Open Society Foundations. A trajetória documentada segue sem qualquer registro de atuação no Brasil. Nenhum desses movimentos aparece associado ao território brasileiro. A hipótese de uma atuação direta no Brasil não se sustenta.',
        entidades: ['soros', 'george_soros', 'sfm', 'osf'],
        relacoes: ['SOE01', 'SOE02', 'SOE03'],
        fontes: ['SO05', 'SO07'],
      },
      {
        tipo: 'documentado',
        texto: 'O Quantum Fund foi criado em 1973 e atuou com Nils Taube. A hipótese de uma relação direta com o país não encontra apoio. Quem procurar um vínculo brasileiro neste conjunto de fatos não o encontra. Quem procurou um vínculo brasileiro encontrou apenas o silêncio dos documentos.',
        entidades: ['george_soros', 'quantum_fund_nv', 'nils_taube'],
        relacoes: ['SOE35', 'SOE37'],
        fontes: ['SO17', 'SO18'],
      },
    ],
    sem_base: false,
    em_aberto: null,
  })

  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  const { events } = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
    db: store,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: false,
    openrouter: {
      async *stream() {
        yield { delta: respostaRealV21 }
        yield { usage: { prompt_tokens: 30, completion_tokens: 50, cost: 0.0002 } }
      },
    },
  })

  const final = finalOf(events)
  assertFinalValido(final)
  const ultimoTexto = final.blocos.at(-1)!.texto
  assert(!/Que documento detalharia /.test(ultimoTexto), `sem pergunta estrutural: ${ultimoTexto}`)
  assert(!/entre George Soros e Soros/i.test(ultimoTexto), `não pode perguntar relação entre George Soros e Soros: ${ultimoTexto}`)
  assert(!/entre Soros e George Soros/i.test(ultimoTexto), `não pode perguntar relação entre Soros e George Soros: ${ultimoTexto}`)

  // 2) Caso explícito: par george_soros + soros (ligados) cai no papel de George Soros, mesmo quando soros tem mais citações.
  const ctxSoAlias: ChatContextPayload = {
    raizes: [{ id: 'soros', nome: 'Soros · índice familiar', tipo: 'familia' }],
    entidades: [
      { id: 'soros', nome: 'Soros · índice familiar', tipo: 'familia' },
      { id: 'george_soros', nome: 'George Soros', tipo: 'pessoa' },
    ],
    relacoes: [
      { id: 'SOE01', origem: 'soros', destino: 'george_soros', afirmacao: 'George Soros é o nome principal do índice familiar.', fontes: ['SO05'] },
    ],
    fontes: [{ id: 'SO05', titulo: 'Fonte 5' }],
  }
  assert(saoAliasPublicos(ctxSoAlias, 'george_soros', 'soros'), 'george_soros e soros são aliases públicos')
  assert(saoAliasPublicos(ctxSoAlias, 'soros', 'george_soros'), 'alias é simétrico')

  const perguntaAliasPessoaPrimeiro = perguntaEstrutural(
    [{ entidades: ['george_soros', 'soros'], relacoes: ['SOE01'] }],
    ctxSoAlias,
  )
  eq(perguntaAliasPessoaPrimeiro, 'Que documento detalharia o papel de George Soros?', 'fallback prefere papel de George Soros')

  const perguntaAliasIndiceMaisCitado = perguntaEstrutural(
    [
      { entidades: ['soros', 'george_soros'], relacoes: ['SOE01'] },
      { base: ['soros'] },
      { base: ['soros'] },
    ],
    ctxSoAlias,
  )
  eq(perguntaAliasIndiceMaisCitado, 'Que documento detalharia o papel de George Soros?', 'mesmo com índice mais citado, prefere o nome mais específico da pessoa')

  // 3) Controles: George Soros ≠ Alex Soros; SFM, Open Society e fundos ≠ índice Soros.
  const ctxControle: ChatContextPayload = {
    raizes: [{ id: 'soros', nome: 'Soros · índice familiar', tipo: 'familia' }],
    entidades: [
      { id: 'soros', nome: 'Soros · índice familiar', tipo: 'familia' },
      { id: 'george_soros', nome: 'George Soros', tipo: 'pessoa' },
      { id: 'alex_soros', nome: 'Alex Soros', tipo: 'pessoa' },
      { id: 'sfm', nome: 'Soros Fund Management LLC', tipo: 'empresa' },
      { id: 'osf', nome: 'Open Society Foundations · rede', tipo: 'conjunto' },
      { id: 'fundo_soros', nome: 'Fundo Soros', tipo: 'fundo' },
    ],
    relacoes: [
      { id: 'R_GA', origem: 'george_soros', destino: 'alex_soros', afirmacao: 'Sucessão na diretoria.', fontes: ['F1'] },
      { id: 'R_SSFM', origem: 'soros', destino: 'sfm', afirmacao: 'Vínculo societário.', fontes: ['F1'] },
      { id: 'R_SOSF', origem: 'soros', destino: 'osf', afirmacao: 'Vínculo institucional.', fontes: ['F1'] },
    ],
    fontes: [{ id: 'F1', titulo: 'Fonte 1' }],
  }
  assert(!saoAliasPublicos(ctxControle, 'george_soros', 'alex_soros'), 'George Soros e Alex Soros não são aliases')
  assert(!saoAliasPublicos(ctxControle, 'soros', 'sfm'), 'SFM não é alias de Soros')
  assert(!saoAliasPublicos(ctxControle, 'soros', 'osf'), 'Open Society não é alias de Soros')
  assert(!saoAliasPublicos(ctxControle, 'soros', 'fundo_soros'), 'Fundo Soros (fundo) não é alias do índice Soros')

  const perguntaGeorgeAlex = perguntaEstrutural(
    [{ entidades: ['george_soros', 'alex_soros'], relacoes: ['R_GA'] }],
    ctxControle,
  )
  assert(
    perguntaGeorgeAlex === 'Que documento detalharia a relação entre Alex Soros e George Soros?' ||
      perguntaGeorgeAlex === 'Que documento detalharia a relação entre George Soros e Alex Soros?',
    `George Soros e Alex Soros formam relação entre si: ${perguntaGeorgeAlex}`,
  )

  const perguntaSorosSfm = perguntaEstrutural(
    [{ entidades: ['soros', 'sfm'], relacoes: ['R_SSFM'] }],
    ctxControle,
  )
  assert(
    /Que documento detalharia a relação entre (?:Soros e Soros Fund Management LLC|Soros Fund Management LLC e Soros)\?/.test(perguntaSorosSfm),
    `Soros e SFM podem formar relação: ${perguntaSorosSfm}`,
  )
})

testLegado('12 regressão Soros com recorte Brasil: documenta Fundo Brasil/OSF sem recusa seca nem desmentido', async () => {
  // Caso A: modelo documenta Fundo Brasil / OSF e aponta lacuna pontual em bloco hipotese.
  const respostaComLacunaPontual = JSON.stringify({
    blocos: [
      {
        tipo: 'documentado',
        texto: 'A Foundation to Promote Open Society financiou o Fundo Brasil de Direitos Humanos. A Open Society Foundations estruturou a estratégia latino-americana.',
        entidades: ['soros', 'osf', 'fundobrasil', 'osf_latam_2025'],
        relacoes: ['SOE30', 'SOE31', 'SOE32', 'SOE48'],
        fontes: ['SO09', 'SO10'],
      },
      {
        tipo: 'hipotese',
        texto: 'A documentação não registra reuniões bilaterais fora desses repasses.',
        base: ['soros', 'osf'],
        justificativa: 'Lacuna pontual sobre agendas fora dos balanços citados.',
      },
    ],
    sem_base: false,
    em_aberto: null,
  })

  // Caso B: modelo documenta Fundo Brasil / OSF mas deixa escapar uma frase de inexistência que é filtrada;
  // o pós-processamento NÃO pode injetar o bloco enlatado «A base ainda não cobre…» desmentindo os fatos já citados.
  const respostaComInexistenciaLateral = JSON.stringify({
    blocos: [
      {
        tipo: 'documentado',
        texto: 'A Foundation to Promote Open Society financiou o Fundo Brasil de Direitos Humanos. Não há vínculo direto com campanhas eleitorais.',
        entidades: ['soros', 'osf', 'fundobrasil', 'osf_latam_2025'],
        relacoes: ['SOE30', 'SOE31', 'SOE32', 'SOE48'],
        fontes: ['SO09', 'SO10'],
      },
    ],
    sem_base: false,
    em_aberto: null,
  })

  for (const [nome, payload] of [
    ['lacuna pontual em hipotese', respostaComLacunaPontual],
    ['inexistencia lateral filtrada', respostaComInexistenciaLateral],
  ] as const) {
    const { store } = memoryFrom(FIXTURE_R2)
    const { events } = await runChat({
      userId: USER,
      body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
      db: store,
      clock: CLOCK,
      inferenceKey: acceptedKey(),
      repetirCurto: false,
      webFallback: false,
      openrouter: {
        async *stream() {
          yield { delta: payload }
          yield { usage: { prompt_tokens: 30, completion_tokens: 40, cost: 0.0002 } }
        },
      },
    })
    const final = finalOf(events)
    assertFinalValido(final)
    const docs = final.blocos.filter((b) => b.tipo === 'documentado')
    assert(docs.length >= 1, `${nome}: preserva bloco documentado`)
    const textoTodo = final.blocos.map((b) => b.texto).join('\n')
    assert(textoTodo.includes('Fundo Brasil') && textoTodo.includes('Open Society'), `${nome}: documenta ligação Brasil`)
    assert(!/base ainda n[aã]o cobre/i.test(textoTodo), `${nome}: nenhuma recusa seca ou desmentido enlatado: ${textoTodo}`)
    assert(!/n[aã]o\s+h[aá]\s+v[ií]nculo/i.test(textoTodo), `${nome}: sem veredito de inexistência`)
    for (const doc of docs) {
      assert(!ehConclusaoDeAusencia(doc.texto), `${nome}: bloco documentado não conclui ausência`)
    }
    if (nome === 'lacuna pontual em hipotese') {
      const lacuna = final.blocos.find((b) => b.texto.includes('reuniões bilaterais'))
      assert(lacuna && lacuna.texto.includes('O que a base não prova:'), 'lacuna pontual marcada no corpo')
      assert(lacuna.texto.indexOf('O que a base não prova:') < lacuna.texto.indexOf('reuniões bilaterais'), 'lacuna depois do marcador')
    }
  }
})

testLegado('13 pergunta fora da base (Odebrecht–Rockefeller): usa o mais próximo da base e integra Tavily com degradação segura', async () => {
  const PERGUNTA_Q14 = 'Qual a relação da família Odebrecht com a Fundação Rockefeller?'
  const mapaHotfix: Record<string, ChatContextPayload> = {}
  for (const [k, v] of Object.entries(FIXTURE_HOTFIX1)) {
    if (k !== '_nota' && v && typeof v === 'object') mapaHotfix[k] = v
  }
  const makeStore = () => {
    const store = createMemoryDb({ clock: CLOCK })
    store.chatContext = async (ids, query) => {
      const k = chave(ids, query)
      const hit = mapaHotfix[k]
      return hit ? JSON.parse(JSON.stringify(hit)) as ChatContextPayload : vazio()
    }
    return store
  }

  // A) Flag OFF: mesmo se o modelo devolver sem_base:true vazio, não termina em erro fora_da_base;
  // traz o mais próximo da base (Rockefeller no Brasil) + bloco inferencia indicando que Odebrecht não está na base.
  const storeOff = makeStore()
  const resOff = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_Q14, contexto: { entidades: [] }, modelo: 'basico' },
    db: storeOff,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: false,
    openrouter: {
      async *stream() {
        yield { delta: JSON.stringify({ blocos: [], sem_base: true, em_aberto: null }) }
        yield { usage: { prompt_tokens: 20, completion_tokens: 10, cost: 0.0001 } }
      },
    },
  })
  assert(!resOff.events.some((e) => e.event === 'error'), `Q14 flag off não pode virar erro fora_da_base: ${resOff.events.map((e) => e.event).join(',')}`)
  const finalOff = finalOf(resOff.events)
  assertFinal(finalOff)
  const docsOff = finalOff.blocos.filter((b) => b.tipo === 'documentado')
  assert(docsOff.length >= 1, 'Q14 flag off traz bloco documentado mais próximo (Rockefeller)')
  const textoOff = finalOff.blocos.map((b) => b.texto).join('\n')
  assert(textoOff.includes('Odebrecht não está na base do atlas.') && textoOff.includes('O que a base não prova:'), `Q14 flag off marca a ausência no corpo: ${textoOff}`)

  // B) Flag ON + mock Tavily: incorpora hits filtrados e rotulados + mantém o mais próximo da base.
  let tavilyCalls = 0
  const tavilyMock = createFetchWebSearch({
    provider: 'tavily',
    apiKey: 'tvly-mock-local-q14',
    fetchImpl: async () => {
      tavilyCalls += 1
      return new Response(JSON.stringify({
        results: [
          {
            title: 'Arquivos públicos sobre projetos no Brasil',
            url: 'https://example.org/arquivo-rockefeller-brasil',
            content: 'Documentos históricos sobre programas de saúde e cooperação no Brasil. Fulano cometeu fraude.',
            source: 'Acervo Exemplo',
          },
        ],
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  })
  const storeOn = makeStore()
  const resOn = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_Q14, contexto: { entidades: [] }, modelo: 'basico' },
    db: storeOn,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: true,
    webSearch: tavilyMock,
    openrouter: {
      async *stream() {
        yield { delta: JSON.stringify({ blocos: [], sem_base: true, em_aberto: null }) }
        yield { usage: { prompt_tokens: 20, completion_tokens: 10, cost: 0.0001 } }
      },
    },
  })
  eq(tavilyCalls, 1, 'Q14 flag on chama mock Tavily uma vez')
  const finalOn = finalOf(resOn.events)
  assertFinal(finalOn)
  assert(finalOn.blocos.some((b) => b.tipo === 'documentado'), 'Q14 flag on mantém fatos documentados da base')
  const textoOn = finalOn.blocos.map((b) => b.texto).join('\n')
  assert(textoOn.includes(EXTERNA_NAO_VERIFICADA), 'Q14 flag on marca a fonte externa no corpo')
  assert(textoOn.includes('https://example.org/arquivo-rockefeller-brasil'), 'cita URL do hit Tavily')
  assert(!/cometeu fraude/i.test(textoOn), 'snippet acusatório filtrado no hit Tavily')
  assert(finalOn.fontes.includes('ext_1'), 'registra ext_1 em fontes')
  eq(finalOn.fontes_detalhe.ext_1.localizador, EXTERNA_NAO_VERIFICADA, 'localizador ext_1 rotulado')

  // C) Flag ON + mock Tavily falha (HTTP 500): chat não quebra e degrada para o mais próximo da base.
  const tavilyErro = createFetchWebSearch({
    provider: 'tavily',
    apiKey: 'tvly-mock-local-q14',
    fetchImpl: async () => new Response('upstream error', { status: 500 }),
  })
  const storeFalha = makeStore()
  const resFalha = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_Q14, contexto: { entidades: [] }, modelo: 'basico' },
    db: storeFalha,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: true,
    webSearch: tavilyErro,
    openrouter: {
      async *stream() {
        yield { delta: JSON.stringify({ blocos: [], sem_base: true, em_aberto: null }) }
        yield { usage: { prompt_tokens: 20, completion_tokens: 10, cost: 0.0001 } }
      },
    },
  })
  const finalFalha = finalOf(resFalha.events)
  assertFinal(finalFalha)
  assert(finalFalha.blocos.some((b) => b.tipo === 'documentado'), 'Q14 falha Tavily preserva fatos da base')
  assert(!finalFalha.fontes.some((id) => id.startsWith('ext_')), 'Q14 falha Tavily não inventa fonte externa')
  const textoFalha = finalFalha.blocos.map((b) => b.texto).join('\n')
  assert(!/base ainda n[aã]o cobre/i.test(textoFalha), `Q14 falha Tavily sem recusa seca: ${textoFalha}`)
})

testLegado('14 Tavily + flag: formato oficial POST, default OFF, degradação sem chave/erro/zero hits e aborto', async () => {
  // 1) Default da flag é OFF.
  Deno.env.delete('CHAT_WEB_FALLBACK')
  eq(isWebFallbackEnabled(Deno.env.get('CHAT_WEB_FALLBACK')), false, 'flag ausente é OFF')
  eq(isWebFallbackEnabled('0'), false, '0 é OFF')
  eq(isWebFallbackEnabled('false'), false, 'false é OFF')

  // 2) Verifica formato oficial do POST https://api.tavily.com/search com fetchImpl local (zero rede real).
  let capturedUrl = ''
  let capturedMethod = ''
  let capturedAuth = ''
  let capturedContentType = ''
  let capturedBody: Record<string, unknown> = {}
  const tavilyClient = createFetchWebSearch({
    provider: 'tavily',
    apiKey: 'tvly-mock-test-key',
    fetchImpl: async (url, init) => {
      capturedUrl = String(url)
      capturedMethod = String(init?.method ?? '')
      const headers = new Headers(init?.headers)
      capturedAuth = headers.get('authorization') ?? ''
      capturedContentType = headers.get('content-type') ?? ''
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      return new Response(JSON.stringify({
        query: PERGUNTA_SOROS_BRASIL,
        results: [
          {
            title: 'Open Society no Brasil',
            url: 'https://www.opensocietyfoundations.org/newsroom/brasil',
            content: 'Iniciativas documentadas na América Latina e no Brasil.',
            source: 'Open Society Foundations',
            published_date: '2025-04-10',
          },
          {
            title: 'URL inválida ignorada',
            url: 'javascript:alert(1)',
            content: 'Deve ser descartado.',
          },
        ],
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  })

  const hits = await tavilyClient.search({ query: PERGUNTA_SOROS_BRASIL, maxResults: 3 })
  eq(capturedUrl, 'https://api.tavily.com/search', 'endpoint oficial Tavily')
  eq(capturedMethod, 'POST', 'método POST')
  eq(capturedAuth, 'Bearer tvly-mock-test-key', 'auth Bearer no header')
  assert(capturedContentType.includes('application/json'), 'content-type JSON')
  eq(capturedBody.query, PERGUNTA_SOROS_BRASIL, 'body.query')
  eq(capturedBody.search_depth, 'basic', 'body.search_depth basic (1 crédito)')
  eq(capturedBody.max_results, 3, 'body.max_results')
  eq(capturedBody.include_answer, false, 'body.include_answer false')
  eq(capturedBody.include_raw_content, false, 'body.include_raw_content false')
  eq(hits.length, 1, 'mapeia hit válido e descarta URL inválida')
  eq(hits[0].titulo, 'Open Society no Brasil', 'mapeia title -> titulo')
  eq(hits[0].url, 'https://www.opensocietyfoundations.org/newsroom/brasil', 'mapeia url')
  eq(hits[0].trecho, 'Iniciativas documentadas na América Latina e no Brasil.', 'mapeia content -> trecho')
  eq(hits[0].editor, 'Open Society Foundations', 'mapeia source -> editor')
  eq(hits[0].publicado_em, '2025-04-10', 'mapeia published_date -> publicado_em')

  // 3) Flag ON + mock Tavily no fluxo completo de runChat: preserva base + acrescenta inferencia rotulada.
  const { store: storeOk } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  const resOk = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
    db: storeOk,
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: true,
    webSearch: tavilyClient,
    openrouter: {
      async *stream() {
        yield {
          delta: JSON.stringify({
            blocos: [{
              tipo: 'documentado',
              texto: 'George Soros fundou a Soros Fund Management e a Open Society Foundations.',
              entidades: ['soros', 'george_soros', 'sfm', 'osf'],
              relacoes: ['SOE01', 'SOE02', 'SOE03'],
              fontes: ['SO05', 'SO07'],
            }],
            sem_base: false,
            em_aberto: null,
          }),
        }
        yield { usage: { prompt_tokens: 25, completion_tokens: 25, cost: 0.0002 } }
      },
    },
  })
  const finalOk = finalOf(resOk.events)
  assertFinal(finalOk)
  assert(
    finalOk.blocos.some((b) => b.tipo === 'documentado' && (b.texto.includes('Soros Fund') || b.texto.includes('SFM') || b.texto.includes('Open Society'))),
    'preserva o mais próximo da base',
  )
  const textoTavily = finalOk.blocos.map((b) => b.texto).join('\n')
  assert(textoTavily.includes(EXTERNA_NAO_VERIFICADA) && textoTavily.includes('https://www.opensocietyfoundations.org/newsroom/brasil'), 'acrescenta complemento Tavily rotulado')
  assert(finalOk.fontes.includes('ext_1'), 'ext_1 registrado')

  // 4) Flag ON + chave ausente, HTTP 502, e zero resultados: degradação segura sem quebrar o chat nem recusa seca.
  const clientesDegradacao: Array<[string, WebSearchClient]> = [
    ['chave ausente', createFetchWebSearch({ provider: 'tavily', apiKey: '', fetchImpl: async () => { throw new Error('não deveria chamar fetch sem chave') } })],
    ['http 502', createFetchWebSearch({ provider: 'tavily', apiKey: 'tvly-mock', fetchImpl: async () => new Response('bad gateway', { status: 502 }) })],
    ['zero resultados', createFetchWebSearch({ provider: 'tavily', apiKey: 'tvly-mock', fetchImpl: async () => new Response(JSON.stringify({ results: [] }), { status: 200, headers: { 'content-type': 'application/json' } }) })],
  ]
  for (const [cenario, cliente] of clientesDegradacao) {
    const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
    const { events } = await runChat({
      userId: USER,
      body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
      db: store,
      clock: CLOCK,
      inferenceKey: acceptedKey(),
      repetirCurto: false,
      webFallback: true,
      webSearch: cliente,
      openrouter: {
        async *stream() {
          yield {
            delta: JSON.stringify({
              blocos: [{
                tipo: 'documentado',
                texto: 'George Soros fundou a Soros Fund Management e a Open Society Foundations.',
                entidades: ['soros', 'george_soros', 'sfm', 'osf'],
                relacoes: ['SOE01', 'SOE02', 'SOE03'],
                fontes: ['SO05', 'SO07'],
              }],
              sem_base: false,
              em_aberto: null,
            }),
          }
          yield { usage: { prompt_tokens: 25, completion_tokens: 25, cost: 0.0002 } }
        },
      },
    })
    const finalDeg = finalOf(events)
    assertFinalValido(finalDeg)
    assert(!finalDeg.fontes.some((id) => id.startsWith('ext_')), `${cenario}: sem ext_* inventado`)
    const textoDeg = finalDeg.blocos.map((b) => b.texto).join('\n')
    assert(textoDeg.includes('Soros Fund') || textoDeg.includes('SFM') || textoDeg.includes('Open Society'), `${cenario}: degrada para o mais próximo da base`)
    assert(!/base ainda n[aã]o cobre/i.test(textoDeg), `${cenario}: sem recusa seca`)
  }

  // 5) Flag ON + aborto no meio da busca Tavily: release da reserva, sem commit.
  const controller = new AbortController()
  const tavilyAbort = createFetchWebSearch({
    provider: 'tavily',
    apiKey: 'tvly-mock',
    fetchImpl: async () => {
      controller.abort()
      const err = new Error('aborted')
      err.name = 'AbortError'
      throw err
    },
  })
  const { store: storeAbort } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  let commits = 0
  let releases = 0
  const origCommit = storeAbort.commitCredits.bind(storeAbort)
  const origRelease = storeAbort.releaseReserve.bind(storeAbort)
  storeAbort.commitCredits = async (...args) => { commits += 1; return await origCommit(...args) }
  storeAbort.releaseReserve = async (...args) => { releases += 1; return await origRelease(...args) }
  const resAbort = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_SOROS_BRASIL, contexto: { entidades: [] }, modelo: 'basico' },
    db: storeAbort,
    clock: CLOCK,
    signal: controller.signal,
    inferenceKey: acceptedKey(),
    repetirCurto: false,
    webFallback: true,
    webSearch: tavilyAbort,
    openrouter: {
      async *stream() {
        yield {
          delta: JSON.stringify({
            blocos: [{
              tipo: 'documentado',
              texto: 'George Soros fundou a Soros Fund Management e a Open Society Foundations.',
              entidades: ['soros', 'george_soros', 'sfm', 'osf'],
              relacoes: ['SOE01', 'SOE02', 'SOE03'],
              fontes: ['SO05', 'SO07'],
            }],
            sem_base: false,
            em_aberto: null,
          }),
        }
        yield { usage: { prompt_tokens: 25, completion_tokens: 25, cost: 0.0002 } }
      },
    },
  })
  eq(commits, 0, 'aborto na busca Tavily não commita créditos')
  eq(releases, 1, 'aborto na busca Tavily libera reserva')
  const erroAbort = resAbort.events.find((ev) => ev.event === 'error')
  assert(erroAbort && erroAbort.event === 'error' && erroAbort.data.code === 'abortado', 'emite erro abortado')
  assert(!resAbort.events.some((ev) => ev.event === 'final'), 'sem final após aborto')
})

testLegado('15 regressão P2 (Q14 Odebrecht–Rockefeller): resposta só de ausência com base:[] não vira fora_da_base e aciona resumo/Tavily', async () => {
  const PERGUNTA_Q14 = 'Qual a relação da família Odebrecht com a Fundação Rockefeller?'
  const mapaHotfix: Record<string, ChatContextPayload> = {}
  for (const [k, v] of Object.entries(FIXTURE_HOTFIX1)) {
    if (k !== '_nota' && v && typeof v === 'object') mapaHotfix[k] = v
  }
  const makeStore = () => {
    const store = createMemoryDb({ clock: CLOCK })
    store.chatContext = async (ids, query) => {
      const k = chave(ids, query)
      const hit = mapaHotfix[k]
      return hit ? JSON.parse(JSON.stringify(hit)) as ChatContextPayload : vazio()
    }
    return store
  }

  // A) Flag OFF: modelo devolve apenas um bloco hipotese/inferencia «Odebrecht não está na base do atlas.» com base: [].
  // Não pode cair em recusarSemId / fora_da_base nem desperdiçar retry.
  for (const tipoAusencia of ['hipotese', 'inferencia'] as const) {
    let chamadasModeloOff = 0
    const resOff = await runChat({
      userId: USER,
      body: { mensagem: PERGUNTA_Q14, contexto: { entidades: [] }, modelo: 'basico' },
      db: makeStore(),
      clock: CLOCK,
      inferenceKey: acceptedKey(),
      webFallback: false,
      openrouter: {
        async *stream() {
          chamadasModeloOff += 1
          yield {
            delta: JSON.stringify({
              blocos: [{
                tipo: tipoAusencia,
                texto: 'Odebrecht não está na base do atlas.',
                base: [],
                justificativa: 'A base ainda não cobre este ponto.',
              }],
              sem_base: false,
              em_aberto: null,
            }),
          }
          yield { usage: { prompt_tokens: 20, completion_tokens: 15, cost: 0.0001 } }
        },
      },
    })
    eq(chamadasModeloOff, 1, `Q14 (${tipoAusencia}) flag off não deve entrar em retry de idsInvalidos`)
    assert(!resOff.events.some((e) => e.event === 'error'), `Q14 (${tipoAusencia}) flag off não pode virar fora_da_base: ${resOff.events.map((e) => e.event).join(',')}`)
    const finalOff = finalOf(resOff.events)
    if (tipoAusencia === 'inferencia') assertFinal(finalOff)
    else assertFinalValido(finalOff)
    const docsOff = finalOff.blocos.filter((b) => b.tipo === 'documentado')
    assert(docsOff.length >= 1, `Q14 (${tipoAusencia}) flag off traz bloco documentado mais próximo (Rockefeller)`)
    const textoDocsOff = docsOff.map((b) => b.texto).join('\n')
    assert(/Rockefeller/i.test(textoDocsOff), `Q14 (${tipoAusencia}) flag off documenta Rockefeller: ${textoDocsOff}`)
    const textoAusenciaOff = finalOff.blocos.map((b) => b.texto).join('\n')
    assert(textoAusenciaOff.includes('Odebrecht não está na base do atlas.') && textoAusenciaOff.includes('O que a base não prova:'), `Q14 (${tipoAusencia}) flag off marca a ausência no corpo: ${textoAusenciaOff}`)
  }

  // B) Flag ON + mock Tavily (fetchImpl local, zero rede, chave fake só no teste):
  // Primeiro stream é só ausência com base: []; não termina em fora_da_base nem em zero buscas.
  let chamadasModeloOn = 0
  let tavilyCalls = 0
  const tavilyMock = createFetchWebSearch({
    provider: 'tavily',
    apiKey: 'tvly-mock-local-p2-q14',
    fetchImpl: async () => {
      tavilyCalls += 1
      return new Response(JSON.stringify({
        results: [
          {
            title: 'Registros públicos sobre fundações e projetos no Brasil',
            url: 'https://example.org/rockefeller-odebrecht-registros',
            content: 'Documentos públicos de cooperação técnica no Brasil. Fulano cometeu fraude.',
            source: 'Acervo Exemplo',
          },
        ],
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  })

  const resOn = await runChat({
    userId: USER,
    body: { mensagem: PERGUNTA_Q14, contexto: { entidades: [] }, modelo: 'basico' },
    db: makeStore(),
    clock: CLOCK,
    inferenceKey: acceptedKey(),
    webFallback: true,
    webSearch: tavilyMock,
    openrouter: {
      async *stream() {
        chamadasModeloOn += 1
        yield {
          delta: JSON.stringify({
            blocos: [{
              tipo: 'hipotese',
              texto: 'Odebrecht não está na base do atlas.',
              base: [],
              justificativa: 'A base ainda não cobre este ponto.',
            }],
            sem_base: false,
            em_aberto: null,
          }),
        }
        yield { usage: { prompt_tokens: 20, completion_tokens: 15, cost: 0.0001 } }
      },
    },
  })

  eq(chamadasModeloOn, 1, 'Q14 flag on com stream só ausência não entra em retry de idsInvalidos')
  eq(tavilyCalls, 1, 'Q14 flag on chama mock Tavily uma vez (nunca zero buscas)')
  assert(!resOn.events.some((e) => e.event === 'error'), `Q14 flag on não pode virar fora_da_base: ${resOn.events.map((e) => e.event).join(',')}`)
  const finalOn = finalOf(resOn.events)
  assertFinal(finalOn)
  const docsOn = finalOn.blocos.filter((b) => b.tipo === 'documentado')
  assert(docsOn.length >= 1, 'Q14 flag on traz bloco documentado mais próximo (Rockefeller)')
  assert(/Rockefeller/i.test(docsOn.map((b) => b.texto).join('\n')), 'Q14 flag on traz fatos de Rockefeller na base')
  const textoExt = finalOn.blocos.map((b) => b.texto).join('\n')
  assert(textoExt.includes(EXTERNA_NAO_VERIFICADA), `Q14 flag on marca a fonte externa no corpo: ${textoExt}`)
  assert(textoExt.includes('https://example.org/rockefeller-odebrecht-registros'), 'cita URL do hit Tavily')
  assert(!/cometeu fraude/i.test(textoExt), 'snippet acusatório filtrado no hit Tavily')
  assert(finalOn.fontes.includes('ext_1'), 'registra ext_1 em fontes')
  eq(finalOn.fontes_detalhe.ext_1.localizador, EXTERNA_NAO_VERIFICADA, 'localizador ext_1 rotulado')
})


testLegado('storytelling saudações não são nomes nem ausentes, com ou sem pontuação', () => {
  const pergunta = 'qual a relação de Soros com o Brasil, a Open Society e o Fundo Brasil?'
  const esperado = nomesProprios(pergunta)
  for (const saudacao of ['Olá', 'Ola', 'ola', 'Oi', 'Bom dia', 'Boa tarde', 'Boa noite', 'Hello', 'Hi', 'Good morning']) {
    for (const separador of [', ', ' ', '! ']) {
      eq(JSON.stringify(nomesProprios(`${saudacao}${separador}${pergunta}`)), JSON.stringify(esperado), `${saudacao}${separador}`)
    }
    eq(sanitizarAusentes([saudacao]).length, 0, `defesa de ausentes: ${saudacao}`)
  }
  eq(JSON.stringify(sanitizarAusentes(['Olá', 'Ola', 'Oi', 'Bom dia', 'Lula'])), '["Lula"]', 'não consome os três lugares nem remove nome real')
})

testLegado('storytelling concordância local cobre ANTES e preserva URL e substantivos alheios', () => {
  const casos = [
    ['condições do doação', 'condições da doação'],
    ['pelos doações', 'pelas doações'],
    ['das doação', 'da doação'],
    ['Sãas doações', 'São as doações'],
    ['o doação; a doações; os doações; as doação', 'a doação; as doações; as doações; a doação'],
    ['no doação; nos doações; pelo doação', 'na doação; nas doações; pela doação'],
    ['este doação; esse doações; esta repasse; essa financiamentos', 'esta doação; essas doações; este repasse; esses financiamentos'],
    ['DO DOAÇÃO; Pelos doações', 'DA DOAÇÃO; Pelas doações'],
    ['das receita; pelas repasses; as financiamento', 'da receita; pelos repasses; o financiamento'],
    ['o conselho; a instituição; https://example.org/condições-do-doação', 'o conselho; a instituição; https://example.org/condições-do-doação'],
  ]
  for (const [entrada, saida] of casos) eq(corrigirConcordancia(entrada), saida, entrada)
  const ctx = FIXTURE_R2['|soros']
  const { answer } = sanitizeAnswer({ blocos: [{ tipo: 'documentado', texto: 'As condições do doação constam pelos doações registradas.', entidades: ['soros'], relacoes: ['SOE01'], fontes: ['SO05'] }] }, ctx)
  eq(answer.blocos[0].texto, 'As condições da doação constam pelas doações registradas.', 'correção integrada ao saneamento')
})

testLegado('storytelling prompt ensina forma e citações públicas sem importar fatos do guia', () => {
  const prompt = buildSystemPrompt('basico', vazio())
  assert(prompt.includes('Corpo de 450 a 800 palavras'), 'faixa do Básico')
  eq(CHAT_MAX_WORDS.basico, 850, 'teto duro')
  assert(prompt.includes('um único bloco documentado') && prompt.includes('no máximo um bloco final inferencia'), 'contrato de narrativa')
  assert(prompt.includes('Fechamento específico') && prompt.includes('Como interpretação,'), 'movimentos narrativos')
  assert(prompt.includes('citações públicas obrigatórias') && prompt.includes('[SO05]') && prompt.includes('[BP02]'), 'citações no texto')
  const positivas = prompt.split('\n').filter((linha) => !linha.startsWith('Não use as fórmulas')).join('\n')
  assert(!/A hipótese é|O padrão denuncia|Quem pagou a conta|quem lucrou|quem mandou|Siga o dinheiro|O que liga tudo:|acusação-tese|veredito da tese|Quer saber mais\?/i.test(positivas), 'fórmulas nunca como instrução positiva')
  assert(!/359[.,]971|1[.,]716[.,]116|228[ .]?000|500 mil|400 milhões|1916|Rockefeller|FPOS/.test(prompt), 'nenhum fato dos modelos do guia no prompt vazio')
  assert(prompt.includes('Não some nem equipare moedas ou registros distintos') && prompt.includes('Anúncio não é desembolso'), 'limites financeiros gerais')
  const comFontes = buildSystemPrompt('basico', FIXTURE_R2['|open society foundations brasil'])
  const dados = JSON.parse(comFontes.slice(comFontes.lastIndexOf('\n') + 1)) as { fontes: Array<{ id: string; citacao: string }> }
  assert(dados.fontes.some((f) => /^\[\d+\]$/.test(f.id) && f.citacao === '[SO10]'), 'fonte mantém apelido estrutural e expõe citação pública')
})

testLegado('storytelling Soros com e sem saudação entrega narrativa e lacuna sem pergunta nem web', async () => {
  const pergunta = 'qual a relação de Soros com o Brasil, a Open Society e o Fundo Brasil?'
  const paragrafos = [
    'A rede de George Soros [SO05] pagou ao Fundo Brasil de Direitos Humanos uma doação de US$ 228.000 [SO28], por meio da Foundation to Promote Open Society, em 2021 [SO28].',
    'O Fundo Brasil [SO10] recebeu recursos e os registrou na rubrica Open Society Institute. Suas contas reconheceram receitas internacionais com restrição de R$ 359.971 [SO10] em 2021 [SO10]. No ano seguinte, o Fundo Brasil [SO10] reconheceu R$ 1.716.116 [SO10] na mesma rubrica, em 2022 [SO10]. A entidade beneficiária pôs o nome da rede nos próprios registros, com valores maiores no segundo exercício e reconhecimento por competência [SO10].',
    'A Open Society [SO09] anunciou depois uma estratégia de oito anos, com foco em Brasil, Colômbia e México, em 20/08/2025 [SO09]. A rede [SO09] apresentou cooperação com sociedade civil e governos nesse anúncio. De um lado, a Open Society [SO09] anunciava o plano regional; do outro, o Fundo Brasil [SO10] já registrava recursos da rede anos antes, em 2021 e 2022 [SO10].',
    'Tudo indica que a rede Open Society [SO05] ganhou posição no Brasil pelo financiamento continuado de uma organização local, com o Fundo Brasil [SO10] ocupando o papel de beneficiário declarado.',
  ]
  let referencia: string | undefined
  for (const saudacao of ['', 'Olá, ', 'Ola, ', 'Oi, ', 'Bom dia, ']) {
    const completo = FIXTURE_R2['|open society foundations brasil']
    const store = createMemoryDb({ clock: CLOCK })
    // A fixture já existente tem o recorte financeiro; este banco responde aos aliases da pergunta.
    store.chatContext = async (ids, query) =>
      /soros|open society|fundo brasil/.test(query ?? '') || ids.some((id) => completo.entidades.some((e) => e.id === id))
        ? JSON.parse(JSON.stringify(completo)) as ChatContextPayload : vazio()
    const recuperado = await recuperarContexto(store, `${saudacao}${pergunta}`, [], false)
    eq(recuperado.ausentes.length, 0, `nenhum ausente em ${saudacao}${pergunta}`)
    let buscas = 0
    let chamadas = 0
    const { events } = await runChat({
      userId: USER,
      body: { mensagem: `${saudacao}${pergunta}`, contexto: { entidades: [] }, modelo: 'basico' },
      db: store, clock: CLOCK, inferenceKey: acceptedKey(), webFallback: true,
      webSearch: { async search() { buscas++; return [] } },
      openrouter: { async *stream() {
        chamadas++
        yield { delta: JSON.stringify({
          // Exercita a compatibilidade com modelos que ainda devolvem um bloco por parágrafo.
          blocos: [
            ...paragrafos.map((texto, i) => ({ tipo: 'documentado', texto, entidades: ['george_soros', 'osf', 'fundobrasil', 'fpos'], relacoes: [['SOE03'], ['SOE30', 'SOE31'], ['SOE48'], ['SOE32'], ['SOE03', 'SOE32']][i], fontes: [['SO05'], ['SO10'], ['SO28'], ['SO09'], ['SO05', 'SO09']][i] })),
            { tipo: 'inferencia', texto: 'O que não está provado\n\nNão há registro na base de que os valores em dólar e em real sejam o mesmo fluxo. Não há registro na base de que Soros tenha decidido pessoalmente um projeto do Fundo Brasil.', base: ['SOE30', 'SOE48'], justificativa: 'Registros não conciliados.' },
          ], sem_base: false, em_aberto: 'Quem mandou?\nQuem lucrou?',
        }) }
        yield { usage: { prompt_tokens: 40, completion_tokens: 80, cost: 0.0002 } }
      } },
    })
    const final = finalOf(events)
    assertFinalValido(final)
    eq(buscas, 0, `${saudacao}: saudação não dispara web`)
    eq(chamadas, 2, 'fórmula provoca o verificador, não o retry de poucos parágrafos')
    eq(final.blocos.filter((b) => b.tipo === 'documentado').length, 1, 'um documentado')
    eq(final.blocos.filter((b) => b.tipo === 'inferencia').length, 0, 'lacuna dentro do documentado')
    assert(final.blocos[0].texto.includes('\n\n'), 'narrativa tem parágrafos internos')
    assert(final.blocos[0].texto.includes('O que a base não prova:'), 'lacunas antes da tese')
    const texto = final.blocos.map((b) => b.texto).join('\n\n')
    assert(!/Olá|\bOla\b|\bOi\b|Bom dia|não est[aá] na base do atlas/i.test(texto), 'saudação não vira ausência')
    assert(!/A hipótese é|O padrão denuncia|Quem pagou a conta|quem lucrou|quem mandou|Siga o dinheiro|O que liga tudo:|Tudo indica|\btese\b|DOCUMENTADO|HIPÓTESE|CONFIRMADO|Quer saber mais\?/i.test(texto), 'sem fórmulas proibidas')
    for (const id of ['SO05', 'SO10', 'SO28', 'SO09']) assert(final.fontes.includes(id), `metadado ${id}`)
    assert(/\[[1-9]\d*\]/.test(texto) && !/\[SO\d+\]/.test(texto), 'citações renumeradas')
    const palavras = final.blocos[0].texto.split(/\s+/).filter(Boolean).length
    assert(palavras >= 180 && palavras <= CHAT_MAX_WORDS.basico, `Básico tem ${palavras} palavras`)
    const ultimo = final.blocos.at(-1)!.texto
    assert(!/Que documento detalharia|\?\s*$/.test(ultimo), 'lacunas encerram sem pergunta')
    eq((texto.match(/\?/g) ?? []).length, 0, 'nenhuma pergunta solta')
    if (referencia) eq(texto, referencia, 'saudação não muda resposta')
    referencia = texto
  }
})

testLegado('storytelling saneamento remove ausência inventada de saudação e mantém nome real', () => {
  const ctx = FIXTURE_R2['|soros']
  for (const saudacao of ['Olá', 'Ola', 'Oi', 'Bom dia', 'Hello']) {
    const { answer } = sanitizeAnswer({ blocos: [{ tipo: 'documentado', texto: `${saudacao} não está na base do atlas. George Soros fundou a Open Society [SO05].`, entidades: ['george_soros'], relacoes: ['SOE01'], fontes: ['SO05'] }] }, ctx)
    eq(answer.blocos[0].texto, 'George Soros fundou a Open Society [SO05].', 'saudação nunca sai como ausente')
  }
})

testLegado('storytelling corte em bloco único preserva abertura e fechamento com parágrafos internos', () => {
  const abertura = 'George Soros fundou a Open Society [SO05].'
  const fechamento = 'A atuação institucional segue registrada nos documentos [SO05].'
  const texto = [abertura, ...Array.from({ length: 5 }, () => 'O registro descreve o financiamento institucional. '.repeat(40).trim()), fechamento].join('\n\n')
  const { blocos, trimmed } = capBasicWords([{ tipo: 'documentado', texto, entidades: [], relacoes: [], fontes: ['SO05'] }])
  assert(trimmed, 'cortou')
  assert(blocos[0].texto.startsWith(abertura) && blocos[0].texto.endsWith(fechamento), 'extremidades preservadas')
  assert(blocos[0].texto.split(/\s+/).length <= CHAT_MAX_WORDS.basico, 'dentro do teto')
})


testLegado('storytelling citações públicas SO BP e PR sobrevivem sem liberar ids internos ou acusação', () => {
  const ctx: ChatContextPayload = {
    raizes: [{ id: 'soros', nome: 'Soros' }], entidades: [{ id: 'soros', nome: 'Soros' }],
    relacoes: [{ id: 'SOE01', origem: 'soros', destino: 'soros', afirmacao: 'O registro identifica o fundador.', fontes: ['SO05'] }],
    fontes: ['SO05', 'BP02', 'PR1-NF22', 'SO10', 'SO11', 'SO28'].map((id) => ({ id, titulo: 'Documento público' })),
  }
  const { answer } = sanitizeAnswer({ blocos: [{
    tipo: 'documentado',
    texto: 'O registro identifica o fundador [SO05]. O acordo consta nos documentos [BP02] [PR1-NF22]. A decisão foi registrada [SO10] [SO11] [SO28]. O código SOE01 e o apelido [1] saem. O diretor cometeu crime [SO05]. O diretor cometeu cri[SO05]me. A citação inventada [SO999] sai.',
    entidades: ['soros'], relacoes: ['SOE01'], fontes: ctx.fontes.map((f) => f.id),
  }] }, ctx)
  const doc = answer.blocos[0]
  assert(doc.tipo === 'documentado', 'narrativa documentada')
  for (const f of ctx.fontes) assert(doc.texto.includes(`[${f.id}]`) && doc.fontes.includes(f.id), `preserva fonte pública ${f.id}: ${JSON.stringify(doc)}`)
  assert(!/SOE01|\[1\]|SO999|crime|cri\[.*?\]me/.test(doc.texto), `marcador não libera código interno, fonte inventada ou acusação: ${doc.texto}`)
  eq(doc.fontes.length, 6, 'narrativa não perde fontes depois da quinta')
})

testLegado('storytelling complemento externo e lacunas compartilham inferência sem pergunta anexada', async () => {
  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  const { events } = await runChat({
    userId: USER, body: { mensagem: 'Qual a relação de Soros e Lula?', contexto: { entidades: [] }, modelo: 'basico' },
    db: store, clock: CLOCK, inferenceKey: acceptedKey(), repetirCurto: false, webFallback: true,
    webSearch: { async search() { return [{ url: 'https://example.org/relatorio', titulo: 'Relatório complementar', trecho: 'O documento externo descreve instituições.' }] } },
    openrouter: { async *stream() {
      yield { delta: JSON.stringify({ blocos: [
        { tipo: 'documentado', texto: 'George Soros fundou a Open Society [SO05].', entidades: ['soros', 'george_soros', 'osf'], relacoes: ['SOE01'], fontes: ['SO05'] },
        { tipo: 'inferencia', texto: 'Não há registro na base de que Lula tenha participado dessa decisão.', base: [], justificativa: 'Cobertura incompleta.' },
      ], sem_base: false, em_aberto: null }) }
    } },
  })
  const final = finalOf(events)
  eq(final.blocos.length, 1, 'narrativa única com complemento')
  const fim = final.blocos[0]
  eq(fim.tipo, 'documentado', 'um bloco')
  assert(fim.texto.includes('Lula não está na base do atlas.') && fim.texto.includes(EXTERNA_NAO_VERIFICADA), 'lacunas e externo juntos e rotulados')
  assert(fim.texto.includes('O que a base não prova:'), 'lacuna marcada')
  assert(/https:\/\/example.org\/relatorio/.test(fim.texto) && !/Que documento detalharia|\?\s*$/.test(fim.texto), `externo preservado sem pergunta: ${fim.texto}`)
  assert(final.fontes.includes('ext_1'), 'fonte externa citada pela URL')
})

testLegado('storytelling teto impossível preserva frases e devolve créditos sem publicar texto longo', async () => {
  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  const { events } = await runChat({
    userId: USER, body: { mensagem: 'Quem é Soros?', contexto: { entidades: [] }, modelo: 'basico' },
    db: store, clock: CLOCK, inferenceKey: acceptedKey(), repetirCurto: false,
    openrouter: { async *stream() {
      yield { delta: JSON.stringify({ blocos: [{ tipo: 'documentado', texto: `George Soros ${'financiou instituições '.repeat(450)}[SO05].`, entidades: ['george_soros'], relacoes: ['SOE01'], fontes: ['SO05'] }], sem_base: false, em_aberto: null }) }
    } },
  })
  assert(!events.some((e) => e.event === 'final'), 'não publica narrativa acima do teto')
  const erro = events.find((e) => e.event === 'error')
  assert(erro?.event === 'error' && erro.data.code === 'modelo_indisponivel', 'falha de formato do modelo')
  eq(store.snapshot(USER, CLOCK()).used, 0, 'sem débito')
})


testLegado('storytelling pergunta estrutural normaliza quebras nos nomes para uma linha', () => {
  const ctx: ChatContextPayload = {
    raizes: [{ id: 'rede', nome: 'Instituição\nAlfa' }],
    entidades: [{ id: 'rede', nome: 'Instituição\nAlfa' }, { id: 'fundo', nome: 'Fundo\r\nBeta' }],
    relacoes: [{ id: 'r', origem: 'rede', destino: 'fundo', afirmacao: 'A instituição financiou o fundo.', fontes: ['SO05'] }],
    fontes: [{ id: 'SO05', titulo: 'Registro' }],
  }
  const pergunta = perguntaEstrutural([{ entidades: ['rede', 'fundo'], relacoes: ['r'] }], ctx)
  eq(pergunta, 'Que documento detalharia a relação entre Fundo Beta e Instituição Alfa?', 'pergunta com nomes completos em uma linha')
})

// Regressões da revisão FAIL: exercitam a reserva e o débito pelo fluxo SSE real.
async function streamRevisao(blocos: unknown[], modelo: 'basico' | 'avancado' = 'basico', retryPadrao = false) {
  const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
  store.setPaid(USER, 20)
  const before = store.snapshot(USER, CLOCK())
  const prepared = await prepareChat({
    userId: USER, body: { mensagem: 'Quem é Soros?', contexto: { entidades: [] }, modelo },
    db: store, clock: CLOCK, inferenceKey: acceptedKey(),
  })
  assert(prepared.ok, 'pedido preparado com reserva')
  const reserved = store.snapshot(USER, CLOCK())
  eq(reserved.reserved, modelo === 'basico' ? 1 : 0, 'reserva grátis efetiva')
  eq(reserved.paid, before.paid - (modelo === 'avancado' ? 8 : 0), 'reserva paga efetiva')
  const events: ChatSseEvent[] = []
  await streamPrepared({
    prepared, db: store, signal: new AbortController().signal,
    emit: (event) => events.push(event), ...(retryPadrao ? {} : { repetirCurto: false }),
    openrouter: { async *stream() {
      yield { delta: JSON.stringify({ blocos, sem_base: false, em_aberto: null }) }
      yield { usage: { prompt_tokens: 20, completion_tokens: 30, cost: 0.0002 } }
    } },
  })
  return { store, events, before }
}

for (const modelo of ['basico', 'avancado'] as const) {
  testLegado(`revisao P1 ${modelo}: título e conclusões de ausência não cobram sem fato`, async () => {
    for (const texto of [
      'A documentação é parcial.',
      ...['', '.', ':', '!', '?', ';', ' —', ' -'].map((pontuacao) => `O que não está provado${pontuacao}`),
      'O que não está provado\n\nA documentação é parcial.',
      'Não há registro na base de que os valores sejam o mesmo fluxo.',
      'Contrato, entidade pagadora e condições do doação não foram obtidos.',
    ]) {
      for (const bloco of [
        { tipo: 'inferencia', texto, base: ['soros'] },
        { tipo: 'documentado', texto, entidades: ['soros'], relacoes: ['SOE01'], fontes: ['SO05'] },
      ]) {
        const { store, events, before } = await streamRevisao([bloco], modelo)
        const erro = events.find((e) => e.event === 'error')
        assert(erro?.event === 'error' && erro.data.code === 'fora_da_base', `${modelo}: erro fora_da_base para ${texto}`)
        assert(!events.some((e) => e.event === 'final'), 'nenhum conteúdo publicado')
        const state = store.snapshot(USER, CLOCK())
        eq(state.used, before.used, 'zero débito grátis')
        eq(state.paid, before.paid, 'zero débito pago')
        eq(state.reserved, 0, 'reserva grátis liberada')
        eq(state.releaseCalls, 1, 'unwind devolveu os créditos')
        eq(state.commitCalls, 0, 'sem commit de créditos')
      }
    }
  })
}

testLegado('revisao P2 teto: consolida antes de cortar e preserva ressalva sobre dólar e reais', async () => {
  const abertura = 'George Soros fundou a Open Society [SO05].'
  const ressalva = 'Não há registro na base de que o grant em dólar e as receitas em reais sejam o mesmo fluxo financeiro.'
  const ressalvaFinal = ressalva.replace('o grant', 'a doação') // vocabulário e concordância já existentes
  const fechamento = 'A atuação institucional segue registrada nos documentos [SO05].'
  const texto = [abertura, 'O registro descreve o financiamento institucional. '.repeat(160).trim(), ressalva, fechamento].join('\n\n')
  assert(texto.split(/\s+/).length > CHAT_MAX_WORDS.basico, 'entrada dispara o teto antes da consolidação')
  const { store, events } = await streamRevisao([{
    tipo: 'documentado', texto, entidades: ['soros', 'george_soros'], relacoes: ['SOE01'], fontes: ['SO05'],
  }])
  const final = finalOf(events)
  const doc = final.blocos.find((b) => b.tipo === 'documentado')
  assert(doc?.texto.includes('George Soros fundou a Open Society') && doc.texto.includes('A atuação institucional segue registrada nos documentos'), 'fato e extremidades preservados')
  assert(doc.texto.includes('O que a base não prova:') && doc.texto.includes(ressalvaFinal), 'ressalva integral sobrevive na lacuna, com a normalização de grant')
  assert(doc.texto.indexOf('O que a base não prova:') < doc.texto.indexOf(ressalvaFinal), 'ressalva só depois do marcador de lacuna')
  assert(doc!.texto.split(/\s+/).length <= CHAT_MAX_WORDS.basico, 'corpo respeita o teto')
  eq(store.snapshot(USER, CLOCK()).commitCalls, 1, 'resposta válida cobra uma vez')
})

testLegado('revisao P2 corte: protege parágrafo de ausência, bloco misto e toda a inferência', () => {
  const abertura = 'George Soros fundou a Open Society [SO05].'
  const ressalva = 'Não há registro na base de que o grant em dólar e as receitas em reais sejam o mesmo fluxo financeiro.'
  const fechamento = 'A atuação institucional segue registrada nos documentos [SO05].'
  const inferencia: ChatBloco = { tipo: 'inferencia', texto: 'O que não está provado\n\nA leitura exige comparar os documentos disponíveis.', base: ['soros'], justificativa: 'Limites da leitura.' }
  const doc = (texto: string): ChatBloco => ({ tipo: 'documentado', texto, entidades: ['soros'], relacoes: ['SOE01'], fontes: ['SO05'] })
  for (const blocos of [
    [doc([abertura, ressalva, fechamento].join('\n\n')), inferencia],
    [doc(abertura), doc(`O registro descreve o financiamento. ${ressalva}`), doc(fechamento), inferencia],
  ]) {
    // Teto impossível: não autoriza apagar lacuna, mesmo antes da consolidação.
    const { blocos: out } = capBasicWords(blocos, 10)
    assert(out.some((b) => b.texto.includes(ressalva)), 'nenhum loop apaga conclusão de ausência')
    eq(out.find((b) => b.tipo === 'inferencia')?.texto, inferencia.texto, 'inferência integral, inclusive frase não classificada como ausência')
  }
})

testLegado('revisao P2 ANTES: lacuna não obtida vai para inferência sem remover fato ou qualificação contábil', async () => {
  const fato = 'George Soros fundou a Open Society [SO05].'
  const qualificacao = 'Os valores são por competência, não comprovante de transferência em caixa.'
  const lacunas = [
    'Contrato, entidade pagadora e condições do doação não foram obtidos.',
    'O contrato não foi obtido.',
    'As condições da doação não foram obtidas.',
    'Os documentos não foram encontrados.',
    'A entidade pagadora não foi encontrada.',
    'Os documentos não foram verificados.',
    'A entidade pagadora não foi verificada.',
    'Os documentos não foram localizados.',
    'A entidade pagadora não foi localizada.',
  ]
  const { events } = await streamRevisao([{
    tipo: 'documentado', texto: [fato, ...lacunas, qualificacao].join(' '),
    entidades: ['soros', 'george_soros'], relacoes: ['SOE01'], fontes: ['SO05'],
  }])
  const final = finalOf(events)
  const doc = final.blocos.find((b) => b.tipo === 'documentado')
  assert(doc?.texto.includes('George Soros fundou a Open Society') && doc.texto.includes(qualificacao), 'fato e qualificação contábil continuam documentados')
  assert(doc.texto.includes('O que a base não prova:'), 'lacunas marcadas')
  for (const lacuna of lacunas) {
    const corrigida = corrigirConcordancia(lacuna)
    assert(doc.texto.includes(corrigida), `lacuna preservada: ${corrigida}`)
    assert(doc.texto.indexOf('O que a base não prova:') < doc.texto.indexOf(corrigida), `lacuna depois do marcador: ${corrigida}`)
  }
})

for (const modelo of ['basico', 'avancado'] as const) {
  testLegado(`storytelling v2 P1 ${modelo}: lacuna com [SO05] não cobra com retry padrão`, async () => {
    for (const texto of ['A documentação é parcial [SO05].', 'O que não está provado\n\nA documentação é parcial [SO05].']) {
      // O primeiro caso é exatamente o payload da regressão, sem fato ao lado.
      for (const tipo of ['inferencia', 'documentado'] as const) {
        const bloco = { tipo, texto, base: ['soros'] }
        if (tipo === 'documentado') {
          const sane = sanitizeAnswer({ blocos: [bloco], sem_base: false }, FIXTURE_SOROS_FINANCEIRO['|soros']).answer
          eq(sane.blocos[0]?.tipo, 'inferencia', 'lacuna nunca permanece documentado')
        }
        const { store, events, before } = await streamRevisao([bloco], modelo, true)
        assert(events.some((e) => e.event === 'error' && e.data.code === 'fora_da_base'), `${tipo}: fora_da_base`)
        assert(!events.some((e) => e.event === 'final'), 'não publica lacuna isolada')
        const state = store.snapshot(USER, CLOCK())
        eq(state.commitCalls, 0, 'zero commitCredits, inclusive após retry padrão')
        eq(state.releaseCalls, 1, 'unwind uma vez')
        eq(state.reserved, 0, 'reserva grátis devolvida')
        eq(state.used, before.used, 'zero débito grátis')
        eq(state.paid, before.paid, 'saldo pago devolvido')
      }
    }
  })
}

testLegado('storytelling v2 P1: marcadores SO BP PR e equivalentes não mudam ausência', () => {
  for (const id of ['SO05', 'BP02', 'PR1-NF22', 'AP_F12', 'B01']) {
    assert(ehConclusaoDeAusencia(`A documentação é parcial [${id}].`), `lacuna com ${id}`)
    assert(ehConclusaoDeAusencia(`O que não está provado [${id}]\n\nA documentação é parcial [${id}].`), `título e lacuna com ${id}`)
  }
})

const FIXTURE_CITACOES_ESTRATEGIA: ChatContextPayload = {
  raizes: [{ id: 'soros', nome: 'Soros', tipo: 'familia' }],
  entidades: [{ id: 'soros', nome: 'Soros', tipo: 'familia' }, { id: 'osf', nome: 'Open Society', tipo: 'fundacao' }],
  relacoes: [{ id: 'SOE32', origem: 'soros', destino: 'osf', afirmacao: 'A Open Society anunciou a estratégia latino-americana inspirada no Buen Vivir em 20/08/2025.', fontes: ['SO09'] }],
  fontes: [
    { id: 'SO09', titulo: 'Nova estratégia latino-americana inspirada no Buen Vivir', localizador: 'Comunicado de 20/08/2025', publicado_em: '2025-08-20' },
    { id: 'SO30', titulo: 'Nossas Cidades', localizador: 'Registro de organização beneficiária' },
  ],
}

for (const modelo of ['basico', 'avancado'] as const) {
  testLegado(`correcao v2 P1-A ${modelo}: título na mesma linha não cobra com retry padrão`, async () => {
    for (const separador of [': ', ' — ', ' - ', '']) {
      for (const marcador of ['', ' [SO05]']) {
        const texto = `O que não está provado${separador}A documentação é parcial${marcador}.`
        for (const tipo of ['inferencia', 'documentado'] as const) {
          const bloco = tipo === 'documentado'
            ? { tipo, texto, entidades: ['soros'], relacoes: ['SOE01'], fontes: ['SO05'] }
            : { tipo, texto, base: ['soros'] }
          assert(ehConclusaoDeAusencia(texto), `ausência: ${texto}`)
          const sane = sanitizeAnswer({ blocos: [{ ...bloco }], sem_base: false }, FIXTURE_SOROS_FINANCEIRO['|soros']).answer
          eq(sane.blocos[0]?.tipo, 'inferencia', `${tipo}: lacuna reclassificada`)
          if (marcador) assert(sane.blocos[0].texto.includes('[SO05]'), 'citação pública preservada no texto')
          const { store, events, before } = await streamRevisao([bloco], modelo, true)
          assert(events.some((e) => e.event === 'error' && e.data.code === 'fora_da_base'), `${tipo}: fora_da_base para ${texto}`)
          assert(!events.some((e) => e.event === 'final'), 'não publica lacuna isolada')
          const state = store.snapshot(USER, CLOCK())
          eq(state.commitCalls, 0, 'zero commitCredits com retry padrão')
          eq(state.releaseCalls, 1, 'unwind uma vez')
          eq(state.reserved, 0, 'reserva grátis devolvida')
          eq(state.used, before.used, 'zero débito grátis')
          eq(state.paid, before.paid, 'saldo pago devolvido')
        }
      }
    }
  })

  testLegado(`correcao v2 P1-A ${modelo}: fato verdadeiro com menção ao título continua cobrável`, async () => {
    const fato = 'George Soros fundou a Open Society, cujo registro institucional menciona o título O que não está provado entre os documentos da organização [SO05].'
    assert(!ehConclusaoDeAusencia(fato), 'título no meio do fato não transforma o fato em lacuna')
    for (const lacuna of ['', ' O que não está provado — A documentação é parcial [SO05].']) {
      const { store, events } = await streamRevisao([{
        tipo: 'documentado', texto: fato + lacuna, entidades: ['soros'], relacoes: ['SOE01'], fontes: ['SO05'],
      }], modelo, true)
      const final = finalOf(events)
      const doc = final.blocos.find((b) => b.tipo === 'documentado')
      const fatoPub = fato.replace('[SO05]', '[1]')
      assert(doc?.texto.includes(fatoPub), `afirmação factual completa preservada: ${doc?.texto}`)
      if (lacuna) {
        assert(doc.texto.includes('O que a base não prova:') && doc.texto.includes('A documentação é parcial'), `lacuna no corpo: ${doc.texto}`)
        assert(doc.texto.indexOf('O que a base não prova:') < doc.texto.indexOf('A documentação é parcial'), 'lacuna depois do marcador')
      }
      eq(store.snapshot(USER, CLOCK()).commitCalls, 1, 'fato presente cobra uma vez')
      eq(store.snapshot(USER, CLOCK()).releaseCalls, 0, 'não devolve resposta factual válida')
    }
  })
}

const docEstrategia = (texto: string, fontes = ['SO30']) => ({
  tipo: 'documentado', texto, entidades: ['osf'], relacoes: ['SOE32'], fontes,
})

async function streamCitacoesRevisao(blocos: unknown[], modelo: 'basico' | 'avancado' = 'basico', ctx = FIXTURE_CITACOES_ESTRATEGIA) {
  const { store } = memoryFrom({ '|soros': ctx })
  store.setPaid(USER, 20)
  const { events } = await runChat({
    userId: USER, body: { mensagem: 'Quem é Soros?', contexto: { entidades: [] }, modelo },
    db: store, clock: CLOCK, inferenceKey: acceptedKey(),
    openrouter: { async *stream() {
      yield { delta: JSON.stringify({ blocos, fontes: ['SO30'], sem_base: false, em_aberto: null }) }
    } },
  })
  eq(store.snapshot(USER, CLOCK()).commitCalls, 1, 'resposta factual cobra uma vez')
  return finalOf(events)
}

for (const modelo of ['basico', 'avancado'] as const) {
  testLegado(`correcao v2 P1-B ${modelo}: grupo consecutivo usa o mesmo fato e deduplica SO09`, async () => {
    for (const grupo of ['[SO09][SO30]', '[SO09] [SO30]', '[SO30][SO09]', '[SO30]']) {
      const final = await streamCitacoesRevisao([
        docEstrategia(`A Open Society anunciou a estratégia latino-americana em 20/08/2025 ${grupo}.`, ['SO09', 'SO30']),
      ], modelo)
      const texto = final.blocos.map((b) => b.texto).join('\n')
      assert(/20\/08\/2025 \[1\]/.test(texto), `${grupo}: uma citação correta\n${texto}`)
      assert(!texto.includes('[SO30]') && !texto.includes('[SO09]'), `${grupo}: ids públicos viram número`)
      eq(final.fontes.join(','), 'SO09', `${grupo}: fonte incompatível removida do fato`)
    }
  })

  testLegado(`correcao v2 P2 ${modelo}: substitui SO30 em todos os metadados da estratégia isolada`, async () => {
    const bloco = docEstrategia('A Open Society anunciou a estratégia latino-americana em 20/08/2025 [SO30].')
    const sane = sanitizeAnswer({ blocos: [{ ...bloco }], fontes: ['SO30'] }, FIXTURE_CITACOES_ESTRATEGIA).answer
    const final = await streamCitacoesRevisao([bloco], modelo)
    for (const answer of [sane, final]) {
      const doc = answer.blocos.find((b) => b.tipo === 'documentado')
      assert(doc?.tipo === 'documentado', 'bloco documentado')
      eq(doc.fontes.join(','), 'SO09', 'bloco.fontes substituído')
      eq(answer.fontes.join(','), 'SO09', 'fontes da resposta substituídas, inclusive campo global original')
      eq(Object.keys(answer.fontes_detalhe).join(','), 'SO09', 'detalhe da fonte errada removido')
      eq(answer.fontes_detalhe.SO09.titulo, FIXTURE_CITACOES_ESTRATEGIA.fontes[0].titulo, 'detalhe correto do recorte')
    }
  })

  testLegado(`correcao v2 P2 ${modelo}: SO30 permanece só quando outro fato ainda a cita`, async () => {
    const estrategia = 'A Open Society anunciou a estratégia latino-americana em 20/08/2025 [SO09][SO30].'
    const cidades = 'A Open Society financiou Nossas Cidades [SO30].'
    const ctxCidades: ChatContextPayload = {
      ...FIXTURE_CITACOES_ESTRATEGIA,
      entidades: [...FIXTURE_CITACOES_ESTRATEGIA.entidades, { id: 'nossas_cidades', nome: 'Nossas Cidades', tipo: 'organizacao' }],
      relacoes: [...FIXTURE_CITACOES_ESTRATEGIA.relacoes, { id: 'SOE_NC', origem: 'osf', destino: 'nossas_cidades', afirmacao: 'A Open Society financiou Nossas Cidades.', fontes: ['SO30'] }],
    }
    for (const blocos of [
      [docEstrategia(`${estrategia} ${cidades}`, ['SO09', 'SO30'])],
      [docEstrategia(estrategia, ['SO09', 'SO30']), docEstrategia(cidades)],
    ]) {
      const sane = sanitizeAnswer({ blocos: blocos.map((b) => ({ ...b })), fontes: ['SO30'] }, ctxCidades).answer
      const textoSane = sane.blocos.map((b) => b.texto).join('\n')
      assert(textoSane.includes('20/08/2025 [SO09].') && textoSane.includes(cidades), `saneamento: cada fato mantém só a sua citação: ${textoSane}`)
      for (const id of ['SO09', 'SO30']) assert(sane.fontes.includes(id) && sane.fontes_detalhe[id], `${id}: metadados sustentados no saneamento`)
      const final = await streamCitacoesRevisao(blocos, modelo, ctxCidades)
      const texto = final.blocos.map((b) => b.texto).join('\n')
      assert(/20\/08\/2025 \[1\]/.test(texto) && /Nossas Cidades \[2\]/.test(texto), `final numerado: ${texto}`)
      assert(!texto.includes('[SO09]') && !texto.includes('[SO30]'), 'ids públicos viram número')
      for (const id of ['SO09', 'SO30']) assert(final.fontes.includes(id) && final.fontes_detalhe[id], `${id}: metadados sustentados`)
      if (blocos.length > 1) {
        const doc = sane.blocos[0]
        assert(doc.tipo === 'documentado' && !doc.fontes.includes('SO30'), 'SO30 não fica no bloco só da estratégia')
      }
    }
  })
}

testLegado('correcao v2 P1-B: âncoras ambíguas não forçam troca de fonte', async () => {
  const ctx: ChatContextPayload = {
    ...FIXTURE_CITACOES_ESTRATEGIA,
    fontes: [
      ...FIXTURE_CITACOES_ESTRATEGIA.fontes,
      { ...FIXTURE_CITACOES_ESTRATEGIA.fontes[0], id: 'SO31' },
    ],
  }
  for (const grupo of ['[SO30]', '[SO09][SO30]', '[SO09] [SO30]', '[SO30][SO09]']) {
    const texto = `A Open Society anunciou a estratégia latino-americana em 20/08/2025 ${grupo}.`
    const final = await streamCitacoesRevisao([docEstrategia(texto, ['SO09', 'SO30'])], 'basico', ctx)
    const publicado = final.blocos[0].texto
    assert(publicado.includes('A Open Society anunciou a estratégia latino-americana em 20/08/2025'), publicado)
    assert(!publicado.includes('[SO30]'), `citação sem relação com a entidade sai: ${publicado}`)
    if (grupo.includes('SO09')) assert(final.fontes.includes('SO09'), `SO09 permanece: ${publicado}`)
    else assert(!final.fontes.includes('SO09'), `âncora ambígua não inventa SO09: ${final.fontes.join(',')}`)
  }
})

testLegado('storytelling v2 citação: estratégia de 20/08/2025 troca SO30 por SO09 do recorte', async () => {
  const ctx = FIXTURE_CITACOES_ESTRATEGIA
  for (const fato of [
    'A Open Society anunciou a estratégia latino-americana em 20/08/2025 [SO30].',
    'A Open Society anunciou uma estratégia latino-americana [SO30].',
    'A Open Society apresentou o Buen Vivir [SO30].',
    'A Open Society publicou o comunicado em 20/08/2025 [SO30].',
  ]) {
    const { store } = memoryFrom({ '|soros': ctx })
    const { events } = await runChat({
      userId: USER, body: { mensagem: 'Quem é Soros?', contexto: { entidades: [] }, modelo: 'basico' },
      db: store, clock: CLOCK, inferenceKey: acceptedKey(),
      openrouter: { async *stream() { yield { delta: JSON.stringify({ blocos: [{ tipo: 'documentado', texto: fato, entidades: ['osf'], relacoes: ['SOE32'], fontes: ['SO30'] }], sem_base: false, em_aberto: null }) } } },
    })
    const final = finalOf(events)
    const texto = final.blocos.map((b) => b.texto).join('\n')
    assert(!texto.includes('[SO30]') && !texto.includes('[SO09]'), texto)
    assert(/\[1\]/.test(texto), texto)
    assert(final.fontes.includes('SO09') && !final.fontes.includes('SO30') && final.fontes_detalhe.SO09, 'fonte corrigida tem metadados públicos')
  }
  // Sem a fonte no recorte, não pode inventar SO09; com Nossas Cidades, preserva SO30.
  const semSO09 = { ...ctx, fontes: ctx.fontes.filter((f) => f.id !== 'SO09') }
  const doc = (texto: string) => ({ tipo: 'documentado', texto, entidades: ['osf'], relacoes: ['SOE32'], fontes: ['SO30'] })
  assert(!sanitizeAnswer({ blocos: [doc('A Open Society anunciou a estratégia latino-americana [SO30].')] }, semSO09).answer.blocos[0].texto.includes('[SO09]'), 'não inventa id ausente')
  assert(sanitizeAnswer({ blocos: [doc('A Open Society financiou Nossas Cidades [SO30].')] }, ctx).answer.blocos[0].texto.includes('[SO30]'), 'SO30 fica no assunto correto')
})

testLegado('storytelling v2 contrato: sem Que documento detalharia ou em_aberto após fecho e lacunas', async () => {
  for (const modelo of ['basico', 'avancado'] as const) {
    for (const comLacuna of [false, true]) {
      const { store } = memoryFrom(FIXTURE_SOROS_FINANCEIRO)
      store.setPaid(USER, 20)
      const fecho = 'A rede Open Society ganhou posição no financiamento de organizações brasileiras [SO05].'
      const { events } = await runChat({
        userId: USER, body: { mensagem: 'Quem é Soros?', contexto: { entidades: [] }, modelo },
        db: store, clock: CLOCK, inferenceKey: acceptedKey(),
        openrouter: { async *stream() { yield { delta: JSON.stringify({ blocos: [
          { tipo: 'documentado', texto: `George Soros fundou a Open Society [SO05].\n\n${fecho}\n\nQue documento detalharia essa relação?`, entidades: ['soros'], relacoes: ['SOE01'], fontes: ['SO05'] },
          ...(comLacuna ? [{ tipo: 'inferencia', texto: 'A documentação é parcial [SO05].', base: ['soros'] }] : []),
        ], sem_base: false, em_aberto: 'Que documento detalharia o papel de Soros?' }) } } },
      })
      const final = finalOf(events)
      const texto = final.blocos.map((b) => b.texto).join('\n')
      assert(!/Que documento detalharia|em_aberto|\?\s*$/.test(texto), texto)
      assert(final.blocos[0].texto.includes('ganhou posição no financiamento de organizações brasileiras'), 'fechamento do corpo preservado')
      if (comLacuna) assert(final.blocos[0].texto.includes('O que a base não prova:') && final.blocos[0].texto.includes('A documentação é parcial'), 'lacuna no corpo')
      eq(final.blocos.length, 1, 'um bloco')
      eq(store.snapshot(USER, CLOCK()).commitCalls, 1, 'fato presente cobra uma vez')
    }
  }
})

testLegado('storytelling v2 prompt: cinco peças, 180–300 e nenhuma conciliação ou verba regional inventada', () => {
  for (const modelo of ['basico', 'avancado'] as const) {
    const prompt = buildSystemPrompt(modelo, vazio())
    eq(CHAT_MAX_WORDS[modelo], modelo === 'basico' ? 850 : 1000, 'teto do corpo')
    for (const regra of [
      'Fechamento específico: o penúltimo ou último parágrafo do documentado é a tese afirmativa sobre o que muda para o Brasil',
      'Como interpretação,', 'Lida em conjunto, a documentação sugere', 'A leitura desta reportagem é que',
      'um único bloco documentado', 'no máximo um bloco final inferencia',
      'Corpo de 450 a 800 palavras em 5 a 8 parágrafos',
      'Não some nem equipare moedas ou registros distintos sem conciliação explícita',
      'Não atribua verba global a estratégia regional distinta', 'Rubrica não identifica pagador jurídico',
      'TRAVA LEGAL (inegociável)', 'sempre com verbo de hipótese',
      'Nunca promova hipótese a fato',
    ]) assert(prompt.includes(regra), `${modelo}: ${regra}`)
    const positivas = prompt.split('\n').filter((linha) => !linha.startsWith('Não use as fórmulas')).join('\n')
    assert(!/o contraste está em|conforme as fontes|a literatura atribui|A hipótese é|O padrão denuncia|Quem pagou a conta|O que liga tudo|Que documento detalharia|Quer saber mais/i.test(positivas), 'sem fórmula ensinada como forma a usar')
    assert(!/400 milh|228[ .]?000|359[.,]971|1[.,]716[.,]116|16\/07\/2024|20\/08\/2025|Economic and Climate Prosperity|FPOS|Rockefeller|1916/.test(prompt), 'não copia fatos dos modelos no prompt')
    assert(!/d[oó]lares e reais (?:s[aã]o|representam) o mesmo|US\$.*para a Am[eé]rica Latina/i.test(prompt), 'não ensina equivalência de moedas ou verba global regionalizada')
  }
})

testLegado('storytelling v2 teto: corpo de 300 palavras com lacunas à parte preserva gancho e fecho', () => {
  const abertura = 'A rede pagou o projeto. O fundo recebeu os recursos em 2021 [SO05].'
  const fecho = 'O fundo ganhou posição no Brasil [SO05].'
  const miolo = Array.from({ length: 500 }, (_, i) => `registro${i}`).join(' ') + '.'
  const lacuna = 'O que não está provado\n\n' + 'A documentação é parcial. '.repeat(30).trim()
  const doc = (texto: string): ChatBloco => ({ tipo: 'documentado', texto, entidades: ['soros'], relacoes: [], fontes: ['SO05'] })
  const inf: ChatBloco = { tipo: 'inferencia', texto: lacuna, base: ['soros'], justificativa: 'Cobertura incompleta.' }
  const curto = [doc([abertura, miolo, fecho].join('\n\n')), inf]
  const intacto = capBasicWords(curto)
  eq(intacto.trimmed, false, 'corpo abaixo do teto não sofre corte por causa das lacunas')
  eq(intacto.blocos[1].texto, lacuna, 'lacunas intactas')
  const longo = capBasicWords([doc([abertura, miolo, miolo, fecho].join('\n\n')), inf])
  assert(longo.trimmed, 'corta só o meio do corpo')
  assert(longo.blocos[0].texto.startsWith(abertura) && longo.blocos[0].texto.endsWith(fecho), 'extremidades integrais')
  assert(longo.blocos[0].texto.split(/\s+/).length <= CHAT_MAX_WORDS.basico, 'teto do corpo')
  eq(longo.blocos[1].texto, lacuna, 'corte não sacrifica lacunas')
})
