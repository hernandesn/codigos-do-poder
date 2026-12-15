'use strict';
// A UI pública não oferece o modo Avançado nem saldo pago.
// O servidor continua aceitando modelo=avancado; este arquivo só lê as functions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const forbidden = ['Avançado ·', '8 créditos', '1 crédito', 'saldo pago', 'chat-model-chip'];

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function publicFiles() {
  const fixed = ['mapa/index.html', 'app.html', 'vincular.html', 'index.html'];
  const jsDir = path.join(root, 'scripts/telegram');
  const js = fs.readdirSync(jsDir)
    .filter(name => name.endsWith('.js'))
    .map(name => path.join('scripts/telegram', name));
  return fixed.concat(js);
}

test('html e js públicos não mostram Avançado, créditos avulsos nem saldo pago', () => {
  const files = publicFiles();
  assert.ok(files.includes('scripts/telegram/telegram-app.js'));
  assert.ok(files.includes('scripts/telegram/site-chat.js'));
  for (const rel of files) {
    assert.equal(rel.startsWith('supabase/'), false, rel);
    assert.equal(rel.startsWith('tests/'), false, rel);
    const text = read(rel);
    for (const needle of forbidden) {
      const at = text.indexOf(needle);
      assert.equal(at, -1, `${rel} contém ${JSON.stringify(needle)} na posição ${at}`);
    }
  }
});

test('supabase/functions continua aceitando modelo avancado', () => {
  const core = read('supabase/functions/_shared/chat_core.ts');
  // Núcleo aion (merge 2026-12-15): valida via modeloBruto; o legado usava row.modelo.
  assert.match(core, /row\.modelo !== 'basico' && row\.modelo !== 'avancado'|modeloBruto === 'basico' \|\| modeloBruto === 'avancado'/);
  assert.match(core, /CHAT_CREDITS = \{ basico: 1, avancado: 8 \}/);
  const handler = read('supabase/functions/telegram/handler.ts');
  assert.match(handler, /modelo:'basico'/);
  assert.match(handler, /modelo:row\?\.modelo\?\?'basico'/);
});

const FRASE_LOCAL = 'As 20 perguntas grátis de hoje acabaram. Volte amanhã.';
const FRASE_SERVIDOR = 'Seus créditos acabaram.';

function loadMapChat(source, filename) {
  const host = {
    module: { exports: {} },
    URL, URLSearchParams, TextDecoder, atob,
  };
  host.window = host;
  const context = vm.createContext(host);
  vm.runInContext(source, context, { filename });
  assert.equal(typeof host.module.exports.mapChatFailure, 'function', filename);
  return host.module.exports;
}

function authScript(html, filename) {
  const source = html.match(/<script>\s*(\/\* Login Supabase Auth e chat[\s\S]*?)<\/script>/)?.[1];
  assert.ok(source, filename);
  return loadMapChat(source, filename);
}

test('mapChatFailure com SSE sem_creditos usa a frase local', () => {
  const apis = [
    ['mapa/index.html', authScript(read('mapa/index.html'), 'mapa/index.html')],
    ['scripts/telegram/site-chat.js', require('../scripts/telegram/site-chat.js')],
    ['vincular.html', authScript(read('vincular.html'), 'vincular.html')],
  ];
  const sse = `event: error\ndata: ${JSON.stringify({ code: 'sem_creditos', message: FRASE_SERVIDOR })}\n\n`;
  const json = JSON.stringify({ code: 'sem_creditos', message: FRASE_SERVIDOR });
  for (const [label, api] of apis) {
    const fromSse = api.mapChatFailure(402, api.parseSse(sse), sse);
    assert.equal(fromSse.ok, false, label);
    assert.equal(fromSse.code, 'sem_creditos', label);
    assert.equal(fromSse.message, FRASE_LOCAL, label);
    assert.equal(fromSse.message.includes(FRASE_SERVIDOR), false, label);
    const fromJson = api.mapChatFailure(402, [], json);
    assert.equal(fromJson.code, 'sem_creditos', label);
    assert.equal(fromJson.message, FRASE_LOCAL, label);
    const other = api.mapChatFailure(200, [{ event: 'error', data: { code: 'fora_da_base', message: 'Não encontrei isso na base do atlas.' } }], '');
    assert.equal(other.code, 'fora_da_base', label);
    assert.equal(other.message, 'Não encontrei isso na base do atlas.', label);
  }
});

test('a frase do servidor não aparece na UI pública', () => {
  const files = ['mapa/index.html', 'vincular.html', 'app.html'];
  const jsDir = path.join(root, 'scripts/telegram');
  for (const name of fs.readdirSync(jsDir)) {
    if (name.endsWith('.js')) files.push(path.join('scripts/telegram', name));
  }
  assert.ok(files.includes('scripts/telegram/site-chat.js'));
  for (const rel of files) {
    const at = read(rel).indexOf('Seus créditos acabaram');
    assert.equal(at, -1, `${rel} contém a frase do servidor na posição ${at}`);
  }
});
