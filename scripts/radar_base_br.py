#!/usr/bin/env python3
"""Contexto da base para um item brasileiro. Só leitura.

Cada ator da notícia vira nó e arestas de um salto. O segundo salto só entra
por um vizinho que já seja estrutura desse ator e compartilhe nome com ele.
Caso de outra parte (Cade do Itaú na notícia da CSN, crédito da Abril na CSLL)
não entra. Nome sem nó vai para `vazio`.
"""
from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any

BASE_PADRAO = Path('/workspace/deploy-6pacotes-20261125/pesquisa/dados/base-investigativa.json')
APELIDOS_PADRAO = Path('/workspace/codigos-do-poder/analise-diaria/apelidos.json')

LIMITE_ATORES = 6
LIMITE_LIGACOES = 4
LIMITE_VAZIO = 8
LIMITE_NOS = 4
LIMITE_NOME = 80
LIMITE_NO = 120

EXTRAS: dict[str, list[str]] = {
    'cade': ['Cade', 'CADE'],
    'meta': ['Meta'],
    'itau_unibanco': ['Itaú', 'Itau', 'Itaú Unibanco'],
    'itausa': ['Itaúsa', 'Itausa'],
    'iupar': ['IUPAR'],
    'btg_pactual': ['BTG', 'BTG Pactual'],
    'btg_holding': ['BTG Pactual Holding'],
    'andre_esteves': ['André Esteves', 'Andre Esteves'],
    't11o_bndes': ['BNDES'],
    't11o_bndespar': ['BNDESPAR'],
}
ROTULO = {
    'itau_unibanco': 'Itaú',
    'itausa': 'Itaúsa',
    'iupar': 'IUPAR',
    'btg_pactual': 'BTG Pactual',
    'btg_holding': 'BTG Pactual Holding',
    'andre_esteves': 'André Esteves',
    't11o_bndes': 'BNDES',
    't11o_bndespar': 'BNDESPAR',
    'meta': 'Meta',
    'cade': 'Cade',
}
CONTEXTO_PADRAO = {
    'meta': [
        'Facebook', 'Instagram', 'WhatsApp', 'Zuckerberg', 'big tech', 'Big Tech',
        'Platforms', 'rede social', 'redes sociais',
    ],
}
GRUPOS_IDS = {
    'btg_ator': ('btg_pactual', 'btg_holding', 'andre_esteves'),
    'bancos': ('itau_unibanco', 'itausa', 'iupar'),
    'bndes': ('t11o_bndes', 't11o_bndespar'),
    'bigtech': ('meta',),
    'cade': ('cade',),
}
VAZIO_FORCADO = {
    'csn': ('CSN', 'Steinbruch', 'Huaxin'),
    'qi': ('QI Tech',),
    'sidonio': ('Sidônio Palmeira',),
    'emendas': ('emendas parlamentares',),
}
POLOS_ALHEIOS = ('rothschild', 'guttmacher', 'stavridis', 'wexner', 'ipas', 'ippf')
PARADAS = {
    'na', 'no', 'em', 'de', 'da', 'do', 'os', 'as', 'um', 'uma', 'para', 'por',
    'com', 'sem', 'holding', 'grupo', 'banco',
}
BANIDO = re.compile(r'fam[ií]lia|family', re.I)
ESTRUTURA = ('controle', 'particip', 'subsidi', 'acion', 'propriedade')


def norm(texto: str) -> str:
    base = unicodedata.normalize('NFD', texto or '')
    sem = ''.join(c for c in base if unicodedata.category(c) != 'Mn')
    return sem.casefold()


def presente(frase: str, texto: str) -> bool:
    alvo = norm(frase).strip()
    if len(alvo) < 3:
        return False
    return re.search(rf'(?<![a-z0-9]){re.escape(alvo)}s?(?![a-z0-9])', norm(texto)) is not None


def tokens(nome: str) -> set[str]:
    return {
        t for t in re.split(r'[^a-z0-9]+', norm(nome))
        if len(t) >= 4 and t not in PARADAS
    }


def titulo_fonte_pt(titulo: str) -> str:
    texto = re.sub(r'\bchairman\b', '', titulo or '', flags=re.I)
    texto = re.sub(r'\s+[—–-]\s+e\s+', ' — ', texto)
    texto = re.sub(r'\s{2,}', ' ', texto)
    texto = re.sub(r'\s+[—–-]\s*$', '', texto).strip(' —–-')
    return texto.strip() or (titulo or '').strip()


def glossario(texto: str) -> str:
    return re.sub(r'\bchairman\b', 'presidente do conselho', texto or '', flags=re.I)


