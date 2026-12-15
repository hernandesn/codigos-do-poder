'use strict';
// Legenda única: o traço é a confiança; o estado é a etiqueta. Sem browser.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

function corpo(html, nome) {
  const m = html.match(new RegExp('function ' + nome + '\\(e\\)\\{([^}]*)\\}'));
  assert.ok(m, nome + ' ausente');
  return m[1];
}

test('mural: frases de confiança e traço só de confiança', () => {
  const html = read('mapa/index.html');
  for (const frase of [
    'confiança alta',
    'confiança média',
    'confiança baixa',
    'Pista não corroborada',
    'O traço é a confiança. O estado é a etiqueta.',
    'Estado (etiqueta, não muda o traço): histórico · anunciado · Pista não corroborada.',
  ]) assert.ok(html.includes(frase), frase);
  for (const nome of ['confDash', 'dashFor']) {
    const body = corpo(html, nome);
    for (const proibido of ['rascunho', 'anunciado', 'edgeKind']) {
      assert.equal(body.includes(proibido), false, nome + ' cita ' + proibido);
    }
  }
  assert.match(html, /function dashFor\(e\)\{return confDash\(e\);\}/);
  assert.match(html, /anunciado:'Anunciado'/);
  assert.match(html, /historico:'Histórico'/);
});

test('grafo: três confianças, estado e fecho, sem traço na nota', () => {
  const js = read('mapa-completo/grafo.js');
  const legenda = js.slice(js.indexOf('function montarLegenda'), js.indexOf('function garantirPos'));
  for (const frase of ['confiança alta', 'confiança média', 'confiança baixa']) {
    assert.ok(legenda.includes(frase), frase);
  }
  assert.match(legenda, /className = 'grafo-nota'/);
  assert.match(legenda, /Estado \(etiqueta, não muda o traço\): histórico · anunciado · Pista não corroborada\. O traço é a confiança\. O estado é a etiqueta\./);
  const nota = legenda.slice(legenda.indexOf("estado.className = 'grafo-nota'"), legenda.indexOf('const nota'));
  assert.equal(nota.includes('swatchLinha'), false);
  assert.equal(nota.includes('borderTop'), false);
  assert.match(js, /traco: \[4, 3\]/);
  assert.match(js, /traco: \[1, 2\.5\]/);
});

test('mapa-múndi: vocabulário de confiança e pontilhado ainda agrupado', () => {
  const js = read('mapa-mundi/mapa-mundi.js');
  const rot = js.slice(js.indexOf('var ROT'), js.indexOf('function $('));
  assert.match(rot, /confiança alta \(sólido\)/);
  assert.match(rot, /confiança média \(tracejado\)/);
  assert.match(rot, /confiança baixa, anunciada ou rascunho \(pontilhado\)/);
  const leg = js.slice(js.indexOf('function legenda'), js.indexOf('function montarTela'));
  assert.match(leg, /confiança alta \(sólido\)/);
  assert.match(leg, /confiança média \(tracejado\)/);
  assert.match(leg, /confiança baixa, anunciada ou rascunho \(pontilhado\)/);
  assert.match(leg, /pontilhado ainda agrupa confiança baixa e estado anunciado ou rascunho/);
  assert.match(js, /v\[k\] \+ ' ' \+ ROT\[k\]/);
});

test('método: a legenda única existe e o pontilhado do mapa-múndi continua agrupado', () => {
  const metodo = read('metodo/index.html');
  const etiquetas = metodo.slice(metodo.indexOf('Etiquetas que o site usa hoje'), metodo.indexOf('<h2>Limites</h2>'));
  assert.equal(etiquetas.includes('está planejada'), false);
  assert.equal(etiquetas.includes('Não há data'), false);
  assert.match(etiquetas, /legenda única/);
  assert.match(etiquetas, /pontilhado ainda agrupa confiança baixa e estado anunciado ou rascunho/);
  assert.match(etiquetas, /2\.352/);
  assert.match(etiquetas, /375/);
  assert.match(etiquetas, /<td>17<\/td>/);
  assert.match(metodo, /1\.812 das 2\.744/);
  assert.match(metodo, /13 das 17/);
  assert.match(metodo, /rótulo «fonte única»/);
  assert.match(metodo, /na ficha a linha fica «baixa · fonte única»/);
  assert.match(metodo, /tooltip da linha, na ficha da ligação, no cartão da ligação e na lista de ligações do tema/);
  assert.match(metodo, /não aparece no mapa-múndi/);
  assert.match(metodo, /nem no canvas do grafo/);
  assert.equal(metodo.includes('marcação visível dessas ligações ainda não existe'), false);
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
