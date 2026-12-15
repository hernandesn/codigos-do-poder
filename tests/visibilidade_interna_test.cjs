'use strict';
// Corte público: ligação interna não sai nos JSON, no mapa nem nos geradores.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { arquivoDoSite } = require('./site_files.cjs');

const root = path.resolve(__dirname, '..');
const basePath = path.join(root, '..', 'pesquisa', 'dados', 'base-investigativa.json');

function ler(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function conexoesDe(rel) {
  const doc = JSON.parse(ler(rel));
  return Array.isArray(doc.conexoes) ? doc.conexoes : [];
}

function run(args) {
  try {
    execFileSync('python3', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });
    return 0;
  } catch (err) {
    return err.status == null ? 1 : err.status;
  }
}

test('nenhuma conexão publicada traz a chave visibilidade', () => {
  for (const rel of ['dados-nucleo.json', 'dados-extensao.json']) {
    for (const edge of conexoesDe(rel)) {
      assert.equal(Object.hasOwn(edge, 'visibilidade'), false, rel + ' ' + edge.id);
    }
  }
});

test('indicadas estão no núcleo e o mapa tem o rótulo', () => {
  const indicadas = conexoesDe('dados-nucleo.json').filter(edge => edge.grau_editorial === 'indicado');
  assert.ok(indicadas.length > 0);
  for (const edge of indicadas) {
    assert.equal(edge.grau_editorial, 'indicado');
    assert.equal(Object.hasOwn(edge, 'nota'), false);
  }
  for (const edge of conexoesDe('dados-extensao.json')) {
    assert.equal(Object.hasOwn(edge, 'grau_editorial'), false);
  }
  const mapa = ler('mapa/index.html');
  assert.equal(mapa.includes("grau_editorial==='indicado'"), true);
  assert.equal(mapa.includes('Indicado: não confirmado por ato oficial'), true);
  assert.equal(mapa.includes('Indicado (imprensa ou declaração pública; não é fato confirmado)'), true);
  assert.equal(mapa.includes('class="tip-aviso"'), true);
});

function citarFontes(valor, achados) {
  if (!achados) achados = new Set();
  if (Array.isArray(valor)) {
    for (const item of valor) citarFontes(item, achados);
    return achados;
  }
  if (!valor || typeof valor !== 'object') return achados;
  for (const [chave, item] of Object.entries(valor)) {
    if (chave === 'fontes' && Array.isArray(item)) {
      for (const id of item) if (typeof id === 'string') achados.add(id);
      else citarFontes(id, achados);
      continue;
    }
    if ((chave === 'fonte' || chave === 'pergunta_fonte' || chave === 'id_fonte') && typeof item === 'string') {
      achados.add(item);
      continue;
    }
    if ((chave === 'localizadores_fontes' || chave === 'acesso_fontes') && item && typeof item === 'object' && !Array.isArray(item)) {
      for (const id of Object.keys(item)) achados.add(id);
    }
    citarFontes(item, achados);
  }
  return achados;
}

function fontesSoInternas(doc) {
  const internas = new Set();
  const publicas = new Set();
  for (const conexao of doc.conexoes || []) {
    if (!conexao || typeof conexao !== 'object') continue;
    const destino = conexao.visibilidade === 'interna' ? internas : publicas;
    for (const id of citarFontes(conexao)) destino.add(id);
  }
  const mantem = new Set();
  for (const nome of ['nos', 'estruturas_societarias', 'series_financeiras']) {
    for (const id of citarFontes(doc[nome])) mantem.add(id);
  }
  const catalogo = new Map((doc.fontes || []).filter(f => f && f.id).map(f => [f.id, f]));
  const so = [];
  for (const id of internas) {
    if (!publicas.has(id) && !mantem.has(id) && catalogo.has(id)) so.push(catalogo.get(id));
  }
  return so;
}