def grupos_de(texto: str) -> set[str]:
    n = norm(texto)
    grupos = set()
    if re.search(r'\bcsn\b|steinbruch|huaxin', n):
        grupos.add('csn')
    if re.search(r'qi tech', n):
        grupos.add('qi')
    if re.search(r'sidonio|palmeira', n):
        grupos.add('sidonio')
    if re.search(r'\bbtg\b', n) and not re.search(r'\bdiz btg\b', n):
        if re.search(r'sidonio|palmeira|esteves|convite|holding', n) or 'btg pactual' in n:
            grupos.add('btg_ator')
    if re.search(r'\bcsll\b|itausa|\biupar\b', n) or (
        re.search(r'ita[u]', n) and re.search(r'santander|bradesco|lucro|holding', n)
    ):
        grupos.add('bancos')
    if re.search(r'big tech|plataformas', n):
        grupos.add('bigtech')
    if re.search(r'\bemendas?\b', n):
        grupos.add('emendas')
    if re.search(r'\bbndes\b', n) and ('qi' in grupos or re.search(r'financi|capta', n)):
        grupos.add('bndes')
    if re.search(r'\bcade\b', n):
        grupos.add('cade')
    return grupos


def _cortar(texto: str, limite: int) -> str:
    texto = re.sub(r'\s+', ' ', texto or '').strip()
    if len(texto) <= limite:
        return texto
    espaco = texto.rfind(' ', 0, limite)
    return texto[: espaco if espaco > 40 else limite].rstrip(' ,;:')


class Indice:
    def __init__(self, doc: dict[str, Any], apelidos: list[dict[str, Any]] | None = None):
        self.nos = {n['id']: n for n in doc.get('nos') or [] if isinstance(n, dict) and n.get('id')}
        self.fontes = {f['id']: f for f in doc.get('fontes') or [] if isinstance(f, dict) and f.get('id')}
        self.por_no: dict[str, list[dict[str, Any]]] = {}
        for conexao in doc.get('conexoes') or []:
            if not isinstance(conexao, dict):
                continue
            for lado in (conexao.get('origem'), conexao.get('destino')):
                if isinstance(lado, str):
                    self.por_no.setdefault(lado, []).append(conexao)
        self.apelido: dict[str, dict[str, Any]] = {}
        self.frases: dict[str, list[str]] = {ident: [str(no.get('nome') or ident)] for ident, no in self.nos.items()}
        for ent in apelidos or []:
            if not isinstance(ent, dict) or not ent.get('id'):
                continue
            ident = str(ent['id'])
            self.apelido[ident] = ent
            for ap in ent.get('apelidos') or []:
                if isinstance(ap, dict) and ap.get('t'):
                    self.frases.setdefault(ident, []).append(str(ap['t']))
            if ent.get('nome_busca'):
                self.frases.setdefault(ident, []).append(str(ent['nome_busca']))
            for sigla in ent.get('siglas') or []:
                if isinstance(sigla, str) and sigla.strip():
                    self.frases.setdefault(ident, []).append(sigla.strip())
        for ident, extras in EXTRAS.items():
            if ident in self.nos:
                self.frases.setdefault(ident, []).extend(extras)

    def nome(self, ident: str) -> str:
        no = self.nos.get(ident) or {}
        return str(no.get('nome') or ident)

    def permite(self, ident: str, texto: str) -> bool:
        ent = self.apelido.get(ident)
        exigido = []
        if ent is not None:
            exigido = [x for x in ent.get('contexto_exigido') or [] if isinstance(x, str) and x.strip()]
        elif ident in CONTEXTO_PADRAO:
            exigido = CONTEXTO_PADRAO[ident]
        if not exigido:
            return True
        return any(norm(item) in norm(texto) or presente(item, texto) for item in exigido)

    def alias_exato(self, termo: str) -> str | None:
        alvo = norm(termo)
        for ident, frases in self.frases.items():
            if any(norm(frase) == alvo for frase in frases):
                return ident
        return None

    def montar(self, conexao: dict[str, Any]) -> dict[str, Any] | None:
        conf = norm(str(conexao.get('confianca') or 'alta'))
        if conf not in ('alta', 'high', ''):
            return None
        origem = str(conexao.get('origem') or '')
        destino = str(conexao.get('destino') or '')
        de = self.nome(origem)
        para = self.nome(destino)
        tipo = str(conexao.get('tipo') or '')[:80]
        afirmacao = glossario(str(conexao.get('afirmacao') or '').strip())
        if not de or not para or not tipo or not afirmacao or BANIDO.search(afirmacao):
            return None
        if any(p in norm(de) or p in norm(para) for p in POLOS_ALHEIOS):
            return None
        fontes = []
        for fid in conexao.get('fontes') or []:
            bruta = self.fontes.get(fid)
            if not bruta:
                continue
            url = bruta.get('url')
            titulo = bruta.get('titulo') or ''
            if not isinstance(url, str) or not url.startswith('http') or not titulo:
                continue
            if len(url) > 600 or any(c.isspace() for c in url):
                continue
            fontes.append({
                'editor': str(bruta.get('editor') or '')[:200],
                'titulo': titulo_fonte_pt(str(titulo))[:300],
                'url': url,
            })
            if len(fontes) == 2:
                break
        if not fontes:
            return None
        peso = conexao.get('intensidade')
        if isinstance(peso, bool) or not isinstance(peso, (int, float)):
            peso = 1
        return {
            'afirmacao': afirmacao[:1200],
            'de': de[:300],
            'estado': str(conexao.get('estado') or 'retrato_documental')[:80] or 'retrato_documental',
            'fontes': fontes,
            'grau': 'documentado',
            'limite': str(conexao.get('limite') or '')[:1200],
            'para': para[:300],
            'periodo': str(conexao.get('periodo') or '')[:200],
            'peso': peso,
            'tipo': tipo,
            '_origem': origem,
            '_destino': destino,
            '_id': conexao.get('id'),
        }


