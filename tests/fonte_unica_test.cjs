'use strict';
// Rótulo visual de fonte única, calculado na hora. Sem lista de ids e sem browser.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const { mergeParts } = require('./dados_site.cjs');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

function extrairFuncao(src, nome) {
  const key = 'function ' + nome + '(';
  const start = src.indexOf(key);
  assert.notEqual(start, -1, nome + ' ausente');
  let depth = 0;
  let quote = '';
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\') { i++; continue; }
      if (c === quote) quote = '';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  assert.fail('não fechou ' + nome);
}

function extrairNorm(src) {
  const start = src.indexOf('const norm=s=>');
  assert.notEqual(start, -1, 'norm ausente');
  const end = src.indexOf(';', start);
  assert.notEqual(end, -1, 'norm sem fim');
  return src.slice(start, end + 1);
}

function carregarRotulo(html) {
  const host = {};
  const context = vm.createContext(host);
  const source = [
    extrairNorm(html),
    extrairFuncao(html, 'rotuloFonteUnica'),
    'this.rotuloFonteUnica = rotuloFonteUnica;',
  ].join('\n');
  vm.runInContext(source, context, { filename: 'mapa/index.html:rotuloFonteUnica' });
  assert.equal(typeof host.rotuloFonteUnica, 'function');
  return host.rotuloFonteUnica;
}

