#!/usr/bin/env python3
"""Notícias do mesmo dia e do mesmo tema. Sem rede.

Lê o radar BR e a coleta do dia. Para cada item que não é extra, grava até 8
notícias com o mesmo tema em `relacionadas` e nas fontes. Recalcula tudo:
rodar de novo não duplica URL. Item sem ligação, sem relacionada e sem número
novo fica `_curto`.
"""
from __future__ import annotations

import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Any

from radar_base_br import gancho_incoerente, tokens

LIMITE = 8
TETO_TITULO = 7
LIMITE_FONTES = 12
DF_RARO = 15

_PARAR = {
    'aos', 'nas', 'nos', 'das', 'dos', 'uma', 'uns', 'umas', 'para', 'por', 'com', 'sem',
    'que', 'nao', 'mais', 'como', 'sobre', 'entre', 'ate', 'ser', 'sua', 'seu', 'seus',
    'suas', 'foi', 'sao', 'esta', 'este', 'essa', 'esse', 'pelo', 'pela', 'pelos', 'pelas',
    'num', 'numa', 'isso', 'isto', 'quando', 'onde', 'porque', 'pois', 'mas', 'tambem',
    'muito', 'pouco', 'todo', 'toda', 'todos', 'todas', 'tem', 'ter', 'tinha', 'sido',
    'the', 'and', 'for', 'diz', 'veja', 'quem', 'onde', 'hoje', 'ontem', 'apos', 'antes',
    'durante', 'desde', 'ainda', 'apenas', 'segundo', 'conforme', 'pode', 'podem',
    'propoe', 'propor', 'imposto', 'impostos', 'bilhoes', 'bilhao', 'milhoes', 'milhao',
    'dinheiro', 'aumento', 'aumentar', 'novo', 'nova', 'novos', 'novas',
}


_GENERICOS = {
    'governo', 'governos', 'lula', 'camara', 'senado', 'congresso', 'brasil', 'presidente',
    'ministro', 'ministra', 'deputado', 'deputados', 'federal', 'estado', 'estados', 'uniao',
}



_SIGLAS_ATOR = {'btg', 'xp', 'bb', 'cvm'}
_EMPRESAS = {'qi'}


def _siglas(titulo: str) -> set[str]:
    return {_norm(t) for t in re.findall(r'\b[A-Z]{3,}\b', titulo or '')}


def _norm(texto: str) -> str:
    base = unicodedata.normalize('NFD', texto or '')
    sem = ''.join(c for c in base if unicodedata.category(c) != 'Mn')
    return sem.casefold()


def _stem(token: str) -> str:
    if len(token) >= 6 and token.endswith(('os', 'as')) and sum(c in 'aeiou' for c in token) >= 2:
        return token[:-1]
    return token


def _tokens(texto: str) -> list[str]:
    saida = []
    for token in re.findall(r'[a-z0-9]+', _norm(texto)):
        if len(token) < 4 or token in _PARAR:
            continue
        saida.append(_stem(token))
    return saida


def _proprios(titulo: str) -> set[str]:
    achados = set()
    for token in re.findall(r'\b[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9][A-Z0-9]{1,}\b', titulo or ''):
        achados.add(_norm(token))
    for token in re.findall(r'\b[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç-]{2,}', titulo or ''):
        achados.add(_stem(_norm(token)))
    return {token for token in achados if token not in _PARAR and token not in _GENERICOS and len(token) >= 2}


def _ponte(noticia: dict[str, Any]) -> bool:
    blob = _norm(f"{noticia.get('titulo') or ''} {noticia.get('resumo') or ''}")
    big = 'big tech' in blob or 'bigtech' in blob
    banco = 'tributacao' in blob and 'banco' in blob
    return big and banco


def _tema_ponte(texto: str) -> bool:
    n = _norm(texto)
    return (
        'csll' in n
        or 'ajuste fiscal' in n
        or 'big tech' in n
        or 'pacote fiscal' in n
        or re.search(r'\bbancos\b', n) is not None
    )


def _numero_novo(texto: str) -> bool:
    if re.search(r'R\$\s*\d', texto):
        return True
    if re.search(r'\d+(?:[.,]\d+)?\s*%', texto):
        return True
    return re.search(r'\d+(?:[.,]\d+)?\s*(?:milh|bilh|\bbi\b|\bmi\b)', texto, re.I) is not None


def _extra(item: dict[str, Any]) -> bool:
    if str(item.get('id') or '').startswith('x_'):
        return True
    return isinstance(item.get('fatos'), list) and bool(item.get('fatos'))


def _texto_item(item: dict[str, Any], noticia: dict[str, Any] | None) -> str:
    if noticia:
        return f"{noticia.get('titulo') or ''} {noticia.get('resumo') or ''}"
    return f"{item.get('titulo_pt') or ''} {item.get('titulo') or ''} {item.get('resumo') or ''}"


