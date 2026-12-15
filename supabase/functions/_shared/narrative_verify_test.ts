import { dividirAfirmacoes, verificarNarrativa } from './narrative_verify.ts'
import type { ContextoNarrativo } from './narrative_types.ts'

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

const contexto: ContextoNarrativo = {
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
    afirmacao: 'O perfil institucional identifica André Esteves como chairman e acionista controlador.',
    periodo: 'retrato institucional consultado em 2026',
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
  }],
  fontes: [
    { id: 'BP10', titulo: 'Perfil institucional' },
    { id: 'RLBR-F03', titulo: 'Nota da Presidência' },
  ],
}

const apelidos = { '1': 'BR26_B01', '2': 'RL11' }

const eloJantarLula = {
  id: 'JL318',
  origem: 'luiz_inacio_lula_da_silva',
  destino: 'andre_esteves',
  tipo: 'encontro',
  afirmacao: 'Lula organizou o jantar de empresários e banqueiros em 31/8. André Esteves estava entre os presentes.',
  periodo: '31/8',
  estado: 'retrato_documental',
  fontes: ['JL-F01'],
}

function contextoComJantarLula(base: ContextoNarrativo = contexto): ContextoNarrativo {
  return {
    ...base,
    raizes: [...(base.raizes ?? []), { id: 'luiz_inacio_lula_da_silva', nome: 'Luiz Inácio Lula da Silva' }],
    relacoes: [...(base.relacoes ?? []), eloJantarLula],
    fontes: [...(base.fontes ?? []), {
      id: 'JL-F01',
      titulo: 'Jantar de empresários e banqueiros organizado por Lula em 31/8',
      localizador: 'Lula anfitrião',
    }],
  }
}

// O jantar fica noutro elo e não compartilha token com a frase ancorada em BR26_B01.
function contextoJantarLulaOutroElo(): ContextoNarrativo {
  return {
    ...contexto,
    raizes: [...contexto.raizes, { id: 'luiz_inacio_lula_da_silva', nome: 'Luiz Inácio Lula da Silva' }],
    relacoes: [...contexto.relacoes, {
      id: 'JAN01',
      origem: 'luiz_inacio_lula_da_silva',
      destino: 'empresarios',
      tipo: 'encontro',
      afirmacao: 'Lula organizou o jantar de empresários e banqueiros em 31/8.',
      periodo: '31/8',
      estado: 'retrato_documental',
      fontes: ['JL-F01'],
    }],
    fontes: [...(contexto.fontes ?? []), {
      id: 'JL-F01',
      titulo: 'Jantar de empresários e banqueiros organizado por Lula em 31/8',
      localizador: 'Lula anfitrião',
    }],
  }
}

Deno.test('divide frases', () => {
  const frases = dividirAfirmacoes('Uma. Duas! Três?')
  assert(frases.length === 3, String(frases.length))
})

Deno.test('fato sem âncora é erro', () => {
  const relatorio = verificarNarrativa({
    texto: 'André Esteves é acionista controlador do BTG em 2026.',
    contexto,
    apelidos,
  })
  assert(relatorio.aprovado === false, 'reprova')
  assert(relatorio.erros.some((frase) => frase.motivos.includes('fato_sem_ancora')), 'sem âncora')
})

Deno.test('âncora fora do contexto é erro', () => {
  const relatorio = verificarNarrativa({
    texto: 'André Esteves é acionista controlador do BTG em 2026 [99].',
    contexto,
    apelidos,
  })
  assert(relatorio.aprovado === false, 'reprova')
  assert(relatorio.erros.some((frase) => frase.motivos.includes('ancora_inexistente')), 'inexistente')
})

Deno.test('hipótese sem rótulo é aviso e não reprova', () => {
  const relatorio = verificarNarrativa({
    texto: 'A cúpula quer o alvo fora. É muito provável que o conselho empurre a cadeira.',
    contexto,
    apelidos,
  })
  assert(relatorio.aprovado === true, 'aviso não reprova')
  assert(relatorio.avisos.some((frase) => frase.motivos.includes('hipotese_sem_rotulo')), 'sem rótulo')
})

Deno.test('hipótese dita como fato no fechamento é erro', () => {
  const relatorio = verificarNarrativa({
    texto: 'A cúpula quer o alvo fora. Quem ganha o comando decide a Corte.',
    contexto,
    apelidos,
  })
  assert(relatorio.aprovado === false, 'reprova o fechamento')
  assert(relatorio.erros.some((frase) => frase.motivos.includes('hipotese_como_fato')), 'como fato')
})

Deno.test('linguagem acusatória ancorada passa', () => {
  const relatorio = verificarNarrativa({
    texto: [
      'A cúpula quer tirar Alexandre de Moraes do caminho.',
      'André Esteves é acionista controlador do BTG em 2026 [1].',
      'HIPÓTESE: esse assento empurra a disputa pelo comando da Corte [1].',
      'Você vê o tabuleiro?',
      'Curta, siga e encaminhe.',
    ].join(' '),
    contexto,
    apelidos,
  })
  assert(relatorio.aprovado === true, JSON.stringify(relatorio.erros))
  assert(relatorio.erros.length === 0, 'sem erro')
})

Deno.test('anunciado não sustenta posse e isso bloqueia', () => {
  const relatorio = verificarNarrativa({
    texto: 'O convidado tomou posse no Ministério da Fazenda em 2026 [2].',
    contexto,
    apelidos,
  })
  assert(relatorio.aprovado === false, 'reprova')
  assert(relatorio.erros.some((frase) => frase.motivos.includes('anunciado_como_posse')), 'posse')
  assert(relatorio.avisos.every((frase) => !frase.motivos.includes('anunciado_como_posse')), 'não fica em aviso')
})

Deno.test('Fazenda não vira Economia', () => {
  const relatorio = verificarNarrativa({
    texto: 'O convite é para o Ministério da Economia em 2026 [2].',
    contexto,
    apelidos,
  })
  assert(relatorio.aprovado === false, 'reprova')
  assert(relatorio.erros.some((frase) => frase.motivos.includes('pasta_incompativel')), 'pasta')
})

Deno.test('jantar de terceiro não vira reunião exclusiva', () => {
  const relatorio = verificarNarrativa({
    texto: 'André Esteves organizou o jantar exclusivo em 2026 [1].',
    contexto: contextoComJantarLula(),
    apelidos,
  })
  assert(relatorio.aprovado === false, 'reprova')
  assert(relatorio.erros.some((frase) => frase.motivos.includes('autoria_encontro_nao_sustentada')), 'autoria')
})

