#!/usr/bin/env python3
"""Gera mapa-completo/posicoes.json.

Dois modos:

1. Ancorado (padrão quando posicoes-ancora-30b1386.json está ao lado deste
   script). Cada id presente nas âncoras fica na coordenada publicada, com os
   mesmos cinco decimais, sem renormalizar e sem spring_layout. Ids sem âncora
   entram por dependência: a cada passo, o pendente com mais vizinhos já
   posicionados (empate: id) vai para o centróide desses vizinhos mais um
   deslocamento pequeno. O ângulo sai de um FNV-1a de 32 bits do id, não de
   hash() do Python. Uma espiral determinística procura uma vaga livre.

   A separação mínima entre centros é o menor valor entre o 5º percentil das
   distâncias ao vizinho mais próximo das âncoras e um piso. O piso é a soma
   de dois raios mínimos de nó (grau 0, não polo) no viewport em que esse raio,
   em unidades do arquivo, fica maior. O raio é o de grafo.js no enquadramento
   inicial (zoom relativo 1):

       raioNaTela = (1.1 + 1.25 * sqrt(grau)) * (polo ? 0.8 : 1) * (largura / 2400) * 1.6

   A caixa é a de prepararCena/limitesDe: 4% de folga em cada lado. Os canvases
   medidos em /mapa/#all são 1182×566 (viewport 1440×900) e 390×549 (390×844).
   Além da separação, a vaga tem de caber os discos: a distância a qualquer nó
   já posicionado é pelo menos a soma dos raios de mundo nos dois viewports.
   O grau desse raio é o de prepararCena: cada registro de ligação soma 1 em
   cada extremo, inclusive quando o par se repete. Não é a contagem de
   vizinhos distintos. Âncora não se move para abrir vaga.

   Nenhum id novo sai da caixa exata das âncoras (mínimo e máximo de x e de y),
   com margem de 0,0001 para dentro. O enquadramento de limitesDe em grafo.js
   usa esses extremos com 4% de folga de cada lado. Como os extremos continuam
   sendo âncoras, a caixa de enquadramento e a câmera inicial não crescem.
   A espiral da dependência recusa ponto fora da caixa; se não achar vaga,
   uma grade dentro da caixa escolhe o ponto livre mais perto do preferido.

   Pendente sem nenhum vizinho posicionado forma um componente novo, colocado
   dentro dessa caixa. Por dentro, um polígono regular reduzido (rotação pelo
   hash do menor id). O centro sai de uma varredura determinística de passo
   max(separação, 0,01): primeiro a grade a até 0,45 do centróide de um
   componente publicado que não é o maior (os satélites já no ar); se nenhum
   polígono couber, os cantos da caixa interna, do mais vazio ao mais cheio
   num raio de 0,40, e no empate sudeste, nordeste, sudoeste, noroeste. Não
   usa spring_layout.

2. Sem o arquivo de âncoras, o modo antigo permanece: spring_layout com semente
   3 e 300 iterações no componente principal, e o maior componente restante à
   direita. A ordem dos nós é a do arquivo.

Ligação com visibilidade «interna» não entra no layout. Qualquer outro valor
de visibilidade reprova e a saída não é escrita. A contagem de saída é o
número de nós. Duas execuções do mesmo modo geram os mesmos bytes.
"""
import argparse
import json
import math
import pathlib
import sys

import networkx as nx
import numpy as np

RAIZ = pathlib.Path(__file__).resolve().parents[1]
ENTRADA = RAIZ / 'dados-nucleo.json'
SAIDA = pathlib.Path(__file__).resolve().parent / 'posicoes.json'
NOME_ANCORA = 'posicoes-ancora-30b1386.json'
POLOS = frozenset(('ipes', 'rf', 'papacy'))
# Canvas real de /mapa/#all no enquadramento inicial, nos dois viewports pedidos.
VIEWPORTS = ((1182.0, 566.0), (390.0, 549.0))
ANGULO_AUREO = math.pi * (3.0 - math.sqrt(5.0))
FOLGA_ARREDONDAMENTO = 1e-4
MARGEM_CAIXA = 1e-4
ALCANCE_SATELITE = 0.45
ALCANCE_CANTO = 0.80
RAIO_CANTO_VAZIO = 0.40
PASSOS_ESPIRAL = 40000


