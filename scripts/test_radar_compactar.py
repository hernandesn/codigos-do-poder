import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from radar_compactar import compactar, dumps

RAIZ = Path(__file__).resolve().parents[2]
REAL = RAIZ / 'in' / 'radar-2026-12-08.json'


def chaves(valor):
    achadas = set()
    if isinstance(valor, dict):
        achadas.update(valor.keys())
        for item in valor.values():
            achadas.update(chaves(item))
    elif isinstance(valor, list):
        for item in valor:
            achadas.update(chaves(item))
    return achadas


def fixture():
    return {
        'dia': '2026-12-08',
        'gerado_em': '2026-12-08T06:29:49-04:00',
        'base_contagens': [3, 4, 5],
        'n_noticias_pos_filtro': 2,
        'itens': [{
            'id': 'n1',
            'titulo': 'Título de teste',
            'link': 'https://exemplo.test/n1',
            'veiculo': 'Folha',
            'data': '2026-12-07T18:00:00-04:00',
            'nota': 'não pode vazar',
            'outras_fontes': [
                {'veiculo': 'Folha', 'link': 'https://exemplo.test/igual'},
                {'veiculo': 'Outro', 'link': 'https://exemplo.test/o'},
                {'veiculo': 'Terceiro', 'link': 'https://exemplo.test/t'},
            ],
            'vizinhanca': {
                'a': {
                    'nome': 'Entidade A',
                    'tipo': 'pessoa',
                    'nota': 'descartar',
                    'n_relacoes': 3,
                    'um_salto': [{
                        'de_nome': 'Entidade A',
                        'para_nome': 'Entidade B',
                        'tipo': 'cargo',
                        'peso': 2,
                        'periodo': '2020',
                        'estado': 'historico',
                        'grau': 'indicado',
                        'afirmacao': 'A ocupou cargo.',
                        'limite': 'Não é comando.',
                        'localizador': 'pagina 9',
                        'fontes': [{
                            'titulo': 'Registro',
                            'editor': 'Diário',
                            'url': 'https://exemplo.test/f',
                            'localizador': 'não copiar',
                            'nota': 'não copiar',
                        }, {
                            'titulo': 'Ruim',
                            'editor': 'X',
                            'url': 'nota interna',
                        }],
                    }, {
                        'de_nome': 'Entidade A',
                        'para_nome': 'Entidade C',
                        'tipo': 'cargo',
                        'peso': 9,
                        'grau': 'documentado',
                        'afirmacao': 'Fato curto.',
                        'limite': 'Limite curto.',
                        'fontes': [{'titulo': 'Ofício', 'editor': None, 'url': 'https://exemplo.test/g'}],
                    }],
                    'dois_saltos': [{
                        'de_nome': 'Brother Sam',
                        'para_nome': 'Projeto Assobio',
                        'afirmacao': 'não entra',
                        'fontes': [{'titulo': 'X', 'url': 'https://exemplo.test/z'}],
                    }],
                },
            },
            'hipoteses': [{
                'de_nome': 'Entidade A',
                'para_nome': 'Entidade D',
                'tipo': 'programa',
                'peso': 1,
                'afirmacao': 'Leitura a testar.',
                'limite': 'Não é fato.',
                'fontes': [{'titulo': 'Nota', 'editor': 'Revista', 'url': 'https://exemplo.test/h'}],
            }],
        }],
    }


