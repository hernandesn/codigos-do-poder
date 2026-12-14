'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

const FAVICON_FILES = [
  'favicon.ico',
  'favicon.svg',
  'favicon-16.png',
  'favicon-32.png',
  'favicon-48.png',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'icon-512-maskable.png',
  'site.webmanifest',
];

const PAGES = ['index.html', '404.html', 'inicio/index.html', 'mapa/index.html', 'metodo/index.html', 'privacidade/index.html'];

const LINKS = [
  ['icon', '/favicon.ico'],
  ['icon', '/favicon.svg'],
  ['icon', '/favicon-32.png'],
  ['icon', '/favicon-16.png'],
  ['apple-touch-icon', '/apple-touch-icon.png'],
  ['manifest', '/site.webmanifest'],
];

test('landing na raiz sem style ou script inline e com rotas reais', () => {
  const html = read('index.html');
  const css = read('landing.css');
  assert.deepEqual(html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi), [
    '<script src="/inicio/redirecionar-app.js"></script>',
  ]);
  assert.equal(/<style\b/i.test(html), false);
  assert.equal(/\sstyle\s*=/i.test(html), false);
  assert.equal(/\son[a-z]+\s*=/i.test(html), false);
  assert.equal(/<form\b/i.test(html), false);
  assert.deepEqual(html.match(/https?:\/\/[^"'\s<]*/gi), ['https://hernandesnogueira.com.br/']);
  assert.match(html, /script-src 'self'/);
  assert.doesNotMatch(html, /unsafe-inline|unsafe-eval/);
  assert.match(html, /property="og:image" content="\/img\/mapa-brasil-desk\.png"/);
  assert.match(html, /href="\/mapa\/#all"/);
  assert.match(html, /href="\/mapa\/#mapa-mundi"/);
  assert.match(html, /href="\/mapa\/"/);
  assert.doesNotMatch(html, /href="\/#all"|href="\/#mapa-mundi"/);
  assert.match(html, /href="#planos"/);
  assert.match(html, /<a class="marca" href="\/">/);
  assert.match(html, />Entrar</);
  assert.match(html, />Abrir o mural</);
  assert.match(html, />Explorar o mural, aberto e sem conta</);
  assert.match(html, />Fazer a minha pergunta · conta grátis</);
  assert.match(html, />Criar conta grátis</);
  for (const font of ['eb-garamond-400.woff2', 'eb-garamond-400i.woff2', 'eb-garamond-600.woff2', 'courier-prime-400.woff2']) {
    assert.match(css, new RegExp(`url\\("fonts/${font}"\\)`));
    assert.ok(fs.statSync(path.join(root, 'fonts', font)).size > 0, font);
  }
  assert.equal(/url\("\.\.\/fonts\//.test(css), false);
  assert.match(css, /html\.redir-app body\{display:none\}/);
  assert.equal(fs.existsSync(path.join(root, 'inicio/fonts')), false);
  assert.equal(fs.existsSync(path.join(root, 'inicio/landing.css')), false);
  assert.equal(fs.existsSync(path.join(root, 'inicio/img')), false);
});

test('planos pagos em preparação, conta grátis e sem cobranca.js', () => {
  const html = read('index.html');
  assert.equal(html.includes('799'), false);
  assert.equal(/\bPro\b/.test(html), false);
  assert.match(html, /anual fora por decisão do Hernandes em 17\/11/);
  const semPremissa = html.replace(/anual fora por decisão do Hernandes em 17\/11/g, '');
  assert.equal(/anual/i.test(semPremissa), false);
  assert.equal(html.includes('66,58'), false);
  assert.equal(html.includes('79,90'), false);
  assert.doesNotMatch(html, /regra do teste de 7 dias|fluxo de cancelamento|\[regra a confirmar\]|\[checkout na semana 2\]/);

  for (const proibido of ['[placeholder', '[a confirmar', '[quantidade', '[caminho', 'href="#"', '7 dias', '8º dia', 'cartão no cadastro', 'data-cobranca', 'cobranca.js']) {
    assert.equal(html.includes(proibido), false, proibido);
  }
  assert.equal(fs.existsSync(path.join(root, 'cobranca.js')), false);
  assert.equal(fs.existsSync(path.join(root, 'inicio/cobranca.js')), false);

  const hero = html.slice(html.indexOf('class="hero"'), html.indexOf('class="prova"'));
  const faq = html.slice(html.indexOf('id="faq"'), html.indexOf('id="comecar"'));
  const planos = html.slice(html.indexOf('id="planos"'), html.indexOf('id="faq"'));
  assert.match(hero, /20 perguntas/);
  assert.match(faq, /20 perguntas/);
  assert.equal((planos.match(/Ainda não à venda · o valor será publicado aqui antes de qualquer cobrança/g) || []).length, 2);
  assert.equal(/R\$|9,90|29,90|pl-preco/.test(html), false, 'preços fora da capa até os pagamentos abrirem');
  assert.match(planos, /Grátis hoje: mural aberto, sem conta; com conta grátis, 20 perguntas por dia ao AION no modelo Básico\./);
  assert.match(planos, /<li>Modelo Avançado de respostas, previsto quando os pagamentos abrirem<\/li>/);
  assert.equal(html.includes('8 créditos'), false);
  assert.equal(html.includes('Avançado ·'), false);
  assert.equal(/checkout|Checkout|>Assinar|Recomendado/.test(html), false);
  assert.match(html, /Atlas documental de <a href="https:\/\/hernandesnogueira\.com\.br\/" rel="noreferrer">Hernandes Nogueira<\/a>/);
  assert.match(html, /<a class="btn btn-sangue btn-pq" href="\/mapa\/">Abrir o mural<\/a>/);
  assert.match(html, /<a class="btn btn-sangue btn-gr" href="\/mapa\/">Explorar o mural, aberto e sem conta<\/a>/);
  assert.match(html, /<a class="btn btn-sangue btn-gr" href="\/mapa\/">Fazer a minha pergunta · conta grátis<\/a>/);
  assert.match(html, /<a class="btn btn-osso btn-gr" href="\/mapa\/">Criar conta grátis<\/a>/);
  assert.match(html, /<summary>Preciso de cartão\?<\/summary><p>Não\./);
  assert.match(html, /<summary>Como cancelo\?<\/summary><p>Não há assinatura para cancelar\./);
  assert.match(html, /<summary>Posso pagar com Pix\?<\/summary><p>Ainda não há pagamento no site\./);

  assert.deepEqual(html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi), [
    '<script src="/inicio/redirecionar-app.js"></script>',
  ]);
  assert.equal(/<form\b/i.test(html), false);
});

test('favicon linkado nas páginas HTML, arquivos existem e o manifest é válido', () => {
  for (const name of FAVICON_FILES) {
    const file = path.join(root, name);
    assert.equal(fs.existsSync(file), true, name);
    assert.ok(fs.statSync(file).size > 0, name);
  }
  const ico = fs.readFileSync(path.join(root, 'favicon.ico'));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  for (const name of FAVICON_FILES.filter(n => n.endsWith('.png'))) {
    const png = fs.readFileSync(path.join(root, name));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', name);
  }
  const manifest = JSON.parse(read('site.webmanifest'));
  assert.equal(manifest.name, 'Códigos do Poder');
  assert.equal(manifest.theme_color, '#0a0706');
  assert.equal(manifest.background_color, '#0a0706');
  assert.equal(manifest.start_url, '/mapa/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
  for (const icon of manifest.icons) {
    assert.equal(icon.src.startsWith('/'), true, icon.src);
    assert.equal(fs.existsSync(path.join(root, icon.src.slice(1))), true, icon.src);
  }
  for (const page of PAGES) {
    const html = read(page);
    assert.equal(html.includes('href="data:,"'), false, page);
    assert.match(html, /<meta name="theme-color" content="#0a0706">/, page);
    for (const [rel, href] of LINKS) {
      const needle = `rel="${rel}" href="${href}"`;
      assert.equal(html.includes(needle), true, `${page} ${needle}`);
    }
  }
});
