import { lintRadarPartes, lintRadarTexto } from './radar_lint.ts'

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