class CompactarTest(unittest.TestCase):
    def test_fixture_minima(self):
        payload = compactar(fixture())
        self.assertEqual(payload['versao'], 2)
        self.assertEqual(payload['base'], {'entidades': 3, 'relacoes': 4, 'fontes': 5})
        self.assertEqual(payload['n_noticias'], 2)
        item = payload['itens'][0]
        self.assertEqual(item['tambem'], ['Outro', 'Terceiro'])
        self.assertEqual([lig['para'] for lig in item['ligacoes']], ['Entidade C', 'Entidade B'])
        self.assertEqual(item['ligacoes'][0]['grau'], 'documentado')
        self.assertEqual(item['ligacoes'][0]['fontes'][0]['editor'], '')
        self.assertEqual(item['hipoteses'][0]['grau'], 'hipotese')
        texto = dumps(payload)
        self.assertNotIn('Brother', texto)
        self.assertNotIn('Assobio', texto)
        self.assertNotIn('localizador', chaves(payload))
        self.assertNotIn('nota', chaves(payload))
        self.assertLessEqual(len(texto.encode()), 250 * 1024)
        self.assertEqual(item['titulo_pt'], item['titulo'])
        self.assertEqual([f['url'] for f in item['fontes_item']], [
            'https://exemplo.test/n1',
            'https://exemplo.test/g',
            'https://exemplo.test/f',
            'https://exemplo.test/h',
        ])
        self.assertEqual(item['fontes_item'][0], {
            'editor': 'Folha',
            'titulo': item['titulo_pt'],
            'url': 'https://exemplo.test/n1',
        })
        self.assertIs(item['fontes_item'][1], item['ligacoes'][0]['fontes'][0])
        self.assertNotIn('redacao', item)
        self.assertNotIn('redacao_dia', payload)

    def test_fontes_item_dedupe_e_titulo_pt(self):
        doc = fixture()
        salto = doc['itens'][0]['vizinhanca']['a']['um_salto'][1]
        salto['fontes'].append({'titulo': 'Repete', 'editor': 'Z', 'url': 'https://exemplo.test/g'})
        salto['fontes'].append({'titulo': 'A noticia', 'editor': 'Folha', 'url': 'https://exemplo.test/n1'})
        doc['itens'][0]['titulo'] = ('Frase longa de manchete. ' * 40).strip()
        item = compactar(doc)['itens'][0]
        self.assertLessEqual(len(item['titulo_pt']), 300)
        self.assertTrue(item['titulo_pt'].endswith('.'))
        self.assertNotEqual(item['titulo_pt'], item['titulo'])
        self.assertEqual(item['fontes_item'][0]['titulo'], item['titulo_pt'])
        self.assertEqual([f['url'] for f in item['fontes_item']], [
            'https://exemplo.test/n1',
            'https://exemplo.test/g',
            'https://exemplo.test/f',
            'https://exemplo.test/h',
        ])
        self.assertEqual(len({f['url'] for f in item['fontes_item']}), len(item['fontes_item']))

    def test_limite_longo_corta_na_frase(self):
        doc = fixture()
        salto = doc['itens'][0]['vizinhanca']['a']['um_salto'][0]
        salto['limite'] = ('Frase curta. ' + ('Palavra ' * 400)).strip()
        limite = compactar(doc)['itens'][0]['ligacoes'][-1]['limite']
        self.assertLessEqual(len(limite), 1200)
        self.assertTrue(limite.endswith('.'))

    def test_contexto_base_passa_e_corta(self):
        doc = fixture()
        lig = {
            'afirmacao': 'A entidade ocupou um cargo registrado.',
            'de': 'Entidade A',
            'estado': 'historico',
            'fontes': [{'editor': 'Diário', 'titulo': 'Registro antigo', 'url': 'https://exemplo.test/f'}],
            'grau': 'documentado',
            'limite': 'Não fecha o fato.',
            'para': 'Entidade B',
            'periodo': '2020',
            'peso': 1,
            'tipo': 'cargo',
            'nota': 'fora',
        }
        doc['itens'][0]['contexto_base'] = {
            'atores': [{'nome': 'Entidade A', 'nos': ['Entidade A'], 'extra': 1}],
            'ligacoes': [{**lig, 'para': f'Polo {i}'} for i in range(5)],
            'vazio': ['QI Tech'],
            'nota': 'fora',
        }
        item = compactar(doc)['itens'][0]
        ctx = item['contexto_base']
        self.assertEqual(len(ctx['ligacoes']), 4)
        self.assertEqual(ctx['vazio'], ['QI Tech'])
        self.assertNotIn('nota', ctx)
        self.assertNotIn('extra', ctx['atores'][0])
        self.assertNotIn('nota', ctx['ligacoes'][0])

    def test_contexto_pesquisa_passa_corta_e_casa_url(self):
        doc = fixture()
        doc['itens'][0]['contexto_pesquisa'] = {
            'origem': 'nao vai',
            'linha_do_tempo': [{
                'data': '28/03/2025',
                'fato': 'O BRB pediu a compra. ' + ('detalhe ' * 80),
                'fonte': 'BRB',
                'url_fonte_principal': 'https://exemplo.test/n1',
            }],
            'atribuido_pela_imprensa': ['Segundo a Folha, há um contrato.'],
            'divergencias_nao_resolvidas': ['As fontes divergem sobre o valor.'],
            'relatorios_sigilosos': 'Os relatórios são sigilosos.',
        }
        item = compactar(doc)['itens'][0]
        ctx = item['contexto_pesquisa']
        self.assertEqual(ctx['linha_do_tempo'][0]['fonte_i'], 1)
        self.assertLessEqual(len(ctx['linha_do_tempo'][0]['fato']), 600)
        self.assertGreater(len(ctx['linha_do_tempo'][0]['fato']), 400)
        self.assertNotIn('origem', ctx)
        self.assertEqual(ctx['relatorios_sigilosos'], 'Os relatórios são sigilosos.')
        sem = fixture()
        self.assertNotIn('contexto_pesquisa', compactar(sem)['itens'][0])

    def test_json_real(self):
        if not REAL.is_file():
            self.skipTest('in/radar-2026-12-08.json ausente')
        doc = json.loads(REAL.read_text(encoding='utf-8'))
        payload = compactar(doc)
        texto = dumps(payload)
        self.assertEqual(payload['versao'], 2)
        self.assertEqual(payload['dia'], '2026-12-08')
        self.assertEqual(len(payload['itens']), 12)
        self.assertEqual(payload['n_noticias'], 137)
        self.assertEqual(payload['base']['entidades'], 1784)
        self.assertNotIn('Brother', texto)
        self.assertNotIn('Assobio', texto)
        self.assertNotIn('localizador', chaves(payload))
        self.assertLess(len(texto.encode()), 250 * 1024)
        self.assertEqual(dumps(payload), dumps(compactar(doc)))
        for item in payload['itens']:
            self.assertLessEqual(len(item['titulo_pt']), 300)
            if len(item['titulo']) <= 300:
                self.assertEqual(item['titulo_pt'], item['titulo'])
            fontes = item['fontes_item']
            self.assertGreaterEqual(len(fontes), 1)
            self.assertLessEqual(len(fontes), 12)
            self.assertEqual(len({f['url'] for f in fontes}), len(fontes))
            self.assertEqual(fontes[0]['url'], item['link'])
            self.assertEqual(fontes[0]['titulo'], item['titulo_pt'])
            self.assertEqual(fontes[0]['editor'], item['veiculo'])
            vistos = {item['link']}
            ordem = []
            for lig in item['ligacoes'] + item['hipoteses']:
                for fonte in lig['fontes']:
                    if fonte['url'] in vistos:
                        continue
                    vistos.add(fonte['url'])
                    ordem.append(fonte['url'])
                    if len(ordem) == 11:
                        break
                if len(ordem) == 11:
                    break
            self.assertEqual([f['url'] for f in fontes[1:]], ordem)
            self.assertLessEqual(len(item['ligacoes']) + len(item['hipoteses']), 6)
            self.assertLessEqual(len(item['tambem']), 5)
            self.assertTrue(item['link'].startswith('https://'))
            for lig in item['ligacoes'] + item['hipoteses']:
                self.assertLessEqual(len(lig['fontes']), 3)
                self.assertLessEqual(len(lig['afirmacao']), 1200)
                self.assertLessEqual(len(lig['limite']), 1200)
                for fonte in lig['fontes']:
                    self.assertNotIn(' ', fonte['url'])
                    self.assertLessEqual(len(fonte['url']), 600)


if __name__ == '__main__':
    unittest.main()
