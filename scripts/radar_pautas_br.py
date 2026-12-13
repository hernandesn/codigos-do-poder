#!/usr/bin/env python3
"""Pautas brasileiras que a base ainda não cobre.

Varre a coleta do dia (só leitura) e devolve itens BR mesmo sem nó.
História entra com dois veículos ou um veículo de alto peso.
O contexto da base fica vazio e o item leva aviso base_sem_cobertura.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Any

LIMITE_FONTES = 12
LIMITE_RESUMO = 3900
LIMITE_TITULO_PT = 300
LIMITE_IDS_NOTA = 40
LIMITE_MARCOS = 12
LIMITE_MARCO_DATA = 20
LIMITE_MARCO_FATO = 600
LIMITE_MARCO_FONTE = 120
LIMITE_ATRIBUICOES = 6
LIMITE_ATRIBUICAO = 320
LIMITE_DIVERGENCIAS = 6
LIMITE_DIVERGENCIA = 320
LIMITE_SIGILO = 240

ALTO_PESO = (
    'folha', 'estadao', 'valor', 'globo', 'g1', 'cnn', 'metropole',
    'agencia brasil', 'poder360',
)
NAO_BRASIL = re.compile(
    r'\b(vaticano|papa le[aã]o|santa s[eé]|semeraro|podcast|o assunto)\b|'
    r'#\s*fake|agenda de |leia a agenda|compromissos do presidente|saiba quais|confira os',
    re.I,
)
OPINIAO = re.compile(r'\b(desperdic|rivotril)\b', re.I)
MERCADO = re.compile(
    r'pre[cç]o-alvo|proje[cç][oõ]es|favorito para|execu[cç][aã]o de ordens|monitorados',
    re.I,
)
CRONICA = re.compile(r'^\s*como\b', re.I)
OFICIAL = re.compile(
    r'https?://(?:[\w.-]+\.)*(?:gov\.br|jus\.br|leg\.br)(?:/|$)',
    re.I,
)
STOP = {
    'sobre', 'depois', 'antes', 'ainda', 'entre', 'outros', 'outras', 'quando',
    'onde', 'como', 'para', 'pela', 'pelos', 'pelas', 'esta', 'neste', 'nesta',
    'disse', 'afirma', 'segundo', 'contra', 'desde', 'agora', 'hoje', 'ontem',
    'amanha', 'presidente', 'deputado', 'deputados', 'senado', 'camara',
    'supremo', 'tribunal', 'justica', 'operacao', 'dados', 'projeto', 'publica',
    'noticia', 'relatorio', 'relatorios', 'banco', 'caso', 'federal', 'policia',
    'governo', 'brasil', 'brasileiro', 'brasileira', 'ministro', 'ministros',
    'ministra', 'nacional', 'publico', 'publica', 'estado', 'estados',
    'milhoes', 'bilhoes', 'reais', 'nesta', 'nesta', 'terca', 'quarta', 'feira',
    'segundo', 'primeira', 'primeiro', 'novo', 'nova', 'novos', 'pode', 'podem',
    'sobre', 'apos', 'ate', 'mais', 'menos', 'muito', 'pouco', 'tambem',
    'apenas', 'ainda', 'sendo', 'foram', 'esta', 'estao', 'sera', 'seria',
    'havia', 'tendo', 'fazer', 'feito', 'diz', 'ver', 'veja',
}
ANCORAS = {
    'vorcaro', 'toffoli', 'kassio', 'fachin', 'tanure', 'moraes', 'mendonca',
    'compliance', 'tayaya', 'brb', 'fgc', 'previc', 'bndes', 'huaxin',
    'palmeira', 'sidonio', 'petrobras',
}


def norm(texto: str) -> str:
    base = unicodedata.normalize('NFD', texto or '')
    sem = ''.join(c for c in base if unicodedata.category(c) != 'Mn')
    return sem.casefold()


def _juntar(nomes: list[str]) -> str:
    if not nomes:
        return ''
    if len(nomes) == 1:
        return nomes[0]
    return ', '.join(nomes[:-1]) + ' e ' + nomes[-1]


@dataclass(frozen=True)
class Pauta:
    chave: str
    tema: str
    ordem: int
    topo: bool
    chaves: tuple[str, ...]
    nomes: tuple[str, ...] = ()

    def casa(self, blob: str) -> bool:
        n = norm(blob)
        return any(re.search(chave, n) for chave in self.chaves)


PAUTAS: tuple[Pauta, ...] = (
    Pauta('master', 'Banco Master', 0, True, (
        r'caso master', r'banco master', r'\bvorcaro\b', r'\bbrb\b', r'compliance zero',
    ), (
        'Banco Master', 'Daniel Vorcaro', 'BRB',
        'Alexandre de Moraes', 'Dias Toffoli', 'Kassio Nunes Marques',
    )),
    Pauta('stf', 'STF', 1, True, (
        r'\bstf\b', r'supremo tribunal federal', r'\btoffoli\b', r'\bkassio\b',
        r'nunes marques', r'\bmoraes\b', r'\bfachin\b', r'ministro do stf', r'ministros do stf',
    ), ('STF', 'Alexandre de Moraes', 'Dias Toffoli', 'Kassio Nunes Marques', 'Edson Fachin')),
    Pauta('pf', 'PF', 2, True, (
        r'policia federal', r'\bpf\b', r'operacao compliance',
    ), ('Polícia Federal', 'PF')),
    Pauta('pgr', 'PGR', 3, True, (
        r'\bpgr\b', r'procuradoria-geral da republica', r'procuradoria geral da republica',
    ), ('PGR',)),
    Pauta('bc', 'Banco Central', 4, False, (
        r'banco central', r'\bfgc\b', r'\bcvm\b', r'\bprevic\b',
    ), ('Banco Central', 'FGC', 'CVM', 'Previc')),
    Pauta('tcu', 'TCU', 5, False, (
        r'\btcu\b', r'tribunal de contas da uniao',
    ), ('TCU',)),
    Pauta('congresso', 'Congresso', 6, False, (
        r'ajuste fiscal', r'pacote fiscal', r'\bemendas?\b', r'votacao do ajuste',
    ), ('Congresso',)),
    Pauta('estatais', 'Estatais', 7, False, (
        r'\bpetrobras\b', r'banco do brasil', r'caixa economica',
    ), ('Petrobras', 'Banco do Brasil', 'Caixa Econômica')),
    Pauta('bndes', 'BNDES', 8, False, (
        r'\bbndes\b', r'fundo de pensao', r'fundos de pensao',
    ), ('BNDES',)),
    Pauta('agro', 'Agro', 9, False, (
        r'\bagro\b', r'agroneg', r'mato grosso', r'produtores rurais',
    ), ('Agronegócio', 'Mato Grosso')),
)


def alto_peso(veiculo: str) -> bool:
    n = norm(veiculo)
    return any(marca in n for marca in ALTO_PESO)


def _blob(noticia: dict[str, Any]) -> str:
    return norm(f"{noticia.get('titulo') or ''} {noticia.get('resumo') or ''}")


def _tokens(noticia: dict[str, Any]) -> set[str]:
    return {p for p in re.findall(r'[a-z0-9]{5,}', _blob(noticia)) if p not in STOP}


def _ancoras(noticia: dict[str, Any]) -> set[str]:
    blob = _blob(noticia)
    return {a for a in ANCORAS if re.search(rf'\b{re.escape(a)}\b', blob)}


def _compativel(a: set[str], b: set[str], aa: set[str], bb: set[str]) -> bool:
    if len(a & b) >= 2:
        return True
    return bool(aa & bb)


def _serve(noticia: dict[str, Any], pauta: Pauta) -> bool:
    if noticia.get('regiao') not in (None, '', 'BR'):
        return False
    titulo = str(noticia.get('titulo') or '')
    blob = f"{titulo} {noticia.get('resumo') or ''}"
    if not titulo or not noticia.get('link') or not noticia.get('id'):
        return False
    if NAO_BRASIL.search(blob) or OPINIAO.search(blob) or CRONICA.search(titulo):
        return False
    if MERCADO.search(titulo):
        return False
    if len(re.findall(r'\w+', titulo, flags=re.UNICODE)) < 8:
        return False
    return pauta.casa(blob)


def _agrupar(noticias: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    pais = list(range(len(noticias)))

    def achar(i: int) -> int:
        while pais[i] != i:
            pais[i] = pais[pais[i]]
            i = pais[i]
        return i

    toks = [_tokens(n) for n in noticias]
    ancs = [_ancoras(n) for n in noticias]
    for i in range(len(noticias)):
        for j in range(i + 1, len(noticias)):
            if _compativel(toks[i], toks[j], ancs[i], ancs[j]):
                pais[achar(i)] = achar(j)
    grupos: dict[int, list[dict[str, Any]]] = {}
    for i, noticia in enumerate(noticias):
        grupos.setdefault(achar(i), []).append(noticia)
    return list(grupos.values())


def _qualifica(grupo: list[dict[str, Any]]) -> bool:
    veiculos = {norm(str(n.get('veiculo') or '')) for n in grupo if n.get('veiculo')}
    if len(veiculos) >= 2:
        return True
    return any(alto_peso(str(n.get('veiculo') or '')) for n in grupo)


def _pontos(grupo: list[dict[str, Any]]) -> int:
    veiculos = {norm(str(n.get('veiculo') or '')) for n in grupo if n.get('veiculo')}
    alto = 1 if any(alto_peso(str(n.get('veiculo') or '')) for n in grupo) else 0
    return len(veiculos) * 10 + alto * 5 + len(grupo)


def _representante(grupo: list[dict[str, Any]]) -> dict[str, Any]:
    def chave(noticia: dict[str, Any]) -> tuple[int, int, int, str]:
        titulo = str(noticia.get('titulo') or '')
        return (
            0 if alto_peso(str(noticia.get('veiculo') or '')) else 1,
            0 if re.search(r'\d', titulo) else 1,
            0 if (noticia.get('resumo') or '').strip() else 1,
            str(noticia.get('id') or ''),
        )
    return sorted(grupo, key=chave)[0]


def _nomes_citados(pauta: Pauta, blob: str) -> list[str]:
    n = norm(blob)
    saida = []
    for nome in pauta.nomes:
        alvo = norm(nome)
        partes = [p for p in re.split(r'[^a-z0-9]+', alvo) if len(p) >= 3]
        if any(re.search(rf'\b{re.escape(p)}\b', n) for p in partes):
            saida.append(nome)
        if len(saida) == 8:
            break
    if not saida:
        saida.append(pauta.tema)
    return saida


def _data_iso(valor: str) -> str:
    texto = (valor or '').strip()
    if re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}[+-]\d{2}:\d{2}', texto):
        return texto[:16] + ':00' + texto[16:]
    return texto


def _href(url: str) -> str:
    texto = (url or '').strip()
    if '*' in texto:
        resto = texto.split('*', 1)[1].strip()
        if resto.startswith('http'):
            return resto
    return texto


def _url_ok(url: str) -> bool:
    if not url.startswith('http') or len(url) > 600:
        return False
    return not any(c.isspace() or c in '<>"\'' for c in url)


def _uma_linha(valor: Any, limite: int) -> str:
    texto = re.sub(r'\s+', ' ', '' if valor is None else str(valor)).strip()
    return texto[:limite]


def _norm_url(url: str) -> str:
    return _href(url).rstrip('/')


def sanear_contexto_pesquisa(bruto: Any, fontes: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Linha do tempo, atribuições, divergências e sigilo, com índice em fontes_item.

    O índice casa pela URL. 0 fica quando a fonte não está no item.
    Não é registro da base: o aviso de cobertura segue noutro campo.
    """
    if not isinstance(bruto, dict):
        return None
    mapa: dict[str, int] = {}
    for i, fonte in enumerate(fontes):
        if not isinstance(fonte, dict):
            continue
        url = _norm_url(str(fonte.get('url') or ''))
        if url and url not in mapa:
            mapa[url] = i + 1
    linha = []
    for marco in bruto.get('linha_do_tempo') or []:
        if not isinstance(marco, dict) or len(linha) >= LIMITE_MARCOS:
            continue
        data = _uma_linha(marco.get('data'), LIMITE_MARCO_DATA)
        fato = _uma_linha(marco.get('fato'), LIMITE_MARCO_FATO)
        rotulo = _uma_linha(marco.get('fonte'), LIMITE_MARCO_FONTE)
        if not data or not fato:
            continue
        indice = marco.get('fonte_i')
        if isinstance(indice, bool) or not isinstance(indice, int):
            indice = mapa.get(_norm_url(str(marco.get('url_fonte_principal') or '')), 0)
        if indice < 0 or indice > len(fontes):
            indice = 0
        linha.append({'data': data, 'fato': fato, 'fonte': rotulo, 'fonte_i': indice})
    atribuicoes = []
    for texto in bruto.get('atribuido_pela_imprensa') or []:
        if len(atribuicoes) >= LIMITE_ATRIBUICOES:
            break
        linha_txt = _uma_linha(texto, LIMITE_ATRIBUICAO)
        if linha_txt:
            atribuicoes.append(linha_txt)
    divergencias = []
    for texto in bruto.get('divergencias_nao_resolvidas') or []:
        if len(divergencias) >= LIMITE_DIVERGENCIAS:
            break
        linha_txt = _uma_linha(texto, LIMITE_DIVERGENCIA)
        if linha_txt:
            divergencias.append(linha_txt)
    sigilo = _uma_linha(bruto.get('relatorios_sigilosos'), LIMITE_SIGILO)
    valor = _uma_linha(bruto.get('valor_contrato_resolvido'), 600)
    if not linha and not atribuicoes and not divergencias and not sigilo and not valor:
        return None
    saida = {
        'atribuido_pela_imprensa': atribuicoes,
        'divergencias_nao_resolvidas': divergencias,
        'linha_do_tempo': linha,
        'relatorios_sigilosos': sigilo,
    }
    if valor:
        saida['valor_contrato_resolvido'] = valor
    return saida


