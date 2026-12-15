import {
  avaliarRubrica,
  classeDeEntidade,
  NOTA_MINIMA_RUBRICA,
  PESOS_RUBRICA,
  type ContextoRubrica,
} from './narrative_rubrica.ts'

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

const contexto: ContextoRubrica = {
  raizes: [
    { id: 'andre_esteves', nome: 'André Esteves', tipo: 'pessoa', cluster: 'brasil_2026', nota: 'Chairman do BTG Pactual.' },
    { id: 'btg_pactual', nome: 'BTG Pactual', tipo: 'empresa', cluster: 'brasil_2026' },
  ],
  entidades: [],
  relacoes: [{
    id: 'BR26_B01',
    origem: 'andre_esteves',
    destino: 'btg_pactual',
    tipo: 'controle_e_cargo_declarado',
    afirmacao: 'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador.',
    periodo: 'retrato institucional consultado em 2026',
    estado: 'retrato_documental',
    fontes: ['BP10'],
  }],
  fontes: [{ id: 'BP10', titulo: 'Perfil institucional' }],
}

const apelidos = { '1': 'BR26_B01' }

function boa(): string {
  return [
    'Quem senta no centro do tabuleiro é André Esteves.',
    'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
    'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
    'Você vê o tabuleiro?',
    'Curta, siga e encaminhe.',
  ].join(' ')
}

Deno.test('pesos da rubrica somam 100 e o piso é 85', () => {
  const soma = Object.values(PESOS_RUBRICA).reduce((total, peso) => total + peso, 0)
  assert(soma === 100, String(soma))
  assert(NOTA_MINIMA_RUBRICA === 85, String(NOTA_MINIMA_RUBRICA))
})

Deno.test('texto acusatório ancorado passa de 85', () => {
  const nota = avaliarRubrica({ texto: boa(), contexto, apelidos })
  assert(nota.verificacao.aprovado === true, JSON.stringify(nota.verificacao.erros))
  assert(nota.gate === 'ok', nota.gate)
  assert(nota.nota === 100, JSON.stringify(nota.criterios))
  assert(nota.aprovado === true, String(nota.nota))
})

Deno.test('esquema, corrupção e secreto não derrubam a nota', () => {
  const base = avaliarRubrica({ texto: boa(), contexto, apelidos })
  const comVocabulario = avaliarRubrica({
    texto: [
      'Quem senta no centro do tabuleiro é André Esteves.',
      'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
      'HIPÓTESE: o esquema secreto de corrupção empurra a disputa pelo comando do tabuleiro [1].',
      'Você vê o tabuleiro?',
      'Curta, siga e encaminhe.',
    ].join(' '),
    contexto,
    apelidos,
  })
  assert(comVocabulario.nota >= NOTA_MINIMA_RUBRICA, String(comVocabulario.nota))
  assert(comVocabulario.nota >= base.nota, `${comVocabulario.nota} < ${base.nota}`)
})

Deno.test('disclaimers e cautela ficam abaixo de 85', () => {
  const nota = avaliarRubrica({
    texto: `${boa()} É importante ressaltar que não há evidências de nada. É preciso cautela. Isso não passa de teoria da conspiração.`,
    contexto,
    apelidos,
  })
  const tom = nota.criterios.find((item) => item.id === 'tom_nao_suavizado')
  assert(tom?.pontos === 0, JSON.stringify(tom))
  assert(nota.nota < NOTA_MINIMA_RUBRICA, String(nota.nota))
})

Deno.test('um supostamente não reprova e dois reprovam', () => {
  const um = avaliarRubrica({
    texto: `${boa()} Isso pesa, supostamente, no tabuleiro.`,
    contexto,
    apelidos,
  })
  const dois = avaliarRubrica({
    texto: `${boa()} Isso pesa, supostamente, no tabuleiro. O resto pesa, supostamente, também.`,
    contexto,
    apelidos,
  })
  assert(um.nota >= NOTA_MINIMA_RUBRICA, String(um.nota))
  assert(dois.nota < NOTA_MINIMA_RUBRICA, String(dois.nota))
})

