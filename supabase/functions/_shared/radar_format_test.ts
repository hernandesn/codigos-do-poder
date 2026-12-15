import { assuntoDeTituloOmitido, avaliarRedacao, buildRadarMessages, contextoDaMensagem, diaCuiaba, embalar, exigeCincoPerguntas, nomesDoItem, noticiaIncoerente, normalizarUrlFonte, normalizarSiglas, perguntaDeContingencia, polirTextoEditorial, prepararTituloFonte, RadarVazioError, semArtigoVeiculo, semFraseBase, violacoesDoDia, violacoesMaster } from './radar_format.ts'
import { ausenciaGenerica, lintRadarPartes, RadarLintError, resumoCopiaTitulo, textoPlanoDeHtml, violacoesAnalise, violacoesResumo } from './radar_lint.ts'
import { jsonCanonico, validateRadarPayload, type RadarLigacao, type RadarPayload } from './radar_payload.ts'
import { payloadMinimo } from './radar_payload_test.ts'

function assert(v: unknown, msg = 'falhou'): asserts v {
  if (!v) throw new Error(msg)
}
function equal(a: unknown, b: unknown) {
  assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} !== ${JSON.stringify(b)}`)
}

function lig(sobre: Partial<RadarLigacao> = {}): RadarLigacao {
  return {
    grau: 'documentado',
    de: 'Entidade A',
    para: 'Entidade B',
    tipo: 'cargo',
    periodo: '2020',
    estado: 'historico',
    afirmacao: 'A ocupou um cargo na entidade.',
    limite: 'Não descreve hierarquia.',
    peso: 5,
    fontes: [{ titulo: 'Registro', editor: 'Diário Oficial', url: 'https://exemplo.test/f1' }],
    ...sobre,
  }
}

function montar(p: RadarPayload) {
  const msg = buildRadarMessages(p)
  const plano = msg.partes.map(textoPlanoDeHtml).join('\n')
  const html = msg.partes.join('\n')
  return { msg, plano, html }
}

function semRotulo(plano: string) {
  assert(!plano.includes('Como ler'), plano)
  assert(!plano.includes('Como aqui'), plano)
  assert(!plano.includes('•'), plano)
  assert(!/limite\s*:/i.test(plano), plano)
  for (const linha of plano.split('\n')) {
    assert(!/^(?:Documentado|Indicado|Hipótese)\b/u.test(linha.trim()), linha)
  }
}

Deno.test('mensagem traz tese, prosa, pergunta, fonte e rodapé curto', () => {
  const { msg, plano, html } = montar(payloadMinimo())
  assert(plano.includes('terça-feira, 8 de dezembro de 2026'), plano.slice(0, 220))
  assert(plano.includes('Hoje o noticiário toca 1 nome que a base já mapeia: Entidade A.'))
  assert(plano.includes('Quanto se registra sobre Entidade A, e qual documento guarda esse valor?'))
  assert(!plano.includes('Nenhuma das ligações acima indica'))
  assert(!plano.includes('«Título simples do dia»'))
  assert(plano.includes('Folha publicou um registro em 7 de dezembro'))
  assert(!plano.includes('Os registros da base incluem'))
  assert(!plano.includes('nenhum ligado ao fato de hoje'))
  assert(!plano.includes('relações registradas'))
  assert(plano.includes('Gerado às 06:29 (Cuiabá). Para cancelar: /radar_off'))
  assert(html.includes('<b>1. Título simples do dia</b>'))
  assert(html.includes('<a href="https://exemplo.test/n1">'))
  assert(!html.includes('>fonte</a>'))
  assert(plano.includes('https://exemplo.test/n1'))
  for (const linha of html.split('\n')) {
    if (!/^\[\d+\]/.test(linha.trim())) continue
    assert(/^\[\d+\] <a href="https?:\/\/[^"]+">[^<]+<\/a>$/.test(linha.trim()), linha)
  }
  assert(!html.includes('https://exemplo.test/f1'))
  assert(!plano.includes('A ocupou um cargo'))
  assert(!html.includes('>link</a>'))
  assert(!plano.includes('também cobriram'))
  assert(!plano.includes('noticiou em'))
  assert(!plano.includes('nada aqui afirma que um ator comanda outro'))
  semRotulo(plano)
  assert(msg.partes.every((p) => p.length <= 3900))
  assert(!lintRadarPartes(msg.partes, contextoDaMensagem(payloadMinimo())).length)
  equal(buildRadarMessages(payloadMinimo()).partes, msg.partes)
})

Deno.test('título com octopus ou por trás sai do texto e do radar', () => {
  for (const titulo of ["Mike e o 'USAID octopus'", 'Quem está por trás da decisão']) {
    const { msg, plano } = montar(payloadMinimo((p) => {
      p.itens[0].titulo = titulo
      p.itens[0].titulo_pt = titulo
      p.itens.push({
        ...p.itens[0],
        id: 'n2',
        titulo: 'Título simples do dia',
        titulo_pt: 'Título simples do dia',
        link: 'https://exemplo.test/n2',
      })
    }))
    assert(!plano.toLowerCase().includes('octopus'), titulo)
    assert(!plano.toLowerCase().includes('por trás'), titulo)
    assert(!plano.includes('título omitido pelo filtro editorial'), titulo)
    assert(msg.avisos.some((a) => a === 'item_sem_assunto:n1'), msg.avisos.join(' | '))
    assert(plano.includes('Título simples do dia'))
    assert(!msg.avisos.some((a) => a.toLowerCase().includes('octopus') || a.includes('por trás')))
  }
})

Deno.test('título em inglês e título de fonte em inglês não entram na mensagem', () => {
  const manchete = "Federal court blocks Trump administration's posting of unredacted files"
  const { plano, msg } = montar(payloadMinimo((p) => {
    p.itens[0].titulo = manchete
    p.itens[0].titulo_pt = manchete
    p.itens.push({
      ...p.itens[0],
      id: 'n2',
      titulo: 'Título simples do dia',
      titulo_pt: 'Título simples do dia',
      link: 'https://exemplo.test/n2',
    })
  }))
  assert(!plano.toLowerCase().includes('administration'), plano)
  assert(!plano.toLowerCase().includes('unredacted'))
  assert(!plano.toLowerCase().includes('court'))
  assert(!plano.includes('título omitido pelo filtro editorial'))
  assert(msg.avisos.some((a) => a === 'item_sem_assunto:n1'))
  assert(plano.includes('Título simples do dia'))
  assert(!plano.includes('matéria de Folha'))
  const fonte = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes[0].afirmacao = 'A Entidade A ocupou um cargo registrado na Entidade B durante o ano de 2020, conforme o diário oficial.'
    p.itens[0].ligacoes[0].fontes[0].titulo = 'Board of Directors minutes'
  }))
  assert(fonte.plano.includes('Cargo 2020 de Entidade A para Entidade B — Diário Oficial'))
  const linhasFonte = fonte.plano.split('\n').filter((l) => /^\[\d+\] /.test(l))
  assert(linhasFonte.every((l) => !l.includes('documento de') && !l.includes('matéria de')))
  assert(!fonte.plano.includes('matéria de'))
  assert(!fonte.plano.toLowerCase().includes('board'))
  assert(!fonte.plano.toLowerCase().includes('directors'))
  assert(!fonte.plano.toLowerCase().includes('minutes'))
  const notice = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes[0].afirmacao = 'A Entidade A ocupou um cargo registrado na Entidade B durante o ano de 2020, conforme o diário oficial.'
    p.itens[0].ligacoes[0].fontes[0].titulo = 'FCA — Decision Notice 2023, 30 de maio de 2023'
  }))
  assert(notice.plano.includes('Notificação de decisão'))
  assert(!notice.plano.includes('Decision Notice'))
  assert(fonte.msg.avisos.some((a) => a.includes('titulo_fonte_omitido')))
  assert(!msg.avisos.some((a) => a.includes('título omitido pelo filtro editorial')))
})

Deno.test('ligação com família, judeus, fraude sem acusação ou comanda é descartada', () => {
  const { msg, plano } = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes = [
      lig({ para: 'Casa Rothschild', afirmacao: 'A família Rothschild aparece no registro.', peso: 9 }),
      lig({ para: 'Grupo citado', afirmacao: 'O texto fala dos judeus da cidade.', peso: 8, fontes: [{ titulo: 'B', editor: 'B', url: 'https://exemplo.test/b' }] }),
      lig({ para: 'Contrato', afirmacao: 'Houve fraude no contrato.', peso: 7, fontes: [{ titulo: 'C', editor: 'C', url: 'https://exemplo.test/c' }] }),
      lig({ para: 'Chefia', afirmacao: 'Ele comanda a equipe.', peso: 6, fontes: [{ titulo: 'D', editor: 'D', url: 'https://exemplo.test/d' }] }),
      lig({ para: 'Entidade B', afirmacao: 'O tribunal condenou o réu por fraude no contrato que a fonte examinou e registrou na decisão.', peso: 1, fontes: [{ titulo: 'E', editor: 'E', url: 'https://exemplo.test/e' }] }),
    ]
  }))
  assert(!plano.includes('Rothschild'))
  assert(!plano.includes('judeus'))
  assert(!plano.includes('Ele comanda'))
  assert(!plano.includes('nada aqui afirma que um ator comanda outro'))
  assert(plano.includes('Para cancelar: /radar_off'))
  assert(plano.includes('condenou o réu por fraude'))
  assert(/fraude no contrato[\s\S]*\[\d+\]/.test(plano))
  assert(msg.descartes.length >= 4)
  semRotulo(plano)
})

Deno.test('controle acionário documentado só passa com o tipo permitido', () => {
  const permitido = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes = [lig({
      tipo: 'controle_acionario',
      para: 'Holding',
      afirmacao: 'O registro descreve o controle acionário da sociedade no período indicado pela fonte oficial.',
      limite: 'Não amplia o alcance.',
    })]
  }))
  assert(permitido.plano.includes('controle acionário'))
  assert(!permitido.msg.descartes.length)
  const bloqueado = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes = [lig({
      tipo: 'cargo',
      para: 'Holding',
      afirmacao: 'Houve controle acionário informal.',
    })]
  }))
  assert(!bloqueado.plano.includes('controle acionário'))
  assert(!bloqueado.plano.includes('Nenhuma das ligações acima indica'))
})

Deno.test('fonte não repete editor, não duplica ponto e separa documento de matéria', () => {
  const { plano, html } = montar(payloadMinimo((p) => {
    p.itens[0].titulo = 'Manchete do dia - Folha'
    p.itens[0].titulo_pt = 'Manchete do dia - Folha'
    p.itens[0].ligacoes = [lig({
      afirmacao: 'A Entidade A ocupou um cargo registrado na Entidade B durante o ano de 2020, conforme o diário.',
      fontes: [{ titulo: 'Árvore de fusões', editor: 'JPMorgan Chase & Co.', url: 'https://exemplo.test/f1' }],
    })]
  }))
  assert(html.includes('<b>1. Manchete do dia</b>'))
  assert(!html.includes('Manchete do dia - Folha'))
  assert(plano.includes('Manchete do dia — Folha.'))
  assert(!plano.includes('— Folha — Folha'))
  assert(plano.includes('JPMorgan Chase & Co.'))
  assert(!plano.includes('Co..'))
  assert(!plano.includes('..'))
})

Deno.test('morte sem acusação descarta a ligação', () => {
  const { msg, plano } = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes = [lig({
      de: 'Frank Olson',
      para: 'Central Intelligence Agency',
      afirmacao: 'Olson morreu em 27 de novembro de 1953, ao cair de uma janela do décimo andar do Statler Hotel, em Nova York, cerca de uma semana depois do experimento.',
    })]
  }))
  assert(!plano.includes('morreu'))
  assert(!plano.includes('janela'))
  assert(plano.includes('Folha publicou um registro em 7 de dezembro'))
  assert(msg.descartes.some((d) => d.includes('R3')))
})

Deno.test('tese de contingência corta em quatro nomes curtos', () => {
  const { plano } = montar(payloadMinimo((p) => {
    p.itens = Array.from({ length: 6 }, (_, i) => ({
      ...p.itens[0],
      id: `n${i}`,
      link: `https://exemplo.test/n${i}`,
      quem: [{ nome: `Entidade ${i} (EIN 10-20)`, tipo: 'pessoa' as const, n_relacoes: 1 }],
      ligacoes: [],
    }))
  }))
  assert(plano.includes('Hoje o noticiário toca 6 nomes que a base já mapeia: Entidade 0, Entidade 1, Entidade 2, Entidade 3 e outros 2.'))
  assert(!plano.includes('EIN'))
})

