// Contrato v3: ligações no recorte, ortografia, narrativa sem rótulos e citações [n].
import {
  assessInferenceKey,
  CHAT_MAX_TOKENS,
  prepareChat,
  sanearModelo,
  sanitizeAnswer,
  streamPrepared,
  type ChatContextPayload,
  type ChatFinal,
  type ChatSseEvent,
} from './chat_core.ts'
import { corrigirOrtografia, dividirFrases, mencoesNaFrase, semAspasTruncadas, trocarFormulas, verificarLigacoes, verificarOrtografia } from './verificador.ts'
import { createMemoryDb } from './memory_db.ts'
import { finalPlainParts, finalPlainText } from './chat_final.ts'

const USER = '11111111-1111-4111-8111-111111111111'
const CLOCK = () => new Date('2026-11-19T12:00:00-03:00')
const VENEZUELA = JSON.parse(await Deno.readTextFile(new URL('./fixtures_v3_soros_venezuela.json', import.meta.url))) as ChatContextPayload
const LULA = JSON.parse(await Deno.readTextFile(new URL('./fixtures_v3_soros_lula.json', import.meta.url))) as ChatContextPayload

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}
function eq(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) throw new Error(`${message}\n actual=${JSON.stringify(actual)}\n expected=${JSON.stringify(expected)}`)
}
function key() {
  return assessInferenceKey({ data: { limit: 3, limit_reset: 'daily', limit_remaining: 2.5, include_byok_in_limit: false } })
}

const RUIM = 'O Politburo do Comitê Central do PCUS decidiu 300 mil dólares ao Partido Comunista da Venezuela [PR21-NF01]. O ramo venezuelano da família Soros recebeu 300 mil dólares do Politburo [PR21-NF01]. George Soros financiou o Partido Comunista da Venezuela [PR21-NF01].'
const BOM = 'O Politburo do Comitê Central do PCUS decidiu 300 mil dólares ao Partido Comunista da Venezuela em 1969 [PR21-NF01].'

function jsonResposta(texto: string, em_aberto: string | null = null) {
  return JSON.stringify({
    blocos: [{ tipo: 'documentado', texto, entidades: ['politburo_pcus', 'pc_venezuela'], relacoes: ['PR21-E009'], fontes: ['PR21-NF01', 'PR21-NF02'] }],
    sem_base: false,
    em_aberto,
  })
}

async function rodar(saidas: string[], ctx: ChatContextPayload = VENEZUELA, repetirCurto = true) {
  const store = createMemoryDb({ clock: CLOCK })
  store.chatContext = async () => JSON.parse(JSON.stringify(ctx))
  const prepared = await prepareChat({
    userId: USER,
    body: { mensagem: 'Qual o registro de Soros e do Partido Comunista da Venezuela?', contexto: { entidades: [] }, modelo: 'basico' },
    db: store,
    clock: CLOCK,
    inferenceKey: key(),
  })
  if (!prepared.ok) throw new Error(`prepare falhou: ${JSON.stringify(prepared.event)}`)
  const emitted: ChatSseEvent[] = []
  const logs: string[] = []
  const prev = console.info
  console.info = (...args: unknown[]) => { logs.push(args.map((item) => String(item)).join(' ')) }
  let chamadas = 0
  try {
    await streamPrepared({
      prepared,
      db: store,
      repetirCurto,
      openrouter: {
        async *stream() {
          const raw = saidas[Math.min(chamadas, saidas.length - 1)]
          chamadas += 1
          yield { delta: raw }
          yield { usage: { prompt_tokens: 20, completion_tokens: 80, cost: 0.0002 } }
        },
      },
      signal: new AbortController().signal,
      emit: (event) => emitted.push(event),
    })
  } finally {
    console.info = prev
  }
  return { emitted, chamadas, logs, store }
}

function finalOf(events: ChatSseEvent[]): ChatFinal {
  const event = events.find((item) => item.event === 'final')
  assert(event && event.event === 'final', `sem final: ${events.map((item) => item.event).join(',')}`)
  return event.data
}

Deno.test('v3 Venezuela: ramo e Soros no PR21 violam; o Politburo e a ausência passam', () => {
  const ramo = verificarLigacoes('O ramo venezuelano da família Soros recebeu 300 mil dólares do Politburo [PR21-NF01].', VENEZUELA)
  assert(!ramo.ok && ramo.violacoes.some((item) => item.motivo === 'ramo da família'), JSON.stringify(ramo.violacoes))
  const soros = verificarLigacoes('George Soros financiou o Partido Comunista da Venezuela [PR21-NF01].', VENEZUELA)
  assert(!soros.ok && soros.violacoes.some((item) => item.motivo === 'par sem relação no recorte'), JSON.stringify(soros.violacoes))
  const ok = verificarLigacoes('O Politburo decidiu 300 mil dólares ao Partido Comunista da Venezuela [PR21-NF01].', VENEZUELA)
  assert(ok.ok, JSON.stringify(ok.violacoes))
  const cheio = verificarLigacoes(BOM, VENEZUELA)
  assert(cheio.ok, JSON.stringify(cheio.violacoes))
  const ausencia = verificarLigacoes('Não há registro na base de vínculo entre George Soros e o Partido Comunista da Venezuela.', VENEZUELA)
  assert(ausencia.ok, JSON.stringify(ausencia.violacoes))
  assert(mencoesNaFrase('A família Soros recebeu o índice.', VENEZUELA).includes('soros'), 'família casa o índice')
  assert(!mencoesNaFrase('A família Soros recebeu o índice.', VENEZUELA).includes('george_soros'), 'sobrenome dentro de família não vira pessoa')
  assert(mencoesNaFrase('George Soros pagou.', VENEZUELA).includes('george_soros'), 'pessoa pelo nome')
  eq(dividirFrases('O Fundo registrou R$ 1.716.116 em 2022. O ano seguinte repetiu o valor.').length, 2, 'número não parte a frase')
  eq(dividirFrases('Se o IBEC financiou a campanha de 1916. o contrato segue.').length, 2, 'ponto seguido de minúscula parte a frase')
})

Deno.test('v3 Soros e Lula: Davos passa e Taube sem aresta viola', () => {
  const davos = verificarLigacoes('George Soros encontrou Luiz Inácio Lula da Silva em Davos [SL-F05].', LULA)
  assert(davos.ok, JSON.stringify(davos.violacoes))
  const taube = verificarLigacoes('Luiz Inácio Lula da Silva encontrou Nils O. Taube.', LULA)
  assert(!taube.ok && taube.violacoes.some((item) => item.motivo === 'par sem relação no recorte'), JSON.stringify(taube.violacoes))
})

Deno.test('v3 menção não casa nome contido em nome maior', () => {
  const ctx = {
    entidades: [
      { id: 'osf', nome: 'Open Society Foundations', tipo: 'fundacao' },
      { id: 'fpos', nome: 'Foundation to Promote Open Society', tipo: 'fundacao' },
      { id: 'os', nome: 'Open Society', tipo: 'fundacao' },
    ],
  }
  eq(mencoesNaFrase('A Foundation to Promote Open Society publicou o texto.', ctx).join(','), 'fpos', 'nome longo ganha')
  eq(mencoesNaFrase('Fundou a Open Society no mesmo ano.', ctx).join(','), 'os', 'nome curto só quando o longo não está')
})

