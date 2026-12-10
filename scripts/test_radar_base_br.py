import json
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from radar_base_br import (
    BASE_PADRAO,
    Indice,
    carregar_apelidos,
    carregar_base,
    grupos_de,
    ligacoes_de_sementes,
    recuperar,
)


def _fonte():
    return {
        'id': 'f1',
        'titulo': 'Registro de Alfa',
        'url': 'https://exemplo.test/alfa',
        'editor': 'Diário',
    }


def _aresta(ident, origem, destino, tipo, afirmacao):
    return {
        'id': ident,
        'origem': origem,
        'destino': destino,
        'tipo': tipo,
        'afirmacao': afirmacao,
        'confianca': 'alta',
        'fontes': ['f1'],
        'estado': 'retrato_documental',
        'limite': 'Não fecha o fato de hoje.',
        'periodo': '2024',
        'intensidade': 3,
    }


class BaseBrMiniTest(unittest.TestCase):
    def test_segundo_salto_repete_token_e_exame_fica_fora(self):
        doc = {
            'nos': [
                {'id': 'alfa_holding', 'nome': 'Alfa Holding'},
                {'id': 'alfa_part', 'nome': 'Alfa Participações'},
                {'id': 'alfa_inv', 'nome': 'Alfa Investimentos'},
                {'id': 'exame', 'nome': 'Revista Exame'},
            ],
            'fontes': [_fonte()],
            'conexoes': [
                _aresta('e1', 'alfa_holding', 'alfa_part', 'participacao', 'Alfa Holding detém Alfa Participações.'),
                _aresta('e2', 'alfa_part', 'alfa_inv', 'participacao', 'Alfa Participações detém Alfa Investimentos.'),
                _aresta('e3', 'alfa_holding', 'exame', 'propriedade_integral', 'Alfa Holding edita a revista.'),
                _aresta('e4', 'alfa_holding', 'alfa_part', 'relacao_familiar', 'A família controla o grupo.'),
            ],
        }
        indice = Indice(doc)
        ligs = ligacoes_de_sementes(indice, {'alfa_holding'}, 'Alfa Holding anunciou Alfa Investimentos')
        pares = {(lig['de'], lig['para']) for lig in ligs}
        self.assertIn(('Alfa Holding', 'Alfa Participações'), pares)
        self.assertIn(('Alfa Participações', 'Alfa Investimentos'), pares)
        self.assertFalse(any('Exame' in lado for par in pares for lado in par))
        self.assertFalse(any('família' in lig['afirmacao'].casefold() for lig in ligs))


class BaseBrRealTest(unittest.TestCase):
    def setUp(self):
        if not BASE_PADRAO.is_file():
            self.skipTest('base investigativa ausente')
        self.doc = carregar_base(BASE_PADRAO)
        self.apelidos = carregar_apelidos()

    def _ctx(self, texto):
        return recuperar(texto, self.doc, self.apelidos)

    def test_grupos_e_vazios_da_base_real(self):
        csn = self._ctx('Cade aprova venda da CSN Cimentos para a chinesa Huaxin sem restrições')
        self.assertEqual(csn['vazio'][:3], ['CSN', 'Steinbruch', 'Huaxin'])
        self.assertFalse(any('Itaú' in lig['de'] or 'Itaú' in lig['para'] for lig in csn['ligacoes']))

        qi = self._ctx('QI Tech recebe financiamento do BNDES para a captação anunciada')
        self.assertIn('QI Tech', qi['vazio'])
        self.assertEqual(len(qi['ligacoes']), 1)
        texto_qi = json.dumps(qi['ligacoes'], ensure_ascii=False)
        self.assertIn('BNDES', texto_qi)
        self.assertIn('BNDESPAR', texto_qi)

        btg = self._ctx('Sidônio Palmeira recebe convite ligado ao BTG Pactual e a André Esteves')
        self.assertIn('Sidônio Palmeira', btg['vazio'])
        self.assertTrue(any('Esteves' in lig['de'] or 'Esteves' in lig['para'] for lig in btg['ligacoes']))
        bruto_btg = json.dumps(btg['ligacoes'], ensure_ascii=False)
        self.assertNotIn('Abril', bruto_btg)
        self.assertNotIn('Exame', bruto_btg)
        self.assertNotIn('chairman', json.dumps(btg, ensure_ascii=False).casefold())

        csll = self._ctx('Aumento da CSLL poderia reduzir lucro do Itaú em até 4%, Santander em 2% e Bradesco em 1%, diz BTG')
        afirmacoes = ' '.join(lig['afirmacao'] for lig in csll['ligacoes'])
        self.assertIn('51,71', afirmacoes)
        self.assertIn('39,21', afirmacoes)
        self.assertNotIn('Johnston', afirmacoes)
        self.assertNotIn('Abril', json.dumps(csll['ligacoes'], ensure_ascii=False))
        self.assertNotIn('2008', afirmacoes)
        self.assertIn('Santander', csll['vazio'])
        self.assertIn('Bradesco', csll['vazio'])
        self.assertNotIn('btg_ator', grupos_de('CSLL de Itaú, diz BTG'))

        emendas = self._ctx('As maiores emendas parlamentares do ano foram publicadas')
        self.assertIn('emendas parlamentares', emendas['vazio'])
        self.assertEqual(emendas['ligacoes'], [])

        techs = self._ctx('Imposto sobre big techs e plataformas digitais')
        nomes = [a['nome'] for a in techs['atores']]
        if 'Meta' not in nomes:
            self.assertIn('big techs', techs['vazio'])
