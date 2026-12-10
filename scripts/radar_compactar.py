#!/usr/bin/env python3
"""Compacta o JSON bruto do Radar para o payload versão 2.

Só ligações de um salto. Descarta localizador, nota e qualquer campo fora do schema.
`titulo_pt` começa igual a `titulo` (cortado em 300). `fontes_item[0]` é a notícia.
A saída estoura o processo se passar de 250 KB.
"""
from __future__ import annotations

import json
import sys
from typing import Any

from radar_base_br import limitar_contexto
from radar_pautas_br import sanear_contexto_pesquisa

LIMITE_TEXTO = 1200
LIMITE_TITULO_PT = 300
LIMITE_FONTES_ITEM = 12
LIMITE_BYTES = 250 * 1024
ORDEM_GRAU = {'documentado': 0, 'indicado': 1, 'hipotese': 2}


def _fins(texto: str) -> list[int]:
    fins: list[int] = []
    n = len(texto)
    for i, c in enumerate(texto):
        if c not in '.!?…':
            continue
        if c == '.' and 0 < i < n - 1 and texto[i - 1].isdigit() and texto[i + 1].isdigit():
            continue
        if c == '.' and i > 0 and texto[i - 1].isupper() and (i == 1 or not texto[i - 2].isalpha()):
            continue
        prox = texto[i + 1] if i + 1 < n else ''
        if prox and not prox.isspace() and prox not in '”"»\')':
            continue
        fins.append(i)
    return fins


def cortar(valor: Any, limite: int = LIMITE_TEXTO) -> str:
    texto = '' if valor is None else str(valor)
    if len(texto) <= limite:
        return texto
    fins = [i for i in _fins(texto) if i < limite]
    if fins:
        return texto[: fins[-1] + 1].strip()
    espaco = texto.rfind(' ', 0, limite)
    return texto[: espaco if espaco > 40 else limite].strip()


def url_ok(valor: Any) -> str | None:
    if not isinstance(valor, str):
        return None
    if len(valor) < 8 or len(valor) > 600 or any(c.isspace() for c in valor):
        return None
    if not (valor.startswith('https://') or valor.startswith('http://')):
        return None
    if any(c in valor for c in '<>"\''):
        return None
    return valor


def fonte(bruta: Any) -> dict[str, str] | None:
    if not isinstance(bruta, dict):
        return None
    url = url_ok(bruta.get('url'))
    titulo = cortar(bruta.get('titulo') or '')
    if not url or not titulo:
        return None
    editor = bruta.get('editor')
    return {'editor': cortar(editor or ''), 'titulo': titulo, 'url': url}


def ligacao(bruta: Any, grau_padrao: str) -> dict[str, Any] | None:
    if not isinstance(bruta, dict):
        return None
    grau = bruta.get('grau') or grau_padrao
    if grau not in ORDEM_GRAU:
        return None
    de = cortar(bruta.get('de_nome') or bruta.get('de') or '')
    para = cortar(bruta.get('para_nome') or bruta.get('para') or '')
    tipo = cortar(bruta.get('tipo') or '', 80)
    if not de or not para or not tipo:
        return None
    fontes = []
    for bruta_fonte in bruta.get('fontes') or []:
        ok = fonte(bruta_fonte)
        if ok:
            fontes.append(ok)
        if len(fontes) == 3:
            break
    if not fontes:
        return None
    afirmacao = cortar(bruta.get('afirmacao') or '')
    if not afirmacao:
        return None
    peso = bruta.get('peso')
    if isinstance(peso, bool) or not isinstance(peso, (int, float)):
        peso = 0
    return {
        'afirmacao': afirmacao,
        'de': de,
        'estado': cortar(bruta.get('estado') or '', 80),
        'fontes': fontes,
        'grau': grau,
        'limite': cortar(bruta.get('limite') or ''),
        'para': para,
        'periodo': cortar(bruta.get('periodo') or ''),
        'peso': peso,
        'tipo': tipo,
    }


