"""Detector de inglês para o Radar.

A entrada prefere falso positivo (melhor traduzir um trecho em português do que
deixar frase inglesa passar). A saída é mais estrita: português de verdade não
pode ser marcado como pendente, porque a função neutraliza esses caminhos.
"""
from __future__ import annotations

import re
import unicodedata
from collections import Counter

_TOKEN = re.compile(r"[A-Za-zÀ-ÿ]+(?:['’-][A-Za-zÀ-ÿ]+)*")
_DIGITOS = re.compile(r'\d+')
_GUILLEMET = re.compile(r'«[^»]*»')
_MARCA_LIVRE = re.compile(r'\(\s*tradu[cç][aã]o livre\s*\)', re.IGNORECASE)
_GLOSA = re.compile(r'\([A-Za-z][^)]{0,80}\)')
_NOME = re.compile(
    r"\b(?:[A-Z][A-Za-zÀ-ÿ0-9'’.-]*|[A-Z]{2,})"
    r"(?:(?:\s+(?:of|de|da|do|dos|das|and|&)\s+|\s+)"
    r"(?:[A-Z][A-Za-zÀ-ÿ0-9'’.-]*|[A-Z]{2,})){1,4}"
)

# Uma ocorrência basta. Nada que seja palavra funcional do português.
FORTES = frozenset({
    'about', 'above', 'across', 'after', 'against', 'already', 'also', 'although',
    'amid', 'among', 'and', 'another', 'any', 'are', 'aren\'t', 'because', 'been',
    'before', 'behind', 'being', 'between', 'beyond', 'both', 'but', 'can',
    'cannot', 'can\'t', 'could', 'couldn\'t', 'despite', 'did', 'didn\'t', 'does',
    'doesn\'t', 'during', 'each', 'either', 'except', 'few', 'following', 'for',
    'from', 'had', 'hadn\'t', 'has', 'hasn\'t', 'have', 'haven\'t', 'having',
    'her', 'here', 'hers', 'herself', 'him', 'himself', 'his', 'how', 'however',
    'including', 'into', 'is', 'isn\'t', 'it\'s', 'its', 'itself', 'just', 'many',
    'may', 'might', 'more', 'most', 'much', 'must', 'neither', 'nor', 'not',
    'of', 'only', 'onto', 'other', 'our', 'ours', 'over', 'said', 'says', 'she',
    'should', 'shouldn\'t', 'since', 'some', 'still', 'such', 'than', 'that',
    'that\'s', 'the', 'their', 'theirs', 'them', 'themselves', 'then', 'there',
    'there\'s', 'these', 'they', 'they\'re', 'this', 'those', 'through', 'to',
    'toward', 'towards', 'under', 'until', 'upon', 'very', 'was', 'wasn\'t',
    'we\'re', 'were', 'weren\'t', 'what', 'what\'s', 'when', 'where', 'whether',
    'which', 'while', 'who', 'whom', 'whose', 'who\'s', 'why', 'will', 'with',
    'within', 'without', 'won\'t', 'would', 'wouldn\'t', 'yet', 'you', 'your',
    'yours',
})

# Precisa de duas, somadas às fortes. «in/on/at/as/or/by» sozinhos não disparam.
FUNCIONAIS = FORTES | frozenset({
    'an', 'as', 'at', 'be', 'by', 'down', 'he', 'if', 'in', 'it', 'off', 'on',
    'or', 'out', 'per', 'so', 'up', 'via', 'we',
})

