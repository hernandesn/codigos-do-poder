// Contrato do banco do Radar. A implementação PG só chama RPCs da 015.
import type { RadarSubsDb } from './radar_commands.ts'

export type EstadoStore = 'inserido' | 'igual' | 'atualizado' | 'bloqueado'
export type EstadoEnvioFim = 'enviado' | 'falha'

export interface RadarDb extends RadarSubsDb {
  store(dia: string, payload: unknown, sha: string): Promise<EstadoStore>
  get(dia: string): Promise<unknown>
  telegramIdsDeUsuarios(users: string[]): Promise<string[]>
  recusas(chats: string[]): Promise<string[]>
  assinantesAtivos(limite: number): Promise<string[]>
  claim(dia: string, chatId: string): Promise<number>
  progresso(dia: string, chatId: string, partes: number): Promise<void>
  fim(dia: string, chatId: string, estado: EstadoEnvioFim, partes: number): Promise<void>
}