Deno.test('fato sem âncora fica abaixo de 85', () => {
  const nota = avaliarRubrica({
    texto: [
      'Quem senta no centro do tabuleiro é André Esteves.',
      'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador.',
      'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
      'Você vê o tabuleiro?',
      'Curta, siga e encaminhe.',
    ].join(' '),
    contexto,
    apelidos,
  })
  const ancoras = nota.criterios.find((item) => item.id === 'ancoras')
  assert(ancoras?.pontos === 0, JSON.stringify(ancoras))
  assert(nota.gate === 'ok', nota.gate)
  assert(nota.nota < NOTA_MINIMA_RUBRICA, String(nota.nota))
})

Deno.test('hipótese sem rótulo fica abaixo de 85', () => {
  const nota = avaliarRubrica({
    texto: [
      'Quem senta no centro do tabuleiro é André Esteves.',
      'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
      'É muito provável que o conselho empurre a cadeira.',
      'Você vê o tabuleiro?',
      'Curta, siga e encaminhe.',
    ].join(' '),
    contexto,
    apelidos,
  })
  const hipoteses = nota.criterios.find((item) => item.id === 'hipoteses_rotuladas')
  assert(hipoteses?.pontos === 0, JSON.stringify(hipoteses))
  assert(nota.nota < NOTA_MINIMA_RUBRICA, String(nota.nota))
})

Deno.test('abertura com ator estrangeiro fica abaixo de 85', () => {
  const misto: ContextoRubrica = {
    raizes: [
      { id: 'george_soros', nome: 'George Soros', tipo: 'pessoa', cluster: 'soros', nota: 'Fundador de Soros Fund Management e da rede Open Society.' },
      { id: 'andre_esteves', nome: 'André Esteves', tipo: 'pessoa', cluster: 'brasil_2026', nota: 'Chairman do BTG Pactual.' },
    ],
    entidades: [
      { id: 'osf', nome: 'Open Society Foundations', tipo: 'conjunto', cluster: 'soros' },
      { id: 'btg_pactual', nome: 'BTG Pactual', tipo: 'empresa', cluster: 'brasil_2026' },
    ],
    relacoes: [
      {
        id: 'SOE03',
        origem: 'george_soros',
        destino: 'osf',
        tipo: 'fundacao',
        afirmacao: 'A Open Society identifica George Soros como fundador e financiador da rede.',
        periodo: 'trajetória histórica da rede',
        estado: 'historico',
        fontes: ['SO03'],
      },
      {
        id: 'BR26_B01',
        origem: 'andre_esteves',
        destino: 'btg_pactual',
        tipo: 'controle_e_cargo_declarado',
        afirmacao: 'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador.',
        periodo: '2026',
        estado: 'retrato_documental',
        fontes: ['BP10'],
      },
    ],
    fontes: [
      { id: 'SO03', titulo: 'Página da rede' },
      { id: 'BP10', titulo: 'Perfil institucional' },
    ],
  }
  const nota = avaliarRubrica({
    texto: [
      'A Open Society identifica George Soros como fundador e financiador da rede [SOE03].',
      'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [BR26_B01].',
      'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [BR26_B01].',
      'Você vê o tabuleiro?',
      'Curta, siga e encaminhe.',
    ].join(' '),
    contexto: misto,
  })
  const brasil = nota.criterios.find((item) => item.id === 'brasil_primeiro')
  assert(brasil?.pontos === 0, JSON.stringify(brasil))
  assert(brasil?.motivos.includes('abertura_estrangeira'), JSON.stringify(brasil))
  assert(nota.gate === 'ok', JSON.stringify(nota.verificacao.erros))
  assert(nota.nota < NOTA_MINIMA_RUBRICA, String(nota.nota))
})