Deno.test('posse, pasta e autoria ancoradas são erro; hipótese, segundo e negação não', () => {
  const frases = [
    { texto: 'O convidado tomou posse no Ministério da Fazenda em 2026 [2].', motivo: 'anunciado_como_posse', base: contexto },
    { texto: 'O convite é para o Ministério da Economia em 2026 [2].', motivo: 'pasta_incompativel', base: contexto },
    { texto: 'André Esteves organizou o jantar exclusivo em 2026 [1].', motivo: 'autoria_encontro_nao_sustentada', base: contextoComJantarLula() },
  ]
  for (const item of frases) {
    const cru = verificarNarrativa({ texto: item.texto, contexto: item.base, apelidos })
    assert(cru.aprovado === false, item.motivo)
    assert(cru.erros.some((frase) => frase.motivos.includes(item.motivo)), JSON.stringify(cru.erros))
    const hipotese = verificarNarrativa({ texto: `HIPÓTESE: ${item.texto}`, contexto: item.base, apelidos })
    assert(hipotese.aprovado === true, `HIPÓTESE ${item.motivo} ${JSON.stringify(hipotese.erros)}`)
    assert(hipotese.erros.every((frase) => !frase.motivos.includes(item.motivo)), 'rótulo sem erro')
    const segundo = verificarNarrativa({ texto: `Segundo a Folha, ${item.texto}`, contexto: item.base, apelidos })
    assert(segundo.aprovado === true, `segundo ${item.motivo} ${JSON.stringify(segundo.erros)}`)
    assert(segundo.erros.every((frase) => !frase.motivos.includes(item.motivo)), 'atribuição sem erro')
  }
  const negada = verificarNarrativa({
    texto: 'Não foi reunião exclusiva de André Esteves em 2026 [1].',
    contexto: contextoComJantarLula(),
    apelidos,
  })
  assert(negada.aprovado === true, JSON.stringify(negada.erros))
  assert(negada.erros.every((frase) => !frase.motivos.includes('autoria_encontro_nao_sustentada')), 'negação')
  const semPosse = verificarNarrativa({
    texto: 'O convidado não tomou posse no Ministério da Fazenda em 2026 [2].',
    contexto,
    apelidos,
  })
  assert(semPosse.aprovado === true, JSON.stringify(semPosse.erros))
})

Deno.test('histórico dito como atual continua aviso', () => {
  const relatorio = verificarNarrativa({
    texto: 'André Esteves ainda é acionista do BTG hoje [1].',
    contexto: {
      ...contexto,
      relacoes: [{
        ...contexto.relacoes[0],
        estado: 'historico',
        afirmacao: 'Posição histórica de acionista.',
      }],
    },
    apelidos,
  })
  assert(relatorio.aprovado === true, JSON.stringify(relatorio.erros))
  assert(relatorio.avisos.some((frase) => frase.motivos.includes('historico_como_atual')), 'aviso')
  assert(relatorio.erros.every((frase) => !frase.motivos.includes('historico_como_atual')), 'não bloqueia')
})

Deno.test('sujeito nomeado e verbo sem âncora é fato', () => {
  const relatorio = verificarNarrativa({
    texto: 'Esteves sentou no conselho do BTG e articulou a sucessão.',
    contexto,
    apelidos,
  })
  assert(relatorio.aprovado === false, 'reprova')
  assert(relatorio.erros.some((frase) => frase.motivos.includes('fato_sem_ancora')), 'sem âncora')
  assert(relatorio.erros.every((frase) => !frase.motivos.includes('ancora_inexistente')), 'não é âncora inventada')
})

Deno.test('âncora que só resolve para pessoa não sustenta fato', () => {
  const relatorio = verificarNarrativa({
    texto: 'Esteves sentou no conselho do BTG e articulou a sucessão [3].',
    contexto,
    apelidos: { ...apelidos, '3': 'andre_esteves' },
  })
  assert(relatorio.aprovado === false, 'reprova')
  const erro = relatorio.erros.find((frase) => frase.frase.includes('sentou'))
  assert(erro, 'achou a frase')
  assert(erro.motivos.includes('fato_sem_ancora'), JSON.stringify(erro.motivos))
  assert(!erro.motivos.includes('ancora_inexistente'), 'o nó existe')
})

Deno.test('âncora de elo ou de fonte sustenta o fato', () => {
  const porElo = verificarNarrativa({
    texto: 'Esteves sentou no conselho do BTG e articulou a sucessão [1].',
    contexto,
    apelidos,
  })
  assert(porElo.aprovado === true, JSON.stringify(porElo.erros))
  const porFonte = verificarNarrativa({
    texto: 'Esteves sentou no conselho do BTG e articulou a sucessão [BP10].',
    contexto,
    apelidos,
  })
  assert(porFonte.aprovado === true, JSON.stringify(porFonte.erros))
  assert(porFonte.frases.some((frase) => frase.ancoras.includes('BP10')), 'fonte conta')
})

Deno.test('código solto não é âncora inexistente', () => {
  const relatorio = verificarNarrativa({
    texto: 'Esteves sentou no conselho do BTG e articulou a sucessão no bloco B3, no G20 e no PL 2720/2023 [1].',
    contexto,
    apelidos,
  })
  assert(relatorio.aprovado === true, JSON.stringify(relatorio.erros))
  assert(relatorio.erros.every((frase) => !frase.motivos.includes('ancora_inexistente')), 'B3 G20 PL não são âncora')
  const desconhecida = verificarNarrativa({
    texto: 'Esteves sentou no conselho do BTG e articulou a sucessão [99].',
    contexto,
    apelidos,
  })
  assert(desconhecida.erros.some((frase) => frase.motivos.includes('ancora_inexistente')), '[99] continua inexistente')
})

Deno.test('crime como fato exige documento que sustente a palavra', () => {
  const esquema = verificarNarrativa({
    texto: 'Esteves montou o esquema no conselho do BTG [1].',
    contexto,
    apelidos,
  })
  assert(esquema.aprovado === true, JSON.stringify(esquema.erros))

  const corrupcao = verificarNarrativa({
    texto: 'Esteves cometeu corrupção no conselho do BTG [1].',
    contexto,
    apelidos,
  })
  assert(corrupcao.aprovado === false, 'corrupção sem a palavra no elo')
  assert(corrupcao.erros.some((frase) => frase.motivos.includes('crime_sem_ancora')), JSON.stringify(corrupcao.erros))

  const hipotese = verificarNarrativa({
    texto: 'HIPÓTESE: Esteves cometeu corrupção no conselho do BTG [1].',
    contexto,
    apelidos,
  })
  assert(hipotese.aprovado === true, JSON.stringify(hipotese.erros))

  const atribuida = verificarNarrativa({
    texto: 'A PF diz ver indícios de lavagem no conselho do BTG [1].',
    contexto,
    apelidos,
  })
  assert(atribuida.aprovado === true, JSON.stringify(atribuida.erros))

  const segundo = verificarNarrativa({
    texto: 'Segundo André Esteves, houve lavagem no conselho do BTG [BP10].',
    contexto,
    apelidos,
  })
  assert(segundo.aprovado === true, JSON.stringify(segundo.erros))
})

