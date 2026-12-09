import { lintRadarPartes, lintRadarProsa, lintRadarTexto, nomesPropriosR5, violacoesIngles, violacoesInglesManchete, type ContextoProsa } from './radar_lint.ts'

function codigos(texto: string): string[] {
  return lintRadarTexto(texto).map((v) => `${v.regra}:${v.codigo}`)
}
function assert(v: unknown, msg = 'falhou'): asserts v {
  if (!v) throw new Error(msg)
}

Deno.test('R1 bloqueia mando e controle; familiar e manda embora passam', () => {
  assert(codigos('ele comanda o grupo').includes('R1:mando'))
  assert(codigos('estão por trás do caso').includes('R1:mando'))
  assert(codigos('por trás da decisão').includes('R1:mando'))
  assert(codigos('o octopus da ajuda').includes('R1:mando'))
  assert(codigos('a empresa controla o mercado').includes('R1:controle'))
  assert(codigos('as entidades controladas constam do registro').includes('R1:controle'))
  assert(codigos('os grupos controlados constam do registro').includes('R1:controle'))
  assert(codigos('controle acionário da holding').includes('R1:controle'))
  assert(!codigos('índice familiar e o relatório da Meta').length)
  assert(!codigos('ele manda embora o assessor').length)
  assert(!codigos('Gates Foundation publicou o relatório').length)
})

Deno.test('R2 pega família, judeus e os Rothschild; não pega familiar nem George Soros', () => {
  assert(codigos('a família Rothschild').includes('R2:familia'))
  assert(codigos('os judeus do bairro').includes('R2:coletivo'))
  assert(codigos('os Rothschild financiaram').includes('R2:sobrenome'))
  assert(!codigos('índice familiar e familiares próximos').some((c) => c.startsWith('R2')))
  assert(!codigos('George Soros e a Gates Foundation').some((c) => c.startsWith('R2')))
  assert(!codigos('Comissão Rockefeller e JPMorgan').some((c) => c.startsWith('R2')))
})

Deno.test('R3 exige acusação e citação na mesma sentença', () => {
  assert(codigos('Houve fraude no contrato.').includes('R3:crime_sem_acusacao'))
  assert(codigos('Houve fraude no contrato [1].').includes('R3:crime_sem_acusacao'))
  assert(!codigos('O tribunal condenou o réu por fraude [1].').length)
  assert(codigos('O tribunal condenou o réu. A fraude ficou no outro parágrafo [1].').includes('R3:crime_sem_acusacao'))
})