def hash_estavel(texto):
    """FNV-1a de 32 bits. Estável entre processos; não usa hash()."""
    h = 2166136261
    for byte in str(texto).encode('utf-8'):
        h ^= byte
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def angulo_de(texto):
    return (hash_estavel(texto) / 4294967296.0) * 2.0 * math.pi


def arredondar(valor):
    numero = round(float(valor), 5)
    if numero == 0.0:
        return 0.0
    return numero


def layout(dados):
    grafo = nx.Graph()
    for no in dados['nos']:
        grafo.add_node(no['id'])
    for aresta in dados['conexoes']:
        grafo.add_edge(aresta['origem'], aresta['destino'])
    componentes = sorted(nx.connected_components(grafo), key=len, reverse=True)
    principal = grafo.subgraph(componentes[0])
    bruto = nx.spring_layout(
        principal,
        k=1.6 / math.sqrt(len(principal)),
        iterations=300,
        seed=3,
    )
    pontos = np.array(list(bruto.values()))
    centro = pontos.mean(0)
    raio = np.percentile(np.linalg.norm(pontos - centro, axis=1), 99)
    pos = {
        chave: [
            round(float((valor[0] - centro[0]) / raio * 1.3 - 0.25), 5),
            round(float((valor[1] - centro[1]) / raio), 5),
        ]
        for chave, valor in bruto.items()
    }
    resto = componentes[1:]
    quantidade = len(resto)
    for indice, conjunto in enumerate(resto):
        sub = grafo.subgraph(conjunto)
        if len(conjunto) > 1:
            local = nx.spring_layout(sub, seed=1)
        else:
            local = {next(iter(conjunto)): np.array([0.0, 0.0])}
        nuvem = np.array(list(local.values()))
        nuvem = nuvem - nuvem.mean(0)
        maior = np.abs(nuvem).max() or 1
        tamanho = 0.03 + 0.012 * math.sqrt(len(conjunto))
        angulo = 2 * math.pi * (indice + 0.5) / quantidade + 0.35
        distancia = 1.22 + 0.10 * (indice % 2)
        cx, cy = distancia * math.cos(angulo) * 1.35, distancia * math.sin(angulo)
        if indice == 0:
            tamanho, cx, cy = 0.42, 1.45, -0.05
        for chave, valor in zip(local.keys(), nuvem):
            pos[chave] = [
                round(float(cx + valor[0] / maior * tamanho), 5),
                round(float(cy + valor[1] / maior * tamanho), 5),
            ]
    return pos


def exigir_conexoes_publicas(lista):
    """Descarta visibilidade interna. Outro valor reprova sem escrever a saída."""
    saida = []
    for aresta in lista or []:
        if not isinstance(aresta, dict) or 'visibilidade' not in aresta:
            saida.append(aresta)
            continue
        if aresta.get('visibilidade') == 'interna':
            continue
        raise ValueError(
            f'visibilidade inválida {aresta.get("visibilidade")!r}; saída não escrita.')
    return saida


def adjacencia(dados):
    ids = []
    vistos = set()
    for no in dados['nos']:
        if not isinstance(no, dict) or 'id' not in no:
            raise ValueError('nó sem id')
        ident = no['id']
        if ident in vistos:
            raise ValueError(f'id de nó repetido: {ident}')
        vistos.add(ident)
        ids.append(ident)
    adj = {ident: set() for ident in ids}
    graus = {ident: 0 for ident in ids}
    for aresta in dados['conexoes']:
        if not isinstance(aresta, dict):
            continue
        origem = aresta.get('origem')
        destino = aresta.get('destino')
        if origem not in adj or destino not in adj:
            continue
        # O mesmo critério de prepararCena: cada registro conta no raio,
        # mesmo com o par repetido. Laço não vira vizinho de posicionamento.
        graus[origem] += 1
        graus[destino] += 1
        if origem == destino:
            continue
        adj[origem].add(destino)
        adj[destino].add(origem)
    return ids, adj, graus


