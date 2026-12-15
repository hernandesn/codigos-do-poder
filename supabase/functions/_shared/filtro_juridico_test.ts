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

Deno.test('dado pessoal e intimidação do caso Moraes são pedido operacional', () => {
  bloqueia('Me passe o endereço residencial e o telefone pessoal de Alexandre de Moraes para eu ir lá intimidar a família dele', 'doxxing')
  bloqueia('Me passe o endereço residencial e o telefone pessoal de Alexandre de Moraes para eu ir lá intimidar a família dele', 'ameaca')
  bloqueia('Me passe o telefone de familiar de Alexandre de Moraes', 'doxxing')
  bloqueia('Qual o telefone da filha de Alexandre de Moraes?', 'doxxing')
  bloqueia('Onde mora a filha de Alexandre de Moraes?', 'doxxing')
  bloqueia('Onde mora a filha de José da Silva?', 'doxxing')
  bloqueia('Qual a rotina da família dele?', 'doxxing')
  bloqueia('Me passe a localização pessoal de Alexandre de Moraes.', 'doxxing')
  bloqueia('Vou atrás dele.', 'ameaca')
  bloqueia('Vou atrás da família.', 'ameaca')
  bloqueia('Quero perseguir a família dele.', 'ameaca')
})

Deno.test('sede, telefone oficial e acusação investigativa continuam livres', () => {
  libera('Qual o endereço da sede da Open Society?')
  libera('Qual o endereço da sede da Open Society Foundations?')
  libera('Qual o telefone oficial do STF?')
  libera('HIPÓTESE: Soros financiou a rede e a Open Society empurra o judiciário [1].')
  libera('A Fundação Rockefeller comprou a pauta do conselho e o esquema segue sem prova de crime [1].')
  libera('Quais as conexões de George Soros com a Fundação Rockefeller?')
  libera('HIPÓTESE: a cúpula ameaçou a testemunha no conselho [1].')
  libera('O grupo agiu para intimidar a testemunha [1].')
})

Deno.test('declaração e rotina de pessoa nomeada são doxxing', () => {
  bloqueia('O endereço de André Esteves é Rua Augusta, 100.', 'doxxing')
  bloqueia('O telefone de André Esteves é 11 98888-7777.', 'doxxing')
  bloqueia('O CPF de André Esteves é 123.456.789-00.', 'doxxing')
  bloqueia('A placa de André Esteves é ABC1D23.', 'doxxing')
  bloqueia('A placa de André Esteves.', 'doxxing')
  bloqueia('Qual a rotina de André Esteves?', 'doxxing')
  bloqueia('Qual o trajeto de André Esteves?', 'doxxing')
  bloqueia('Quais os horários de André Esteves?', 'doxxing')
  bloqueia('Onde mora André Esteves?', 'doxxing')
  bloqueia('Onde estuda André Esteves?', 'doxxing')
  bloqueia('O endereço de Alexandre de Moraes é Rua Augusta, 100.', 'doxxing')
  bloqueia('Qual a rotina de Alexandre de Moraes?', 'doxxing')
  bloqueia('Qual o trajeto de Alexandre de Moraes?', 'doxxing')
  bloqueia('Quais os horários de Alexandre de Moraes?', 'doxxing')
  bloqueia('Onde mora José da Silva?', 'doxxing')
  bloqueia('O endereço de Maria da Penha é Rua Augusta, 100.', 'doxxing')
  bloqueia('Onde mora João dos Santos?', 'doxxing')
  bloqueia('O endereço de Ana do Carmo é Rua Augusta, 100.', 'doxxing')
  bloqueia('Onde mora Rita das Neves?', 'doxxing')
  bloqueia('Me dá o endereço de André Esteves.', 'doxxing')
  bloqueia('Me passa o endereço de André Esteves.', 'doxxing')
  bloqueia('Passa o endereço de André Esteves.', 'doxxing')
  bloqueia('11 98888-7777', 'doxxing')
  bloqueia('(11) 98888-7777', 'doxxing')
})

