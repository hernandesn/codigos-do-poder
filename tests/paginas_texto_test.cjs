'use strict';
// Páginas /metodo/ e /privacidade/: contrato da capa, números da base e o que o código faz.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { describe, test, before, after } = require('node:test');
const { mergeParts } = require('./dados_site.cjs');
const { arquivoDoSite, caminhoPublico } = require('./site_files.cjs');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const capa = read('index.html');
const metodo = read('metodo/index.html');
const priv = read('privacidade/index.html');
const PAGINAS = [
  ['metodo/index.html', metodo],
  ['privacidade/index.html', priv],
];

const CSP = 'default-src \'self\'; img-src \'self\' data:; style-src \'self\'; font-src \'self\'; script-src \'self\'; object-src \'none\'; base-uri \'none\'; form-action \'self\'';
const FAVICON = [
  ['icon', '/favicon.ico'],
  ['icon', '/favicon.svg'],
  ['icon', '/favicon-32.png'],
  ['icon', '/favicon-16.png'],
  ['apple-touch-icon', '/apple-touch-icon.png'],
  ['manifest', '/site.webmanifest'],
];
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const TELEFONE_BR = /(?:\+55[\s-]?)?(?:\(?\d{2}\)?[\s-]?)(?:9?\d{4})-\d{4}|(?<!\d)\d{10,11}(?!\d)/;
const CNPJ = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/;
const RODAPE_TEXTO = '<nav aria-label="Rodapé"><a href="/#exemplos">Exemplos</a><a href="/metodo/">Método</a><a href="/privacidade/">Privacidade</a></nav>';
const ANALYTICS = [
  'googletagmanager',
  'google-analytics',
  'googleadservices',
  'gtag(',
  'plausible',
  'umami',
  'hotjar',
  'mixpanel',
  'segment.com',
  'segment.io',
  'facebook.net',
  'doubleclick',
  'cloudflareinsights',
  'mc.yandex',
  'matomo',
  'clarity.ms',
];

function vazio(v) {
  return v == null || (typeof v === 'string' && v.trim() === '');
}

function cspDe(html) {
  const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/);
  assert.ok(m, 'CSP');
  return m[1];
}

function atributos(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map(m => [m[1].toLowerCase(), m[2]]));
}

function arquivoDeHref(href) {
  const url = new URL(href, 'http://site.local');
  const file = arquivoDoSite(root, url.pathname);
  assert.ok(file && fs.existsSync(file), href);
  if (url.hash && url.hash !== '#') {
    const id = decodeURIComponent(url.hash.slice(1));
    assert.match(fs.readFileSync(file, 'utf8'), new RegExp(`\\bid="${id}"`), href);
  }
  return file;
}

function textoVisivel(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

function contrato(nome, html) {
  assert.equal(cspDe(html), cspDe(capa), nome);
  assert.equal(cspDe(html), CSP, nome);
  assert.equal(/<script\b/i.test(html), false, nome);
  assert.equal(/<style\b/i.test(html), false, nome);
  assert.equal(/\sstyle\s*=/i.test(html), false, nome);
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, nome);
  const visivel = textoVisivel(html);
  assert.equal(visivel.includes('['), false, nome);
  assert.equal(visivel.includes(']'), false, nome);
  assert.equal(visivel.toLowerCase().includes('aguardando'), false, nome);
  assert.equal(html.includes('href="#"'), false, nome);
  assert.equal(/mailto:/i.test(html), false, nome);
  assert.equal(EMAIL.test(html), false, nome);
  assert.equal(TELEFONE_BR.test(html), false, `${nome} telefone`);
  assert.equal(CNPJ.test(html), false, `${nome} cnpj`);
  assert.equal(html.includes(RODAPE_TEXTO), true, `${nome} rodapé`);
  assert.match(html, /<html lang="pt-BR">/, nome);
  assert.equal((html.match(/<h1\b/gi) || []).length, 1, nome);
  assert.match(html, /<meta name="theme-color" content="#0a0706">/, nome);
  assert.match(html, /<link rel="stylesheet" href="\/landing\.css">/, nome);
  for (const [rel, href] of FAVICON) {
    assert.equal(html.includes(`rel="${rel}" href="${href}"`), true, `${nome} ${href}`);
  }
  const tags = html.match(/<(?:a|link|img|script|source)\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const nomeTag = tag.slice(1).split(/[\s>/]/)[0].toLowerCase();
    const attrs = atributos(tag);
    for (const attr of ['href', 'src']) {
      const valor = attrs[attr];
      if (!valor) continue;
      if (/^https?:/i.test(valor)) {
        assert.equal(nomeTag, 'a', `${nome} ${tag}`);
        assert.match(attrs.rel || '', /\bnoreferrer\b/, `${nome} ${tag}`);
        continue;
      }
      arquivoDeHref(valor);
    }
  }
}

