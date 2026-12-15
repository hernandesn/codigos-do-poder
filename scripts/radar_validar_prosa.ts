// Valida a prosa da box com o mesmo lint da função. Sem rede.
import { validateRadarPayload } from '../supabase/functions/_shared/radar_payload.ts'
import { avaliarRedacao, contextoDaMensagem, focoDeItem, itemPrioritario, nomesDoItem, violacoesDoDia } from '../supabase/functions/_shared/radar_format.ts'
import { tituloPtDoItem } from '../supabase/functions/_shared/radar_payload.ts'
import type { Violacao } from '../supabase/functions/_shared/radar_lint.ts'

function motivos(vs: Violacao[]): string[] {
  const saida: string[] = []
  for (const v of vs) {
    const trecho = v.trecho.replace(/\s+/g, ' ').trim()
    const m = trecho ? `${v.regra}:${trecho}` : v.regra
    if (!saida.includes(m)) saida.push(m)
  }
  return saida
}

const arquivo = Deno.args[0]
if (!arquivo) {
  console.error('uso: radar_validar_prosa.ts arquivo.json')
  Deno.exit(2)
}

let bruto: unknown
try {
  bruto = JSON.parse(await Deno.readTextFile(arquivo))
} catch {
  console.error('json invalido')
  Deno.exit(1)
}

const payload = validateRadarPayload(bruto)
if (!payload) {
  console.error('payload invalido')
  Deno.exit(1)
}

const itens: Record<string, { ok: boolean; motivos: string[] }> = {}
for (const item of payload.itens) {
  if (!item.redacao?.trim()) {
    itens[item.id] = { ok: false, motivos: ['ausente'] }
    continue
  }
  const lista = motivos(avaliarRedacao(item, nomesDoItem(item)))
  itens[item.id] = { ok: lista.length === 0, motivos: lista }
}

const ctx = contextoDaMensagem(payload)
const rd = payload.redacao_dia
const foco = payload.itens.filter(itemPrioritario).map(focoDeItem).join('\n')
const dia = rd
  ? (() => {
    const titulos = payload.itens.map((item) => tituloPtDoItem(item))
    const lista = motivos(violacoesDoDia(rd.tese, rd.pergunta, ctx.nomesPermitidos, ctx.documentosPermitidos, titulos, foco))
    return { ok: lista.length === 0, motivos: lista }
  })()
  : { ok: false, motivos: ['ausente'] }

console.log(JSON.stringify({ itens, dia }))