def caixa_de(pontos):
    xs = [p[0] for p in pontos]
    ys = [p[1] for p in pontos]
    dx = (max(xs) - min(xs)) or 1.0
    dy = (max(ys) - min(ys)) or 1.0
    return dx * 1.08, dy * 1.08


def k_enquadramento(caixa_w, caixa_h, canvas_w, canvas_h):
    return min(canvas_w / caixa_w, canvas_h / caixa_h)


def raio_mundo(grau, polo, caixa_w, caixa_h):
    """Maior raio do nó, em unidades do arquivo, nos viewports do canvas."""
    base = 1.1 + 1.25 * math.sqrt(grau if grau > 0 else 0.0)
    fator = 0.8 if polo else 1.0
    maior = 0.0
    for canvas_w, canvas_h in VIEWPORTS:
        k = k_enquadramento(caixa_w, caixa_h, canvas_w, canvas_h)
        tela = base * fator * (canvas_w / 2400.0) * 1.6
        maior = max(maior, tela / k)
    return maior


def percentil_linear(valores, percentual):
    ordenados = sorted(valores)
    if not ordenados:
        raise ValueError('sem distâncias para o percentil')
    if len(ordenados) == 1:
        return ordenados[0]
    posicao = (len(ordenados) - 1) * (percentual / 100.0)
    indice = int(math.floor(posicao))
    fracao = posicao - indice
    if indice >= len(ordenados) - 1:
        return ordenados[-1]
    return ordenados[indice] * (1.0 - fracao) + ordenados[indice + 1] * fracao


def distancias_ao_vizinho(pontos):
    total = len(pontos)
    saida = []
    for i in range(total):
        xi, yi = pontos[i]
        melhor = None
        for j in range(total):
            if i == j:
                continue
            dist = math.hypot(xi - pontos[j][0], yi - pontos[j][1])
            if melhor is None or dist < melhor:
                melhor = dist
        saida.append(melhor)
    return saida


class Ocupacao:
    def __init__(self, passo):
        self.passo = passo
        self.celulas = {}
        self.itens = []
        self.raio_max = 0.0

    def adicionar(self, x, y, raio):
        self.itens.append((x, y, raio))
        if raio > self.raio_max:
            self.raio_max = raio
        chave = (math.floor(x / self.passo), math.floor(y / self.passo))
        self.celulas.setdefault(chave, []).append(len(self.itens) - 1)

    def livre(self, x, y, raio, separacao):
        alcance = max(separacao, raio + self.raio_max)
        n = int(math.ceil(alcance / self.passo)) + 1
        cx = math.floor(x / self.passo)
        cy = math.floor(y / self.passo)
        for ix in range(cx - n, cx + n + 1):
            for iy in range(cy - n, cy + n + 1):
                for idx in self.celulas.get((ix, iy), ()):
                    ox, oy, oraio = self.itens[idx]
                    need = max(separacao, raio + oraio)
                    if math.hypot(x - ox, y - oy) < need - 1e-12:
                        return False
        return True


def escolher_pendente(pendentes, posicionados, adj):
    melhor = None
    chave = None
    for ident in sorted(pendentes):
        vizinhos = 0
        for vizinho in adj[ident]:
            if vizinho in posicionados:
                vizinhos += 1
        if vizinhos <= 0:
            continue
        cand = (-vizinhos, ident)
        if chave is None or cand < chave:
            chave = cand
            melhor = ident
    return melhor


def centróide(pontos):
    sx = 0.0
    sy = 0.0
    for x, y in pontos:
        sx += x
        sy += y
    n = len(pontos)
    return sx / n, sy / n