test('mural: a função e os rótulos estão no HTML, o mapa-múndi e o canvas não', () => {
  const html = read('mapa/index.html');
  const css = read('mapa/mapa.css');
  assert.match(html, /function rotuloFonteUnica\(e\)/);
  assert.match(html, /function htmlFonteUnica\(e\)/);
  assert.ok(html.includes('fonte única'));
  assert.ok(html.includes('confiança baixa · fonte única'));
  assert.match(html, /<small>\$\{\(e\.fontes\|\|\[\]\)\.length\} fonte\$\{\(e\.fontes\|\|\[\]\)\.length===1\?'':'s'\}\$\{htmlFonteUnica\(e\)\}/);
  assert.match(html, /k==='Confiança'\?htmlFonteUnica\(item\):''/);
  assert.match(html, /\$\{esc\(statusLabel\(e\)\)\}\$\{sufixoIndicado\(e\)\}\$\{htmlFonteUnica\(e\)\}<\/small>/);
  assert.match(html, /\$\{htmlFonteUnica\(e\)\}<\/small><\/li>/);
  assert.match(css, /\.fonte-unica\{font-style:italic\}/);
  assert.match(css, /\.fonte-unica-baixa\{font-weight:600\}/);
  assert.equal((html.match(/style="/g) || []).length, 1);
  assert.equal(read('mapa-mundi/mapa-mundi.js').includes('fonte única'), false);
  assert.equal(read('mapa-mundi/mapa-mundi.js').includes('rotuloFonteUnica'), false);
  assert.equal(read('mapa-completo/grafo.js').includes('fonte única'), false);
  assert.equal(read('mapa-completo/grafo.js').includes('rotuloFonteUnica'), false);
});

test('rotuloFonteUnica na base mesclada: 1812, 13 baixas, zero nas demais', () => {
  const rotulo = carregarRotulo(read('mapa/index.html'));
  const base = mergeParts(
    JSON.parse(read('dados-nucleo.json')),
    JSON.parse(read('dados-extensao.json')),
  );
  let unica = 0;
  let baixa = 0;
  let indevido = 0;
  let baixaMais = 0;
  for (const e of base.conexoes) {
    const r = rotulo(e);
    const uma = Array.isArray(e.fontes) && e.fontes.length === 1;
    const conf = String(e.confianca || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (conf === 'baixa' && !uma) baixaMais++;
    if (!uma) {
      if (r.texto || r.classe) indevido++;
      continue;
    }
    if (r.texto.includes('fonte única')) unica++;
    else indevido++;
    if (r.texto === 'confiança baixa · fonte única') {
      baixa++;
      assert.equal(r.classe.includes('fonte-unica-baixa'), true, e.id);
    } else if (r.texto === 'fonte única') {
      assert.equal(r.classe, 'fonte-unica', e.id);
      assert.equal(r.classe.includes('fonte-unica-baixa'), false, e.id);
    } else indevido++;
  }
  assert.equal(base.conexoes.length, 2744);
  assert.equal(unica, 1812);
  assert.equal(baixa, 13);
  assert.equal(baixaMais, 4);
  assert.equal(indevido, 0);
  // O objeto nasce no vm: compara os campos, não o protótipo.
  const naoVerificada = rotulo({ fontes: ['s1'], confianca: 'não verificada' });
  assert.equal(naoVerificada.texto, 'fonte única');
  assert.equal(naoVerificada.classe, 'fonte-unica');
  const varias = rotulo({ fontes: ['s1', 's2'], confianca: 'baixa' });
  assert.equal(varias.texto, '');
  assert.equal(varias.classe, '');
  const baixaUma = rotulo({ fontes: ['s1'], confianca: 'baixa' });
  assert.equal(baixaUma.texto, 'confiança baixa · fonte única');
  assert.equal(baixaUma.classe.includes('fonte-unica-baixa'), true);
});

function extrairConst(src, nome) {
  const key = 'const ' + nome + '=';
  const start = src.indexOf(key);
  assert.notEqual(start, -1, nome + ' ausente');
  const end = src.indexOf('\n', start);
  assert.notEqual(end, -1, nome + ' sem fim de linha');
  const line = src.slice(start, end).trim();
  assert.equal(line.endsWith(';'), true, nome);
  return line;
}

function vezes(texto, trecho) {
  let n = 0;
  let i = 0;
  while ((i = texto.indexOf(trecho, i)) !== -1) {
    n++;
    i += trecho.length;
  }
  return n;
}

// Monta o <small> com o mesmo trecho do HTML gerado. Não reescreve a regra.
function htmlListaTema(html, rows, tv) {
  const marca = html.indexOf('Ligações do tema');
  const mapAt = html.indexOf('rows.map(e=>', marca);
  const joinAt = html.indexOf(".join('')}</ul>`", mapAt);
  assert.ok(marca !== -1 && mapAt > marca && joinAt > mapAt, 'lista do tema ausente');
  const expr = html.slice(mapAt, joinAt);
  const host = { rows, tv };
  const context = vm.createContext(host);
  const source = [
    extrairNorm(html),
    extrairConst(html, 'esc'),
    extrairConst(html, 'indicadoDe'),
    extrairConst(html, 'sufixoIndicado'),
    extrairFuncao(html, 'rotuloFonteUnica'),
    extrairFuncao(html, 'htmlFonteUnica'),
    'const relationType=()=>"Relação";',
    'const nodes=new Map();',
    'this.saida="<ul>"+(' + expr + ').join("")+"</ul>";',
  ].join('\n');
  vm.runInContext(source, context, { filename: 'mapa/index.html:lista-tema' });
  return host.saida;
}

function smallsDaLista(lista) {
  const out = [];
  const re = /data-tema-edge="([^"]+)"[\s\S]*?<small>([\s\S]*?)<\/small>/g;
  let m;
  while ((m = re.exec(lista))) out.push({ id: m[1], small: m[2] });
  return out;
}

test('lista do tema não repete confiança baixa', () => {
  const html = read('mapa/index.html');
  const temas = JSON.parse(
    html.match(/<script id="research-views" type="application\/json">([\s\S]*?)<\/script>/)[1],
  ).filter(v => v && v.grupo === 'tema');
  const base = mergeParts(
    JSON.parse(read('dados-nucleo.json')),
    JSON.parse(read('dados-extensao.json')),
  );
  const edges = new Map(base.conexoes.map(e => [e.id, e]));
  const semAviso = ['PR4-E005', 'PR4-E006', 'PR4-E015', 'PR2-E012'];
  const vistos = new Set();
  let media = 0;
  for (const tv of temas) {
    const rows = (tv.ligacoes || []).map(id => edges.get(id)).filter(Boolean);
    const itens = smallsDaLista(htmlListaTema(html, rows, tv));
    assert.equal(itens.length, rows.length, tv.id);
    for (const item of itens) {
      const n = vezes(item.small, 'confiança baixa');
      assert.ok(n <= 1, item.id + ' repete confiança baixa: ' + item.small);
      if (semAviso.includes(item.id)) {
        vistos.add(item.id);
        assert.equal(n, 1, item.id);
        assert.equal(vezes(item.small, 'confiança baixa · fonte única'), 1, item.id);
        assert.equal(item.small.includes('confiança baixa · confiança'), false, item.id);
      }
      const c = tv.confianca_nao_alta?.[item.id];
      if (c === 'media') {
        media++;
        assert.equal(item.small.includes('confiança média'), true, item.id);
        assert.equal(n, 0, item.id);
      }
    }
  }
  assert.deepEqual([...vistos].sort(), [...semAviso].sort());
  assert.ok(media > 0, 'nenhuma confiança média na lista');
  const varias = htmlListaTema(html, [{
    id: 'X-BAIXA-2', origem: 'a', destino: 'b', tipo: 't', periodo: '2020',
    fontes: ['s1', 's2'], confianca: 'baixa', estado: 'historico',
  }], { confianca_nao_alta: { 'X-BAIXA-2': 'baixa' }, aviso_na_ficha: {} });
  const smallVarias = smallsDaLista(varias)[0].small;
  assert.equal(vezes(smallVarias, 'confiança baixa'), 1);
  assert.equal(smallVarias.includes('fonte única'), false);
});

test('JSON de dados e a derivação do mapa-múndi não mudaram', () => {
  const status = execFileSync('git', [
    'status', '--porcelain', '--',
    'dados-nucleo.json',
    'dados-extensao.json',
    'mapa-mundi/dados-mundo.json',
    'mapa-mundi/derivar_paises.py',
  ], { cwd: root, encoding: 'utf8' });
  assert.equal(status, '');
});