def _preparar(noticias: list[dict[str, Any]]) -> tuple[dict[str, set[str]], dict[str, set[str]], Counter[str]]:
    raros: dict[str, set[str]] = {}
    proprios: dict[str, set[str]] = {}
    df: Counter[str] = Counter()
    brutos: dict[str, set[str]] = {}
    for noticia in noticias:
        ident = str(noticia.get('id') or '')
        if not ident:
            continue
        tokens = set(_tokens(str(noticia.get('titulo') or '')))
        brutos[ident] = tokens
        proprios[ident] = _proprios(str(noticia.get('titulo') or ''))
        for token in tokens:
            df[token] += 1
    for ident, tokens in brutos.items():
        raros[ident] = {token for token in tokens if df[token] <= DF_RARO}
    return raros, proprios, df


def buscar(
    item: dict[str, Any],
    noticias: list[dict[str, Any]],
    por_id: dict[str, dict[str, Any]],
    raros: dict[str, set[str]],
    proprios: dict[str, set[str]],
) -> list[dict[str, str]]:
    ident = str(item.get('id') or '')
    base = por_id.get(ident)
    titulo_base = str((base or item).get('titulo') or item.get('titulo_pt') or '')
    raro_item = raros.get(ident) or {token for token in _tokens(titulo_base)}
    proprio_item = proprios.get(ident) or _proprios(titulo_base)
    link_item = str(item.get('link') or (base or {}).get('link') or '')
    titulo_hits: list[tuple[int, str, dict[str, Any]]] = []
    for noticia in noticias:
        outro = str(noticia.get('id') or '')
        if not outro or outro == ident:
            continue
        if link_item and str(noticia.get('link') or '') == link_item:
            continue
        comum_raro = raro_item & (raros.get(outro) or set())
        comum_proprio = proprio_item & (proprios.get(outro) or set())
        raro = len(comum_raro)
        proprio = len(comum_proprio)
        # Uma sigla em comum (CSLL, BNDES) basta; duas palavras comuns também.
        comum_titulo = set(_tokens(titulo_base)) & set(_tokens(str(noticia.get('titulo') or '')))
        sigla = any(t in _siglas(titulo_base) and t in _siglas(str(noticia.get('titulo') or '')) for t in comum_titulo)
        # Chaves do tema: siglas do título (menos bancos/corretoras) e nomes de empresas capitalizados.
        chaves = (_siglas(titulo_base) - _SIGLAS_ATOR) | (_proprios(titulo_base) & _EMPRESAS)
        presentes = set(_tokens(str(noticia.get('titulo') or ''))) | _siglas(str(noticia.get('titulo') or '')) | set(re.findall(r'[a-z0-9]+', _norm(str(noticia.get('titulo') or ''))))
        if chaves and not chaves <= presentes:
            continue
        if raro < 2 and proprio < 2 and not sigla:
            continue
        pontos = (raro if raro >= 2 else 0) + (proprio if proprio >= 2 else 0) + (1 if sigla else 0)
        titulo_hits.append((-pontos, outro, noticia))
    titulo_hits.sort(key=lambda row: (row[0], row[1]))
    escolhidos: list[dict[str, Any]] = []
    vistos: set[str] = set()
    teto_titulo = TETO_TITULO - 2 if _tema_ponte(_texto_item(item, base)) else TETO_TITULO
    for _, outro, noticia in titulo_hits[:teto_titulo]:
        escolhidos.append(noticia)
        vistos.add(outro)
    if _tema_ponte(_texto_item(item, base)):
        pontes = [n for n in noticias if _ponte(n) and str(n.get('id') or '') not in vistos and str(n.get('id') or '') != ident]
        pontes.sort(key=lambda n: str(n.get('id') or ''))
        pontes = pontes[:2]
        for noticia in pontes:
            if len(escolhidos) >= LIMITE:
                break
            outro = str(noticia.get('id') or '')
            if not outro or outro in vistos:
                continue
            escolhidos.append(noticia)
            vistos.add(outro)
    saida = []
    for noticia in escolhidos[:LIMITE]:
        saida.append({
            'veiculo': str(noticia.get('veiculo') or '')[:200],
            'titulo': str(noticia.get('titulo') or '')[:300],
            'resumo': re.sub(r'\s+', ' ', str(noticia.get('resumo') or '')).strip()[:600],
            'link': str(noticia.get('link') or ''),
        })
    return saida


def _lado_controlado(ator: dict[str, Any], lig: dict[str, Any]) -> bool:
    """O ator é o polo controlado da ligação, não o controlador."""
    blob = ' '.join([str(ator.get('nome') or ''), *[str(n) for n in (ator.get('nos') or [])]])
    proprios = tokens(blob) - tokens(str(lig.get('de') or ''))
    return bool(proprios) and proprios <= tokens(str(lig.get('para') or ''))


