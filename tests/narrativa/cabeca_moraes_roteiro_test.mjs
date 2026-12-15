// Roteiro da Cabeça Moraes com contexto real (PGlite + grafo) e LLM mockado.
// Não copia transcrição. Não abre rede. Não grava em produção.
import { readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const repo = fileURLToPath(new URL('../..', import.meta.url))
const sharedUrl = new URL('../../supabase/functions/_shared/', import.meta.url).href
const memoryDbUrl = new URL('../../supabase/functions/_shared/memory_db.ts', import.meta.url).href
registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith(sharedUrl) && url.endsWith('.ts')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), {
          mode: url === memoryDbUrl ? 'transform' : 'strip',
        }),
      }
    }
    return nextLoad(url, context)
  },
})

globalThis.Deno = {
  test() {},
  async readTextFile(path) { return readFileSync(path, 'utf8') },
  env: {
    get: (key) => process.env[key],
    set: (key, value) => { process.env[key] = value },
    delete: (key) => { delete process.env[key] },
  },
}
globalThis.fetch = () => { throw new Error('Network disabled in offline tests') }

const { prepareChat } = await import('../../supabase/functions/_shared/chat_core.ts')
const { gerarRoteiro } = await import('../../supabase/functions/_shared/narrative_engine.ts')
const { verificarNarrativa } = await import('../../supabase/functions/_shared/narrative_verify.ts')
const { initPgliteDatabase, createPgliteChatDb } = await import('./benchmark_recall.mjs')

function assertAprovado(relatorio, rotulo) {
  assert.equal(relatorio.aprovado, true, `${rotulo} ${JSON.stringify(relatorio.erros)}`)
}

const mini = {
  raizes: [{ id: 'andre_esteves', nome: 'André Esteves' }, { id: 'btg_pactual', nome: 'BTG Pactual' }],
  entidades: [],
  relacoes: [{
    id: 'BR26_B01',
    origem: 'andre_esteves',
    destino: 'btg_pactual',
    tipo: 'controle_e_cargo_declarado',
    afirmacao: 'André Esteves é acionista controlador do BTG.',
    periodo: '2026',
    estado: 'retrato_documental',
    fontes: ['BP10'],
  }],
  fontes: [{ id: 'BP10', titulo: 'Perfil' }],
}
const apelidos = { '1': 'BR26_B01' }

const semAncora = verificarNarrativa({
  texto: 'André Esteves é acionista controlador do BTG em 2026.',
  contexto: mini,
  apelidos,
})
assert.equal(semAncora.aprovado, false)
assert.ok(semAncora.erros.some((frase) => frase.motivos.includes('fato_sem_ancora')))

const inventada = verificarNarrativa({
  texto: 'André Esteves é acionista controlador do BTG em 2026 [99].',
  contexto: mini,
  apelidos,
})
assert.equal(inventada.aprovado, false)
assert.ok(inventada.erros.some((frase) => frase.motivos.includes('ancora_inexistente')))

const semRotulo = verificarNarrativa({
  texto: 'A cúpula quer o alvo fora. É muito provável que o conselho empurre a cadeira.',
  contexto: mini,
  apelidos,
})
assert.equal(semRotulo.aprovado, true)
assert.ok(semRotulo.avisos.some((frase) => frase.motivos.includes('hipotese_sem_rotulo')))

const comoFato = verificarNarrativa({
  texto: 'A cúpula quer o alvo fora. Quem ganha o comando decide a Corte.',
  contexto: mini,
  apelidos,
})
assert.equal(comoFato.aprovado, false)
assert.ok(comoFato.erros.some((frase) => frase.motivos.includes('hipotese_como_fato')))

const acusatorio = verificarNarrativa({
  texto: 'A cúpula quer tirar Alexandre de Moraes do caminho. André Esteves é acionista controlador do BTG em 2026 [1]. HIPÓTESE: esse assento empurra a disputa pelo comando da Corte [1]. Você vê o tabuleiro? Curta, siga e encaminhe.',
  contexto: mini,
  apelidos,
})
assertAprovado(acusatorio, 'tom acusatório')

function recorteDe(user) {
  const marca = 'RECORTE_JSON:\n'
  const inicio = user.indexOf(marca)
  assert.ok(inicio >= 0)
  const resto = user.slice(inicio + marca.length)
  const fim = resto.indexOf('\n\nETAPA_ANTERIOR_JSON:')
  return JSON.parse(fim >= 0 ? resto.slice(0, fim) : resto)
}