test('fonte citada por conexão interna não leva localizador na extensão', () => {
  if (!fs.existsSync(basePath)) return;
  const base = JSON.parse(fs.readFileSync(basePath, 'utf8'));
  const citadas = new Set();
  for (const conexao of base.conexoes || []) {
    if (!conexao || typeof conexao !== 'object' || conexao.visibilidade !== 'interna') continue;
    for (const id of citarFontes(conexao)) citadas.add(id);
  }
  assert.ok(citadas.size > 0);
  const extTexto = ler('dados-extensao.json');
  const ext = JSON.parse(extTexto);
  const porId = new Map((ext.fontes || []).filter(f => f && f.id).map(f => [f.id, f]));
  const catalogo = new Map((base.fontes || []).filter(f => f && f.id).map(f => [f.id, f]));
  let publicadas = 0;
  for (const id of citadas) {
    const fonte = porId.get(id);
    if (!fonte) continue;
    publicadas += 1;
    assert.equal(Object.hasOwn(fonte, 'localizador'), false, id);
    const original = catalogo.get(id);
    if (original && typeof original.localizador === 'string' && original.localizador.length >= 40) {
      assert.equal(extTexto.includes(original.localizador), false, id);
    }
  }
  assert.ok(publicadas > 0);
  for (const edge of ext.conexoes || []) {
    const locs = edge && edge.localizadores_fontes;
    if (!locs || typeof locs !== 'object' || Array.isArray(locs)) continue;
    for (const id of Object.keys(locs)) assert.equal(citadas.has(id), false, edge.id);
  }
});

test('fontes citadas só por conexão interna não aparecem no público', () => {
  if (!fs.existsSync(basePath)) return;
  const base = JSON.parse(fs.readFileSync(basePath, 'utf8'));
  const so = fontesSoInternas(base);
  assert.ok(so.length > 0);
  const arquivos = ['dados-nucleo.json', 'dados-extensao.json', 'mapa/index.html', 'mapa/mapa.css'].map(rel => ler(rel));
  for (const fonte of so) {
    const id = String(fonte.id);
    const marca = new RegExp('(^|[^A-Za-z0-9_-])' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z0-9_-]|$)');
    for (const texto of arquivos) {
      assert.equal(marca.test(texto), false, id);
      if (typeof fonte.localizador === 'string' && fonte.localizador.length >= 40) {
        assert.equal(texto.includes(fonte.localizador), false);
      }
    }
  }
});

test('ids e afirmações internas da base não aparecem no público', () => {
  if (!fs.existsSync(basePath)) return;
  const base = JSON.parse(fs.readFileSync(basePath, 'utf8'));
  const internas = (base.conexoes || []).filter(edge => edge && edge.visibilidade === 'interna');
  assert.ok(internas.length > 0);
  const arquivos = [
    'dados-nucleo.json',
    'dados-extensao.json',
    'mapa-completo/posicoes.json',
    'mapa-mundi/dados-mundo.json',
    'mapa/index.html',
    'mapa/mapa.css',
  ].map(rel => ler(rel));
  for (const edge of internas) {
    const id = String(edge.id);
    const marca = new RegExp('(^|[^A-Za-z0-9_-])' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z0-9_-]|$)');
    for (const texto of arquivos) {
      assert.equal(marca.test(texto), false, id);
      if (typeof edge.afirmacao === 'string' && edge.afirmacao) {
        assert.equal(texto.includes(edge.afirmacao), false);
      }
    }
  }
});