Deno.test('quando e no comando não escondem o verbo', () => {
  const quando = verificarNarrativa({
    texto: 'Quando Esteves sentou no conselho do BTG e articulou a sucessão.',
    contexto,
    apelidos,
  })
  assert(quando.aprovado === false, JSON.stringify(quando))
  assert(quando.erros.some((frase) => frase.motivos.includes('fato_sem_ancora')), JSON.stringify(quando.erros))
  assert(quando.erros.every((frase) => !frase.motivos.includes('ancora_inexistente')), 'não inventa âncora')

  const comando = verificarNarrativa({
    texto: 'No comando Esteves articulou a sucessão.',
    contexto,
    apelidos,
  })
  assert(comando.aprovado === false, JSON.stringify(comando.erros))
  assert(comando.erros.some((frase) => frase.motivos.includes('fato_sem_ancora')), JSON.stringify(comando.erros))

  const depois = verificarNarrativa({
    texto: 'Depois que Esteves sentou no conselho do BTG e articulou a sucessão.',
    contexto,
    apelidos,
  })
  assert(depois.aprovado === false, JSON.stringify(depois.erros))
  assert(depois.erros.some((frase) => frase.motivos.includes('fato_sem_ancora')), 'depois que')

  const enquanto = verificarNarrativa({
    texto: 'Enquanto Esteves articulou a sucessão no conselho do BTG.',
    contexto,
    apelidos,
  })
  assert(enquanto.erros.some((frase) => frase.motivos.includes('fato_sem_ancora')), 'enquanto')

  const fernando = verificarNarrativa({
    texto: 'Fernando articulou a sucessão no conselho do BTG.',
    contexto,
    apelidos,
  })
  assert(fernando.aprovado === false, 'Fernando não é verbo')
  assert(fernando.erros.some((frase) => frase.motivos.includes('fato_sem_ancora')), JSON.stringify(fernando.erros))

  const ancorado = verificarNarrativa({
    texto: 'Quando Esteves sentou no conselho do BTG e articulou a sucessão [1].',
    contexto,
    apelidos,
  })
  assert(ancorado.aprovado === true, JSON.stringify(ancorado.erros))

  const comandoAncorado = verificarNarrativa({
    texto: 'No comando de Esteves, o conselho articulou a sucessão [1].',
    contexto,
    apelidos,
  })
  assert(comandoAncorado.aprovado === true, JSON.stringify(comandoAncorado.erros))

  const pergunta = verificarNarrativa({
    texto: 'Quando Esteves sentou no conselho do BTG e articulou a sucessão?',
    contexto,
    apelidos,
  })
  assert(pergunta.aprovado === true, JSON.stringify(pergunta.erros))
})

Deno.test('crime conjugado exige que a âncora sustente o tema', () => {
  const lavou = verificarNarrativa({
    texto: 'Esteves lavou o dinheiro do banco [1].',
    contexto,
    apelidos,
  })
  assert(lavou.aprovado === false, 'lavou sem tema no elo')
  assert(lavou.erros.some((frase) => frase.motivos.includes('crime_sem_ancora')), JSON.stringify(lavou.erros))

  const fraudou = verificarNarrativa({
    texto: 'Esteves fraudou o balanço [1].',
    contexto,
    apelidos,
  })
  assert(fraudou.aprovado === false, 'fraudou sem tema no elo')
  assert(fraudou.erros.some((frase) => frase.motivos.includes('crime_sem_ancora')), JSON.stringify(fraudou.erros))

  const contextoCrime = {
    ...contexto,
    relacoes: [{
      ...contexto.relacoes[0],
      afirmacao: 'O relatório descreve lavagem de dinheiro e fraude no balanço.',
      limite: 'A peça cita propina, peculato, suborno, corrupção, desvio, sonegação, extorsão, obstrução e caixa dois.',
    }],
    fontes: [{ id: 'BP10', titulo: 'Relatório de lavagem e fraude' }],
  }
  const lavouOk = verificarNarrativa({
    texto: 'Esteves lavou o dinheiro do banco [1].',
    contexto: contextoCrime,
    apelidos,
  })
  assert(lavouOk.aprovado === true, JSON.stringify(lavouOk.erros))

  const fraudouOk = verificarNarrativa({
    texto: 'Esteves fraudou o balanço [1].',
    contexto: contextoCrime,
    apelidos,
  })
  assert(fraudouOk.aprovado === true, JSON.stringify(fraudouOk.erros))

  const porFonte = verificarNarrativa({
    texto: 'Esteves lavou o dinheiro do banco [BP10].',
    contexto: contextoCrime,
    apelidos,
  })
  assert(porFonte.aprovado === true, JSON.stringify(porFonte.erros))

  const soLimite = verificarNarrativa({
    texto: 'Esteves lavou o dinheiro do banco [1].',
    contexto: {
      ...contexto,
      relacoes: [{
        ...contexto.relacoes[0],
        afirmacao: 'O perfil institucional identifica André Esteves como chairman.',
        limite: 'O limite do elo registra lavagem de dinheiro.',
      }],
    },
    apelidos,
  })
  assert(soLimite.aprovado === true, JSON.stringify(soLimite.erros))

  for (const frase of [
    'Esteves lavava o dinheiro do banco [1].',
    'Esteves lavam o dinheiro do banco [1].',
    'Esteves quis lavar dinheiro do banco [1].',
    'Esteves fraudaram o balanço [1].',
    'Esteves tentou fraudar o balanço [1].',
    'Esteves subornou o conselho do banco [1].',
    'Esteves corrompeu o conselho do banco [1].',
    'Esteves desviou o dinheiro do banco [1].',
    'Esteves desvia o dinheiro do banco [1].',
    'Esteves sonegou o imposto do banco [1].',
    'Esteves pagou propina no conselho do banco [1].',
    'Esteves praticou peculato no conselho do banco [1].',
    'Esteves extorquiu o conselho do banco [1].',
    'Esteves operou caixa dois no banco [1].',
    'Esteves obstruiu a apuração no banco [1].',
  ]) {
    const cru = verificarNarrativa({ texto: frase, contexto, apelidos })
    assert(cru.erros.some((item) => item.motivos.includes('crime_sem_ancora')), frase)
    const cheio = verificarNarrativa({ texto: frase, contexto: contextoCrime, apelidos })
    assert(cheio.aprovado === true, `${frase} ${JSON.stringify(cheio.erros)}`)
  }

  const hipotese = verificarNarrativa({
    texto: 'HIPÓTESE: Esteves lavou o dinheiro do banco [1].',
    contexto,
    apelidos,
  })
  assert(hipotese.aprovado === true, JSON.stringify(hipotese.erros))

  const pf = verificarNarrativa({
    texto: 'A PF diz que Esteves lavou o dinheiro do banco [1].',
    contexto,
    apelidos,
  })
  assert(pf.aprovado === true, JSON.stringify(pf.erros))

  const segundoLavou = verificarNarrativa({
    texto: 'Segundo André Esteves, o banco lavou o dinheiro [1].',
    contexto,
    apelidos,
  })
  assert(segundoLavou.aprovado === true, JSON.stringify(segundoLavou.erros))
})