def _podar_atores(ctx: dict[str, Any], descartadas: list[dict[str, Any]], restantes: list[dict[str, Any]]) -> None:
    atores = [a for a in ctx.get('atores') or [] if isinstance(a, dict)]
    if not atores or not descartadas:
        return
    saida = []
    for ator in atores:
        if any(_lado_controlado(ator, lig) for lig in descartadas) and not any(
            _lado_controlado(ator, lig) for lig in restantes
        ):
            continue
        saida.append(ator)
    ctx['atores'] = saida


def _filtrar_ganchos(item: dict[str, Any]) -> None:
    texto = _texto_item(item, None)

    def fica(lig: Any) -> bool:
        return isinstance(lig, dict) and not gancho_incoerente(lig, texto)

    antes = [lig for lig in item.get('ligacoes') or [] if isinstance(lig, dict)]
    item['ligacoes'] = [lig for lig in antes if fica(lig)]
    descartadas = [lig for lig in antes if not fica(lig)]
    ctx = item.get('contexto_base')
    if isinstance(ctx, dict):
        ctx_antes = [lig for lig in ctx.get('ligacoes') or [] if isinstance(lig, dict)]
        ctx['ligacoes'] = [lig for lig in ctx_antes if fica(lig)]
        descartadas.extend(lig for lig in ctx_antes if not fica(lig))
        _podar_atores(ctx, descartadas, list(item['ligacoes']) + list(ctx['ligacoes']))


def _urls_que_ficam(item: dict[str, Any], relacionadas: list[dict[str, str]]) -> set[str]:
    urls = {str(item.get('link') or '')}
    for lig in list(item.get('ligacoes') or []) + list(item.get('hipoteses') or []):
        if not isinstance(lig, dict):
            continue
        for fonte in lig.get('fontes') or []:
            if isinstance(fonte, dict) and fonte.get('url'):
                urls.add(str(fonte['url']))
    ctx = item.get('contexto_base')
    if isinstance(ctx, dict):
        for lig in ctx.get('ligacoes') or []:
            if not isinstance(lig, dict):
                continue
            for fonte in lig.get('fontes') or []:
                if isinstance(fonte, dict) and fonte.get('url'):
                    urls.add(str(fonte['url']))
    for rel in relacionadas:
        if rel.get('link'):
            urls.add(rel['link'])
    urls.discard('')
    return urls


def _anexar_fontes(item: dict[str, Any], relacionadas: list[dict[str, str]]) -> None:
    fontes = [f for f in item.get('fontes_item') or [] if isinstance(f, dict)]
    # Mantém as fontes que o item já tinha, na mesma ordem: a numeração [n] das redações
    # reaproveitadas não pode mudar. As relacionadas entram só no fim.
    vistas = {str(f.get('url') or '') for f in fontes}
    for rel in relacionadas:
        url = rel.get('link') or ''
        if not url.startswith('http') or url in vistas or len(fontes) >= LIMITE_FONTES:
            continue
        vistas.add(url)
        fontes.append({
            'editor': rel.get('veiculo') or '',
            'titulo': (rel.get('titulo') or 'registro')[:300],
            'url': url,
        })
    item['fontes_item'] = fontes


def _curto(item: dict[str, Any], relacionadas: list[dict[str, str]]) -> bool:
    if item.get('ligacoes') or item.get('hipoteses'):
        return False
    if relacionadas:
        return False
    ctx = item.get('contexto_base') if isinstance(item.get('contexto_base'), dict) else {}
    if ctx.get('ligacoes'):
        return False
    return not _numero_novo(_texto_item(item, None))


def enriquecer(doc: dict[str, Any], coleta: dict[str, Any] | list[Any]) -> dict[str, Any]:
    noticias = coleta.get('noticias') if isinstance(coleta, dict) else coleta
    if not isinstance(noticias, list):
        noticias = []
    noticias = [n for n in noticias if isinstance(n, dict)]
    por_id = {str(n.get('id') or ''): n for n in noticias if n.get('id')}
    raros, proprios, _df = _preparar(noticias)
    for item in doc.get('itens') or []:
        if not isinstance(item, dict) or _extra(item):
            continue
        _filtrar_ganchos(item)
        relacionadas = buscar(item, noticias, por_id, raros, proprios)
        item['relacionadas'] = relacionadas
        _anexar_fontes(item, relacionadas)
        if _curto(item, relacionadas) and not str(item.get('redacao') or '').strip():
            item['_curto'] = True
        else:
            item.pop('_curto', None)
    return doc


def main(argv: list[str]) -> int:
    if len(argv) != 4:
        sys.stderr.write('uso: radar_relacionadas.py radar.json coleta.json saida.json\n')
        return 2
    try:
        doc = json.loads(Path(argv[1]).read_text(encoding='utf-8'))
        coleta = json.loads(Path(argv[2]).read_text(encoding='utf-8'))
    except (OSError, json.JSONDecodeError):
        sys.stderr.write('json invalido\n')
        return 1
    if not isinstance(doc, dict):
        sys.stderr.write('json invalido\n')
        return 1
    enriquecer(doc, coleta)
    Path(argv[3]).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv))