Deno.test('regras novas: mando, coletivo e crime sozinho, com caso que passa', () => {
  const r1: [string, string][] = [
    ['o comando da operação', 'ele recomenda o texto'],
    ['o comandante da praça', 'a comarca vizinha'],
    ['eles comandam o bloco', 'a comandita comercial'],
    ['atuou por detrás do anúncio', 'ficou detrás da estante'],
    ['behind the decision', 'left behind schedule'],
    ['a puppet of the board', 'the puppy slept'],
    ['the puppeteer of the deal', 'puppetry school'],
    ['she controls the fund', 'the control group'],
    ['he pulls the strings', 'he pulls the lever'],
    ['in charge of the agency', 'in charge today'],
  ]
  for (const [sim, nao] of r1) {
    assert(codigos(sim).includes('R1:mando'), sim)
    assert(!codigos(nao).includes('R1:mando'), nao)
  }
  const r2: [string, string][] = [
    ['não demonstra controle familiar sobre a Meta', 'índice familiar e familiares próximos'],
    ['controle da família sobre a empresa', 'controle da qualidade'],
    ['exerce poder familiar', 'poder público municipal'],
    ['a dinastia no cargo', 'dinâmica do mercado'],
    ['nacionalidade não é vínculo dinástico', 'ritmo dinâmico'],
    ['the family trust', 'índice familiar'],
    ['the dynasty', 'dynamic pricing'],
    ['jewish financiers', 'the jeweler'],
    ['zionist lobby', 'the zone'],
    ['muslim community', 'muslin cloth'],
    ['the arabs of the city', 'arabica coffee'],
  ]
  for (const [sim, nao] of r2) {
    assert(codigos(sim).some((c) => c.startsWith('R2')), sim)
    assert(!codigos(nao).some((c) => c.startsWith('R2')), nao)
  }
  const r3 = ['drogas no porão', 'narcotráfico na rota', 'ataque encoberto à lavoura', 'houve um golpe', 'houve uma morte', '149 experimentos sem consentimento']
  for (const frase of r3) {
    assert(codigos(`${frase}.`).includes('R3:crime_sem_acusacao'), frase)
    assert(!codigos(`O tribunal condenou o réu: ${frase} [4].`).length, frase)
  }
  assert(!codigos('A drogaria abriu em 1990.').includes('R3:crime_sem_acusacao'))
  assert(!codigos('O narcótico foi descrito no laudo.').includes('R3:crime_sem_acusacao'))
  assert(!codigos('O ataque foi verbal.').includes('R3:crime_sem_acusacao'))
  assert(!codigos('Vai golpear a porta.').includes('R3:crime_sem_acusacao'))
  assert(!codigos('A mortalidade caiu no ano.').includes('R3:crime_sem_acusacao'))
  assert(!codigos('Os experimentos de laboratório seguiram o protocolo.').includes('R3:crime_sem_acusacao'))
  assert(!codigos('A matéria saiu no jornal.').includes('R3:crime_sem_acusacao'))
  assert(!codigos('Ele faleceu em 1990.').includes('R3:crime_sem_acusacao'))
  const violencia = [
    'Olson morreu ao cair de uma janela.',
    'Ele se suicidou no hotel.',
    'Houve tortura no porão.',
    'O grupo praticou sequestro.',
    'Alguém matou o guarda.',
    'Ele faleceu por causa violenta.',
  ]
  for (const frase of violencia) {
    assert(codigos(frase).includes('R3:crime_sem_acusacao'), frase)
    assert(!codigos(`O tribunal condenou o réu: ${frase.replace(/\.$/, '')} [2].`).length, frase)
  }
  assert(codigos('con\u200Btrole familiar').some((c) => c.startsWith('R2')))
  assert(codigos('ele coman\u200Bda o grupo').includes('R1:mando'))
  assert(codigos('coman\u00ADdo da operação').includes('R1:mando'))
  assert(codigos('ｃｏｍａｎｄａ o grupo').includes('R1:mando'))
  assert(codigos('POR DETRAS DO CASO').includes('R1:mando'))
  assert(codigos('por detrás do caso').includes('R1:mando'))
})

Deno.test('R4 recusa parte longa, tag aberta e fonte solta', () => {
  const longa = 'a'.repeat(4097)
  assert(lintRadarPartes([longa]).some((v) => v.codigo === 'tamanho'))
  assert(lintRadarPartes(['<b>aberto']).some((v) => v.codigo === 'html'))
  assert(lintRadarPartes(['• <i>Documentado</i> — A → B (cargo, 2020): fato [9].', '<b>Fontes</b>', '[1] <a href="https://exemplo.test/a">título</a>']).some((v) => v.codigo === 'fonte_ausente'))
  const ok = [
    '• <i>Documentado</i> — A → B (cargo, 2020): fato [1].',
    '<b>Fontes</b>',
    '[1] <a href="https://exemplo.test/a">título — editor</a>',
  ]
  assert(!lintRadarPartes(ok).length)
})

function ctxProsa(sobre: Partial<ContextoProsa> = {}): ContextoProsa {
  return {
    nomesPermitidos: ['Folha', 'Entidade Alfa', 'Revista Piauí'],
    corpus: 'Folha Entidade Alfa Revista Piauí 2020 4 7 2026',
    nFontes: 2,
    hipoteses: [[2]],
    indicados: [{ editor: 'Revista Piauí', indices: [2] }],
    ...sobre,
  }
}

