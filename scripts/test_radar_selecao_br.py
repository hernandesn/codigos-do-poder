import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from radar_selecao_br import (
    Base,
    aplicar_teto,
    fundir_sobrepostos,
    ligacao_coerente,
    mesclar,
    titulo_fonte_pt,
)


def base_minima():
    return Base({
        'nos': [
            {'id': 'gates', 'nome': 'Bill Gates', 'tipo': 'pessoa'},
            {'id': 'gutt', 'nome': 'Guttmacher Institute', 'tipo': 'org'},
            {'id': 'bndes', 'nome': 'Banco Nacional de Desenvolvimento Econômico e Social (BNDES)', 'tipo': 'org'},
            {'id': 'par', 'nome': 'BNDES Participações S.A. — BNDESPAR', 'tipo': 'org'},
            {'id': 'itau', 'nome': 'Itaú Unibanco', 'tipo': 'org'},
            {'id': 'caso', 'nome': 'Caso Itaú-Unibanco 2008', 'tipo': 'org'},
        ],
        'fontes': [{
            'id': 'f1',
            'titulo': 'André Esteves — chairman e sócio sênior do BTG Pactual',
            'url': 'https://exemplo.test/edital',
            'editor': 'BNDES',
        }],
        'conexoes': [
            {
                'id': 'c-gates',
                'origem': 'gates',
                'destino': 'gutt',
                'tipo': 'financiamento',
                'afirmacao': 'Gates financiou o instituto em 2010, segundo o relatório publicado.',
                'confianca': 'alta',
                'fontes': ['f1'],
                'estado': 'historico',
                'limite': '',
                'periodo': '2010',
                'intensidade': 1,
            },
            {
                'id': 'c-bndes',
                'origem': 'bndes',
                'destino': 'par',
                'tipo': 'controle',
                'afirmacao': 'O edital apresenta a BNDES Participações como subsidiária integral do banco em 2021.',
                'confianca': 'alta',
                'fontes': ['f1'],
                'estado': 'retrato_documental',
                'limite': 'Não prova o financiamento citado na notícia.',
                'periodo': '2021',
                'intensidade': 5,
            },
            {
                'id': 'c-itau',
                'origem': 'itau',
                'destino': 'caso',
                'tipo': 'autoridade_decisora',
                'afirmacao': 'O caso de 2008 foi decidido pelo Cade e não descreve a CSN.',
                'confianca': 'alta',
                'fontes': ['f1'],
                'estado': 'historico',
                'limite': '',
                'periodo': '2008',
                'intensidade': 1,
            },
        ],
    })