# Palavras de notícia em inglês que não são grafia comum do português.
LEXICO = frozenset({
    'access', 'according', 'accused', 'acquired', 'acquisition', 'administration',
    'agency', 'agencies', 'agreement', 'agreements', 'alleged', 'allegedly',
    'analysis', 'announce', 'announced', 'announcement', 'announces', 'appeal',
    'approval', 'approved', 'arms', 'army', 'attack', 'attacks', 'attorney',
    'bank', 'banks', 'billion', 'billionaire', 'block', 'blocked', 'blocks',
    'border', 'breaking', 'budget', 'business', 'campaign', 'candidate',
    'candidates', 'case', 'cases', 'chairman', 'charge', 'charged', 'charges',
    'climate', 'company', 'companies', 'confirmation', 'confirmed', 'congress',
    'conviction', 'convicted', 'corporate', 'corruption', 'court', 'courts',
    'coverage', 'crisis', 'critic', 'critics', 'daily', 'damages', 'dead',
    'deal', 'deals', 'death', 'deaths', 'debt', 'decision', 'decisions',
    'denial', 'denied', 'document', 'documents', 'dollar', 'dollars',
    'economic', 'economy', 'election', 'elections', 'email', 'emails',
    'evidence', 'exclusive', 'executive', 'executives', 'expected', 'expert',
    'experts', 'expose', 'exposed', 'exposes', 'file', 'files', 'filing',
    'filed', 'finance', 'financial', 'foreign', 'former', 'foundation',
    'foundations', 'fraud', 'fund', 'funds', 'funding', 'government', 'growth',
    'health', 'hearing', 'heat', 'holding', 'holdings', 'house', 'illegal',
    'indictment', 'inflation', 'insider', 'intelligence', 'international',
    'investigation', 'investor', 'investors', 'journal', 'judge', 'judges',
    'justice', 'killed', 'kill', 'largest', 'law', 'laws', 'lawsuit', 'lawsuits',
    'leak', 'leaked', 'likely', 'loan', 'loans', 'market', 'markets', 'media',
    'meeting', 'meetings', 'merger', 'military', 'million', 'millions',
    'minister', 'ministers', 'ministry', 'national', 'news', 'nuclear',
    'official', 'officials', 'oil', 'open', 'opposition', 'order', 'ordered',
    'party', 'people', 'plan', 'plans', 'police', 'policy', 'policies', 'poll',
    'polls', 'post', 'posting', 'posts', 'president', 'presidential', 'price',
    'prices', 'prison', 'private', 'profit', 'profits', 'proposal', 'proposed',
    'prosecutor', 'protest', 'protests', 'published', 'reform', 'reforms',
    'regulation', 'rejection', 'rejected', 'release', 'released', 'releases',
    'releasing', 'report', 'reported', 'reports', 'research', 'reserve',
    'revenue', 'reveal', 'revealed', 'reveals', 'ruling', 'rulings', 'said',
    'sanction', 'sanctions', 'scandal', 'secretary', 'security', 'senate',
    'settlement', 'shares', 'signed', 'society', 'source', 'sources',
    'spending', 'statement', 'stock', 'stocks', 'study', 'summit', 'supreme',
    'takes', 'taken', 'talks', 'target', 'targets', 'tax', 'taxes', 'technology',
    'trade', 'treasury', 'treaty', 'trial', 'unredacted', 'update', 'verdict',
    'vote', 'votes', 'voter', 'voters', 'war', 'week', 'weeks', 'white',
    'witness', 'witnesses', 'worker', 'workers', 'world', 'year', 'years',
    'yesterday', 'today', 'researcher', 'researchers', 'negative', 'gearing',
    'bylaw', 'bylaws', 'trustee', 'trustees', 'food', 'medicine', 'chair',
    'chairs', 'chairman', 'chairwoman', 'chairperson', 'committee', 'committees',
    'board', 'boards', 'executive', 'executives',
})

# Uma ocorrência manda o trecho para tradução, mesmo com acento no resto.
SOLTAS = frozenset({
    'board', 'boards', 'bylaw', 'bylaws', 'chair', 'chairs', 'chairman',
    'chairwoman', 'chairperson', 'committee', 'committees', 'executive',
    'executives', 'food', 'gearing', 'medicine', 'trustee', 'trustees',
})

STOP_PT = frozenset({
    'a', 'ao', 'aos', 'ainda', 'alem', 'ano', 'anos', 'antes', 'apos', 'as',
    'ate', 'com', 'como', 'contra', 'da', 'das', 'de', 'desde', 'dia', 'dias',
    'disse', 'diz', 'do', 'dos', 'e', 'ela', 'elas', 'ele', 'eles', 'em',
    'entre', 'era', 'essa', 'esse', 'esta', 'este', 'eu', 'foi', 'foram', 'ha',
    'hoje', 'isso', 'ja', 'mais', 'mas', 'muito', 'na', 'nao', 'nas', 'no',
    'nos', 'num', 'numa', 'o', 'os', 'ou', 'onde', 'ontem', 'para', 'pela',
    'pelas', 'pelo', 'pelos', 'pode', 'pois', 'por', 'porque', 'quando', 'que',
    'se', 'sem', 'ser', 'seu', 'seus', 'sim', 'sob', 'sobre', 'sua', 'suas',
    'sao', 'tambem', 'tem', 'ter', 'toda', 'todas', 'todo', 'todos', 'um',
    'uma', 'vai', 'vem',
})