def estrutural(tipo: str) -> bool:
    return any(p in norm(tipo) for p in ESTRUTURA)


def caso_compativel(indice: Indice, caso: str, texto: str) -> bool:
    n = norm(texto)
    if caso == 'caso_op07':
        if not re.search(r'concentra|fusao|associac', n):
            return False
        return re.search(r'ita[u]|unibanco', n) is not None
    if caso == 'caso_op43':
        return re.search(r'\babril\b|\bexame\b', n) is not None
    if caso == 'caso_op45':
        return re.search(r'americanas|\b3g\b|lemann', n) is not None
    partes = []
    for conexao in indice.por_no.get(caso, []):
        outro = conexao.get('destino') if conexao.get('origem') == caso else conexao.get('origem')
        if isinstance(outro, str) and outro != 'cade':
            partes.append(indice.nome(outro))
    return any(presente(parte, texto) for parte in partes if parte)


def gancho_incoerente(lig: dict[str, Any], texto: str) -> bool:
    """Controle ou subsidiária cujo lado controlado não é o ator da notícia.

    O polo `para` fica se um token próprio dele (fora os do polo `de`) aparece no texto.
    Participação não entra: Itaúsa → Itaú segue. IUPAR → Itaú segue porque «Itaú» está na notícia.
    BNDES → BNDESPAR cai: «participações» e «BNDESPAR» não estão no financiamento.
    """
    tipo = norm(str(lig.get('tipo') or ''))
    if 'controle' not in tipo and 'subsidi' not in tipo:
        return False
    proprios = tokens(str(lig.get('para') or '')) - tokens(str(lig.get('de') or ''))
    if not proprios:
        return False
    base = norm(texto)
    return not any(re.search(rf'(?<![a-z0-9]){re.escape(tok)}(?![a-z0-9])', base) for tok in proprios)


def _aceitavel(lig: dict[str, Any], texto: str, indice: Indice) -> bool:
    if gancho_incoerente(lig, texto):
        return False
    for lado in (lig['_origem'], lig['_destino']):
        if isinstance(lado, str) and lado.startswith('caso_') and not caso_compativel(indice, lado, texto):
            return False
        if lado == 'abril_banks_creditors' and not re.search(r'\babril\b', norm(texto)):
            return False
    # E. Johnston não está na notícia de CSLL; a frase só repete o controle compartilhado.
    if 'johnston' in norm(str(lig.get('afirmacao') or '')):
        return False
    return True


def _no_grupo(origem: str, destino: str, seeds: set[str], texto: str, indice: Indice) -> bool:
    """A aresta fica se as duas pontas são do grupo, se a outra está na notícia, ou se o nome repete o da semente."""
    if origem in seeds and destino in seeds:
        return True
    seed = origem if origem in seeds else destino if destino in seeds else ''
    outro = destino if origem in seeds else origem
    if not seed:
        return False
    if presente(indice.nome(outro), texto):
        return True
    return bool(tokens(indice.nome(seed)) & tokens(indice.nome(outro)))