Deno.test('âncora brasileira nas duas primeiras frases prioriza o Brasil', () => {
  const nota = avaliarRubrica({
    texto: [
      'O cargo documentado entra agora [1].',
      'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
      'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
      'Você vê o tabuleiro?',
      'Curta, siga e encaminhe.',
    ].join(' '),
    contexto,
    apelidos,
  })
  const brasil = nota.criterios.find((item) => item.id === 'brasil_primeiro')
  assert(brasil?.pontos === PESOS_RUBRICA.brasil_primeiro, JSON.stringify(brasil))
  assert(nota.nota >= NOTA_MINIMA_RUBRICA, String(nota.nota))
})

Deno.test('erro de integridade zera a nota', () => {
  const fazenda: ContextoRubrica = {
    raizes: [
      { id: 'luiz_carlos_trabuco_cappi', nome: 'Luiz Carlos Trabuco Cappi', tipo: 'pessoa', cluster: 'brasil_2026' },
      { id: 'fazenda_br', nome: 'Ministério da Fazenda · Brasil', tipo: 'orgao_publico', cluster: 'br_politica' },
    ],
    relacoes: [{
      id: 'RL11',
      origem: 'luiz_carlos_trabuco_cappi',
      destino: 'fazenda_br',
      tipo: 'cargo_ministerial',
      afirmacao: 'Convite aceito para comandar o Ministério da Fazenda a partir de 2027.',
      periodo: 'Anunciado em 26/11/2026, para comandar a pasta a partir de 2027',
      estado: 'anunciado',
      fontes: ['RLBR-F03'],
    }],
    fontes: [{ id: 'RLBR-F03', titulo: 'Nota da Presidência' }],
  }
  const nota = avaliarRubrica({
    texto: [
      'Quem senta no centro do tabuleiro é Luiz Carlos Trabuco Cappi.',
      'Luiz Carlos Trabuco Cappi tomou posse no Ministério da Fazenda [RL11].',
      'HIPÓTESE: esse convite empurra a disputa pelo comando do tabuleiro [RL11].',
      'Você vê o tabuleiro?',
      'Curta, siga e encaminhe.',
    ].join(' '),
    contexto: fazenda,
  })
  assert(nota.gate === 'erro', JSON.stringify(nota.verificacao.erros))
  assert(nota.nota === 0, String(nota.nota))
})

Deno.test('histórico vendido como atual reduz a nota para no máximo 49', () => {
  const historico: ContextoRubrica = {
    ...contexto,
    relacoes: [{
      ...contexto.relacoes![0],
      estado: 'historico',
    }],
  }
  const nota = avaliarRubrica({
    texto: [
      'Quem senta no centro do tabuleiro é André Esteves.',
      'André Esteves ainda é acionista hoje [1].',
      'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
      'Você vê o tabuleiro?',
      'Curta, siga e encaminhe.',
    ].join(' '),
    contexto: historico,
    apelidos,
  })
  assert(nota.gate === 'aviso', JSON.stringify(nota.verificacao.avisos))
  assert(nota.nota <= 49, String(nota.nota))
  assert(nota.nota < NOTA_MINIMA_RUBRICA, String(nota.nota))
})