def sem_acento(texto: str) -> str:
    norm = unicodedata.normalize('NFD', texto)
    return ''.join(c for c in norm if unicodedata.category(c) != 'Mn')


def _chave(token: str) -> str:
    t = sem_acento(token.casefold()).replace('’', "'")
    if t.endswith("'s"):
        t = t[:-2]
    return t


def tokens(texto: str) -> list[str]:
    return [_chave(tok) for tok in _TOKEN.findall(texto)]


def _tem_acento(texto: str) -> bool:
    return any(unicodedata.category(c) == 'Mn' or c in 'çÇ' for c in unicodedata.normalize('NFD', texto))


def _contagens(texto: str) -> tuple[list[str], int, int, int, int]:
    palavras = tokens(texto)
    fortes = sum(1 for p in palavras if p in FORTES)
    funcionais = sum(1 for p in palavras if p in FUNCIONAIS)
    longas = [p for p in palavras if len(p) >= 3]
    lex = sum(1 for p in longas if p in LEXICO or p in FUNCIONAIS)
    return palavras, fortes, funcionais, len(longas), lex


def _marca_portugues(texto: str) -> bool:
    if _tem_acento(texto):
        return True
    return any(p in STOP_PT for p in tokens(texto))


def parece_ingles(texto: str) -> bool:
    """True se o trecho deve ir para tradução. Prefere falso positivo."""
    palavras, fortes, funcionais, nlongas, lex = _contagens(texto)
    if not palavras:
        return False
    if any(p in SOLTAS for p in palavras):
        return True
    if fortes >= 1 or funcionais >= 2:
        return True
    if nlongas >= 2 and lex >= 2 and lex / nlongas >= 0.34:
        return True
    if _marca_portugues(texto):
        return False
    if len(palavras) >= 6:
        return True
    return len(palavras) >= 4 and lex >= 1


def _mascarar(original: str, traduzido: str) -> str:
    saida = _GUILLEMET.sub(' ', traduzido)
    saida = _MARCA_LIVRE.sub(' ', saida)
    for acr in set(re.findall(r'\b[A-Z]{2,}\b', original)):
        saida = re.sub(r'\b' + re.escape(acr) + r'\b', ' ', saida)
    orig_n = len(re.findall(r"[A-Za-zÀ-ÿ0-9]+", original)) or 1
    nomes = sorted(set(_NOME.findall(original)), key=len, reverse=True)
    for nome in nomes:
        if len(re.findall(r"[A-Za-zÀ-ÿ0-9]+", nome)) / orig_n > 0.6:
            continue
        saida = re.sub(re.escape(nome), ' ', saida, flags=re.IGNORECASE)
    return saida


# «via» e «as» são preposição e artigo do português. No texto já marcado como
# pt, não contam como funcionais do inglês. Fora isso, continuam contando.
_FUNCIONAL_PT = frozenset({'as', 'via'})


_CADEIA = re.compile(
    r"\b(?:[A-Z][A-Za-zÀ-ÿ0-9'’.-]*|[A-Z]{2,})(?:\s+(?:[A-Z][A-Za-zÀ-ÿ0-9'’.-]*|[A-Z]{2,})){1,5}\b"
)
_ENUM_NOME = re.compile(
    r"\b[A-Z][A-Za-zÀ-ÿ0-9'’.-]*(?:\s*,\s*[A-Z][A-Za-zÀ-ÿ0-9'’.-]*)+(?:\s+e\s+[A-Z][A-Za-zÀ-ÿ0-9'’.-]*)?"
    r"|\b[A-Z][A-Za-zÀ-ÿ0-9'’.-]*\s+e\s+[A-Z][A-Za-zÀ-ÿ0-9'’.-]*"
)
_CARGO_TOKENS = frozenset({
    'board', 'boards', 'bylaw', 'bylaws', 'chair', 'chairs', 'chairman',
    'chairwoman', 'chairperson', 'committee', 'committees', 'executive',
    'executives', 'trustee', 'trustees',
})


