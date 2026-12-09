// Monta a prévia local. Não envia e não lê segredo.
import { buildRadarMessages } from '../supabase/functions/_shared/radar_format.ts'
import { lintRadarPartes, textoPlanoDeHtml } from '../supabase/functions/_shared/radar_lint.ts'
import { validateRadarPayload } from '../supabase/functions/_shared/radar_payload.ts'

const [entrada, saidaHtml, saidaPlano] = Deno.args
if (!entrada || !saidaHtml || !saidaPlano) {
  console.error('uso: gerar_previa.ts compacto.json saida.txt saida.plain.txt')
  Deno.exit(2)
}

const payload = validateRadarPayload(JSON.parse(await Deno.readTextFile(entrada)))
if (!payload) {
  console.error('payload invalido')
  Deno.exit(1)
}
const msg = buildRadarMessages(payload)
const violacoes = lintRadarPartes(msg.partes)
if (violacoes.length || msg.partes.length > 6 || msg.partes.some((p) => p.length > 4096)) {
  console.error(JSON.stringify({ partes: msg.partes.length, violacoes: violacoes.slice(0, 8) }))
  Deno.exit(1)
}

const meta = [
  `partes: ${msg.partes.length}`,
  `tamanhos: ${msg.partes.map((p) => p.length).join(', ')}`,
  'avisos:',
  ...(msg.avisos.length ? msg.avisos.map((a) => `- ${a}`) : ['- nenhum']),
  'descartes:',
  ...(msg.descartes.length ? msg.descartes.map((d) => `- ${d}`) : ['- nenhum']),
  '',
]
const bloco = (partes: string[]) => partes.map((parte, i) => {
  const n = msg.partes.length
  return `===== PARTE ${i + 1}/${n} · ${msg.partes[i].length} caracteres =====\n${parte}`
}).join('\n')

await Deno.writeTextFile(saidaHtml, meta.join('\n') + bloco(msg.partes) + '\n')
await Deno.writeTextFile(saidaPlano, meta.join('\n') + bloco(msg.partes.map(textoPlanoDeHtml)) + '\n')
console.log(`partes=${msg.partes.length} avisos=${msg.avisos.length} descartes=${msg.descartes.length}`)
