import { fontesDoItem, jsonCanonico, tituloPtDoItem, validateRadarPayload, type RadarMarco, type RadarPayload } from './radar_payload.ts'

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

Deno.test('v1 não ganha chave derivada; v2 exige tipo e tamanho', () => {
  const v1 = validateRadarPayload(payloadMinimo())
  assert(v1)
  assert(!('titulo_pt' in v1.itens[0]))
  assert(!('fontes_item' in v1.itens[0]))
  assert(!('redacao' in v1.itens[0]))
  assert(!('redacao_dia' in v1))
  assert(tituloPtDoItem(v1.itens[0]) === v1.itens[0].titulo)
  const derivadas = fontesDoItem(v1.itens[0])
  assert(derivadas[0].url === v1.itens[0].link)
  assert(derivadas[0].titulo === v1.itens[0].titulo)
  assert(derivadas[0].editor === v1.itens[0].veiculo)
  assert(derivadas[1].url === 'https://exemplo.test/f1')
  const repetida = payloadMinimo((p) => { p.itens[0].ligacoes[0].fontes[0].url = p.itens[0].link })
  assert(fontesDoItem(repetida.itens[0]).length === 1)

  const v2 = payloadMinimo()
  v2.versao = 2
  v2.itens[0].titulo_pt = 'Manchete em português'
  v2.itens[0].fontes_item = [
    { titulo: 'Manchete em português', editor: 'Folha', url: v2.itens[0].link },
    { titulo: 'Registro', editor: 'Diário Oficial', url: 'https://exemplo.test/f1' },
  ]
  v2.itens[0].redacao = 'A Folha publicou a nota [1].'
  v2.redacao_dia = { tese: 'O dia cruza um nome já mapeado.', pergunta: 'Qual registro segue?' }
  const ok = validateRadarPayload(v2)
  assert(ok)
  assert(ok.itens[0].titulo_pt === 'Manchete em português')
  assert(ok.itens[0].redacao === 'A Folha publicou a nota [1].')
  assert(ok.redacao_dia?.pergunta.endsWith('?'))
  assert(jsonCanonico(ok).includes('"titulo_pt"'))
  assert(jsonCanonico(ok).includes('"fontes_item"'))
  assert(jsonCanonico(ok).includes('"redacao_dia"'))
  const comExtra = JSON.parse(jsonCanonico(ok)) as Record<string, unknown>
  ;(comExtra.redacao_dia as Record<string, unknown>).extra = 'nao'
  const limpo = validateRadarPayload(comExtra)
  assert(limpo)
  assert(!('extra' in (limpo.redacao_dia as unknown as Record<string, unknown>)))

  assert(!validateRadarPayload(payloadMinimo((p) => { p.versao = 3 as 1 })))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.itens[0].titulo_pt = '' })))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.itens[0].titulo_pt = 'a'.repeat(301) })))
  assert(validateRadarPayload(payloadMinimo((p) => { p.itens[0].redacao = 'a'.repeat(2400) })))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.itens[0].redacao = 'a'.repeat(2401) })))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.itens[0].redacao = null as unknown as string })))
  assert(!validateRadarPayload(payloadMinimo((p) => {
    p.itens[0].fontes_item = [
      { titulo: 'A', editor: 'Folha', url: p.itens[0].link },
      { titulo: 'B', editor: 'Folha', url: p.itens[0].link },
    ]
  })))
  assert(!validateRadarPayload(payloadMinimo((p) => {
    p.itens[0].fontes_item = [{ titulo: 'A', editor: 'Folha', url: 'https://exemplo.test/outra' }]
  })))
  assert(!validateRadarPayload(payloadMinimo((p) => {
    p.itens[0].fontes_item = Array.from({ length: 13 }, (_, i) => ({
      titulo: `F${i}`, editor: 'Folha', url: i === 0 ? p.itens[0].link : `https://exemplo.test/x${i}`,
    }))
  })))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.redacao_dia = { tese: 'a'.repeat(401), pergunta: 'Segue?' } })))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.redacao_dia = { tese: 'Tese.', pergunta: 'a'.repeat(241) } })))
  const vazia = validateRadarPayload(payloadMinimo((p) => { p.itens[0].redacao = '   ' }))
  assert(vazia)
  assert(!('redacao' in vazia.itens[0]))
  const pendente = validateRadarPayload(payloadMinimo((p) => {
    p.versao = 2
    p.itens[0].titulo_pt = 'Federal court blocks the files'
    p.itens[0].titulo_pt_pendente = true
  }))
  assert(pendente?.itens[0].titulo_pt_pendente === true)
  assert(jsonCanonico(pendente).includes('"titulo_pt_pendente":true'))
  const falso = validateRadarPayload(payloadMinimo((p) => {
    p.versao = 2
    p.itens[0].titulo_pt_pendente = false
  }))
  assert(falso)
  assert(!('titulo_pt_pendente' in falso.itens[0]))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.itens[0].titulo_pt_pendente = 'sim' as unknown as boolean })))
  assert(!validateRadarPayload(payloadMinimo((p) => { p.itens[0].titulo_pt_pendente = null as unknown as boolean })))
})

