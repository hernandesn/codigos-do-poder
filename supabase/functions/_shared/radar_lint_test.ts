import { ausenciaEspecifica, contarPalavras, impactoVago, lintRadarPartes, lintRadarProsa, lintRadarTexto, nomesDaLacuna, nomesPropriosR5, segundaFraseMeta, sentencaCincoIsenta, violacoesAnalise, violacoesCincoPerguntas, violacoesEnchimento, violacoesFidelidade, violacoesLacuna, violacoesLimiteNaoUsado, violacoesIngles, violacoesInglesManchete, type ContextoProsa } from './radar_lint.ts'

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
  assert(!codigos('A PF diz ver indícios de crimes de Moraes [1].').includes('R3:crime_sem_acusacao'))
  assert(codigos('Moraes cometeu crimes no caso [1].').includes('R3:crime_sem_acusacao'))
  assert(codigos('A PF diz ver indícios de corrupção [1].').includes('R3:delito_qualificado'))
  assert(!codigos('A PF diz ver indícios de corrupção [1].').includes('R3:termo_sem_atribuicao'))
  assert(codigos('O caso é gravíssimo [1].').includes('R9:adjetivo'))
  assert(codigos('Ele foi condenado [1].').includes('R3:termo_sem_atribuicao'))
  assert(codigos('Ele é culpado [1].').includes('R3:termo_sem_atribuicao'))
  assert(codigos('Houve propina no contrato.').includes('R3:termo_sem_atribuicao'))
  assert(codigos('Isso é corrupção.').includes('R3:termo_sem_atribuicao'))
  assert(!codigos('Segundo a Folha, ele foi condenado [1].').includes('R3:termo_sem_atribuicao'))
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

Deno.test('R5 trata Master, Will e Pleno e Will Bank como nome', () => {
  const g1 = 'Segundo o G1, Master, Will e Pleno devem deixar cerca de R$ 51,8 bilhões no FGC.'
  const will = 'A Will Bank deixou rombo no FGC, segundo o G1.'
  const ingles = 'The court will block the files today.'
  const cargo = 'O registro cita Board of Trustees na nota.'
  assert(!violacoesIngles(g1, nomesPropriosR5([], [g1])).some((v) => v.regra === 'R5'), g1)
  assert(!violacoesIngles(will, nomesPropriosR5(['Will Bank'], [will])).some((v) => v.regra === 'R5'), will)
  assert(violacoesIngles(ingles, nomesPropriosR5(['Will Bank', 'Master', 'Pleno'], [ingles])).some((v) => v.regra === 'R5'))
  assert(violacoesIngles(cargo, nomesPropriosR5(['Board of Trustees'], [cargo])).some((v) => v.regra === 'R5'))
  assert(violacoesIngles('Federal court blocks administration posting of files').some((v) => v.regra === 'R5'))
})