Deno.test('v3 ortografia, rótulo e fórmulas', () => {
  eq(corrigirOrtografia('nãa doação'), 'não a doação', 'nãa')
  eq(corrigirOrtografia('o valor de de caixa'), 'o valor de caixa', 'palavra repetida')
  eq(corrigirOrtografia('o conteúdo do encontro'), 'o conteúdo do encontro', 'acento não parte a palavra')
  assert(!verificarOrtografia('o conteúdo do encontro').some((item) => item.startsWith('repetida')), 'conteúdo do não é repetição')
  assert(!corrigirOrtografia('não há doações no coração').includes('não a'), 'não e coração ficam')
  assert(!/\bDOCUMENTADO\b/.test(corrigirOrtografia('DOCUMENTADO O fato ficou.')), 'rótulo sai')
  const trocada = trocarFormulas('Tudo indica que o fundo cresceu. O padrão sugere que o ciclo fechou.')
  assert(trocada.startsWith('Como interpretação, o fundo cresceu.'), trocada)
  assert(/lida em conjunto, a documentação sugere o ciclo fechou/i.test(trocada), trocada)
  assert(!/Tudo indica|O padrão sugere/i.test(trocada), trocada)
  assert(verificarOrtografia('Tudo indica que sim. DOCUMENTADO. nãa doação. de de').length >= 3, 'detecta fórmula, rótulo e ortografia')
})

Deno.test('v3 saneamento não traduz Soros Fund Management', () => {
  const ctx = JSON.parse(JSON.stringify(VENEZUELA)) as ChatContextPayload
  const { answer } = sanitizeAnswer({
    blocos: [{
      tipo: 'documentado',
      texto: 'George Soros criou a Soros Fund Management LLC. A Soros Fund Management segue o contrato.',
      entidades: ['george_soros', 'sfm'],
      relacoes: ['SOE02'],
      fontes: ['SO07'],
    }],
  }, ctx)
  const texto = answer.blocos.map((bloco) => bloco.texto).join('\n')
  assert(texto.includes('Soros Fund Management LLC'), texto)
  assert(texto.includes('Soros Fund Management'), texto)
  assert(!/Gestão|gestão/.test(texto), texto)
})

Deno.test('v3 duas tentativas ruins: o final não liga Soros ao PR21', async () => {
  const { emitted, chamadas, logs } = await rodar([jsonResposta(RUIM), jsonResposta(RUIM)])
  eq(chamadas, 2, 'uma regeneração')
  const final = finalOf(emitted)
  const texto = final.blocos.map((bloco) => bloco.texto).join('\n')
  assert(!/ramo venezuelano/i.test(texto), texto)
  assert(!/George Soros financiou/i.test(texto), texto)
  assert(/decidiu 300 mil dólares/i.test(texto), texto)
  assert(!/\[PR21-NF01\]/.test(texto), texto)
  const eventos = logs.map((linha) => { try { return JSON.parse(linha) as { evento?: string; motivo?: string } } catch { return null } })
    .filter((item) => item?.evento === 'chat_verificador')
  eq(eventos.length, 1, 'um log do verificador')
  assert(eventos[0]?.motivo?.includes('ligacao'), JSON.stringify(eventos[0]))
  assert(!JSON.stringify(eventos[0]).includes('ramo venezuelano'), 'log sem a frase')
})

Deno.test('v3 segunda tentativa corrigida é a que fica', async () => {
  const { emitted, chamadas } = await rodar([jsonResposta(RUIM), jsonResposta(BOM)])
  eq(chamadas, 2, 'usa a segunda chamada')
  const texto = finalOf(emitted).blocos.map((bloco) => bloco.texto).join('\n')
  assert(texto.includes('em 1969'), texto)
  assert(!/ramo venezuelano|George Soros financiou/i.test(texto), texto)
})