function semMotivo(relatorio: ReturnType<typeof verificarNarrativa>, motivo: string): void {
  const frases = [...relatorio.erros, ...relatorio.avisos, ...relatorio.frases]
  assert(frases.every((frase) => !frase.motivos.includes(motivo)), `${motivo} ${JSON.stringify(relatorio.erros)}`)
}

Deno.test('integridade vale com âncora só de fonte, sem sujeito e em pergunta', () => {
  const fonteEconomia = verificarNarrativa({
    texto: 'Trabuco é ministro da Economia em 2026 [RLBR-F03].',
    contexto,
    apelidos,
  })
  assert(fonteEconomia.aprovado === false, 'fonte economia')
  assert(fonteEconomia.erros.some((frase) => frase.motivos.includes('pasta_incompativel')), JSON.stringify(fonteEconomia.erros))

  const fontePosse = verificarNarrativa({
    texto: 'André Esteves tomou posse no Ministério da Fazenda em 2026 [BP10].',
    contexto,
    apelidos,
  })
  assert(fontePosse.aprovado === false, 'fonte posse')
  assert(fontePosse.erros.some((frase) => frase.motivos.includes('anunciado_como_posse')), JSON.stringify(fontePosse.erros))

  const fonteJantar = verificarNarrativa({
    texto: 'André Esteves organizou o jantar exclusivo em 2026 [BP10].',
    contexto: contextoComJantarLula(),
    apelidos,
  })
  assert(fonteJantar.aprovado === false, 'fonte jantar')
  assert(fonteJantar.erros.some((frase) => frase.motivos.includes('autoria_encontro_nao_sustentada')), JSON.stringify(fonteJantar.erros))

  const ganchoPosse = verificarNarrativa({
    texto: 'O convidado tomou posse no Ministério da Fazenda em 2026.',
    contexto,
    apelidos,
  })
  assert(ganchoPosse.aprovado === false, 'gancho posse')
  assert(ganchoPosse.erros.some((frase) => frase.motivos.includes('anunciado_como_posse')), JSON.stringify(ganchoPosse.erros))
  assert(ganchoPosse.erros.every((frase) => frase.tipo !== 'fato'), 'sem sujeito não vira fato')

  const ganchoPasta = verificarNarrativa({
    texto: 'O convite é para o Ministério da Economia em 2026.',
    contexto,
    apelidos,
  })
  assert(ganchoPasta.aprovado === false, 'gancho pasta')
  assert(ganchoPasta.erros.some((frase) => frase.motivos.includes('pasta_incompativel')), JSON.stringify(ganchoPasta.erros))

  const perguntaAutoria = verificarNarrativa({
    texto: 'André Esteves convocou uma reunião exclusiva com o ministro da Economia?',
    contexto: contextoComJantarLula(),
    apelidos,
  })
  assert(perguntaAutoria.aprovado === false, 'pergunta')
  assert(perguntaAutoria.erros.some((frase) => frase.motivos.includes('autoria_encontro_nao_sustentada')), JSON.stringify(perguntaAutoria.erros))
  assert(perguntaAutoria.erros.some((frase) => frase.motivos.includes('pasta_incompativel')), JSON.stringify(perguntaAutoria.erros))
  assert(perguntaAutoria.frases.some((frase) => frase.tipo === 'pergunta'), 'continua pergunta')

  const perguntaPosse = verificarNarrativa({
    texto: 'O convidado tomou posse no Ministério da Fazenda?',
    contexto,
    apelidos,
  })
  assert(perguntaPosse.aprovado === false, 'pergunta posse')
  assert(perguntaPosse.erros.some((frase) => frase.motivos.includes('anunciado_como_posse')), JSON.stringify(perguntaPosse.erros))
})

Deno.test('hipótese, atribuição e negação seguem isentas da integridade', () => {
  const casos = [
    'HIPÓTESE: André Esteves tomou posse no Ministério da Fazenda em 2026 [BP10].',
    'HIPÓTESE: O convidado tomou posse no Ministério da Fazenda em 2026.',
    'Segundo a Folha, Trabuco é ministro da Economia em 2026 [RLBR-F03].',
    'Segundo Trabuco, André Esteves tomou posse no Ministério da Fazenda em 2026 [BP10].',
    'A PF diz que André Esteves organizou o jantar exclusivo em 2026 [BP10].',
    'O convidado não tomou posse no Ministério da Fazenda em 2026.',
    'Não foi reunião exclusiva de André Esteves em 2026.',
  ]
  for (const texto of casos) {
    const relatorio = verificarNarrativa({ texto, contexto, apelidos })
    assert(relatorio.aprovado === true, `${texto} ${JSON.stringify(relatorio.erros)}`)
    semMotivo(relatorio, 'anunciado_como_posse')
    semMotivo(relatorio, 'pasta_incompativel')
    semMotivo(relatorio, 'autoria_encontro_nao_sustentada')
  }

  const perguntaComPasta = verificarNarrativa({
    texto: 'André Esteves não convocou uma reunião exclusiva com o ministro da Economia?',
    contexto,
    apelidos,
  })
  assert(perguntaComPasta.aprovado === false, JSON.stringify(perguntaComPasta.erros))
  assert(perguntaComPasta.erros.some((frase) => frase.motivos.includes('pasta_incompativel')), JSON.stringify(perguntaComPasta.erros))
  assert(perguntaComPasta.frases.some((frase) => frase.tipo === 'pergunta'), 'continua pergunta')
})

Deno.test('fonte que sustenta posse, Economia ou autoria não bloqueia', () => {
  const posse = verificarNarrativa({
    texto: 'André Esteves tomou posse no Ministério da Fazenda em 2026 [BP10].',
    contexto: {
      ...contexto,
      fontes: [
        { id: 'BP10', titulo: 'Perfil', localizador: 'André Esteves tomou posse. Posse consumada.' },
        { id: 'RLBR-F03', titulo: 'Nota da Presidência' },
      ],
    },
    apelidos,
  })
  assert(posse.aprovado === true, JSON.stringify(posse.erros))
  semMotivo(posse, 'anunciado_como_posse')

  const economia = verificarNarrativa({
    texto: 'Trabuco é ministro da Economia em 2026 [RLBR-F03].',
    contexto: {
      ...contexto,
      fontes: [
        { id: 'BP10', titulo: 'Perfil institucional' },
        { id: 'RLBR-F03', titulo: 'Nota', localizador: 'Trabuco é ministro da Economia em 2026.' },
      ],
    },
    apelidos,
  })
  assert(economia.aprovado === true, JSON.stringify(economia.erros))
  semMotivo(economia, 'pasta_incompativel')

  const jantar = verificarNarrativa({
    texto: 'André Esteves organizou o jantar exclusivo em 2026 [BP10].',
    contexto: {
      ...contexto,
      fontes: [
        { id: 'BP10', titulo: 'André Esteves organizou o jantar exclusivo', localizador: 'Convocação' },
        { id: 'RLBR-F03', titulo: 'Nota da Presidência' },
      ],
    },
    apelidos,
  })
  assert(jantar.aprovado === true, JSON.stringify(jantar.erros))
  semMotivo(jantar, 'autoria_encontro_nao_sustentada')
})