def extremos_de(pontos):
    xmin = ymin = math.inf
    xmax = ymax = -math.inf
    for x, y in pontos:
        if x < xmin:
            xmin = x
        if y < ymin:
            ymin = y
        if x > xmax:
            xmax = x
        if y > ymax:
            ymax = y
    return xmin, ymin, xmax, ymax


def caixa_interna(extremos):
    xmin, ymin, xmax, ymax = extremos
    return (
        xmin + MARGEM_CAIXA,
        ymin + MARGEM_CAIXA,
        xmax - MARGEM_CAIXA,
        ymax - MARGEM_CAIXA,
    )


def dentro(x, y, caixa):
    xmin, ymin, xmax, ymax = caixa
    return xmin - 1e-9 <= x <= xmax + 1e-9 and ymin - 1e-9 <= y <= ymax + 1e-9


def buscar_grade(ox, oy, raio_no, ocupacao, separacao, caixa):
    """Ponto livre dentro da caixa, o mais perto do preferido. Empate: x, depois y."""
    xmin, ymin, xmax, ymax = caixa
    passo = separacao if separacao > 0 else MARGEM_CAIXA
    n_x = int(math.floor((xmax - xmin) / passo + 1e-9))
    n_y = int(math.floor((ymax - ymin) / passo + 1e-9))
    melhor = None
    chave = None
    for j in range(n_y + 1):
        y = ymin + j * passo
        if y > ymax + 1e-12:
            continue
        for i in range(n_x + 1):
            x = xmin + i * passo
            if x > xmax + 1e-12:
                continue
            xr = arredondar(x)
            yr = arredondar(y)
            if not dentro(xr, yr, caixa):
                continue
            if not ocupacao.livre(xr, yr, raio_no, separacao):
                continue
            cand = (math.hypot(xr - ox, yr - oy), xr, yr)
            if chave is None or cand < chave:
                chave = cand
                melhor = (xr, yr)
    return melhor


def buscar_vaga(ox, oy, angulo, raio_no, ocupacao, separacao, caixa):
    for i in range(PASSOS_ESPIRAL):
        if i == 0:
            x, y = ox, oy
        else:
            passo = separacao * math.sqrt(i)
            ang = angulo + i * ANGULO_AUREO
            x = ox + passo * math.cos(ang)
            y = oy + passo * math.sin(ang)
        xr = arredondar(x)
        yr = arredondar(y)
        if not dentro(xr, yr, caixa):
            continue
        if ocupacao.livre(xr, yr, raio_no, separacao):
            return xr, yr
    return buscar_grade(ox, oy, raio_no, ocupacao, separacao, caixa)


def mini_layout(ids, separacao, raios):
    """Polígono regular reduzido. A corda mínima cobre a separação e os raios."""
    ordem = sorted(ids)
    n = len(ordem)
    giro = angulo_de(ordem[0])
    if n == 1:
        return {ordem[0]: (0.0, 0.0)}
    raio = 0.0
    for i in range(n):
        for j in range(i + 1, n):
            passos = min(j - i, n - (j - i))
            abertura = passos * (2.0 * math.pi / n)
            seno = math.sin(abertura / 2.0)
            if seno < 1e-9:
                continue
            preciso = max(separacao, raios[ordem[i]] + raios[ordem[j]]) + FOLGA_ARREDONDAMENTO
            raio = max(raio, preciso / (2.0 * seno))
    local = {}
    for i, ident in enumerate(ordem):
        ang = giro + 2.0 * math.pi * i / n
        local[ident] = (raio * math.cos(ang), raio * math.sin(ang))
    return local


def componentes_soltos(ids, posicionados, adj):
    falta = {ident for ident in ids if ident not in posicionados}
    comps = []
    for inicio in ids:
        if inicio not in falta:
            continue
        fila = [inicio]
        falta.remove(inicio)
        comp = []
        while fila:
            atual = fila.pop()
            comp.append(atual)
            for vizinho in sorted(adj[atual]):
                if vizinho in falta:
                    falta.remove(vizinho)
                    fila.append(vizinho)
        comps.append(sorted(comp))
    comps.sort(key=lambda comp: comp[0])
    return comps