Deno.test('v3 montagem: um bloco, [n] contínuo, Fontes e sem pergunta fixa', async () => {
  const paragrafos = [
    'O Politburo do Comitê Central do PCUS decidiu 300 mil dólares ao Partido Comunista da Venezuela [PR21-NF01][PR21-NF02].',
    'O Partido Comunista da Venezuela constava na lista daquele janeiro [PR21-NF02].',
    'O registro de 1969 descreve a transferência ao Partido Comunista da Venezuela [PR21-NF01].',
    'O Partido Comunista da Venezuela aparece de novo no extrato [PR21-NF02].',
    'A decisão de 1969 ficou registrada para o Partido Comunista da Venezuela [PR21-NF01].',
  ]
  const bruto = JSON.stringify({
    blocos: [
      { tipo: 'documentado', texto: paragrafos.join('\n\n'), entidades: ['politburo_pcus', 'pc_venezuela'], relacoes: ['PR21-E009'], fontes: ['PR21-NF01', 'PR21-NF02'] },
      { tipo: 'inferencia', texto: 'Não há registro na base de vínculo entre George Soros e o Partido Comunista da Venezuela.', base: [], justificativa: 'Lacuna.' },
    ],
    sem_base: false,
    em_aberto: 'O que a lista de janeiro de 1969 ainda deixa em aberto?',
  })
  const { emitted, chamadas } = await rodar([bruto], VENEZUELA, false)
  eq(chamadas, 1, 'texto já longo não repete por blocos')
  const final = finalOf(emitted)
  eq(final.blocos.length, 1, 'um bloco')
  eq(final.blocos[0].tipo, 'documentado', 'documentado')
  const texto = final.blocos[0].texto
  assert(!/DOCUMENTADO|INFERÊNCIA|HIPÓTESE|\bFATO\b/.test(texto), texto)
  assert(!/Que documento detalharia/.test(texto), texto)
  assert(texto.includes('O que a base não prova:'), texto)
  assert(texto.includes('O que a lista de janeiro de 1969 ainda deixa em aberto?'), texto)
  assert(/\[1\]\[2\]/.test(texto), texto)
  assert(!/\[PR21-NF/.test(texto), texto)
  assert(texto.includes('Fontes:'), texto)
  assert(texto.includes('Extrato do Politburo do CC do PCUS'), texto)
  assert(texto.includes('2026-11-05'), texto)
  assert(texto.includes('https://bukovsky-archive.com/wp-content/uploads/2015/07/8-jan-69-4-pp-pb-111-162.pdf'), texto)
  eq(JSON.stringify(final.fontes), JSON.stringify(['PR21-NF01', 'PR21-NF02']), 'fontes na ordem da aparição')
  eq(JSON.stringify(final.fontes_numeradas), JSON.stringify([{ n: 1, id: 'PR21-NF01' }, { n: 2, id: 'PR21-NF02' }]), 'numeração')
  for (const id of final.fontes) assert(final.fontes_detalhe[id]?.titulo, id)
  const proibida = JSON.stringify({
    blocos: [{ tipo: 'documentado', texto: paragrafos.join('\n\n'), entidades: ['politburo_pcus', 'pc_venezuela'], relacoes: ['PR21-E009'], fontes: ['PR21-NF01'] }],
    sem_base: false,
    em_aberto: 'Que documento detalharia o papel de Soros?',
  })
  const segunda = await rodar([proibida], VENEZUELA, false)
  assert(!finalOf(segunda.emitted).blocos[0].texto.includes('Que documento detalharia'), 'pergunta fixa não entra')
})

Deno.test('v3 telegram parte o texto por parágrafo e não repete Fontes', () => {
  const longo = Array.from({ length: 80 }, (_, i) => `Parágrafo ${i} registra o fato público com detalhe suficiente para passar o limite.`).join('\n\n')
  const result = {
    status: 200,
    final: {
      conversa_id: 'c',
      blocos: [{ tipo: 'documentado' as const, texto: `${longo}\n\nFontes:\n[1] Título — editor, 2026-11-05. https://example.org/a`, entidades: [], relacoes: [], fontes: ['SO05'] }],
      entidades: [],
      fontes: ['SO05'],
      fontes_detalhe: { SO05: { titulo: 'Título', url: 'https://example.org/a' } },
      fontes_numeradas: [{ n: 1, id: 'SO05' }],
      avisos: [],
      custo_real: 0,
      gratis_restantes: 1,
      saldo_pago: 0,
    },
  }
  const parts = finalPlainParts(result)
  assert(parts.length > 1, 'passa de 3900 em partes')
  assert(parts.every((parte) => parte.length <= 3900 || !parte.includes('\n\n')), 'parte longa é um parágrafo inteiro')
  eq(finalPlainText(result), parts.join('\n\n'), 'texto pleno é a junção')
  const junto = finalPlainText(result)
  eq((junto.match(/Fontes:/g) ?? []).length, 1, 'não repete a lista')
  assert(!junto.includes('DOCUMENTADO'), 'sem rótulo')
  assert(junto.includes('Cota grátis restante: 1.'), 'cota')
})

function textoBlocos(answer: { blocos: { texto: string }[] }): string {
  return answer.blocos.map((bloco) => bloco.texto).join('\n')
}

Deno.test('v3 ortografia: ãa vira ão a e preserva irmãs, mãos e cidadãos', () => {
  eq(
    corrigirOrtografia('Sãas doações e nãa taxa. As irmãs e as mãos dos cidadãos.'),
    'São as doações e não a taxa. As irmãs e as mãos dos cidadãos.',
    'til solto',
  )
  assert(!corrigirOrtografia('não há doações no coração').includes('não a'), 'não e coração ficam')
})

Deno.test('v3 o próprio recorte concorda com a documentação', () => {
  const { answer } = sanitizeAnswer({
    blocos: [{ tipo: 'documentado', texto: 'O próprio recorte separa as duas linhas.', entidades: [], relacoes: [], fontes: [] }],
  }, VENEZUELA)
  const texto = textoBlocos(answer)
  assert(/a própria documentação separa/i.test(texto), texto)
  assert(!/o próprio documentação|recorte/i.test(texto), texto)
})

Deno.test('v3 Nova York no recorte fica e a resposta não abre sem sujeito', async () => {
  const bruto = JSON.stringify({
    blocos: [{
      tipo: 'documentado',
      texto: [
        'Em conversa com a Folha de S.Paulo na noite de 6 de junho de 2002, em Nova York, George Soros avaliou Luiz Inácio Lula da Silva [SL-F01]. Disse que, se José Serra vencesse, os mercados se acalmariam [SL-F01].',
        'Em 26 de janeiro de 2003, no Fórum Econômico Mundial em Davos, George Soros encontrou o presidente Luiz Inácio Lula da Silva.',
        'Em Nova York, na noite de 9 de dezembro de 2002, George Soros falou de Luiz Inácio Lula da Silva [SL-F04].',
        'Em entrevista publicada em 24 de agosto de 2025, Alex Soros falou de Luiz Inácio Lula da Silva [SL-F13].',
      ].join('\n\n'),
      entidades: ['george_soros', 'luiz_inacio_lula_da_silva', 'alex_soros'],
      relacoes: ['SL01', 'SL04', 'SL03', 'SL14'],
      fontes: ['SL-F01', 'SL-F04', 'SL-F13'],
    }],
    sem_base: false,
  })
  const { emitted } = await rodar([bruto], LULA, false)
  const final = finalOf(emitted)
  const texto = final.blocos.map((bloco) => bloco.texto).join('\n')
  assert(/Nova York/.test(texto), texto)
  assert(/George Soros avaliou/.test(texto), texto)
  assert(!/(^|\n\n)Disse que\b/.test(texto), texto)
  assert(!/(^|\n\n)Afirmou que\b/.test(texto), texto)
  const mapa = new Map((final.fontes_numeradas ?? []).map((item) => [item.n, item.id]))
  const davos = texto.split(/\n\s*\n/).find((p) => /26 de janeiro de 2003/.test(p)) ?? ''
  const ids = [...davos.matchAll(/\[(\d+)\]/g)].map((item) => mapa.get(Number(item[1])))
  assert(ids.includes('SL-F05'), `Davos sem a Folha de 2003: ${davos} mapa=${JSON.stringify([...mapa])}`)
  assert(texto.includes('2003-01-27'), texto)
  assert(!/\[SL-\]/.test(texto), texto)
})

Deno.test('v3 Nova York fora do recorte: oração sem sujeito ganha o nome', () => {
  const mini = {
    raizes: [{ id: 'george_soros', nome: 'George Soros', tipo: 'pessoa' }],
    entidades: [{ id: 'george_soros', nome: 'George Soros', tipo: 'pessoa' }],
    relacoes: [{ id: 'SL01', origem: 'george_soros', destino: 'luiz_inacio_lula_da_silva', fontes: ['SL-F01'] }],
    fontes: [{ id: 'SL-F01', titulo: 'Soros diz que Lula seria o caos', publicado_em: '2002-06-08', editor: 'Folha de S.Paulo', tipo: 'documento_primario' }],
  } as ChatContextPayload
  const { answer } = sanitizeAnswer({
    blocos: [{
      tipo: 'documentado',
      texto: 'Em Nova York, George Soros avaliou o mercado [SL-F01]. Disse que, se José Serra vencesse, os mercados se acalmariam [SL-F01].',
      entidades: ['george_soros'],
      relacoes: ['SL01'],
      fontes: ['SL-F01'],
    }],
  }, mini)
  const texto = textoBlocos(answer)
  assert(!/Nova York/.test(texto), texto)
  assert(/George Soros disse que, se José Serra vencesse/.test(texto), texto)
  assert(!/(^|\n\n)Disse que\b/.test(texto), texto)
  assert(texto.includes('[SL-F01]'), texto)
})

Deno.test('v3 ligação falsa não vira sujeito da frase seguinte', async () => {
  const bruto = JSON.stringify({
    blocos: [{
      tipo: 'documentado',
      texto: [
        'George Soros financiou o Partido Comunista da Venezuela [PR21-NF01].',
        'Disse que o repasse foi imediato.',
        'O Politburo do Comitê Central do PCUS decidiu 300 mil dólares ao Partido Comunista da Venezuela em 1969 [PR21-NF01].',
        'O registro de 1969 descreve a transferência ao Partido Comunista da Venezuela [PR21-NF01].',
        'A decisão de 1969 ficou registrada para o Partido Comunista da Venezuela [PR21-NF02].',
      ].join('\n\n'),
      entidades: ['george_soros', 'politburo_pcus', 'pc_venezuela'],
      relacoes: ['PR21-E009'],
      fontes: ['PR21-NF01', 'PR21-NF02'],
    }],
    sem_base: false,
  })
  const { emitted } = await rodar([bruto, bruto])
  const texto = finalOf(emitted).blocos.map((bloco) => bloco.texto).join('\n')
  assert(!/financiou o Partido Comunista da Venezuela/i.test(texto), texto)
  assert(!/disse que o repasse foi imediato/i.test(texto), texto)
  assert(!/(^|\n\n)Disse que\b/.test(texto), texto)
  assert(/300 mil dólares/i.test(texto), texto)
})

Deno.test('v3 ano troca a fonte: 1969 não cita 1980 e 1980 não cita 1969', () => {
  const { answer } = sanitizeAnswer({
    blocos: [{
      tipo: 'documentado',
      texto: [
        'O extrato do Politburo do Comitê Central do PCUS de 8 de janeiro de 1969, Pb 111/163, inclui para o ano de 1969 uma decisão de ajuda de 300.000 dólares ao Partido Comunista da Venezuela [PR21-NF08].',
        'O extrato do Politburo de 29 de dezembro de 1980, Pb 230/34, inclui para o auxílio de 1981 uma decisão de 400.000 dólares ao Partido Comunista da Venezuela [PR21-NF01].',
      ].join('\n\n'),
      entidades: ['politburo_pcus', 'pc_venezuela'],
      relacoes: ['PR21-E009', 'PR21-E023'],
      fontes: ['PR21-NF08', 'PR21-NF01'],
    }],
  }, VENEZUELA)
  const texto = textoBlocos(answer)
  const [s1969, s1980] = texto.split(/\n\s*\n/)
  assert(/\[PR21-NF01\]/.test(s1969) && /\[PR21-NF02\]/.test(s1969), s1969)
  assert(!/PR21-NF08|PR21-NF07/.test(s1969), s1969)
  assert(/\[PR21-NF07\]/.test(s1980) && /\[PR21-NF08\]/.test(s1980), s1980)
  assert(!/PR21-NF01|PR21-NF02/.test(s1980), s1980)
})

Deno.test('v3 apelido de relação vira as fontes dessa relação', () => {
  const { answer } = sanearModelo({
    blocos: [{
      tipo: 'documentado',
      texto: 'Em 26 de janeiro de 2003, George Soros encontrou Luiz Inácio Lula da Silva em Davos [21].',
      entidades: ['george_soros', 'luiz_inacio_lula_da_silva'],
      relacoes: ['SL04'],
      fontes: [],
    }],
  }, LULA, { '21': 'SL04' })
  const texto = textoBlocos(answer)
  assert(texto.includes('[SL-F05]') && texto.includes('[SL-F06]'), texto)
  assert(!/\[21\]|\[SL-F01\]|\[SO05\]/.test(texto), texto)
})

Deno.test('v3 citação inventada e aspas cortadas saem', () => {
  const { answer } = sanitizeAnswer({
    blocos: [{
      tipo: 'documentado',
      texto: 'A Gazeta registrou o fato [SL-F14]. George Soros disse «te...» sobre Luiz Inácio Lula da Silva [SL-F05]. George Soros repetiu «tem de dar certo» a Luiz Inácio Lula da Silva [SL-F05].',
      entidades: ['george_soros', 'luiz_inacio_lula_da_silva'],
      relacoes: ['SL04'],
      fontes: ['SL-F05'],
    }],
  }, LULA)
  const texto = textoBlocos(answer)
  assert(!/\[SL-\]|\[SL-F14\]|«te\.\.\.|«te…/.test(texto), texto)
  assert(texto.includes('«tem de dar certo»'), texto)
  assert(texto.includes('[SL-F05]'), texto)
  const davos = sanitizeAnswer({
    blocos: [{
      tipo: 'documentado',
      texto: 'Em 26 de janeiro de 2003, George Soros encontrou Luiz Inácio Lula da Silva; segundo a Folha, disse que o governo Lula «te...» [SL-F04].',
      entidades: ['george_soros', 'luiz_inacio_lula_da_silva'],
      relacoes: ['SL04'],
      fontes: ['SL-F04'],
    }],
  }, LULA)
  const davosTexto = textoBlocos(davos.answer)
  assert(!/«te|disse que o governo Lula/.test(davosTexto), davosTexto)
  assert(/encontrou Luiz Inácio Lula da Silva/.test(davosTexto), davosTexto)
  assert(davosTexto.includes('[SL-F05]'), davosTexto)
})

Deno.test('v3 Lula é menção e Soros solto só viola sem relação', () => {
  assert(mencoesNaFrase('o governo Lula', LULA).includes('luiz_inacio_lula_da_silva'), 'Lula')
  const encontrou = verificarLigacoes('Soros encontrou Lula em Davos.', LULA)
  assert(encontrou.ok, JSON.stringify(encontrou.violacoes))
  const pcv = verificarLigacoes('Soros financiou o Partido Comunista da Venezuela [PR21-NF01].', VENEZUELA)
  assert(!pcv.ok && pcv.violacoes.some((item) => item.motivo === 'par sem relação no recorte'), JSON.stringify(pcv.violacoes))
})

Deno.test('v3 vínculo contrastivo e anáfora violam; negação do vínculo passa', () => {
  const falsas = [
    'O vínculo documentado entre a rede de George Soros e a Venezuela não passa por Caracas, e sim por Moscou.',
    'O vínculo documentado entre a rede de George Soros e a Venezuela não passa por Caracas, mas sim por Moscou.',
    'O que liga George Soros a essas decisões soviéticas é apenas o índice familiar que o identifica como fundador de suas próprias estruturas.',
    'O que conecta George Soros a essas decisões soviéticas é apenas o índice familiar.',
    'O que liga George Soros a essas decisões não passa por Caracas, senão por Moscou.',
  ]
  for (const frase of falsas) {
    const r = verificarLigacoes(frase, VENEZUELA)
    assert(!r.ok && r.violacoes.some((item) => item.motivo === 'vínculo sem relação no recorte'), `${frase}\n${JSON.stringify(r.violacoes)}`)
  }
  const neg = verificarLigacoes('O registro documental disponível não estabelece vínculo entre George Soros e a Venezuela.', VENEZUELA)
  assert(neg.ok, JSON.stringify(neg.violacoes))
  const trilha = verificarLigacoes('A decisão é do Politburo, não de Soros, e o registro é de ajuda decidida, não de recibo.', VENEZUELA)
  assert(trilha.ok, JSON.stringify(trilha.violacoes))
  const separadas = verificarLigacoes('A decisão é do Politburo, não de Soros.', VENEZUELA)
  assert(separadas.ok, JSON.stringify(separadas.violacoes))
})

Deno.test('v3 ponte não valida frase A–B sem intermediário', () => {
  const ctx = {
    entidades: [
      { id: 'a', nome: 'Alpha Pessoa', tipo: 'pessoa' },
      { id: 'c', nome: 'Camilo Meio', tipo: 'pessoa' },
      { id: 'd', nome: 'Delta Ponte', tipo: 'pessoa' },
      { id: 'b', nome: 'Beta Pessoa', tipo: 'pessoa' },
    ],
    relacoes: [
      { id: 'r1', origem: 'a', destino: 'c', tipo: 'encontro_documentado' },
      { id: 'r2', origem: 'c', destino: 'd', tipo: 'encontro_documentado' },
      { id: 'r3', origem: 'd', destino: 'b', tipo: 'encontro_documentado' },
    ],
    ligacoes_entre_raizes: [{ de: 'a', para: 'b', via: 'caminho', relacoes: ['r1', 'r2', 'r3'] }],
  }
  const direto = verificarLigacoes('Alpha Pessoa financiou Beta Pessoa.', ctx)
  assert(!direto.ok && direto.violacoes.some((item) => item.motivo === 'par sem relação no recorte'), JSON.stringify(direto.violacoes))
  const meio = verificarLigacoes('Alpha Pessoa chegou a Beta Pessoa por Camilo Meio.', ctx)
  assert(meio.ok, JSON.stringify(meio.violacoes))
  const negado = verificarLigacoes('Alpha Pessoa financiou Beta Pessoa sem passar por Camilo Meio.', ctx)
  assert(!negado.ok && negado.violacoes.some((item) => item.motivo === 'par sem relação no recorte'), JSON.stringify(negado.violacoes))
})

Deno.test('v3 controle, moeda, grupo e ramo com hífen', () => {
  const par = {
    entidades: [
      { id: 'ana', nome: 'Ana Lima', tipo: 'pessoa' },
      { id: 'banco', nome: 'Beta Banco', tipo: 'empresa' },
    ],
    relacoes: [{ id: 'r', origem: 'ana', destino: 'banco', tipo: 'financiamento' }],
  }
  const sem = verificarLigacoes('Ana Lima controla Beta Banco.', par)
  assert(!sem.ok && sem.violacoes.some((item) => item.motivo === 'controle sem relação formal'), JSON.stringify(sem.violacoes))
  const com = verificarLigacoes('Ana Lima controla Beta Banco.', { ...par, relacoes: [{ id: 'r', origem: 'ana', destino: 'banco', tipo: 'controle' }] })
  assert(com.ok, JSON.stringify(com.violacoes))
  const nega = verificarLigacoes('Ana Lima não controla Beta Banco.', par)
  assert(nega.ok, JSON.stringify(nega.violacoes))
  const dono = verificarLigacoes('Ana Lima é dona de Beta Banco.', par)
  assert(!dono.ok && dono.violacoes.some((item) => item.motivo === 'controle sem relação formal'), JSON.stringify(dono.violacoes))
  const atras = verificarLigacoes('Ana Lima está por trás de Beta Banco.', par)
  assert(!atras.ok, JSON.stringify(atras.violacoes))

  const moeda = verificarLigacoes('O grant foi de US$ 228.000, ou R$ 1.200.000.', { entidades: [], relacoes: [], fontes: [] })
  assert(!moeda.ok && moeda.violacoes.some((item) => item.motivo === 'moedas equiparadas'), JSON.stringify(moeda.violacoes))
  const paren = verificarLigacoes('O grant foi US$ 228.000 (R$ 1.200.000).', { entidades: [], relacoes: [], fontes: [] })
  assert(!paren.ok, JSON.stringify(paren.violacoes))
  const equiv = verificarLigacoes('O grant de US$ 228.000 é equivalente a R$ 1.200.000.', { entidades: [], relacoes: [], fontes: [] })
  assert(!equiv.ok, JSON.stringify(equiv.violacoes))
  const fonte = verificarLigacoes('O grant foi de US$ 228.000, ou R$ 1.200.000.', {
    entidades: [],
    relacoes: [],
    fontes: [{ id: 'SO10', titulo: 'Demonstração', localizador: 'Receita de US$ 228.000 e R$ 1.200.000 no mesmo exercício.' }],
  })
  assert(fonte.ok, JSON.stringify(fonte.violacoes))
  const centavos = verificarLigacoes('O grant foi de US$ 228.000,00, ou R$ 1.200.000,00.', {
    entidades: [],
    relacoes: [],
    fontes: [{ id: 'SO10', titulo: 'Demonstração', localizador: 'Receita de US$ 228.000 e R$ 1.200.000 no mesmo exercício.' }],
  })
  assert(centavos.ok, JSON.stringify(centavos.violacoes))

  const judeus = verificarLigacoes('Os judeus decidiram o contrato.', { entidades: [], relacoes: [] })
  assert(!judeus.ok && judeus.violacoes.some((item) => item.motivo === 'grupo sem relação no recorte'), JSON.stringify(judeus.violacoes))
  const judeusNega = verificarLigacoes('Não há registro de que os judeus tenham decidido o contrato.', { entidades: [], relacoes: [] })
  assert(judeusNega.ok, JSON.stringify(judeusNega.violacoes))
  const rot = {
    entidades: [
      { id: 'rot', nome: 'Rothschild', tipo: 'familia' },
      { id: 'br', nome: 'Brasil Império', tipo: 'estado' },
    ],
    relacoes: [] as Array<{ id: string; origem: string; destino: string; tipo: string }>,
  }
  const osRot = verificarLigacoes('Os Rothschild decidiram o empréstimo.', rot)
  assert(!osRot.ok && osRot.violacoes.some((item) => item.motivo === 'grupo sem relação no recorte'), JSON.stringify(osRot.violacoes))
  const fam = verificarLigacoes('A família Rothschild financiou o Brasil Império.', rot)
  assert(!fam.ok, JSON.stringify(fam.violacoes))
  const famOk = verificarLigacoes('A família Rothschild financiou o Brasil Império.', {
    ...rot,
    relacoes: [{ id: 'e', origem: 'rot', destino: 'br', tipo: 'emprestimo' }],
  })
  assert(famOk.ok, JSON.stringify(famOk.violacoes))

  const hifen = verificarLigacoes('O ramo latino-americano da família Soros recebeu ajuda.', VENEZUELA)
  assert(!hifen.ok && hifen.violacoes.some((item) => item.motivo === 'ramo da família'), JSON.stringify(hifen.violacoes))
})

Deno.test('v3 fórmulas novas saem do texto', () => {
  for (const formula of ['Siga o dinheiro', 'Quer saber mais?', 'quem lucrou', 'Quem mandou']) {
    assert(verificarOrtografia(`Antes. ${formula} segue.`).some((item) => item.startsWith('formula')), formula)
    const trocada = trocarFormulas(`Antes. ${formula} segue.`)
    assert(!trocada.toLowerCase().includes(formula.toLowerCase().replace('?', '')), `${formula} -> ${trocada}`)
  }
})

Deno.test('v3 citação sai da aspa e o ano 2026 fica com a Gazeta', () => {
  const texto = 'Após o segundo turno das eleições presidenciais de 25 de outubro de 2026, a Gazeta do Povo reproduziu publicação atribuída a Alex Soros no X: «Lula, Lula, Lula [SL-F16]! Parabéns ao Brasil por se posicionar contra o autoritarismo mais uma vez!» [SL-F13].'
  const { answer } = sanitizeAnswer({
    blocos: [{
      tipo: 'documentado',
      texto,
      entidades: ['alex_soros', 'luiz_inacio_lula_da_silva'],
      relacoes: ['SL14', 'SL15'],
      fontes: ['SL-F13', 'SL-F16'],
    }],
  }, LULA)
  const out = textoBlocos(answer)
  assert(!/«[^»]*\[[A-Za-z0-9]/.test(out), out)
  assert(out.includes('[SL-F16]'), out)
  assert(!out.includes('[SL-F13]'), out)
  assert(/Lula, Lula, Lula!/.test(out), out)
})

Deno.test('v3 990-PF FY2024 cita o formulário e não a CNN', () => {
  const texto = "O 990-PF FY2024 da Foundation to Promote Open Society lista Alexander Soros como 'DIRECTOR' [SL-F10]."
  const { answer } = sanitizeAnswer({
    blocos: [{
      tipo: 'documentado',
      texto,
      entidades: ['alex_soros', 'fpos'],
      relacoes: ['PR23b-E064'],
      fontes: ['SL-F10'],
    }],
  }, LULA)
  const out = textoBlocos(answer)
  assert(out.includes('[PR23b-NF03]'), out)
  assert(!out.includes('[SL-F10]'), out)
  assert(/Alexander Soros/.test(out), out)
})

Deno.test('v3 negação só isenta o escopo do vínculo', () => {
  const violam = [
    'O vínculo entre George Soros e a Venezuela não documenta repasse, mas o nexo existe.',
    'O vínculo documentado entre George Soros e a Venezuela não aparece em Caracas; o caminho é Moscou.',
    'O que liga George Soros a essas decisões soviéticas não mostra um contrato.',
    'O que liga George Soros a essas decisões soviéticas não prova financiamento.',
    'O vínculo entre George Soros e a Venezuela passa por Moscou, "disse o texto. Não aparece no arquivo.',
  ]
  for (const frase of violam) {
    const r = verificarLigacoes(frase, VENEZUELA)
    assert(!r.ok && r.violacoes.some((item) => item.motivo === 'vínculo sem relação no recorte' || item.motivo === 'par sem relação no recorte'), `${frase}\n${JSON.stringify(r.violacoes)}`)
  }
  const partes = dividirFrases('O vínculo entre George Soros e a Venezuela passa por Moscou, "disse o texto. Não aparece no arquivo.')
  eq(partes.length, 2, JSON.stringify(partes))
  const passam = [
    'Não há vínculo entre George Soros e a Venezuela, e sim dois arquivos separados do Politburo.',
    'Não há qualquer vínculo entre George Soros e a Venezuela.',
    'A Venezuela aparece no arquivo soviético como destino de decisões de ajuda do Politburo em 1969 e 1980, e não como vínculo com a rede de George Soros.',
    'George Soros não controla o Partido Comunista da Venezuela.',
  ]
  for (const frase of passam) {
    const r = verificarLigacoes(frase, VENEZUELA)
    assert(r.ok, `${frase}\n${JSON.stringify(r.violacoes)}`)
  }
  const citacao = 'George Soros comentou o arquivo. «O Partido Comunista da Venezuela recebeu a cota. O valor não é doação da Open Society Foundations.»'
  eq(dividirFrases(citacao).length, 3, JSON.stringify(dividirFrases(citacao)))
  const aspas = verificarLigacoes(citacao, VENEZUELA)
  assert(aspas.ok, JSON.stringify(aspas.violacoes))
  const gazeta = dividirFrases('Após o segundo turno de 2026, a Gazeta reproduziu: «Lula, Lula, Lula! Parabéns ao Brasil mais uma vez!».')
  eq(gazeta.length, 1, JSON.stringify(gazeta))
  const extrato = verificarLigacoes('O extrato controla a lista e George Soros fundou a Open Society Foundations.', {
    entidades: [
      { id: 'george_soros', nome: 'George Soros', tipo: 'pessoa' },
      { id: 'osf', nome: 'Open Society Foundations', tipo: 'fundacao' },
    ],
    relacoes: [{ id: 'r', origem: 'george_soros', destino: 'osf', tipo: 'fundacao' }],
  })
  assert(extrato.ok, JSON.stringify(extrato.violacoes))
})

Deno.test('v3 FBDH: Open Society ambíguo, distinção e citação sem entidade', () => {
  const ctx = {
    entidades: [
      { id: 'fundobrasil', nome: 'Fundo Brasil de Direitos Humanos', tipo: 'fundacao' },
      { id: 'fpos', nome: 'Foundation to Promote Open Society', tipo: 'fundacao' },
      { id: 'osf', nome: 'Open Society Foundations · rede', tipo: 'conjunto' },
      { id: 'osi_fundo_br', nome: 'Open Society Institute · rubrica Fundo Brasil', tipo: 'conjunto' },
      { id: 'osi_2003', nome: 'Open Society Institute · registro de 2003', tipo: 'fundacao' },
      { id: 'instituto_open_society', nome: 'Instituto Open Society', tipo: 'ong' },
      { id: 'osf_clima_prosperidade_2024', nome: 'Open Society · Economic and Climate Prosperity 2024', tipo: 'operacao' },
      { id: 'caso_op18', nome: 'Open Society · estratégia Brasil e América Latina', tipo: 'operacao' },
      { id: 'osf_latam_2025', nome: 'Open Society · estratégia LatAm 2025', tipo: 'operacao' },
      { id: 'ford_foundation', nome: 'Ford Foundation', tipo: 'fundacao' },
      { id: 'brazil_human_rights_fund_foundation', nome: 'Brazil Human Rights Fund Foundation', tipo: 'fundacao' },
    ],
    relacoes: [
      { id: 'SOE48', origem: 'fpos', destino: 'fundobrasil', tipo: 'grant_declarado', fontes: ['SO28'] },
      { id: 'SOE49', origem: 'fpos', destino: 'fundobrasil', tipo: 'grant_declarado', fontes: ['SO29'] },
      { id: 'SOE50', origem: 'osf', destino: 'fundobrasil', tipo: 'beneficiario_declarado', fontes: ['SO35'] },
      { id: 'SOE30', origem: 'osi_fundo_br', destino: 'fundobrasil', tipo: 'receita_restrita_reconhecida', fontes: ['SO10'] },
      { id: 'SOE47', origem: 'fpos', destino: 'osi_2003', tipo: 'organizacoes_irmas_declaradas', fontes: ['SO27'] },
      { id: 'SB20', origem: 'fpos', destino: 'instituto_open_society', tipo: 'financiamento', fontes: ['SO28'] },
      { id: 'SB18', origem: 'fpos', destino: 'brazil_human_rights_fund_foundation', tipo: 'financiamento', fontes: ['SB-F15'] },
      { id: 'T15', origem: 'ford_foundation', destino: 'fundobrasil', tipo: 'doacao', fontes: ['T15-F12'] },
    ],
    fontes: [
      { id: 'SO28', titulo: '990-PF FPOS' },
      { id: 'SO29', titulo: 'Grants Open Society' },
      { id: 'SO10', titulo: 'Demonstrações Fundo Brasil' },
      { id: 'SO35', titulo: 'Beneficiários' },
    ],
  }
  eq(mencoesNaFrase('A Foundation to Promote Open Society publicou o grant.', ctx).join(','), 'fpos', 'span longo vence o segmento Open Society')
  assert(!mencoesNaFrase('A base da Open Society publicou o grant.', ctx).includes('osf_latam_2025'), 'segmento compartilhado não é menção única')
  const semParFalso = (frase: string) => {
    const ruins = verificarLigacoes(frase, ctx).violacoes.filter((item) => item.motivo !== 'fonte de outra entidade atribuída')
    assert(ruins.length === 0, `${frase}\n${JSON.stringify(ruins)}`)
  }
  const intactas = [
    'A base oficial de grants da Open Society registra um grant de US$ 500.000 em 2023 da Foundation to Promote Open Society ao Fundo Brasil de Direitos Humanos, para trabalho em segurança pública, com prazo de dois anos [SO29].',
    'A base pública de concessões da Open Society registra, no ano de 2024, um grant de US$ 3.500.000 da Foundation to Promote Open Society à Brazil Human Rights Fund Foundation, com prazo de três anos [SO29].',
    'São relatos sobre concessões de anos anteriores, não pagamentos da Part XIV, line 3A, do ano fiscal 2021, e o Instituto Open Society não se funde com a rede Open Society Foundations [SO28].',
    'A contabilidade em reais sob a rubrica Open Society Institute não foi conciliada com a declaração da Foundation to Promote Open Society e não deve ser somada nem tratada como o mesmo repasse [SO10].',
    'Em outra pessoa jurídica da mesma rede, a Foundation to Promote Open Society registrou um grant ao Fundo Brasil de Direitos Humanos [SO28]. O grant declarado não prova comando, condição política ou efeito sobre decisões públicas do beneficiário [SO28].',
    'A base de grants da Ford Foundation registra o Fundo Brasil de Direitos Humanos [SO28]. A aprovação não é pagamento, e a doação não é controle [SO28].',
  ]
  for (const frase of intactas) {
    const r = verificarLigacoes(frase, ctx)
    assert(r.ok, `${frase}\n${JSON.stringify(r.violacoes)}`)
  }
  semParFalso('A entidade pagadora é distinta do Open Society Institute e da denominação Open Society Foundations, que designa uma rede de entidades e não uma única pessoa jurídica pagadora de todos os grants [SO28].')
  semParFalso('A Ford Foundation é distinta da ford_motor_company e de henry_ford, e não se infere vínculo por nome [SO28].')
  semParFalso('A aprovação não é pagamento, e a doação não é controle [SO28].')
  const solto = verificarLigacoes('O grant declarado não prova comando, condição política ou efeito sobre decisões públicas do beneficiário [SO28].', ctx)
  assert(!solto.ok && solto.violacoes.some((item) => item.motivo === 'fonte de outra entidade atribuída'), JSON.stringify(solto.violacoes))
})

Deno.test('v3 duas tentativas: fica a que conserva citação; nenhuma citação cai fora da base', async () => {
  const boa = 'O Politburo do Comitê Central do PCUS decidiu 300 mil dólares ao Partido Comunista da Venezuela em 1969 [PR21-NF01]. O Partido Comunista da Venezuela constava na lista daquele janeiro [PR21-NF02].'
  const ruim = 'George Soros financiou o Partido Comunista da Venezuela [PR21-NF01].'
  const mantida = await rodar([jsonResposta(`${boa} ${ruim}`), jsonResposta(ruim)])
  eq(mantida.chamadas, 2, 'regenera uma vez')
  const texto = finalOf(mantida.emitted).blocos.map((bloco) => bloco.texto).join('\n')
  assert(/decidiu 300 mil dólares/.test(texto), texto)
  assert(!/financiou o Partido Comunista/.test(texto), texto)
  const vazia = await rodar([jsonResposta(ruim), jsonResposta(ruim)])
  const erro = vazia.emitted.find((item) => item.event === 'error')
  assert(erro && erro.event === 'error' && erro.data.code === 'fora_da_base', JSON.stringify(vazia.emitted.map((item) => item.event)))
})

Deno.test('v3 frase copiada do recorte cortado e oração sem predicado saem', () => {
  const sensibilizar = 'Em Nova York, na noite de 9 de dezembro de 2002, Soros disse à Folha estar pessimista quanto à capacidade do presidente eleito, Luiz Inácio Lula da Silva, de sensibilizar [9][8][10].'
  const davos = 'Em 26 de janeiro de 2003, no Fórum Econômico Mundial em Davos, Soros encontrou Lula; segundo a Folha, Soros disse que o governo Lula «te...» [11][12].'
  const davosEle = 'Em 26 de janeiro de 2003, no Fórum Econômico Mundial em Davos, Soros encontrou Lula; segundo a Folha, ele disse que o governo Lula «te...» [11][12].'
  const fica = 'O extrato Pb 111/163 registra 300.000 dólares ao Partido Comunista da Venezuela [PR21-NF01].'
  const cortada = 'O extrato do Politburo registra o auxílio ao Partido Comunista da Venezuela; o texto copiado termina de sensibilizar [PR21-NF02].'
  const { answer } = sanitizeAnswer({
    blocos: [{
      tipo: 'documentado',
      texto: [fica, sensibilizar, davos, davosEle, cortada].join(' '),
      entidades: ['politburo_pcus', 'pc_venezuela'],
      relacoes: ['PR21-E009'],
      fontes: ['PR21-NF01', 'PR21-NF02'],
    }],
  }, VENEZUELA)
  const texto = textoBlocos(answer)
  assert(texto.includes('O extrato Pb 111/163 registra 300.000 dólares'), texto)
  assert(!/de sensibilizar/.test(texto), texto)
  assert(!/segundo a Folha/.test(texto), texto)
  assert(!/\bele disse\b/.test(texto), texto)
  assert(!/«te/.test(texto), texto)
  assert(/Soros encontrou Lula/.test(texto), texto)
  assert(/registra o auxílio ao Partido Comunista da Venezuela/.test(texto), texto)
  assert(!/texto copiado termina/.test(texto), texto)
  const sozinha = sanitizeAnswer({
    blocos: [{
      tipo: 'documentado',
      texto: 'O que os documentos mostram é outra coisa: o Politburo do Comitê Central do PCUS decidiu trezentos mil dólares ao Partido Comunista da Venezuela [PR21-NF01].',
      entidades: ['politburo_pcus', 'pc_venezuela'],
      relacoes: ['PR21-E009'],
      fontes: ['PR21-NF01'],
    }],
  }, VENEZUELA)
  assert(/O que os documentos mostram é outra coisa:/.test(textoBlocos(sozinha.answer)), textoBlocos(sozinha.answer))
  const ctxCorte = JSON.parse(JSON.stringify(VENEZUELA)) as ChatContextPayload & { corteAspas?: string }
  ctxCorte.corteAspas = 'Segundo a Folha, Soros disse que o governo Lula «te...'
  const fechada = 'Em 26 de janeiro de 2003, no Fórum Econômico Mundial em Davos, Soros encontrou Lula; segundo a Folha, disse que o governo Lula «tem» [11][12].'
  const { answer: answerTem } = sanitizeAnswer({
    blocos: [{
      tipo: 'documentado',
      texto: [fica, fechada].join(' '),
      entidades: ['politburo_pcus', 'pc_venezuela'],
      relacoes: ['PR21-E009'],
      fontes: ['PR21-NF01', 'PR21-NF02'],
    }],
  }, ctxCorte)
  const textoTem = textoBlocos(answerTem)
  assert(/Soros encontrou Lula/.test(textoTem), textoTem)
  assert(!/«tem»/.test(textoTem), textoTem)
  assert(!/disse que o governo Lula/.test(textoTem), textoTem)
  assert(!/segundo a Folha/.test(textoTem), textoTem)
  const cheia = semAspasTruncadas('Soros disse que o governo Lula «tem de dar certo».', ctxCorte)
  assert(cheia.includes('«tem de dar certo»'), cheia)
})

Deno.test('v3 abertura órfã depois da remoção perde o prefixo contrastivo', async () => {
  const corpo = [
    'George Soros financiou o Partido Comunista da Venezuela. O que os documentos mostram é outra coisa: decisões do Politburo do Comitê Central do PCUS incluíram auxílio ao Partido Comunista da Venezuela em 1969 [PR21-NF01].',
    'George Soros financiou o Partido Comunista da Venezuela. Em vez disso, o extrato do Politburo registra trezentos mil dólares ao Partido Comunista da Venezuela [PR21-NF02].',
    'George Soros financiou o Partido Comunista da Venezuela. Ao contrário, a decisão de ajuda é do Politburo e não é recibo [PR21-NF01].',
    'George Soros financiou o Partido Comunista da Venezuela. Pelo contrário, o registro é de ajuda decidida pelo Politburo [PR21-NF01].',
    'George Soros financiou o Partido Comunista da Venezuela. Isso não aparece no arquivo. O Politburo decidiu trezentos mil dólares ao Partido Comunista da Venezuela [PR21-NF01].',
    'George Soros financiou o Partido Comunista da Venezuela. Isso não é o vínculo, o extrato registra a cota do Partido Comunista da Venezuela [PR21-NF02].',
    'George Soros financiou o Partido Comunista da Venezuela. Essa linha não é recibo, e o valor fica no extrato do Politburo [PR21-NF01].',
    'George Soros financiou o Partido Comunista da Venezuela. O que a documentação mostra é outra cadeia, com atores próprios e datas próprias: o Politburo do Comitê Central do PCUS aprovou auxílio ao Partido Comunista da Venezuela em 1969 [PR21-NF01].',
  ].join('\n\n')
  const rodada = await rodar([jsonResposta(corpo), jsonResposta(corpo)])
  const texto = finalOf(rodada.emitted).blocos.map((bloco) => bloco.texto).join('\n')
  assert(!/financiou o Partido Comunista/.test(texto), texto)
  assert(!/é outra coisa:/.test(texto), texto)
  assert(/Decisões do Politburo do Comitê Central do PCUS incluíram auxílio/.test(texto), texto)
  assert(!/Em vez disso/.test(texto), texto)
  assert(/O extrato do Politburo registra trezentos mil dólares/.test(texto), texto)
  assert(!/Ao contrário/.test(texto), texto)
  assert(/A decisão de ajuda é do Politburo/.test(texto), texto)
  assert(!/Pelo contrário/.test(texto), texto)
  assert(/O registro é de ajuda decidida pelo Politburo/.test(texto), texto)
  assert(!/Isso não aparece no arquivo/.test(texto), texto)
  assert(/O Politburo decidiu trezentos mil dólares/.test(texto), texto)
  assert(!/Isso não é o vínculo/.test(texto), texto)
  assert(/O extrato registra a cota do Partido Comunista da Venezuela/.test(texto), texto)
  assert(!/Essa linha/.test(texto), texto)
  assert(/E o valor fica no extrato do Politburo/.test(texto), texto)
  assert(!/é outra cadeia/.test(texto), texto)
  assert(/O Politburo do Comitê Central do PCUS aprovou auxílio ao Partido Comunista da Venezuela em 1969/.test(texto), texto)
  const intacta = await rodar([jsonResposta('O que os documentos mostram é outra coisa: o Politburo do Comitê Central do PCUS decidiu trezentos mil dólares ao Partido Comunista da Venezuela [PR21-NF01].')])
  const aberta = finalOf(intacta.emitted).blocos.map((bloco) => bloco.texto).join('\n')
  assert(/O que os documentos mostram é outra coisa:/.test(aberta), aberta)
})

Deno.test('v3 negação por oração: sujeito que pressupõe vínculo e oração que afirma não passam', async () => {
  const mini = {
    entidades: [
      { id: 'soros', nome: 'George Soros', tipo: 'pessoa' },
      { id: 'venezuela', nome: 'Venezuela', tipo: 'estado' },
      { id: 'politburo', nome: 'Politburo', tipo: 'orgao_publico' },
      { id: 'pcv', nome: 'PCV', tipo: 'associacao' },
      { id: 'maduro', nome: 'Maduro', tipo: 'pessoa' },
      { id: 'os', nome: 'Open Society', tipo: 'fundacao' },
    ],
    relacoes: [] as Array<{ id: string; origem: string; destino: string; tipo: string }>,
    fontes: [] as Array<{ id: string; titulo: string }>,
  }
  const violam = [
    'O vínculo entre Soros e a Venezuela não é controle.',
    'O que liga Soros ao Politburo não está por trás de um registro.',
    'O que liga Soros ao PCV é distinto de um registro.',
    'Soros não controla Maduro e financia o PCV.',
    'Não há relação direta: Soros financia o Politburo da Venezuela.',
    'Isso não estabelece vínculo entre Soros e a Venezuela, o PCV integra o Politburo.',
    'O que a Open Society mostra é outra via: Soros financiou a Venezuela.',
    'Soros financiará o PCV.',
    'Soros liga o PCV.',
  ]
  for (const frase of violam) {
    const r = verificarLigacoes(frase, mini)
    assert(!r.ok, `${frase}\n${JSON.stringify(r.violacoes)}`)
  }
  const comAresta = {
    ...mini,
    relacoes: [{ id: 'r', origem: 'pcv', destino: 'politburo', tipo: 'integracao' }],
  }
  const fica = verificarLigacoes('O PCV integra o Politburo.', comAresta)
  assert(fica.ok, JSON.stringify(fica.violacoes))
  const junto = verificarLigacoes('Isso não estabelece vínculo entre Soros e a Venezuela, o PCV integra o Politburo.', comAresta)
  assert(junto.ok, JSON.stringify(junto.violacoes))
  const passam = [
    'O registro documental disponível não estabelece vínculo entre George Soros e a Venezuela.',
    'A decisão é do Politburo, não de Soros.',
    'Não há vínculo entre George Soros e a Venezuela, e sim dois arquivos separados do Politburo.',
    'Não há qualquer vínculo entre George Soros e a Venezuela.',
    'Soros não controla Maduro.',
  ]
  for (const frase of passam) {
    const r = verificarLigacoes(frase, mini)
    assert(r.ok, `${frase}\n${JSON.stringify(r.violacoes)}`)
  }

  const ctx = JSON.parse(JSON.stringify(VENEZUELA)) as ChatContextPayload
  ctx.entidades = [...(ctx.entidades ?? []), { id: 'pcv_sigla', nome: 'PCV', tipo: 'associacao' }]
  const fato = 'O Politburo do Comitê Central do PCUS decidiu 300 mil dólares ao Partido Comunista da Venezuela em 1969 [PR21-NF01].'
  const corpo = `${fato} Soros descreveu um esquema de propina no dossiê. Em vez disso, disse que o PCV integra o Politburo.`
  const rodada = await rodar([jsonResposta(corpo), jsonResposta(corpo)], ctx)
  const texto = finalOf(rodada.emitted).blocos.map((bloco) => bloco.texto).join('\n')
  assert(/decidiu 300 mil/.test(texto), texto)
  assert(!/disse que o PCV integra o Politburo/.test(texto), texto)
  assert(!/Soros disse que o PCV/.test(texto), texto)
  assert(!/PCV integra o Politburo/.test(texto), texto)
})

void CHAT_MAX_TOKENS