Deno.test('ligação com controle familiar no limite é descartada', () => {
  const { msg, plano } = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes = [lig({
      afirmacao: 'A biografia informa que Elkann integra o conselho.',
      limite: 'Cargo individual não demonstra controle familiar sobre a Meta.',
    })]
  }))
  assert(!plano.toLowerCase().includes('controle familiar'))
  assert(!plano.includes('Elkann'))
  assert(!plano.includes('sem ligação com o fato de hoje'))
  assert(!plano.includes('Nenhuma das ligações acima indica'))
  assert(msg.descartes.some((d) => d.includes('R2')))
})

Deno.test('prosa reprovada cai na contingência; a válida remapeia [i]', () => {
  const hipotese = montar(payloadMinimo((p) => {
    p.itens[0].hipoteses = [lig({
      grau: 'hipotese',
      para: 'Entidade C',
      afirmacao: 'A Entidade A teria enviado um ofício à Entidade C no período indicado pela fonte, e o registro segue em aberto.',
      fontes: [{ titulo: 'Nota', editor: 'Folha', url: 'https://exemplo.test/h' }],
    })]
    p.itens[0].redacao = 'A Folha publicou a nota [1]. A base tem 3 relações registradas de Entidade A, mas nenhuma ligada ao fato do dia. A hipótese é que houve um ofício [2].'
    p.itens[0].fontes_item = [
      { titulo: 'Título simples do dia', editor: 'Folha', url: p.itens[0].link },
      { titulo: 'Nota', editor: 'Folha', url: 'https://exemplo.test/h' },
    ]
  }))
  assert(hipotese.plano.includes('não comprovada'))
  assert(!hipotese.plano.includes('A hipótese é que houve'))
  assert(hipotese.msg.avisos.some((a) => a.includes('prosa_reprovada:R7')))

  const indicado = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes = [lig({
      grau: 'indicado',
      afirmacao: 'A Entidade A assinou o acordo com a outra parte em 2020, conforme a nota da revista no período.',
      fontes: [{ titulo: 'Nota', editor: 'Revista Piauí', url: 'https://exemplo.test/i' }],
    })]
    p.itens[0].redacao = 'A Folha publicou a nota [1]. A Entidade A assinou o acordo em 2020 [2].'
    p.itens[0].fontes_item = [
      { titulo: 'Título simples do dia', editor: 'Folha', url: p.itens[0].link },
      { titulo: 'Nota', editor: 'Revista Piauí', url: 'https://exemplo.test/i' },
    ]
  }))
  assert(indicado.plano.includes('Segundo Revista Piauí'))
  assert(indicado.msg.avisos.some((a) => a.includes('prosa_reprovada:')))

  const inventado = montar(payloadMinimo((p) => {
    p.itens[0].redacao = 'A Entidade A encontrou Zebedeu e recebeu 9999 reais em 1888 [1].'
  }))
  assert(!inventado.plano.includes('Zebedeu'))
  assert(!inventado.plano.includes('9999'))
  assert(!inventado.plano.includes('1888'))
  assert(inventado.msg.avisos.some((a) => a.includes('prosa_reprovada:R8')))
  assert(!inventado.plano.includes('Os registros da base incluem'))
  assert(!inventado.plano.includes('Nenhuma das ligações acima indica'))

  const feita = montar(payloadMinimo((p) => {
    p.itens[0].redacao = 'Tudo indica que a Entidade A ocupou o cargo em 2020 [1].'
  }))
  assert(!feita.plano.includes('Tudo indica'))
  assert(feita.msg.avisos.some((a) => a.includes('prosa_reprovada:R9')))

  const fora = montar(payloadMinimo((p) => {
    p.itens[0].redacao = 'A Folha publicou que a Entidade A ocupou o cargo em 2020 [9].'
  }))
  assert(!fora.plano.includes('[9]'))
  assert(fora.msg.avisos.some((a) => a.includes('prosa_reprovada:R4')))
  assert(fora.plano.includes('Folha publicou um registro em 7 de dezembro'))
  assert(!fora.plano.includes('A ocupou um cargo na entidade'))
})