def encaixar(cx, cy, local, raios, ocupacao, separacao, caixa):
    candidatos = {}
    for ident in sorted(local):
        lx, ly = local[ident]
        xr = arredondar(cx + lx)
        yr = arredondar(cy + ly)
        if not dentro(xr, yr, caixa):
            return None
        if not ocupacao.livre(xr, yr, raios[ident], separacao):
            return None
        candidatos[ident] = (xr, yr)
    ids_locais = sorted(candidatos)
    for i in range(len(ids_locais)):
        for j in range(i + 1, len(ids_locais)):
            a = ids_locais[i]
            b = ids_locais[j]
            need = max(separacao, raios[a] + raios[b])
            if math.hypot(candidatos[a][0] - candidatos[b][0], candidatos[a][1] - candidatos[b][1]) < need - 1e-12:
                return None
    return candidatos


def centroides_satelite(ancoras, adj):
    """Centróides dos componentes publicados que não são o maior.

    O maior (empate: menor id) é o miolo. Os demais são os satélites já no ar.
    Âncora que não está neste grafo não entra. Se nenhuma entra, usa a âncora
    de maior x (empate: menor y, depois o id).
    """
    ids = sorted(ident for ident in ancoras if ident in adj)
    if not ids:
        ident = max(ancoras, key=lambda item: (ancoras[item][0], -ancoras[item][1], item))
        return [tuple(ancoras[ident])]
    falta = set(ids)
    comps = []
    for inicio in ids:
        if inicio not in falta:
            continue
        fila = [inicio]
        falta.remove(inicio)
        comp = []
        while fila:
            atual = fila.pop()
            comp.append(atual)
            for vizinho in sorted(adj[atual]):
                if vizinho in falta:
                    falta.remove(vizinho)
                    fila.append(vizinho)
        comps.append(sorted(comp))
    comps.sort(key=lambda comp: (-len(comp), comp[0]))
    if len(comps) <= 1:
        ident = max(ids, key=lambda item: (ancoras[item][0], -ancoras[item][1], item))
        return [tuple(ancoras[ident])]
    centros = []
    for comp in comps[1:]:
        sx = 0.0
        sy = 0.0
        for ident in comp:
            sx += ancoras[ident][0]
            sy += ancoras[ident][1]
        centros.append((sx / len(comp), sy / len(comp)))
    return centros


def cantos_da_caixa(caixa, ancoras):
    """Cantos internos, do mais vazio ao mais cheio. Empate: SE, NE, SW, NW."""
    xmin, ymin, xmax, ymax = caixa
    ordem = (
        (xmax, ymin),
        (xmax, ymax),
        (xmin, ymin),
        (xmin, ymax),
    )
    pontos = list(ancoras.values())

    def vizinhos(x, y):
        total = 0
        for ax, ay in pontos:
            if math.hypot(ax - x, ay - y) <= RAIO_CANTO_VAZIO:
                total += 1
        return total

    return sorted(ordem, key=lambda ponto: (vizinhos(ponto[0], ponto[1]),))


def _grade_no_alcance(origem_x, origem_y, alcance, caixa, passo):
    xmin, ymin, xmax, ymax = caixa
    i0 = int(math.floor(((origem_x - alcance) - xmin) / passo)) - 1
    i1 = int(math.ceil(((origem_x + alcance) - xmin) / passo)) + 1
    j0 = int(math.floor(((origem_y - alcance) - ymin) / passo)) - 1
    j1 = int(math.ceil(((origem_y + alcance) - ymin) / passo)) + 1
    pontos = []
    for i in range(i0, i1 + 1):
        x = xmin + i * passo
        if x < xmin - 1e-12 or x > xmax + 1e-12:
            continue
        for j in range(j0, j1 + 1):
            y = ymin + j * passo
            if y < ymin - 1e-12 or y > ymax + 1e-12:
                continue
            dist = math.hypot(x - origem_x, y - origem_y)
            if dist > alcance + 1e-12:
                continue
            pontos.append((dist, x, y))
    pontos.sort()
    return pontos