def _tokens_cap(texto: str) -> list[str]:
    return re.findall(r"[A-Z][A-Za-zÀ-ÿ0-9'’.-]*|[A-Z]{2,}", texto)


def _cadeia_e_frase_inglesa(cadeia: str) -> bool:
    """Título inteiro em inglês, com 4+ palavras. Sequência curta de banco continua nome."""
    partes = tokens(cadeia)
    if len(partes) < 4:
        return False
    ingles = sum(1 for p in partes if p in FORTES or p in LEXICO or p in SOLTAS)
    return ingles * 2 >= len(partes)


def _tem_cargo(texto: str) -> bool:
    return any(p in _CARGO_TOKENS or p in SOLTAS for p in tokens(texto))


def formas_nome_proprio(texto: str) -> list[str]:
    """Enumerações e cadeias capitalizadas que são nome, não frase inglesa nem cargo."""
    formas: list[str] = []
    vistos: set[str] = set()

    def add(bruto: str) -> None:
        nome = bruto.strip()
        if len(nome) < 2 or nome in vistos:
            return
        vistos.add(nome)
        formas.append(nome)

    for cad in _CADEIA.findall(texto):
        if _cadeia_e_frase_inglesa(cad) or _tem_cargo(cad):
            continue
        add(cad)
        for tok in _tokens_cap(cad):
            chave = _chave(tok)
            if chave in _CARGO_TOKENS or chave in SOLTAS:
                continue
            if chave in FORTES or chave in LEXICO:
                add(tok)
    for enum in _ENUM_NOME.findall(texto):
        if _tem_cargo(enum):
            continue
        for tok in _tokens_cap(enum):
            add(tok)
    formas.sort(key=len, reverse=True)
    return formas


def mascarar_nomes_proprios(texto: str, origem: str = '') -> str:
    """Apaga o nome capitalizado. «will» minúsculo, frase inglesa e cargo ficam."""
    formas = formas_nome_proprio(origem) if origem else []
    for extra in formas_nome_proprio(texto):
        if extra not in formas:
            formas.append(extra)
    formas.sort(key=len, reverse=True)
    saida = texto
    for nome in formas:
        saida = re.sub(
            r'(?<![A-Za-zÀ-ÿ])' + re.escape(nome) + r'(?![A-Za-zÀ-ÿ])',
            ' ',
            saida,
        )
    return saida


def _mascarar_siglas_nomes(texto: str) -> str:
    """Tira siglas e nomes próprios do resultado. Palavra inglesa capitalizada fica."""
    saida = mascarar_nomes_proprios(texto)
    saida = re.sub(r'\b[A-Z]{2,}\b', ' ', saida)

    def nome(achado: re.Match[str]) -> str:
        partes = tokens(achado.group(0))
        if any(p in FORTES or p in LEXICO or p in SOLTAS for p in partes):
            return achado.group(0)
        return ' '

    saida = _NOME.sub(nome, saida)

    def um(achado: re.Match[str]) -> str:
        chave = _chave(achado.group(0))
        if chave in FORTES or chave in FUNCIONAIS or chave in LEXICO or chave in SOLTAS:
            return achado.group(0)
        return ' '

    return re.sub(r"\b[A-Z][A-Za-zÀ-ÿ0-9'’.-]{1,}\b", um, saida)


def resultado_parece_ingles(original: str, traduzido: str) -> bool:
    """True se a tradução ainda é frase inglesa, pela proporção de palavras inglesas.

    Uma stopword portuguesa no meio não absolve o resto. Uma glosa entre
    parênteses, uma vez, sai antes da contagem. Siglas e nomes próprios do
    resultado não entram na conta. «via»/«as» em prosa já portuguesa também não.
    """
    base = mascarar_nomes_proprios(traduzido, original)
    limpo = _mascarar_siglas_nomes(_GLOSA.sub(' ', _mascarar(original, base), count=1))
    limpo = mascarar_nomes_proprios(limpo, original + '\n' + traduzido)
    if not limpo.strip():
        return False
    palavras, fortes, funcionais, nlongas, lex = _contagens(limpo)
    if _marca_portugues(limpo):
        funcionais = sum(1 for p in palavras if p in FUNCIONAIS and p not in _FUNCIONAL_PT)
        longas = [p for p in palavras if len(p) >= 3 and p not in _FUNCIONAL_PT]
        lex = sum(1 for p in longas if p in LEXICO or p in FUNCIONAIS)
        nlongas = len(longas)
    if fortes >= 1 or funcionais >= 2:
        return True
    return nlongas >= 2 and lex / nlongas >= 0.45