Deno.test('enchimento reprova repetição, papel, meta e anúncio cortado', () => {
  const corpus = 'Motta também anunciou o deputado Claudio Cajado…'
  const resumo = 'O BNDES obteve R$ 200 milhões para a QI Tech. O Cade aprovou a venda da CSN Cimentos à Huaxin.'
  const ruins = [
    'Os R$ 200 milhões saem do BNDES para a QI Tech.',
    'O Cade é o órgão da aprovação, a CSN Cimentos é o ativo vendido e a Huaxin é a compradora.',
    'A QI Tech é quem recebe o crédito e o BNDES é quem aprova.',
    'O retrato é o dessa data, sem início nem fim datados.',
    'A imagem do g1 nomeia os ministros citados no registro.',
    'A ligação vai de André Esteves ao BTG Pactual e registra os cargos.',
    'Motta também anunciou o deputado Claudio Cajado.',
  ]
  for (const frase of ruins) {
    const prosa = `${resumo}\n\n${frase} Em 31/03/2026 a IUPAR detinha 51,71% e o deslocamento muda a posição [1].`
    const vs = violacoesEnchimento(prosa, corpus, true)
    assert(vs.some((v) => v.codigo === 'enchimento' && v.trecho.startsWith(frase.slice(0, 40))), frase)
  }
  const boa = `${resumo}\n\nEm 31/03/2026, a IUPAR detinha 51,71% das ações ordinárias [1]. O deslocamento altera a posição de controle no capital votante [1].`
  assert(violacoesEnchimento(boa, corpus, true).length === 0, JSON.stringify(violacoesEnchimento(boa, corpus, true)))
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

Deno.test('R9 impacto vago e 2ª frase meta', () => {
  const ruins = [
    'Pode haver tensão entre a PF, a direção da PF e o STF [1].',
    'O mercado pode sentir efeito no FGC e nos fundos [9].',
    'O anúncio pode gerar repercussão no mercado [1].',
    'O caso pode gerar desgaste na corte [1].',
    'A nota pode gerar pressão sobre o ministro [1].',
    'O fato pode gerar ruído político [1].',
    'Pode haver impacto no crédito [1].',
    'Pode haver reflexo nos fundos [1].',
    'A hipótese, não comprovada, é que esses fundos sintam o efeito [8].',
  ]
  for (const frase of ruins) {
    assert(impactoVago(frase), frase)
    assert(lintRadarProsa(frase, ctxProsa()).some((v) => v.codigo === 'impacto_vago' && v.trecho === 'impacto_vago'), frase)
  }
  const boas = [
    'Fachin pode encaminhar o material à PGR, que decide se pede inquérito [1].',
    'O corte poderia reduzir o lucro do Itaú em até 4% [1].',
    'A hipótese, não comprovada, é que a Entidade Alfa atuou em 2020 [1].',
  ]
  for (const frase of boas) {
    assert(!impactoVago(frase), frase)
    assert(!lintRadarProsa(frase, ctxProsa()).some((v) => v.codigo === 'impacto_vago'), frase)
  }
  const meta = 'A PF diz ver indícios sobre Moraes. A atribuição é da PF e não está assentada como fato.'
  assert(segundaFraseMeta(meta))
  assert(lintRadarProsa(meta, ctxProsa()).some((v) => v.codigo === 'meta_abertura'))
  const natural = 'A PF diz ver indícios sobre Moraes. São relatórios sigilosos, conhecidos pela imprensa; segundo a Folha, a PF não opina sobre delitos nem sobre abertura de inquérito.'
  assert(!segundaFraseMeta(natural))
  assert(!lintRadarProsa(natural, ctxProsa()).some((v) => v.codigo === 'meta_abertura'))
})

Deno.test('R9 lacuna nomeada passa e a repetida ou o limite descartado reprova', () => {
  assert(nomesDaLacuna('A base não traz registro sobre QI Tech.'))
  assert(violacoesLacuna('A base não traz registro sobre QI Tech.', 'QI Tech e o BNDES').length === 0)
  assert(violacoesLacuna('A base não traz registro sobre CSN, Steinbruch nem Huaxin.', 'CSN Steinbruch Huaxin').length === 0)
  assert(violacoesLacuna('A base não traz registro sobre QI Tech. A base não traz registro sobre o BNDES.', 'QI Tech BNDES').some((v) => v.trecho === 'lacuna_repetida'))
  assert(violacoesLacuna('A base não traz registro sobre XPTO.', 'QI Tech').some((v) => v.codigo === 'lacuna_fora_do_item'))
  assert(violacoesLimiteNaoUsado('O edital não informa a data de início do contrato.', 'QI Tech').length === 1)
  assert(violacoesLimiteNaoUsado('O edital não informa a data de início.', 'sem data de início nem de fim').length === 0)
  const curto = 'O Cade aprovou a venda [1]. A base não traz registro sobre CSN.'
  assert(violacoesEnchimento(curto, 'CSN', false, true).length === 0)
  assert(violacoesEnchimento(`${curto}\n\nA análise enche o item [1].`, 'CSN', false, true).some((v) => v.trecho === 'curto'))
})

Deno.test('R8 aceita partido-UF com espaço ou hífen diferente', () => {
  const corpus = 'Hugo Motta ( Republicanos -PB) (PT-RS) (PP - BA) PL-SP'
  const ctx = ctxProsa({ corpus, hipoteses: [], indicados: [], nFontes: 1 })
  const ok = [
    'Hugo Motta (Republicanos-PB) falou no plenário [1].',
    'O deputado do PT-RS votou o texto [1].',
    'O líder do PP-BA votou o texto [1].',
    'O líder do PL-SP votou o texto [1].',
  ]
  for (const frase of ok) {
    const vs = lintRadarProsa(frase, ctx).filter((v) => v.regra === 'R8')
    assert(vs.length === 0, `${frase} ${JSON.stringify(vs)}`)
  }
  const fora = lintRadarProsa('O líder do PSD-RJ votou o texto [1].', ctx)
  assert(fora.some((v) => v.codigo === 'nome' && v.trecho === 'PSD-RJ'), JSON.stringify(fora))
})

Deno.test('R3 poupa órgão e negação de delito e segue reprovando o fato', () => {
  const livre = [
    'O Globo cita a divisão de crimes financeiros [2].',
    'A Delegacia de Crimes Financeiros enviou a nota [1].',
    'A coordenação de repressão a crimes financeiros publicou a nota [1].',
    'A PF não nomeia delitos nem opina sobre inquérito, e os três ministros não se manifestaram [1].',
    'Um relatório diz não haver fatos criminalmente relevantes sobre André Mendonça [1].',
  ]
  for (const frase of livre) {
    assert(!codigos(frase).some((c) => c.startsWith('R3')), `${frase} ${codigos(frase).join(',')}`)
  }
  assert(codigos('Moraes cometeu crime [1].').includes('R3:crime_sem_acusacao'))
  assert(codigos('A PF prova corrupção [1].').some((c) => c.startsWith('R3')))
  assert(codigos('Os ministros são culpados [1].').includes('R3:termo_sem_atribuicao'))
  assert(codigos('A PF não nomeia delitos, mas Moraes cometeu crime [1].').includes('R3:crime_sem_acusacao'))
})

Deno.test('lintRadarPartes ignora o texto da URL das fontes (slug com prisão não é afirmação)', () => {
  const partes = [
    'Radar\n1. Título\nA PF enviou os relatórios ao STF [1].\n\nFontes\n[1] Folha de S.Paulo: reportagem do dia. https://exemplo.test/pf-envia-relatorios-e-ve-indicios-de-crimes-de-ministros-prisao',
  ]
  const v = lintRadarPartes(partes, {})
  if (v.some((x) => x.regra === 'R3')) throw new Error(`R3 em URL: ${JSON.stringify(v)}`)
})

Deno.test('R3 v5.2: «supostas» com PF e [n] sem atribuição explícita reprova; atribuição explícita passa', () => {
  const r3 = (t: string) => lintRadarTexto(t).filter((v) => v.regra === 'R3').length > 0
  if (!r3('A PF prendeu Vorcaro por supostas fraudes no Banco Master [1].')) throw new Error('PF + supostas + [n] sem atribuição deveria reprovar')
  if (!r3('Vorcaro é investigado pela PF por supostas fraudes [1].')) throw new Error('investigado pela PF + supostas deveria reprovar')
  if (r3('A Folha noticiou supostas fraudes no banco [1].')) throw new Error('«A Folha noticiou» é atribuição explícita')
  if (r3('Segundo a Folha, há supostas fraudes no banco [1].')) throw new Error('«Segundo a Folha» é atribuição explícita')
  const master = 'O STF noticiou que, em 04/03/2026, André Mendonça determinou a prisão de Daniel Vorcaro na fase 3, a pedido da PF, por supostas fraudes [6]. A PF diz ver indícios de crimes de Alexandre de Moraes [1].'
  if (r3(master)) throw new Error('texto do Master deve continuar passando')
})

Deno.test('cinco perguntas aceitam âncora, hipótese, leitura e lacuna', () => {
  const ok = 'Por que agora: o registro entrou na coleta [1]. Quem ganha: A hipótese, não comprovada, é que o ganho fica com a Entidade Alfa [2]. Quem perde: Leitura: a perda recai sobre a Entidade Alfa [1]. Alianças: lacuna. Próximo movimento: sem registro no insumo.'
  const cod = violacoesCincoPerguntas(ok, 2).map((v) => v.codigo)
  assert(cod.length === 0, JSON.stringify(cod))
  assert(sentencaCincoIsenta('Alianças: lacuna.'))
  assert(sentencaCincoIsenta('Quem ganha: A hipótese, não comprovada, é que o banco ganha [1].'))
  assert(sentencaCincoIsenta('Quem perde: Leitura: a perda recai sobre o banco [1].'))
  assert(!sentencaCincoIsenta('Quem ganha: o banco lucra [1].'))
  assert(!sentencaCincoIsenta('Alianças: lacuna. registro extra.'))
  assert(violacoesCincoPerguntas(ok.replace('Alianças: lacuna. ', ''), 2).some((v) => v.codigo === 'cinco_ausente' && v.trecho === 'cinco_ausente'))
  const solta = ok.replace(
    'Quem ganha: A hipótese, não comprovada, é que o ganho fica com a Entidade Alfa [2].',
    'Quem ganha: o banco lucra.',
  )
  assert(violacoesCincoPerguntas(solta, 2).some((v) => v.codigo === 'cinco_sem_ancora'))
  const n = contarPalavras(ok)
  const cheio = `${'palavra '.repeat(450 - n)}${ok}`
  const estoura = `${'palavra '.repeat(451 - n)}${ok}`
  assert(contarPalavras(cheio) === 450)
  assert(!violacoesCincoPerguntas(cheio, 2).some((v) => v.codigo === 'palavras'))
  assert(violacoesCincoPerguntas(estoura, 2).some((v) => v.codigo === 'palavras' && v.trecho === '450'))
  const leitura = 'Por que agora: o registro entrou [1]. Quem ganha: Leitura: o ganho fica com a Entidade Alfa [2]. Quem perde: lacuna. Alianças: lacuna. Próximo movimento: lacuna.'
  assert(lintRadarProsa(leitura, ctxProsa()).some((v) => v.regra === 'R7'))
  const hipotese = 'Por que agora: o registro entrou [1]. Quem ganha: A hipótese, não comprovada, é que o ganho fica com a Entidade Alfa [2]. Quem perde: lacuna. Alianças: lacuna. Próximo movimento: lacuna.'
  const ctx = ctxProsa()
  assert(!lintRadarProsa(hipotese, ctx).some((v) => v.regra === 'R7'), JSON.stringify(lintRadarProsa(hipotese, ctx)))
  assert(!violacoesFidelidade(hipotese, ctx.corpus).some((v) => v.trecho === 'A' || v.trecho === 'Leitura'))
  assert(!violacoesFidelidade(leitura, ctx.corpus).some((v) => v.trecho === 'Leitura' || v.trecho === 'A'))
  const analise = 'Folha informou o fato [1].\n\nO banco mudou a posição em 2020 [1]. Alianças: lacuna.'
  assert(!violacoesAnalise(analise).some((v) => v.codigo === 'analise_sem_fonte'))
  assert(violacoesAnalise('Folha informou o fato [1].\n\nO banco mudou a posição em 2020 [1]. Quem ganha: o banco lucra.').some((v) => v.codigo === 'analise_sem_fonte'))
  const corpus = 'Motta também anunciou o deputado Claudio Cajado…'
  const resumo = 'O BNDES obteve R$ 200 milhões para a QI Tech. O Cade aprovou a venda da CSN Cimentos à Huaxin.'
  const cinco = 'Por que agora: o registro entrou na coleta [1]. Quem ganha: lacuna. Quem perde: lacuna. Alianças: lacuna. Próximo movimento: lacuna.'
  const boa = `${resumo}\n\nEm 31/03/2026, a IUPAR detinha 51,71% das ações ordinárias [1]. O deslocamento altera a posição de controle no capital votante [1]. ${cinco}`
  assert(violacoesEnchimento(boa, corpus, true).length === 0, JSON.stringify(violacoesEnchimento(boa, corpus, true)))
  const soCinco = `${resumo}\n\n${cinco}`
  assert(violacoesEnchimento(soCinco, corpus, true).some((v) => v.codigo === 'analise_frases'))
})

Deno.test('cinco perguntas recusam leitura solta, lacuna com oração e rótulo repetido', () => {
  const cinco = (ganha: string) =>
    `Por que agora: o registro entrou na coleta [1]. ${ganha} Quem perde: lacuna. Alianças: lacuna. Próximo movimento: lacuna.`
  const codigosDe = (texto: string, nFontes = 2) => violacoesCincoPerguntas(texto, nFontes).map((v) => v.codigo)
  const leituraSolta = 'Quem ganha: o banco fica com o recurso e a leitura confirma o favorecido.'
  assert(!sentencaCincoIsenta(leituraSolta))
  assert(codigosDe(cinco(leituraSolta)).includes('cinco_sem_ancora'))
  assert(!sentencaCincoIsenta('Quem ganha: Leitura: o banco fica com o recurso.'))
  assert(!sentencaCincoIsenta('Quem ganha: Hipótese (não comprovada): o banco fica com o recurso.'))
  assert(codigosDe(cinco('Quem ganha: Leitura: o banco fica com o recurso.')).includes('cinco_sem_ancora'))
  assert(sentencaCincoIsenta('Quem ganha: Hipótese (não comprovada): o banco ganha [1].'))
  assert(sentencaCincoIsenta('Quem ganha: A hipótese a testar é que o banco ganha [1].'))
  const comFonte = 'Quem ganha: o banco fica com o recurso e a leitura confirma o favorecido [1].'
  assert(!sentencaCincoIsenta(comFonte))
  assert(!codigosDe(cinco(comFonte)).includes('cinco_sem_ancora'))
  const engole = 'Quem ganha: A base não traz registro sobre o contrato e o banco fica com o ganho'
  assert(!sentencaCincoIsenta(engole))
  assert(codigosDe(cinco(engole)).includes('cinco_sem_ancora'))
  assert(!sentencaCincoIsenta('Quem ganha: A base não traz registro sobre o contrato, o banco fica com o ganho'))
  assert(!sentencaCincoIsenta('Quem ganha: A base não tem contexto documentado sobre o contrato e o banco fica com o ganho'))
  assert(!sentencaCincoIsenta('Quem ganha: A base não tem cobertura do contrato e o banco fica com o ganho'))
  assert(sentencaCincoIsenta('Quem ganha: A base não traz registro sobre o contrato.'))
  assert(sentencaCincoIsenta('Quem ganha: A base não tem contexto documentado sobre o contrato.'))
  assert(sentencaCincoIsenta('Quem ganha: A base não tem cobertura do Banco Master, de Daniel Vorcaro nem dos ministros citados.'))
  assert(sentencaCincoIsenta('Quem ganha: sem registro no insumo.'))
  assert(!sentencaCincoIsenta('Quem ganha: lacuna e o banco fica com o recurso'))
  const pura = codigosDe(cinco('Quem ganha: A base não traz registro sobre o contrato.'))
  assert(!pura.some((c) => c === 'cinco_sem_ancora' || c === 'cinco_repetido' || c === 'cinco_ordem' || c === 'cinco_ausente'), JSON.stringify(pura))
  assert(codigosDe(cinco('Quem ganha: o banco lucra [3].')).includes('cinco_sem_ancora'))
  const primeiro = 'A Folha descreveu o fato [1]. Por que agora: o registro entrou na coleta [1]. Quem ganha: lacuna. Quem ganha: o banco fica com o recurso. Quem perde: lacuna. Alianças: lacuna. Próximo movimento: lacuna.'
  const segundo = 'O banco mudou a posição em 2020 [1]. O deslocamento altera o controle em 2020 [1].'
  const dup = codigosDe(`${primeiro}\n\n${segundo}`)
  assert(dup.includes('cinco_sem_ancora'), JSON.stringify(dup))
  assert(dup.includes('cinco_repetido'), JSON.stringify(dup))
  const outra = codigosDe(cinco('Quem ganha: lacuna. Quem ganha: o banco fica com o recurso [1].'))
  assert(outra.includes('cinco_repetido'), JSON.stringify(outra))
  assert(!outra.includes('cinco_sem_ancora'), JSON.stringify(outra))
  const igual = codigosDe(cinco('Quem ganha: lacuna. Quem ganha: lacuna.'))
  assert(!igual.some((c) => c === 'cinco_repetido' || c === 'cinco_sem_ancora'), JSON.stringify(igual))
  const fora = 'Quem ganha: lacuna. Por que agora: o registro entrou na coleta [1]. Quem perde: lacuna. Alianças: lacuna. Próximo movimento: lacuna.'
  const ordem = codigosDe(fora, 1)
  assert(ordem.includes('cinco_ordem'), JSON.stringify(ordem))
  assert(!ordem.includes('cinco_sem_ancora'), JSON.stringify(ordem))
})

Deno.test('ausência nominal curta dispensa [n]; segunda oração exige', () => {
  const semFonte = (frase: string) =>
    violacoesAnalise(`Folha informou o fato [1].\n\n${frase}`).some((v) => v.codigo === 'analise_sem_fonte')
  const cinco = (meio: string) =>
    `Por que agora: o registro entrou na coleta [1]. ${meio} Alianças: lacuna. Próximo movimento: lacuna.`
  const semAncora = (meio: string) =>
    violacoesCincoPerguntas(cinco(meio), 1).some((v) => v.codigo === 'cinco_sem_ancora')
  const ruins = [
    'Quem ganha: A base não traz registro sobre o contrato nem o banco está com o recurso.',
    'Quem perde: A base não traz registro sobre a corretora, os bancos são os perdedores.',
    'A base não traz registro sobre o contrato e o banco fica com o ganho.',
    'A base não traz registro sobre o contrato, ficando o banco com o ganho.',
    'A base não traz registro sobre o contrato; há favorecimento ao banco.',
  ]
  assert(!sentencaCincoIsenta(ruins[0]))
  assert(semAncora(`${ruins[0]} Quem perde: lacuna.`))
  assert(!sentencaCincoIsenta(ruins[1]))
  assert(semAncora(`Quem ganha: lacuna. ${ruins[1]}`))
  for (const frase of ruins) {
    assert(!ausenciaEspecifica(frase), frase)
    assert(semFonte(frase), frase)
  }
  assert(semFonte('A base não traz registro sobre o contrato da corretora do banco no limite do fundo de pensao da uniao.'))
  assert(sentencaCincoIsenta('Quem ganha: lacuna.'))
  assert(sentencaCincoIsenta('Quem ganha: sem registro no insumo.'))
  assert(sentencaCincoIsenta('Quem ganha: A base não traz registro sobre o contrato.'))
  assert(ausenciaEspecifica('A base não traz registro sobre o contrato.'))
  assert(ausenciaEspecifica('A base não tem cobertura documentada sobre as alianças.'))
  assert(ausenciaEspecifica('A base não tem cobertura do Banco Master, de Daniel Vorcaro nem dos ministros citados.'))
  assert(ausenciaEspecifica('A base não traz registro sobre QI Tech nem sobre os acionistas citados.'))
  assert(!semFonte('A base não tem cobertura documentada sobre as alianças.'))
  assert(!semFonte('A base não traz registro sobre o contrato.'))
  assert(!semFonte('Quem ganha: lacuna.'))
  assert(!semAncora('Quem ganha: lacuna. Quem perde: lacuna.'))
  assert(!semAncora('Quem ganha: sem registro no insumo. Quem perde: lacuna.'))
  assert(!semAncora('Quem ganha: A base não traz registro sobre o contrato. Quem perde: lacuna.'))
})

Deno.test('cauda com predicado exige [n]; sintagma nominal segue lacuna', () => {
  const semFonte = (frase: string) =>
    violacoesAnalise(`Folha informou o fato [1].\n\n${frase}`).some((v) => v.codigo === 'analise_sem_fonte')
  const cinco = (meio: string) =>
    `Por que agora: o registro entrou na coleta [1]. ${meio} Alianças: lacuna. Próximo movimento: lacuna.`
  const semAncora = (meio: string) =>
    violacoesCincoPerguntas(cinco(meio), 1).some((v) => v.codigo === 'cinco_sem_ancora')
  const ruins = [
    'Quem ganha: A base não traz registro sobre o contrato nem o banco é favorecido.',
    'Quem ganha: A base não traz registro sobre o contrato e o banco é favorecido.',
    'Quem ganha: A base não traz registro sobre o contrato nem o banco seria o ganhador.',
    'Quem ganha: A base não traz registro sobre o contrato e os fundos eram os perdedores.',
  ]
  for (const frase of ruins) {
    const corpo = frase.replace(/^Quem ganha:\s*/u, '')
    assert(!sentencaCincoIsenta(frase), frase)
    assert(!ausenciaEspecifica(corpo), frase)
    assert(semAncora(`${frase} Quem perde: lacuna.`), frase)
    assert(semFonte(corpo), frase)
  }
  assert(!ausenciaEspecifica('A base não traz registro sobre o contrato e culpado.'))
  assert(!ausenciaEspecifica('A base não traz registro sobre o contrato nem o banco seria o dono.'))
  assert(!ausenciaEspecifica('A base não traz registro sobre o contrato vira alvo.'))
  assert(!ausenciaEspecifica('A base não traz registro sobre o contrato herda o fundo.'))
  assert(!ausenciaEspecifica('A base não traz registro sobre o contrato nem o banco era parte.'))
  assert(sentencaCincoIsenta('Quem ganha: lacuna.'))
  assert(sentencaCincoIsenta('Quem ganha: sem registro no insumo.'))
  assert(sentencaCincoIsenta('Quem ganha: A base não traz registro sobre o contrato.'))
  assert(ausenciaEspecifica('A base não tem cobertura documentada sobre as alianças.'))
  assert(ausenciaEspecifica('A base não tem cobertura do Banco Master, de Daniel Vorcaro nem dos ministros citados.'))
  assert(!semFonte('A base não tem cobertura documentada sobre as alianças.'))
  assert(!semFonte('A base não traz registro sobre o contrato.'))
  assert(!semAncora('Quem ganha: lacuna. Quem perde: lacuna.'))
  assert(!semAncora('Quem ganha: sem registro no insumo. Quem perde: lacuna.'))
  assert(!semAncora('Quem ganha: A base não traz registro sobre o contrato. Quem perde: lacuna.'))
  assert(!semAncora('Quem ganha: A base não tem cobertura do Banco Master, de Daniel Vorcaro nem dos ministros citados. Quem perde: lacuna.'))
})