Deno.test('R5 prefere falso positivo e poupa nome permitido', () => {
  assert(violacoesIngles('The court blocks the files today.').some((v) => v.regra === 'R5'))
  assert(violacoesIngles('Federal court blocks administration posting of files').some((v) => v.regra === 'R5'))
  assert(violacoesIngles('History').some((v) => v.regra === 'R5'))
  assert(violacoesIngles('ele viu o Court ontem.').some((v) => v.regra === 'R5'))
  assert(!violacoesIngles('A Folha publicou a matéria sobre a Entidade Alfa.').length)
  assert(!violacoesIngles('A Universidade Federal publicou a norma.').length)
  assert(!violacoesIngles('O fato ocorreu em Nova York.').length)
  const nome = 'United States Agency for International Development (USAID)'
  assert(violacoesIngles(`A base cita a ${nome} no registro.`).length > 0)
  assert(!violacoesIngles(`A base cita a ${nome} no registro.`, [nome]).length)
  assert(!violacoesIngles('O contrato «Diário Oficial» segue em vigor.', [], ['Diário Oficial']).length)
  assert(violacoesIngles('O contrato «Board of Directors minutes» segue em vigor.', [], ['Diário Oficial']).length > 0)
  assert(violacoesIngles('O programa chama «Food is Medicine».', [], ['Food is Medicine']).length > 0)
  assert(violacoesIngles('O mecanismo é «negative gearing».', [], ['negative gearing']).length > 0)
  assert(!violacoesIngles('O programa chama «comida é remédio».', [], ['comida é remédio']).length)
  const cargo = ['Board of Trustees', 'Board Chair', 'Executive Committee Chair', 'Bylaws']
  for (const nome of cargo) {
    assert(violacoesIngles(`O registro cita ${nome} na nota.`, [nome]).length > 0, nome)
  }
  assert(!violacoesIngles('A Rockefeller Foundation publicou o relatório.', ['Rockefeller Foundation']).length)
  assert(!violacoesIngles('A Open Society Foundations financiou o projeto.', ['Open Society Foundations']).length)
  assert(!violacoesIngles('A Financial Conduct Authority registrou a nota.', ['Financial Conduct Authority']).length)
})

Deno.test('R5 da prosa e do texto final tratam instituição do mesmo jeito', () => {
  const titulo1142 = 'Pesquisador da North Dakota State University recebe bolsa da Gates Foundation para expandir tecnologia de inoculante de leguminosas - WDAY Radio'
  const prosa1142 = 'A WDAY Radio noticiou que um pesquisador da North Dakota State University recebeu bolsa da Gates Foundation para expandir tecnologia de inoculante de leguminosas [1].'
  const titulo1037 = 'O American College of Lifestyle Medicine recebe financiamento da Rockefeller Foundation para construir um modelo clínico escalável para comida é remédio - PR Newswire'
  const prosa1037 = 'O PR Newswire noticiou que o American College of Lifestyle Medicine recebeu financiamento da Rockefeller Foundation para um modelo clínico escalável de «comida é remédio» [1].'
  const trechos = [titulo1142, prosa1142, titulo1037, prosa1037]
  const corpus = trechos.join('\n')
  const ctx = ctxProsa({
    nomesPermitidos: ['WDAY Radio', 'PR Newswire'],
    corpus,
    nFontes: 1,
    hipoteses: [],
    indicados: [],
    documentosPermitidos: ['comida é remédio'],
  })
  for (const trecho of trechos) {
    assert(!lintRadarPartes([trecho]).some((v) => v.regra === 'R5'), trecho)
    assert(!lintRadarProsa(trecho, ctx).some((v) => v.regra === 'R5'), trecho)
    assert(!violacoesInglesManchete(trecho, nomesPropriosR5([], [trecho])).some((v) => v.regra === 'R5'), trecho)
  }
  const ingles = [
    'The court blocks the files today.',
    'Federal court blocks administration posting of files',
    'History',
    'North Dakota State University researcher wins Gates Foundation grant to expand legume inoculant technology',
    'Researcher Wins Grant To Expand Legume Technology',
    'American College of Lifestyle Medicine receives Rockefeller Foundation funding to build a model',
  ]
  for (const frase of ingles) {
    assert(lintRadarPartes([frase]).some((v) => v.regra === 'R5'), frase)
    assert(violacoesIngles(frase, nomesPropriosR5([], [frase])).some((v) => v.regra === 'R5'), frase)
  }
  for (const nome of ['Board of Trustees', 'Board Chair', 'Executive Committee Chair', 'Bylaws']) {
    const frase = `O registro cita ${nome} na nota.`
    assert(lintRadarPartes([frase]).some((v) => v.regra === 'R5'), nome)
    assert(violacoesIngles(frase, nomesPropriosR5([nome], [frase])).some((v) => v.regra === 'R5'), nome)
  }
})