Deno.test('frase fora das três regras não é bloqueada pela integridade', () => {
  const sentou = verificarNarrativa({
    texto: 'Esteves sentou no conselho do BTG e articulou a sucessão [1].',
    contexto,
    apelidos,
  })
  assert(sentou.aprovado === true, JSON.stringify(sentou.erros))
  semMotivo(sentou, 'anunciado_como_posse')
  semMotivo(sentou, 'pasta_incompativel')
  semMotivo(sentou, 'autoria_encontro_nao_sustentada')

  const pergunta = verificarNarrativa({
    texto: 'Quando Esteves sentou no conselho do BTG e articulou a sucessão?',
    contexto,
    apelidos,
  })
  assert(pergunta.aprovado === true, JSON.stringify(pergunta.erros))

  const portas = verificarNarrativa({
    texto: 'A cúpula operou a portas fechadas no conselho do BTG [1].',
    contexto,
    apelidos,
  })
  assert(portas.aprovado === true, JSON.stringify(portas.erros))
  semMotivo(portas, 'autoria_encontro_nao_sustentada')

  const reuniao = verificarNarrativa({
    texto: 'Esteves convocou uma reunião no conselho do BTG [1].',
    contexto,
    apelidos,
  })
  assert(reuniao.aprovado === true, JSON.stringify(reuniao.erros))
  semMotivo(reuniao, 'autoria_encontro_nao_sustentada')

  const empossado = verificarNarrativa({
    texto: 'André Mendonça foi empossado no Supremo em 2021 [3].',
    contexto: {
      ...contexto,
      raizes: [...contexto.raizes, { id: 'andre_mendonca', nome: 'André Mendonça' }],
      relacoes: [...contexto.relacoes, {
        id: 'RL36',
        origem: 'andre_mendonca',
        destino: 'stf',
        tipo: 'cargo_publico',
        afirmacao: 'André Mendonça é ministro do Supremo e foi empossado em 2021.',
        estado: 'retrato_documental',
        periodo: '2021',
        fontes: ['RLBR-F43'],
      }],
      fontes: [...contexto.fontes, { id: 'RLBR-F43', titulo: 'Portal do STF' }],
    },
    apelidos: { ...apelidos, '3': 'RL36' },
  })
  assert(empossado.aprovado === true, JSON.stringify(empossado.erros))
  semMotivo(empossado, 'anunciado_como_posse')

  const argentina = verificarNarrativa({
    texto: 'O ministro da Economia da Argentina anunciou o PIB [1].',
    contexto,
    apelidos,
  })
  assert(argentina.erros.every((frase) => !frase.motivos.includes('pasta_incompativel')), JSON.stringify(argentina.erros))
})

Deno.test('autoria do encontro só bloqueia Esteves quando o contexto tem o jantar de Lula', () => {
  const comLula = contextoComJantarLula()
  const bloqueia = (texto: string, base: ContextoNarrativo = comLula, mapa = apelidos) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos: mapa })
    assert(relatorio.aprovado === false, texto)
    assert(relatorio.erros.some((frase) => frase.motivos.includes('autoria_encontro_nao_sustentada')), `${texto} ${JSON.stringify(relatorio.erros)}`)
  }
  const libera = (texto: string, base: ContextoNarrativo = comLula, mapa = apelidos) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos: mapa })
    semMotivo(relatorio, 'autoria_encontro_nao_sustentada')
    assert(relatorio.aprovado === true, `${texto} ${JSON.stringify(relatorio.erros)}`)
  }

  bloqueia('Esteves organizou o jantar exclusivo [1].')
  bloqueia('Esteves fez hoje uma reunião de portas fechadas [1].')
  bloqueia('O jantar exclusivo organizado por Esteves reuniu banqueiros [1].')
  bloqueia('Esteves convocou uma reunião exclusiva [1].')
  bloqueia('A reunião de portas fechadas de Esteves tratou do placar [1].')
  bloqueia('Esteves reuniu os banqueiros a portas fechadas [1].')
  bloqueia('Esteves organizou o jantar exclusivo [JL318].', comLula, {})
  bloqueia('Esteves organizou o jantar exclusivo [JL-F01].', {
    ...contexto,
    fontes: [...(contexto.fontes ?? []), {
      id: 'JL-F01',
      titulo: 'Jantar de empresários e banqueiros organizado por Lula em 31/8',
      localizador: 'Lula anfitrião',
    }],
  }, {})

  libera('O Banco Central convocou uma reunião com os bancos [1].')
  libera('A reunião aconteceu a portas fechadas no STF [1].')
  libera('Esteves convocou uma reunião no conselho do BTG [1].')
  libera('Esteves organizou o jantar exclusivo [1].', contexto)
  libera('André Esteves é acionista controlador do BTG em 2026 [1].')
  libera('Esteves sentou no conselho do BTG e articulou a sucessão [1].')
  libera('Esteves organizou o jantar exclusivo [1].', {
    ...contexto,
    raizes: [...contexto.raizes, { id: 'bcb', nome: 'Banco Central' }],
    relacoes: [...contexto.relacoes, {
      id: 'COPOM318',
      origem: 'bcb',
      destino: 'andre_esteves',
      tipo: 'encontro',
      afirmacao: 'O Banco Central convocou uma reunião com os bancos em 31/8.',
      periodo: '31/8',
      estado: 'retrato_documental',
      fontes: ['BP10'],
    }],
  })

  libera('HIPÓTESE: Esteves organizou o jantar exclusivo [1].')
  libera('Segundo a Folha, Esteves organizou o jantar exclusivo [1].')
  libera('A PF diz que Esteves organizou o jantar exclusivo [1].')
  libera('Esteves não organizou o jantar exclusivo [1].')
  libera('Não foi reunião exclusiva de André Esteves [1].')
  libera('Não foi reunião de Esteves [1].')
  libera('Esteves organizou o jantar exclusivo [BP10].', {
    ...comLula,
    fontes: [
      { id: 'BP10', titulo: 'André Esteves organizou o jantar exclusivo', localizador: 'Convocação' },
      { id: 'RLBR-F03', titulo: 'Nota da Presidência' },
      { id: 'JL-F01', titulo: 'Jantar de empresários e banqueiros organizado por Lula em 31/8', localizador: 'Lula anfitrião' },
    ],
  })
})