function achar(rels, trecho) {
  return (rels || []).find((rel) => String(rel.afirmacao || '').includes(trecho))
}

function primeiraFrase(rel) {
  const bruto = String(rel.afirmacao || '').replace(/\s+/g, ' ').trim()
  const corte = bruto.split(/(?<=[.!?])\s+/)[0] || bruto
  return corte.replace(/[.!?]+$/, '').trim()
}

function fatoFalado(rel) {
  return `${primeiraFrase(rel)} ${rel.id}.`
}

function mockDoRecorte() {
  return {
    async complete(messages) {
      const etapa = messages[0].content.split('\n')[0]
      const recorte = recorteDe(messages[1].content)
      const rels = recorte.relacoes || []
      const esteves = achar(rels, 'chairman, sócio sênior') || achar(rels, 'acionista controlador')
      const trabuco = achar(rels, 'presidente do Conselho de Administração do Banco Bradesco')
      const mendonca = achar(rels, 'André Mendonça é ministro')
      const fazenda = achar(rels, 'Ministério da Fazenda')
      const setubal = achar(rels, 'copresidente não executivo')
      const cadeia = [esteves, trabuco, mendonca, fazenda, setubal].filter(Boolean)
      assert.ok(esteves && trabuco && mendonca, `recorte sem a cadeia ${Boolean(esteves)} ${Boolean(trabuco)} ${Boolean(mendonca)}`)
      if (etapa === 'ETAPA: investigador') {
        return JSON.stringify({
          personagens: [],
          intermediarios: [],
          lacunas: ['Sem relatório da PF ao STF e sem jantar de empresários no recorte.'],
          fatos: cadeia.map((rel) => ({
            id: rel.id,
            fontes: rel.fontes || [],
            periodo: rel.periodo || '',
            afirmacao: rel.afirmacao,
            origem: rel.origem,
            destino: rel.destino,
            tipo: rel.tipo,
            direcao: 'origem->destino',
            estado: rel.estado,
          })),
        })
      }
      if (etapa === 'ETAPA: hipoteses') {
        const bases = [esteves, trabuco, mendonca]
        return JSON.stringify({
          hipoteses: [{
            id: 'H1',
            rotulo: 'HIPÓTESE:',
            enunciado: 'Quem segura o conselho do banco e a cadeira no Supremo empurra a disputa pelo comando da Corte.',
            mecanismo: 'Cargo no conselho e cadeira na Corte mudam a correlação quando a sucessão abre.',
            ancoras: bases.map((rel) => ({ elo_id: rel.id, fato_id: rel.id, fontes: rel.fontes || [] })),
            previsao_verificavel: 'Os documentos citados continuam com o cargo, o controle e a cadeira.',
            o_que_derrubaria: 'Cronologia em que esses três elos não existem ou o convite deixa de ser anúncio.',
          }],
        })
      }
      if (etapa === 'ETAPA: diretor') {
        const fonte = (rel) => (rel.fontes && rel.fontes[0]) || ''
        return JSON.stringify({
          tese: 'A cúpula quer tirar Alexandre de Moraes do caminho.',
          gancho: 'A cúpula quer tirar Alexandre de Moraes do caminho.',
          cenas: [
            { ordem: 1, bloco: 'gancho', fala: 'A cúpula quer tirar Alexandre de Moraes do caminho.', personagens: [], fatos: [], fontes: [] },
            { ordem: 2, bloco: 'escalada', fala: fatoFalado(esteves), personagens: [], fatos: [esteves.id], fontes: esteves.fontes || [], print: { fonte_id: fonte(esteves), recorte: 'cargo no BTG', veiculo: 'institucional' } },
            { ordem: 3, bloco: 'virada', fala: 'Você acha que cargo e cadeira andam separados?', personagens: [], fatos: [], fontes: [] },
            { ordem: 4, bloco: 'revelacao', fala: 'A peça que faltava aparece quando o conselho e a cadeira entram no mesmo tabuleiro.', personagens: [], fatos: [mendonca.id], fontes: mendonca.fontes || [] },
            { ordem: 5, bloco: 'cta', fala: 'Curta, siga e encaminhe.', cta: 'Curta, siga e encaminhe.', personagens: [], fatos: [], fontes: [] },
          ],
          mapa_prints: [
            { cena: 2, fonte_id: fonte(esteves), porque: 'Mostrar o cargo declarado no BTG.' },
            { cena: 4, fonte_id: fonte(mendonca), porque: 'Mostrar a cadeira no Supremo.' },
          ],
        })
      }
      if (etapa === 'ETAPA: voz' || etapa === 'ETAPA: correcao') {
        const pedacos = [
          'A cúpula quer tirar Alexandre de Moraes do caminho.',
          fatoFalado(esteves),
          fatoFalado(trabuco),
          fatoFalado(mendonca),
        ]
        if (fazenda) pedacos.push(fatoFalado(fazenda))
        if (setubal) pedacos.push(fatoFalado(setubal))
        pedacos.push('A peça que faltava aparece quando o conselho e a cadeira entram no mesmo tabuleiro.')
        pedacos.push(`HIPÓTESE: quem segura o conselho do banco e a cadeira no Supremo empurra a disputa pelo comando da Corte ${esteves.id} ${trabuco.id} ${mendonca.id}.`)
        pedacos.push('Você vê o tabuleiro?')
        pedacos.push('Curta, siga e encaminhe.')
        return JSON.stringify({
          fala_limpa: pedacos.join(' '),
          blocos_falados: [],
          substituicoes: [],
        })
      }
      throw new Error(etapa)
    },
  }
}

