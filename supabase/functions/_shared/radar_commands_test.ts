import { handleRadarCommand, parseRadarCommand, TEXTO_RADAR_OFF, TEXTO_RADAR_ON, type RadarSubsDb } from './radar_commands.ts'

function assert(v: unknown, msg = 'falhou'): asserts v {
  if (!v) throw new Error(msg)
}
function equal(a: unknown, b: unknown) {
  assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} !== ${JSON.stringify(b)}`)
}

function mem() {
  const calls: string[] = []
  const db: RadarSubsDb = {
    async subscribe(c, u) { calls.push(`on:${c}:${u}`); return true },
    async unsubscribe(c, u) { calls.push(`off:${c}:${u}`); return true },
  }
  return { calls, db }
}

Deno.test('parse só aceita radar_on e radar_off sem argumentos', () => {
  equal(parseRadarCommand('/radar_on'), 'on')
  equal(parseRadarCommand('/RADAR_OFF'), 'off')
  equal(parseRadarCommand('/radar_on@aion_codigosdopoder_bot'), 'on')
  equal(parseRadarCommand('  /radar_off@AION_codigosdopoder_bot  '), 'off')
  equal(parseRadarCommand('/radar_on agora'), null)
  equal(parseRadarCommand('/radar_on@outro_bot'), null)
  equal(parseRadarCommand('/start'), null)
  equal(parseRadarCommand('radar_on'), null)
})

Deno.test('comando de radar só no privado, do próprio usuário, e não de bot', async () => {
  const m = mem()
  equal(await handleRadarCommand({ cmd: 'on', chatType: 'private', chatId: 7, fromId: 7, fromIsBot: false, db: m.db }), TEXTO_RADAR_ON)
  equal(await handleRadarCommand({ cmd: 'off', chatType: 'private', chatId: 7, fromId: 7, fromIsBot: false, db: m.db }), TEXTO_RADAR_OFF)
  equal(m.calls, ['on:7:7', 'off:7:7'])
  for (const entrada of [
    { cmd: 'on' as const, chatType: 'group', chatId: 7, fromId: 7, fromIsBot: false },
    { cmd: 'on' as const, chatType: 'private', chatId: 8, fromId: 7, fromIsBot: false },
    { cmd: 'off' as const, chatType: 'private', chatId: 7, fromId: 7, fromIsBot: true },
  ]) {
    equal(await handleRadarCommand({ ...entrada, db: m.db }), null)
  }
  equal(m.calls.length, 2)
})