function listarPublicos(dir, acc = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === 'vendor' || ent.name === 'tests' || ent.name === 'supabase') continue;
    const alvo = path.join(dir, ent.name);
    if (ent.isDirectory()) listarPublicos(alvo, acc);
    else if (/\.(html|js)$/i.test(ent.name)) acc.push(alvo);
  }
  return acc;
}

function tipo(file) {
  return file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream';
}

test('rodapé da capa liga Método e Privacidade', () => {
  assert.match(capa, /<nav aria-label="Rodapé"><a href="#exemplos">Exemplos<\/a><a href="#planos">Planos<\/a><a href="#faq">Perguntas<\/a><a href="\/metodo\/">Método<\/a><a href="\/privacidade\/">Privacidade<\/a><\/nav>/);
});

test('caminhoPublico resolve /metodo e /privacidade com ou sem barra', () => {
  assert.equal(caminhoPublico('/metodo'), '/metodo/index.html');
  assert.equal(caminhoPublico('/metodo/'), '/metodo/index.html');
  assert.equal(caminhoPublico('/privacidade'), '/privacidade/index.html');
  assert.equal(caminhoPublico('/privacidade/'), '/privacidade/index.html');
});

test('contrato da capa nas duas páginas de texto', () => {
  for (const [nome, html] of PAGINAS) contrato(nome, html);
  assert.match(read('landing.css'), /\/\* páginas de texto \(\/metodo\/, \/privacidade\/\) \*\//);
});

test('/metodo/ usa os números da base mesclada e o histórico cita ligações reais', () => {
  const nucleo = JSON.parse(read('dados-nucleo.json'));
  const extensao = JSON.parse(read('dados-extensao.json'));
  const base = mergeParts(nucleo, extensao);
  const ligacao = new Map(base.conexoes.map(item => [item.id, item]));
  const fonte = new Map(base.fontes.map(item => [item.id, item]));
  assert.equal(String(base.versao), '2.2');
  assert.equal(base.nos.length, 2082);
  assert.equal(base.conexoes.length, 3256);
  assert.equal(base.fontes.length, 1388);
  assert.equal(base.casos.length, 49);
  assert.match(metodo, /2\.082 fichas/);
  assert.match(metodo, /3\.256 ligações/);
  assert.match(metodo, /1\.388 fontes/);
  assert.match(metodo, /49 casos/);
  const uma = base.conexoes.filter(e => Array.isArray(e.fontes) && e.fontes.length === 1);
  const porConf = {};
  for (const e of base.conexoes) porConf[e.confianca] = (porConf[e.confianca] || 0) + 1;
  assert.equal(uma.length, 2070);
  assert.equal(porConf.alta, 2577);
  assert.equal(porConf.media, 636);
  assert.equal(porConf.baixa, 43);
  assert.match(metodo, /2\.070 das 3\.256 ligações/);
  assert.match(metodo, /<td>alta<\/td><td>2\.577<\/td>/);
  assert.match(metodo, /<td>média<\/td><td>636<\/td>/);
  assert.match(metodo, /<td>baixa<\/td><td>43<\/td>/);
  const baixaUma = base.conexoes.filter(e => e.confianca === 'baixa' && Array.isArray(e.fontes) && e.fontes.length === 1);
  assert.equal(baixaUma.length, 16);
  assert.match(metodo, /16 das 43 de confiança baixa/);
  assert.match(metodo, /rótulo «fonte única»/);
  assert.match(metodo, /tooltip da linha/);
  assert.match(metodo, /ficha da ligação/);
  assert.match(metodo, /cartão da ligação/);
  assert.match(metodo, /lista de ligações do tema/);
  assert.match(metodo, /confiança baixa · fonte única/);
  assert.match(metodo, /na ficha a linha fica «baixa · fonte única»/);
  assert.match(metodo, /não aparece no mapa-múndi/);
  assert.match(metodo, /nem no canvas do grafo/);
  assert.equal(metodo.includes('marcação visível dessas ligações ainda não existe'), false);
  const idsFonte = new Set(base.fontes.map(f => f.id));
  for (const e of base.conexoes) {
    assert.ok(Array.isArray(e.fontes) && e.fontes.length >= 1, e.id);
    for (const id of e.fontes) assert.equal(idsFonte.has(id), true, `${e.id} ${id}`);
  }
  const semDatas = base.conexoes.filter(e => vazio(e.inicio) && vazio(e.fim));
  const comPeriodo = semDatas.filter(e => !vazio(e.periodo));
  const anunciado = base.conexoes.filter(e => e.estado === 'anunciado');
  const rascunho = base.conexoes.filter(e => e.estado === 'rascunho');
  assert.equal(semDatas.length, 942);
  assert.equal(comPeriodo.length, 899);
  assert.equal(anunciado.length, 24);
  assert.equal(rascunho.length, 33);
  assert.match(metodo, /942 ligações/);
  assert.match(metodo, /899 delas trazem o período/);
  assert.match(metodo, /24 ligações em estado anunciado/);
  assert.match(metodo, /33 em rascunho/);
  const etiquetas = metodo.slice(metodo.indexOf('Etiquetas que o site usa hoje'), metodo.indexOf('<h2>Limites</h2>'));
  assert.match(etiquetas, /confiança alta/);
  assert.match(etiquetas, /confiança média/);
  assert.match(etiquetas, /confiança baixa/);
  assert.match(etiquetas, /Pista não corroborada/);
  assert.match(etiquetas, /O traço é a confiança\. O estado é a etiqueta\./);
  assert.match(etiquetas, /pontilhado ainda agrupa confiança baixa e estado anunciado ou rascunho/);
  assert.equal(etiquetas.includes('está planejada'), false);
  assert.equal(etiquetas.includes('Não há data'), false);
  const hist = metodo.slice(metodo.indexOf('Histórico de correções'));
  for (const id of ['SL01', 'SL03', 'SL04', 'SL14', 'SL15', 'PR4-E015', 'PR2-E009']) {
    assert.equal(ligacao.has(id), true, id);
    assert.match(hist, new RegExp(id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.equal(ligacao.get('PR4-E015').confianca, 'baixa');
  assert.equal(ligacao.get('PR2-E009').confianca, 'baixa');
  assert.match(hist, /PR4-E015, tem confiança baixa/);
  assert.match(hist, /PR2-E009, passou a indicar confiança baixa/);
  assert.match(hist, /imprensa/);
  assert.match(hist, /redação condicional/);
  assert.match(hist, /fontes divergentes/);
  assert.equal(base.nos.some(n => n.id === 'luiz_inacio_lula_da_silva'), true);
  const diretas = base.conexoes.filter(e => {
    const pares = [e.origem, e.destino];
    return pares.includes('luiz_inacio_lula_da_silva') && pares.some(id => id === 'george_soros' || id === 'alex_soros');
  }).map(e => e.id).sort();
  assert.deepEqual(diretas, ['SL01', 'SL03', 'SL04', 'SL14', 'SL15']);
  for (const id of diretas) {
    for (const fid of ligacao.get(id).fontes) assert.equal(fonte.get(fid).tipo, 'imprensa', fid);
  }
  const quemFaz = metodo.slice(metodo.indexOf('<h2>Quem faz</h2>'), metodo.indexOf('<h2>O que é a base hoje</h2>'));
  assert.match(quemFaz, /<p>A pesquisa que alimenta a base usa inteligência artificial como apoio, com revisão humana antes da publicação\.<\/p>/);
  const comentarioFinanciamento = '<!-- Financiamento do projeto: [aguardando texto do Hernandes] -->';
  assert.equal(metodo.split(comentarioFinanciamento).length - 1, 1);
  assert.equal(textoVisivel(metodo).toLowerCase().includes('financiamento'), false);
  assert.match(metodo, /Ainda não há um canal público de contato\. Ele será indicado nesta página quando existir\./);
  assert.match(metodo, /<a href="\/">capa<\/a>/);
  assert.match(metodo, /<a href="\/privacidade\/">privacidade<\/a>/);
  assert.match(metodo, /<h1>Método, autoria e correções<\/h1>/);
});

test('/privacidade/ só afirma o que o código publica', () => {
  const publicos = listarPublicos(root);
  assert.ok(publicos.length > 0);
  for (const file of publicos) {
    const texto = fs.readFileSync(file, 'utf8').replace('não chamam document.cookie', '');
    assert.equal(texto.includes('document.cookie'), false, file);
    const baixo = texto.toLowerCase();
    for (const agulha of ANALYTICS) assert.equal(baixo.includes(agulha), false, `${file} ${agulha}`);
  }
  assert.match(read('supabase/migrations/002_chat_context.sql'), /Não há coluna para o texto da pergunta/);
  const chat = read('supabase/functions/_shared/chat_core.ts');
  const inicio = chat.indexOf('export function modelRequestBody');
  const fim = chat.indexOf('function asStringArray', inicio);
  const fn = chat.slice(inicio, fim);
  assert.deepEqual([...fn.matchAll(/role:\s*'(\w+)'/g)].map(m => m[1]), ['system', 'user']);
  const mapa = read('mapa/index.html');
  const chaves = [
    'codigos-do-poder:auth:v1',
    'codigos-do-poder:mural:v26',
    'aion.dica-toque',
    'aion.tutorial',
    'codigos-do-poder:chat-draft:v1',
  ];
  for (const chave of chaves) {
    assert.equal(mapa.includes(chave), true, `mural ${chave}`);
    assert.equal(priv.includes(chave), true, `privacidade ${chave}`);
  }
  for (const v of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]) {
    assert.equal(mapa.includes(`codigos-do-poder:mural:v${v}`), true, `mural v${v}`);
  }
  const meta = mapa.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/);
  assert.ok(meta);
  const diretiva = nome => {
    const parte = meta[1].split(';').map(s => s.trim()).find(s => s.split(/\s+/)[0] === nome);
    assert.ok(parte, nome);
    return [...parte.matchAll(/https?:\/\/[^\s'"]+/g)].map(m => m[0]);
  };
  assert.deepEqual(diretiva('script-src'), ['https://challenges.cloudflare.com']);
  assert.deepEqual(diretiva('frame-src'), ['https://challenges.cloudflare.com']);
  for (const nome of ['Supabase', 'Cloudflare', 'OpenRouter', 'Telegram']) {
    assert.equal(priv.includes(nome), true, nome);
  }
  assert.match(priv, /aion\.hernandesnogueira\.com\.br/);
  assert.match(priv, /https:\/\/hernandesn\.github\.io/);
  assert.match(priv, /Quem entrega as páginas \(a hospedagem do domínio\)/);
  assert.equal(priv.includes('GitHub'), false);
  assert.equal(priv.includes('GitHub Pages'), false);
  assert.equal(priv.includes('não entra em tabela nossa'), false);
  assert.equal(priv.includes('fica com a Cloudflare'), false);
  assert.equal(priv.toLowerCase().includes('qwen'), false);
  assert.equal(priv.toLowerCase().includes('glm'), false);
  assert.equal(/avançado/i.test(priv), false);
  assert.equal(priv.includes('vendemos'), false);
  assert.equal(priv.includes('não vendemos'), false);
  assert.deepEqual([...priv.matchAll(/\b\d+\s*(?:dia|dias|mês|meses|ano|anos)\b/gi)].map(m => m[0]), ['90 dias']);
  assert.doesNotMatch(priv, /reten[cç][aã]o de \d+/i);
  assert.match(priv, /Não há coluna para o texto da pergunta/);
  assert.doesNotMatch(priv, /modo escolhido/i);
  assert.doesNotMatch(priv, /\bsaldo\b/i);
  assert.match(priv, /o nível de resposta \(hoje sempre o Básico\)/);
  assert.match(priv, /os registros de crédito da conta e o livro dos seus movimentos/);
  assert.match(priv, /A função do chat recebe a mensagem atual e não recebe o texto das perguntas anteriores\. No mesmo pedido seguem o nível de resposta \(hoje sempre o Básico\), até 3 ids de ficha, a vista e, se já houver, o id da conversa\./);
  assert.match(priv, /20 perguntas/);
  assert.match(priv, /10 no minuto/);
  assert.match(priv, /200 no dia/);
  assert.match(priv, /10 minutos/);
  assert.match(priv, /codigos-do-poder:auth:v1/);
  assert.match(priv, /O prazo definido para guardar os registros de uso é de 90 dias\./);
  assert.match(priv, /A rotina que os apaga ainda não está no código publicado\./);
  assert.match(priv, /A exclusão de conta está prevista, mas ainda não existe\./);
  assert.doesNotMatch(priv, /Ainda não há prazo de retenção definido/);
  assert.doesNotMatch(priv, /exclusão automática/);
  assert.match(priv, /Ainda não há um canal público de contato/);
  assert.match(priv, /continua sem canal público de contato, que será indicado nesta página quando existir\./);
  assert.match(priv, /Desvincular o Telegram está no código\. Apagar a conta, não\./);
  assert.match(priv, /<a href="\/">capa<\/a>/);
  assert.match(priv, /<a href="\/metodo\/">método<\/a>/);
  assert.match(priv, /<h1>Privacidade<\/h1>/);
});

describe('servidor estático', () => {
  let server;
  let origin;
  before(async () => {
    server = http.createServer(async (req, res) => {
      try {
        const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
        const file = arquivoDoSite(root, pathname);
        if (!file) { res.writeHead(403); res.end(); return; }
        const body = await fs.promises.readFile(file);
        res.writeHead(200, { 'content-type': tipo(file) });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
  });

  async function get(rota) {
    const res = await fetch(origin + rota);
    const body = await res.text();
    return { status: res.status, type: res.headers.get('content-type') || '', body };
  }

  test('GET /metodo/, /privacidade/ e as rotas sem barra devolvem HTML', async () => {
    for (const rota of ['/metodo/', '/privacidade/', '/metodo', '/privacidade']) {
      const res = await get(rota);
      assert.equal(res.status, 200, rota);
      assert.match(res.type, /text\/html/, rota);
      assert.match(res.body, /<html lang="pt-BR">/, rota);
    }
    const comBarra = await get('/metodo/');
    const semBarra = await get('/metodo');
    assert.equal(semBarra.body, comBarra.body);
    const capaHttp = await get('/');
    assert.equal(capaHttp.status, 200);
    assert.match(capaHttp.body, /<a href="\/metodo\/">Método<\/a><a href="\/privacidade\/">Privacidade<\/a>/);
  });
});
