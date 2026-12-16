'use strict';
// Âncoras do canvas do Mapa completo: os ids publicados ficam nas coordenadas
// de posicoes-ancora-30b1386.json; o gerador é determinístico e, sem o arquivo
// de âncoras, volta ao spring_layout.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const posPath = path.join(root, 'mapa-completo/posicoes.json');
const ancoraPath = path.join(root, 'mapa-completo/posicoes-ancora-30b1386.json');
const nucleoPath = path.join(root, 'dados-nucleo.json');
const gerador = path.join(root, 'mapa-completo/gerar-posicoes.py');

function ler(arquivo) {
  return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
}

test('os 1784 ids publicados ficam nas coordenadas da âncora', () => {
  const pos = ler(posPath);
  const ancora = ler(ancoraPath);
  const ids = Object.keys(ancora.pos);
  assert.equal(ancora.ref, '30b1386');
  assert.equal(ids.length, 1784);
  assert.equal(pos.algoritmo, 'ancoras-30b1386+dependencia');
  assert.equal(pos.ref_ancora, '30b1386');
  assert.equal(pos.nos, 2082);
  assert.equal(Object.keys(pos.pos).length, 2082);
  for (const id of ids) {
    assert.deepEqual(pos.pos[id], ancora.pos[id], id);
    assert.equal(JSON.stringify(pos.pos[id]), JSON.stringify(ancora.pos[id]), id);
  }
});

test('os ids novos respeitam o piso e o conjunto é o do núcleo', () => {
  const pos = ler(posPath);
  const ancora = ler(ancoraPath);
  const nucleo = ler(nucleoPath);
  const idsNucleo = nucleo.nos.map(no => no.id);
  assert.deepEqual(Object.keys(pos.pos).slice().sort(), idsNucleo.slice().sort());
  assert.equal(pos.nos, idsNucleo.length);
  const novos = idsNucleo.filter(id => !Object.hasOwn(ancora.pos, id));
  assert.equal(novos.length, 298); // núcleo com 2082 nós; a âncora tem 1784
  assert.equal(pos.percentil_nn, 5);
  assert.ok(pos.distancia_nn_p5 > 0.004 && pos.distancia_nn_p5 < 0.02);
  assert.ok(pos.piso >= 0.005 && pos.piso < 0.05);
  assert.ok(Math.abs(pos.separacao_min - Math.min(pos.distancia_nn_p5, pos.piso)) < 1e-12);
  let menor = Infinity;
  for (const id of novos) {
    const par = pos.pos[id];
    assert.ok(Array.isArray(par) && par.length === 2, id);
    assert.ok(Number.isFinite(par[0]) && Number.isFinite(par[1]), id);
    assert.ok(Math.abs(par[0]) < 4 && Math.abs(par[1]) < 4, id);
    for (const outro of Object.keys(pos.pos)) {
      if (outro === id) continue;
      const d = Math.hypot(par[0] - pos.pos[outro][0], par[1] - pos.pos[outro][1]);
      if (d < menor) menor = d;
    }
  }
  assert.ok(menor + 1e-8 >= pos.piso, menor);
  const extremos = (mapa, lista) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of lista) {
      const par = mapa[id];
      if (par[0] < x0) x0 = par[0];
      if (par[1] < y0) y0 = par[1];
      if (par[0] > x1) x1 = par[0];
      if (par[1] > y1) y1 = par[1];
    }
    return [x0, y0, x1, y1];
  };
  const caixaTodos = extremos(pos.pos, Object.keys(pos.pos));
  const caixaAncora = extremos(ancora.pos, Object.keys(ancora.pos));
  assert.deepEqual(caixaTodos, caixaAncora);
  for (const id of novos) {
    const par = pos.pos[id];
    assert.ok(par[0] >= caixaAncora[0] && par[0] <= caixaAncora[2], id);
    assert.ok(par[1] >= caixaAncora[1] && par[1] <= caixaAncora[3], id);
  }
});

test('duas execuções do gerador batem com o arquivo versionado', { timeout: 120000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-anc-'));
  const saidas = [path.join(dir, 'a.json'), path.join(dir, 'b.json')];
  for (const saida of saidas) {
    execFileSync('python3', [
      gerador, '--entrada', nucleoPath, '--saida', saida,
    ], { cwd: root, encoding: 'utf8' });
  }
  const primeira = fs.readFileSync(saidas[0]);
  const segunda = fs.readFileSync(saidas[1]);
  const versionado = fs.readFileSync(posPath);
  assert.ok(primeira.equals(segunda));
  assert.ok(primeira.equals(versionado));
});

test('sem o arquivo de âncoras o gerador mantém o spring_layout', { timeout: 180000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-livre-'));
  const copia = path.join(dir, 'gerar-posicoes.py');
  const saida = path.join(dir, 'posicoes.json');
  fs.copyFileSync(gerador, copia);
  execFileSync('python3', [
    copia, '--entrada', nucleoPath, '--saida', saida,
  ], { cwd: dir, encoding: 'utf8' });
  const livre = ler(saida);
  assert.equal(livre.algoritmo, 'networkx.spring_layout');
  assert.equal(livre.nos, 2082);
  assert.equal(Object.keys(livre.pos).length, 2082);
  assert.equal(Object.hasOwn(livre, 'piso'), false);
  const nucleo = ler(nucleoPath);
  assert.deepEqual(Object.keys(livre.pos).slice().sort(), nucleo.nos.map(no => no.id).sort());
  for (const id of Object.keys(livre.pos)) {
    const par = livre.pos[id];
    assert.ok(Number.isFinite(par[0]) && Number.isFinite(par[1]), id);
  }
  assert.ok(livre.pos.kochpac[0] > 1.2);
});