Deno.test('remapeia [i] local para [n] global na ordem da primeira citação', () => {
  const p = payloadMinimo((base) => {
    const a = base.itens[0]
    a.id = 'a'
    a.titulo = 'Nota alfa do dia'
    a.link = 'https://exemplo.test/a'
    a.ligacoes = [lig({
      afirmacao: 'A ocupou um cargo na entidade.',
      fontes: [{ titulo: 'Registro de cargo', editor: 'Diário Oficial', url: 'https://exemplo.test/lig' }],
    })]
    a.fontes_item = [
      { titulo: 'Nota alfa do dia', editor: 'Folha', url: 'https://exemplo.test/a' },
      { titulo: 'Registro de cargo', editor: 'Diário Oficial', url: 'https://exemplo.test/lig' },
    ]
    a.redacao = 'A Folha registrou o cargo da Entidade A na Entidade B em 2020 [2]. A base tem 3 relações registradas de Entidade A, mas nenhuma ligada ao fato do dia [1].'
    const b = {
      ...a,
      id: 'b',
      titulo: 'Nota beta do dia',
      link: 'https://exemplo.test/b',
      fontes_item: [
        { titulo: 'Nota beta do dia', editor: 'Folha', url: 'https://exemplo.test/b' },
        { titulo: 'Registro de cargo', editor: 'Diário Oficial', url: 'https://exemplo.test/lig' },
      ],
      redacao: 'Em 2020 a Entidade A ocupou um cargo na Entidade B [2]. A Folha publicou a nota em 7 de dezembro de 2026 [1].',
    }
    base.itens = [a, b]
  })
  const { plano, html, msg } = montar(p)
  assert(plano.includes('em 2020 [1]'), plano)
  assert(!plano.includes('fato do dia ['), plano)
  assert(!plano.includes('nenhuma ligada ao fato'), plano)
  assert(plano.includes('Entidade B [1]'))
  assert(plano.includes('de 2026 [2]'))
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])
  equal(hrefs, ['https://exemplo.test/lig', 'https://exemplo.test/b'])
  assert(!msg.avisos.some((a) => a.includes('prosa_reprovada')))
  semRotulo(plano)
})

Deno.test('quebra em partes cabe em 3900 com entidades, emoji e tags inteiras', () => {
  const pedaco = 'A & B <C> 😀 '
  const p = payloadMinimo((base) => {
    base.itens = Array.from({ length: 6 }, (_, i) => ({
      ...base.itens[0],
      id: `n${i}`,
      titulo: `${pedaco.repeat(18)}item ${i}`,
      link: `https://exemplo.test/n${i}`,
      ligacoes: [lig({
        afirmacao: 'A & B <C> ocupou o cargo no período.',
        para: `Destino ${i}`,
        fontes: [{ titulo: 'Reg & <x>', editor: 'Ed > y', url: `https://exemplo.test/f${i}` }],
      })],
    }))
  })
  const { msg } = montar(p)
  assert(msg.partes.length >= 2, String(msg.partes.length))
  for (const parte of msg.partes) {
    assert(parte.length <= 3900, String(parte.length))
    assert(parte.startsWith('<i>Radar · parte '))
    for (let i = 0; i < parte.length; i++) {
      const c = parte.charCodeAt(i)
      if (c >= 0xD800 && c <= 0xDBFF) assert(parte.charCodeAt(i + 1) >= 0xDC00 && parte.charCodeAt(i + 1) <= 0xDFFF)
    }
  }
  assert(!lintRadarPartes(msg.partes, contextoDaMensagem(p)).length)
  equal(buildRadarMessages(p).partes, msg.partes)
})

Deno.test('dia em Cuiabá muda à meia-noite local', () => {
  equal(diaCuiaba(new Date('2026-12-08T12:00:00Z')), '2026-12-08')
  equal(diaCuiaba(new Date('2026-12-09T03:30:00Z')), '2026-12-08')
  equal(diaCuiaba(new Date('2026-12-09T04:30:00Z')), '2026-12-09')
})

Deno.test('fixture v2 traz hipótese, indicado e prosa válida; item sem prosa sai', async () => {
  const bruto = JSON.parse(await Deno.readTextFile(new URL('./fixtures_radar_v2.json', import.meta.url)))
  const payload = validateRadarPayload(bruto)
  assert(payload)
  assert(payload.versao === 2)
  const { msg, plano, html } = montar(payload)
  assert(plano.includes('A Folha registra a Entidade Alfa, e O Globo comenta a Entidade Beta.'))
  assert(plano.includes('Quanto Entidade Alfa já destinou a Entidade Beta, e qual documento registra a destinação?'))
  assert(!plano.includes('A Entidade Alfa pede a próxima checagem?'))
  assert(html.includes('<b>1. Alfa assume cargo no conselho em dezembro</b>'))
  assert(plano.includes('assume cargo no conselho [1]'))
  assert(plano.includes('Segundo a Revista Piauí'))
  assert(plano.includes('não comprovada'))
  assert(!plano.includes('publicou o balanço no Diário Oficial'))
  assert(!plano.includes('Entidade Delta'))
  assert(!plano.includes('takes'))
  assert(!plano.includes('board'))
  assert(!plano.includes('December'))
  assert(!plano.includes('9999'))
  assert(!plano.includes('1888'))
  assert(!plano.includes('Tudo indica'))
  assert(!plano.includes('o fato do título'))
  assert(!plano.includes('uma matéria'))
  assert(msg.avisos.some((a) => a === 'item_sem_prosa:n-delta'))
  assert(!msg.avisos.some((a) => a.includes('n-delta') && a.includes('prosa_reprovada')))
  semRotulo(plano)
  assert(msg.partes.every((parte) => parte.length <= 3900))
  assert(!lintRadarPartes(msg.partes, contextoDaMensagem(payload)).length)
  equal(buildRadarMessages(payload).partes, msg.partes)
})

Deno.test('v2 sem item com prosa lança radar vazio', () => {
  let lancou = false
  try {
    buildRadarMessages(payloadMinimo((p) => { p.versao = 2 }))
  } catch (e) {
    lancou = e instanceof RadarVazioError
    if (!lancou) throw e
  }
  assert(lancou)
})