Deno.test('autoria vê o jantar de Lula em outro elo, sem token em comum', () => {
  const outro = contextoJantarLulaOutroElo()
  const frases = [
    'Esteves organizou o jantar exclusivo [1].',
    'Esteves fez hoje uma reunião de portas fechadas [1].',
  ]
  for (const texto of frases) {
    const com = verificarNarrativa({ texto, contexto: outro, apelidos })
    assert(com.aprovado === false, texto)
    assert(com.erros.some((frase) => frase.motivos.includes('autoria_encontro_nao_sustentada')), `${texto} ${JSON.stringify(com.erros)}`)
    const sem = verificarNarrativa({ texto, contexto, apelidos })
    semMotivo(sem, 'autoria_encontro_nao_sustentada')
    assert(sem.aprovado === true, `${texto} sem jantar ${JSON.stringify(sem.erros)}`)
  }
})

Deno.test('não só isenta quando nega o enunciado de posse, pasta ou autoria', () => {
  const comLula = contextoComJantarLula()
  const bloqueia = (texto: string, motivo: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    assert(relatorio.aprovado === false, texto)
    assert(relatorio.erros.some((frase) => frase.motivos.includes(motivo)), `${texto} ${JSON.stringify(relatorio.erros)}`)
  }
  const libera = (texto: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    semMotivo(relatorio, 'anunciado_como_posse')
    semMotivo(relatorio, 'pasta_incompativel')
    semMotivo(relatorio, 'autoria_encontro_nao_sustentada')
    assert(relatorio.aprovado === true, `${texto} ${JSON.stringify(relatorio.erros)}`)
  }

  bloqueia('André Esteves tomou posse no Ministério da Fazenda em 2026, não em 2025 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Trabuco é ministro da Economia, não interino [RLBR-F03].', 'pasta_incompativel', contexto)
  bloqueia('Esteves organizou o jantar exclusivo, não um almoço [1].', 'autoria_encontro_nao_sustentada', comLula)

  libera('O convidado não tomou posse no Ministério da Fazenda em 2026 [2].', contexto)
  libera('O convidado ainda não foi empossado no Ministério da Fazenda em 2026 [2].', contexto)
  libera('André Esteves não assumiu o Ministério da Fazenda em 2026 [2].', contexto)
  libera('Trabuco não é ministro da Economia em 2026 [RLBR-F03].', contexto)
  libera('Esteves não organizou o jantar exclusivo [1].', comLula)
  libera('Não foi uma reunião exclusiva de André Esteves [1].', comLula)
  libera('Não foi reunião exclusiva de André Esteves [1].', comLula)
  libera('Esteves não convocou uma reunião exclusiva [1].', comLula)
})

Deno.test('citar o jantar de Lula não sustenta autoria de Esteves', () => {
  const comLula = contextoComJantarLula()
  const bloqueia = (texto: string, base: ContextoNarrativo = comLula) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos: {} })
    assert(relatorio.aprovado === false, texto)
    assert(relatorio.erros.some((frase) => frase.motivos.includes('autoria_encontro_nao_sustentada')), `${texto} ${JSON.stringify(relatorio.erros)}`)
  }
  const libera = (texto: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos: {} })
    semMotivo(relatorio, 'autoria_encontro_nao_sustentada')
    assert(relatorio.aprovado === true, `${texto} ${JSON.stringify(relatorio.erros)}`)
  }

  bloqueia('Esteves organizou o jantar de Lula [JL318].')
  bloqueia('Esteves organizou o jantar exclusivo de Lula [JL-F01].')
  bloqueia('Esteves organizou o jantar de Haddad [HD1].', {
    ...contexto,
    raizes: [...contexto.raizes, { id: 'haddad', nome: 'Fernando Haddad' }, { id: 'luiz_inacio_lula_da_silva', nome: 'Luiz Inácio Lula da Silva' }],
    relacoes: [...contexto.relacoes, {
      id: 'HD1',
      origem: 'haddad',
      destino: 'luiz_inacio_lula_da_silva',
      tipo: 'encontro',
      afirmacao: 'Haddad organizou o jantar com Lula em 31/8.',
      periodo: '31/8',
      estado: 'retrato_documental',
      fontes: [],
    }],
  })
  libera('Esteves organizou o jantar de Lula [BP10].', {
    ...comLula,
    fontes: [
      { id: 'BP10', titulo: 'André Esteves organizou o jantar exclusivo', localizador: 'Convocação' },
      { id: 'RLBR-F03', titulo: 'Nota da Presidência' },
      { id: 'JL-F01', titulo: 'Jantar de empresários e banqueiros organizado por Lula em 31/8', localizador: 'Lula anfitrião' },
    ],
  })
})

Deno.test('jantar de Lula exige Lula e data ou papel', () => {
  const comLula = contextoComJantarLula()
  const bloqueia = (base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({
      texto: 'Esteves organizou o jantar exclusivo [1].',
      contexto: base,
      apelidos,
    })
    assert(relatorio.aprovado === false, JSON.stringify(relatorio.erros))
    assert(relatorio.erros.some((frase) => frase.motivos.includes('autoria_encontro_nao_sustentada')), JSON.stringify(relatorio.erros))
  }
  const libera = (base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({
      texto: 'Esteves organizou o jantar exclusivo [1].',
      contexto: base,
      apelidos,
    })
    semMotivo(relatorio, 'autoria_encontro_nao_sustentada')
    assert(relatorio.aprovado === true, JSON.stringify(relatorio.erros))
  }
  const comElo = (id: string, afirmacao: string, periodo: string, origem = 'grupo_empresarial', destino = 'bancos'): ContextoNarrativo => ({
    ...contexto,
    raizes: [
      ...contexto.raizes,
      { id: origem, nome: 'Grupo empresarial' },
      { id: destino, nome: 'Bancos associados' },
    ],
    relacoes: [...contexto.relacoes, {
      id,
      origem,
      destino,
      tipo: 'encontro',
      afirmacao,
      periodo,
      estado: 'retrato_documental',
      fontes: ['BP10'],
    }],
  })

  libera(comElo('EL01', 'Reunião de empresários com Lula debateu o câmbio.', ''))
  libera(comElo('EL02', 'Reunião de empresários e banqueiros ficou marcada em 31/8.', '31/8'))
  bloqueia(comElo('EL03', 'Lula organizou o jantar no planalto.', '', 'luiz_inacio_lula_da_silva', 'andre_esteves'))
  bloqueia(comElo('EL04', 'Reunião com Lula ficou marcada em 31 de agosto.', '31 de agosto', 'luiz_inacio_lula_da_silva', 'andre_esteves'))
  bloqueia(comLula)
})

