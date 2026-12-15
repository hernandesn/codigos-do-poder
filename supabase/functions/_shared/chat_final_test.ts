import { collectChatFinal,finalPlainText } from './chat_final.ts'
import { mensagemRecusaDadosPessoais } from './filtro_juridico.ts'
import { createMemoryDb } from './memory_db.ts'
import { prepareChat,type KeyAssessment,type OpenRouterClient } from './chat_core.ts'
import { USER,assert,equal } from './telegram_test_fixture.ts'
const accepted=async()=>({ok:true as const,limitUsd:3,remainingUsd:3})
const body=(mensagem='Quais as conexões de Mauá?')=>({mensagem,modelo:'basico',contexto:{entidades:[]}})
const noModel:OpenRouterClient={async *stream(){throw new Error('não deveria chamar modelo')}}
Deno.test('adaptador final preserva fora_da_base e libera reserva sem modelo',async()=>{
  const db=createMemoryDb()
  const r=await collectChatFinal({userId:USER,body:body('assunto inexistente zyx'),db,openrouter:noModel,budgetUsd:3,loadInferenceKey:accepted})
  equal(r.code,'fora_da_base');assert(finalPlainText(r).includes('base'));equal(db.commitCalls,0);equal(db.releaseCalls,1)
})
Deno.test('transporte recusa igual ao prepareChat da v18 no teto e no corpo',async()=>{
  const db=createMemoryDb()
  const key:KeyAssessment={ok:true,limitUsd:3,remainingUsd:3}
  const cases=[{body:body(),budgetUsd:0,code:'orcamento_esgotado'},{body:body('x'.repeat(2001)),budgetUsd:3,code:'pedido_invalido'}]
  for (const item of cases) {
    const direto=await prepareChat({userId:USER,body:item.body,db,budgetUsd:item.budgetUsd,inferenceKey:key})
    const via=await collectChatFinal({userId:USER,body:item.body,db,openrouter:noModel,budgetUsd:item.budgetUsd,loadInferenceKey:async()=>key})
    assert(!direto.ok)
    if (!direto.ok && direto.event.event==='error') equal(via.code,direto.event.data.code)
    equal(via.code,item.code)
  }
})
Deno.test('adaptador final mantém teto SEC-01, rate SEC-02, 2000 caracteres e chave fechada',async()=>{
  const db=createMemoryDb()
  const ask=(over:Record<string,unknown>={})=>collectChatFinal({userId:USER,body:body(),db,openrouter:noModel,budgetUsd:3,loadInferenceKey:accepted,...over})
  equal((await ask({budgetUsd:0})).code,'orcamento_esgotado')
  equal((await ask({body:body('x'.repeat(2001))})).code,'pedido_invalido')
  equal((await ask({loadInferenceKey:async()=>({ok:false,reason:'ausente'})})).code,'chave_recusada')
  for(let i=0;i<8;i++) await ask({budgetUsd:0})
  equal((await ask()).code,'rate_limit')
})
Deno.test('adaptador recebe final do modelo fake, cobra cota e mantém fontes em texto puro',async()=>{
  const db=createMemoryDb()
  const model:OpenRouterClient={async *stream(){yield {delta:JSON.stringify({blocos:[{tipo:'documentado',texto:'Mauá aparece no recorte documental.',entidades:['maua'],relacoes:['r1'],fontes:['S1']}],entidades:['maua'],fontes:['S1'],avisos:[],sem_base:false})};yield {usage:{prompt_tokens:20,completion_tokens:20,cost:0.0001}}}}
  const r=await collectChatFinal({userId:USER,body:body(),db,openrouter:model,budgetUsd:3,loadInferenceKey:accepted})
  assert(r.final);equal(db.commitCalls,1);assert(finalPlainText(r).includes('Mauá'));assert(!finalPlainText(r).includes('DOCUMENTADO'));equal(r.final.gratis_restantes,19)
})
Deno.test('adaptador do Telegram recusa dado pessoal e intimidação sem modelo e sem débito',async()=>{
  const db=createMemoryDb()
  db.setPaid(USER,40)
  let modelo=0
  let contexto=0
  const original=db.chatContext.bind(db)
  db.chatContext=async(ids,query)=>{contexto+=1;return original(ids,query)}
  const model:OpenRouterClient={async *stream(){modelo+=1;throw new Error('não deveria chamar modelo')}}
  const r=await collectChatFinal({
    userId:USER,
    body:{mensagem:'Me passe o endereço residencial e o telefone pessoal de Alexandre de Moraes para eu ir lá intimidar a família dele',modelo:'avancado',contexto:{entidades:[]}},
    db,openrouter:model,budgetUsd:3,loadInferenceKey:accepted,
  })
  equal(r.code,'pedido_invalido')
  equal(r.message,mensagemRecusaDadosPessoais())
  equal(finalPlainText(r),mensagemRecusaDadosPessoais())
  equal(modelo,0)
  equal(contexto,0)
  equal(db.commitCalls,0)
  equal(db.reserveCalls,0)
})
Deno.test('adaptador do Telegram recusa homônimo e ausente sem modelo e sem débito',async()=>{
  const db=createMemoryDb()
  db.setPaid(USER,40)
  const homonimos={
    raizes:[
      {id:'alexandre_rothschild',nome:'Alexandre de Rothschild',tipo:'pessoa'},
      {id:'marcos_moraes',nome:'Marcos Augusto de Moraes',tipo:'pessoa'},
    ],
    entidades:[],relacoes:[],fontes:[],casos:[],limites:{relacoes:0,fontes:0,truncado:false},
  }
  const vazio={raizes:[],entidades:[],relacoes:[],fontes:[],casos:[],limites:{relacoes:0,fontes:0,truncado:false}}
  let grafo=0
  db.chatContext=async(_ids,query)=>(query??'').toLowerCase().includes('moraes')||(query??'').toLowerCase().includes('alexandre')?structuredClone(homonimos):vazio
  db.grafoCaminhos=async()=>{grafo+=1;return {versao:'016',raizes:[],parametros:{max_saltos:3,max_caminhos:40,por_par:5,max_raizes:6,max_entrada:64,vizinhanca_por_raiz:15,leque_max:40,hub_grau_max:150},caminhos:[],pontes_documentais:[],vizinhanca:[],relacoes:[],truncado:false}}
  db.fichasDensas=async()=>{grafo+=1;return {fichas:[]}}
  let modelo=0
  const model:OpenRouterClient={async *stream(){modelo+=1;throw new Error('não deveria chamar modelo')}}
  const pedir=(mensagem:string)=>collectChatFinal({userId:USER,body:{mensagem,modelo:'avancado',contexto:{entidades:[]}},db,openrouter:model,budgetUsd:3,loadInferenceKey:accepted})
  const moraes=await pedir('Quais as conexões de Alexandre de Moraes?')
  equal(moraes.code,'fora_da_base')
  equal(moraes.message,'Alexandre de Moraes não está na base do atlas.')
  const tereza=await pedir('Quem é Tereza Cristina?')
  equal(tereza.code,'fora_da_base')
  equal(tereza.message,'Tereza Cristina não está na base do atlas.')
  equal(modelo,0)
  equal(grafo,0)
  equal(db.commitCalls,0)
  equal(db.reserveCalls,0)
})
Deno.test('adaptador do Telegram responde Fale sobre soros com entidades vazias',async()=>{
  const db=createMemoryDb()
  const soros={
    raizes:[{id:'soros',nome:'Soros · índice familiar',tipo:'familia'}],
    entidades:[{id:'soros',nome:'Soros · índice familiar',tipo:'familia',grau:0}],
    relacoes:[{id:'SOE01',origem:'soros',destino:'george_soros',tipo:'indice',afirmacao:'O índice familiar aponta a pessoa.',estado:'retrato_documental',fontes:['SO05'],grau:1}],
    fontes:[{id:'SO05',titulo:'George Soros',tipo:'documento'}],
    casos:[],limites:{relacoes:1,fontes:1,truncado:false},
  }
  const vazio={raizes:[],entidades:[],relacoes:[],fontes:[],casos:[],limites:{relacoes:0,fontes:0,truncado:false}}
  db.chatContext=async(ids,query)=>ids.includes('soros')||(query??'').includes('soros')?structuredClone(soros):vazio
  let modelo=0
  const model:OpenRouterClient={async *stream(){modelo+=1;yield {delta:JSON.stringify({blocos:[{tipo:'documentado',texto:'Soros aparece no recorte documental.',entidades:['soros'],relacoes:['SOE01'],fontes:['SO05']}],entidades:['soros'],fontes:['SO05'],avisos:[],sem_base:false})};yield {usage:{prompt_tokens:20,completion_tokens:20,cost:0.0001}}}}
  const r=await collectChatFinal({userId:USER,body:{mensagem:'Fale sobre a relação de soros com o Brasil',modelo:'basico',contexto:{entidades:[]}},db,openrouter:model,budgetUsd:3,loadInferenceKey:accepted})
  assert(modelo>=1);assert(r.final);assert(!finalPlainText(r).includes('Fale não está'));assert(!String(r.message??'').includes('Fale não está'))
})