def sanear_rotulo(valor: Any) -> str:
    """Texto nosso do rótulo: sem HTML e sem URL, no máximo 200 caracteres."""
    if not isinstance(valor, str):
        return ''
    texto = re.sub(r'<[^>]*>', ' ', valor)
    texto = re.sub(r'&\w+;', ' ', texto)
    texto = re.sub(r'\s+', ' ', texto).strip()
    if not texto or re.search(r'https?://', texto, re.I) or '<' in texto or '>' in texto:
        return ''
    if len(texto) > 200:
        corte = texto[:200].rsplit(' ', 1)[0].strip()
        texto = corte or texto[:200].strip()
    return texto


def _fonte(editor: str, titulo: str, url: str, rotulo: str = '') -> dict[str, str]:
    fonte = {
        'editor': (editor or '')[:200],
        'titulo': (titulo or 'registro')[:300],
        'url': url,
    }
    rot = sanear_rotulo(rotulo)
    if rot:
        fonte['rotulo'] = rot
    return fonte


def _anexar_fonte(
    fontes: list[dict[str, str]],
    vistos: set[str],
    editor: str,
    titulo: str,
    url: str,
    rotulo: str = '',
) -> None:
    href = _href(str(url or ''))
    if not _url_ok(href):
        return
    rot = sanear_rotulo(rotulo)
    if href in vistos:
        if rot:
            for fonte in fontes:
                if fonte.get('url') == href and not fonte.get('rotulo'):
                    fonte['rotulo'] = rot
        return
    if len(fontes) >= LIMITE_FONTES:
        return
    vistos.add(href)
    fontes.append(_fonte(editor, titulo, href, rot))