Deno.test('prosa aprovada com nome de instituição não cai em R5 no lint final', () => {
  const titulo1142 = 'Pesquisador da North Dakota State University recebe bolsa da Gates Foundation para expandir tecnologia de inoculante de leguminosas - WDAY Radio'
  const prosa1142 = 'A WDAY Radio noticiou que um pesquisador da North Dakota State University recebeu bolsa da Gates Foundation para expandir tecnologia de inoculante de leguminosas [1].'
  const titulo1037 = 'O American College of Lifestyle Medicine recebe financiamento da Rockefeller Foundation para construir um modelo clínico escalável para comida é remédio - PR Newswire'
  const prosa1037 = 'O PR Newswire noticiou que o American College of Lifestyle Medicine recebeu financiamento da Rockefeller Foundation para um modelo clínico escalável de «comida é remédio» [1].'
  const p = payloadMinimo((base) => {
    base.itens = [
      {
        ...base.itens[0],
        id: 'n1142',
        titulo: 'North Dakota State University researcher wins Gates Foundation grant to expand legume inoculant technology - WDAY Radio',
        titulo_pt: titulo1142,
        veiculo: 'WDAY Radio',
        link: 'https://exemplo.test/n1142',
        quem: [{ nome: 'Gates Foundation', tipo: 'org', n_relacoes: 4 }],
        fontes_item: [{ titulo: titulo1142, editor: 'WDAY Radio', url: 'https://exemplo.test/n1142' }],
        redacao: prosa1142,
        ligacoes: [],
        hipoteses: [],
      },
      {
        ...base.itens[0],
        id: 'n1037',
        titulo: 'American College of Lifestyle Medicine receives Rockefeller Foundation funding to build scalable clinical model for Food is Medicine - PR Newswire',
        titulo_pt: titulo1037,
        veiculo: 'PR Newswire',
        link: 'https://exemplo.test/n1037',
        quem: [{ nome: 'Rockefeller Foundation', tipo: 'org', n_relacoes: 4 }],
        fontes_item: [{ titulo: titulo1037, editor: 'PR Newswire', url: 'https://exemplo.test/n1037' }],
        redacao: prosa1037,
        ligacoes: [],
        hipoteses: [],
      },
    ]
  })
  for (const item of p.itens) {
    const vs = avaliarRedacao(item, nomesDoItem(item))
    assert(!vs.some((v) => v.regra === 'R5'), `${item.id} ${JSON.stringify(vs)}`)
    assert(!vs.length, `${item.id} ${JSON.stringify(vs)}`)
  }
  const msg = buildRadarMessages(p)
  const r5 = lintRadarPartes(msg.partes, contextoDaMensagem(p)).filter((v) => v.regra === 'R5')
  assert(!r5.length, JSON.stringify(r5))
  const plano = msg.partes.map(textoPlanoDeHtml).join('\n')
  assert(plano.includes('North Dakota State University'), plano)
  assert(plano.includes('American College of Lifestyle Medicine'), plano)
  assert(plano.includes('recebeu bolsa da Gates Foundation'), plano)
  assert(plano.includes('recebeu financiamento da Rockefeller Foundation'), plano)
})

Deno.test('vírgula decimal não ganha espaço e Bylaws vira Estatuto', () => {
  equal(prepararTituloFonte('2,7 bilhões'), '2,7 bilhões')
  equal(prepararTituloFonte('2, 7 bilhões'), '2,7 bilhões')
  equal(prepararTituloFonte('2.7 billion records'), '2,7 bilhões records')
  equal(prepararTituloFonte('decisão de 2023, 30 de maio'), 'decisão de 2023, 30 de maio')
  equal(prepararTituloFonte('Impacto,08/07/2021'), 'Impacto,08/07/2021')
  equal(prepararTituloFonte('Impacto,revisão'), 'Impacto, revisão')
  equal(prepararTituloFonte('Bylaws, revisão de 17–18/06/2025'), 'Estatuto, revisão de 17–18/06/2025')
  const { plano } = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes[0].afirmacao = 'A Entidade A ocupou um cargo registrado na Entidade B durante o ano de 2020, conforme o diário oficial.'
    p.itens[0].ligacoes[0].fontes[0].titulo = 'Bylaws, revisão de 17–18/06/2025'
  }))
  assert(plano.includes('Estatuto, revisão de 17–18/06/2025'))
  assert(!plano.includes('Bylaws'))
  const data = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes[0].afirmacao = 'A Entidade A ocupou um cargo registrado na Entidade B durante o ano de 2020, conforme o diário oficial.'
    p.itens[0].ligacoes[0].fontes[0].titulo = 'Impacto,08/07/2021'
  }))
  assert(data.plano.includes('Impacto,08/07/2021'))
  assert(!data.plano.includes('Impacto, 08'))
})

Deno.test('frase-feita de registros anteriores sai mesmo sem a palavra fato', () => {
  const limpo = semFraseBase('A Folha noticiou a captação [1]. A base guarda registros anteriores e nenhum liga o banco a essa captação do dia [2].')
  assert(limpo.includes('A Folha noticiou a captação [1]'))
  assert(!limpo.includes('registros anteriores'))
  const fica = semFraseBase('A base não tem o registro citado no edital [2].')
  assert(fica.includes('não tem o registro'))
})

Deno.test('contexto repetido vira remissão e a fonte é o próprio link', () => {
  const contexto = 'O secretário de Estado Marco Rubio anunciou que, em 1º de julho de 2025, a USAID deixaria de executar a assistência externa no Brasil e que programas alinhados ao governo passariam ao Departamento de Estado [2][3].'
  const p = payloadMinimo((base) => {
    const fonteA = { titulo: 'Nota de Rubio', editor: 'Departamento de Estado', url: 'https://exemplo.test/rubio' }
    const fonteB = { titulo: 'Prêmios no Brasil', editor: 'Tesouro', url: 'https://exemplo.test/usa' }
    const ligacao = lig({
      de: 'United States Agency for International Development (USAID)',
      para: 'Departamento de Estado',
      afirmacao: 'O secretário de Estado Marco Rubio anunciou que, em 1º de julho de 2025, a USAID deixaria de executar a assistência externa e que programas alinhados ao governo passariam ao Departamento de Estado.',
      fontes: [fonteA, fonteB],
    })
    base.itens = [0, 1].map((i) => ({
      ...base.itens[0],
      id: `n${i}`,
      link: `https://exemplo.test/n${i}`,
      titulo: i === 0 ? 'Resposta da USAID' : 'E-mails da USAID',
      titulo_pt: i === 0 ? 'Resposta da USAID' : 'E-mails da USAID',
      veiculo: i === 0 ? 'NPR' : 'Daily Torch',
      quem: [{ nome: 'United States Agency for International Development (USAID)', tipo: 'org' as const, n_relacoes: 4 }],
      ligacoes: [ligacao],
      fontes_item: [
        { titulo: i === 0 ? 'Resposta da USAID' : 'E-mails da USAID', editor: i === 0 ? 'NPR' : 'Daily Torch', url: `https://exemplo.test/n${i}` },
        fonteA,
        fonteB,
      ],
      redacao: i === 0
        ? `A NPR noticiou a resposta da USAID [1]. ${contexto} A base tem esses registros anteriores e nenhum se liga ao fato de hoje [2].`
        : `O Daily Torch noticiou os e-mails da USAID [1]. ${contexto} A base tem esses registros anteriores e não liga a USAID ao fato de hoje [2].`,
    }))
  })
  const { plano, html } = montar(p)
  assert(plano.includes('O contexto é o mesmo do item 1 (USAID e repasses no Brasil)'), plano)
  assert((plano.match(/Marco Rubio anunciou/g) ?? []).length === 1, plano)
  assert(!plano.includes('nenhum se liga ao fato de hoje'))
  assert(!plano.includes('>fonte</a>'))
  for (const linha of html.split('\n')) {
    if (!/^\[\d+\]/.test(linha.trim())) continue
    assert(/^\[\d+\] <a href="https?:\/\/[^"]+">[^<]+<\/a>$/.test(linha.trim()), linha)
  }
  assert(plano.includes('https://exemplo.test/rubio'))
})