def ordenar(ligacoes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(ligacoes, key=lambda lig: (ORDEM_GRAU[lig['grau']], -lig['peso'], lig['de'], lig['para'], lig['tipo']))


def item(bruto: Any) -> dict[str, Any] | None:
    if not isinstance(bruto, dict):
        return None
    link = url_ok(bruto.get('link'))
    titulo = cortar(bruto.get('titulo') or '')
    veiculo = cortar(bruto.get('veiculo') or '', 200)
    data = cortar(bruto.get('data') or '', 40)
    ident = cortar(bruto.get('id') or '', 80)
    if not link or not titulo or not veiculo or not data or not ident:
        return None
    quem = []
    ligacoes: list[dict[str, Any]] = []
    for ent in (bruto.get('vizinhanca') or {}).values():
        if not isinstance(ent, dict):
            continue
        nome = cortar(ent.get('nome') or '')
        if nome:
            n = ent.get('n_relacoes')
            quem.append({
                'n_relacoes': n if isinstance(n, int) and not isinstance(n, bool) and n >= 0 else 0,
                'nome': nome,
                'tipo': cortar(ent.get('tipo') or 'nao_informado', 80),
            })
        for salto in ent.get('um_salto') or []:
            ok = ligacao(salto, 'documentado')
            if ok:
                ligacoes.append(ok)
    for hip in bruto.get('hipoteses') or []:
        ok = ligacao(hip, 'hipotese')
        if ok:
            ok['grau'] = 'hipotese'
            ligacoes.append(ok)
    escolhidas = ordenar(ligacoes)[:6]
    tambem: list[str] = []
    vistos: set[str] = set()
    for outra in bruto.get('outras_fontes') or []:
        if not isinstance(outra, dict):
            continue
        nome = cortar(outra.get('veiculo') or '', 200)
        if not nome or nome == veiculo or nome in vistos:
            continue
        vistos.add(nome)
        tambem.append(nome)
        if len(tambem) == 5:
            break
    montado = {
        'data': data,
        'hipoteses': [lig for lig in escolhidas if lig['grau'] == 'hipotese'],
        'id': ident,
        'ligacoes': [lig for lig in escolhidas if lig['grau'] != 'hipotese'],
        'link': link,
        'quem': quem[:20],
        'tambem': tambem,
        'titulo': titulo,
        'titulo_pt': cortar(titulo, LIMITE_TITULO_PT),
        'veiculo': veiculo,
    }
    montado['fontes_item'] = fontes_item(montado)
    contexto = sanear_contexto_pesquisa(bruto.get('contexto_pesquisa'), montado['fontes_item'])
    if contexto:
        montado['contexto_pesquisa'] = contexto
    if 'contexto_base' in bruto:
        contexto = limitar_contexto(bruto.get('contexto_base'))
        if contexto is not None:
            montado['contexto_base'] = contexto
    if bruto.get('brasileiro') is True:
        montado['brasileiro'] = True
    aviso = bruto.get('aviso')
    if isinstance(aviso, str) and aviso.startswith('base_sem_cobertura:'):
        montado['aviso'] = cortar(aviso, 120)
    if (
        bruto.get('_promover')
        or bruto.get('prioritario') is True
        or (isinstance(aviso, str) and aviso.startswith('base_sem_cobertura:'))
        or isinstance(bruto.get('contexto_pesquisa'), dict)
        or str(bruto.get('id') or '').startswith('x_')
    ):
        montado['prioritario'] = True
    return montado


def fontes_item(montado: dict[str, Any]) -> list[dict[str, str]]:
    vistos = {montado['link']}
    lista: list[dict[str, str]] = [{
        'editor': montado['veiculo'],
        'titulo': montado['titulo_pt'],
        'url': montado['link'],
    }]
    for lig in list(montado['ligacoes']) + list(montado['hipoteses']):
        for bruta in lig['fontes']:
            url = bruta['url']
            if url in vistos:
                continue
            vistos.add(url)
            lista.append(bruta)
            if len(lista) == LIMITE_FONTES_ITEM:
                return lista
    return lista


def compactar(doc: dict[str, Any]) -> dict[str, Any]:
    contagens = doc.get('base_contagens') or [0, 0, 0]
    if not isinstance(contagens, (list, tuple)) or len(contagens) < 3:
        raise ValueError('base_contagens')
    dia = doc.get('dia')
    gerado = doc.get('gerado_em')
    if not isinstance(dia, str) or not isinstance(gerado, str):
        raise ValueError('dia')
    n = doc.get('n_noticias_pos_filtro')
    if not isinstance(n, int) or isinstance(n, bool):
        n = 0
    itens = []
    for bruto in doc.get('itens') or []:
        ok = item(bruto)
        if ok:
            itens.append(ok)
        if len(itens) == 12:
            break
    return {
        'base': {'entidades': int(contagens[0]), 'fontes': int(contagens[2]), 'relacoes': int(contagens[1])},
        'dia': dia,
        'gerado_em': gerado,
        'itens': itens,
        'n_noticias': n,
        'versao': 2,
    }


def dumps(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        sys.stderr.write('uso: radar_compactar.py entrada.json\n')
        return 2
    with open(argv[1], encoding='utf-8') as arquivo:
        doc = json.load(arquivo)
    if not isinstance(doc, dict):
        sys.stderr.write('json invalido\n')
        return 1
    try:
        payload = compactar(doc)
    except ValueError as exc:
        sys.stderr.write(f'compactacao_invalida:{exc}\n')
        return 1
    bruto = dumps(payload).encode('utf-8')
    if len(bruto) > LIMITE_BYTES:
        sys.stderr.write('compacto acima de 250 KB\n')
        return 1
    sys.stdout.buffer.write(bruto)
    sys.stdout.buffer.write(b'\n')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv))