def item_de_grupo(pauta: Pauta, grupo: list[dict[str, Any]]) -> dict[str, Any] | None:
    base = _representante(grupo)
    link = _href(str(base.get('link') or ''))
    if not _url_ok(link):
        return None
    fontes = [_fonte(str(base.get('veiculo') or ''), str(base.get('titulo') or ''), link)]
    vistos = {link, str(base.get('link') or '')}
    tambem = []
    for noticia in sorted(grupo, key=lambda n: str(n.get('id') or '')):
        url = _href(str(noticia.get('link') or ''))
        if url in vistos or len(fontes) >= LIMITE_FONTES:
            continue
        if not _url_ok(url):
            continue
        vistos.add(url)
        fontes.append(_fonte(str(noticia.get('veiculo') or ''), str(noticia.get('titulo') or ''), url))
        veiculo = str(noticia.get('veiculo') or '')[:200]
        if veiculo and veiculo != base.get('veiculo') and veiculo not in tambem and len(tambem) < 5:
            tambem.append(veiculo)
    blob = '\n'.join(f"{n.get('titulo') or ''} {n.get('resumo') or ''}" for n in grupo)
    nomes = _nomes_citados(pauta, blob)
    quem = [
        {'n_relacoes': 0, 'nome': nome[:300], 'tipo': 'nao_informado'}
        for nome in nomes[:8]
    ]
    resumo = re.sub(r'\s+', ' ', str(base.get('resumo') or '')).strip()
    if len(resumo) > 780:
        resumo = resumo[:780].rsplit(' ', 1)[0]
    veiculos = {norm(str(n.get('veiculo') or '')) for n in grupo if n.get('veiculo')}
    return {
        '_ids': sorted({str(n.get('id')) for n in grupo if n.get('id')}),
        '_ordem': pauta.ordem,
        '_pontos': _pontos(grupo),
        '_promover': bool(pauta.topo and len(veiculos) >= 2),
        '_tema': pauta.tema,
        'aviso': f'base_sem_cobertura:{pauta.tema}',
        'brasileiro': True,
        'contexto_base': {'atores': [], 'ligacoes': [], 'vazio': nomes[:8]},
        'data': _data_iso(str(base.get('data') or '')),
        'fontes_item': fontes,
        'hipoteses': [],
        'id': str(base['id']),
        'ligacoes': [],
        'link': link,
        'quem': quem or [{'n_relacoes': 0, 'nome': pauta.tema, 'tipo': 'nao_informado'}],
        'resumo': resumo,
        'tambem': tambem,
        'titulo': str(base.get('titulo') or '')[:1200],
        'titulo_pt': str(base.get('titulo') or '')[:LIMITE_TITULO_PT],
        'veiculo': str(base.get('veiculo') or '')[:200],
    }