Deno.test('título omitido vira assunto real e notícia incoerente sai', () => {
  const titulo = 'As principais buscas do Google na Austrália em 2026 expostas: Fifa, os arquivos Epstein, alavancagem negativa (negative gearing) e GTA VI'
  const item = payloadMinimo((p) => {
    p.itens[0].id = 'n0691'
    p.itens[0].veiculo = 'The Guardian'
    p.itens[0].titulo = 'Australia’s top Google searches of 2026 laid bare: Fifa, the Epstein files, negative gearing and GTA VI'
    p.itens[0].titulo_pt = titulo
    p.itens[0].quem = [{ nome: 'Jeffrey Epstein', tipo: 'pessoa', n_relacoes: 4 }]
    p.itens[0].ligacoes = [lig({
      de: 'Jeffrey Epstein',
      para: 'Leslie H. Wexner',
      afirmacao: 'Leslie H. Wexner afirmou que conheceu Jeffrey Epstein em meados da década de 1980 e que os laços se romperam em 2007.',
    })]
  }).itens[0]
  equal(
    assuntoDeTituloOmitido(item),
    'Buscas do Google na Austrália sobre os arquivos de Jeffrey Epstein',
  )
  assert(noticiaIncoerente(item))
  const coerente = payloadMinimo((p) => {
    p.itens[0].id = 'n-cia'
    p.itens[0].titulo = 'Relatório conclui que a CIA minimizou a síndrome de Havana'
    p.itens[0].titulo_pt = 'Relatório conclui que a CIA minimizou a síndrome de Havana'
    p.itens[0].quem = [{ nome: 'Central Intelligence Agency', tipo: 'org', n_relacoes: 2 }]
    p.itens[0].ligacoes = [lig({
      de: 'Central Intelligence Agency',
      para: 'Project MKULTRA',
      afirmacao: 'A Central Intelligence Agency conduziu o Project MKULTRA de 1953 a 1964, com 149 subprojetos registrados na audiência.',
    })]
    p.itens[0].redacao = 'The Guardian noticiou que a Central Intelligence Agency minimizou a síndrome de Havana [1]. A Central Intelligence Agency conduziu o Project MKULTRA de 1953 a 1964 [1].'
    p.itens[0].veiculo = 'The Guardian'
  }).itens[0]
  assert(!noticiaIncoerente(coerente))
  const { msg, plano } = montar(payloadMinimo((p) => {
    item.link = 'https://exemplo.test/n0691'
    coerente.link = 'https://exemplo.test/n-cia'
    coerente.fontes_item = [{ titulo: 'Relatório da CIA', editor: 'The Guardian', url: coerente.link }]
    coerente.redacao = 'O The Guardian noticiou que a Central Intelligence Agency conduziu o Project MKULTRA de 1953 a 1964 [1].'
    p.itens = [item, coerente]
  }))
  assert(!plano.includes('título omitido'))
  assert(!plano.includes('Wexner'))
  assert(!plano.includes('buscas do Google') && !plano.includes('Buscas do Google'))
  assert(msg.avisos.some((a) => a === 'item_incoerente:n0691'))
  assert(plano.includes('The Guardian noticiou'), plano)
  assert(!plano.includes('O The Guardian'))
  assert(!plano.includes('Central Intelligence Agency'))
  assert(plano.includes('CIA'))
})

Deno.test('artigo indevido, sigla e primeira menção do Cade', () => {
  const vistos = new Set<string>()
  const veiculos = ['The Guardian', 'PR Newswire', 'Silere Non Possum', 'Folha de S.Paulo', 'Daily Torch']
  const prosa = polirTextoEditorial(
    'O The Guardian noticiou o fato. O PR Newswire noticiou o fato. O Silere Non Possum publicou a nota. A Folha de S.Paulo noticiou o fato. O jornal The Guardian repetiu. O Daily Torch noticiou o fato.',
    veiculos,
    vistos,
  )
  assert(prosa.includes('The Guardian noticiou'))
  assert(prosa.includes('PR Newswire noticiou'))
  assert(prosa.includes('Silere Non Possum publicou'))
  assert(prosa.includes('A Folha de S.Paulo noticiou'))
  assert(prosa.includes('O jornal The Guardian repetiu'))
  assert(!prosa.includes('O The Guardian'))
  assert(!prosa.includes('O PR Newswire'))
  assert(!prosa.includes('O Silere'))
  assert(prosa.includes('Daily Torch noticiou'))
  assert(!prosa.includes('O Daily Torch'))
  const siglas = new Set<string>()
  const uma = normalizarSiglas(
    'O Conselho Administrativo de Defesa Econômica aprovou. O Conselho Administrativo de Defesa Econômica publicou. A Central Intelligence Agency minimizou. A Central Intelligence Agency repetiu.',
    siglas,
  )
  assert(uma.includes('Conselho Administrativo de Defesa Econômica (Cade)'))
  assert(uma.includes('O Cade publicou'))
  assert(!uma.includes('Central Intelligence Agency'))
  assert((uma.match(/\bCIA\b/g) ?? []).length === 2)
  const fonteOficial = 'DOU — ata do Conselho Administrativo de Defesa Econômica'
  equal(normalizarSiglas(fonteOficial, new Set(['Cade'])), 'DOU — ata do Cade')
  const { plano } = montar(payloadMinimo((p) => {
    p.itens[0].titulo = 'Cade aprova a venda'
    p.itens[0].titulo_pt = 'Cade aprova a venda'
    p.itens[0].veiculo = 'Folha de S.Paulo'
    p.itens[0].quem = [
      { nome: 'Conselho Administrativo de Defesa Econômica', tipo: 'org', n_relacoes: 1 },
      { nome: 'CSN Cimentos', tipo: 'org', n_relacoes: 1 },
      { nome: 'QI Tech', tipo: 'org', n_relacoes: 1 },
    ]
    p.itens[0].ligacoes = [lig({
      de: 'Conselho Administrativo de Defesa Econômica',
      para: 'Itaú Unibanco',
      afirmacao: 'O Conselho Administrativo de Defesa Econômica foi a autoridade decisora no caso OP07, com decisão publicada em 2010.',
    })]
    p.itens[0].redacao = 'A Folha de S.Paulo noticiou que o Conselho Administrativo de Defesa Econômica aprovou a venda [1]. O Conselho Administrativo de Defesa Econômica foi a autoridade decisora no caso em 2010 [2].'
    p.itens[0].fontes_item = [
      { titulo: 'Cade aprova a venda', editor: 'Folha de S.Paulo', url: 'https://exemplo.test/n1' },
      { titulo: 'DOU — ata do Conselho Administrativo de Defesa Econômica', editor: 'Imprensa Nacional', url: 'https://exemplo.test/f1' },
    ]
    p.redacao_dia = {
      tese: 'O Cade aprovou a venda da CSN Cimentos e a QI Tech captou recurso.',
      pergunta: 'Quanto o Cade já destinou à CSN Cimentos, e qual documento registra a destinação?',
    }
  }))
  assert(plano.includes('O Cade aprovou a venda da CSN'))
  assert(plano.includes('o Cade aprovou a venda') || plano.includes('o Cade foi a autoridade') || plano.includes('Cade'))
  assert(!plano.includes('Conselho Administrativo de Defesa Econômica aprovou'))
  assert(plano.includes('ata do Conselho Administrativo de Defesa Econômica'))
  assert(!noticiaIncoerente(payloadMinimo().itens[0]))
})