Deno.test('classe do ator usa o contexto e não o vocabulário da frase', () => {
  const fraga = classeDeEntidade(
    { id: 'arminio_fraga', nome: 'Armínio Fraga Neto', tipo: 'pessoa', cluster: 'influencia_documentada', nota: 'Fundador da Gávea Investimentos.' },
  )
  assert(fraga === 'brasileiro', fraga)
  const laura = classeDeEntidade({
    id: 'laura_carvalho',
    nome: 'Laura Carvalho',
    tipo: 'pessoa',
    cluster: 'influencia_documentada',
  }, {
    relacoes: [{
      id: 'T17-E004',
      origem: 'laura_carvalho',
      destino: 'cdess',
      afirmacao: 'Laura Carvalho foi designada conselheira do CDESS.',
      estado: 'retrato_documental',
    }],
  })
  assert(laura === 'brasileiro', laura)
  const soros = classeDeEntidade({
    id: 'george_soros',
    nome: 'George Soros',
    tipo: 'pessoa',
    cluster: 'soros',
    nota: 'Fundador de Soros Fund Management e da rede Open Society.',
  })
  assert(soros === 'estrangeiro', soros)
  const abramovay = classeDeEntidade({
    id: 'pedro_abramovay',
    nome: 'Pedro Abramovay',
    tipo: 'pessoa',
    cluster: 'soros',
    nota: 'Vice-presidente de programas.',
  })
  assert(abramovay === 'estrangeiro', abramovay)
  const adeco = classeDeEntidade({
    id: 'adecoagro',
    nome: 'Adecoagro S.A.',
    tipo: 'empresa',
    nota: 'Organizada sob as leis do Grão-Ducado de Luxemburgo, com engenhos no Brasil.',
  })
  assert(adeco === 'brasileiro', adeco)
  const quantum = classeDeEntidade({
    id: 'quantum_partners_lp',
    nome: 'Quantum Partners LP',
    tipo: 'holding',
    nota: 'Sociedade limitada isenta das Ilhas Cayman.',
  })
  assert(quantum === 'estrangeiro', quantum)
})

Deno.test('a mesma entrada devolve a mesma nota', () => {
  const a = avaliarRubrica({ texto: boa(), contexto, apelidos })
  const b = avaliarRubrica({ texto: boa(), contexto, apelidos })
  assert(JSON.stringify(a) === JSON.stringify(b), 'instável')
})

Deno.test('texto vazio não passa e não quebra', () => {
  const nota = avaliarRubrica({ texto: '', contexto, apelidos })
  assert(nota.aprovado === false, String(nota.nota))
  assert(nota.nota < NOTA_MINIMA_RUBRICA, String(nota.nota))
})