def varrer(coleta: dict[str, Any], pautas: tuple[Pauta, ...] | None = None) -> tuple[list[dict[str, Any]], list[str]]:
    lista = pautas if pautas is not None else PAUTAS
    noticias = [n for n in coleta.get('noticias') or [] if isinstance(n, dict)]
    itens: list[dict[str, Any]] = []
    notas: list[str] = []
    usados: set[str] = set()
    for pauta in lista:
        do_tema = []
        for noticia in noticias:
            ident = str(noticia.get('id') or '')
            if not ident or ident in usados:
                continue
            if not _serve(noticia, pauta):
                continue
            do_tema.append(noticia)
            usados.add(ident)
        if not do_tema:
            continue
        ids = sorted({str(n.get('id')) for n in do_tema if n.get('id')})
        mostra = ids[:LIMITE_IDS_NOTA]
        sufixo = '' if len(ids) <= LIMITE_IDS_NOTA else f'+{len(ids) - LIMITE_IDS_NOTA}'
        notas.append(f"pauta_sem_no:{pauta.tema}:{','.join(mostra)}{sufixo}")
        for grupo in _agrupar(do_tema):
            if not _qualifica(grupo):
                continue
            item = item_de_grupo(pauta, grupo)
            if item is None:
                continue
            itens.append(item)
    return itens, notas


