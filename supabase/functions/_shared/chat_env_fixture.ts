/** Isola env de teste. Cada chamada restaura o valor anterior, sem depender da ordem. */
export async function comEnv<T>(nome: string, valor: string | undefined, fn: () => Promise<T> | T): Promise<T> {
  const antes = Deno.env.get(nome)
  if (valor === undefined) Deno.env.delete(nome)
  else Deno.env.set(nome, valor)
  try {
    return await fn()
  } finally {
    if (antes === undefined) Deno.env.delete(nome)
    else Deno.env.set(nome, antes)
  }
}

/** Avançado legado: o kill switch fica desligado só durante o teste. */
export function comLegado<T>(fn: () => Promise<T> | T): Promise<T> {
  return comEnv('CHAT_AVANCADO_NARRATIVO', '0', fn)
}