Deno.test('portas fechadas exige reunião e a voz passiva atribui a Esteves', () => {
  const comLula = contextoComJantarLula()
  const bloqueia = (texto: string) => {
    const relatorio = verificarNarrativa({ texto, contexto: comLula, apelidos })
    assert(relatorio.aprovado === false, texto)
    assert(relatorio.erros.some((frase) => frase.motivos.includes('autoria_encontro_nao_sustentada')), `${texto} ${JSON.stringify(relatorio.erros)}`)
  }
  const libera = (texto: string) => {
    const relatorio = verificarNarrativa({ texto, contexto: comLula, apelidos })
    semMotivo(relatorio, 'autoria_encontro_nao_sustentada')
    assert(relatorio.aprovado === true, `${texto} ${JSON.stringify(relatorio.erros)}`)
  }

  libera('Esteves fez um comentário lateral sobre as portas fechadas [1].')
  bloqueia('Esteves fez uma reunião interna de portas fechadas [1].')
  bloqueia('Esteves fez hoje uma reunião de portas fechadas [1].')
  bloqueia('O jantar exclusivo foi organizado por Esteves no salão [1].')
  bloqueia('O jantar foi organizado por Esteves no salão [1].')
  bloqueia('A reunião plenária foi organizada por Esteves [1].')
  bloqueia('A reunião plenária foi convocada por Esteves [1].')
})

Deno.test('não colado ao verbo não isenta outra oração que afirma', () => {
  const comLula = contextoComJantarLula()
  const bloqueia = (texto: string, motivo: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    assert(relatorio.aprovado === false, texto)
    assert(relatorio.erros.some((frase) => frase.motivos.includes(motivo)), `${texto} ${JSON.stringify(relatorio.erros)}`)
  }
  const semIntegridade = (texto: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    semMotivo(relatorio, 'anunciado_como_posse')
    semMotivo(relatorio, 'pasta_incompativel')
    semMotivo(relatorio, 'autoria_encontro_nao_sustentada')
  }
  const libera = (texto: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    semIntegridade(texto, base)
    assert(relatorio.aprovado === true, `${texto} ${JSON.stringify(relatorio.erros)}`)
  }

  bloqueia('André Esteves tomou posse no Ministério da Fazenda em 2026, não tomou posse em 2025 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Trabuco é ministro da Economia, não é ministro da Economia interino [RLBR-F03].', 'pasta_incompativel', contexto)
  bloqueia('Esteves organizou o jantar exclusivo, não organizou um almoço [1].', 'autoria_encontro_nao_sustentada', comLula)

  semIntegridade('Esteves não tomou posse.', contexto)
  semIntegridade('Não foi reunião exclusiva.', comLula)
  semIntegridade('Esteves não organizou o jantar.', comLula)
  assert(verificarNarrativa({ texto: 'Não foi reunião exclusiva.', contexto: comLula, apelidos }).aprovado === true, 'reunião negada')
  libera('Esteves não tomou posse [2].', contexto)
  libera('Não foi reunião exclusiva [1].', comLula)
  libera('Esteves não organizou o jantar [1].', comLula)
  libera('Esteves não tomou posse e não assumiu o Ministério da Fazenda [2].', contexto)
  bloqueia('Esteves não tomou posse e tomou posse em 2026 [2].', 'anunciado_como_posse', contexto)
})