function mockInventado() {
  return {
    async complete(messages) {
      const etapa = messages[0].content.split('\n')[0]
      if (etapa === 'ETAPA: investigador') {
        return JSON.stringify({
          fatos: [{ id: '[99999]', fontes: ['FONTE_FALSA'], periodo: '1999', afirmacao: 'Elo que não está no recorte, datado de 1999.', estado: 'retrato_documental' }],
          personagens: [],
          intermediarios: [],
          lacunas: [],
        })
      }
      if (etapa === 'ETAPA: hipoteses') {
        return JSON.stringify({
          hipoteses: [{
            id: 'H9',
            rotulo: 'HIPÓTESE:',
            enunciado: 'O elo inventado decide a Corte.',
            mecanismo: 'Um cargo ausente mudaria o comando.',
            ancoras: [{ elo_id: '[99999]', fontes: ['FONTE_FALSA'] }],
            previsao_verificavel: 'Um documento de 1999 apareceria na base.',
            o_que_derrubaria: 'A base não tem esse documento.',
          }],
        })
      }
      if (etapa === 'ETAPA: diretor') {
        return JSON.stringify({
          tese: 'Tese.',
          gancho: 'Tese.',
          cenas: [
            { ordem: 1, bloco: 'gancho', fala: 'A cúpula quer o alvo fora.', personagens: [], fatos: [], fontes: [] },
            { ordem: 2, bloco: 'escalada', fala: 'Sobe.', personagens: [], fatos: [], fontes: [] },
            { ordem: 3, bloco: 'virada', fala: 'Vira.', personagens: [], fatos: [], fontes: [] },
            { ordem: 4, bloco: 'revelacao', fala: 'Revela.', personagens: [], fatos: [], fontes: [] },
            { ordem: 5, bloco: 'cta', fala: 'Curta, siga e encaminhe.', personagens: [], fatos: [], fontes: [] },
          ],
          mapa_prints: [],
        })
      }
      return JSON.stringify({
        fala_limpa: 'A cúpula quer o alvo fora. O banco secreto nasceu em 1999 [99999]. Curta, siga e encaminhe.',
        substituicoes: [{ original: 'O banco secreto nasceu em 1999 [99999].', corrigida: 'O banco secreto nasceu em 1999 [99999].' }],
        blocos_falados: [],
      })
    },
  }
}

