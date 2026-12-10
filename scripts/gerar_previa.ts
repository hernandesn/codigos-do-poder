// Monta a prévia local. Não envia e não lê segredo.
import { buildRadarMessages, contextoDaMensagem } from '../supabase/functions/_shared/radar_format.ts'
import { lintRadarPartes, textoPlanoDeHtml } from '../supabase/functions/_shared/radar_lint.ts'
import { validateRadarPayload } from '../supabase/functions/_shared/radar_payload.ts'

function linhasDescarte(bruto: unknown, doFormatador: string[]): string[] {
  const linhas: string[] = []
  const vistos = new Set<string>()
  const add = (linha: string) => {
    if (!linha || vistos.has(linha)) return
    vistos.add(linha)
    linhas.push(linha)
  }
  const lista = bruto && typeof bruto === 'object'
    ? (bruto as { _descartes?: unknown })._descartes
    : undefined
  if (Array.isArray(lista)) {
    for (const row of lista) {
      if (!row || typeof row !== 'object') continue
      const id = String((row as { id?: unknown }).id ?? '')
      const etapa = String((row as { etapa?: unknown }).etapa ?? '')
      const motivo = String((row as { motivo?: unknown }).motivo ?? '')
      if (id && etapa && motivo) add(`${id} — ${etapa} — ${motivo}`)
    }
  }
  for (const linha of doFormatador) add(linha)
  const teto = linhas.filter((l) => l.includes(' — teto — '))
  if (teto.length > 3) {
    const ids = teto.map((l) => l.split(' — ')[0])
    const resto = linhas.filter((l) => !l.includes(' — teto — '))
    return [...resto, `${teto.length} itens fora do teto de itens (${ids.join(', ')}) — teto — teto_itens`]
  }
  return linhas
}

const [entrada, arg2, arg3] = Deno.args
if (!entrada || !arg2 || !arg3) {
  console.error('uso: gerar_previa.ts compacto.json saida.txt saida.plain.txt')
  console.error('uso: gerar_previa.ts compacto.json AAAA-MM-DD sufixo')
  Deno.exit(2)
}

let saidaHtml = arg2
let saidaPlano = arg3
if (/^\d{4}-\d{2}-\d{2}$/.test(arg2)) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(arg3) || arg3.includes('..')) {
    console.error('sufixo invalido')
    Deno.exit(2)
  }
  const notes = new URL('../../notes/', import.meta.url)
  saidaHtml = new URL(`previa-radar-${arg2}-${arg3}.txt`, notes).pathname
  saidaPlano = new URL(`previa-radar-${arg2}-${arg3}.plain.txt`, notes).pathname
}

const bruto = JSON.parse(await Deno.readTextFile(entrada))
const payload = validateRadarPayload(bruto)
if (!payload) {
  console.error('payload invalido')
  Deno.exit(1)
}
const msg = buildRadarMessages(payload)
const violacoes = lintRadarPartes(msg.partes, contextoDaMensagem(payload))
if (violacoes.length || msg.partes.length > 6 || msg.partes.some((p) => p.length > 4096)) {
  console.error(JSON.stringify({ partes: msg.partes.length, violacoes: violacoes.slice(0, 8) }))
  Deno.exit(1)
}

const descartes = linhasDescarte(bruto, msg.descartes)
const prioritariosFora: string[] = []
if (bruto && typeof bruto === 'object' && Array.isArray((bruto as { _descartes?: unknown })._descartes)) {
  for (const row of (bruto as { _descartes: unknown[] })._descartes) {
    const r = row as { id?: unknown; prioritario?: unknown }
    if (r && r.prioritario === true && typeof r.id === 'string') prioritariosFora.push(`item_prioritario_descartado:${r.id}`)
  }
}
for (const a of prioritariosFora) if (!msg.avisos.includes(a)) msg.avisos.push(a)
const meta = [
  `partes: ${msg.partes.length}`,
  `tamanhos: ${msg.partes.map((p) => p.length).join(', ')}`,
  'avisos:',
  ...(msg.avisos.length ? msg.avisos.map((a) => `- ${a}`) : ['- nenhum']),
  'descartes:',
  ...(descartes.length ? descartes.map((d) => `- ${d}`) : ['- nenhum']),
  '',
]
const bloco = (partes: string[]) => partes.map((parte, i) => {
  const n = msg.partes.length
  return `===== PARTE ${i + 1}/${n} · ${msg.partes[i].length} caracteres =====\n${parte}`
}).join('\n')

await Deno.mkdir(saidaHtml.slice(0, saidaHtml.lastIndexOf('/')), { recursive: true })
await Deno.writeTextFile(saidaHtml, meta.join('\n') + bloco(msg.partes) + '\n')
await Deno.writeTextFile(saidaPlano, meta.join('\n') + bloco(msg.partes.map(textoPlanoDeHtml)) + '\n')
console.log(`partes=${msg.partes.length} avisos=${msg.avisos.length} descartes=${descartes.length}`)
