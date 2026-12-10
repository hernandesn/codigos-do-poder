#!/usr/bin/env python3
"""Seleciona notícias brasileiras e mescla no payload compacto v2.

Não altera o radar.py de produção. Lê candidatos, coleta e a base local
(só leitura) e devolve o mesmo schema do compactador: título, prosa, fontes
e ligações. Ligação só entra se a notícia cita a mesma empresa, pessoa, fundo
ou contrato, ou se o outro polo é estrutura (participação ou subsidiária)
desse ator. Sem isso, a prosa fica na notícia e numa linha de ausência.
"""
from __future__ import annotations

import json
import re
import sys
import unicodedata
from pathlib import Path
from typing import Any

from radar_base_br import carregar_apelidos, carregar_base, gancho_incoerente, recuperar
from radar_pautas_br import dia_contingencia_prioritario, item_prioritario, ler_extras, limpar_item, ordenar_br, varrer

LIMITE_ITENS = 6
MIN_BR = 4
BASE_PADRAO = Path('/workspace/deploy-6pacotes-20261125/pesquisa/dados/base-investigativa.json')
GENERICAS = {
    'luiz_inacio_lula_da_silva', 'fazenda_br', 'banco_do_brasil', 'ministerio_justica',
    'uniao_br', 'us_treasury', 'state_us', 'itamaraty', 'mmenergia', 'mec_br',
    'us_congress', 'supremecourt',
}
TIPOS_ESTRUTURAIS = ('controle', 'participacao', 'subsidi')
ASSUNTO_BR = re.compile(
    r'\b(governo|congresso|c[aâ]mara|senado|stf|supremo|pol[ií]cia federal|\bpf\b|'
    r'tcu|tribunal de contas|di[aá]rio oficial|\bdou\b|bndes|banco do brasil|'
    r'ita[uú]|bradesco|santander|btg|petrobras|caixa econ[oô]mica|agro|agroneg|'
    r'mato grosso|emendas?|csll|fazenda|pacote fiscal|ajuste fiscal|imposto|'
    r'\bcade\b|csn|qi tech|ipea|planalto)\b',
    re.I,
)
NAO_BRASIL = re.compile(
    r'\b(vaticano|papa le[aã]o|santa s[eé]|semeraro|podcast|o assunto)\b|'
    r'#\s*fake|agenda de |leia a agenda|compromissos do presidente',
    re.I,
)
OPINIAO = re.compile(r'\b(desperdic|rivotril)\b', re.I)
MERCADO = re.compile(
    r'pre[cç]o-alvo|proje[cç][oõ]es|favorito para|execu[cç][aã]o de ordens|'
    r'monitorados|ag[eê]ncia em |fechar[aá] ag',
    re.I,
)
ORDEM_CLUSTERS = ('fiscal', 'emendas', 'csll', 'qi', 'cade', 'btg', 'ipea', 'stf', 'bb')
POLOS_ALHEIOS = ('guttmacher', 'ipas', 'ippf', 'stavridis', 'rothschild', 'wexner')
ECO_FIM = re.compile(r'\s+[-–—|]\s+[^-–—|]{2,40}\s*$')
PARADAS = {
    'na', 'no', 'em', 'de', 'da', 'do', 'os', 'as', 'um', 'uma', 'para', 'por',
    'com', 'sem', 'ate', 'veja', 'leia', 'mais', 'sobre', 'como', 'quem', 'qual',
    'quando', 'onde', 'governo', 'federal', 'brasil', 'brasileira', 'brasileiro',
}
GENERICOS_AUSENCIA = {'lula', 'governo lula', 'luiz inacio lula da silva'}
PREFIXO_AUSENCIA = re.compile(r'^(?:baiano|chinesa|chines)\s+', re.I)
BANIDO = re.compile(
    r'fam[ií]lia|family|chairman|bylaws?|board of|controle\b|controla|esquema|'
    r'por tr[aá]s|insinu',
    re.I,
)
CLUSTERS: list[tuple[str, re.Pattern[str]]] = [
    ('qi', re.compile(r'qi tech', re.I)),
    ('csll', re.compile(r'\bcsll\b', re.I)),
    ('cade', re.compile(r'\bcade\b|csn cimentos|huaxin', re.I)),
    ('emendas', re.compile(r'\bemendas?\b', re.I)),
    ('fiscal', re.compile(r'big tech|plataformas|imposto de\s+\d|pacote fiscal|ajuste fiscal|arrecada', re.I)),
    ('ipea', re.compile(r'\bipea\b|rio doce', re.I)),
    ('stf', re.compile(r'\bstf\b|supremo tribunal', re.I)),
    ('btg', re.compile(r'\bbtg\b', re.I)),
    ('bb', re.compile(r'banco do brasil', re.I)),
    ('agro', re.compile(r'agroneg|produtores rurais|mato grosso', re.I)),
]