Deno.test('negação só isenta a frase inteira, curta e sem continuação', () => {
  const comLula = contextoComJantarLula()
  const bloqueia = (texto: string, motivo: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    assert(relatorio.aprovado === false, texto)
    assert(relatorio.erros.some((frase) => frase.motivos.includes(motivo)), `${texto} ${JSON.stringify(relatorio.erros)}`)
  }
  const libera = (texto: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    semMotivo(relatorio, 'anunciado_como_posse')
    semMotivo(relatorio, 'pasta_incompativel')
    semMotivo(relatorio, 'autoria_encontro_nao_sustentada')
    assert(relatorio.aprovado === true, `${texto} ${JSON.stringify(relatorio.erros)}`)
  }

  bloqueia('André Esteves tomou posse no Ministério da Fazenda em 2026, não tomou posse em 2025 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Trabuco é ministro da Economia, não é ministro da Economia interino [RLBR-F03].', 'pasta_incompativel', contexto)
  bloqueia('Esteves organizou o jantar exclusivo, não organizou um almoço [1].', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Esteves não tomou posse — tomou posse em 2026 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves não tomou posse (tomou posse em 2026) [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves não tomou posse: tomou posse em 2026 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves não tomou posse - tomou posse em 2026 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves não tomou posse em 2025 e sim em 2026 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves não tomou posse em 2025, mas em 2026 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves não tomou posse apenas em 2025, mas também em 2026 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Trabuco não é ministro da Economia interino e sim o titular [RLBR-F03].', 'pasta_incompativel', contexto)
  bloqueia('Esteves não organizou um almoço, organizou o jantar exclusivo [1].', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Esteves não organizou um almoço e sim o jantar exclusivo [1].', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Não é verdade que Esteves não tomou posse [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves não tomou posse e tomou posse em 2026 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves não tomou posse e não é verdade que tomou posse [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves nunca tomou posse, tomou posse em 2026 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Não, Esteves tomou posse em 2026 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves não apenas tomou posse, mas também tomou posse em 2026 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves nem tomou posse [2].', 'anunciado_como_posse', contexto)

  libera('Esteves não tomou posse [2].', contexto)
  libera('Trabuco não tomou posse no Ministério da Fazenda [2].', contexto)
  libera('Trabuco não é ministro da Economia [2].', contexto)
  libera('Esteves não organizou o jantar exclusivo [1].', comLula)
  libera('Não foi reunião exclusiva de Esteves [1].', comLula)
  libera('Esteves não tomou posse e não assumiu o Ministério da Fazenda [2].', contexto)
  libera('Esteves nunca tomou posse [2].', contexto)
  libera('Esteves jamais tomou posse [2].', contexto)
  libera('HIPÓTESE: Esteves não tomou posse — tomou posse em 2026 [2].', contexto)
  libera('Segundo a Folha, Esteves não tomou posse — tomou posse em 2026 [2].', contexto)
  libera('A PF diz que Esteves não tomou posse — tomou posse em 2026 [2].', contexto)
})

Deno.test('organizador extraído é o nome logo após por', () => {
  const comLula = contextoComJantarLula()
  const comFonte = (titulo: string): ContextoNarrativo => ({
    ...comLula,
    fontes: [
      ...(comLula.fontes ?? []).filter((fonte) => fonte.id !== 'BP10'),
      { id: 'BP10', titulo, localizador: 'Convocação' },
    ],
  })
  const frase = 'Esteves organizou o jantar exclusivo [BP10].'
  const porLula = verificarNarrativa({
    texto: frase,
    contexto: comFonte('Jantar organizado por Lula com André Esteves em 31/8'),
    apelidos: {},
  })
  assert(porLula.aprovado === false, JSON.stringify(porLula.erros))
  assert(porLula.erros.some((item) => item.motivos.includes('autoria_encontro_nao_sustentada')), JSON.stringify(porLula.erros))

  const porEsteves = verificarNarrativa({
    texto: frase,
    contexto: comFonte('Jantar organizado por André Esteves com Lula em 31/8'),
    apelidos: {},
  })
  semMotivo(porEsteves, 'autoria_encontro_nao_sustentada')
  assert(porEsteves.aprovado === true, JSON.stringify(porEsteves.erros))
})

Deno.test('Esteves foi o organizador atribui jantar, encontro ou reunião', () => {
  const comLula = contextoComJantarLula()
  const bloqueia = (texto: string) => {
    const relatorio = verificarNarrativa({ texto, contexto: comLula, apelidos })
    assert(relatorio.aprovado === false, texto)
    assert(relatorio.erros.some((frase) => frase.motivos.includes('autoria_encontro_nao_sustentada')), `${texto} ${JSON.stringify(relatorio.erros)}`)
  }
  const libera = (texto: string, base: ContextoNarrativo = comLula) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    semMotivo(relatorio, 'autoria_encontro_nao_sustentada')
    assert(relatorio.aprovado === true, `${texto} ${JSON.stringify(relatorio.erros)}`)
  }

  bloqueia('Esteves foi o organizador do jantar exclusivo [JL318].')
  bloqueia('Esteves foi o organizador do encontro [1].')
  bloqueia('Esteves foi o organizador da reunião [1].')
  libera('Esteves foi o organizador do jantar exclusivo [1].', contexto)
  libera('Esteves foi o organizador do banco [1].')
})

Deno.test('sujeito e complemento não carregam posse, pasta ou autoria', () => {
  const comLula = contextoComJantarLula()
  const bloqueia = (texto: string, motivo: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    assert(relatorio.aprovado === false, texto)
    assert(relatorio.erros.some((frase) => frase.motivos.includes(motivo)), `${texto} ${JSON.stringify(relatorio.erros)}`)
  }
  const libera = (texto: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    semMotivo(relatorio, 'anunciado_como_posse')
    semMotivo(relatorio, 'pasta_incompativel')
    semMotivo(relatorio, 'autoria_encontro_nao_sustentada')
    assert(relatorio.aprovado === true, `${texto} ${JSON.stringify(relatorio.erros)}`)
  }

  bloqueia('André Esteves tomou posse não tomou posse [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves tomou posse [2] não tomou posse.', 'anunciado_como_posse', contexto)
  bloqueia('Esteves tomou posse nunca tomou posse [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves tomou posse jamais tomou posse em 2026 [2].', 'anunciado_como_posse', contexto)
  bloqueia('Já é ministro não tomou posse [2].', 'anunciado_como_posse', contexto)
  bloqueia('Já assumiu não tomou posse [2].', 'anunciado_como_posse', contexto)
  bloqueia('Posse consumada não tomou posse [2].', 'anunciado_como_posse', contexto)
  bloqueia('Assumiu o ministério não tomou posse [2].', 'anunciado_como_posse', contexto)
  bloqueia('Ministro da Economia não tomou posse [2].', 'anunciado_como_posse', contexto)
  bloqueia('Ministro da Economia não tomou posse [2].', 'pasta_incompativel', contexto)
  bloqueia('Esteves organizou o jantar [1] não tomou posse.', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Trabuco não tomou posse no jantar de Esteves [1].', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Esteves não tomou posse e não assumiu no jantar de Esteves [1].', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Esteves não tomou posse [2] em 2026.', 'anunciado_como_posse', contexto)
  bloqueia('Esteves [2] não tomou posse.', 'anunciado_como_posse', contexto)

  libera('Esteves não tomou posse [2].', contexto)
  libera('Trabuco não tomou posse no Ministério da Fazenda [2].', contexto)
  libera('Trabuco não é ministro da Economia [2].', contexto)
  libera('Esteves não organizou o jantar exclusivo [1].', comLula)
  libera('Não foi reunião exclusiva de Esteves [1].', comLula)
  libera('Esteves não tomou posse e não assumiu o Ministério da Fazenda [2].', contexto)
  libera('O convidado não tomou posse no Ministério da Fazenda em 2026 [2].', contexto)
  libera('O convidado ainda não foi empossado no Ministério da Fazenda em 2026 [2].', contexto)
  libera('André Esteves não assumiu o Ministério da Fazenda em 2026 [2].', contexto)
  libera('Esteves não convocou uma reunião exclusiva [1].', comLula)
  libera('Não foi uma reunião exclusiva de André Esteves [1].', comLula)
  libera('Esteves nunca tomou posse [2].', contexto)
  libera('Esteves jamais tomou posse [2].', contexto)
})

Deno.test('contraste de pasta, artigo na posse, elipse e sintagma de autoria', () => {
  const comLula = contextoComJantarLula()
  const bloqueia = (texto: string, motivo: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    assert(relatorio.aprovado === false, texto)
    assert(relatorio.erros.some((frase) => frase.motivos.includes(motivo)), `${texto} ${JSON.stringify(relatorio.erros)}`)
  }
  const libera = (texto: string, base: ContextoNarrativo) => {
    const relatorio = verificarNarrativa({ texto, contexto: base, apelidos })
    semMotivo(relatorio, 'anunciado_como_posse')
    semMotivo(relatorio, 'pasta_incompativel')
    semMotivo(relatorio, 'autoria_encontro_nao_sustentada')
    assert(relatorio.aprovado === true, `${texto} ${JSON.stringify(relatorio.erros)}`)
  }

  bloqueia('Trabuco não é ministro da Fazenda e sim da Economia [2].', 'pasta_incompativel', contexto)
  bloqueia('Trabuco não é ministro da Fazenda, mas da Economia [2].', 'pasta_incompativel', contexto)
  bloqueia('André Esteves assumiu a pasta da Economia [2].', 'pasta_incompativel', contexto)
  bloqueia('André Esteves já é o ministro da Fazenda [2].', 'anunciado_como_posse', contexto)
  bloqueia('André Esteves já é a ministra da Fazenda [2].', 'anunciado_como_posse', contexto)
  bloqueia('Esteves não organizou apenas o almoço, mas também o jantar exclusivo [1].', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Esteves não organizou apenas o almoço, mas também o encontro [1].', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Esteves não organizou apenas o almoço, mas também a reunião exclusiva [1].', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Esteves organizou o almoço e também o jantar [1].', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Lula não organizou o jantar exclusivo de André Esteves [1].', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Lula não organizou o jantar de Esteves [1].', 'autoria_encontro_nao_sustentada', comLula)
  bloqueia('Não foi o jantar organizado por Esteves [1].', 'autoria_encontro_nao_sustentada', comLula)

  libera('Esteves não tomou posse [2].', contexto)
  libera('Trabuco não tomou posse no Ministério da Fazenda [2].', contexto)
  libera('Trabuco não é ministro da Economia [2].', contexto)
  libera('Esteves não organizou o jantar exclusivo [1].', comLula)
  libera('Não foi reunião exclusiva de Esteves [1].', comLula)

  const semJantar = verificarNarrativa({
    texto: 'Lula não organizou o jantar exclusivo de André Esteves [1].',
    contexto,
    apelidos,
  })
  semMotivo(semJantar, 'autoria_encontro_nao_sustentada')
  semMotivo(semJantar, 'pasta_incompativel')
  semMotivo(semJantar, 'anunciado_como_posse')
})