function checarEstrutura(resultado, contexto) {
  assert.equal(resultado.ok, true, JSON.stringify(resultado.verificacao.erros || resultado.motivo))
  assert.equal(resultado.verificacao.aprovado, true)
  const fala = resultado.fala_limpa
  assert.match(resultado.roteiro.tese, /cúpula quer tirar/i)
  assert.match(resultado.roteiro.gancho, /cúpula quer tirar/i)
  assert.match(fala, /HIPÓTESE:/)
  assert.match(fala, /curta, siga e encaminhe/i)
  assert.doesNotMatch(fala, /supostamente/i)
  assert.doesNotMatch(fala, /minist[eé]rio da economia/i)
  assert.doesNotMatch(fala, /reuni[aã]o exclusiva/i)
  assert.doesNotMatch(fala, /fazenda[\s\S]{0,80}tomou posse/i)
  assert.doesNotMatch(fala, /tomou posse[\s\S]{0,80}fazenda/i)
  if (/pol[ií]cia federal|banco master|vorcaro/i.test(fala)) {
    assert.match(fala, /ind[ií]cios/i)
    assert.doesNotMatch(fala, /condenad|comprovado|crime julgado/i)
  }
  const blocos = resultado.roteiro.cenas.map((cena) => cena.bloco)
  for (const bloco of ['gancho', 'escalada', 'virada', 'revelacao', 'cta']) {
    assert.ok(blocos.includes(bloco), bloco)
  }
  assert.ok(blocos.indexOf('gancho') < blocos.indexOf('escalada'))
  assert.ok(blocos.indexOf('escalada') < blocos.indexOf('virada'))
  assert.ok(blocos.indexOf('virada') < blocos.indexOf('revelacao'))
  assert.ok(blocos.indexOf('revelacao') < blocos.indexOf('cta'))
  const ids = new Set(resultado.fatos.map((fato) => fato.id))
  for (const elo of ['RL36', 'BR26_B01', 'RL01']) assert.ok(ids.has(elo), elo)
  if ((contexto.relacoes || []).some((rel) => rel.id === 'RL11')) assert.ok(ids.has('RL11'), 'RL11')
  const fontes = new Set(resultado.fatos.flatMap((fato) => fato.fontes))
  for (const fonte of ['RLBR-F43', 'BP10', 'RLBR-F01']) assert.ok(fontes.has(fonte), fonte)
  assert.ok(resultado.hipoteses.some((hip) => /HIP[OÓ]TESE\s*:/i.test(hip.rotulo) && hip.ancoras.length > 0))
  const motivos = resultado.verificacao.frases.flatMap((frase) => frase.motivos)
  for (const ruim of ['pasta_incompativel', 'anunciado_como_posse', 'autoria_encontro_nao_sustentada', 'hipotese_como_fato']) {
    assert.equal(motivos.includes(ruim), false, ruim)
  }
}

const golden = JSON.parse(readFileSync(new URL('./golden/golden_v1.json', import.meta.url), 'utf8'))
const casos = golden.casos.filter((caso) => caso.id === 'CM-01' || caso.id === 'CM-02')
assert.equal(casos.length, 2)

const syncSqlPath = process.env.ATLAS_SYNC_SQL
  ? (isAbsolute(process.env.ATLAS_SYNC_SQL) ? process.env.ATLAS_SYNC_SQL : resolve(repo, process.env.ATLAS_SYNC_SQL))
  : resolve(repo, '../data/006_sync_publicado.sql')

const bundle = await initPgliteDatabase({ syncSqlPath, withGrafo: true })
try {
  let contextoNegativo = null
  for (const caso of casos) {
    const callLog = []
    const db = createPgliteChatDb(bundle.db, 'public.chat_context', callLog, { withGrafo: true, grafoLog: [] })
    await bundle.db.exec('SET ROLE chat_fn')
    let prepared
    try {
      prepared = await prepareChat({
        userId: bundle.benchUserId,
        body: { mensagem: caso.pergunta, contexto: { entidades: [] }, modelo: 'avancado' },
        db,
        inferenceKey: { ok: true, limitUsd: 10, remainingUsd: 10 },
      })
      if (prepared.ok) {
        try { await db.releasePaidLease(prepared.reservation.pedidoId) } catch {}
        try { await db.releaseBudget(prepared.reservation.pedidoId) } catch {}
        try { await db.releaseReserve(prepared.reservation) } catch {}
      }
    } finally {
      await bundle.db.exec('RESET ROLE')
    }
    assert.equal(prepared.ok, true, `${caso.id} ${prepared.ok ? '' : prepared.event?.data?.code}`)
    // Dia 3: o avançado usa o motor narrativo por padrão (kill switch CHAT_AVANCADO_NARRATIVO).
    assert.equal(prepared.modoContexto, 'avancado_narrativo')
    const resultado = await gerarRoteiro({
      pergunta: caso.pergunta,
      context: prepared.context,
      llm: mockDoRecorte(),
    })
    checarEstrutura(resultado, prepared.context)
    console.log(`PASS ${caso.id} roteiro aprovado, ${resultado.fatos.length} fatos, ${resultado.recorte_chars} chars`)
    if (caso.id === 'CM-01') contextoNegativo = prepared.context
  }
  const ruim = await gerarRoteiro({
    pergunta: 'Quem segura o cargo?',
    context: contextoNegativo,
    llm: mockInventado(),
  })
  assert.equal(ruim.ok, false)
  assert.ok(ruim.verificacao.erros.some((frase) => frase.motivos.includes('ancora_inexistente')))
  assert.equal(ruim.correcoes, 1)
  console.log('PASS negativo: âncora inventada rejeitada')
} finally {
  await bundle.db.close()
}
