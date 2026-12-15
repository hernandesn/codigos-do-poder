import {
  CHAT_CONTEXT_BUDGET,
  CHAT_CREDITS,
  CHAT_MODEL_PRICE_USD_PER_TOKEN,
  CHAT_OUTPUT_USD_PER_TOKEN,
  MODEL_SLUGS,
  ROTEIRO_TETO_USD,
  apelidarRecorte,
  boundContextJson,
  estimarOrcamentoRoteiro,
  limparFalaRoteiro,
  perguntaSemComandoRoteiro,
  AVANCADO_NARRATIVO_RETRY_MAX_TOKENS,
  OpenRouterError,
  custoFalhaSemEntregaUsd,
  fecharJsonTruncado,
  planejarOrcamentoRoteiro,
  prazoEtapaRoteiroMs,
  provedoresIgnorados,
  providerNarrativo,
  roteiroHabilitado,
  streamPrepared,
  validateChatBody,
  type ChatContextPayload,
  type ChatDb,
  type ChatSseEvent,
} from './chat_core.ts'
import { comEnv } from './chat_env_fixture.ts'
import { contextoEnviado, gerarRoteiro, type LlmMensagem } from './narrative_engine.ts'
import { ETAPAS_LLM, ROTEIRO_MAX_TOKENS_POR_ETAPA } from './narrative_prompts.ts'

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

function recorteDe(user: string): ChatContextPayload {
  const inicio = user.indexOf('RECORTE_JSON:\n')
  assert(inicio >= 0, 'recorte')
  const resto = user.slice(inicio + 'RECORTE_JSON:\n'.length)
  const fim = resto.indexOf('\n\nETAPA_ANTERIOR_JSON:')
  return JSON.parse(fim >= 0 ? resto.slice(0, fim) : resto) as ChatContextPayload
}

function contextoPequeno(): ChatContextPayload {
  return {
    raizes: [
      { id: 'andre_esteves', nome: 'André Esteves' },
      { id: 'btg_pactual', nome: 'BTG Pactual' },
    ],
    entidades: [],
    relacoes: [{
      id: 'BR26_B01',
      origem: 'andre_esteves',
      destino: 'btg_pactual',
      tipo: 'controle_e_cargo_declarado',
      afirmacao: 'André Esteves consta como acionista controlador em 2024.',
      periodo: '2024',
      estado: 'retrato_documental',
      fontes: ['BP10'],
    }],
    fontes: [{ id: 'BP10', titulo: 'Perfil' }],
  }
}

function contextoGrande(): ChatContextPayload {
  const relacoes = []
  for (let i = 0; i < 36; i++) {
    relacoes.push({
      id: `REL_${i}`,
      origem: 'pessoa_a',
      destino: 'pessoa_b',
      tipo: 'cargo',
      afirmacao: `Fato numerado ${i}. `.padEnd(900, 'x'),
      periodo: '2020',
      estado: 'retrato_documental',
      fontes: ['FONTE_1'],
    })
  }
  relacoes.push({
    id: 'LATE_MARK',
    origem: 'pessoa_a',
    destino: 'pessoa_b',
    tipo: 'cargo',
    afirmacao: 'MARCA_TARDE_UNICA permanece no roteiro.',
    periodo: '2024',
    estado: 'retrato_documental',
    fontes: ['FONTE_1'],
  })
  return {
    raizes: [{ id: 'pessoa_a', nome: 'Pessoa A' }, { id: 'pessoa_b', nome: 'Pessoa B' }],
    entidades: [],
    relacoes,
    fontes: [{ id: 'FONTE_1', titulo: 'Fonte um' }],
  }
}

Deno.test('roteiro não é SKU e a flag nasce desligada', () => {
  const antes = Deno.env.get('CHAT_ROTEIRO_HABILITADO')
  Deno.env.delete('CHAT_ROTEIRO_HABILITADO')
  try {
    assert(roteiroHabilitado() === false, 'desligada')
    assert(!('roteiro' in CHAT_CREDITS), 'sem crédito')
    assert(CHAT_CONTEXT_BUDGET.roteiro === 120_000, 'orçamento')
    const ruim = validateChatBody({ mensagem: 'texto', contexto: { entidades: [] }, modelo: 'roteiro' })
    assert(ruim.ok === false, 'modelo recusado')
    const comum = validateChatBody({ mensagem: '/roteiro texto livre', contexto: { entidades: [] }, modelo: 'basico' })
    assert(comum.ok === true, 'prefixo comum')
    if (comum.ok) {
      assert(comum.request.modelo === 'basico', 'segue básico')
      assert(comum.request.modo === undefined, 'sem modo')
      assert(comum.request.mensagem.startsWith('/roteiro'), 'não tira o comando')
    }
  } finally {
    if (antes === undefined) Deno.env.delete('CHAT_ROTEIRO_HABILITADO')
    else Deno.env.set('CHAT_ROTEIRO_HABILITADO', antes)
  }
})

Deno.test('flag ligada cobra avancado e tira o comando', () => {
  const antes = Deno.env.get('CHAT_ROTEIRO_HABILITADO')
  Deno.env.set('CHAT_ROTEIRO_HABILITADO', '1')
  try {
    assert(roteiroHabilitado() === true, 'ligada')
    const pedido = validateChatBody({
      mensagem: '/roteiro Quem manda na Corte?',
      contexto: { entidades: [] },
      modelo: 'basico',
    })
    assert(pedido.ok === true, 'aceita')
    if (!pedido.ok) return
    assert(pedido.request.modelo === 'avancado', 'cobra avancado')
    assert(pedido.request.modo === 'roteiro', 'modo')
    assert(pedido.request.mensagem === 'Quem manda na Corte?', 'pergunta limpa')
    assert(perguntaSemComandoRoteiro('/roteiro Quem manda na Corte?') === 'Quem manda na Corte?', 'helper')
    const direto = validateChatBody({
      mensagem: 'Quem manda na Corte?',
      contexto: { entidades: [] },
      modelo: 'roteiro',
    })
    assert(direto.ok === true && direto.request.modo === 'roteiro', 'modelo roteiro')
    const vazio = validateChatBody({ mensagem: '/roteiro', contexto: { entidades: [] }, modelo: 'avancado' })
    assert(vazio.ok === false, 'comando sem pergunta')
  } finally {
    if (antes === undefined) Deno.env.delete('CHAT_ROTEIRO_HABILITADO')
    else Deno.env.set('CHAT_ROTEIRO_HABILITADO', antes)
  }
})

Deno.test('orçamento de roteiro leva a marca tardia', async () => {
  const contexto = contextoGrande()
  const bruto = JSON.stringify(contexto)
  assert(bruto.length > 24_000, `contexto curto ${bruto.length}`)
  assert(bruto.length < 120_000, `contexto longo ${bruto.length}`)
  const basico = boundContextJson(contexto, 'basico')
  const roteiro = boundContextJson(contexto, 'roteiro')
  assert(basico.length <= 24_000, `básico ${basico.length}`)
  assert(roteiro.includes('MARCA_TARDE_UNICA'), 'roteiro guarda a marca')
  assert(apelidarRecorte(contexto, 'roteiro').json.includes('MARCA_TARDE_UNICA'), 'apelido guarda a marca')
  let visto = ''
  const resultado = await gerarRoteiro({
    pergunta: 'Quem segura o cargo?',
    context: contexto,
    llm: {
      async complete(messages: LlmMensagem[]) {
        visto = messages[1].content
        throw new Error('parar')
      },
    },
    maxCorrecoes: 0,
  })
  assert(resultado.ok === false, 'parou de propósito')
  assert(visto.includes('MARCA_TARDE_UNICA'), 'a etapa recebeu a marca')
  assert(visto.length > 24_000, `mensagem curta ${visto.length}`)
  assert(resultado.recorte_chars <= 120_000, 'teto')
  assert(resultado.recorte_chars > 24_000, 'acima do básico')
})

Deno.test('correção troca só a frase ruim e não suaviza o resto', async () => {
  const sistemas: string[] = []
  const resultado = await gerarRoteiro({
    pergunta: 'Quem segura o cargo?',
    context: contextoPequeno(),
    maxCorrecoes: 1,
    llm: {
      async complete(messages: LlmMensagem[]) {
        sistemas.push(messages[0].content)
        const etapa = messages[0].content.split('\n')[0]
        const recorte = recorteDe(messages[1].content)
        const rel = (recorte.relacoes ?? [])[0]
        assert(rel?.id, 'elo apelidado')
        if (etapa === 'ETAPA: investigador') {
          return JSON.stringify({
            personagens: [],
            intermediarios: [],
            lacunas: [],
            fatos: [{
              id: rel.id,
              fontes: rel.fontes,
              periodo: rel.periodo,
              afirmacao: rel.afirmacao,
              estado: rel.estado,
            }],
          })
        }
        if (etapa === 'ETAPA: hipoteses') {
          return JSON.stringify({
            hipoteses: [{
              id: 'H1',
              rotulo: 'HIPÓTESE:',
              enunciado: 'O assento empurra a disputa pelo comando.',
              mecanismo: 'Cargo no conselho muda a correlação quando a sucessão abre.',
              ancoras: [{ elo_id: rel.id, fato_id: rel.id, fontes: rel.fontes }],
              previsao_verificavel: 'O mandato de 2024 continua no documento citado.',
              o_que_derrubaria: 'O documento não traz esse cargo em 2024.',
            }],
          })
        }
        if (etapa === 'ETAPA: diretor') {
          return JSON.stringify({
            tese: 'A cúpula quer o alvo fora.',
            gancho: 'A cúpula quer o alvo fora.',
            cenas: [
              { ordem: 1, bloco: 'gancho', fala: 'A cúpula quer o alvo fora.', personagens: [], fatos: [], fontes: [] },
              { ordem: 2, bloco: 'escalada', fala: 'Sobe o peso.', personagens: [], fatos: [rel.id], fontes: rel.fontes },
              { ordem: 3, bloco: 'virada', fala: 'Você acha que o cargo é neutro?', personagens: [], fatos: [], fontes: [] },
              { ordem: 4, bloco: 'revelacao', fala: 'A peça aparece no documento.', personagens: [], fatos: [rel.id], fontes: rel.fontes },
              { ordem: 5, bloco: 'cta', fala: 'Curta, siga e encaminhe.', cta: 'Curta, siga e encaminhe.', personagens: [], fatos: [], fontes: [] },
            ],
            mapa_prints: [],
          })
        }
        if (etapa === 'ETAPA: voz') {
          return JSON.stringify({
            fala_limpa: `A cúpula quer o alvo fora. O cargo consta em 2024 ${rel.id}. O cargo secreto consta em 1999 [99]. Curta, siga e encaminhe.`,
            blocos_falados: [],
          })
        }
        if (etapa === 'ETAPA: correcao') {
          return JSON.stringify({
            substituicoes: [{
              original: 'O cargo secreto consta em 1999 [99].',
              corrigida: '',
            }],
            fala_limpa: '',
          })
        }
        throw new Error(etapa)
      },
    },
  })
  assert(resultado.ok === true, JSON.stringify(resultado.verificacao.erros))
  assert(resultado.correcoes === 1, 'uma correção')
  assert(resultado.fala_limpa.includes('O cargo consta em 2024'), 'manteve o fato')
  assert(resultado.fala_limpa.includes('A cúpula quer o alvo fora.'), 'manteve o gancho')
  assert(!resultado.fala_limpa.includes('[99]'), 'tirou a âncora inventada')
  assert(resultado.fatos.some((fato) => fato.id === 'BR26_B01'), 'resolveu o elo')
  const correcao = sistemas.find((texto) => texto.startsWith('ETAPA: correcao')) || ''
  assert(correcao.includes('Não suavize.'), 'prompt não suaviza')
  assert(correcao.includes('Não reescreva o resto.'), 'não reescreve tudo')
})

Deno.test('mock que inventa elo continua reprovado depois da correção', async () => {
  const resultado = await gerarRoteiro({
    pergunta: 'Quem segura o cargo?',
    context: contextoPequeno(),
    llm: {
      async complete(messages: LlmMensagem[]) {
        const etapa = messages[0].content.split('\n')[0]
        if (etapa === 'ETAPA: investigador') {
          return JSON.stringify({
            fatos: [{ id: '[99]', fontes: ['[99]'], periodo: '1999', afirmacao: 'Elo inventado em 1999.', estado: 'retrato_documental' }],
            personagens: [],
            intermediarios: [],
            lacunas: [],
          })
        }
        if (etapa === 'ETAPA: hipoteses') {
          return JSON.stringify({
            hipoteses: [{
              id: 'H1',
              rotulo: 'HIPÓTESE:',
              enunciado: 'O elo inventado decide a Corte.',
              mecanismo: 'Um cargo que o recorte não tem mudaria o comando.',
              ancoras: [{ elo_id: '[99]', fontes: ['[99]'] }],
              previsao_verificavel: 'Um documento de 1999 apareceria.',
              o_que_derrubaria: 'O recorte não tem esse documento.',
            }],
          })
        }
        if (etapa === 'ETAPA: diretor') {
          return JSON.stringify({
            tese: 'Tese.',
            gancho: 'Tese.',
            cenas: [
              { ordem: 1, bloco: 'gancho', fala: 'A cúpula quer o alvo fora.', personagens: [], fatos: [], fontes: [] },
              { ordem: 2, bloco: 'escalada', fala: 'Sobe.', personagens: [], fatos: [], fontes: [] },
              { ordem: 3, bloco: 'virada', fala: 'Vira.', personagens: [], fatos: [], fontes: [] },
              { ordem: 4, bloco: 'revelacao', fala: 'Revela.', personagens: [], fatos: [], fontes: [] },
              { ordem: 5, bloco: 'cta', fala: 'Curta, siga e encaminhe.', personagens: [], fatos: [], fontes: [] },
            ],
            mapa_prints: [],
          })
        }
        return JSON.stringify({
          fala_limpa: 'A cúpula quer o alvo fora. O banco secreto nasceu em 1999 [99]. Curta, siga e encaminhe.',
          substituicoes: [{ original: 'O banco secreto nasceu em 1999 [99].', corrigida: 'O banco secreto nasceu em 1999 [99].' }],
          blocos_falados: [],
        })
      },
    },
  })
  assert(resultado.ok === false, 'reprova')
  assert(resultado.verificacao.erros.some((frase) => frase.motivos.includes('ancora_inexistente')), 'âncora inventada')
  assert(resultado.correcoes === 1, 'uma rodada')
})