def norm(texto: str) -> str:
    base = unicodedata.normalize('NFD', texto or '')
    sem = ''.join(c for c in base if unicodedata.category(c) != 'Mn')
    return sem.casefold()


def titulo_limpo(titulo: str) -> str:
    texto = ECO_FIM.sub('', (titulo or '').strip())
    return re.sub(r'\s*[;:]\s*confira\s*$', '', texto, flags=re.I).strip()


def eco(noticia: dict[str, Any]) -> bool:
    resumo = norm(re.sub(r'\s+', ' ', noticia.get('resumo') or ''))
    titulo = norm(titulo_limpo(noticia.get('titulo') or ''))
    if not resumo or not titulo:
        return True
    return resumo == titulo or resumo.startswith(titulo[:48]) and len(resumo) < len(titulo) + 24


def assunto_brasileiro(noticia: dict[str, Any]) -> bool:
    blob = f"{noticia.get('titulo') or ''} {noticia.get('resumo') or ''}"
    if NAO_BRASIL.search(blob) or OPINIAO.search(blob):
        return False
    return ASSUNTO_BR.search(blob) is not None


def cluster_de(noticia: dict[str, Any]) -> str:
    blob = f"{noticia.get('titulo') or ''} {noticia.get('resumo') or ''}"
    for nome, padrao in CLUSTERS:
        if padrao.search(blob):
            return nome
    return 'outros'


def substancia(noticia: dict[str, Any], especificas: set[str]) -> bool:
    if not assunto_brasileiro(noticia):
        return False
    titulo = noticia.get('titulo') or ''
    if len(re.findall(r'\w+', titulo, flags=re.UNICODE)) < 8:
        return False
    if eco(noticia) and not especificas and not re.search(r'\d', titulo):
        return False
    if MERCADO.search(titulo) and not re.search(r'\bcsll\b|bndes|cade|emenda|imposto|stf|pacote', titulo, re.I):
        return False
    return True