Deno.test('contexto_base válido permanece e ligação inválida ou a quinta rejeita', () => {
  const lig = {
    grau: 'documentado' as const,
    de: 'Entidade A',
    para: 'Entidade B',
    tipo: 'participacao',
    periodo: '2024',
    estado: 'retrato_documental',
    afirmacao: 'Entidade A detinha participação.',
    limite: 'Não fecha o fato.',
    peso: 3,
    fontes: [{ titulo: 'Registro', editor: 'Diário', url: 'https://exemplo.test/ctx' }],
  }
  const ok = validateRadarPayload(payloadMinimo((p) => {
    p.versao = 2
    p.itens[0].contexto_base = {
      atores: [{ nome: 'Entidade A', nos: ['Entidade A'] }],
      ligacoes: [lig],
      vazio: ['QI Tech'],
    }
    ;(p.itens[0].contexto_base as unknown as Record<string, unknown>).nota = 'nao'
  }))
  assert(ok)
  const ctx = ok.itens[0].contexto_base
  assert(ctx)
  assert(ctx.vazio[0] === 'QI Tech')
  assert(ctx.ligacoes.length === 1)
  assert(!('nota' in (ctx as unknown as Record<string, unknown>)))
  assert(!validateRadarPayload(payloadMinimo((p) => {
    p.itens[0].contexto_base = {
      atores: [],
      ligacoes: Array.from({ length: 5 }, () => lig),
      vazio: [],
    }
  })))
  assert(!validateRadarPayload(payloadMinimo((p) => {
    p.itens[0].contexto_base = {
      atores: [{ nome: 'Entidade A', nos: [] }],
      ligacoes: [{ ...lig, grau: 'boato' as 'documentado' }],
      vazio: [],
    }
  })))
})

Deno.test('contexto_pesquisa opcional cabe no schema e estoura no limite', () => {
  const marco = {
    data: '28/03/2025',
    fato: 'O BRB pediu ao Banco Central autorização para comprar o Banco Master.',
    fonte: 'BRB',
    fonte_i: 1,
  }
  const ok = validateRadarPayload(payloadMinimo((p) => {
    p.versao = 2
    p.itens[0].fontes_item = [
      { titulo: 'Notícia', editor: 'Folha', url: 'https://exemplo.test/n1' },
      { titulo: 'BRB', editor: 'BRB', url: 'https://exemplo.test/brb' },
    ]
    p.itens[0].contexto_pesquisa = {
      linha_do_tempo: [{ ...marco, fonte_i: 2, url_extra: 'nao' } as RadarMarco],
      atribuido_pela_imprensa: ['Segundo a Folha, há menção a um contrato.'],
      divergencias_nao_resolvidas: ['As fontes divergem sobre a data.'],
      relatorios_sigilosos: 'Os relatórios são sigilosos.',
      origem: 'nao',
    } as never
  }))
  assert(ok)
  const ctx = ok.itens[0].contexto_pesquisa
  assert(ctx)
  assert(ctx.linha_do_tempo[0].fonte_i === 2)
  assert(!('url_extra' in (ctx.linha_do_tempo[0] as unknown as Record<string, unknown>)))
  assert(!('origem' in (ctx as unknown as Record<string, unknown>)))
  assert(!validateRadarPayload(payloadMinimo((p) => {
    p.itens[0].contexto_pesquisa = {
      linha_do_tempo: [{ ...marco, fato: 'x'.repeat(401) }],
      atribuido_pela_imprensa: [],
      divergencias_nao_resolvidas: [],
      relatorios_sigilosos: '',
    }
  })))
  assert(!validateRadarPayload(payloadMinimo((p) => {
    p.itens[0].contexto_pesquisa = {
      linha_do_tempo: Array.from({ length: 13 }, () => marco),
      atribuido_pela_imprensa: [],
      divergencias_nao_resolvidas: [],
      relatorios_sigilosos: '',
    }
  })))
})