def _veiculos_confirmacao(extra: dict[str, Any]) -> set[str]:
    saida = set()
    for linha in extra.get('confirmacao') or []:
        if isinstance(linha, dict) and linha.get('veiculo'):
            saida.add(norm(str(linha['veiculo'])))
    return {v for v in saida if v}


def _oficial(extra: dict[str, Any]) -> bool:
    if extra.get('oficial') or extra.get('documento_oficial'):
        return True
    links = [str(extra.get('link') or '')]
    for linha in extra.get('confirmacao') or []:
        if not isinstance(linha, dict):
            continue
        if linha.get('oficial') or linha.get('documento_oficial'):
            return True
        links.append(str(linha.get('link') or ''))
    return any(OFICIAL.search(link) for link in links)


def confirmado(extra: dict[str, Any]) -> bool:
    if len(_veiculos_confirmacao(extra)) >= 2:
        return True
    return _oficial(extra)


def _lista_extras(doc: Any) -> list[dict[str, Any]]:
    if isinstance(doc, list):
        return [item for item in doc if isinstance(item, dict)]
    if not isinstance(doc, dict):
        return []
    if isinstance(doc.get('itens'), list):
        return [item for item in doc['itens'] if isinstance(item, dict)]
    if doc.get('id') and (doc.get('confirmacao') is not None or doc.get('fatos') is not None):
        return [doc]
    return []