def citado(nome: str, texto: str) -> bool:
    alvo = norm(nome)
    base = norm(texto)
    if len(alvo) >= 4 and alvo in base:
        return True
    partes = [p for p in re.split(r'[^a-z0-9]+', alvo) if len(p) >= 4 and p not in PARADAS]
    if not partes:
        return False
    return sum(1 for p in partes if re.search(rf'\b{re.escape(p)}\b', base)) >= max(1, len(partes) // 2)


def estrutural(tipo: str) -> bool:
    return any(p in norm(tipo) for p in TIPOS_ESTRUTURAIS)


def ligacao_coerente(lig: dict[str, Any], texto: str) -> bool:
    if gancho_incoerente(lig, texto):
        return False
    de = str(lig.get('de') or '')
    para = str(lig.get('para') or '')
    de_ok = citado(de, texto)
    para_ok = citado(para, texto)
    if de_ok and para_ok:
        return True
    if not de_ok and not para_ok:
        return False
    if not estrutural(str(lig.get('tipo') or '')):
        return False
    polo = de if de_ok else para
    return citado(polo, texto)


def afirmacao_publicavel(texto: str) -> bool:
    limpo = (texto or '').strip()
    if len(limpo) < 40 or len(limpo) > 500:
        return False
    return BANIDO.search(limpo) is None


def spans(titulo: str) -> list[str]:
    achados = re.findall(
        r"\b[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç.-]{1,}"
        r"(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç.-]{1,})*",
        titulo or '',
    )
    saida = []
    for trecho in achados:
        if norm(trecho) in PARADAS or norm(trecho) in {'aumento', 'reducao', 'venda', 'proposta'}:
            continue
        if len(trecho) < 3 or trecho.isdigit():
            continue
        saida.append(trecho)
    return saida


def titulo_fonte_pt(titulo: str) -> str:
    texto = re.sub(r'\bchairman\b', '', titulo or '', flags=re.I)
    texto = re.sub(r'\s+[—–-]\s+e\s+', ' — ', texto)
    texto = re.sub(r'\s{2,}', ' ', texto)
    texto = re.sub(r'\s+[—–-]\s*$', '', texto).strip(' —–-')
    return texto.strip() or (titulo or '').strip()


def nome_de_assunto(trecho: str) -> str:
    return PREFIXO_AUSENCIA.sub('', trecho or '').strip()


def juntar(nomes: list[str]) -> str:
    if not nomes:
        return ''
    if len(nomes) == 1:
        return nomes[0]
    return ', '.join(nomes[:-1]) + ' e ' + nomes[-1]


def cortar_frase(texto: str, limite: int = 320) -> str:
    limpo = re.sub(r'\s+', ' ', texto).strip()
    if len(limpo) <= limite:
        return limpo
    corte = limpo.rfind(' ', 0, limite)
    return limpo[: corte if corte > 80 else limite].rstrip(' ,;:')


class Base:
    def __init__(self, doc: dict[str, Any]):
        self.doc = doc
        self.nos = {n['id']: n for n in doc.get('nos') or [] if isinstance(n, dict) and n.get('id')}
        self.fontes = {f['id']: f for f in doc.get('fontes') or [] if isinstance(f, dict) and f.get('id')}
        self.por_no: dict[str, list[dict[str, Any]]] = {}
        for conexao in doc.get('conexoes') or []:
            if not isinstance(conexao, dict):
                continue
            for lado in (conexao.get('origem'), conexao.get('destino')):
                if isinstance(lado, str):
                    self.por_no.setdefault(lado, []).append(conexao)

    def nome(self, ident: str) -> str:
        no = self.nos.get(ident) or {}
        return str(no.get('nome') or ident)

    def ligacoes(self, ids: set[str], texto: str) -> list[dict[str, Any]]:
        saida = []
        vistos = set()
        for ident in ids:
            if ident in GENERICAS:
                continue
            for conexao in self.por_no.get(ident, []):
                cid = conexao.get('id')
                if cid in vistos:
                    continue
                lig = self._ligar(conexao)
                if not lig or not self._polo_ok(conexao, texto) or not ligacao_coerente(lig, texto):
                    continue
                chave = (norm(lig['de']), norm(lig['para']))
                if chave in vistos:
                    continue
                vistos.add(cid)
                vistos.add(chave)
                saida.append(lig)
                if len(saida) == 3:
                    return saida
        return saida

    def _polo_ok(self, conexao: dict[str, Any], texto: str) -> bool:
        origem = str(conexao.get('origem') or '')
        destino = str(conexao.get('destino') or '')
        de_ok = citado(self.nome(origem), texto)
        para_ok = citado(self.nome(destino), texto)
        if de_ok and para_ok:
            return True
        if not estrutural(str(conexao.get('tipo') or '')):
            return False
        if not de_ok and not para_ok:
            return False
        outro_id = destino if de_ok else origem
        citado_id = origem if de_ok else destino
        if any(p in norm(self.nome(outro_id)) for p in POLOS_ALHEIOS):
            return False
        outro = self.nos.get(outro_id) or {}
        if outro.get('tipo') == 'pessoa':
            return True
        if any(tok in norm(self.nome(outro_id)) for tok in re.split(r'[^a-z0-9]+', norm(self.nome(citado_id))) if len(tok) >= 4):
            return True
        afirmacao = norm(str(conexao.get('afirmacao') or ''))
        return 'detinha' in afirmacao or 'subsidi' in afirmacao

    def _ligar(self, conexao: dict[str, Any]) -> dict[str, Any] | None:
        if norm(str(conexao.get('confianca') or '')) not in ('alta', 'high'):
            if conexao.get('confianca') not in (None, '', 'alta'):
                return None
        de = self.nome(str(conexao.get('origem') or ''))
        para = self.nome(str(conexao.get('destino') or ''))
        tipo = str(conexao.get('tipo') or '')[:80]
        afirmacao = str(conexao.get('afirmacao') or '').strip()
        if not de or not para or not tipo or not afirmacao:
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
            if len(fontes) == 3:
                break
        if not fontes:
            return None
        peso = conexao.get('intensidade')
        if isinstance(peso, bool) or not isinstance(peso, (int, float)):
            peso = 1
        return {
            'afirmacao': afirmacao[:1200],
            'de': de[:300],
            'estado': str(conexao.get('estado') or 'retrato_documental')[:80],
            'fontes': fontes,
            'grau': 'documentado',
            'limite': str(conexao.get('limite') or '')[:1200],
            'para': para[:300],
            'periodo': str(conexao.get('periodo') or '')[:200],
            'peso': peso,
            'tipo': tipo,
        }


def frase_ligacao(lig: dict[str, Any], indice: int) -> str:
    de = lig['de']
    para = lig['para']
    afirmacao = str(lig.get('afirmacao') or '')
    if 'acionista' in norm(afirmacao) and 'chairman' in norm(afirmacao):
        return f'O perfil institucional identifica {de} como sócio sênior e acionista de {para} [{indice}].'
    if afirmacao_publicavel(afirmacao):
        texto = cortar_frase(afirmacao, 420)
        if not texto.endswith('.'):
            texto += '.'
        return f'{texto[:-1]} [{indice}].'
    return f'A base registra vínculo documentado entre {de} e {para} [{indice}].'


def redigir_item(item: dict[str, Any], complemento: dict[str, Any] | None = None) -> str:
    titulo = titulo_limpo(item['titulo'])
    veiculo = item['veiculo']
    primeira = f'{veiculo} informou: {titulo} [1].'
    if complemento:
        outra = titulo_limpo(complemento['titulo'])
        primeira += f" {complemento['veiculo']} informou, no mesmo assunto: {outra} [2]."
    frases = []
    for lig in item.get('ligacoes') or []:
        idxs = []
        for fonte in lig.get('fontes') or []:
            for i, atual in enumerate(item['fontes_item']):
                if atual['url'] == fonte['url']:
                    idxs.append(i + 1)
                    break
        if idxs:
            frases.append(frase_ligacao(lig, idxs[0]))
    cobertos = norm(' '.join(f"{lig['de']} {lig['para']}" for lig in item.get('ligacoes') or []))
    soltos = []
    for bruto in spans(titulo):
        nome = nome_de_assunto(bruto)
        if not nome or norm(nome) in PARADAS:
            continue
        if norm(nome) not in cobertos and nome not in soltos:
            soltos.append(nome)
        if len(soltos) == 4:
            break
    especificos = [nome for nome in soltos if norm(nome) not in GENERICOS_AUSENCIA]
    if especificos:
        soltos = especificos
    if soltos:
        assunto = juntar(soltos[:3])
    else:
        assunto = 'o fato citado no título'
    if len(assunto) > 90:
        assunto = 'o fato citado no título'
    frases.append(f'A base não tem contexto documentado sobre {assunto}.')
    return primeira + '\n\n' + ' '.join(frases)


def montar_fontes(noticia: dict[str, Any], ligacoes: list[dict[str, Any]], complemento: dict[str, Any] | None) -> list[dict[str, str]]:
    titulo = titulo_limpo(noticia['titulo'])[:300]
    lista = [{'editor': noticia['veiculo'][:200], 'titulo': titulo or noticia['titulo'][:300], 'url': noticia['link']}]
    vistos = {noticia['link']}
    if complemento and complemento.get('link') not in vistos:
        lista.append({
            'editor': str(complemento.get('veiculo') or '')[:200],
            'titulo': titulo_limpo(complemento.get('titulo') or '')[:300] or 'registro complementar',
            'url': complemento['link'],
        })
        vistos.add(complemento['link'])
    for lig in ligacoes:
        for fonte in lig['fontes']:
            if fonte['url'] in vistos:
                continue
            vistos.add(fonte['url'])
            lista.append(fonte)
            if len(lista) == 12:
                return lista
    return lista


def item_de_noticia(
    noticia: dict[str, Any],
    ids: set[str],
    base: Base | None,
    nomes: dict[str, str],
    complemento: dict[str, Any] | None = None,
    apelidos: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    texto = f"{noticia.get('titulo') or ''}\n{noticia.get('resumo') or ''}"
    if complemento:
        texto += f"\n{complemento.get('titulo') or ''}\n{complemento.get('resumo') or ''}"
    for ident in ids:
        if ident in GENERICAS:
            continue
        nome = nomes.get(ident)
        if nome:
            texto += f"\n{nome}"
    contexto = recuperar(texto, base.doc if base else None, apelidos)
    ligacoes = list(contexto['ligacoes'])
    fontes = montar_fontes(noticia, ligacoes, complemento)
    quem = []
    for ident in sorted(ids):
        if ident in GENERICAS:
            continue
        nome = nomes.get(ident) or ident
        quem.append({'n_relacoes': 1, 'nome': nome[:300], 'tipo': 'nao_informado'})
        if len(quem) == 8:
            break
    if not quem:
        quem.append({'n_relacoes': 0, 'nome': spans(noticia['titulo'])[0] if spans(noticia['titulo']) else noticia['veiculo'], 'tipo': 'nao_informado'})
    resumo = cortar_frase(f"{noticia.get('resumo') or ''} {complemento.get('resumo') if complemento else ''}", 780)
    item = {
        'brasileiro': True,
        'data': noticia['data'],
        'fontes_item': fontes,
        'hipoteses': [],
        'id': noticia['id'],
        'ligacoes': ligacoes,
        'link': noticia['link'],
        'quem': quem,
        'resumo': resumo,
        'tambem': [],
        'titulo': titulo_limpo(noticia['titulo'])[:1200],
        'titulo_pt': titulo_limpo(noticia['titulo'])[:300],
        'veiculo': noticia['veiculo'][:200],
    }
    if complemento and complemento.get('veiculo') and complemento['veiculo'] != noticia['veiculo']:
        item['tambem'] = [complemento['veiculo'][:200]]
    item['contexto_base'] = contexto
    return item


def filtrar_ganchos(item: dict[str, Any]) -> dict[str, Any]:
    texto = '\n'.join([
        item.get('titulo') or '',
        item.get('titulo_pt') or '',
        item.get('resumo') or '',
        (item.get('redacao') or '').split('\n\n')[0],
    ])
    ligacoes = [lig for lig in item.get('ligacoes') or [] if ligacao_coerente(lig, texto)]
    saida = dict(item)
    saida['ligacoes'] = ligacoes
    saida['hipoteses'] = [lig for lig in item.get('hipoteses') or [] if ligacao_coerente(lig, texto)]
    return saida


def mesmo_usaid(item: dict[str, Any]) -> bool:
    return 'usaid' in norm(f"{item.get('titulo') or ''} {item.get('titulo_pt') or ''}")


def fundir_sobrepostos(itens: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[str]]:
    grupo = [item for item in itens if mesmo_usaid(item)]
    if len(grupo) < 2:
        return itens, []
    grupo.sort(key=lambda item: (-(len(item.get('ligacoes') or []) + len(item.get('hipoteses') or [])), item['id']))
    base = dict(grupo[0])
    extras = grupo[1:]
    fontes = list(base.get('fontes_item') or [])
    vistos = {f['url'] for f in fontes}
    frases = []
    for extra in extras:
        if extra['link'] in vistos or len(fontes) >= 12:
            continue
        fontes.append({
            'editor': extra.get('veiculo') or '',
            'titulo': (extra.get('titulo_pt') or extra.get('titulo') or '')[:300],
            'url': extra['link'],
        })
        vistos.add(extra['link'])
        frases.append(f"{extra.get('veiculo') or 'Outro veículo'} informou, no mesmo órgão: {titulo_limpo(extra.get('titulo_pt') or extra.get('titulo') or '')} [{len(fontes)}].")
    if frases:
        redacao = base.get('redacao') or ''
        partes = redacao.split('\n\n')
        partes[0] = (partes[0].rstrip() + ' ' + ' '.join(frases)).strip()
        base['redacao'] = '\n\n'.join(partes)
    base['fontes_item'] = fontes
    fora = {item['id'] for item in extras}
    avisos = [f"fusao_usaid:{base['id']}+{','.join(sorted(fora))}"]
    saida = []
    for item in itens:
        if item['id'] in fora:
            continue
        saida.append(base if item['id'] == base['id'] else item)
    return saida, avisos


def indice_candidatos(candidatos: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    por: dict[str, list[dict[str, Any]]] = {}
    for linha in candidatos.get('candidatos') or []:
        if isinstance(linha, dict) and isinstance(linha.get('noticia'), str):
            por.setdefault(linha['noticia'], []).append(linha)
    return por


def selecionar_br(
    candidatos: dict[str, Any],
    coleta: dict[str, Any],
    base: Base | None,
    apelidos: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], list[str]]:
    noticias = {n['id']: n for n in coleta.get('noticias') or [] if isinstance(n, dict) and n.get('id')}
    por = indice_candidatos(candidatos)
    grupos: dict[str, list[tuple[int, dict[str, Any], set[str]]]] = {}
    notas = []
    for ident, linhas in por.items():
        noticia = noticias.get(ident)
        if not noticia or noticia.get('regiao') != 'BR':
            continue
        ids = {str(linha.get('entidade')) for linha in linhas if linha.get('entidade')}
        especificas = {i for i in ids if i not in GENERICAS}
        if not substancia(noticia, especificas):
            continue
        if eco(noticia):
            notas.append(f'redacao_deterministica:{ident}:titulo_sem_resumo')
        chave = cluster_de(noticia)
        cobertura = len({linha.get('veiculo') for linha in linhas})
        pontos = cobertura + (12 if especificas else 0) + (8 if re.search(r'\d', noticia.get('titulo') or '') else 0) + (6 if not eco(noticia) else 0)
        grupos.setdefault(chave, []).append((pontos, noticia, ids))
    itens = []
    nomes = {}
    for ident, linhas in por.items():
        for linha in linhas:
            if linha.get('entidade') and linha.get('nome'):
                nomes[str(linha['entidade'])] = str(linha['nome'])
    ordem = [chave for chave in ORDEM_CLUSTERS if chave in grupos]
    for chave in ordem:
        linhas = sorted(grupos[chave], key=lambda linha: (
            -(linha[0] + (15 if re.search(r'sid[oô]nio|palmeira|convite', linha[1].get('titulo') or '', re.I) else 0)),
            linha[1]['id'],
        ))
        _pontos, noticia, ids = linhas[0]
        complemento = None
        if len(linhas) > 1 and chave in ('fiscal', 'emendas'):
            for _pontos2, candidata, ids2 in linhas[1:]:
                if re.search(r'urg[eê]ncia|c[aâ]mara|transpar', candidata.get('titulo') or '', re.I):
                    complemento = candidata
                    ids |= ids2
                    break
        itens.append(item_de_noticia(noticia, ids, base, nomes, complemento, apelidos))
        if len(itens) == 8:
            break
    return itens, notas


def forca(item: dict[str, Any]) -> tuple[int, int, int]:
    titulo = item.get('titulo_pt') or ''
    texto = f"{titulo} {item.get('resumo') or ''}"
    bonus = 0
    if 'BNDES' in titulo:
        bonus += 3
    if re.search(r'\bemendas?\b', titulo, re.I):
        bonus += 2
    if 'CSLL' in titulo or re.search(r'\bCade\b', titulo):
        bonus += 2
    return (bonus, len(item.get('ligacoes') or []), len(re.findall(r'\d{2,}', texto)))


def clausula(titulo: str) -> str:
    limpo = titulo_limpo(titulo)
    limpo = re.sub(r'\s+', ' ', limpo).strip(' .')
    if len(limpo) > 180:
        corte = limpo.rfind(' ', 0, 180)
        limpo = limpo[: corte if corte > 40 else 180]
    return limpo


def _descartes_de_notas(notas: list[str]) -> list[dict[str, str]]:
    saida: list[dict[str, str]] = []
    vistos: set[tuple[str, str]] = set()

    def add(ident: str, etapa: str, motivo: str) -> None:
        chave = (ident, etapa)
        if not ident or chave in vistos:
            return
        vistos.add(chave)
        saida.append({'id': ident, 'etapa': etapa, 'motivo': motivo})

    for nota in notas:
        if nota.startswith('teto_br:'):
            add(nota.split(':', 1)[1], 'teto', 'teto_itens')
        elif nota.startswith('fusao_usaid:'):
            corpo = nota.split(':', 1)[1]
            base, _, extras = corpo.partition('+')
            for ident in extras.split(','):
                add(ident, 'fusao', f'fusao_usaid:{base}')
        elif nota.startswith('extra_sem_confirmacao:') or nota.startswith('extra_invalido:'):
            add(nota.split(':', 1)[1], 'selecao', nota.split(':', 1)[0])
    return saida


def redacao_dia(itens: list[dict[str, Any]]) -> dict[str, str]:
    brasileiros = [item for item in itens if item.get('brasileiro')]
    if not brasileiros:
        return {'pergunta': 'Qual documento registra o fato do dia?', 'tese': 'O noticiário do dia não trouxe item brasileiro com substância.'}
    prio = next((item for item in brasileiros if item_prioritario(item)), None)
    if prio:
        return dia_contingencia_prioritario(prio)
    principal = brasileiros[0]
    forte = max(brasileiros, key=forca)
    bruto = principal.get('titulo_pt') or principal['titulo']
    if re.search(r'big tech|imposto de\s+5', bruto, re.I):
        tese = 'O governo Lula propõe imposto de 5% sobre a receita de plataformas que atuam no Brasil. A Câmara aprovou a urgência do projeto de ajuste fiscal.'
    else:
        tese = clausula(bruto)
        if not tese.endswith('.'):
            tese += '.'
        if tese.count('.') > 1:
            tese = tese.split('.')[0].strip() + '.'
    nomes = [nome for nome in spans(forte.get('titulo_pt') or '') if norm(nome) not in PARADAS | {'aumento', 'reducao', 'venda', 'proposta'}]
    foco = nomes[0] if nomes else forte['veiculo']
    if 'BNDES' in (forte.get('titulo_pt') or ''):
        pergunta = f'Qual documento do BNDES registra a operação citada sobre {foco}?'
    elif re.search(r'\bCade\b', forte.get('titulo_pt') or ''):
        pergunta = f'Qual documento do Cade registra a decisão citada sobre {foco}?'
    elif re.search(r'\bC[aâ]mara\b', forte.get('titulo_pt') or ''):
        pergunta = f'Qual documento da Câmara registra a medida citada sobre {foco}?'
    else:
        pergunta = f'Qual documento registra a medida citada sobre {foco}?'
    return {'pergunta': pergunta[:240], 'tese': tese[:400]}


def aplicar_teto(br: list[dict[str, Any]], outros: list[dict[str, Any]], limite: int = LIMITE_ITENS) -> tuple[list[dict[str, Any]], list[str]]:
    avisos = []
    if len(br) < MIN_BR:
        avisos.append(f'brasil_insuficiente:{len(br)}')
        kept = br[:limite]
    else:
        kept = (br + outros)[:limite]
    ids_ok = {item['id'] for item in kept}
    for item in br:
        if item['id'] not in ids_ok:
            avisos.append(f"teto_br:{item['id']}")
    return kept, avisos


def mesclar(
    payload: dict[str, Any],
    candidatos: dict[str, Any],
    coleta: dict[str, Any],
    base: Base | None,
    limite: int = LIMITE_ITENS,
    apelidos: list[dict[str, Any]] | None = None,
    extras: dict[str, Any] | list[Any] | None = None,
) -> tuple[dict[str, Any], list[str]]:
    entidades, notas = selecionar_br(candidatos, coleta, base, apelidos)
    pautas, notas_pauta = varrer(coleta)
    confirmados, notas_extra = ler_extras(extras)
    novos = [limpar_item(item) for item in ordenar_br(confirmados, pautas, entidades)]
    notas = notas + notas_pauta + notas_extra
    por_id = {item['id']: item for item in novos}
    saneados = []
    for item in payload.get('itens') or []:
        if not isinstance(item, dict):
            continue
        if item.get('id') in por_id:
            continue
        saneados.append(filtrar_ganchos(item))
    saneados, fusoes = fundir_sobrepostos(saneados)
    br_ids = {item['id'] for item in novos}
    outros = [item for item in saneados if item.get('id') not in br_ids and not item.get('brasileiro')]
    itens, avisos = aplicar_teto(novos, outros, limite)
    saida = dict(payload)
    saida['itens'] = itens
    saida['versao'] = 2
    saida.pop('redacao_dia', None)
    saida['_notas_br'] = notas + fusoes + avisos
    descartes = _descartes_de_notas(saida['_notas_br'])
    if descartes:
        saida['_descartes'] = descartes
    return saida, saida['_notas_br']


def carregar(caminho: str) -> dict[str, Any]:
    with open(caminho, encoding='utf-8') as arquivo:
        doc = json.load(arquivo)
    if not isinstance(doc, dict):
        raise ValueError(caminho)
    return doc


def main(argv: list[str]) -> int:
    if len(argv) not in (5, 6):
        sys.stderr.write('uso: radar_selecao_br.py redigido.json candidatos.json coleta.json saida.json [extras.json]\n')
        return 2
    payload = carregar(argv[1])
    candidatos = carregar(argv[2])
    coleta = carregar(argv[3])
    doc_base = carregar_base(BASE_PADRAO)
    base = Base(doc_base) if doc_base.get('nos') else None
    apelidos = carregar_apelidos()
    extras = carregar(argv[5]) if len(argv) == 6 else None
    saida, notas = mesclar(payload, candidatos, coleta, base, apelidos=apelidos, extras=extras)
    Path(argv[4]).write_text(json.dumps(saida, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    sys.stderr.write('notas=' + ','.join(notas) + '\n')
    sys.stderr.write(f"itens={len(saida['itens'])} br={sum(1 for item in saida['itens'] if item.get('brasileiro'))}\n")
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv))