test('geradores ignoram ligação interna sintética e reprovam outro valor', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vis-pub-'));
  const nucleo = {
    versao: 'sint',
    titulo: 'Sintetica',
    nos: [
      { id: 'no_a', nome: 'Entidade A', tipo: 'organizacao' },
      { id: 'no_b', nome: 'Entidade B', tipo: 'organizacao' },
      { id: 'no_c', nome: 'Entidade C', tipo: 'organizacao' },
    ],
    conexoes: [
      { id: 'lig_pub', origem: 'no_a', destino: 'no_b', tipo: 'doacao', confianca: 'alta', estado: 'confirmado' },
      {
        id: 'lig_int', origem: 'no_a', destino: 'no_c', tipo: 'doacao',
        visibilidade: 'interna', confianca: 'media', estado: 'confirmado',
        afirmacao: 'Afirmacao sintetica interna unica do gerador.',
        limite: 'Limite sintetico interno unico do gerador.',
      },
    ],
    fontes: [],
    casos: [],
  };
  const extensao = {
    versao: 'sint',
    conexoes: [{
      id: 'lig_int',
      visibilidade: 'interna',
      afirmacao: 'Afirmacao sintetica interna unica do gerador.',
    }],
  };
  const nucleoPath = path.join(tmp, 'nucleo.json');
  const extPath = path.join(tmp, 'extensao.json');
  const posPath = path.join(tmp, 'posicoes.json');
  const mundoPath = path.join(tmp, 'dados-mundo.json');
  const interno = path.join(tmp, 'interno');
  fs.writeFileSync(nucleoPath, JSON.stringify(nucleo));
  fs.writeFileSync(extPath, JSON.stringify(extensao));
  assert.equal(run([
    'mapa-completo/gerar-posicoes.py', '--entrada', nucleoPath, '--saida', posPath,
  ]), 0);
  assert.equal(run([
    'mapa-mundi/derivar_paises.py',
    '--nucleo', nucleoPath,
    '--extensao', extPath,
    '--saida', mundoPath,
    '--interno', interno,
  ]), 0);
  const pos = JSON.parse(fs.readFileSync(posPath, 'utf8'));
  assert.equal(Object.hasOwn(pos.pos, 'no_a'), true);
  assert.equal(Object.hasOwn(pos.pos, 'no_b'), true);
  const cobertura = JSON.parse(fs.readFileSync(path.join(interno, 'cobertura.json'), 'utf8'));
  assert.equal(cobertura.conexoes, 1);
  for (const arquivo of [posPath, mundoPath, path.join(interno, 'cobertura.json')]) {
    const texto = fs.readFileSync(arquivo, 'utf8');
    assert.equal(texto.includes('lig_int'), false, arquivo);
    assert.equal(texto.includes('Afirmacao sintetica interna unica do gerador.'), false, arquivo);
    assert.equal(texto.includes('Limite sintetico interno unico do gerador.'), false, arquivo);
  }
  nucleo.conexoes[1].visibilidade = 'oculta';
  fs.writeFileSync(nucleoPath, JSON.stringify(nucleo));
  const posRuim = path.join(tmp, 'posicoes-ruim.json');
  const mundoRuim = path.join(tmp, 'mundo-ruim.json');
  assert.notEqual(run([
    'mapa-completo/gerar-posicoes.py', '--entrada', nucleoPath, '--saida', posRuim,
  ]), 0);
  assert.equal(fs.existsSync(posRuim), false);
  assert.notEqual(run([
    'mapa-mundi/derivar_paises.py',
    '--nucleo', nucleoPath,
    '--extensao', extPath,
    '--saida', mundoRuim,
    '--interno', path.join(tmp, 'interno-ruim'),
  ]), 0);
  assert.equal(fs.existsSync(mundoRuim), false);
  nucleo.conexoes[1].visibilidade = 'interna';
  fs.writeFileSync(nucleoPath, JSON.stringify(nucleo));
  extensao.conexoes[0].visibilidade = 'secreta';
  fs.writeFileSync(extPath, JSON.stringify(extensao));
  const mundoExt = path.join(tmp, 'mundo-ext.json');
  assert.notEqual(run([
    'mapa-mundi/derivar_paises.py',
    '--nucleo', nucleoPath,
    '--extensao', extPath,
    '--saida', mundoExt,
    '--interno', path.join(tmp, 'interno-ext'),
  ]), 0);
  assert.equal(fs.existsSync(mundoExt), false);
});

test('mapa-múndi propaga grau editorial no exemplo de ligação entre países', () => {
  const js = ler('mapa-mundi/mapa-mundi.js');
  assert.equal(js.includes('Indicado: não confirmado por ato oficial'), true);
  assert.equal(js.includes("class: 'tip-aviso'"), true);
  assert.equal(js.includes("ex0[4] === 'indicado'"), true);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vis-mundi-'));
  const nucleo = {
    versao: 'sint',
    nos: [
      { id: 'na', nome: 'Casa A', tipo: 'empresa', nucleo: 'x', pais_sede: 'US', pais_base: 'fonte' },
      { id: 'nb', nome: 'Casa B', tipo: 'empresa', nucleo: 'x', pais_sede: 'FR', pais_base: 'fonte' },
      { id: 'nc', nome: 'Casa C', tipo: 'empresa', nucleo: 'x', pais_sede: 'FR', pais_base: 'fonte' },
    ],
    conexoes: [
      { id: 'lig_ind', origem: 'na', destino: 'nb', tipo: 'doacao', confianca: 'media', estado: 'historico', grau_editorial: 'indicado' },
      { id: 'lig_ok', origem: 'nc', destino: 'na', tipo: 'cargo', confianca: 'alta', estado: 'historico' },
    ],
    fontes: [],
    casos: [],
  };
  const nucleoPath = path.join(tmp, 'nucleo.json');
  const mundoPath = path.join(tmp, 'dados-mundo.json');
  fs.writeFileSync(nucleoPath, JSON.stringify(nucleo));
  fs.writeFileSync(path.join(tmp, 'extensao.json'), JSON.stringify({ nos: [], conexoes: [], fontes: [], casos: [] }));
  assert.equal(run([
    'mapa-mundi/derivar_paises.py',
    '--nucleo', nucleoPath,
    '--extensao', path.join(tmp, 'extensao.json'),
    '--saida', mundoPath,
    '--interno', path.join(tmp, 'interno'),
  ]), 0);
  const saida = JSON.parse(fs.readFileSync(mundoPath, 'utf8'));
  const usFr = saida.paises.US.ligacoes.FR.ex;
  assert.equal(usFr[0][4], 'indicado');
  assert.equal(usFr[1].length, 4);
  assert.equal(usFr[1][4], undefined);
  const frUs = saida.paises.FR.ligacoes.US.ex;
  assert.equal(frUs.some(ex => ex[4] === 'indicado'), true);
  assert.equal(frUs.some(ex => ex.length === 4), true);
});