def _resumo_fatos(fatos: list[dict[str, Any]]) -> str:
    partes = []
    for fato in fatos:
        if not isinstance(fato, dict):
            continue
        texto = re.sub(r'\s+', ' ', str(fato.get('texto') or '')).strip()
        if not texto:
            continue
        marca = str(fato.get('n') or '').strip()
        fonte = str(fato.get('fonte') or '').strip()
        prefixo = ' '.join(p for p in (marca, f'({fonte})' if fonte else '') if p)
        partes.append(f'{prefixo}: {texto}' if prefixo else texto)
    resumo = ' '.join(partes).strip()
    if len(resumo) <= LIMITE_RESUMO:
        return resumo
    return resumo[:LIMITE_RESUMO].rsplit(' ', 1)[0]


def item_de_extra(extra: dict[str, Any]) -> dict[str, Any] | None:
    ident = str(extra.get('id') or '').strip()
    titulo = str(extra.get('titulo') or '').strip()
    veiculo = str(extra.get('veiculo') or '').strip()
    link = _href(str(extra.get('link') or ''))
    if not ident or not titulo or not veiculo or not _url_ok(link):
        return None
    fatos = [f for f in extra.get('fatos') or [] if isinstance(f, dict)]
    etapas = [e for e in extra.get('etapas_anteriores_na_coleta_do_dia') or [] if isinstance(e, dict)]
    ctx_bruto = extra.get('contexto_pesquisa') if isinstance(extra.get('contexto_pesquisa'), dict) else {}
    fontes: list[dict[str, str]] = []
    vistos: set[str] = set()
    tambem = []
    _anexar_fonte(fontes, vistos, veiculo, titulo, link, str(extra.get('rotulo_fonte') or ''))
    for linha in extra.get('confirmacao') or []:
        if not isinstance(linha, dict):
            continue
        _anexar_fonte(
            fontes, vistos,
            str(linha.get('veiculo') or ''),
            str(linha.get('titulo') or titulo),
            str(linha.get('link') or ''),
            str(linha.get('rotulo') or ''),
        )
        nome = str(linha.get('veiculo') or '')[:200]
        if nome and nome != veiculo and nome not in tambem and len(tambem) < 5:
            tambem.append(nome)
    fontes_ctx = [f for f in ctx_bruto.get('fontes') or [] if isinstance(f, dict)]
    marco_urls = {
        _norm_url(str(m.get('url_fonte_principal') or ''))
        for m in ctx_bruto.get('linha_do_tempo') or []
        if isinstance(m, dict)
    }
    marco_urls.discard('')

    def _entrar_ctx(fonte_ctx: dict[str, Any]) -> None:
        _anexar_fonte(
            fontes, vistos,
            str(fonte_ctx.get('veiculo') or ''),
            str(fonte_ctx.get('titulo') or ''),
            str(fonte_ctx.get('link') or ''),
            str(fonte_ctx.get('rotulo') or ''),
        )

    for fonte_ctx in fontes_ctx:
        if _norm_url(str(fonte_ctx.get('link') or '')) in marco_urls:
            _entrar_ctx(fonte_ctx)
    for fonte_ctx in fontes_ctx:
        _entrar_ctx(fonte_ctx)
    for etapa in etapas:
        _anexar_fonte(
            fontes, vistos,
            str(etapa.get('veiculo') or ''),
            str(etapa.get('titulo') or ''),
            str(etapa.get('link') or ''),
        )
    contexto = sanear_contexto_pesquisa(ctx_bruto, fontes) if ctx_bruto else None
    cobertura = extra.get('base_cobertura') if isinstance(extra.get('base_cobertura'), dict) else {}
    aviso = str(cobertura.get('aviso') or '').strip() or 'base_sem_cobertura:Banco Master'
    if not aviso.startswith('base_sem_cobertura:'):
        aviso = 'base_sem_cobertura:Banco Master'
    tema = aviso.split(':', 1)[1]
    blob = titulo + '\n' + '\n'.join(str(f.get('texto') or '') for f in fatos)
    nomes = _nomes_citados(next(p for p in PAUTAS if p.chave == 'master'), blob)
    if tema != 'Banco Master':
        nomes = [tema]
    quem = [{'n_relacoes': 0, 'nome': nome[:300], 'tipo': 'nao_informado'} for nome in nomes[:8]]
    return {
        '_ids': [ident],
        '_ordem': -1,
        '_promover': True,
        '_tema': tema,
        'aviso': aviso,
        'brasileiro': True,
        'contexto_base': {'atores': [], 'ligacoes': [], 'vazio': nomes[:8]},
        **({'contexto_pesquisa': contexto} if contexto else {}),
        'data': _data_iso(str(extra.get('data') or '')),
        'fatos': [
            {'fonte': str(f.get('fonte') or ''), 'n': str(f.get('n') or ''), 'texto': str(f.get('texto') or '')}
            for f in fatos
        ],
        'fontes_item': fontes,
        'hipoteses': [],
        'id': ident[:80],
        'ligacoes': [],
        'link': link,
        'quem': quem,
        'resumo': _resumo_fatos(fatos),
        'tambem': tambem,
        'tema': str(extra.get('tema') or tema)[:200],
        'titulo': titulo[:1200],
        'titulo_pt': (str(extra.get('titulo_radar') or '').strip() or titulo)[:LIMITE_TITULO_PT],
        'veiculo': veiculo[:200],
    }