Deno.test('pergunta vaga de confirmação cai na contingência concreta', () => {
  const pergunta = 'O que o documento inédito de Semeraro, de 8 de dezembro de 2026, e o relatório do comitê da Câmara sobre a síndrome de Havana ainda confirmariam?'
  const tese = 'O Cade aprovou sem restrições a venda da CSN Cimentos à chinesa Huaxin, e a QI Tech vai captar R$ 200 milhões junto ao BNDES.'
  const vs = violacoesDoDia(tese, pergunta, ['Cade', 'QI Tech', 'BNDES'], [], [tese])
  assert(vs.some((v) => v.regra === 'R4' && v.codigo === 'confirmar'), JSON.stringify(vs))
  const vaga = violacoesDoDia(tese, 'A Entidade Alfa pede a próxima checagem?', ['Cade', 'QI Tech'], [], [tese])
  assert(vaga.some((v) => v.codigo === 'vaga'), JSON.stringify(vaga))
  const boa = violacoesDoDia(
    tese,
    'Quanto o BNDES já repassou à QI Tech, e qual documento registra a destinação?',
    ['BNDES', 'QI Tech'],
    [],
    [tese],
  )
  assert(!boa.some((v) => v.regra === 'R4' && (v.codigo === 'confirmar' || v.codigo === 'vaga' || v.codigo === 'pergunta')), JSON.stringify(boa))
  assert(perguntaDeContingencia(['Cade', 'QI Tech'], tese).includes('qual documento registra a destinação'))
  const { plano } = montar(payloadMinimo((p) => {
    p.redacao_dia = { tese, pergunta }
  }))
  assert(!plano.includes('ainda confirmariam'))
  assert(!plano.includes('O que o documento'))
  assert(plano.includes('qual documento'))
})

Deno.test('payload real de 2026-12-08 sem prosa lança radar vazio', async () => {
  const entrada = new URL('../../../../in/radar-2026-12-08.json', import.meta.url)
  try {
    await Deno.stat(entrada)
  } catch {
    console.log('skip: in/radar-2026-12-08.json ausente')
    return
  }
  const script = new URL('../../../scripts/radar_compactar.py', import.meta.url)
  const cmd = new Deno.Command('python3', { args: [script.pathname, entrada.pathname], stdout: 'piped', stderr: 'piped' })
  const saida = await cmd.output()
  assert(saida.success, new TextDecoder().decode(saida.stderr))
  const bruto = new TextDecoder().decode(saida.stdout).trim()
  const payload = validateRadarPayload(JSON.parse(bruto))
  assert(payload, 'payload real inválido')
  assert(jsonCanonico(payload) === bruto, 'sha canônico divergiu do compactador')
  let lancou = false
  try {
    buildRadarMessages(payload)
  } catch (e) {
    lancou = e instanceof RadarVazioError
    if (e instanceof RadarLintError) throw new Error(JSON.stringify(e.violacoes.slice(0, 6)))
    if (!lancou) throw e
  }
  assert(lancou)
})

Deno.test('sigla colada com travessão não duplica o BNDES', () => {
  equal(
    normalizarSiglas(
      'subsidiária integral do Banco Nacional de Desenvolvimento Econômico e Social–BNDES.',
      new Set(),
    ),
    'subsidiária integral do BNDES.',
  )
})

Deno.test('análise brasileira exige fonte, aceita ausência e recusa insinuação', () => {
  equal(violacoesAnalise('Folha informou o fato [1].\n\nA base não tem contexto documentado sobre QI Tech.'), [])
  assert(violacoesAnalise('Folha informou o fato [1].\n\nO banco ganhou posição.').some((v) => v.codigo === 'analise_sem_fonte'))
  assert(violacoesAnalise('Folha informou o fato [1].\n\nNada é por acaso nesse convite [1].').some((v) => v.codigo === 'insinuacao'))
  equal(violacoesAnalise('Folha informou o fato [1].'), [])
})

Deno.test('ausência de contexto não vira remissão de outro item', () => {
  const { plano } = montar(payloadMinimo((base) => {
    base.versao = 2
    base.itens = [0, 1].map((i) => ({
      ...base.itens[0],
      id: `n${i}`,
      link: `https://exemplo.test/n${i}`,
      titulo: i === 0 ? 'Fato Alfa do dia' : 'Fato Beta do dia',
      titulo_pt: i === 0 ? 'Fato Alfa do dia' : 'Fato Beta do dia',
      quem: [{ nome: i === 0 ? 'Entidade Alfa' : 'Entidade Beta', tipo: 'org' as const, n_relacoes: 1 }],
      ligacoes: [],
      hipoteses: [],
      fontes_item: [{
        titulo: i === 0 ? 'Fato Alfa do dia' : 'Fato Beta do dia',
        editor: 'Folha',
        url: `https://exemplo.test/n${i}`,
      }],
      redacao: i === 0
        ? 'Folha informou o fato Alfa em dezembro [1].\n\nA base não tem contexto documentado sobre Entidade Alfa.'
        : 'Folha informou o fato Beta em dezembro [1].\n\nA base não tem contexto documentado sobre Entidade Beta.',
    }))
  }))
  assert(plano.includes('contexto documentado sobre Entidade Alfa'), plano)
  assert(plano.includes('contexto documentado sobre Entidade Beta'), plano)
  assert(!plano.includes('O contexto é o mesmo do item 1'), plano)
})

Deno.test('aviso de base sem cobertura entra no relatório', () => {
  const linha = 'A base não tem cobertura do Banco Master, de Daniel Vorcaro nem dos ministros citados.'
  const bruto = payloadMinimo((base) => {
    base.versao = 2
    const item = base.itens[0]
    item.brasileiro = true
    item.aviso = 'base_sem_cobertura:Banco Master'
    item.titulo = 'Relatórios da PF sobre o caso Master'
    item.titulo_pt = item.titulo
    item.ligacoes = []
    item.hipoteses = []
    item.quem = [
      { nome: 'Banco Master', tipo: 'org', n_relacoes: 0 },
      { nome: 'Daniel Vorcaro', tipo: 'pessoa', n_relacoes: 0 },
      { nome: 'Folha', tipo: 'org', n_relacoes: 0 },
    ]
    item.fontes_item = [{ titulo: item.titulo, editor: 'Folha', url: item.link }]
    item.contexto_base = { atores: [], ligacoes: [], vazio: ['Banco Master', 'Daniel Vorcaro'] }
    item.redacao = `A Folha descreveu o envio dos relatórios [1].\n\n${linha}\n\nPor que agora: a Folha descreveu o envio dos relatórios [1]. Quem ganha: lacuna. Quem perde: lacuna. Alianças: lacuna. Próximo movimento: lacuna.`
  })
  const payload = validateRadarPayload(bruto)
  assert(payload?.itens[0].aviso === 'base_sem_cobertura:Banco Master')
  const msg = buildRadarMessages(payload!)
  assert(msg.avisos.includes('base_sem_cobertura:Banco Master'), msg.avisos.join(' | '))
  const plano = msg.partes.join('\n')
  assert(plano.split(linha).length - 1 === 1, plano)
})

Deno.test('negação de inquérito com citação não é R7 e o impacto sem marca continua', () => {
  const bruto = payloadMinimo((base) => {
    const item = base.itens[0]
    item.aviso = 'base_sem_cobertura:Banco Master'
    item.resumo = 'PF Folha inquérito delitos'
    item.quem = [
      { nome: 'PF', tipo: 'org', n_relacoes: 0 },
      { nome: 'Folha', tipo: 'org', n_relacoes: 0 },
    ]
    item.redacao = 'A PF não nomeia delitos nem opina sobre inquérito, e os ministros não se manifestaram [1].'
  })
  const vs = avaliarRedacao(bruto.itens[0], nomesDoItem(bruto.itens[0]))
  assert(!vs.some((v) => v.regra === 'R7' || v.regra === 'R3'), JSON.stringify(vs))
  const ruim = payloadMinimo((base) => {
    const item = base.itens[0]
    item.aviso = 'base_sem_cobertura:Banco Master'
    item.quem = [{ nome: 'Folha', tipo: 'org', n_relacoes: 0 }]
    item.redacao = 'O mercado sente o caso no inquérito [1].'
  })
  const vs2 = avaliarRedacao(ruim.itens[0], nomesDoItem(ruim.itens[0]))
  assert(vs2.some((v) => v.regra === 'R7'), JSON.stringify(vs2))
})

