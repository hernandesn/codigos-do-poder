'use strict';
// Vista all: ids com âncora ficam na coordenada de layout_base; os demais
// entram sem colisão e perto de um vizinho. A reabertura com o layout salvo
// repete as mesmas posições.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { test, describe, before, after } = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const { arquivoDoSite } = require('./site_files.cjs');

const root = path.resolve(__dirname, '..');
const nucleo = JSON.parse(fs.readFileSync(path.join(root, 'dados-nucleo.json'), 'utf8'));
const layout = nucleo.layout_base;
const anchorIds = new Set(layout.ids);
const nodeIds = nucleo.nos.map(n => n.id);
const freshIds = nodeIds.filter(id => !anchorIds.has(id));
const neigh = new Map(nodeIds.map(id => [id, new Set()]));
for (const e of nucleo.conexoes) {
  if (!e || e.origem === e.destino) continue;
  if (neigh.has(e.origem)) neigh.get(e.origem).add(e.destino);
  if (neigh.has(e.destino)) neigh.get(e.destino).add(e.origem);
}
const KEY = 'codigos-do-poder:mural:v26';
const BOX_W = 225, BOX_H = 117, NEAR = 2800;
const fixtureConfig = { supabaseUrl: 'https://ozeiyqpbtggvuyhplisa.supabase.co', supabaseAnonKey: 'public-test-placeholder' };

function overlapsOf(positions, ids) {
  const entries = Object.entries(positions);
  const bad = [];
  for (const id of ids) {
    const p = positions[id];
    if (!p) continue;
    for (const [other, q] of entries) {
      if (other === id) continue;
      if (Math.abs(p.x - q.x) < BOX_W && Math.abs(p.y - q.y) < BOX_H) bad.push([id, other]);
    }
  }
  return bad;
}

describe('âncoras do mural na vista all', { timeout: 180000 }, () => {
  let server, browser, origin;
  before(async () => {
    server = http.createServer(async (req, res) => {
      try {
        const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        const file = arquivoDoSite(root, pathname);
        if (!file) { res.writeHead(403); res.end(); return; }
        const data = await fs.promises.readFile(file);
        const type = file.endsWith('.html') ? 'text/html; charset=utf-8'
          : file.endsWith('.js') ? 'text/javascript; charset=utf-8'
          : file.endsWith('.json') ? 'application/json; charset=utf-8'
          : file.endsWith('.css') ? 'text/css; charset=utf-8'
          : file.endsWith('.woff2') ? 'font/woff2'
          : 'application/octet-stream';
        res.writeHead(200, { 'content-type': type });
        res.end(data);
      } catch { res.writeHead(404); res.end(); }
    });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true, channel: 'chrome' });
  });
  after(async () => {
    if (browser) await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
  });

  for (const mode of [
    { nome: 'desktop', viewport: { width: 1440, height: 900 }, mobile: false, coords: layout.desktop },
    { nome: 'compact', viewport: { width: 390, height: 844 }, mobile: true, coords: layout.compact },
  ]) {
    test(mode.nome + ': âncoras exatas, novos sem colisão e layout salvo estável', async () => {
      const context = await browser.newContext({
        viewport: mode.viewport,
        isMobile: mode.mobile,
        hasTouch: mode.mobile,
        serviceWorkers: 'block',
      });
      const errors = [];
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/config.js') {
          return route.fulfill({ contentType: 'text/javascript', body: `globalThis.ATLAS_PUBLIC_CONFIG=${JSON.stringify(fixtureConfig)};` });
        }
        return route.continue();
      });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(String(error)));
      const ready = () => page.waitForFunction(({ total, key }) => {
        const api = window.mural;
        if (!api || !api.getState) return false;
        const state = api.getState();
        if (state.view !== 'all' || Object.keys(state.positions).length < total) return false;
        try {
          const saved = JSON.parse(localStorage.getItem(key) || 'null');
          const pos = saved && saved.layouts && saved.layouts.all && saved.layouts.all.positions;
          return !!pos && Object.keys(pos).length >= total;
        } catch { return false; }
      }, { total: nodeIds.length, key: KEY }, { timeout: 60000 });
      await page.goto(origin + '/mapa/#all', { waitUntil: 'networkidle' });
      await ready();
      const first = await page.evaluate(() => window.mural.getState().positions);
      await page.reload({ waitUntil: 'networkidle' });
      await ready();
      const second = await page.evaluate(() => window.mural.getState().positions);
      await context.close();

      assert.deepEqual(errors, [], 'erro de página');
      assert.equal(Object.keys(first).length, nodeIds.length);
      const fora = [];
      layout.ids.forEach((id, i) => {
        const p = first[id];
        const xy = mode.coords[i];
        if (!p || p.x !== xy[0] || p.y !== xy[1]) fora.push(id);
      });
      assert.deepEqual(fora, [], mode.nome + ': âncora fora da coordenada');
      const semPosicao = freshIds.filter(id => !first[id]);
      assert.deepEqual(semPosicao, [], 'id novo sem posição');
      const colisao = overlapsOf(first, freshIds);
      assert.deepEqual(colisao, [], mode.nome + ': caixa 225×117');
      const longe = [];
      for (const id of freshIds) {
        const p = first[id];
        let best = Infinity;
        for (const other of neigh.get(id) || []) {
          const q = first[other];
          if (!q) continue;
          best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y));
        }
        if (!(best <= NEAR)) longe.push(id + ':' + best);
      }
      assert.deepEqual(longe, [], mode.nome + ': vizinho acima de 2800 px');
      assert.deepEqual(second, first, mode.nome + ': reabertura moveu posições');
    });
  }
});
