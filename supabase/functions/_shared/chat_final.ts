// Adaptador do Telegram. O núcleo entrega a narrativa; aqui só o texto plano, sem rótulos.
import { modoDoPedidoParaPrazo,prazoAbortoChatMs,runChat,type ChatFinal,type ChatDb,type KeyAssessment,type OpenRouterClient } from './chat_core.ts'
export type FinalResult = {status:number;final?:ChatFinal;code?:string;message?:string}
export async function collectChatFinal(input: {userId:string;body:unknown;db:ChatDb;openrouter:OpenRouterClient;budgetUsd:number;loadInferenceKey:()=>Promise<KeyAssessment>;signal?:AbortSignal}): Promise<FinalResult> {
  // Telegram básico (modelo basico) permanece em 60 s. Narrativo e /roteiro, 120 s.
  const timeout=AbortSignal.timeout(prazoAbortoChatMs(modoDoPedidoParaPrazo(input.body)))
  const signal=input.signal ? AbortSignal.any([timeout,input.signal]) : timeout
  const result=await runChat({...input,signal,isUserAbort:()=>input.signal?.aborted===true})
  const terminal=result.events.findLast(e=>e.event==='final'||e.event==='error')
  if (terminal?.event==='final') return {status:result.httpStatus,final:terminal.data}
  if (terminal?.event==='error') return {status:result.httpStatus,code:terminal.data.code,message:terminal.data.message}
  return {status:502,code:'rede',message:'Não foi possível concluir a resposta.'}
}
function partirParagrafos(texto: string, limite = 3900): string[] {
  if (texto.length <= limite) return [texto]
  const partes: string[] = []
  let atual = ''
  for (const paragrafo of texto.split(/\n\n/)) {
    if (!atual) {
      if (paragrafo.length > limite) partes.push(paragrafo)
      else atual = paragrafo
      continue
    }
    const candidato = `${atual}\n\n${paragrafo}`
    if (candidato.length > limite) {
      partes.push(atual)
      atual = paragrafo.length > limite ? '' : paragrafo
      if (paragrafo.length > limite) partes.push(paragrafo)
    } else atual = candidato
  }
  if (atual) partes.push(atual)
  return partes.length ? partes : [texto]
}
export function finalPlainParts(result: FinalResult): string[] {
  if (!result.final) return [result.message ?? 'Serviço indisponível. Tente novamente.']
  const f = result.final
  const corpo = f.blocos.map((bloco) => bloco.texto.trim()).filter(Boolean).join('\n\n')
  const jaTemFontes = /(?:^|\n)Fontes:/.test(corpo)
  const fontes = !jaTemFontes && f.fontes.length
    ? `Fontes:\n${f.fontes.map((id, i) => {
      const s = f.fontes_detalhe[id]
      const n = f.fontes_numeradas?.find((item) => item.id === id)?.n ?? i + 1
      const titulo = s?.titulo ?? id
      const loc = s?.localizador ? ` · ${s.localizador}` : ''
      return `[${n}] ${titulo}${loc}${s?.url ? `\n${s.url}` : ''}`
    }).join('\n')}`
    : ''
  const texto = [corpo, fontes, ...f.avisos.map((aviso) => aviso.texto), `Cota grátis restante: ${f.gratis_restantes}. Saldo pago: ${f.saldo_pago}.`].filter(Boolean).join('\n\n')
  return partirParagrafos(texto)
}
export function finalPlainText(result: FinalResult): string {
  return finalPlainParts(result).join('\n\n')
}
