import { jsonCanonico, validateRadarPayload, type RadarPayload } from './radar_payload.ts'

function assert(v: unknown, msg = 'falhou'): asserts v {
  if (!v) throw new Error(msg)
}

export function payloadMinimo(sobre: (p: RadarPayload) => void = () => {}): RadarPayload {
  const p: RadarPayload = {
    versao: 1,
    dia: '2026-12-08',
    gerado_em: '2026-12-08T06:29:49-04:00',
    base: { entidades: 10, relacoes: 20, fontes: 3 },
    n_noticias: 4,
    itens: [{
      id: 'n1',
      titulo: 'Título simples do dia',
      veiculo: 'Folha',
      data: '2026-12-07T18:00:00-04:00',
      link: 'https://exemplo.test/n1',
      tambem: ['Outro'],
      quem: [{ nome: 'Entidade A', tipo: 'pessoa', n_relacoes: 3 }],
      ligacoes: [{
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
      }],
      hipoteses: [],
    }],
  }
  sobre(p)
  return p
}

Deno.test('validador aceita o schema e descarta campo extra', () => {
  const bruto = payloadMinimo() as unknown as Record<string, unknown>
  bruto.segredo = 'nao'
  const item = (bruto.itens as Record<string, unknown>[])[0]
  item.nota = 'nao'
  const ok = validateRadarPayload(bruto)
  assert(ok)
  assert(!('segredo' in ok))
  assert(!('nota' in (ok.itens[0] as unknown as Record<string, unknown>)))
  assert(jsonCanonico(ok) === jsonCanonico(JSON.parse(jsonCanonico(ok))))
})

Deno.test('validador rejeita url, dia, grau e excesso', () => {
  assert(!validateRadarPayload(payloadMinimo((p) => { p.itens[0].link = 'nota interna' })))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.dia = '2026-13-01' })))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.itens[0].ligacoes[0].grau = 'boato' as 'documentado' })))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.itens = Array.from({ length: 13 }, () => p.itens[0]) })))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.itens[0].ligacoes[0].afirmacao = 'a'.repeat(1201) })))
})