function parFicha(nucleo) {
  const conexoes = Array.isArray(nucleo.conexoes) ? nucleo.conexoes : [];
  const pares = [];
  for (const edge of conexoes) {
    if (!edge || edge.grau_editorial !== 'indicado' || !edge.id || !edge.origem) continue;
    const outra = conexoes.find(item => item && item.id && item.id !== edge.id && item.grau_editorial !== 'indicado' && (item.origem === edge.origem || item.destino === edge.origem));
    if (outra) pares.push({ origem: edge.origem, indicada: edge.id, outra: outra.id });
  }
  return pares;
}

function contentType(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.json')) return 'application/json; charset=utf-8';
  if (file.endsWith('.woff2')) return 'font/woff2';
  if (file.endsWith('.webmanifest')) return 'application/manifest+json';
  if (file.endsWith('.svg')) return 'image/svg+xml';
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.ico')) return 'image/x-icon';
  return 'application/octet-stream';
}

test('ficha do nó mostra Indicado na ligação indicada e omite na outra', async () => {
  const http = require('node:http');
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
  const nucleo = JSON.parse(ler('dados-nucleo.json'));
  const pares = parFicha(nucleo);
  assert.ok(pares.length > 0);
  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const file = arquivoDoSite(root, decodeURIComponent(url.pathname));
      if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': contentType(file), 'cache-control': 'no-store' });
      res.end(fs.readFileSync(file));
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    await context.addInitScript(() => { try { localStorage.clear(); } catch (e) {} });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/config.js') {
        return route.fulfill({
          contentType: 'text/javascript',
          body: 'globalThis.ATLAS_PUBLIC_CONFIG={supabaseUrl:"https://ozeiyqpbtggvuyhplisa.supabase.co",supabaseAnonKey:"public-test-placeholder"};',
        });
      }
      return route.continue();
    });
    const page = await context.newPage();
    const erros = [];
    page.on('pageerror', error => erros.push(error.message));
    for (const par of pares) {
      await page.goto(origin + '/mapa/#e=' + encodeURIComponent(par.origem));
      await page.waitForFunction(id => !!window.mural && !!document.querySelector('article.relation-card[data-connection="' + CSS.escape(id) + '"]'), par.indicada, { timeout: 30000 });
      for (const grupo of ['type', 'decade']) {
        await page.locator('button[data-grouping="' + grupo + '"]').click();
        await page.waitForFunction(grupo => document.querySelector('button[data-grouping="' + grupo + '"]')?.getAttribute('aria-pressed') === 'true', grupo);
        const leitura = await page.evaluate(par => {
          const lerCard = id => {
            const card = document.querySelector('article.relation-card[data-connection="' + CSS.escape(id) + '"]');
            const aviso = card ? card.querySelector('.tip-aviso') : null;
            return {
              texto: card ? card.textContent : '',
              aviso: aviso ? aviso.textContent : '',
              classe: !!(aviso && aviso.classList.contains('tip-aviso')),
            };
          };
          return { indicada: lerCard(par.indicada), outra: lerCard(par.outra) };
        }, par);
        assert.equal(leitura.indicada.texto.includes('Indicado'), true, grupo);
        assert.equal(leitura.indicada.aviso, 'Indicado: não confirmado por ato oficial', grupo);
        assert.equal(leitura.indicada.classe, true, grupo);
        assert.equal(leitura.outra.texto.includes('Indicado'), false, grupo);
        assert.equal(leitura.outra.aviso, '', grupo);
      }
    }
    assert.deepEqual(erros, []);
    await context.close();
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