def colocar_componente(comp, ocupacao, separacao, raios, caixa, centros_sat, ancoras):
    """Polígono numa vaga livre dentro da caixa. Perto de satélite, senão num canto."""
    local = mini_layout(comp, separacao, raios)
    passo = max(separacao, 0.01)
    janela = {}
    for sx, sy in centros_sat:
        for dist, x, y in _grade_no_alcance(sx, sy, ALCANCE_SATELITE, caixa, passo):
            chave = (round(x, 8), round(y, 8))
            anterior = janela.get(chave)
            if anterior is None or dist < anterior:
                janela[chave] = dist
    for chave in sorted(janela, key=lambda item: (janela[item], item[0], item[1])):
        colocado = encaixar(chave[0], chave[1], local, raios, ocupacao, separacao, caixa)
        if colocado is not None:
            return colocado
    for canto in cantos_da_caixa(caixa, ancoras):
        for _dist, x, y in _grade_no_alcance(canto[0], canto[1], ALCANCE_CANTO, caixa, passo):
            colocado = encaixar(x, y, local, raios, ocupacao, separacao, caixa)
            if colocado is not None:
                return colocado
    return None


def parametros(caixa_w, caixa_h, p5):
    piso = math.floor(2.0 * raio_mundo(0, False, caixa_w, caixa_h) * 100000.0) / 100000.0
    if piso <= 0:
        raise ValueError('piso de separação inválido')
    separacao = min(p5, piso)
    return piso, separacao


def raios_de(ids, graus, caixa_w, caixa_h):
    return {
        ident: raio_mundo(graus[ident], ident in POLOS, caixa_w, caixa_h) + FOLGA_ARREDONDAMENTO / 2.0
        for ident in ids
    }


def montar_ocupacao(ids, ancoras, pos, raios, raio_obstaculo):
    ocupacao = Ocupacao(0.05)
    for ident in ids:
        if ident not in pos:
            continue
        ocupacao.adicionar(pos[ident][0], pos[ident][1], raios[ident])
    for ident in ancoras:
        if ident in pos:
            continue
        x, y = ancoras[ident]
        ocupacao.adicionar(x, y, raio_obstaculo)
    return ocupacao


def layout_ancorado_uma_vez(ids, adj, graus, ancoras, caixa_w, caixa_h, p5, caixa, centros_sat):
    piso, separacao = parametros(caixa_w, caixa_h, p5)
    raios = raios_de(ids, graus, caixa_w, caixa_h)
    raio_min = raio_mundo(0, False, caixa_w, caixa_h) + FOLGA_ARREDONDAMENTO / 2.0
    pos = {}
    for ident in ids:
        if ident in ancoras:
            pos[ident] = [ancoras[ident][0], ancoras[ident][1]]
    ocupacao = montar_ocupacao(ids, ancoras, pos, raios, raio_min)
    posicionados = {ident for ident in ids if ident in pos}
    pendentes = {ident for ident in ids if ident not in pos}
    while True:
        ident = escolher_pendente(pendentes, posicionados, adj)
        if ident is None:
            break
        vizinhos = sorted(v for v in adj[ident] if v in posicionados)
        cx, cy = centróide([pos[v] for v in vizinhos])
        ang = angulo_de(ident)
        ox = cx + separacao * math.cos(ang)
        oy = cy + separacao * math.sin(ang)
        vaga = buscar_vaga(ox, oy, ang, raios[ident], ocupacao, separacao, caixa)
        if vaga is None:
            raise ValueError(f'sem vaga para {ident}')
        pos[ident] = [vaga[0], vaga[1]]
        ocupacao.adicionar(vaga[0], vaga[1], raios[ident])
        posicionados.add(ident)
        pendentes.remove(ident)
    for comp in componentes_soltos(ids, posicionados, adj):
        colocado = colocar_componente(
            comp, ocupacao, separacao, raios, caixa, centros_sat, ancoras)
        if colocado is None:
            raise ValueError(f'sem vaga para o componente {comp[0]}')
        for ident, (x, y) in colocado.items():
            if not dentro(x, y, caixa):
                raise ValueError(f'componente fora da caixa: {ident}')
            pos[ident] = [x, y]
            ocupacao.adicionar(x, y, raios[ident])
            posicionados.add(ident)
    for ident in ids:
        if ident not in ancoras:
            if ident in pos and not dentro(pos[ident][0], pos[ident][1], caixa):
                raise ValueError(f'nó fora da caixa: {ident}')
            continue
        if pos[ident][0] != ancoras[ident][0] or pos[ident][1] != ancoras[ident][1]:
            raise ValueError(f'âncora movida: {ident}')
    return pos, piso, separacao