class SelecaoBrTest(unittest.TestCase):
    def test_gancho_alheio_nao_entra(self):
        base = base_minima()
        self.assertEqual(base.ligacoes({'gates'}, 'Bill Gates comentou um inoculante agrícola'), [])
        self.assertFalse(ligacao_coerente(
            {'de': 'Bill Gates', 'para': 'Guttmacher Institute', 'tipo': 'financiamento'},
            'A matéria fala de inoculante e de Bill Gates',
        ))

    def test_estrutura_do_ator_citado_entra(self):
        ligs = base_minima().ligacoes({'bndes'}, 'A QI Tech vai captar recurso junto ao BNDES')
        self.assertEqual(ligs, [])
        self.assertFalse(ligacao_coerente(
            {
                'de': 'Banco Nacional de Desenvolvimento Econômico e Social (BNDES)',
                'para': 'BNDES Participações S.A. — BNDESPAR',
                'tipo': 'controle',
            },
            'A QI Tech vai captar recurso junto ao BNDES',
        ))
        self.assertTrue(ligacao_coerente(
            {'de': 'IUPAR', 'para': 'Itaú Unibanco Holding', 'tipo': 'controle'},
            'Aumento da CSLL poderia reduzir o lucro do Itaú',
        ))
        self.assertTrue(ligacao_coerente(
            {'de': 'Itaúsa', 'para': 'Itaú Unibanco Holding', 'tipo': 'participacao'},
            'Aumento da CSLL poderia reduzir o lucro do Itaú',
        ))

    def test_caso_antigo_de_outro_assunto_cai(self):
        self.assertEqual(
            base_minima().ligacoes({'itau'}, 'O Cade aprovou a venda da CSN Cimentos para a Huaxin'),
            [],
        )

    def test_titulo_de_fonte_sem_chairman(self):
        self.assertEqual(
            titulo_fonte_pt('André Esteves — chairman e sócio sênior do BTG Pactual'),
            'André Esteves — sócio sênior do BTG Pactual',
        )

    def test_funde_usaid(self):
        itens = [
            {
                'id': 'n1019',
                'titulo': 'Resposta da USAID',
                'titulo_pt': 'Resposta da USAID',
                'veiculo': 'NPR',
                'link': 'https://exemplo.test/a',
                'ligacoes': [{'de': 'USAID'}],
                'hipoteses': [],
                'fontes_item': [{'url': 'https://exemplo.test/a', 'titulo': 'Resposta', 'editor': 'NPR'}],
                'redacao': 'NPR informou a resposta [1].\n\nO órgão mudou de lugar [2].',
            },
            {
                'id': 'n1064',
                'titulo': 'E-mails da USAID',
                'titulo_pt': 'E-mails da USAID',
                'veiculo': 'Daily Torch',
                'link': 'https://exemplo.test/b',
                'ligacoes': [],
                'hipoteses': [],
                'fontes_item': [],
                'redacao': 'Daily Torch informou os e-mails [1].',
            },
        ]
        saida, avisos = fundir_sobrepostos(itens)
        self.assertEqual([item['id'] for item in saida], ['n1019'])
        self.assertEqual(avisos, ['fusao_usaid:n1019+n1064'])
        self.assertIn('Daily Torch informou', saida[0]['redacao'])
        self.assertEqual(len(saida[0]['fontes_item']), 2)

    def test_brasil_insuficiente_nao_completa(self):
        itens, avisos = aplicar_teto(
            [{'id': 'a'}, {'id': 'b'}],
            [{'id': 'z'}],
        )
        self.assertEqual([item['id'] for item in itens], ['a', 'b'])
        self.assertEqual(avisos, ['brasil_insuficiente:2'])

    def test_teto_prioriza_br(self):
        br = [{'id': f'b{i}'} for i in range(6)]
        itens, avisos = aplicar_teto(br, [{'id': 'mundo'}])
        self.assertEqual(len(itens), 6)
        self.assertNotIn('mundo', [item['id'] for item in itens])
        self.assertEqual(avisos, [])

    def test_teto_avisa_o_item_br_que_sai(self):
        br = [{'id': f'b{i}'} for i in range(7)]
        itens, avisos = aplicar_teto(br, [])
        self.assertEqual([item['id'] for item in itens], [f'b{i}' for i in range(6)])
        self.assertEqual(avisos, ['teto_br:b6'])

    def test_vaticano_nao_entra_e_nao_completa(self):
        payload = {
            'versao': 2,
            'dia': '2026-12-09',
            'itens': [{
                'id': 'n9',
                'titulo': 'USAID publica nota',
                'titulo_pt': 'USAID publica nota',
                'veiculo': 'NPR',
                'link': 'https://exemplo.test/usaid',
                'ligacoes': [],
                'hipoteses': [],
                'brasileiro': False,
            }],
        }
        coleta = {'noticias': [
            {
                'id': 'n1006',
                'regiao': 'BR',
                'titulo': 'Papa Leão XIV recebe o arcebispo no Vaticano nesta terça',
                'resumo': 'A agenda do dia no Vaticano.',
                'veiculo': 'Agência',
                'data': '2026-12-08T10:00:00-04:00',
                'link': 'https://exemplo.test/vaticano',
            },
            {
                'id': 'n0271',
                'regiao': 'BR',
                'titulo': 'Cade aprova venda da CSN Cimentos para chinesa Huaxin sem restrições',
                'resumo': 'O Cade aprovou a venda anunciada ao mercado no mês passado, sem restrição.',
                'veiculo': 'Folha',
                'data': '2026-12-08T18:00:00-04:00',
                'link': 'https://exemplo.test/cade',
            },
        ]}
        candidatos = {'candidatos': [
            {'noticia': 'n1006', 'entidade': 'uniao_br', 'nome': 'União', 'veiculo': 'Agência'},
            {'noticia': 'n0271', 'entidade': 'cade_br', 'nome': 'Cade', 'veiculo': 'Folha'},
        ]}
        saida, notas = mesclar(payload, candidatos, coleta, None)
        ids = [item['id'] for item in saida['itens']]
        self.assertEqual(ids, ['n0271'])
        self.assertIn('brasil_insuficiente:1', notas)
        self.assertTrue(saida['itens'][0]['brasileiro'])
        self.assertNotIn('redacao', saida['itens'][0])
        self.assertNotIn('redacao_dia', saida)
        vazio = saida['itens'][0]['contexto_base']['vazio']
        self.assertIn('CSN', vazio)
        self.assertIn('Steinbruch', vazio)
        self.assertIn('Huaxin', vazio)
        self.assertNotIn('informou:', json.dumps(saida['itens'][0], ensure_ascii=False))


if __name__ == '__main__':
    unittest.main()
