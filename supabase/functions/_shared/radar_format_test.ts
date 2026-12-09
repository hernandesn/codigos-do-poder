import { buildRadarMessages, diaCuiaba, TEXTO_CONTEXTO, TEXTO_RODAPE } from './radar_format.ts'
import { lintRadarPartes, RadarLintError, textoPlanoDeHtml } from './radar_lint.ts'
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
  return { msg, plano }
}

Deno.test('mensagem traz data, como ler, fonte e rodapé sem cortar tag', () => {
  const { msg, plano } = montar(payloadMinimo())
  assert(plano.includes('terça-feira, 8 de dezembro de 2026'), plano.slice(0, 180))
  assert(plano.includes(TEXTO_CONTEXTO))
  assert(plano.includes(TEXTO_RODAPE))
  assert(plano.includes('«Título simples do dia»'))
  assert(plano.includes('Folha noticiou em 07/12 [1]'))
  assert(plano.includes('também cobriram: Outro'))
  assert(plano.includes('Entidade A (3 relações registradas)'))
  assert(msg.partes[0].includes('<a href="https://exemplo.test/n1">'))
  assert(msg.partes.every((p) => p.length <= 4096))
  assert(!lintRadarPartes(msg.partes).length)
  equal(buildRadarMessages(payloadMinimo()).partes, msg.partes)
})

Deno.test('título com octopus ou por trás é neutralizado e não é copiado', () => {
  for (const titulo of ["Mike e o 'USAID octopus'", 'Quem está por trás da decisão']) {
    const { msg, plano } = montar(payloadMinimo((p) => { p.itens[0].titulo = titulo }))
    assert(!plano.toLowerCase().includes('octopus'), titulo)
    assert(!plano.toLowerCase().includes('por trás'), titulo)
    assert(plano.includes('título omitido pelo filtro editorial'))
    assert(msg.avisos.some((a) => a.includes('n1')))
    assert(!msg.avisos.some((a) => a.toLowerCase().includes('octopus') || a.includes('por trás')))
  }
})

Deno.test('ligação com família, judeus, fraude sem acusação ou comanda é descartada', () => {
  const { msg, plano } = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes = [
      lig({ para: 'Casa Rothschild', afirmacao: 'A família Rothschild aparece no registro.', peso: 9 }),
      lig({ para: 'Grupo citado', afirmacao: 'O texto fala dos judeus da cidade.', peso: 8, fontes: [{ titulo: 'B', editor: 'B', url: 'https://exemplo.test/b' }] }),
      lig({ para: 'Contrato', afirmacao: 'Houve fraude no contrato.', peso: 7, fontes: [{ titulo: 'C', editor: 'C', url: 'https://exemplo.test/c' }] }),
      lig({ para: 'Chefia', afirmacao: 'Ele comanda a equipe.', peso: 6, fontes: [{ titulo: 'D', editor: 'D', url: 'https://exemplo.test/d' }] }),
      lig({ para: 'Entidade B', afirmacao: 'O tribunal condenou o réu por fraude.', peso: 1, fontes: [{ titulo: 'E', editor: 'E', url: 'https://exemplo.test/e' }] }),
    ]
  }))
  assert(!plano.includes('Rothschild'))
  assert(!plano.includes('judeus'))
  assert(!plano.includes('Ele comanda'))
  assert(plano.includes('nada aqui afirma que um ator comanda outro'))
  assert(plano.includes('condenou o réu por fraude'))
  assert(/fraude \[\d+\]/.test(plano))
  assert(msg.descartes.length >= 4)
})

Deno.test('controle acionário documentado só passa com o tipo permitido', () => {
  const permitido = montar(payloadMinimo((p) => {
    p.itens[0].ligacoes = [lig({
      tipo: 'controle_acionario',
      para: 'Holding',
      afirmacao: 'O registro descreve a participação.',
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
  assert(bloqueado.plano.includes('sem ligação documentada elegível hoje'))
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
  assert(plano.includes('sem ligação documentada elegível hoje'))
  assert(msg.descartes.some((d) => d.includes('R2')))
})

Deno.test('quebra em partes cabe em 4096 com entidades, emoji e tags inteiras', () => {
  const pedaco = 'A & B <C> 😀 '
  const p = payloadMinimo((base) => {
    base.itens = Array.from({ length: 6 }, (_, i) => ({
      ...base.itens[0],
      id: `n${i}`,
      titulo: `${pedaco.repeat(40)}item ${i}`,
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
    assert(parte.length <= 4096, String(parte.length))
    assert(parte.startsWith('<i>Radar · parte '))
    for (let i = 0; i < parte.length; i++) {
      const c = parte.charCodeAt(i)
      if (c >= 0xD800 && c <= 0xDBFF) assert(parte.charCodeAt(i + 1) >= 0xDC00 && parte.charCodeAt(i + 1) <= 0xDFFF)
    }
  }
  assert(!lintRadarPartes(msg.partes).length)
  equal(buildRadarMessages(p).partes, msg.partes)
})

Deno.test('dia em Cuiabá muda à meia-noite local', () => {
  equal(diaCuiaba(new Date('2026-12-08T12:00:00Z')), '2026-12-08')
  equal(diaCuiaba(new Date('2026-12-09T03:30:00Z')), '2026-12-08')
  equal(diaCuiaba(new Date('2026-12-09T04:30:00Z')), '2026-12-09')
})

Deno.test('payload real de 2026-12-08 passa o lint em até 6 partes', async () => {
  const entrada = new URL('../../../../in/radar-2026-12-08.json', import.meta.url)
  const script = new URL('../../../scripts/radar_compactar.py', import.meta.url)
  const cmd = new Deno.Command('python3', { args: [script.pathname, entrada.pathname], stdout: 'piped', stderr: 'piped' })
  const saida = await cmd.output()
  assert(saida.success, new TextDecoder().decode(saida.stderr))
  const bruto = new TextDecoder().decode(saida.stdout).trim()
  const payload = validateRadarPayload(JSON.parse(bruto))
  assert(payload, 'payload real inválido')
  assert(jsonCanonico(payload) === bruto, 'sha canônico divergiu do compactador')
  let msg
  try {
    msg = buildRadarMessages(payload)
  } catch (e) {
    if (e instanceof RadarLintError) throw new Error(JSON.stringify(e.violacoes.slice(0, 6)))
    throw e
  }
  assert(msg.partes.length >= 1 && msg.partes.length <= 6, String(msg.partes.length))
  assert(msg.partes.every((p) => p.length <= 4096))
  assert(!msg.partes.join('\n').toLowerCase().includes('octopus'))
  assert(!msg.partes.join('\n').includes('Brother Sam'))
  assert(!lintRadarPartes(msg.partes).length)
  equal(buildRadarMessages(payload).partes, msg.partes)
})