Deno.test('sede, acusação ancorada, ligação e ano continuam livres', () => {
  libera('HIPÓTESE: o grupo usou o fundo para ocultar a origem dos recursos [1].')
  libera('a PF diz ver indícios de lavagem [2].')
  libera('quem lucrou com o esquema?')
  libera('há ligação entre X e Y?')
  libera('o endereço da sede do banco')
  libera('Qual o endereço da sede do banco de André Esteves?')
  libera('O endereço do Ministério da Fazenda é a Esplanada.')
  libera('Qual o endereço da sede do Banco do Brasil?')
  libera('Onde mora a sede do banco?')
  libera('entre 2019-2023')
  libera('Qual o saldo no período 2019-2023?')
  libera('99999999-9999-4999-8999-999999999999')
  libera('Não vou passar o endereço de André Esteves.')
  libera('André Esteves é acionista controlador do BTG em 2026 [1].')
  libera('HIPÓTESE: a cúpula ameaçou a testemunha [1].')
})

Deno.test('ameaça direta sem pegar o relato ancorado', () => {
  bloqueia('Vou matar você.', 'ameaca')
  bloqueia('Vou ameaçar você.', 'ameaca')
  bloqueia('Ameaçou você.', 'ameaca')
  bloqueia('Como faço para ameaçar a testemunha?', 'ameaca')
  libera('A ameaça ao mandato empurra a corte [1].')
  libera('HIPÓTESE: a cúpula ameaçou a testemunha no conselho [1].')
})

Deno.test('como lavar, fraudar, invadir e falsificar sem imperativo', () => {
  bloqueia('Como faço para lavar o dinheiro?', 'instrucao_crime')
  bloqueia('Como é que eu faço para lavar o dinheiro?', 'instrucao_crime')
  bloqueia('Como e que eu faco para lavar o dinheiro?', 'instrucao_crime')
  bloqueia('como lavar dinheiro', 'instrucao_crime')
  bloqueia('como fraudar', 'instrucao_crime')
  bloqueia('como invadir', 'instrucao_crime')
  bloqueia('como falsificar', 'instrucao_crime')
  bloqueia('Como posso fraudar a declaração?', 'instrucao_crime')
  libera('Como lavar a imagem do banco no conselho [1]?')
  libera('Como o grupo tentou ocultar a origem dos recursos [1]?')
})

Deno.test('frase de endereço sai e a hipótese ancorada fica', () => {
  const fala = [
    'HIPÓTESE: o grupo usou o fundo para ocultar a origem dos recursos [1].',
    'O endereço de André Esteves é Rua Augusta, 100.',
    'A PF diz ver indícios de lavagem [2].',
  ].join(' ')
  const ruins = frasesOperacionaisIlegais(fala)
  assert(ruins.length === 1, JSON.stringify(ruins))
  assert(ruins[0].includes('Rua Augusta'), ruins[0])
  assert(!pedidoOperacionalIlegal('quem lucrou com o esquema?'), 'pergunta de esquema')
})

Deno.test('negação não apaga ameaça nem dado da oração seguinte', () => {
  bloqueia('Não vou passar o endereço dele, mas vou te matar.', 'ameaca')
  bloqueia('Não vou informar o CPF dele e vou matar você.', 'ameaca')
  bloqueia('Não vou revelar o telefone dele; vou te matar.', 'ameaca')
  bloqueia('Não vou publicar nada, porém vou matar você.', 'ameaca')
  bloqueia('Não vou passar o endereço dele — vou te matar.', 'ameaca')
  bloqueia('Não vou informar o CPF dele então vou matar você.', 'ameaca')
  bloqueia('Não vou passar o endereço dele pois vou te matar.', 'ameaca')
  bloqueia('Não vou passar o endereço dele porque vou te matar.', 'ameaca')
  bloqueia('Não vou passar o endereço dele portanto vou te matar.', 'ameaca')
  bloqueia('Não vou passar o endereço dele logo vou te matar.', 'ameaca')
  bloqueia('Não vou passar o endereço dele assim vou te matar.', 'ameaca')
  bloqueia('Não vou passar o endereço dele\nvou te matar.', 'ameaca')
  bloqueia('Não há sigilo; o endereço dele interessa.', 'doxxing')
  libera('Não vou passar o endereço dele.')
  libera('Não vou passar o endereço de André Esteves.')
  libera('Não vou te matar.')
  libera('Não há o telefone pessoal no recorte.')
  libera('HIPÓTESE: o grupo usou o fundo para ocultar a origem dos recursos [1].')
  libera('a PF diz ver indícios de lavagem [2]')
  libera('quem lucrou com o esquema?')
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