_BILHAO = re.compile(r'\b(\d+)\.(\d+)\s+billions?\b', re.IGNORECASE)
_MILHAO = re.compile(r'\b(\d+)\.(\d+)\s+millions?\b', re.IGNORECASE)
_DECIMAL_SOLTO = re.compile(r'(\d),\s+(\d)(?!\d)')
_VIRGULA_LETRA = re.compile(r',(?=[A-Za-zÀ-ÿ])')
_TERMO_FONTE = re.compile(
    r'\b(?:history|proxy statement|form\s+990(?:-pf)?|faqs?|bylaws?|decision notice|board of)\b',
    re.IGNORECASE,
)


def normalizar_numero_pt(texto: str) -> str:
    """«2.7 billion» vira «2,7 bilhões»; «2, 7» vira «2,7». Não mexe em «2023, 30»."""
    if not isinstance(texto, str) or not texto:
        return texto
    saida = _BILHAO.sub(lambda m: f'{m.group(1)},{m.group(2)} bilhões', texto)
    saida = _MILHAO.sub(lambda m: f'{m.group(1)},{m.group(2)} milhões', saida)
    return _DECIMAL_SOLTO.sub(r'\1,\2', saida)


def limpar_titulo_fonte(texto: str) -> str:
    """Glossário curto de documento e vírgula decimal. O título original em inglês fica no campo `titulo`."""
    if not isinstance(texto, str) or not texto:
        return texto
    saida = texto
    saida = re.sub(r'\bBylaws\b', 'Estatuto', saida, flags=re.IGNORECASE)
    saida = re.sub(r'\bForm\s+990-PF\b', 'Formulário 990-PF', saida, flags=re.IGNORECASE)
    saida = re.sub(r'\bForm\s+990\b', 'Formulário 990', saida, flags=re.IGNORECASE)
    saida = re.sub(r'\bProxy Statement\b', 'Declaração de procuração', saida, flags=re.IGNORECASE)
    saida = re.sub(r'\bFAQs\b', 'Perguntas frequentes', saida)
    saida = re.sub(r'\bFAQ\b', 'Perguntas frequentes', saida)
    saida = re.sub(r'\s*\(Decision Notice\)', '', saida, flags=re.IGNORECASE)
    saida = re.sub(r'\bDecision Notice\b', 'Notificação de decisão', saida, flags=re.IGNORECASE)
    saida = re.sub(r'\bBoard of Trustees\b', 'Conselho de curadores', saida, flags=re.IGNORECASE)
    saida = re.sub(r'\bBoard of Directors\b', 'Conselho de administração', saida, flags=re.IGNORECASE)
    saida = re.sub(r'\bano fiscal\b', 'exercício', saida, flags=re.IGNORECASE)
    saida = normalizar_numero_pt(saida)
    saida = _VIRGULA_LETRA.sub(', ', saida)
    return re.sub(r'\s{2,}', ' ', saida).strip()


def titulo_fonte_pendente(texto: str) -> bool:
    """True se o título da fonte ainda precisa de tradução, depois da limpeza determinística.

    Frase já marcada como português (acento ou stopword) não volta à fila só
    porque o nome da instituição tem uma palavra inglesa. «History» e o
    glossário residual (form 990, bylaws, proxy) continuam pendentes.
    """
    if not isinstance(texto, str) or not texto.strip():
        return False
    limpo = limpar_titulo_fonte(texto)
    sem_paren = re.sub(r'\([^)]*\)', ' ', limpo)
    if _TERMO_FONTE.search(sem_paren):
        return True
    if _marca_portugues(limpo):
        return False
    return parece_ingles(limpo)


def numeros(texto: str) -> list[str]:
    return _DIGITOS.findall(texto)


def numeros_preservados(original: str, traduzido: str) -> bool:
    precisa = Counter(numeros(original))
    tem = Counter(numeros(traduzido))
    return all(tem[k] >= v for k, v in precisa.items())