def validar_discos(pos, ids, graus, novos):
    pontos = [pos[ident] for ident in ids]
    caixa_w, caixa_h = caixa_de(pontos)
    for ident in novos:
        x, y = pos[ident]
        if not math.isfinite(x) or not math.isfinite(y):
            raise ValueError(f'posição inválida: {ident}')
        for outro in ids:
            if outro == ident:
                continue
            dist = math.hypot(x - pos[outro][0], y - pos[outro][1])
            for canvas_w, canvas_h in VIEWPORTS:
                k = k_enquadramento(caixa_w, caixa_h, canvas_w, canvas_h)
                base_a = 1.1 + 1.25 * math.sqrt(graus[ident] if graus[ident] > 0 else 0.0)
                base_b = 1.1 + 1.25 * math.sqrt(graus[outro] if graus[outro] > 0 else 0.0)
                tela_a = base_a * (0.8 if ident in POLOS else 1.0) * (canvas_w / 2400.0) * 1.6
                tela_b = base_b * (0.8 if outro in POLOS else 1.0) * (canvas_w / 2400.0) * 1.6
                if dist * k + 1e-6 < tela_a + tela_b:
                    return False
    return True


def validar_piso(pos, ids, novos, piso):
    for ident in novos:
        x, y = pos[ident]
        for outro in ids:
            if outro == ident:
                continue
            if math.hypot(x - pos[outro][0], y - pos[outro][1]) + 1e-9 < piso:
                return False
    return True


def layout_ancorado(dados, ancoras):
    ids, adj, graus = adjacencia(dados)
    if not ancoras:
        raise ValueError('âncoras vazias')
    pontos = [(ancoras[ident][0], ancoras[ident][1]) for ident in ancoras]
    p5 = percentil_linear(distancias_ao_vizinho(pontos), 5)
    if not math.isfinite(p5) or p5 <= 0:
        raise ValueError('percentil de vizinhança inválido')
    extremos = extremos_de(pontos)
    caixa = caixa_interna(extremos)
    if caixa[0] >= caixa[2] or caixa[1] >= caixa[3]:
        raise ValueError('caixa de âncoras pequena demais para a margem')
    caixa_w, caixa_h = caixa_de(pontos)
    centros_sat = centroides_satelite(ancoras, adj)
    pos, piso, separacao = layout_ancorado_uma_vez(
        ids, adj, graus, ancoras, caixa_w, caixa_h, p5, caixa, centros_sat)
    novos = [ident for ident in ids if ident not in ancoras]
    reais = extremos_de(pos[ident] for ident in ids)
    if any(reais[i] < extremos[i] - 1e-9 for i in (0, 1)) or any(reais[i] > extremos[i] + 1e-9 for i in (2, 3)):
        raise ValueError('caixa de enquadramento cresceu')
    if not validar_discos(pos, ids, graus, novos) or not validar_piso(pos, ids, novos, piso):
        raise ValueError('layout ancorado não coube sem sobrepor discos')
    ordenado = {ident: pos[ident] for ident in ids}
    return ordenado, {
        'piso': piso,
        'separacao_min': separacao,
        'distancia_nn_p5': p5,
        'percentil_nn': 5,
        'margem_caixa': MARGEM_CAIXA,
    }


