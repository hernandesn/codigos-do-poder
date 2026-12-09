// Comandos de inscrição no Radar. Não chamam o modelo e não enviam o boletim.
export const TEXTO_RADAR_ON = 'Inscrição no Radar diário registrada. O Radar do Códigos do Poder chegará por aqui por volta das 7h30 (Cuiabá) assim que o envio for aberto aos assinantes. Use /radar_off para cancelar quando quiser.'
export const TEXTO_RADAR_OFF = 'Inscrição no Radar diário cancelada. Use /radar_on para voltar.'

export interface RadarSubsDb {
  subscribe(chatId: number, userId: number): Promise<boolean>
  unsubscribe(chatId: number, userId: number): Promise<boolean>
}

const COMANDO = /^\/(radar_on|radar_off)(?:@aion_codigosdopoder_bot)?$/i

/** Só /radar_on ou /radar_off, com o @ do bot opcional. Argumento extra não é comando. */
export function parseRadarCommand(text: string): 'on' | 'off' | null {
  const m = COMANDO.exec(text.trim())
  if (!m) return null
  return m[1].toLowerCase() === 'radar_on' ? 'on' : 'off'
}

export async function handleRadarCommand(input: {
  cmd: 'on' | 'off'
  chatType: string
  chatId: number
  fromId: number
  fromIsBot: boolean
  db: RadarSubsDb
}): Promise<string | null> {
  if (input.chatType !== 'private' || input.chatId !== input.fromId || input.fromIsBot) return null
  if (!Number.isSafeInteger(input.chatId) || input.chatId <= 0) return null
  if (input.cmd === 'on') {
    if (!await input.db.subscribe(input.chatId, input.fromId)) return null
    return TEXTO_RADAR_ON
  }
  if (!await input.db.unsubscribe(input.chatId, input.fromId)) return null
  return TEXTO_RADAR_OFF
}