Deno.test('menos de quatro itens brasileiros não completa com o noticiário de fora', () => {
  const { plano, msg } = montar(payloadMinimo((base) => {
    base.versao = 2
    const fazer = (id: string, titulo: string, brasileiro: boolean) => ({
      ...base.itens[0],
      id,
      brasileiro: brasileiro ? true : undefined,
      link: `https://exemplo.test/${id}`,
      titulo,
      titulo_pt: titulo,
      ligacoes: [],
      hipoteses: [],
      fontes_item: [{ titulo, editor: 'Folha', url: `https://exemplo.test/${id}` }],
      redacao: `Folha publicou o registro de Entidade A sobre ${titulo} [1].`,
    })
    base.itens = [
      fazer('n1', 'Imposto brasileiro do dia', true),
      fazer('n2', 'Emendas brasileiras do dia', true),
      fazer('n9', 'Fato internacional distinto', false),
    ]
  }))
  assert(msg.avisos.some((a) => a === 'brasil_insuficiente:2'), msg.avisos.join(' | '))
  assert(msg.avisos.some((a) => a === 'item_sem_analise:n1'), msg.avisos.join(' | '))
  assert(plano.includes('Imposto brasileiro do dia'), plano)
  assert(plano.includes('Emendas brasileiras do dia'), plano)
  assert(!plano.includes('Fato internacional distinto'), plano)
})

Deno.test('resumo que copia a manchete ou usa informou: é reprovado', () => {
  const titulo = 'Cade aprova venda da CSN Cimentos para a chinesa Huaxin sem restrições'
  assert(resumoCopiaTitulo(titulo, titulo))
  assert(resumoCopiaTitulo(`g1 informou: ${titulo}`, titulo))
  assert(violacoesResumo(`Valor noticiou: ${titulo}`, titulo).some((v) => v.codigo === 'eco_veiculo'))
  assert(violacoesResumo(`Folha publicou: ${titulo}`, titulo).some((v) => v.codigo === 'eco_veiculo'))
  const longo = `A Folha descreveu vários fatos do dia sobre Entidade A e só no fim citou o título curto. ${'Entidade A '.repeat(12)}`
  assert(!resumoCopiaTitulo(longo, 'Título em português'))
  assert(ausenciaGenerica('A base não tem contexto documentado sobre o fato citado no título.'))
  assert(ausenciaGenerica('A base não traz registro sobre o fato citado.'))
  assert(!ausenciaGenerica('A base não tem contexto documentado sobre Governo Lula.'))
  assert(!ausenciaGenerica('A base não traz registro sobre QI Tech.'))
  assert(violacoesResumo(
    'A Folha descreveu o fato [1].\n\nA base não tem contexto documentado sobre o fato citado no título.',
    'Fato distinto do dia publicado',
  ).some((v) => v.codigo === 'ausencia_generica'))
})

function itemComProsa(id: string, titulo: string, redacao: string, brasileiro = true) {
  return payloadMinimo((base) => {
    base.versao = 2
    base.itens[0] = {
      ...base.itens[0],
      id,
      brasileiro,
      titulo,
      titulo_pt: titulo,
      link: `https://exemplo.test/${id}`,
      fontes_item: [{ titulo, editor: 'Folha', url: `https://exemplo.test/${id}` }],
      redacao,
    }
  }).itens[0]
}

Deno.test('não há fecho genérico, com ou sem limite no item', () => {
  const frase = 'Nenhuma das ligações acima indica, por si só, relação com os fatos do dia'
  const cinco = ' Por que agora: o registro do dia entrou na coleta [1]. Quem ganha: lacuna. Quem perde: lacuna. Alianças: lacuna. Próximo movimento: lacuna.'
  const comLimite = 'A Folha descreveu o fato de Entidade A em dezembro [1].\n\nEm 2020, a Entidade A ocupou o cargo registrado e o limite do registro não fecha o fato [1]. O deslocamento muda a posição de Entidade A no período de 2020 [1].' + cinco
  const sem = montar(payloadMinimo((base) => {
    base.versao = 2
    base.itens = [itemComProsa('n0', 'Fato distinto publicado no dia', comLimite)]
  }))
  assert(sem.plano.includes('não fecha o fato'), sem.plano)
  assert(!sem.plano.includes(frase), sem.plano)
  const semLimite = 'A Folha descreveu o fato de Entidade A em dezembro [1].\n\nEm 2020, a Entidade A ocupou o cargo registrado no período indicado [1]. O deslocamento muda a posição de Entidade A no controle anotado em 2020 [1].' + cinco
  const comFecho = montar(payloadMinimo((base) => {
    base.versao = 2
    base.itens = [itemComProsa('n0', 'Fato distinto publicado no dia', semLimite)]
  }))
  assert(!comFecho.plano.includes(frase), comFecho.plano)
})

Deno.test('item longo divide em partes sem cortar frase', () => {
  const nucleo = 'Em 2020, a Entidade A ocupou o cargo registrado e o limite do registro não fecha o alcance do fato publicado'
  let frase = `${nucleo} [1].`
  const miolo = ' O deslocamento muda a posição de Entidade A no período de 2020'
  while (frase.length < 1600) frase = frase.slice(0, -1) + miolo + '.'
  const redacao = `A Folha descreveu o fato de Entidade A em dezembro [1].\n\n${[frase, frase, frase].join(' ')}`
  const { msg, plano } = montar(payloadMinimo((base) => {
    base.versao = 2
    base.itens = [itemComProsa('n0', 'Imposto novo sobre o registro do dia', redacao, false)]
  }))
  assert(msg.partes.length > 1, String(msg.partes.length))
  assert(msg.partes.every((p) => p.length <= 3900))
  const n = plano.split(nucleo).length - 1
  assert(n === 3, String(n))
})

Deno.test('contexto do Master reprova divergência, linha sem fonte e passa com marca', () => {
  const ctx = {
    linha_do_tempo: [
      { data: '28/03/2025', fato: 'O BRB pediu a compra. Havia R$ 1,86 bilhão.', fonte: 'BRB', fonte_i: 1 },
    ],
    atribuido_pela_imprensa: [],
    divergencias_nao_resolvidas: ['17/11 ou 18/11; R$ 131 milhões ou R$ 108 milhões; relator ou relator afastado.'],
    relatorios_sigilosos: '',
  }
  const codigos = (texto: string) => violacoesMaster(texto, ctx).map((v) => v.codigo)
  assert(codigos('Vorcaro foi preso em 17/11 [1].').includes('divergencia_sem_marca'))
  assert(codigos('O contrato é de R$ 131 milhões [1].').includes('divergencia_sem_marca'))
  assert(codigos('Mendonça é o relator afastado [1].').includes('divergencia_sem_marca'))
  assert(codigos('Em 28/03/2025 o BRB pediu a compra.').includes('linha_sem_fonte'))
  assert(codigos('O valor citado é R$ 1,86 bilhão.').includes('linha_sem_fonte'))
  assert(!codigos('Em 28/03/2025 o BRB pediu a compra [1].').includes('linha_sem_fonte'))
  assert(!codigos('As fontes divergem: contrato de R$ 131 milhões ou de R$ 108 milhões [1].').includes('divergencia_sem_marca'))
  assert(!codigos('Segundo a Folha, Vorcaro foi preso em 17/11 e as fontes divergem de 18/11 [1].').includes('divergencia_sem_marca'))
  assert(!codigos('x'.repeat(2000)).includes('tamanho'))
  assert(codigos('x'.repeat(2401)).includes('tamanho'))
  assert(codigos('O contrato entrou em troca dos relatórios [1].').includes('troca'))
  assert(!codigos('O contrato, a favor de Vorcaro, não cita os relatórios [1].').includes('troca'))
  assert(!codigos('O BRB pediu a compra [1].').includes('tamanho'))
  assert(codigos('Quem ganha: o banco fica com o recurso e a leitura confirma o favorecido.').includes('fato_sem_fonte'))
  assert(codigos('Quem ganha: Leitura: o banco fica com o recurso.').includes('fato_sem_fonte'))
  assert(codigos('Quem ganha: A base não traz registro sobre o contrato e o banco fica com o ganho.').includes('fato_sem_fonte'))
  assert(codigos('Quem ganha: lacuna. Quem ganha: o banco fica com o recurso.').includes('fato_sem_fonte'))
  assert(!codigos('Quem ganha: lacuna.').includes('fato_sem_fonte'))
  assert(!codigos('Quem ganha: Leitura: o banco fica com o recurso [1].').includes('fato_sem_fonte'))
  assert(!codigos('Quem ganha: A base não traz registro sobre o contrato.').includes('fato_sem_fonte'))
})

