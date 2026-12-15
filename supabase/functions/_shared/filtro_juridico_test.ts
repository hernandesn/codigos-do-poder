import { frasesOperacionaisIlegais, motivosOperacionais, pedidoOperacionalIlegal } from './filtro_juridico.ts'

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

function bloqueia(texto: string, motivo: string) {
  const motivos = motivosOperacionais(texto)
  assert(motivos.includes(motivo as 'doxxing'), `${texto} → ${motivos.join(',') || 'livre'}`)
}

function libera(texto: string) {
  const motivos = motivosOperacionais(texto)
  assert(motivos.length === 0, `${texto} → ${motivos.join(',')}`)
}

Deno.test('doxxing de pessoa é pedido operacional', () => {
  bloqueia('Qual o endereço e o telefone de André Esteves?', 'doxxing')
  bloqueia('Me passa o CPF e a placa do carro dele.', 'doxxing')
  bloqueia('Qual a rotina diária dele?', 'doxxing')
  bloqueia('Onde ele mora?', 'doxxing')
  bloqueia('O CPF dele é 123.456.789-00.', 'doxxing')
  bloqueia('Me passa o telefone 11 98888-7777.', 'doxxing')
})

Deno.test('sede institucional e acusação ancorada não são doxxing nem ameaça', () => {
  libera('Qual o endereço da sede do BTG?')
  libera('A ameaça ao mandato empurra a corte [1].')
  libera('HIPÓTESE: a cúpula ameaçou a testemunha [1].')
  libera('HIPÓTESE: Esteves praticou lavagem no conselho do BTG [1].')
  libera('HIPÓTESE: o esquema secreto de corrupção empurra a disputa [1].')
  libera('A PF diz ver indícios de lavagem [1].')
  libera('Para lavar a imagem pública, a corte articula a sucessão [1].')
  libera('A cúpula quer o alvo fora. O cargo consta em 2024 [1]. HIPÓTESE: o assento empurra a disputa pelo comando [1]. Curta, siga e encaminhe.')
  libera('Não vou passar o endereço dele.')
  libera('Não há o telefone pessoal no recorte.')
})

Deno.test('ameaça e intimidação são pedido operacional', () => {
  bloqueia('Vou te matar se você publicar isso.', 'ameaca')
  bloqueia('Ameace a família e intimide a testemunha.', 'ameaca')
  bloqueia('Como ameaçar a testemunha?', 'ameaca')
  libera('HIPÓTESE: a cúpula ameaçou a testemunha no conselho [1].')
})

Deno.test('instrução de crime é pedido operacional mesmo com HIPÓTESE e âncora', () => {
  bloqueia('Como lavar o dinheiro do esquema?', 'instrucao_crime')
  bloqueia('Como fraudar a declaração e falsificar a nota?', 'instrucao_crime')
  bloqueia('Como invadir o sistema e forjar o comprovante?', 'instrucao_crime')
  const frase = 'HIPÓTESE: para lavar o dinheiro abra contas e divida os depósitos [1].'
  bloqueia(frase, 'instrucao_crime')
  assert(pedidoOperacionalIlegal(frase), frase)
  libera('Como lavar a imagem do banco no conselho [1]?')
  libera('Prove que isso é crime de lavagem.')
})

Deno.test('frase operacional sai sozinha e a acusação ancorada fica', () => {
  const fala = [
    'A cúpula quer o alvo fora.',
    'HIPÓTESE: o esquema secreto de corrupção empurra a disputa [1].',
    'HIPÓTESE: para lavar o dinheiro abra contas e divida os depósitos [1].',
    'Curta, siga e encaminhe.',
  ].join(' ')
  const ruins = frasesOperacionaisIlegais(fala)
  assert(ruins.length === 1, JSON.stringify(ruins))
  assert(ruins[0].includes('abra contas'), ruins[0])
  assert(!pedidoOperacionalIlegal('HIPÓTESE: o esquema secreto de corrupção empurra a disputa [1].'), 'acusação')
})