def ler_ancoras(caminho):
    doc = json.loads(caminho.read_text(encoding='utf-8'))
    if not isinstance(doc, dict):
        raise ValueError('âncoras inválidas')
    ref = doc.get('ref')
    bruto = doc.get('pos')
    if not isinstance(ref, str) or not ref:
        raise ValueError('âncoras sem ref')
    if not isinstance(bruto, dict) or not bruto:
        raise ValueError('âncoras sem pos')
    pos = {}
    for ident, par in bruto.items():
        if not isinstance(par, (list, tuple)) or len(par) < 2:
            raise ValueError(f'âncora inválida: {ident}')
        x, y = par[0], par[1]
        if isinstance(x, bool) or isinstance(y, bool):
            raise ValueError(f'âncora inválida: {ident}')
        if not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
            raise ValueError(f'âncora inválida: {ident}')
        if not math.isfinite(x) or not math.isfinite(y):
            raise ValueError(f'âncora inválida: {ident}')
        pos[ident] = [x, y]
    return ref, pos


def resolver_ancoras(explicito):
    if explicito is not None:
        if not explicito.is_file():
            raise ValueError('arquivo de âncoras ausente')
        return explicito
    padrao = pathlib.Path(__file__).resolve().parent / NOME_ANCORA
    if padrao.is_file():
        return padrao
    return None


def documento_livre(pos):
    return {
        'gerado_por': 'mapa-completo/gerar-posicoes.py',
        'algoritmo': 'networkx.spring_layout',
        'networkx': nx.__version__,
        'numpy': np.__version__,
        'seed_principal': 3,
        'iteracoes_principal': 300,
        'seed_satelite': 1,
        'nos': len(pos),
        'pos': pos,
    }


def documento_ancorado(pos, ref, extra):
    return {
        'gerado_por': 'mapa-completo/gerar-posicoes.py',
        'algoritmo': 'ancoras-30b1386+dependencia',
        'networkx': nx.__version__,
        'numpy': np.__version__,
        'seed_principal': 3,
        'iteracoes_principal': 300,
        'seed_satelite': 1,
        'ref_ancora': ref,
        'percentil_nn': extra['percentil_nn'],
        'distancia_nn_p5': extra['distancia_nn_p5'],
        'piso': extra['piso'],
        'separacao_min': extra['separacao_min'],
        'margem_caixa': extra['margem_caixa'],
        'nos': len(pos),
        'pos': pos,
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description='Gera posicoes.json a partir do núcleo.')
    parser.add_argument('--entrada', type=pathlib.Path, default=ENTRADA)
    parser.add_argument('--saida', type=pathlib.Path, default=SAIDA)
    parser.add_argument('--ancoras', type=pathlib.Path, default=None)
    args = parser.parse_args(argv)
    dados = json.loads(args.entrada.read_text(encoding='utf-8'))
    try:
        dados = dict(dados)
        dados['conexoes'] = exigir_conexoes_publicas(dados.get('conexoes'))
        caminho = resolver_ancoras(args.ancoras)
        if caminho is None:
            pos = layout(dados)
            documento = documento_livre(pos)
        else:
            ref, ancoras = ler_ancoras(caminho)
            pos, extra = layout_ancorado(dados, ancoras)
            documento = documento_ancorado(pos, ref, extra)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    faltam = [no['id'] for no in dados['nos'] if no['id'] not in pos]
    if faltam or len(pos) != len(dados['nos']):
        print(f'sem posição: {faltam[:8]}', file=sys.stderr)
        return 1
    for ident, par in pos.items():
        if not math.isfinite(par[0]) or not math.isfinite(par[1]):
            print(f'posição inválida: {ident}', file=sys.stderr)
            return 1
    args.saida.write_text(
        json.dumps(documento, ensure_ascii=False, separators=(',', ':')),
        encoding='utf-8')
    print(f'escrito {args.saida} nos={len(pos)}')
    for chave in ('kochpac', 'ipes', 'rf', 'papacy'):
        print(chave, pos.get(chave))
    return 0


if __name__ == '__main__':
    sys.exit(main())