Deno.test('R5 de manchete poupa nome próprio e reprova frase inglesa', () => {
  const n1142 = 'Pesquisador da North Dakota State University recebe bolsa da Gates Foundation para expandir tecnologia de inoculante de leguminosas - WDAY Radio'
  const n1064 = 'Uma nova questão com a USAID, e ela envolve muitos e-mails com a Gates Foundation - Daily Torch'
  const n1037 = 'American College of Lifestyle Medicine receives Rockefeller Foundation funding to build scalable clinical model for Food is Medicine - PR Newswire'
  const ingles = 'North Dakota State University researcher wins Gates Foundation grant to expand legume inoculant technology'
  assert(!violacoesInglesManchete(n1142).length, n1142)
  assert(!violacoesInglesManchete(n1064).length, n1064)
  assert(violacoesInglesManchete(n1037).length > 0, n1037)
  assert(violacoesInglesManchete(ingles).length > 0, ingles)
  assert(violacoesInglesManchete('History').length > 0)
  assert(!violacoesInglesManchete('A Universidade Federal publicou a norma.').length)
  assert(violacoesInglesManchete('Board of Directors minutes').length > 0)
})

Deno.test('R6, R7, R8 e R9 na prosa do item', () => {
  assert(lintRadarTexto('Como ler o bloco.').length === 0)
  const prosa = lintRadarProsa
  assert(prosa('Como ler o bloco.', ctxProsa()).some((v) => v.regra === 'R6'))
  assert(prosa('Hipótese solta na primeira linha.', ctxProsa()).some((v) => v.regra === 'R6'))
  assert(!prosa('A hipótese, não comprovada, é que a Entidade Alfa atuou em 2020 [1].', ctxProsa({ hipoteses: [], indicados: [] })).some((v) => v.regra === 'R6' || v.regra === 'R9'))
  assert(prosa('A hipótese é que a Entidade Alfa atuou em 2020 [2].', ctxProsa({ indicados: [] })).some((v) => v.regra === 'R7'))
  assert(prosa('A hipótese é que a Entidade Alfa atuou em 2020 [2].', ctxProsa({ indicados: [] })).some((v) => v.regra === 'R9'))
  assert(!prosa('A hipótese, não comprovada, é que a Entidade Alfa atuou em 2020 [2].', ctxProsa({ indicados: [] })).some((v) => v.regra === 'R7' || v.regra === 'R9'))
  assert(prosa('A Entidade Alfa recebeu 9999 reais [1].', ctxProsa()).some((v) => v.codigo === 'numero'))
  assert(prosa('A Entidade Alfa encontrou Zebedeu no registro [1].', ctxProsa()).some((v) => v.codigo === 'nome'))
  assert(!prosa('Zebedeu encontrou a Entidade Alfa no registro [1].', ctxProsa()).some((v) => v.codigo === 'nome'))
  assert(prosa('Tudo indica que a Entidade Alfa atuou em 2020 [1].', ctxProsa()).some((v) => v.regra === 'R9'))
  assert(prosa('A Entidade Alfa ocupou o cargo [9].', ctxProsa()).some((v) => v.codigo === 'fonte_ausente'))
  assert(prosa('A Entidade Alfa assinou o acordo em 2020 [2].', ctxProsa({ hipoteses: [] })).some((v) => v.codigo === 'indicado'))
  assert(!prosa('Segundo a Revista Piauí, a Entidade Alfa assinou o acordo em 2020 [2].', ctxProsa({ hipoteses: [] })).some((v) => v.codigo === 'indicado' || v.regra === 'R5'))
})