def ligacoes_de_sementes(indice: Indice, seeds: set[str], texto: str) -> list[dict[str, Any]]:
    """Um salto a partir da semente. O segundo só se o vizinho for estrutura e o polo distante repetir um token do nome."""
    primeiros: list[dict[str, Any]] = []
    vistos: set[Any] = set()
    vizinhos: set[str] = set()

    def por(conexao: dict[str, Any], segundo: bool) -> None:
        cid = conexao.get('id')
        if cid in vistos:
            return
        lig = indice.montar(conexao)
        if lig is None or not _aceitavel(lig, texto, indice):
            return
        origem, destino = lig['_origem'], lig['_destino']
        if not estrutural(str(conexao.get('tipo') or '')):
            return
        if not segundo and not _no_grupo(origem, destino, seeds, texto, indice):
            return
        if segundo:
            perto = origem if origem in vizinhos else destino
            longe = destino if origem in vizinhos else origem
            if perto not in vizinhos or perto in seeds or longe in seeds or longe in vizinhos:
                return
            if not any(tokens(indice.nome(seed)) & tokens(indice.nome(longe)) for seed in seeds):
                return
        chave = (norm(lig['de']), norm(lig['para']))
        if chave in vistos:
            return
        vistos.add(cid)
        vistos.add(chave)
        primeiros.append(lig)
        vizinhos.add(origem)
        vizinhos.add(destino)

    for seed in seeds:
        for conexao in indice.por_no.get(seed, []):
            por(conexao, False)
    for vizinho in list(vizinhos):
        if vizinho in seeds:
            continue
        for conexao in indice.por_no.get(vizinho, []):
            por(conexao, True)
    primeiros.sort(key=lambda lig: (-lig['peso'], lig['de'], lig['para']))
    return primeiros[:LIMITE_LIGACOES]


def _sem_interno(lig: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in lig.items() if not str(k).startswith('_')}


def edge_bndespar(indice: Indice) -> dict[str, Any] | None:
    for conexao in indice.por_no.get('t11o_bndes', []):
        pontas = {conexao.get('origem'), conexao.get('destino')}
        if pontas == {'t11o_bndes', 't11o_bndespar'} and 'controle' in norm(str(conexao.get('tipo') or '')):
            lig = indice.montar(conexao)
            if lig:
                return lig
    return None


