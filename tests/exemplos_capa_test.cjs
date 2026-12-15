'use strict';
// Exemplos da capa travados na base publicada (núcleo + extensão) e no mapa-múndi.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { mergeParts } = require('./dados_site.cjs');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

function milhar(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function re(texto) {
  return new RegExp(String(texto).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
}

function decode(s) {
  return String(s).replace(/&nbsp;/g, '\u00a0');
}

const nucleo = JSON.parse(read('dados-nucleo.json'));
const extensao = JSON.parse(read('dados-extensao.json'));
const base = mergeParts(nucleo, extensao);
const mundo = JSON.parse(read('mapa-mundi/dados-mundo.json'));
const html = read('index.html');

const ligacao = new Map(base.conexoes.map(item => [item.id, item]));
const fonte = new Map(base.fontes.map(item => [item.id, item]));

function artigosEx(pagina) {
  return [...pagina.matchAll(/<article\s+class="ex\b[^"]*"[^>]*>[\s\S]*?<\/article>/g)].map(m => m[0]);
}

function porLigacoes(artigos, valor) {
  const achados = artigos.filter(artigo => {
    const m = artigo.match(/\bdata-ligacoes="([^"]*)"/);
    return m && m[1] === valor;
  });
  assert.equal(achados.length, 1, valor);
  return achados[0];
}

function porPergunta(artigos, trecho) {
  const achados = artigos.filter(artigo => artigo.includes(trecho));
  assert.equal(achados.length, 1, trecho);
  return achados[0];
}

function blocos(artigo) {
  const desc = artigo.match(/<div class="ex-desc">([\s\S]*?)<\/div>/);
  assert.ok(desc, 'ex-desc');
  return [...desc[1].matchAll(/<p class="ev-tag[^"]*">([^<]*)<\/p>\s*<blockquote[^>]*>([\s\S]*?)<\/blockquote>/g)]
    .map(m => ({ tag: decode(m[1]), quote: decode(m[2]) }));
}

function blocoCom(artigo, trecho) {
  const achado = blocos(artigo).find(bloco => bloco.quote.includes(trecho));
  assert.ok(achado, trecho);
  return achado;
}

function itensFonte(artigo) {
  const ul = artigo.match(/<ul class="ex-fontes"[^>]*>([\s\S]*?)<\/ul>/);
  assert.ok(ul, 'ex-fontes');
  return [...ul[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map(m => decode(m[1].trim()));
}

function partirFonte(linha) {
  const sep = ' — ';
  const i = linha.indexOf(sep);
  assert.ok(i > 0, linha);
  return { id: linha.slice(0, i), titulo: linha.slice(i + sep.length) };
}

function fontesDas(ids) {
  const idsFonte = new Set();
  for (const id of ids) {
    const item = ligacao.get(id);
    assert.ok(item, id);
    for (const idFonte of item.fontes || []) idsFonte.add(idFonte);
  }
  return idsFonte;
}

function dataPt(inicio) {
  const m = String(inicio).match(/^(\d{4})-(\d{2})-(\d{2})/);
  assert.ok(m, 'inicio ' + inicio);
  return Number(m[3]) + '/' + Number(m[2]) + '/' + m[1];
}

const artigos = artigosEx(html);

test('Soros/Lula: ligações diretas, imprensa atribuída e títulos das fontes', () => {
  const artigo = porLigacoes(artigos, 'SL01 SL03 SL04 SL14 SL15');
  const texto = decode(artigo);
  assert.match(artigo, /qual a ligação de Soros e Lula\?/);
  assert.equal(artigo.includes('ex-honesto'), false);
  assert.equal(/supostas/i.test(texto), false);
  assert.equal(texto.includes('Lula não está na base'), false);
  assert.equal(texto.includes('Não há registro de comemoração'), false);
  assert.match(artigo, /aria-label="Fontes consultadas"/);

  const ids = artigo.match(/\bdata-ligacoes="([^"]*)"/)[1].split(/\s+/);
  for (const id of ids) assert.ok(ligacao.has(id), id);

  const diretas = base.conexoes.filter(item => {
    const pontas = [item.origem, item.destino];
    const soros = pontas.includes('george_soros') || pontas.includes('alex_soros');
    const lula = pontas.includes('luiz_inacio_lula_da_silva');
    return soros && lula;
  }).map(item => item.id);
  assert.deepEqual([...diretas].sort(), [...ids].sort());
  for (const id of ids) {
    const tipo = ligacao.get(id).tipo;
    assert.ok(tipo === 'posicionamento_publico' || tipo === 'encontro_documentado', id + ' ' + tipo);
  }

  const sl15 = ligacao.get('SL15');
  assert.equal(sl15.confianca, 'media');
  assert.equal(sl15.origem, 'alex_soros');
  assert.ok((sl15.fontes || []).includes('SL-F16'));
  assert.equal(fonte.get('SL-F16').editor, 'Gazeta do Povo');
  assert.match(texto, /segundo a Gazeta do Povo/);
  assert.match(texto, /não está entre as fontes/);

  for (const id of ['SL01', 'SL03', 'SL04', 'SL14']) {
    for (const idFonte of ligacao.get(id).fontes) {
      const editor = fonte.get(idFonte).editor;
      if (idFonte === 'SL-F06') assert.equal(editor, 'Folha Online', idFonte);
      else assert.equal(editor, 'Folha de S.Paulo', id + ' ' + idFonte);
    }
  }
  assert.match(texto, /segundo a Folha de S.Paulo/);
  for (const trecho of ['publicação atribuída a Alex Soros', 'contra o Brasil «vão sair pela culatra»', '«mais popular»', '«um problemão»', 'Lula eleito', 'confiança média, atribuído']) {
    assert.ok(texto.includes(trecho), trecho);
  }
  assert.equal(/Alex Soros publicou/.test(texto), false);
  assert.match(ligacao.get('SL14').afirmacao, /contra o Brasil «vão sair pela culatra»/);
  assert.match(ligacao.get('SL14').afirmacao, /«mais popular»/);
  assert.match(ligacao.get('SL03').afirmacao, /presidente eleito/);
  assert.match(ligacao.get('SL03').afirmacao, /«um problemão»/);
  assert.match(ligacao.get('SL01').afirmacao, /apostavam contra o real/);
  for (const id of ['SL01', 'SL03', 'SL04', 'SL14']) assert.equal(ligacao.get(id).confianca, 'media', id);

  for (const id of ['SL04', 'SL14', 'SL15']) {
    assert.ok(texto.includes(dataPt(ligacao.get(id).inicio)), id + ' ' + ligacao.get(id).inicio);
  }
  assert.ok(base.nos.some(no => no.id === 'luiz_inacio_lula_da_silva'));

  const linhas = itensFonte(artigo);
  const permitidas = fontesDas(ids);
  assert.deepEqual(linhas.map(partirFonte).map(item => item.id), [
    'SL-F16', 'SL-F13', 'SL-F06', 'SL-F05', 'SL-F04', 'SL-F03', 'SL-F01',
  ]);
  for (const linha of linhas) {
    const item = partirFonte(linha);
    assert.ok(permitidas.has(item.id), item.id);
    assert.equal(item.titulo, fonte.get(item.id).titulo, item.id);
  }
});

test('IBEC/IBAD: confiança da etiqueta bate com a ligação e B10 saiu', () => {
  const artigo = porLigacoes(artigos, 'E229 PR4-E014 PR4-E015');
  const texto = decode(artigo);
  assert.match(artigo, /Existe ligação documentada entre o IBEC e o IPES ou o IBAD/);
  const ids = artigo.match(/\bdata-ligacoes="([^"]*)"/)[1].split(/\s+/);
  for (const id of ids) assert.ok(ligacao.has(id), id);

  const e014 = ligacao.get('PR4-E014');
  assert.equal(e014.origem, 'ibec');
  assert.equal(e014.destino, 'ipes');
  assert.equal(e014.confianca, 'media');
  const media = blocoCom(artigo, 'Richard Aldrich');
  assert.match(media.tag, /confiança média/);

  const e015 = ligacao.get('PR4-E015');
  assert.equal(e015.origem, 'ibec');
  assert.equal(e015.destino, 'ibad');
  assert.equal(e015.confianca, 'baixa');
  assert.match(texto, /teria contato/);
  const baixa = blocoCom(artigo, 'teria contato');
  assert.match(baixa.tag, /confiança baixa/);
  const decreto = blocoCom(artigo, 'Decreto 52.425');
  assert.match(decreto.tag, /fato documentado/);
  assert.match(ligacao.get('E229').afirmacao, /Decreto 52\.425/);
  assert.match(texto, /c\. 1962–1965/);
  assert.equal(e014.periodo, 'c.1962–1965');
  assert.match(texto, /OCR é truncado/);
  assert.match(e014.limite, /OCR truncado/);
  assert.match(e015.limite, /redação condicional/);

  const e229 = ligacao.get('E229');
  assert.equal(e229.confianca, 'alta');
  assert.equal(e229.destino, 'ibad');
  assert.ok((e229.fontes || []).includes('B18'));

  assert.equal(texto.includes('não diretamente com IPES'), false);
  assert.equal(texto.includes('não documenta ligação direta entre IPES'), false);
  assert.equal(texto.includes('B10'), false);

  const linhas = itensFonte(artigo);
  const permitidas = fontesDas(ids);
  for (const linha of linhas) {
    const item = partirFonte(linha);
    assert.ok(permitidas.has(item.id), item.id);
    assert.equal(item.titulo, fonte.get(item.id).titulo, item.id);
    assert.notEqual(item.id, 'B10');
  }
  assert.deepEqual(linhas.map(partirFonte).map(item => item.id), ['PR1-NF22', 'B18']);
});

test('Rockefeller/Itaú: o bloco de 1972 fica em confiança baixa', () => {
  const artigo = porPergunta(artigos, 'rockefellers com o itau');
  const pr2 = ligacao.get('PR2-E009');
  assert.ok(pr2, 'PR2-E009');
  assert.equal(pr2.confianca, 'baixa');
  const bloco = blocoCom(artigo, '1972');
  assert.match(bloco.tag, /confiança baixa, fontes divergentes/);
  for (const trecho of ['Deltec (20%)', 'Ibec (19%)', 'em 1968', 'fonte primária dos percentuais']) assert.ok(bloco.quote.includes(trecho), trecho);
  assert.match(pr2.afirmacao, /Deltec \(20%\)/);
  assert.match(pr2.limite, /1968/);
  assert.deepEqual(pr2.fontes, ['PR2-NF06', 'PR2-NF16']);
  const nf16 = fonte.get('PR2-NF16');
  const linha16 = itensFonte(artigo).map(partirFonte).find(item => item.id === 'PR2-NF16');
  assert.ok(linha16, 'PR2-NF16 na lista visível');
  assert.equal(linha16.titulo, nf16.titulo);
  assert.equal(decode(artigo).includes('de 1947 a 1972'), false);
  assert.equal(nf16.editor, 'Instituto Moreira Salles');
});

test('percurso do Brasil e a seção #base usam os totais publicados', () => {
  const percurso = html.match(/<article class="percurso"[\s\S]*?<\/article>/);
  assert.ok(percurso, 'percurso');
  const passos = [...percurso[0].matchAll(/<li class="passo">([\s\S]*?)<\/li>/g)].map(m => decode(m[1]));
  assert.equal(passos.length, 3);

  const br = mundo.paises.BR;
  const paises = Object.keys(br.ligacoes).length;
  assert.match(passos[0], new RegExp('(^|[^0-9])' + re(br.fichas.length + ' fichas, ' + paises + ' países ligados').source));

  const eua = br.ligacoes.US;
  const total = eua.s + eua.t + eua.p;
  assert.match(passos[1], new RegExp('(^|[^0-9])' + re(
    total + ' ligações, ' + eua.s + ' de confiança alta, ' + eua.t + ' de média, ' + eua.p + ' de baixa, anunciada ou rascunho'
  ).source));

  const legendas = [...percurso[0].matchAll(/<figcaption>([\s\S]*?)<\/figcaption>/g)].map(m => m[1]);
  assert.equal(legendas.length, 3);
  for (const legenda of legendas) assert.match(legenda, /Captura de arquivo/);

  const secao = html.slice(html.indexOf('id="base"'), html.indexOf('id="exemplos"'));
  assert.match(secao, /Imagem de arquivo/);
  assert.match(secao, re(milhar(base.nos.length) + ' fichas'));
  assert.match(secao, re(milhar(base.conexoes.length) + ' ligações'));
  assert.match(secao, re(milhar(base.fontes.length) + ' fontes'));

  assert.match(html, re('<li><b>' + milhar(base.nos.length) + '</b> fichas</li>'));
  assert.match(html, re('<li><b>' + milhar(base.conexoes.length) + '</b> ligações</li>'));
  assert.match(html, re('<li><b>' + milhar(base.fontes.length) + '</b> fontes</li>'));
});