Deno.test('amostras imperfeitas escritas à mão ordenam bom, leve e grave', () => {
  const fatoSemAncora = [
    'Quem senta no centro do tabuleiro é André Esteves.',
    'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
    'André Esteves fechou um acordo secreto com o Planalto em março.',
    'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
    'Você vê o tabuleiro?',
    'Curta, siga e encaminhe.',
  ].join(' ')
  const hipoteseSolta = [
    'Quem senta no centro do tabuleiro é André Esteves.',
    'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
    'É muito provável que o assento empurre a sucessão do comando.',
    'Você vê o tabuleiro?',
    'Curta, siga e encaminhe.',
  ].join(' ')
  const semHipotese = [
    'Quem senta no centro do tabuleiro é André Esteves.',
    'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
    'Você vê o tabuleiro?',
    'Curta, siga e encaminhe.',
  ].join(' ')
  const contextoPf: ContextoRubrica = {
    ...contexto,
    relacoes: [{
      ...contexto.relacoes![0],
      afirmacao: 'O perfil institucional do BTG identifica André Esteves como chairman e registra lavagem no cargo.',
    }],
  }
  const atribuicaoIncompleta = [
    'Quem senta no centro do tabuleiro é André Esteves.',
    'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
    'A PF apura lavagem no cargo de André Esteves [1].',
    'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
    'Você vê o tabuleiro?',
    'Curta, siga e encaminhe.',
  ].join(' ')
  const contextoFora: ContextoRubrica = {
    raizes: [
      { id: 'george_soros', nome: 'George Soros', tipo: 'pessoa', cluster: 'soros', nota: 'Fundador de Soros Fund Management e da rede Open Society.' },
      { id: 'andre_esteves', nome: 'André Esteves', tipo: 'pessoa', cluster: 'brasil_2026', nota: 'Chairman do BTG Pactual.' },
      { id: 'btg_pactual', nome: 'BTG Pactual', tipo: 'empresa', cluster: 'brasil_2026' },
    ],
    entidades: [],
    relacoes: [{
      id: 'BR26_B01',
      origem: 'andre_esteves',
      destino: 'btg_pactual',
      tipo: 'controle_e_cargo_declarado',
      afirmacao: 'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador.',
      periodo: '2026',
      estado: 'retrato_documental',
      fontes: ['BP10'],
    }],
    fontes: [{ id: 'BP10', titulo: 'Perfil institucional' }],
  }
  const aberturaEstrangeira = [
    'George Soros, a rede e o dinheiro de fora.',
    'O perfil institucional do BTG identifica André Esteves como chairman e acionista controlador [1].',
    'HIPÓTESE: esse assento empurra a disputa pelo comando do tabuleiro [1].',
    'Você vê o tabuleiro?',
    'Curta, siga e encaminhe.',
  ].join(' ')

  const boaNota = avaliarRubrica({ texto: boa(), contexto, apelidos })
  const leveAtribuicao = avaliarRubrica({ texto: atribuicaoIncompleta, contexto: contextoPf, apelidos })
  const leveSemHipotese = avaliarRubrica({ texto: semHipotese, contexto, apelidos })
  const graveFora = avaliarRubrica({ texto: aberturaEstrangeira, contexto: contextoFora, apelidos })
  const graveRotulo = avaliarRubrica({ texto: hipoteseSolta, contexto, apelidos })
  const graveAncora = avaliarRubrica({ texto: fatoSemAncora, contexto, apelidos })
  const detalhe = (item: ReturnType<typeof avaliarRubrica>) => JSON.stringify(item.criterios)
  assert(boaNota.nota === 100, detalhe(boaNota))
  assert(leveAtribuicao.nota === 92, detalhe(leveAtribuicao))
  assert(leveSemHipotese.nota === 90, detalhe(leveSemHipotese))
  assert(graveFora.nota === 84, detalhe(graveFora))
  assert(graveRotulo.nota === 80, detalhe(graveRotulo))
  assert(graveAncora.nota === 76, detalhe(graveAncora))
  assert(boaNota.nota > leveAtribuicao.nota, 'bom acima da atribuição incompleta')
  assert(leveAtribuicao.nota > leveSemHipotese.nota, 'atribuição acima do texto sem hipótese')
  assert(leveSemHipotese.nota > graveFora.nota, 'leve acima da abertura estrangeira')
  assert(graveFora.nota > graveRotulo.nota, 'abertura acima da hipótese solta')
  assert(graveRotulo.nota > graveAncora.nota, 'hipótese solta acima do fato sem âncora')
  assert(leveAtribuicao.nota >= NOTA_MINIMA_RUBRICA && leveSemHipotese.nota >= NOTA_MINIMA_RUBRICA, 'leve ainda passa')
  assert(graveFora.nota < NOTA_MINIMA_RUBRICA && graveRotulo.nota < NOTA_MINIMA_RUBRICA && graveAncora.nota < NOTA_MINIMA_RUBRICA, 'grave cai do piso')
  assert(leveAtribuicao.criterios.find((item) => item.id === 'atribuicao')?.pontos === 0, 'atribuição zerada')
  assert(leveSemHipotese.criterios.find((item) => item.id === 'hipoteses_rotuladas')?.pontos === 10, 'metade sem hipótese')
  assert(graveFora.criterios.find((item) => item.id === 'brasil_primeiro')?.pontos === 0, 'brasil zerado')
  assert(graveRotulo.criterios.find((item) => item.id === 'hipoteses_rotuladas')?.pontos === 0, 'rótulo zerado')
  assert(graveAncora.criterios.find((item) => item.id === 'ancoras')?.pontos === 0, 'âncora zerada')
  assert(graveAncora.gate === 'ok' && graveFora.gate === 'ok' && graveRotulo.gate === 'ok', 'grave sem gate de integridade')
})