def recuperar(
    texto: str,
    doc: dict[str, Any] | None,
    apelidos: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    indice = Indice(doc or {}, apelidos)
    grupos = grupos_de(texto)
    seeds: set[str] = set()
    for grupo, ids in GRUPOS_IDS.items():
        if grupo not in grupos:
            continue
        for ident in ids:
            if ident not in indice.nos:
                continue
            # IUPAR só entra pelo apelido se o texto disser «IUPAR». Na CSLL do Itaú a participação
            # de 51,71% é o contexto do grupo, mesmo sem o nome na manchete.
            if indice.permite(ident, texto) or (grupo == 'bancos' and ident == 'iupar'):
                seeds.add(ident)
    ligs: list[dict[str, Any]] = []
    if 'bndes' in grupos:
        uma = edge_bndespar(indice)
        if uma and not gancho_incoerente(uma, texto):
            ligs.append(uma)
        seeds -= {'t11o_bndes', 't11o_bndespar'}
    ja = {(norm(lig['de']), norm(lig['para'])) for lig in ligs}
    for lig in ligacoes_de_sementes(indice, seeds, texto):
        chave = (norm(lig['de']), norm(lig['para']))
        if chave in ja:
            continue
        ja.add(chave)
        ligs.append(lig)
        if len(ligs) == LIMITE_LIGACOES:
            break
    atores = []
    ids_ator = set(seeds)
    if any(lig.get('_origem') == 't11o_bndes' or lig.get('_destino') == 't11o_bndespar' for lig in ligs):
        ids_ator.update({'t11o_bndes', 't11o_bndespar'})
    for ident in ('itau_unibanco', 'iupar', 'itausa', 'btg_pactual', 'andre_esteves', 'btg_holding', 'meta', 'cade', 't11o_bndes', 't11o_bndespar'):
        if ident not in ids_ator or ident not in indice.nos:
            continue
        atores.append({
            'nome': ROTULO.get(ident, indice.nome(ident))[:LIMITE_NOME],
            'nos': [_cortar(indice.nome(ident), LIMITE_NO)],
        })
        if len(atores) == LIMITE_ATORES:
            break
    vazio: list[str] = []
    for grupo, nomes in VAZIO_FORCADO.items():
        if grupo not in grupos:
            continue
        for nome in nomes:
            achado = indice.alias_exato(nome)
            if achado and achado in indice.nos and indice.permite(achado, texto):
                continue
            if nome not in vazio:
                vazio.append(nome)
    if 'bancos' in grupos:
        for nome in ('Santander', 'Bradesco'):
            if not presente(nome, texto):
                continue
            achado = indice.alias_exato(nome)
            if achado and achado in indice.nos and achado != 'abril_banks_creditors':
                continue
            if nome not in vazio:
                vazio.append(nome)
    if 'bigtech' in grupos and 'meta' not in ids_ator and not any(a['nome'] == 'Meta' for a in atores):
        if 'big techs' not in vazio:
            vazio.append('big techs')
    return limitar_contexto({
        'atores': atores,
        'ligacoes': [_sem_interno(lig) for lig in ligs],
        'vazio': vazio,
    }) or {'atores': [], 'ligacoes': [], 'vazio': []}


def limitar_contexto(bruto: Any) -> dict[str, Any] | None:
    """Corta o contexto no limite do schema. None se a forma não é objeto."""
    if not isinstance(bruto, dict):
        return None
    atores = []
    for ator in bruto.get('atores') or []:
        if not isinstance(ator, dict):
            continue
        nome = _cortar(str(ator.get('nome') or ''), LIMITE_NOME)
        if not nome:
            continue
        nos = []
        for no in ator.get('nos') or []:
            texto = _cortar(str(no or ''), LIMITE_NO)
            if texto and texto not in nos:
                nos.append(texto)
            if len(nos) == LIMITE_NOS:
                break
        atores.append({'nome': nome, 'nos': nos})
        if len(atores) == LIMITE_ATORES:
            break
    ligacoes = []
    for lig in bruto.get('ligacoes') or []:
        if not isinstance(lig, dict):
            continue
        grau = lig.get('grau') or 'documentado'
        if grau not in ('documentado', 'indicado', 'hipotese'):
            continue
        de = _cortar(str(lig.get('de') or ''), 300)
        para = _cortar(str(lig.get('para') or ''), 300)
        tipo = _cortar(str(lig.get('tipo') or ''), 80)
        afirmacao = _cortar(str(lig.get('afirmacao') or ''), 1200)
        if not de or not para or not tipo or not afirmacao:
            continue
        fontes = []
        for fonte in lig.get('fontes') or []:
            if not isinstance(fonte, dict):
                continue
            url = fonte.get('url')
            titulo = _cortar(str(fonte.get('titulo') or ''), 300)
            if not isinstance(url, str) or not url.startswith('http') or len(url) > 600 or any(c.isspace() for c in url):
                continue
            if not titulo:
                continue
            fontes.append({'editor': _cortar(str(fonte.get('editor') or ''), 200), 'titulo': titulo, 'url': url})
            if len(fontes) == 3:
                break
        if not fontes:
            continue
        peso = lig.get('peso')
        if isinstance(peso, bool) or not isinstance(peso, (int, float)):
            peso = 1
        ligacoes.append({
            'afirmacao': afirmacao,
            'de': de,
            'estado': _cortar(str(lig.get('estado') or 'retrato_documental'), 80) or 'retrato_documental',
            'fontes': fontes,
            'grau': grau,
            'limite': _cortar(str(lig.get('limite') or ''), 1200),
            'para': para,
            'periodo': _cortar(str(lig.get('periodo') or ''), 200),
            'peso': peso,
            'tipo': tipo,
        })
        if len(ligacoes) == LIMITE_LIGACOES:
            break
    vazio = []
    for nome in bruto.get('vazio') or []:
        texto = _cortar(str(nome or ''), LIMITE_NOME)
        if texto and texto not in vazio:
            vazio.append(texto)
        if len(vazio) == LIMITE_VAZIO:
            break
    return {'atores': atores, 'ligacoes': ligacoes, 'vazio': vazio}


def carregar_apelidos(caminho: Path | None = None) -> list[dict[str, Any]]:
    alvo = caminho or APELIDOS_PADRAO
    if not alvo.is_file():
        return []
    doc = json.loads(alvo.read_text(encoding='utf-8'))
    if isinstance(doc, dict):
        ents = doc.get('entidades') or []
    elif isinstance(doc, list):
        ents = doc
    else:
        return []
    return [ent for ent in ents if isinstance(ent, dict)]


def carregar_base(caminho: Path | None = None) -> dict[str, Any]:
    alvo = caminho or BASE_PADRAO
    if not alvo.is_file():
        return {'nos': [], 'conexoes': [], 'fontes': []}
    doc = json.loads(alvo.read_text(encoding='utf-8'))
    if not isinstance(doc, dict):
        return {'nos': [], 'conexoes': [], 'fontes': []}
    return doc