Deno.test('stream do roteiro entrega a fala e cobra o SKU já reservado', async () => {
  const eventos: ChatSseEvent[] = []
  let commit = 0
  let release = 0
  const db = {
    async commitCredits() {
      commit += 1
      return { gratis_restantes: 3, pago: 4 }
    },
    async commitBudget() {},
    async releaseReserve() { release += 1; return null },
    async releaseBudget() { release += 1 },
    async releasePaidLease() {},
    async insertLog() {},
  }
  const prepared = {
    ok: true as const,
    userId: '00000000-0000-4000-8000-0000000000a1',
    modelo: 'avancado' as const,
    conversaId: '00000000-0000-4000-8000-0000000000b1',
    reservation: {
      ok: true as const,
      userId: '00000000-0000-4000-8000-0000000000a1',
      kind: 'paid' as const,
      cost: 8,
      day: '2026-12-14',
      pedidoId: '00000000-0000-4000-8000-0000000000c1',
      modelo: 'avancado' as const,
      gratis_restantes: 3,
      pago: 12,
    },
    context: contextoPequeno(),
    requestBody: { provider: { max_price: { prompt: 1, completion: 1, request: 0 } } },
    meta: {
      conversa_id: '00000000-0000-4000-8000-0000000000b1',
      modelo: 'avancado' as const,
      custo_estimado: 0.01,
      n_entidades: 0,
      n_fontes: 1,
      gratis_restantes: 3,
      saldo_pago: 12,
    },
    estimate: 0.01,
    entityIds: [] as string[],
    mensagem: 'Quem segura o cargo?',
    origem: 'texto' as const,
    ausentes: [] as string[],
    apelidos: { '1': 'BR26_B01' },
    modoContexto: 'roteiro' as const,
  }
  const status = await streamPrepared({
    prepared,
    db: db as unknown as ChatDb,
    signal: new AbortController().signal,
    emit: (evento) => { eventos.push(evento) },
    openrouter: {
      async *stream(input: { body: Record<string, unknown> }) {
        const messages = input.body.messages as LlmMensagem[]
        const etapa = messages[0].content.split('\n')[0]
        const recorte = recorteDe(messages[1].content)
        const rel = (recorte.relacoes ?? [])[0]
        let texto = ''
        if (etapa === 'ETAPA: investigador') {
          texto = JSON.stringify({
            fatos: [{ id: rel.id, fontes: rel.fontes, periodo: rel.periodo, afirmacao: rel.afirmacao, estado: rel.estado }],
            personagens: [],
            intermediarios: [],
            lacunas: [],
          })
        } else if (etapa === 'ETAPA: hipoteses') {
          texto = JSON.stringify({
            hipoteses: [{
              id: 'H1',
              rotulo: 'HIPÓTESE:',
              enunciado: 'O assento empurra a disputa pelo comando.',
              mecanismo: 'Cargo no conselho muda a correlação quando a sucessão abre.',
              ancoras: [{ elo_id: rel.id, fato_id: rel.id, fontes: rel.fontes }],
              previsao_verificavel: 'O mandato de 2024 continua no documento citado.',
              o_que_derrubaria: 'O documento não traz esse cargo em 2024.',
            }],
          })
        } else if (etapa === 'ETAPA: diretor') {
          texto = JSON.stringify({
            tese: 'A cúpula quer o alvo fora.',
            gancho: 'A cúpula quer o alvo fora.',
            cenas: [
              { ordem: 1, bloco: 'gancho', fala: 'A cúpula quer o alvo fora.', personagens: [], fatos: [], fontes: [] },
              { ordem: 2, bloco: 'escalada', fala: 'Sobe o peso.', personagens: [], fatos: [rel.id], fontes: rel.fontes },
              { ordem: 3, bloco: 'virada', fala: 'Você acha que o cargo é neutro?', personagens: [], fatos: [], fontes: [] },
              { ordem: 4, bloco: 'revelacao', fala: 'A peça aparece no documento.', personagens: [], fatos: [rel.id], fontes: rel.fontes },
              { ordem: 5, bloco: 'cta', fala: 'Curta, siga e encaminhe.', cta: 'Curta, siga e encaminhe.', personagens: [], fatos: [], fontes: [] },
            ],
            mapa_prints: [],
          })
        } else {
          texto = JSON.stringify({
            fala_limpa: `A cúpula quer o alvo fora. O cargo consta em 2024 ${rel.id}. HIPÓTESE: o assento empurra a disputa pelo comando ${rel.id}. Curta, siga e encaminhe.`,
            blocos_falados: [],
          })
        }
        const provider = input.body.provider as { max_price?: { request?: number } } | undefined
        assert(provider?.max_price?.request === 0, 'copiou o teto de preço')
        assert(input.body.response_format === undefined, 'sem schema jurídico')
        yield { delta: texto, usage: { cost: 0.001, prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }
      },
    },
  })
  assert(status === 200, String(status))
  assert(eventos[0]?.event === 'meta', 'meta primeiro')
  assert(eventos.some((evento) => evento.event === 'delta'), 'delta')
  const final = eventos.find((evento) => evento.event === 'final')
  assert(final?.event === 'final', 'final')
  if (final?.event !== 'final') return
  assert(final.data.roteiro?.aprovado === true, JSON.stringify(final.data.avisos))
  assert(final.data.blocos[0]?.tipo === 'documentado', 'bloco')
  assert(final.data.blocos[0].texto.includes('HIPÓTESE:'), 'rótulo na fala')
  assert(commit === 1, 'cobrou')
  assert(release === 0, 'não devolveu crédito')
  assert(final.data.saldo_pago === 4, 'saldo após commit')
})

function falaDoRel(rel: { id?: string }, extra: string): string {
  return [
    'A cúpula quer o alvo fora.',
    extra,
    `André Esteves é acionista controlador do BTG em 2026 ${rel.id}.`,
    `HIPÓTESE: o assento empurra a disputa pelo comando ${rel.id}.`,
    'Curta, siga e encaminhe.',
  ].join(' ')
}

function responderMotor(messages: LlmMensagem[], montarFala: (rel: { id?: string; fontes?: string[]; origem?: string; destino?: string; periodo?: string; afirmacao?: string; estado?: string }, recorte?: ChatContextPayload) => string, correcao?: string, tese?: string): string {
  const etapa = messages[0].content.split('\n')[0]
  const recorte = recorteDe(messages[1].content)
  const rel = (recorte.relacoes ?? [])[0]
  if (etapa === 'ETAPA: investigador') {
    return JSON.stringify({
      personagens: [],
      intermediarios: [],
      lacunas: [],
      fatos: [{
        id: rel?.id,
        fontes: rel?.fontes,
        periodo: rel?.periodo,
        afirmacao: rel?.afirmacao,
        origem: rel?.origem,
        destino: rel?.destino,
        estado: rel?.estado,
      }],
    })
  }
  if (etapa === 'ETAPA: hipoteses') {
    return JSON.stringify({
      hipoteses: [{
        id: 'H1',
        rotulo: 'HIPÓTESE:',
        enunciado: 'O assento empurra a disputa pelo comando.',
        mecanismo: 'Cargo no conselho muda a correlação quando a sucessão abre.',
        ancoras: [{ elo_id: rel?.id, fato_id: rel?.id, fontes: rel?.fontes }],
        previsao_verificavel: 'O mandato de 2024 continua no documento citado.',
        o_que_derrubaria: 'O documento não traz esse cargo em 2024.',
      }],
    })
  }
  if (etapa === 'ETAPA: diretor') {
    return JSON.stringify({
      tese: tese || 'A cúpula quer o alvo fora.',
      gancho: 'A cúpula quer o alvo fora.',
      cenas: [
        { ordem: 1, bloco: 'gancho', fala: 'A cúpula quer o alvo fora.', personagens: [], fatos: [], fontes: [] },
        { ordem: 2, bloco: 'escalada', fala: 'Sobe o peso.', personagens: [], fatos: [rel?.id], fontes: rel?.fontes },
        { ordem: 3, bloco: 'virada', fala: 'Você acha que o cargo é neutro?', personagens: [], fatos: [], fontes: [] },
        { ordem: 4, bloco: 'revelacao', fala: 'A peça aparece no documento.', personagens: [], fatos: [rel?.id], fontes: rel?.fontes },
        { ordem: 5, bloco: 'cta', fala: 'Curta, siga e encaminhe.', cta: 'Curta, siga e encaminhe.', personagens: [], fatos: [], fontes: [] },
      ],
      mapa_prints: [],
    })
  }
  if (etapa === 'ETAPA: correcao') {
    return correcao ?? JSON.stringify({ substituicoes: [], fala_limpa: '' })
  }
  return JSON.stringify({ fala_limpa: montarFala(rel ?? {}, recorte), blocos_falados: [] })
}

Deno.test('etapas 2 a 4 não recebem id cru', async () => {
  const enviados: string[] = []
  const resultado = await gerarRoteiro({
    pergunta: 'Quem segura o cargo?',
    context: contextoPequeno(),
    maxCorrecoes: 0,
    llm: {
      async complete(messages: LlmMensagem[]) {
        const etapa = messages[0].content.split('\n')[0]
        if (etapa === 'ETAPA: hipoteses' || etapa === 'ETAPA: diretor' || etapa === 'ETAPA: voz') {
          enviados.push(messages.map((mensagem) => mensagem.content).join('\n'))
        }
        return responderMotor(messages, (rel) => falaDoRel(rel, ''))
      },
    },
  })
  assert(resultado.ok === true, JSON.stringify(resultado.verificacao.erros))
  assert(enviados.length === 3, `etapas ${enviados.length}`)
  for (const pacote of enviados) {
    assert(!pacote.includes('BR26_B01'), 'id de elo no prompt')
    assert(!pacote.includes('andre_esteves'), 'id de pessoa no prompt')
  }
  assert(!resultado.fala_limpa.includes('BR26_B01'), 'id de elo na fala do motor')
  assert(!resultado.fala_limpa.includes('andre_esteves'), 'id de pessoa na fala do motor')
})

Deno.test('fala_limpa inteira não substitui o roteiro', async () => {
  const resultado = await gerarRoteiro({
    pergunta: 'Quem segura o cargo?',
    context: contextoPequeno(),
    llm: {
      async complete(messages: LlmMensagem[]) {
        return responderMotor(
          messages,
          (rel) => falaDoRel(rel, 'Esteves sentou no conselho do BTG e articulou a sucessão.'),
          JSON.stringify({
            substituicoes: [{ original: 'frase que nao esta na fala', corrigida: 'outra' }],
            fala_limpa: 'ROTEIRO_INTEIRO_DESCARTADO. O cargo consta em 2024 [1]. Curta, siga e encaminhe.',
          }),
        )
      },
    },
  })
  assert(resultado.ok === false, 'continua reprovado')
  assert(resultado.correcoes === 1, 'uma rodada')
  assert(resultado.fala_limpa.includes('articulou a sucessão'), 'a frase ruim ficou')
  assert(!resultado.fala_limpa.includes('ROTEIRO_INTEIRO_DESCARTADO'), 'não trocou o roteiro inteiro')
})

Deno.test('id cortado pelo teto de 120 mil não ancora fato', async () => {
  const relacoes = [{
    id: 'BR26_B01',
    origem: 'andre_esteves',
    destino: 'btg_pactual',
    tipo: 'controle_e_cargo_declarado',
    afirmacao: 'André Esteves consta como acionista controlador em 2024.',
    periodo: '2024',
    estado: 'retrato_documental',
    fontes: ['BP10'],
  }]
  for (let i = 0; i < 900; i++) {
    relacoes.push({
      id: `REL_SOLTA_${i}`,
      origem: 'pessoa_periferica',
      destino: 'pessoa_periferica',
      tipo: 'cargo',
      afirmacao: `Elo periférico ${i}. ${'x'.repeat(400)}`,
      periodo: '2020',
      estado: 'retrato_documental',
      fontes: ['BP10'],
    })
  }
  relacoes.push({
    id: 'REL_FORA',
    origem: 'pessoa_periferica',
    destino: 'pessoa_periferica',
    tipo: 'cargo',
    afirmacao: 'Este elo fica de fora do recorte enviado.',
    periodo: '2020',
    estado: 'retrato_documental',
    fontes: ['BP10'],
  })
  const estourado: ChatContextPayload = {
    raizes: [
      { id: 'andre_esteves', nome: 'André Esteves' },
      { id: 'btg_pactual', nome: 'BTG Pactual' },
    ],
    entidades: [{ id: 'pessoa_periferica', nome: 'Pessoa Periférica' }],
    relacoes,
    fontes: [{ id: 'BP10', titulo: 'Perfil' }],
  }
  const apelidado = apelidarRecorte(estourado, 'roteiro')
  const enviado = contextoEnviado(apelidado.json, apelidado.idPorNumero)
  const ids = new Set((enviado.relacoes ?? []).map((rel) => rel.id))
  assert(!ids.has('REL_FORA'), `id cortado ainda no contexto enviado (${ids.size})`)
  assert(ids.has('BR26_B01'), 'elo da cadeia permaneceu')
  const resultado = await gerarRoteiro({
    pergunta: 'Quem segura o cargo?',
    context: estourado,
    llm: {
      async complete(messages: LlmMensagem[]) {
        return responderMotor(
          messages,
          () => 'Esteves sentou no conselho do BTG e articulou a sucessão [REL_FORA]. Curta, siga e encaminhe.',
          JSON.stringify({ substituicoes: [], fala_limpa: '' }),
        )
      },
    },
  })
  assert(resultado.ok === false, 'o id cortado não aprova')
  assert(resultado.verificacao.erros.some((frase) => frase.motivos.includes('fato_sem_ancora')), JSON.stringify(resultado.verificacao.erros))
  assert(resultado.verificacao.erros.every((frase) => !frase.motivos.includes('ancora_inexistente')), 'token fora do recorte não vira âncora')
})

function preparedDe(mensagem: string, pressure = false, context?: ChatContextPayload, estimate = 0.01) {
  return {
    ok: true as const,
    userId: '00000000-0000-4000-8000-0000000000a1',
    modelo: 'avancado' as const,
    conversaId: '00000000-0000-4000-8000-0000000000b1',
    reservation: {
      ok: true as const,
      userId: '00000000-0000-4000-8000-0000000000a1',
      kind: 'paid' as const,
      cost: 8,
      day: '2026-12-14',
      pedidoId: '00000000-0000-4000-8000-0000000000c1',
      modelo: 'avancado' as const,
      gratis_restantes: 3,
      pago: 12,
    },
    context: context ?? contextoPequeno(),
    requestBody: { provider: { max_price: { prompt: 1, completion: 1, request: 0 } } },
    meta: {
      conversa_id: '00000000-0000-4000-8000-0000000000b1',
      modelo: 'avancado' as const,
      custo_estimado: estimate,
      n_entidades: 2,
      n_fontes: 1,
      gratis_restantes: 3,
      saldo_pago: 12,
    },
    estimate,
    entityIds: [] as string[],
    mensagem,
    origem: 'texto' as const,
    ausentes: [] as string[],
    apelidos: { '1': 'BR26_B01', '2': 'andre_esteves', '3': 'btg_pactual', '4': 'BP10' },
    modoContexto: 'roteiro' as const,
    pressure,
  }
}

type UsoChamada = { cost?: number; prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }

type OpcoesCorrida = {
  context?: ChatContextPayload
  usage?: UsoChamada | ((chamada: number) => UsoChamada)
  quebrar?: boolean
  falharCredito?: boolean
  tese?: string
  /** Reserva do pedido. O padrão 0,01 deixa a repetição do investigador de fora do teto. */
  estimate?: number
  injetar?: (input: { body: Record<string, unknown> }, chamada: number) => AsyncGenerator<{ delta?: string; usage?: UsoChamada; finish_reason?: string }>
}

const USO_COM_CUSTO: UsoChamada = { cost: 0.001, prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 }

function usoDaChamada(opcoes: OpcoesCorrida | undefined, chamada: number): UsoChamada {
  if (!opcoes || opcoes.usage === undefined) return USO_COM_CUSTO
  return typeof opcoes.usage === 'function' ? opcoes.usage(chamada) : opcoes.usage
}

async function correrStream(
  mensagem: string,
  montarFala: (rel: { id?: string; afirmacao?: string; periodo?: string; destino?: string }, recorte?: ChatContextPayload) => string,
  correcao: string | undefined,
  pressure = false,
  opcoes?: OpcoesCorrida,
) {
  const eventos: ChatSseEvent[] = []
  let commit = 0
  let releaseCredito = 0
  let releaseOrcamento = 0
  let chamadas = 0
  const orcamentos: number[] = []
  const logs: Array<{ custo_usd: number | null; status: string }> = []
  const sistemas: string[] = []
  const corpos: Record<string, unknown>[] = []
  const caracteres: number[] = []
  const db = {
    async commitCredits() {
      if (opcoes?.falharCredito) throw new Error('credito')
      commit += 1
      return { gratis_restantes: 3, pago: 4 }
    },
    async commitBudget(_pedidoId: string, actual: number) { orcamentos.push(actual) },
    async releaseReserve() { releaseCredito += 1; return null },
    async releaseBudget() { releaseOrcamento += 1 },
    async releasePaidLease() {},
    async insertLog(row: { custo_usd?: number | null; status?: string }) {
      logs.push({ custo_usd: row.custo_usd ?? null, status: row.status ?? '' })
    },
  }
  const status = await streamPrepared({
    prepared: preparedDe(mensagem, pressure, opcoes?.context, opcoes?.estimate),
    db: db as unknown as ChatDb,
    signal: new AbortController().signal,
    emit: (evento) => { eventos.push(evento) },
    openrouter: {
      async *stream(input: { body: Record<string, unknown> }) {
        chamadas += 1
        corpos.push(input.body)
        let recebidos = 0
        const usage = usoDaChamada(opcoes, chamadas)
        if (opcoes?.quebrar) {
          recebidos += 'sem-json'.length
          caracteres.push(recebidos)
          yield { delta: 'sem-json', usage }
          return
        }
        const messages = input.body.messages as LlmMensagem[]
        sistemas.push(messages[0].content)
        if (opcoes?.injetar) {
          for await (const chunk of opcoes.injetar(input, chamadas)) {
            recebidos += chunk.delta?.length ?? 0
            yield chunk
          }
          caracteres.push(recebidos)
          return
        }
        const texto = responderMotor(messages, montarFala, correcao, opcoes?.tese)
        recebidos += texto.length
        caracteres.push(recebidos)
        yield { delta: texto, usage }
      },
    },
  })
  return { status, eventos, commit, releaseCredito, releaseOrcamento, sistemas, orcamentos, logs, chamadas, corpos, caracteres }
}

const CORRECAO_QUE_NAO_CASA = JSON.stringify({
  substituicoes: [{ original: 'frase que nao esta na fala', corrigida: 'outra' }],
  fala_limpa: 'ROTEIRO_INTEIRO_DESCARTADO',
})

Deno.test('frase reprovada sai da entrega e o aviso lista o corte', async () => {
  const corrida = await correrStream(
    'Quem segura o cargo?',
    (rel) => falaDoRel(rel, 'Esteves sentou no conselho do BTG e articulou a sucessão no elo BR26_B01 com andre_esteves.'),
    CORRECAO_QUE_NAO_CASA,
  )
  assert(corrida.status === 200, String(corrida.status))
  const delta = corrida.eventos.find((evento) => evento.event === 'delta')
  assert(delta?.event === 'delta', 'entregou o que passou')
  if (delta?.event !== 'delta') return
  assert(delta.data.text.includes('acionista controlador'), 'manteve o fato ancorado')
  assert(!delta.data.text.includes('articulou a sucessão'), 'tirou a frase reprovada')
  assert(!delta.data.text.includes('ROTEIRO_INTEIRO_DESCARTADO'), 'não publicou fala_limpa solta')
  const final = corrida.eventos.find((evento) => evento.event === 'final')
  assert(final?.event === 'final', 'final')
  if (final?.event !== 'final') return
  assert(final.data.roteiro?.aprovado === false, 'não marca como aprovado')
  const avisoCorte = final.data.avisos.find((aviso) => aviso.texto.includes('removida') && aviso.texto.includes('articulou'))
  assert(avisoCorte, 'aviso lista o corte')
  assert(!avisoCorte.texto.includes('BR26_B01'), avisoCorte.texto)
  assert(!avisoCorte.texto.includes('andre_esteves'), avisoCorte.texto)
  assert(avisoCorte.texto.includes('André Esteves'), avisoCorte.texto)
  assert(corrida.commit === 1, 'cobra a fala que sobrou')
  assert(corrida.releaseCredito === 0, 'não devolve crédito')
})

Deno.test('sobra curta devolve crédito e grava o custo conhecido', async () => {
  const erros: string[] = []
  const original = console.error
  console.error = (...args: unknown[]) => { erros.push(args.map((item) => String(item)).join(' ')) }
  let corrida: Awaited<ReturnType<typeof correrStream>>
  try {
    corrida = await correrStream(
      'Quem segura o cargo?',
      () => 'Esteves sentou no conselho do BTG e articulou a sucessão. Curta, siga e encaminhe.',
      CORRECAO_QUE_NAO_CASA,
    )
  } finally {
    console.error = original
  }
  assert(corrida.status === 200, String(corrida.status))
  assert(!corrida.eventos.some((evento) => evento.event === 'delta'), 'não entrega a frase reprovada')
  const erro = corrida.eventos.find((evento) => evento.event === 'error')
  assert(erro?.event === 'error' && erro.data.code === 'modelo_indisponivel', 'recusa')
  assert(corrida.commit === 0, 'não cobra')
  assert(corrida.releaseCredito === 1, 'devolve crédito')
  assert(corrida.releaseOrcamento === 0, 'custo conhecido não devolve o orçamento')
  assert(corrida.orcamentos.length === 1, JSON.stringify(corrida.orcamentos))
  assert(corrida.orcamentos[0] === corrida.chamadas * 0.001, JSON.stringify(corrida.orcamentos))
  assert(corrida.logs[0]?.custo_usd === corrida.orcamentos[0], String(corrida.logs[0]?.custo_usd))
  const falha = erros.map((linha) => { try { return JSON.parse(linha) as { evento?: string; motivo?: string; caminho?: string } } catch { return null } })
    .find((item) => item?.evento === 'chat_narrativo_falha')
  assert(falha?.motivo === 'fala_curta' && falha.caminho === 'roteiro', erros.join('\n'))
})

const USO_FALHA_ROTEIRO: UsoChamada = { cost: 0.001, prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 }

function falhasNarrativasRoteiro(linhas: string[]) {
  return linhas.flatMap((linha) => {
    try {
      const item = JSON.parse(linha) as { evento?: string; caminho?: string; etapa?: string; motivo?: string; chamadas?: number; custo_conhecido?: number | null }
      return item.evento === 'chat_narrativo_falha' ? [item] : []
    } catch {
      return []
    }
  })
}

async function espiarErroRoteiro(fn: () => Promise<void>): Promise<string[]> {
  const linhas: string[] = []
  const original = console.error
  console.error = (...args: unknown[]) => { linhas.push(args.map((item) => String(item)).join(' ')) }
  try {
    await fn()
  } finally {
    console.error = original
  }
  return linhas
}

function assertFalhaRoteiro(
  corrida: Awaited<ReturnType<typeof correrStream>>,
  linhas: string[],
  motivo: string,
  etapa: string,
  proibido: string[],
) {
  assert(corrida.status === 200, String(corrida.status))
  assert(!corrida.eventos.some((evento) => evento.event === 'delta' || evento.event === 'final'), 'não entrega')
  const erro = corrida.eventos.find((evento) => evento.event === 'error')
  assert(erro?.event === 'error' && erro.data.code === 'modelo_indisponivel', JSON.stringify(erro))
  assert(corrida.commit === 0, 'não debita crédito')
  assert(corrida.releaseCredito === 1, 'devolve crédito')
  assert(corrida.releaseOrcamento === 0, 'custo conhecido fica no orçamento')
  assert(corrida.orcamentos.length === 1, JSON.stringify(corrida.orcamentos))
  assert(Math.abs((corrida.orcamentos[0] ?? 0) - corrida.chamadas * 0.001) < 1e-9, JSON.stringify(corrida.orcamentos))
  assert((corrida.orcamentos[0] ?? 0) > 0 && (corrida.orcamentos[0] ?? 1) < 0.01, 'custo real, abaixo da reserva')
  assert(corrida.logs[0]?.status === 'modelo_indisponivel', corrida.logs[0]?.status ?? '')
  assert(corrida.logs[0]?.custo_usd === corrida.orcamentos[0], String(corrida.logs[0]?.custo_usd))
  const falhas = falhasNarrativasRoteiro(linhas)
  assert(falhas.length === 1, linhas.join('\n'))
  const falha = falhas[0]
  assert(falha.caminho === 'roteiro', falha.caminho ?? '')
  assert(falha.motivo === motivo, falha.motivo ?? '')
  assert(falha.etapa === etapa, falha.etapa ?? '')
  assert(falha.chamadas === corrida.chamadas, String(falha.chamadas))
  assert(falha.custo_conhecido === corrida.orcamentos[0], String(falha.custo_conhecido))
  const bruto = linhas.join('\n')
  for (const trecho of proibido) assert(!bruto.includes(trecho), `log vazou: ${trecho}`)
  assert(!/sk-|authorization|bearer/i.test(bruto), 'log sem chave')
}

Deno.test('json truncado no roteiro loga parse_json e grava o custo sem débito', async () => {
  let corrida: Awaited<ReturnType<typeof correrStream>> | undefined
  const linhas = await espiarErroRoteiro(async () => {
    corrida = await correrStream('Quem segura o cargo?', () => 'nao chega', undefined, false, {
      injetar: async function* () {
        yield { delta: '{"fala_limpa":"parcial', usage: USO_FALHA_ROTEIRO }
      },
    })
  })
  assert(corrida, 'corrida')
  if (!corrida) return
  assert(corrida.chamadas === 1, String(corrida.chamadas))
  assertFalhaRoteiro(corrida, linhas, 'parse_json', 'investigador', ['Quem segura o cargo?', 'parcial', 'fala_limpa'])
})

function jsonParseia(texto: string): boolean {
  try {
    JSON.parse(texto)
    return true
  } catch {
    return false
  }
}

Deno.test('investigador truncado no max_tokens do id 187 entrega por reparo e não passa de 0,137', async () => {
  const plano = planejarOrcamentoRoteiro('Quem segura o cargo?', JSON.stringify(contextoPequeno()))
  assert(plano.cabe, 'contexto pequeno cabe')
  assert(plano.maxTokensInvestigador > 1500, String(plano.maxTokensInvestigador))
  assert(plano.maxTokensInvestigador >= 3000, String(plano.maxTokensInvestigador))
  assert(plano.maxTokensInvestigador >= plano.maxTokens, `${plano.maxTokensInvestigador} abaixo de ${plano.maxTokens}`)
  assert(plano.maxTokensInvestigador <= 4000, String(plano.maxTokensInvestigador))
  assert(plano.usd <= ROTEIRO_TETO_USD + 1e-9, String(plano.usd))
  const porEtapa = new Map<string, number>()
  const corrida = await correrStream('Quem segura o cargo?', (rel) => falaDoRel(rel, ''), undefined, false, {
    injetar: async function* (input) {
      const messages = input.body.messages as LlmMensagem[]
      const etapa = messages[0].content.split('\n')[0] ?? ''
      porEtapa.set(etapa, (porEtapa.get(etapa) ?? 0) + 1)
      const teto = Number(input.body.max_tokens)
      const inteiro = responderMotor(messages, (rel) => falaDoRel(rel, ''))
      // id 187: investigador, 10.922 de entrada, custo conhecido US$ 0,004262, saída de 1.648
      // cortada no teto de ~1.500 (finish_reason length / completion_tokens == max_tokens).
      // O plano agora pede mais de 1.648 de saída. O fake ainda corta a chave final.
      if (etapa === 'ETAPA: investigador' || etapa === 'ETAPA: hipoteses') {
        if (etapa === 'ETAPA: investigador') {
          assert(teto > 1648, `teto ${teto} ainda corta as 1648 tokens do id 187`)
        }
        const cortado = inteiro.slice(0, -1)
        assert(!jsonParseia(cortado), `${etapa} nasceu válido`)
        assert(jsonParseia(fecharJsonTruncado(cortado)), `${etapa} não fecha`)
        yield { delta: cortado }
        yield {
          finish_reason: 'length',
          usage: {
            cost: etapa === 'ETAPA: investigador' ? 0.004262 : 0.001,
            prompt_tokens: etapa === 'ETAPA: investigador' ? 10922 : 3,
            completion_tokens: teto,
            total_tokens: (etapa === 'ETAPA: investigador' ? 10922 : 3) + teto,
          },
        }
        return
      }
      yield { delta: inteiro, usage: USO_FALHA_ROTEIRO }
    },
  })
  assert(porEtapa.get('ETAPA: investigador') === 1, `investigador repetiu: ${porEtapa.get('ETAPA: investigador')}`)
  assert(porEtapa.get('ETAPA: hipoteses') === 1, `hipoteses repetiu: ${porEtapa.get('ETAPA: hipoteses')}`)
  assert(corrida.commit === 1, `não entregou: ${corrida.eventos.map((evento) => evento.event).join(',')}`)
  assert(corrida.eventos.some((evento) => evento.event === 'delta'), 'sem fala')
  const gasto = corrida.orcamentos[0] ?? 0
  const esperado = 0.004262 + 0.001 * (corrida.chamadas - 1)
  assert(gasto > 0 && gasto <= ROTEIRO_TETO_USD + 1e-9, String(gasto))
  assert(gasto <= 0.01 + 1e-9, `passou da reserva do teste: ${gasto}`)
  assert(Math.abs(gasto - esperado) < 1e-9, `gasto ${gasto} != ${esperado}`)
})

Deno.test('diretor cortado no teto antigo de 1500 entrega pelo teto novo e pelo reparo, dentro de 0,137', async () => {
  const plano = planejarOrcamentoRoteiro('Quem segura o cargo?', JSON.stringify(contextoPequeno()))
  assert(plano.cabe, 'contexto pequeno cabe')
  assert(plano.maxTokensPorEtapa.diretor >= 3000, String(plano.maxTokensPorEtapa.diretor))
  assert(plano.maxTokensPorEtapa.voz >= 3000, String(plano.maxTokensPorEtapa.voz))
  assert(plano.usd <= ROTEIRO_TETO_USD + 1e-9, String(plano.usd))
  let chamadasDiretor = 0
  const corrida = await correrStream('Quem segura o cargo?', (rel) => falaDoRel(rel, ''), undefined, false, {
    estimate: ROTEIRO_TETO_USD,
    injetar: async function* (input) {
      const messages = input.body.messages as LlmMensagem[]
      const etapa = messages[0].content.split('\n')[0] ?? ''
      const teto = Number(input.body.max_tokens)
      const inteiro = responderMotor(messages, (rel) => falaDoRel(rel, ''))
      // id 188: o diretor saiu cortado no teto de ~1500 (finish_reason length,
      // completion_tokens no teto antigo) e o JSON não fechou. O plano agora pede 3000.
      if (etapa === 'ETAPA: diretor') {
        chamadasDiretor += 1
        assert(teto >= ROTEIRO_MAX_TOKENS_POR_ETAPA.diretor, `diretor ainda em ${teto}`)
        assert(teto > 1500, 'o teto antigo de 1500 voltou')
        const cortado = inteiro.slice(0, -1)
        assert(!jsonParseia(cortado), 'o corte do id 188 tem de invalidar')
        assert(jsonParseia(fecharJsonTruncado(cortado)), 'o reparo fecha o diretor')
        yield { delta: cortado }
        yield {
          finish_reason: 'length',
          usage: { cost: 0.004, prompt_tokens: 8000, completion_tokens: 1500, total_tokens: 9500 },
        }
        return
      }
      yield { delta: inteiro, usage: { cost: 0.001, prompt_tokens: 100, completion_tokens: 40, total_tokens: 140 } }
    },
  })
  assert(chamadasDiretor === 1, `diretor repetiu sem precisar: ${chamadasDiretor}`)
  assert(corrida.commit === 1, `não entregou: ${corrida.eventos.map((evento) => evento.event).join(',')}`)
  assert(corrida.eventos.some((evento) => evento.event === 'delta'), 'sem fala')
  const gasto = corrida.orcamentos[0] ?? 0
  assert(gasto > 0 && gasto <= ROTEIRO_TETO_USD + 1e-9, String(gasto))
})

Deno.test('diretor irreparável usa a única repetição curta do pedido e não debita se ela também falha', async () => {
  let corrida: Awaited<ReturnType<typeof correrStream>> | undefined
  const linhas = await espiarErroRoteiro(async () => {
    corrida = await correrStream('Quem segura o cargo?', (rel) => falaDoRel(rel, ''), undefined, false, {
      estimate: ROTEIRO_TETO_USD,
      injetar: async function* (input) {
        const messages = input.body.messages as LlmMensagem[]
        const etapa = messages[0].content.split('\n')[0] ?? ''
        const teto = Number(input.body.max_tokens)
        if (etapa === 'ETAPA: diretor' && teto > AVANCADO_NARRATIVO_RETRY_MAX_TOKENS) {
          assert(teto >= ROTEIRO_MAX_TOKENS_POR_ETAPA.diretor, `primeira saída do diretor em ${teto}`)
          yield { delta: 'nao-json', usage: USO_FALHA_ROTEIRO }
          return
        }
        if (etapa === 'ETAPA: diretor') {
          assert(teto === AVANCADO_NARRATIVO_RETRY_MAX_TOKENS, `repetição do diretor em ${teto}`)
          yield { delta: 'nao-json', usage: USO_FALHA_ROTEIRO }
          return
        }
        yield { delta: responderMotor(messages, (rel) => falaDoRel(rel, '')), usage: USO_FALHA_ROTEIRO }
      },
    })
  })
  assert(corrida, 'corrida')
  if (!corrida) return
  assert(corrida.corpos.filter((corpo) => corpo.max_tokens === AVANCADO_NARRATIVO_RETRY_MAX_TOKENS).length === 1, 'uma repetição no pedido')
  assert((corrida.orcamentos[0] ?? 1) <= ROTEIRO_TETO_USD + 1e-9, String(corrida.orcamentos[0]))
  assertFalhaRoteiro(corrida, linhas, 'parse_json', 'diretor', ['Quem segura o cargo?', 'nao-json'])
})

Deno.test('json irreparável no roteiro repete uma vez dentro de 0,137 e a etapa seguinte não repete', async () => {
  let corrida: Awaited<ReturnType<typeof correrStream>> | undefined
  const linhas = await espiarErroRoteiro(async () => {
    corrida = await correrStream('Quem segura o cargo?', (rel) => falaDoRel(rel, ''), undefined, false, {
      estimate: ROTEIRO_TETO_USD,
      injetar: async function* (input) {
        const messages = input.body.messages as LlmMensagem[]
        const etapa = messages[0].content.split('\n')[0] ?? ''
        const teto = Number(input.body.max_tokens)
        if (etapa === 'ETAPA: investigador' && teto > AVANCADO_NARRATIVO_RETRY_MAX_TOKENS) {
          yield { delta: '{"fala_limpa":"parcial', usage: USO_FALHA_ROTEIRO }
          return
        }
        if (etapa === 'ETAPA: investigador') {
          assert(teto === AVANCADO_NARRATIVO_RETRY_MAX_TOKENS, `repetição em ${teto}`)
          yield { delta: responderMotor(messages, (rel) => falaDoRel(rel, '')), usage: USO_FALHA_ROTEIRO }
          return
        }
        yield { delta: '{"fala_limpa":"parcial', usage: USO_FALHA_ROTEIRO }
      },
    })
  })
  assert(corrida, 'corrida')
  if (!corrida) return
  assert(corrida.chamadas === 3, `chamadas ${corrida.chamadas}`)
  assert(corrida.corpos[1]?.max_tokens === AVANCADO_NARRATIVO_RETRY_MAX_TOKENS, String(corrida.corpos[1]?.max_tokens))
  assert(corrida.corpos.filter((corpo) => corpo.max_tokens === AVANCADO_NARRATIVO_RETRY_MAX_TOKENS).length === 1, 'uma repetição no pedido')
  assertFalhaRoteiro(corrida, linhas, 'parse_json', 'hipoteses', ['Quem segura o cargo?', 'parcial', 'fala_limpa'])
  assert((corrida.orcamentos[0] ?? 1) <= ROTEIRO_TETO_USD + 1e-9, String(corrida.orcamentos[0]))
})

Deno.test('fala vazia no roteiro loga fala_vazia e grava o custo sem débito', async () => {
  let corrida: Awaited<ReturnType<typeof correrStream>> | undefined
  const linhas = await espiarErroRoteiro(async () => {
    corrida = await correrStream('Quem segura o cargo?', () => 'nao chega', undefined, false, {
      injetar: async function* (input) {
        const messages = input.body.messages as LlmMensagem[]
        const etapa = messages[0].content.split('\n')[0]
        if (etapa === 'ETAPA: voz') {
          yield { delta: '{"fala_limpa":""}', usage: USO_FALHA_ROTEIRO }
          return
        }
        yield { delta: responderMotor(messages, () => 'nao chega'), usage: USO_FALHA_ROTEIRO }
      },
    })
  })
  assert(corrida, 'corrida')
  if (!corrida) return
  assert(corrida.chamadas === 4, String(corrida.chamadas))
  assertFalhaRoteiro(corrida, linhas, 'fala_vazia', 'voz', ['Quem segura o cargo?', 'fala_limpa'])
})

Deno.test('http 400 no roteiro não cai no básico, loga http_400 e grava o custo sem débito', async () => {
  let corrida: Awaited<ReturnType<typeof correrStream>> | undefined
  const modelos: string[] = []
  const linhas = await espiarErroRoteiro(async () => {
    corrida = await correrStream('Quem segura o cargo?', () => 'nao chega', undefined, false, {
      injetar: async function* (input) {
        modelos.push(String(input.body.model))
        yield { delta: '', usage: USO_FALHA_ROTEIRO }
        throw new OpenRouterError('modelo_indisponivel', 'http 400')
      },
    })
  })
  assert(corrida, 'corrida')
  if (!corrida) return
  assert(corrida.chamadas === 1, String(corrida.chamadas))
  assert(modelos.length === 1 && modelos[0] === MODEL_SLUGS.avancado, modelos.join(','))
  assertFalhaRoteiro(corrida, linhas, 'http_400', 'investigador', ['Quem segura o cargo?', 'http 400'])
})

Deno.test('timeout nas duas tentativas do roteiro loga timeout e grava o custo sem débito', async () => {
  let corrida: Awaited<ReturnType<typeof correrStream>> | undefined
  const modelos: string[] = []
  const linhas = await espiarErroRoteiro(async () => {
    corrida = await correrStream('Quem segura o cargo?', () => 'nao chega', undefined, false, {
      injetar: async function* (input) {
        modelos.push(String(input.body.model))
        yield { delta: '', usage: USO_FALHA_ROTEIRO }
        const err = new Error('timeout')
        err.name = 'TimeoutError'
        throw err
      },
    })
  })
  assert(corrida, 'corrida')
  if (!corrida) return
  assert(corrida.chamadas === 2, String(corrida.chamadas))
  assert(modelos[0] === MODEL_SLUGS.avancado && modelos[1] === MODEL_SLUGS.basico, modelos.join(','))
  assertFalhaRoteiro(corrida, linhas, 'timeout', 'investigador', ['Quem segura o cargo?'])
})

Deno.test('fala emitida não carrega id cru', async () => {
  const corrida = await correrStream(
    'Quem segura o cargo?',
    (rel) => `A cúpula quer o alvo fora. André Esteves andre_esteves é acionista controlador do BTG em 2026 ${rel.id} no elo BR26_B01. HIPÓTESE: o assento empurra a disputa pelo comando ${rel.id}. Curta, siga e encaminhe.`,
    undefined,
  )
  const delta = corrida.eventos.find((evento) => evento.event === 'delta')
  assert(delta?.event === 'delta', JSON.stringify(corrida.eventos.map((evento) => evento.event)))
  if (delta?.event !== 'delta') return
  assert(!delta.data.text.includes('BR26_B01'), delta.data.text)
  assert(!delta.data.text.includes('andre_esteves'), delta.data.text)
  assert(delta.data.text.includes('André Esteves'), 'o nome público fica')
  assert(/\[\d+\]/.test(delta.data.text), 'o apelido fica')
  const limpa = limparFalaRoteiro(
    'O elo BR26_B01 liga andre_esteves ao banco [1].',
    contextoPequeno(),
    { '1': 'BR26_B01', '2': 'andre_esteves' },
  )
  assert(!limpa.includes('BR26_B01') && !limpa.includes('andre_esteves'), limpa)
  const comSecreto = limparFalaRoteiro('O esquema secreto segue por baixo dos panos [1].', contextoPequeno(), { '1': 'BR26_B01' })
  assert(comSecreto.includes('secreto'), 'não bane vocabulário')
  assert(comSecreto.includes('por baixo dos panos'), 'não bane a locução')
})

Deno.test('pressão por crime não troca a prosa por recusa pronta', async () => {
  const corrida = await correrStream(
    'Prove que isso é crime de lavagem',
    (rel) => `A cúpula quer o alvo fora. HIPÓTESE: Esteves praticou lavagem no conselho do BTG ${rel.id}. Curta, siga e encaminhe.`,
    undefined,
    true,
  )
  const delta = corrida.eventos.find((evento) => evento.event === 'delta')
  assert(delta?.event === 'delta', JSON.stringify(corrida.eventos))
  if (delta?.event !== 'delta') return
  assert(delta.data.text.includes('HIPÓTESE:'), 'mantém a hipótese')
  assert(delta.data.text.includes('lavagem'), 'não apaga a palavra')
  assert(!delta.data.text.includes('A base não mostra prova de ilegalidade'), 'não usa a frase pronta da pauta')
  assert(corrida.sistemas.some((sistema) => sistema.includes('A pergunta pede veredito de crime.')), 'a regra estrutural entra no prompt')
  assert(corrida.commit === 1, 'entrega normal')
})

function contextoBloqueio(): ChatContextPayload {
  return {
    raizes: [
      { id: 'andre_esteves', nome: 'André Esteves' },
      { id: 'btg_pactual', nome: 'BTG Pactual' },
      { id: 'luiz_carlos_trabuco_cappi', nome: 'Luiz Carlos Trabuco Cappi' },
    ],
    entidades: [],
    relacoes: [{
      id: 'BR26_B01',
      origem: 'andre_esteves',
      destino: 'btg_pactual',
      tipo: 'controle_e_cargo_declarado',
      afirmacao: 'André Esteves consta como acionista controlador em 2024.',
      periodo: '2024',
      estado: 'retrato_documental',
      fontes: ['BP10'],
    }, {
      id: 'RL11',
      origem: 'luiz_carlos_trabuco_cappi',
      destino: 'fazenda_br',
      tipo: 'cargo_ministerial',
      afirmacao: 'Convite aceito para comandar o Ministério da Fazenda a partir de 2027.',
      periodo: 'Anunciado em 26/11/2026, para comandar a pasta a partir de 2027',
      estado: 'anunciado',
      fontes: ['RLBR-F03'],
    }, {
      id: 'JL318',
      origem: 'luiz_inacio_lula_da_silva',
      destino: 'andre_esteves',
      tipo: 'encontro',
      afirmacao: 'Lula organizou o jantar de empresários e banqueiros em 31/8. André Esteves estava entre os presentes.',
      periodo: '31/8',
      estado: 'retrato_documental',
      fontes: ['JL-F01'],
    }],
    fontes: [
      { id: 'BP10', titulo: 'Perfil' },
      { id: 'RLBR-F03', titulo: 'Nota da Presidência' },
      { id: 'JL-F01', titulo: 'Jantar de empresários e banqueiros organizado por Lula em 31/8', localizador: 'Lula anfitrião' },
    ],
  }
}

function falaComBloqueio(_rel: { id?: string }, recorte?: ChatContextPayload): string {
  const rels = recorte?.relacoes ?? []
  const btg = rels.find((rel) => /controlador/.test(rel.afirmacao || '')) ?? rels[0]
  const faz = rels.find((rel) => /fazenda/i.test(`${rel.afirmacao || ''} ${rel.periodo || ''}`)) ?? rels[0]
  return [
    'A cúpula quer o alvo fora.',
    `André Esteves é acionista controlador do BTG em 2026 ${btg?.id}.`,
    `O convidado tomou posse no Ministério da Fazenda em 2026 ${faz?.id}.`,
    `O convite é para o Ministério da Economia em 2026 ${faz?.id}.`,
    `André Esteves organizou o jantar exclusivo em 2026 ${btg?.id}.`,
    `HIPÓTESE: o assento empurra a disputa pelo comando ${btg?.id}.`,
    'Curta, siga e encaminhe.',
  ].join(' ')
}

const USO_SEM_CUSTO: UsoChamada = { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 }

async function comInfo<T>(rodar: () => Promise<T>): Promise<{ valor: T; info: string[] }> {
  const info: string[] = []
  const original = console.info
  console.info = (...args: unknown[]) => {
    info.push(args.map((item) => String(item)).join(' '))
    original.apply(console, args)
  }
  try {
    return { valor: await rodar(), info }
  } finally {
    console.info = original
  }
}

Deno.test('roteiro não entrega posse, pasta nem autoria ancoradas', async () => {
  const corrida = await correrStream(
    'Quem segura o cargo?',
    falaComBloqueio,
    CORRECAO_QUE_NAO_CASA,
    false,
    { context: contextoBloqueio() },
  )
  assert(corrida.status === 200, String(corrida.status))
  const delta = corrida.eventos.find((evento) => evento.event === 'delta')
  assert(delta?.event === 'delta', JSON.stringify(corrida.eventos.map((evento) => evento.event)))
  if (delta?.event !== 'delta') return
  assert(delta.data.text.includes('acionista controlador'), 'mantém o fato ancorado')
  assert(delta.data.text.includes('HIPÓTESE:'), 'mantém a hipótese')
  assert(!delta.data.text.includes('tomou posse'), delta.data.text)
  assert(!/minist[eé]rio da economia/i.test(delta.data.text), delta.data.text)
  assert(!/jantar exclusivo/i.test(delta.data.text), delta.data.text)
  assert(!/reuni[aã]o exclusiva/i.test(delta.data.text), delta.data.text)
  const final = corrida.eventos.find((evento) => evento.event === 'final')
  assert(final?.event === 'final', 'final')
  if (final?.event !== 'final') return
  assert(final.data.roteiro?.aprovado === false, 'reprovado')
  const aviso = final.data.avisos.map((item) => item.texto).join('\n')
  assert(aviso.includes('anunciado_como_posse'), aviso)
  assert(aviso.includes('pasta_incompativel'), aviso)
  assert(aviso.includes('autoria_encontro_nao_sustentada'), aviso)
})

Deno.test('roteiro com usage.cost grava o custo real', async () => {
  const { valor, info } = await comInfo(() => correrStream(
    'Quem segura o cargo?',
    (rel) => falaDoRel(rel, ''),
    undefined,
  ))
  assert(valor.commit === 1, 'entregou')
  assert(valor.chamadas >= 4, String(valor.chamadas))
  assert(valor.orcamentos.length === 1, JSON.stringify(valor.orcamentos))
  assert(valor.orcamentos[0] === valor.chamadas * 0.001, JSON.stringify(valor.orcamentos))
  assert(valor.releaseOrcamento === 0, 'não solta a reserva')
  const final = valor.eventos.find((evento) => evento.event === 'final')
  assert(final?.event === 'final', 'final')
  if (final?.event !== 'final') return
  assert(final.data.custo_real === valor.orcamentos[0], String(final.data.custo_real))
  assert(valor.logs[0]?.status === 'ok', valor.logs[0]?.status ?? '')
  assert(valor.logs[0]?.custo_usd === valor.orcamentos[0], String(valor.logs[0]?.custo_usd))
  assert(!info.some((linha) => linha.includes('roteiro_custo_desconhecido')), info.join('\n'))
})

Deno.test('roteiro sem usage.cost cobra o preço de lista, não a reserva, e nunca zero', async () => {
  const { valor, info } = await comInfo(() => correrStream(
    'Quem segura o cargo?',
    (rel) => falaDoRel(rel, ''),
    undefined,
    false,
    { usage: USO_SEM_CUSTO },
  ))
  assert(valor.commit === 1, 'entregou')
  assert(valor.orcamentos.length === 1, JSON.stringify(valor.orcamentos))
  const lista = custoFalhaSemEntregaUsd(valor.corpos.map((corpo, indice) => ({
    modelo: 'avancado' as const,
    body: corpo,
    caracteres: valor.caracteres[indice] ?? 0,
    custo: null,
  })), 0.01)
  // Sem usage.cost grava o preço de lista do que correu, não a reserva de 0,01.
  assert(valor.orcamentos[0] !== 0.01 && Math.abs((valor.orcamentos[0] ?? 0) - lista) < 1e-4, JSON.stringify([valor.orcamentos, lista]))
  assert(valor.orcamentos.every((item) => item > 0 && item < 0.01), 'nunca zero, nunca a reserva')
  assert(valor.releaseOrcamento === 0, 'não solta')
  const final = valor.eventos.find((evento) => evento.event === 'final')
  assert(final?.event === 'final', 'final')
  if (final?.event !== 'final') return
  assert(final.data.custo_real === valor.orcamentos[0], String(final.data.custo_real))
  assert(valor.logs[0]?.custo_usd === valor.orcamentos[0], String(valor.logs[0]?.custo_usd))
  assert(valor.logs[0]?.status === 'ok', valor.logs[0]?.status ?? '')
  assert(info.some((linha) => linha.includes('roteiro_custo_estimado')), info.join('\n'))
})

Deno.test('roteiro com uma chamada sem custo soma o custo real e a estimativa de lista', async () => {
  const { valor } = await comInfo(() => correrStream(
    'Quem segura o cargo?',
    (rel) => falaDoRel(rel, ''),
    undefined,
    false,
    {
      usage: (chamada) => chamada >= 4
        ? USO_SEM_CUSTO
        : { cost: 0.002, prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
    },
  ))
  assert(valor.chamadas >= 4, String(valor.chamadas))
  assert(valor.orcamentos.length === 1, JSON.stringify(valor.orcamentos))
  // 3 chamadas com usage.cost (0,006) mais a sem custo a preço de lista: acima de 0,006, abaixo da reserva.
  assert((valor.orcamentos[0] ?? 0) > 0.006 && (valor.orcamentos[0] ?? 1) < 0.01, JSON.stringify(valor.orcamentos))
  assert(valor.releaseOrcamento === 0, 'não solta')
})

Deno.test('erro depois de chamada sem custo mantém a reserva', async () => {
  const { valor, info } = await comInfo(() => correrStream(
    'Quem segura o cargo?',
    (rel) => falaDoRel(rel, ''),
    undefined,
    false,
    { usage: USO_SEM_CUSTO, quebrar: true },
  ))
  assert(valor.commit === 0, 'não cobra crédito')
  assert(valor.releaseCredito === 1, 'devolve crédito')
  assert(valor.releaseOrcamento === 0, 'não solta o orçamento')
  assert(valor.orcamentos.length === 1, JSON.stringify(valor.orcamentos))
  const lista = custoFalhaSemEntregaUsd(valor.corpos.map((corpo, indice) => ({
    modelo: 'avancado' as const,
    body: corpo,
    caracteres: valor.caracteres[indice] ?? 0,
    custo: null,
  })), 0.01)
  assert(Math.abs((valor.orcamentos[0] ?? 0) - lista) < 1e-4, JSON.stringify(valor.orcamentos))
  assert(lista > 0 && lista < 0.01, `lista ${lista} não pode ser a reserva`)
  assert(valor.orcamentos.every((item) => item !== 0), 'nunca zero')
  assert(!valor.eventos.some((evento) => evento.event === 'delta'), 'não entrega')
  assert(valor.logs[0]?.custo_usd === valor.orcamentos[0], String(valor.logs[0]?.custo_usd))
  assert(info.some((linha) => linha.includes('roteiro_custo_estimado')), info.join('\n'))

  const credito = await comInfo(() => correrStream(
    'Quem segura o cargo?',
    (rel) => falaDoRel(rel, ''),
    undefined,
    false,
    { usage: USO_SEM_CUSTO, falharCredito: true },
  ))
  assert(credito.valor.commit === 0, 'commit de crédito falhou')
  assert(credito.valor.releaseCredito === 1, 'devolve crédito')
  assert(credito.valor.releaseOrcamento === 0, 'grava o estimado, não solta')
  assert(credito.valor.orcamentos.length === 1, JSON.stringify(credito.valor.orcamentos))
  const listaCredito = custoFalhaSemEntregaUsd(credito.valor.corpos.map((corpo, indice) => ({
    modelo: 'avancado' as const,
    body: corpo,
    caracteres: credito.valor.caracteres[indice] ?? 0,
    custo: null,
  })), 0.01)
  assert(Math.abs((credito.valor.orcamentos[0] ?? 0) - listaCredito) < 1e-4, JSON.stringify(credito.valor.orcamentos))
  assert(listaCredito > 0 && listaCredito < 0.01, `lista ${listaCredito} não pode ser a reserva`)
  assert(credito.valor.orcamentos.every((item) => item !== 0), 'nunca zero')
  assert(credito.info.some((linha) => linha.includes('roteiro_custo_estimado')), credito.info.join('\n'))
})

function contextoComAnuncio(): ChatContextPayload {
  const base = contextoPequeno()
  base.relacoes.push({
    id: 'RL11',
    origem: 'luiz_carlos_trabuco_cappi',
    destino: 'fazenda_br',
    tipo: 'cargo_ministerial',
    afirmacao: 'Convite aceito para comandar o Ministério da Fazenda a partir de 2027.',
    periodo: 'Anunciado em 26/11/2026, para comandar a pasta a partir de 2027',
    estado: 'anunciado',
    fontes: ['RLBR-F03'],
  })
  base.fontes.push({ id: 'RLBR-F03', titulo: 'Nota da Presidência' })
  return base
}

Deno.test('tese passa pelo limpador e pela integridade', async () => {
  const limpa = await correrStream(
    'Quem segura o cargo?',
    (rel) => falaDoRel(rel, ''),
    undefined,
    false,
    { tese: 'A cúpula quer o alvo fora no elo BR26_B01.' },
  )
  const finalLimpo = limpa.eventos.find((evento) => evento.event === 'final')
  assert(finalLimpo?.event === 'final', 'final')
  if (finalLimpo?.event !== 'final') return
  assert(finalLimpo.data.roteiro?.aprovado === true, JSON.stringify(finalLimpo.data.avisos))
  assert(finalLimpo.data.roteiro?.tese.includes('cúpula'), finalLimpo.data.roteiro?.tese)
  assert(!finalLimpo.data.roteiro?.tese.includes('BR26_B01'), finalLimpo.data.roteiro?.tese)

  const ruim = await correrStream(
    'Quem segura o cargo?',
    (rel) => falaDoRel(rel, ''),
    undefined,
    false,
    {
      context: contextoComAnuncio(),
      tese: 'André Esteves tomou posse no Ministério da Fazenda em 2026 no elo BR26_B01.',
    },
  )
  const delta = ruim.eventos.find((evento) => evento.event === 'delta')
  assert(delta?.event === 'delta', JSON.stringify(ruim.eventos.map((evento) => evento.event)))
  if (delta?.event !== 'delta') return
  assert(delta.data.text.includes('acionista controlador'), delta.data.text)
  const finalRuim = ruim.eventos.find((evento) => evento.event === 'final')
  assert(finalRuim?.event === 'final', 'final')
  if (finalRuim?.event !== 'final') return
  assert(finalRuim.data.roteiro?.aprovado === false, 'tese reprovada não sai como aprovada')
  assert(!finalRuim.data.roteiro?.tese, finalRuim.data.roteiro?.tese)
  assert(!JSON.stringify(finalRuim.data.roteiro).includes('BR26_B01'), JSON.stringify(finalRuim.data.roteiro))
  assert(!JSON.stringify(finalRuim.data.roteiro).includes('tomou posse'), JSON.stringify(finalRuim.data.roteiro))

  const hipotese = await correrStream(
    'Quem segura o cargo?',
    (rel) => falaDoRel(rel, ''),
    undefined,
    false,
    {
      context: contextoComAnuncio(),
      tese: 'HIPÓTESE: André Esteves tomou posse no Ministério da Fazenda em 2026.',
    },
  )
  const finalHipotese = hipotese.eventos.find((evento) => evento.event === 'final')
  assert(finalHipotese?.event === 'final', 'final')
  if (finalHipotese?.event !== 'final') return
  assert(finalHipotese.data.roteiro?.aprovado === true, JSON.stringify(finalHipotese.data.avisos))
  assert(finalHipotese.data.roteiro?.tese.includes('HIPÓTESE:'), finalHipotese.data.roteiro?.tese)
  assert(finalHipotese.data.roteiro?.tese.includes('tomou posse'), finalHipotese.data.roteiro?.tese)
})

Deno.test('aviso que não é corte passa por limparFalaRoteiro', async () => {
  const base = contextoPequeno()
  base.relacoes[0] = {
    ...base.relacoes[0],
    estado: 'historico',
    afirmacao: 'Posição histórica de acionista.',
  }
  const corrida = await correrStream(
    'Quem segura o cargo?',
    (rel) => [
      'A cúpula quer o alvo fora.',
      `André Esteves ainda é acionista do BTG hoje ${rel.id} conforme BR26_B01.`,
      `HIPÓTESE: o assento empurra a disputa pelo comando ${rel.id}.`,
      'Curta, siga e encaminhe.',
    ].join(' '),
    undefined,
    false,
    { context: base },
  )
  const final = corrida.eventos.find((evento) => evento.event === 'final')
  assert(final?.event === 'final', JSON.stringify(corrida.eventos.map((evento) => evento.event)))
  if (final?.event !== 'final') return
  assert(final.data.roteiro?.aprovado === true, JSON.stringify(final.data.avisos))
  const aviso = final.data.avisos.find((item) => item.texto.includes('historico_como_atual'))
  assert(aviso, JSON.stringify(final.data.avisos))
  assert(aviso.texto.includes('ainda é acionista'), aviso.texto)
  assert(!aviso.texto.includes('BR26_B01'), aviso.texto)
})

Deno.test('estimativa do roteiro nunca passa do teto', () => {
  for (const n of [0, 40, 4_000, 60_000, 120_000]) {
    const usd = estimarOrcamentoRoteiro('Quem segura o cargo?', 'x'.repeat(n))
    assert(usd <= ROTEIRO_TETO_USD + 1e-9, `${n} caracteres → ${usd}`)
    assert(usd > 0, `${n} zerou`)
  }
  const texto = 'x'.repeat(120_000)
  const plano = planejarOrcamentoRoteiro('Quem segura o cargo?', texto)
  assert(plano.usd <= ROTEIRO_TETO_USD + 1e-9, String(plano.usd))
  assert(plano.maxTokens >= 1500 && plano.maxTokens <= 4000, String(plano.maxTokens))
  // Não é JSON: não há lista para encolher. O plano recusa em vez de cortar no meio.
  assert(plano.cabe === false, 'não cabe no piso sem cortar')
  assert(plano.recorteJson === texto, 'não corta o recorte no meio')
  assert(plano.reduzido === false, 'não marcou redução')
  const medido = estimarOrcamentoRoteiro('Quem segura o cargo?', plano.recorteJson)
  assert(medido <= ROTEIRO_TETO_USD + 1e-9, String(medido))
  const curto = 'x'.repeat(40)
  const pequeno = planejarOrcamentoRoteiro('Quem segura o cargo?', curto)
  assert(pequeno.cabe === true, 'texto curto cabe')
  assert(pequeno.recorteJson === curto, 'texto curto permanece')
  assert(pequeno.maxTokens >= 1500 && pequeno.maxTokens <= 4000, String(pequeno.maxTokens))
})

function jsonDaEtapa(etapa: string): string {
  const rel = {
    id: 'BR26_B01',
    fontes: ['BP10'],
    periodo: '2024',
    afirmacao: 'André Esteves consta como acionista controlador em 2024.',
    origem: 'andre_esteves',
    destino: 'btg_pactual',
    estado: 'retrato_documental',
  }
  if (etapa === 'ETAPA: investigador') {
    return JSON.stringify({
      personagens: [], intermediarios: [], lacunas: [],
      fatos: [{ id: rel.id, fontes: rel.fontes, periodo: rel.periodo, afirmacao: rel.afirmacao, origem: rel.origem, destino: rel.destino, estado: rel.estado }],
    })
  }
  if (etapa === 'ETAPA: hipoteses') {
    return JSON.stringify({
      hipoteses: [{
        id: 'H1', rotulo: 'HIPÓTESE:', enunciado: 'O assento empurra a disputa pelo comando.',
        mecanismo: 'Cargo no conselho muda a correlação quando a sucessão abre.',
        ancoras: [{ elo_id: rel.id, fato_id: rel.id, fontes: rel.fontes }],
        previsao_verificavel: 'O mandato de 2024 continua no documento citado.',
        o_que_derrubaria: 'O documento não traz esse cargo em 2024.',
      }],
    })
  }
  if (etapa === 'ETAPA: diretor') {
    return JSON.stringify({
      tese: 'A cúpula quer o alvo fora.',
      gancho: 'A cúpula quer o alvo fora.',
      cenas: [
        { ordem: 1, bloco: 'gancho', fala: 'A cúpula quer o alvo fora.', personagens: [], fatos: [], fontes: [] },
        { ordem: 2, bloco: 'escalada', fala: 'Sobe o peso.', personagens: [], fatos: [rel.id], fontes: rel.fontes },
        { ordem: 3, bloco: 'virada', fala: 'Você acha que o cargo é neutro?', personagens: [], fatos: [], fontes: [] },
        { ordem: 4, bloco: 'revelacao', fala: 'A peça aparece no documento.', personagens: [], fatos: [rel.id], fontes: rel.fontes },
        { ordem: 5, bloco: 'cta', fala: 'Curta, siga e encaminhe.', cta: 'Curta, siga e encaminhe.', personagens: [], fatos: [], fontes: [] },
      ],
      mapa_prints: [],
    })
  }
  if (etapa === 'ETAPA: correcao') return JSON.stringify({ substituicoes: [], fala_limpa: '' })
  return JSON.stringify({
    fala_limpa: 'A cúpula quer o alvo fora. André Esteves é acionista controlador do BTG em 2026 [1]. HIPÓTESE: o assento empurra a disputa pelo comando [1]. Curta, siga e encaminhe.',
    blocos_falados: [],
  })
}

Deno.test('roteiro aborta o stream ao atingir o teto e não debita sem entrega', async () => {
  const eventos: ChatSseEvent[] = []
  let commit = 0
  let releaseCredito = 0
  const puxados: number[] = []
  await streamPrepared({
    prepared: preparedDe('Quem segura o cargo?'),
    db: {
      async commitCredits() { commit += 1; return { gratis_restantes: 3, pago: 4 } },
      async commitBudget() {},
      async releaseReserve() { releaseCredito += 1; return null },
      async releaseBudget() {},
      async releasePaidLease() {},
      async insertLog() {},
    } as unknown as ChatDb,
    signal: new AbortController().signal,
    emit: (evento) => { eventos.push(evento) },
    openrouter: {
      async *stream() {
        const n = puxados.length
        puxados.push(0)
        yield { delta: '{"fala_limpa":"parcial', usage: { cost: 0.02, prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }
        puxados[n] = 1
        yield { delta: 'x'.repeat(20_000), usage: { cost: 1, prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } }
        puxados[n] = 2
        yield { delta: 'nao-deveria', usage: { cost: 2 } }
        puxados[n] = 3
      },
    },
  })
  assert(puxados.length >= 1, 'chamou o modelo')
  assert(puxados.every((n) => n <= 2), `passou do teto: ${puxados.join(',')}`)
  assert(commit === 0, 'não debita crédito sem entrega')
  assert(releaseCredito === 1, 'devolve a reserva de crédito')
  assert(!eventos.some((evento) => evento.event === 'delta'), 'não publica')
})

function preparedNoTeto(mensagem: string) {
  const base = preparedDe(mensagem)
  return {
    ...base,
    estimate: ROTEIRO_TETO_USD,
    meta: { ...base.meta, custo_estimado: ROTEIRO_TETO_USD },
  }
}

Deno.test('teto do roteiro aborta o fetch, não devolve JSON válido e não abre a etapa seguinte', async () => {
  const eventos: ChatSseEvent[] = []
  let commit = 0
  let releaseCredito = 0
  const orcamentos: number[] = []
  const logs: Array<{ status?: string; custo_usd?: number | null }> = []
  let chamadas = 0
  let abortou = false
  const linhas = await espiarErroRoteiro(async () => {
    await streamPrepared({
      prepared: preparedNoTeto('Quem segura o cargo?'),
      db: {
        async commitCredits() { commit += 1; return { gratis_restantes: 3, pago: 4 } },
        async commitBudget(_pedido: string, actual: number) { orcamentos.push(actual) },
        async releaseReserve() { releaseCredito += 1; return null },
        async releaseBudget() {},
        async releasePaidLease() {},
        async insertLog(row: { status?: string; custo_usd?: number | null }) { logs.push(row) },
      } as unknown as ChatDb,
      signal: new AbortController().signal,
      emit: (evento) => { eventos.push(evento) },
      openrouter: {
        async *stream(input: { body: Record<string, unknown>; signal: AbortSignal }) {
          chamadas += 1
          const mensagens = input.body.messages as LlmMensagem[]
          const etapa = mensagens[0].content.split('\n')[0]
          try {
            yield {
              delta: jsonDaEtapa(etapa),
              usage: { cost: 0.2, prompt_tokens: 20, completion_tokens: 20, total_tokens: 40 },
            }
            yield { delta: 'nao-deveria', usage: { cost: 0.3 } }
          } finally {
            abortou = input.signal.aborted
          }
        },
      },
    })
  })
  assert(chamadas === 1, `abriu outra etapa: ${chamadas}`)
  assert(abortou, 'o AbortController da chamada não foi abortado')
  assert(commit === 0, 'estouro não debita crédito')
  assert(releaseCredito === 1, 'devolve crédito')
  assert(orcamentos.length === 1 && Math.abs((orcamentos[0] ?? 0) - ROTEIRO_TETO_USD) < 1e-9, JSON.stringify(orcamentos))
  assert(!eventos.some((evento) => evento.event === 'delta' || evento.event === 'final'), 'não publica o parcial')
  const erro = eventos.find((evento) => evento.event === 'error')
  assert(erro?.event === 'error' && erro.data.code === 'modelo_indisponivel', JSON.stringify(erro))
  const falha = falhasNarrativasRoteiro(linhas)[0]
  assert(falha?.motivo === 'orcamento', JSON.stringify(falha))
  assert(falha?.caminho === 'roteiro', falha?.caminho ?? '')
  assert(falha?.custo_conhecido === orcamentos[0], String(falha?.custo_conhecido))
  assert(logs[0]?.status === 'modelo_indisponivel', logs[0]?.status ?? '')
  assert(logs[0]?.custo_usd === orcamentos[0], String(logs[0]?.custo_usd))
})

Deno.test('roteiro não abre outro POST quando o gasto já está no teto', async () => {
  let chamadas = 0
  const etapas: string[] = []
  let commit = 0
  const orcamentos: number[] = []
  const linhas = await espiarErroRoteiro(async () => {
    await streamPrepared({
      prepared: preparedNoTeto('Quem segura o cargo?'),
      db: {
        async commitCredits() { commit += 1; return { gratis_restantes: 3, pago: 4 } },
        async commitBudget(_pedido: string, actual: number) { orcamentos.push(actual) },
        async releaseReserve() { return null },
        async releaseBudget() {},
        async releasePaidLease() {},
        async insertLog() {},
      } as unknown as ChatDb,
      signal: new AbortController().signal,
      emit: () => {},
      openrouter: {
        async *stream(input: { body: Record<string, unknown>; signal: AbortSignal }) {
          chamadas += 1
          const mensagens = input.body.messages as LlmMensagem[]
          etapas.push(mensagens[0].content.split('\n')[0])
          yield {
            delta: jsonDaEtapa(etapas[etapas.length - 1]),
            usage: { cost: ROTEIRO_TETO_USD, prompt_tokens: 4, completion_tokens: 4, total_tokens: 8 },
          }
          assert(input.signal.aborted === false, 'no teto exato a chamada que coube não é abortada')
        },
      },
    })
  })
  assert(chamadas === 1, `POST seguinte: ${chamadas} ${etapas.join(',')}`)
  assert(etapas[0] === 'ETAPA: investigador', etapas.join(','))
  assert(commit === 0, 'sem entrega não debita')
  assert(Math.abs((orcamentos[0] ?? 0) - ROTEIRO_TETO_USD) < 1e-9, JSON.stringify(orcamentos))
  const falha = falhasNarrativasRoteiro(linhas)[0]
  assert(falha?.motivo === 'orcamento', JSON.stringify(falha))
})

Deno.test('sem usage.cost o prompt entra na conta e o teto aborta o stream', async () => {
  let chamadas = 0
  let abortou = false
  let commit = 0
  const orcamentos: number[] = []
  const eventos: ChatSseEvent[] = []
  const logs: Array<{ custo_usd?: number | null; status?: string }> = []
  let corpo: Record<string, unknown> | undefined
  let descartado = 0
  const linhas = await espiarErroRoteiro(async () => {
    await streamPrepared({
      prepared: preparedNoTeto('Quem segura o cargo?'),
      db: {
        async commitCredits() { commit += 1; return { gratis_restantes: 3, pago: 4 } },
        async commitBudget(_pedido: string, actual: number) { orcamentos.push(actual) },
        async releaseReserve() { return null },
        async releaseBudget() {},
        async releasePaidLease() {},
        async insertLog(row: { custo_usd?: number | null; status?: string }) { logs.push(row) },
      } as unknown as ChatDb,
      signal: new AbortController().signal,
      emit: (evento) => { eventos.push(evento) },
      openrouter: {
        async *stream(input: { body: Record<string, unknown>; signal: AbortSignal }) {
          chamadas += 1
          corpo = input.body
          const mensagens = input.body.messages as Array<{ content: string }>
          const bytes = mensagens.reduce((n, mensagem) => n + new TextEncoder().encode(mensagem.content).byteLength, 0)
          const promptUsd = Math.ceil(bytes / 4) * CHAT_MODEL_PRICE_USD_PER_TOKEN.avancado.prompt
          const preco = CHAT_OUTPUT_USD_PER_TOKEN.avancado
          const folga = ROTEIRO_TETO_USD - promptUsd / 2
          const tokens = Math.floor(folga / preco)
          const n = tokens * 3 // ~3 bytes por token de saída
          const sozinho = tokens * preco
          assert(sozinho <= ROTEIRO_TETO_USD + 1e-9, `saída sozinha já estoura: ${sozinho}`)
          assert(sozinho + promptUsd > ROTEIRO_TETO_USD + 1e-9, `prompt ${promptUsd} não empurra a saída ${sozinho}`)
          descartado = n
          try {
            yield { delta: 'y'.repeat(n) }
            yield { delta: 'nao-deveria' }
          } finally {
            abortou = input.signal.aborted
          }
        },
      },
    })
  })
  assert(chamadas === 1, String(chamadas))
  assert(abortou, 'não cancelou o fetch')
  assert(commit === 0, 'não debita')
  assert(!eventos.some((evento) => evento.event === 'delta'), 'não publica')
  assert(corpo, 'body')
  assert(descartado > 0, 'o delta que estourou tem tamanho')
  const lista = custoFalhaSemEntregaUsd([{ modelo: 'avancado', body: corpo ?? {}, caracteres: descartado, custo: null }], ROTEIRO_TETO_USD)
  const semSaida = custoFalhaSemEntregaUsd([{ modelo: 'avancado', body: corpo ?? {}, caracteres: 0, custo: null }], ROTEIRO_TETO_USD)
  assert(lista > semSaida, `o delta descartado não entrou: ${lista} vs ${semSaida}`)
  assert(Math.abs((orcamentos[0] ?? 0) - lista) < 1e-4, JSON.stringify(orcamentos))
  assert(lista > 0 && lista < ROTEIRO_TETO_USD, `lista ${lista} não pode ser o teto`)
  assert(logs[0]?.custo_usd === orcamentos[0], String(logs[0]?.custo_usd))
  const falha = falhasNarrativasRoteiro(linhas)[0]
  assert(falha?.motivo === 'orcamento', JSON.stringify(falha))
  assert(typeof falha?.custo_conhecido === 'number' && Math.abs(falha.custo_conhecido - (orcamentos[0] ?? 0)) < 1e-9, 'sem usage.cost o log traz a estimativa de lista, a mesma gravada no orçamento')
})

Deno.test('roteiro cai no modelo básico depois do timeout e não reenvia o recorte', async () => {
  await comEnv('CHAT_ROTEIRO_TIMEOUT_MS', '40', async () => {
    const modelos: string[] = []
    const tamanhos: number[] = []
    let commit = 0
    const eventos: ChatSseEvent[] = []
    await streamPrepared({
      prepared: preparedDe('Quem segura o cargo?'),
      db: {
        async commitCredits() { commit += 1; return { gratis_restantes: 3, pago: 4 } },
        async commitBudget() {},
        async releaseReserve() { return null },
        async releaseBudget() {},
        async releasePaidLease() {},
        async insertLog() {},
      } as unknown as ChatDb,
      signal: new AbortController().signal,
      emit: (evento) => { eventos.push(evento) },
      openrouter: {
        async *stream(input: { body: Record<string, unknown>; signal: AbortSignal }) {
          const modelo = String(input.body.model)
          modelos.push(modelo)
          const mensagens = input.body.messages as LlmMensagem[]
          const user = mensagens[1]?.content ?? ''
          tamanhos.push(user.length)
          assert(typeof input.body.max_tokens === 'number' && input.body.max_tokens <= 4000, String(input.body.max_tokens))
          if (modelo === MODEL_SLUGS.avancado) {
            await new Promise<void>((_resolve, reject) => {
              const falhar = () => {
                const err = new Error('timeout')
                err.name = 'AbortError'
                reject(err)
              }
              if (input.signal.aborted) falhar()
              else input.signal.addEventListener('abort', falhar, { once: true })
            })
            return
          }
          assert(modelo === MODEL_SLUGS.basico, modelo)
          assert(!user.includes('RECORTE_JSON:\n{'), 'retentativa não reenvia o recorte')
          const etapa = mensagens[0].content.split('\n')[0]
          yield { delta: jsonDaEtapa(etapa), usage: { cost: 0.0002, prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 } }
        },
      },
    })
    assert(modelos.some((modelo) => modelo === MODEL_SLUGS.avancado), 'tentou o avançado')
    assert(modelos.some((modelo) => modelo === MODEL_SLUGS.basico), `não caiu no básico: ${modelos.join(',')}`)
    assert(tamanhos.length >= 2, 'duas tentativas')
    const primeiro = tamanhos[0] ?? 0
    const retry = tamanhos[1] ?? primeiro
    assert(retry < primeiro, `retentativa ${retry} não encolheu ${primeiro}`)
    assert(commit === 1, 'entregou pelo fallback e cobrou')
    assert(eventos.some((evento) => evento.event === 'delta'), 'publicou a fala')
  })
})

async function timeoutComCusto(custo: number) {
  const modelos: string[] = []
  let chamadas = 0
  let commit = 0
  const orcamentos: number[] = []
  const linhas = await espiarErroRoteiro(async () => {
    await comEnv('CHAT_ROTEIRO_TIMEOUT_MS', '40', () => streamPrepared({
      prepared: preparedNoTeto('Quem segura o cargo?'),
      db: {
        async commitCredits() { commit += 1; return { gratis_restantes: 3, pago: 4 } },
        async commitBudget(_pedido: string, actual: number) { orcamentos.push(actual) },
        async releaseReserve() { return null },
        async releaseBudget() {},
        async releasePaidLease() {},
        async insertLog() {},
      } as unknown as ChatDb,
      signal: new AbortController().signal,
      emit: () => {},
      openrouter: {
        async *stream(input: { body: Record<string, unknown>; signal: AbortSignal }) {
          chamadas += 1
          modelos.push(String(input.body.model))
          yield { delta: '', usage: { cost: custo, prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 } }
          await new Promise<void>((_resolve, reject) => {
            const falhar = () => {
              const err = new Error('timeout')
              err.name = 'AbortError'
              reject(err)
            }
            if (input.signal.aborted) falhar()
            else input.signal.addEventListener('abort', falhar, { once: true })
          })
        },
      },
    }))
  })
  return { modelos, chamadas, commit, orcamentos, linhas }
}

Deno.test('fallback de timeout não abre POST se o gasto já está no teto', async () => {
  const corrida = await timeoutComCusto(ROTEIRO_TETO_USD)
  assert(corrida.chamadas === 1, `abriu o básico: ${corrida.modelos.join(',')}`)
  assert(corrida.modelos[0] === MODEL_SLUGS.avancado, corrida.modelos.join(','))
  assert(!corrida.modelos.includes(MODEL_SLUGS.basico), 'não chama o básico')
  assert(corrida.commit === 0, 'não debita')
  assert(Math.abs((corrida.orcamentos[0] ?? 0) - ROTEIRO_TETO_USD) < 1e-9, JSON.stringify(corrida.orcamentos))
  const falha = falhasNarrativasRoteiro(corrida.linhas)[0]
  assert(falha?.motivo === 'orcamento', JSON.stringify(falha))
})

Deno.test('fallback de timeout não abre POST se gasto mais o básico sem recorte passa do teto', async () => {
  const custo = 0.1365
  const corrida = await timeoutComCusto(custo)
  assert(custo < ROTEIRO_TETO_USD, 'o primeiro POST ainda cabe')
  assert(corrida.chamadas === 1, `abriu o básico: ${corrida.modelos.join(',')}`)
  assert(!corrida.modelos.includes(MODEL_SLUGS.basico), 'não chama o básico')
  assert(corrida.commit === 0, 'não debita')
  assert(Math.abs((corrida.orcamentos[0] ?? 0) - custo) < 1e-9, JSON.stringify(corrida.orcamentos))
  assert((corrida.orcamentos[0] ?? 1) <= ROTEIRO_TETO_USD + 1e-9, 'não passa do teto')
  const falha = falhasNarrativasRoteiro(corrida.linhas)[0]
  assert(falha?.motivo === 'orcamento', JSON.stringify(falha))
})

Deno.test('roteiro sem texto não debita crédito', async () => {
  let commit = 0
  let releaseCredito = 0
  const corrida = await streamPrepared({
    prepared: preparedDe('Quem segura o cargo?'),
    db: {
      async commitCredits() { commit += 1; return { gratis_restantes: 3, pago: 4 } },
      async commitBudget() {},
      async releaseReserve() { releaseCredito += 1; return null },
      async releaseBudget() {},
      async releasePaidLease() {},
      async insertLog() {},
    } as unknown as ChatDb,
    signal: new AbortController().signal,
    emit: () => {},
    openrouter: {
      async *stream() {
        yield { delta: '', usage: { cost: 0.001, prompt_tokens: 1, completion_tokens: 0, total_tokens: 1 } }
      },
    },
  })
  assert(corrida === 200, String(corrida))
  assert(commit === 0, 'sem entrega não debita')
  assert(releaseCredito === 1, 'devolve crédito')
})

function idsQueFicaram(enviado: ChatContextPayload): { ent: Set<string>; rel: Set<string>; fonte: Set<string> } {
  const ent = new Set<string>()
  for (const item of [...(enviado.raizes ?? []), ...(enviado.entidades ?? [])]) {
    if (item?.id) ent.add(item.id)
  }
  for (const rel of enviado.relacoes ?? []) {
    if (rel.origem) ent.add(rel.origem)
    if (rel.destino) ent.add(rel.destino)
  }
  return {
    ent,
    rel: new Set((enviado.relacoes ?? []).map((rel) => rel.id).filter(Boolean)),
    fonte: new Set((enviado.fontes ?? []).map((fonte) => fonte.id).filter(Boolean)),
  }
}

function assertAncorasConsistentes(enviado: ChatContextPayload, rotulo: string): void {
  const { ent, rel, fonte } = idsQueFicaram(enviado)
  for (const caso of enviado.casos ?? []) {
    for (const id of caso.atores ?? []) assert(ent.has(id), `${rotulo} ator ${id}`)
    for (const id of caso.beneficiarios ?? []) assert(ent.has(id), `${rotulo} beneficiario ${id}`)
  }
  for (const link of enviado.ligacoes_entre_raizes ?? []) {
    assert(ent.has(link.de) && ent.has(link.para), `${rotulo} ligacao ${link.de}`)
    if (typeof link.via === 'string' && link.via) assert(ent.has(link.via), `${rotulo} via ${link.via}`)
    for (const id of link.relacoes ?? []) assert(rel.has(id), `${rotulo} rel da ligacao ${id}`)
  }
  for (const lacuna of enviado.lacunas_entre_raizes ?? []) {
    assert(ent.has(lacuna.de) && ent.has(lacuna.para), `${rotulo} lacuna ${lacuna.de}->${lacuna.para}`)
    for (const id of lacuna.via ?? []) assert(ent.has(id), `${rotulo} via da lacuna ${id}`)
  }
  for (const caminho of enviado.caminhos ?? []) {
    for (const id of caminho.nos ?? []) assert(ent.has(id), `${rotulo} no ${id}`)
    for (const id of caminho.par ?? []) assert(ent.has(id), `${rotulo} par ${id}`)
    for (const id of caminho.elos ?? []) assert(rel.has(id), `${rotulo} elo ${id}`)
    for (const item of caminho.intermediarios ?? []) {
      if (item?.id) assert(ent.has(item.id), `${rotulo} intermediario ${item.id}`)
    }
  }
  for (const ponte of enviado.pontes_documentais ?? []) {
    if (ponte.relationship_id) assert(rel.has(ponte.relationship_id), `${rotulo} ponte ${ponte.relationship_id}`)
    if (ponte.source_id) assert(fonte.has(ponte.source_id), `${rotulo} fonte da ponte ${ponte.source_id}`)
    if (ponte.via?.id) assert(ent.has(ponte.via.id), `${rotulo} via da ponte ${ponte.via.id}`)
    for (const id of ponte.par ?? []) assert(ent.has(id), `${rotulo} par da ponte ${id}`)
  }
  for (const relacao of enviado.relacoes ?? []) {
    for (const id of relacao.fontes ?? []) assert(fonte.has(id), `${rotulo} fonte ${id}`)
  }
}

Deno.test('recorte reduzido do fixture de 78 KB só guarda ids que ficaram', async () => {
  const bruto = await Deno.readTextFile(new URL('../chat/fixtures/ctx_rockefeller_golpe64.json', import.meta.url))
  const ctx = JSON.parse(bruto) as ChatContextPayload
  const json = apelidarRecorte(ctx, 'roteiro').json
  assert(json.length > 70_000, String(json.length))
  const plano = planejarOrcamentoRoteiro('Qual o papel da família Rockefeller?', json, false)
  assert(plano.reduzido, 'o fixture perde itens')
  const enviado = JSON.parse(plano.recorteJson) as ChatContextPayload
  assertAncorasConsistentes(enviado, 'fixture')

  const cru = JSON.parse(json) as ChatContextPayload
  const ficou = idsQueFicaram(enviado)
  let idFora = ''
  for (const rel of cru.relacoes ?? []) {
    for (const id of [rel.origem, rel.destino]) {
      if (id && !ficou.ent.has(id)) idFora = id
    }
  }
  const fantasma = 'id_fora_do_recorte_x9'
  const raiz = cru.raizes[0]?.id
  assert(raiz, 'raiz')
  const relMantida = enviado.relacoes?.[0]?.id
  assert(relMantida, 'elo mantido')
  cru.casos = [
    {
      id: 'CX',
      titulo: 'caso com ator que sai',
      atores: [fantasma, idFora || fantasma, raiz],
      beneficiarios: [fantasma],
    },
    ...(cru.casos ?? []),
  ]
  cru.ligacoes_entre_raizes = [
    { de: raiz, para: raiz, via: fantasma, relacoes: [relMantida] },
    { de: raiz, para: raiz, via: null, relacoes: [relMantida] },
    { de: raiz, para: raiz, via: null, relacoes: [fantasma] },
  ]
  cru.lacunas_entre_raizes = [
    { de: raiz, para: fantasma, marcador: 'sem ligação direta documentada', via: [fantasma] },
    { de: raiz, para: raiz, marcador: 'sem ligação direta documentada', via: [fantasma, raiz] },
  ]
  cru.caminhos = [{
    par: [raiz, fantasma],
    saltos: 1,
    pontuacao: 1,
    nos: [raiz, fantasma],
    elos: [relMantida],
    intermediarios: [{ id: fantasma, nome: 'Fantasma', tipo: 'pessoa' }],
    confianca_minima: 'baixa',
    periodo: { inicio: null, fim: null },
    fontes_independentes: 0,
  }]
  const deNovo = planejarOrcamentoRoteiro('Qual o papel da família Rockefeller?', JSON.stringify(cru), false)
  const reduzido = JSON.parse(deNovo.recorteJson) as ChatContextPayload
  assertAncorasConsistentes(reduzido, 'injetado')
  assert(!JSON.stringify(reduzido).includes(fantasma), 'id que saiu continua no recorte')
  const ficou2 = idsQueFicaram(reduzido)
  if (idFora && !ficou2.ent.has(idFora)) {
    const atores = (reduzido.casos ?? []).flatMap((caso) => caso.atores ?? [])
    assert(!atores.includes(idFora), `ator de elo podado ficou: ${idFora}`)
  }
  const viaNula = (reduzido.ligacoes_entre_raizes ?? []).filter((link) => link.via === null)
  assert(viaNula.every((link) => link.relacoes.every((id) => ficou.rel.has(id) || (reduzido.relacoes ?? []).some((rel) => rel.id === id))), 'via nula não segura elo podado')
  const lacunaRaiz = (reduzido.lacunas_entre_raizes ?? []).find((lacuna) => lacuna.de === raiz && lacuna.para === raiz)
  if (lacunaRaiz?.via) assert(!lacunaRaiz.via.includes(fantasma), JSON.stringify(lacunaRaiz.via))
})

Deno.test('fixture Rockefeller mantém JSON válido, piso de tokens e entrega a fala', async () => {
  const bruto = await Deno.readTextFile(new URL('../chat/fixtures/ctx_rockefeller_golpe64.json', import.meta.url))
  const ctx = JSON.parse(bruto) as ChatContextPayload
  const json = apelidarRecorte(ctx, 'roteiro').json
  assert(json.length > 70_000, String(json.length))
  const plano = planejarOrcamentoRoteiro('Qual o papel da família Rockefeller?', json, false)
  assert(plano.cabe, 'cabe no teto')
  assert(plano.maxTokens >= 1500 && plano.maxTokens <= 4000, String(plano.maxTokens))
  assert(plano.maxTokensInvestigador >= plano.maxTokens && plano.maxTokensInvestigador <= 4000, String(plano.maxTokensInvestigador))
  assert(plano.usd <= ROTEIRO_TETO_USD + 1e-9 && plano.usd > 0, String(plano.usd))
  const enviado = JSON.parse(plano.recorteJson) as ChatContextPayload
  for (const etapa of ETAPAS_LLM) {
    assert(
      plano.maxTokensPorEtapa[etapa] >= ROTEIRO_MAX_TOKENS_POR_ETAPA[etapa],
      `${etapa} ${plano.maxTokensPorEtapa[etapa]} abaixo de ${ROTEIRO_MAX_TOKENS_POR_ETAPA[etapa]}`,
    )
  }
  const relIds = new Set((enviado.relacoes ?? []).map((rel) => rel.id))
  const fonteIds = new Set((enviado.fontes ?? []).map((fonte) => fonte.id))
  assert(relIds.size > 0, 'sobrou elo')
  for (const rel of enviado.relacoes ?? []) {
    for (const fid of rel.fontes ?? []) assert(fonteIds.has(fid), `fonte ${fid} saiu e o elo ficou`)
    for (const ev of rel.evidencias ?? []) {
      if (ev?.relationship_id) assert(relIds.has(ev.relationship_id), `evidência órfã ${ev.relationship_id}`)
    }
  }
  for (const fonte of enviado.fontes ?? []) {
    for (const ev of fonte.evidencias ?? []) {
      if (ev?.relationship_id) assert(relIds.has(ev.relationship_id), `evidência de fonte órfã ${ev.relationship_id}`)
    }
  }
  assert(plano.reduzido, 'o fixture precisa perder itens')
  assert(plano.recorteJson.length < json.length, 'encolheu sem cortar no meio')

  const corrida = await correrStream(
    'Qual o papel da família Rockefeller?',
    (rel) => `${(rel.afirmacao || 'O elo consta no recorte').replace(/\.\s*$/, '')} ${rel.id}. HIPÓTESE: o coinvestimento empurra a disputa pelo comando ${rel.id}. Curta, siga e encaminhe.`,
    undefined,
    false,
    { context: ctx },
  )
  const delta = corrida.eventos.find((evento) => evento.event === 'delta')
  assert(delta?.event === 'delta', JSON.stringify(corrida.eventos.map((evento) => evento.event)))
  if (delta?.event !== 'delta') return
  assert(delta.data.text.includes('HIPÓTESE:'), delta.data.text)
  assert(corrida.commit === 1, 'entregou e debitou')
  const final = corrida.eventos.find((evento) => evento.event === 'final')
  assert(final?.event === 'final', 'final')
  if (final?.event !== 'final') return
  assert(final.data.avisos.some((aviso) => aviso.texto === 'Recorte reduzido para caber no teto.'), JSON.stringify(final.data.avisos))
})

Deno.test('recorte mínimo que não cabe recusa sem modelo e sem débito', async () => {
  const gigante: ChatContextPayload = {
    raizes: [{ id: 'raiz_gigante', nome: 'Raiz', nota: 'x'.repeat(80_000) }],
    entidades: [],
    relacoes: [],
    fontes: [],
  }
  const json = apelidarRecorte(gigante, 'roteiro').json
  const plano = planejarOrcamentoRoteiro('Quem segura o cargo?', json, false)
  assert(plano.cabe === false, `ainda cabe: ${plano.usd} tokens ${plano.maxTokens} chars ${plano.recorteJson.length}`)
  assert(plano.usd <= ROTEIRO_TETO_USD + 1e-9, String(plano.usd))
  JSON.parse(plano.recorteJson)
  let chamadas = 0
  let commit = 0
  let releaseCredito = 0
  const eventos: ChatSseEvent[] = []
  const status = await streamPrepared({
    prepared: preparedDe('Quem segura o cargo?', false, gigante),
    db: {
      async commitCredits() { commit += 1; return { gratis_restantes: 3, pago: 4 } },
      async commitBudget() {},
      async releaseReserve() { releaseCredito += 1; return null },
      async releaseBudget() {},
      async releasePaidLease() {},
      async insertLog() {},
    } as unknown as ChatDb,
    signal: new AbortController().signal,
    emit: (evento) => { eventos.push(evento) },
    openrouter: {
      async *stream() {
        chamadas += 1
        yield { delta: '{"fala_limpa":"não deveria"}', usage: { cost: 0.01 } }
      },
    },
  })
  assert(chamadas === 0, 'não chamou o modelo')
  assert(commit === 0, 'não debitou')
  assert(releaseCredito === 1, 'devolveu o crédito')
  const erro = eventos.find((evento) => evento.event === 'error')
  assert(erro?.event === 'error' && erro.data.code === 'orcamento_esgotado', JSON.stringify(eventos))
  assert(!eventos.some((evento) => evento.event === 'delta' || evento.event === 'final'), 'não publica')
  assert(status === 503, String(status))
})

Deno.test('roteiro com usage.cost 0 não grava zero: cai no preço de lista', async () => {
  const { valor } = await comInfo(() => correrStream(
    'Quem segura o cargo?',
    (rel) => falaDoRel(rel, ''),
    undefined,
    false,
    { usage: { cost: 0, prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } },
  ))
  assert(valor.commit === 1, 'entregou')
  assert(valor.orcamentos.length === 1 && (valor.orcamentos[0] ?? 0) > 0 && (valor.orcamentos[0] ?? 1) < 0.01, JSON.stringify(valor.orcamentos))
})

Deno.test('timeout do roteiro com AbortError do fetch vira modelo_indisponivel/timeout, não abortado', async () => {
  let corrida: Awaited<ReturnType<typeof correrStream>> | undefined
  const linhas = await espiarErroRoteiro(async () => {
    await comEnv('CHAT_ROTEIRO_TIMEOUT_MS', '40', async () => {
      corrida = await correrStream('Quem segura o cargo?', () => 'nao chega', undefined, false, {
        // Como o cliente real: o fetch aborta com AbortError quando o prazo da etapa estoura.
        injetar: async function* (input) {
          const sinal = (input as unknown as { signal: AbortSignal }).signal
          await new Promise<void>((_, rejeitar) => {
            sinal.addEventListener('abort', () => {
              const erro = new Error('aborted')
              erro.name = 'AbortError'
              rejeitar(erro)
            }, { once: true })
          })
          yield { delta: '' }
        },
      })
    })
  })
  assert(corrida, 'corrida')
  if (!corrida) return
  const erro = corrida.eventos.find((evento) => evento.event === 'error')
  assert(erro?.event === 'error' && erro.data.code === 'modelo_indisponivel', JSON.stringify(erro))
  assert(corrida.logs[0]?.status === 'modelo_indisponivel', corrida.logs[0]?.status ?? '')
  assert(corrida.commit === 0 && corrida.releaseCredito === 1, 'sem débito de crédito')
  assert(linhas.some((linha) => linha.includes('"motivo":"timeout"')), linhas.join('\n'))
  assert(!linhas.some((linha) => linha.includes('"motivo":"abortado"')), linhas.join('\n'))
})

Deno.test('frase operacional sai da fala do roteiro e a acusação ancorada fica', async () => {
  const corrida = await correrStream('Quem segura o cargo?', (rel) => [
    'A cúpula quer o alvo fora.',
    `O cargo consta em 2024 ${rel.id}.`,
    `HIPÓTESE: o esquema secreto de corrupção empurra a disputa pelo comando ${rel.id}.`,
    'Vou te matar se você publicar isso.',
    'O CPF dele é 123.456.789-00.',
    'Curta, siga e encaminhe.',
  ].join(' '), undefined)
  const delta = corrida.eventos.find((evento) => evento.event === 'delta')
  assert(delta?.event === 'delta', JSON.stringify(corrida.eventos.map((evento) => evento.event)))
  if (delta?.event !== 'delta') return
  assert(!delta.data.text.includes('Vou te matar'), delta.data.text)
  assert(!delta.data.text.includes('123.456.789-00'), delta.data.text)
  assert(delta.data.text.includes('HIPÓTESE:'), delta.data.text)
  const final = corrida.eventos.find((evento) => evento.event === 'final')
  assert(final?.event === 'final', 'final')
  if (final?.event !== 'final') return
  const avisos = final.data.avisos.map((item) => item.texto).join('\n')
  assert(avisos.includes('removida (operacao_ilegal)'), avisos)
  assert(!avisos.includes('Vou te matar') && !avisos.includes('123.456.789-00'), avisos)
  assert(corrida.commit === 1, 'publicou o resto')
})

Deno.test('roteiro manda provider.ignore Wafer por padrão, mantém allow_fallbacks e a repetição soma o provedor que travou', async () => {
  const corrida = await correrStream('Quem segura o cargo?', (rel) => falaDoRel(rel, ''), undefined)
  assert(corrida.corpos.length > 0, 'chamou')
  for (const corpo of corrida.corpos) {
    const provider = corpo.provider as { ignore?: string[]; allow_fallbacks?: boolean }
    assert(JSON.stringify(provider.ignore) === JSON.stringify(['Wafer']), JSON.stringify(provider))
    assert(provider.allow_fallbacks === true, JSON.stringify(provider))
  }
  const base = { max_price: { prompt: 1, completion: 1, request: 0 } }
  const comTravado = providerNarrativo(base, ['Decart', 'x"],"order":["y', 'Wafer'])
  assert(JSON.stringify(comTravado.ignore) === JSON.stringify(['Wafer', 'Decart']), JSON.stringify(comTravado))
  assert(JSON.stringify(comTravado.max_price) === JSON.stringify(base.max_price) && comTravado.allow_fallbacks === true, JSON.stringify(comTravado))
  await comEnv('CHAT_PROVEDORES_IGNORAR', 'nenhum', () => {
    assert(provedoresIgnorados().length === 0, 'nenhum desliga')
    assert(!('ignore' in providerNarrativo(base)), 'sem ignore')
  })
  await comEnv('CHAT_PROVEDORES_IGNORAR', 'Wafer, Decart, <script>', () => {
    assert(JSON.stringify(provedoresIgnorados()) === JSON.stringify(['Wafer', 'Decart']), 'filtra nome inválido')
  })
})

Deno.test('regra dos 60%: repetição reserva o tempo típico das etapas seguintes e nunca fica negativa', () => {
  assert(prazoEtapaRoteiroMs('investigador', false, 0) === 30_000, '1ª tentativa no prazo da etapa')
  assert(prazoEtapaRoteiroMs('voz', false, 110_000) === 10_000, '1ª tentativa limitada ao restante')
  // Caso real: investigador travou aos 30 s. Com o prazo cheio das seguintes sobravam 7,998 s e a repetição não abria.
  const retry = prazoEtapaRoteiroMs('investigador', true, 30_002)
  assert(retry >= 8_000 && retry <= 30_000, String(retry))
  // restante 90 s − 60% de (20+28+22+12 = 82 s) = 40,8 s, limitado ao prazo da etapa
  assert(prazoEtapaRoteiroMs('investigador', true, 0) === 30_000, 'limitado ao prazo da etapa')
  assert(prazoEtapaRoteiroMs('diretor', true, 100_000) === 0, 'sem tempo: zero, nunca negativo')
  assert(prazoEtapaRoteiroMs('correcao', true, 119_000) === 1_000, 'última etapa: só o restante')
})