def ler_extras(doc: Any) -> tuple[list[dict[str, Any]], list[str]]:
    itens = []
    notas = []
    for extra in _lista_extras(doc):
        ident = str(extra.get('id') or '').strip() or '?'
        if not confirmado(extra):
            notas.append(f'extra_sem_confirmacao:{ident}')
            continue
        item = item_de_extra(extra)
        if item is None:
            notas.append(f'extra_invalido:{ident}')
            continue
        itens.append(item)
    return itens, notas


def tema_de(item: dict[str, Any]) -> str:
    aviso = str(item.get('aviso') or '')
    if aviso.startswith('base_sem_cobertura:'):
        return norm(aviso.split(':', 1)[1])
    return norm(str(item.get('_tema') or item.get('tema') or ''))


def ordenar_br(
    extras: list[dict[str, Any]],
    pautas: list[dict[str, Any]],
    entidades: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    cobertos = {tema_de(item) for item in extras if tema_de(item)}
    ids_entidade = {str(item.get('id') or '') for item in entidades}

    def cruza(item: dict[str, Any]) -> bool:
        return bool(set(item.get('_ids') or []) & ids_entidade)

    def coberto(item: dict[str, Any]) -> bool:
        tema = tema_de(item)
        if not tema:
            return False
        return any(tema == outro or tema in outro or outro in tema for outro in cobertos)

    topo = []
    vistos_tema = set()
    candidatos = [
        item for item in pautas
        if item.get('_promover') and not cruza(item) and not coberto(item)
    ]
    for item in sorted(candidatos, key=lambda atual: (int(atual.get('_ordem') or 0), -int(atual.get('_pontos') or 0), str(atual.get('id')))):
        tema = tema_de(item)
        if tema in vistos_tema:
            continue
        vistos_tema.add(tema)
        topo.append(item)
    resto = [
        item for item in pautas
        if item not in topo and not cruza(item) and not coberto(item)
    ]
    resto.sort(key=lambda atual: (int(atual.get('_ordem') or 0), -int(atual.get('_pontos') or 0), str(atual.get('id'))))
    saida = []
    vistos = set()
    for item in extras + topo + entidades + resto:
        ident = str(item.get('id') or '')
        if not ident or ident in vistos:
            continue
        vistos.add(ident)
        saida.append(item)
    return saida


def _sem_acento_foco(texto: str) -> str:
    normal = unicodedata.normalize('NFKD', texto)
    return ''.join(c for c in normal if not unicodedata.combining(c))


_GENERICOS_FOCO = frozenset({
    'pf', 'stf', 'pgr', 'fgc', 'brb', 'folha', 'g1', 'globo', 'valor', 'estadao', 'cnn',
    'federal', 'policia', 'justica', 'banco', 'central', 'segundo', 'relatorio', 'relatorios',
    'operacao', 'caso', 'ministro', 'ministros',
})


def item_prioritario(item: dict[str, Any]) -> bool:
    if item.get('prioritario') is True:
        return True
    if isinstance(item.get('contexto_pesquisa'), dict):
        return True
    if str(item.get('aviso') or '').startswith('base_sem_cobertura:'):
        return True
    return str(item.get('id') or '').startswith('x_')


def blob_item(item: dict[str, Any]) -> str:
    partes = [
        str(item.get('titulo_pt') or ''),
        str(item.get('titulo') or ''),
        str(item.get('resumo') or ''),
        str(item.get('aviso') or ''),
    ]
    for bruto in item.get('quem') or []:
        if isinstance(bruto, dict):
            partes.append(str(bruto.get('nome') or ''))
        elif isinstance(bruto, str):
            partes.append(bruto)
    return '\n'.join(partes)


def _blob_fatos_item(item: dict[str, Any]) -> str:
    partes = [blob_item(item)]
    ctx = item.get('contexto_pesquisa')
    if isinstance(ctx, dict):
        partes.append(str(ctx.get('relatorios_sigilosos') or ''))
        for marco in ctx.get('linha_do_tempo') or []:
            if isinstance(marco, dict):
                partes.append(str(marco.get('fato') or ''))
    for fato in item.get('fatos') or []:
        if isinstance(fato, dict):
            partes.append(str(fato.get('texto') or ''))
    return '\n'.join(partes)


def segunda_frase_prioritaria(item: dict[str, Any]) -> str:
    """2ª frase só com fato que tem fonte no item. Sem meta-comentário de atribuição."""
    n = _sem_acento_foco(_blob_fatos_item(item).casefold())
    sigilo = 'sigilos' in n and 'relatorio' in n
    opina = 'nao opina' in n and ('delito' in n or 'inquerito' in n)
    if sigilo and opina:
        return (
            'São relatórios sigilosos, conhecidos pela imprensa; segundo a Folha, '
            'a PF não opina sobre delitos nem sobre abertura de inquérito.'
        )
    if sigilo:
        return 'São relatórios sigilosos, conhecidos pela imprensa.'
    if opina:
        return 'Segundo a Folha, a PF não opina sobre delitos nem sobre abertura de inquérito.'
    return 'Indícios não são prova nem acusação formal.'


def dia_contingencia_prioritario(item: dict[str, Any]) -> dict[str, str]:
    """Tese e pergunta do item prioritário: fato atribuído à PF, sem afirmar crime."""
    foco = _sem_acento_foco(blob_item(item).casefold())
    segunda = segunda_frase_prioritaria(item)
    if 'moraes' in foco and 'toffoli' in foco:
        primeira = (
            'A PF diz ver indícios sobre Alexandre de Moraes, Dias Toffoli e Kassio Nunes Marques '
            'em relatórios enviados ao STF.'
        )
        # A frase «São relatórios sigilosos…» fica só no item 1 (com [1]); a tese do dia não a repete.
        return {
            'tese': primeira[:400],
            'pergunta': (
                'Que trechos dos relatórios da PF sobre Moraes, Toffoli e Nunes Marques o STF tornará públicos, '
                'e o que Fachin e a PGR decidirão sobre pedir inquérito?'
            ),
        }
    quem = 'o registro'
    for bruto in item.get('quem') or []:
        nome = bruto.get('nome') if isinstance(bruto, dict) else bruto
        chave = _sem_acento_foco(str(nome or '')).casefold()
        if chave and chave not in _GENERICOS_FOCO and len(chave) >= 5:
            quem = str(nome)
            break
    primeira = f'A PF diz ver indícios sobre {quem} no registro do dia.'
    return {
        'tese': f'{primeira} {segunda}'[:400],
        'pergunta': f'Que documento sobre {quem} será tornado público, e qual decisão a PGR anuncia?'[:240],
    }


def limpar_item(item: dict[str, Any]) -> dict[str, Any]:
    prio = item_prioritario(item) or bool(item.get('_promover'))
    limpo = {chave: valor for chave, valor in item.items() if not str(chave).startswith('_')}
    if prio:
        limpo['prioritario'] = True
    return limpo