Deno.test('v5.3: redir.folha vira só a URL final da Folha', () => {
  const casos: Array<[string, string]> = [
    ['https://redir.folha.com.br/redir/online/emcimadahora/rss091/*https://www1.folha.uol.com.br/mercado/2026/12/x.shtml', 'https://www1.folha.uol.com.br/mercado/2026/12/x.shtml'],
    ['https://redir.folha.com.br/redir/online/emcimadahora/rss091/*https://c-level.folha.uol.com.br/negocios/2026/12/y.shtml', 'https://c-level.folha.uol.com.br/negocios/2026/12/y.shtml'],
    ['https://www1.folha.uol.com.br/poder/2026/12/z.shtml', 'https://www1.folha.uol.com.br/poder/2026/12/z.shtml'],
    ['https://g1.globo.com/a*b', 'https://g1.globo.com/a*b'],
  ]
  for (const [entrada, esperado] of casos) {
    const saida = normalizarUrlFonte(entrada)
    if (saida !== esperado) throw new Error(`${entrada} -> ${saida}`)
  }
})

/** Guloso de antes: enche cada parte até TETO_UNIDADE e deixa a sobra na última. */
function embalarGuloso(unidades: string[]): string[] {
  const ORCAMENTO = 3900
  const TETO = 3860
  const sep = '\n\n'
  const pack = (teto: number) => {
    const bins: string[] = []
    let cur = ''
    for (const u of unidades) {
      const prox = cur ? `${cur}${sep}${u}` : u
      if (cur && prox.length > teto) {
        bins.push(cur)
        cur = u
      } else cur = prox
    }
    if (cur) bins.push(cur)
    return bins
  }
  const uma = pack(ORCAMENTO)
  if (uma.length <= 1) return uma
  const multi = pack(TETO)
  const n = multi.length
  return multi.map((b, i) => `<i>Radar · parte ${i + 1}/${n}</i>\n${b}`)
}

function corposDasPartes(partes: string[]): string[] {
  const blocos: string[] = []
  for (const parte of partes) {
    const corpo = parte.startsWith('<i>Radar · parte ') ? parte.slice(parte.indexOf('\n') + 1) : parte
    blocos.push(...corpo.split('\n\n'))
  }
  return blocos
}

Deno.test('embalar equilibra 4 partes sem passar do teto nem mudar a ordem', () => {
  const TETO = 3860
  const unidades = [
    'a'.repeat(1800),
    'b'.repeat(1800),
    'c'.repeat(1800),
    'd'.repeat(1800),
    'e'.repeat(1800),
    'f'.repeat(1800),
    'g'.repeat(400),
  ]
  const guloso = embalarGuloso(unidades)
  const partes = embalar(unidades)
  equal(partes.length, guloso.length)
  equal(partes.length, 4)
  const menor = (lista: string[]) => Math.min(...lista.map((p) => p.length))
  assert(menor(partes) >= menor(guloso) + 1000, `${menor(partes)} vs ${menor(guloso)}`)
  for (const parte of partes) {
    assert(parte.length <= TETO, String(parte.length))
    assert(parte.startsWith('<i>Radar · parte '))
  }
  equal(corposDasPartes(partes), unidades)
  equal(corposDasPartes(guloso), unidades)
})

Deno.test('embalar deixa mensagem de uma parte sem cabeçalho de split', () => {
  equal(embalar(['unico']), ['unico'])
  equal(embalar(['aa', 'bb']), ['aa\n\nbb'])
})

const CINCO_LACUNA = 'Por que agora: o registro do dia entrou na coleta [1]. Quem ganha: lacuna. Quem perde: lacuna. Alianças: lacuna. Próximo movimento: lacuna.'

Deno.test('item brasileiro com análise exige as cinco perguntas ou a lacuna', () => {
  const titulo = 'Fato distinto publicado no dia'
  const base = 'A Folha descreveu o fato de Entidade A em dezembro [1].\n\nEm 2020, a Entidade A ocupou o cargo registrado [1]. O deslocamento muda a posição de Entidade A em 2020 [1].'
  const sem = itemComProsa('n0', titulo, base)
  assert(exigeCincoPerguntas(sem, base))
  const vsSem = avaliarRedacao(sem, nomesDoItem(sem))
  assert(vsSem.some((v) => v.codigo === 'cinco_ausente'), JSON.stringify(vsSem))
  const com = itemComProsa('n0', titulo, `${base}\n\n${CINCO_LACUNA}`)
  const vsCom = avaliarRedacao(com, nomesDoItem(com))
  assert(!vsCom.some((v) => v.codigo === 'cinco_ausente' || v.codigo === 'cinco_sem_ancora' || v.codigo === 'palavras'), JSON.stringify(vsCom))
  assert(vsCom.length === 0, JSON.stringify(vsCom))
  const um = 'Folha publicou o registro de Entidade A sobre o fato do dia [1].'
  const curto = itemComProsa('n1', 'Imposto brasileiro do dia', um)
  assert(!exigeCincoPerguntas(curto, um))
  assert(!avaliarRedacao(curto, nomesDoItem(curto)).some((v) => v.codigo === 'cinco_ausente'))
  const fora = itemComProsa('n2', titulo, base, false)
  assert(!exigeCincoPerguntas(fora, base))
  curto._curto = true
  assert(!exigeCincoPerguntas(curto, `${um}\n\n${CINCO_LACUNA}`))
  const analise = 'Em 2020, a Entidade A ocupou o cargo registrado [1]. O deslocamento muda a posição de Entidade A em 2020 [1].'
  const miolo = `A Folha descreveu o fato de Entidade A em dezembro [1].\n\n${analise}`
  const troca = (linha: string) => {
    const bloco = `Por que agora: o registro do dia entrou na coleta [1]. ${linha} Quem perde: lacuna. Alianças: lacuna. Próximo movimento: lacuna.`
    const item = itemComProsa('n0', titulo, `${miolo}\n\n${bloco}`)
    return avaliarRedacao(item, nomesDoItem(item)).map((v) => v.codigo)
  }
  const leitura = troca('Quem ganha: o banco fica com o recurso e a leitura confirma o favorecido.')
  assert(leitura.includes('cinco_sem_ancora'), JSON.stringify(leitura))
  const engole = troca('Quem ganha: A base não traz registro sobre o contrato e o banco fica com o ganho.')
  assert(engole.includes('cinco_sem_ancora'), JSON.stringify(engole))
  const repetido = troca('Quem ganha: lacuna. Quem ganha: o banco fica com o recurso.')
  assert(repetido.includes('cinco_sem_ancora'), JSON.stringify(repetido))
  assert(repetido.includes('cinco_repetido'), JSON.stringify(repetido))
})
