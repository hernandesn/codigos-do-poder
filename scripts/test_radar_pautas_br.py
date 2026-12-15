import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from radar_pautas_br import (
    PAUTAS,
    confirmado,
    dia_contingencia_prioritario,
    item_de_extra,
    ler_extras,
    ordenar_br,
    varrer,
)


def noticia(ident, titulo, veiculo, resumo=''):
    return {
        'id': ident,
        'regiao': 'BR',
        'titulo': titulo,
        'resumo': resumo,
        'veiculo': veiculo,
        'link': f'https://exemplo.test/{ident}',
        'data': '2026-12-09T10:00:00-04:00',
    }


MASTER = PAUTAS[0]


class PautasBrTest(unittest.TestCase):
    def test_lista_tem_os_temas(self):
        temas = [p.tema for p in PAUTAS]
        for nome in ('Banco Master', 'STF', 'PF', 'PGR', 'Banco Central', 'TCU', 'Congresso', 'Estatais', 'BNDES', 'Agro'):
            self.assertIn(nome, temas)

    def test_agrupa_e_exige_peso(self):
        coleta = {'noticias': [
            noticia(
                'n1',
                'Justiça determina que o BRB forneça dados das tratativas de compra do Master',
                'Folha de S.Paulo',
            ),
            noticia(
                'n2',
                'Projeto de lei para vender o BRB preserva a natureza estatal do controle do banco',
                'Valor Econômico',
            ),
            noticia(
                'n3',
                'Gestor de fundo pede ampliar a investigação sobre Tanure e Vorcaro no caso Master',
                'Folha de S.Paulo',
            ),
            noticia(
                'n4',
                'Como Vorcaro virou uma celebridade do noticiário financeiro nacional',
                'Folha de S.Paulo',
            ),
            noticia(
                'n5',
                'Blog pequeno comenta o caso Master e o banqueiro Vorcaro nesta manhã',
                'Blog X',
            ),
        ]}
        itens, notas = varrer(coleta, (MASTER,))
        ids = {item['id'] for item in itens}
        self.assertIn('n1', ids)
        self.assertIn('n3', ids)
        self.assertNotIn('n4', ids)
        self.assertNotIn('n5', ids)
        brb = next(item for item in itens if item['id'] == 'n1')
        self.assertTrue(brb['_promover'])
        self.assertEqual(brb['aviso'], 'base_sem_cobertura:Banco Master')
        self.assertEqual(brb['contexto_base']['ligacoes'], [])
        self.assertEqual(brb['contexto_base']['atores'], [])
        self.assertTrue(brb['contexto_base']['vazio'])
        self.assertEqual(len(brb['fontes_item']), 2)
        self.assertTrue(notas[0].startswith('pauta_sem_no:Banco Master:'))
        self.assertIn('n1', notas[0])
        self.assertIn('n2', notas[0])
        self.assertIn('n3', notas[0])

    def test_extra_sem_confirmacao_nao_entra(self):
        doc = {
            'id': 'x1',
            'titulo': 'PF envia relatórios',
            'veiculo': 'Folha',
            'link': 'https://exemplo.test/folha',
            'confirmacao': [{'veiculo': 'Folha', 'link': 'https://exemplo.test/folha', 'titulo': 'PF envia relatórios'}],
        }
        self.assertFalse(confirmado(doc))
        itens, notas = ler_extras(doc)
        self.assertEqual(itens, [])
        self.assertEqual(notas, ['extra_sem_confirmacao:x1'])

    def test_extra_com_dois_veiculos_ou_documento(self):
        doc = {
            'id': 'x1',
            'titulo': 'PF envia ao STF relatórios do caso Master',
            'veiculo': 'Folha',
            'link': 'https://exemplo.test/folha',
            'data': '2026-12-09T17:05-04:00',
            'confirmacao': [
                {'veiculo': 'Folha', 'link': 'https://exemplo.test/folha', 'titulo': 'PF envia relatórios'},
                {'veiculo': 'O Globo', 'link': 'https://exemplo.test/globo', 'titulo': 'PF envia relatórios'},
            ],
            'fatos': [{'n': 'F1', 'fonte': 'Folha', 'texto': 'A PF diz ver indícios.'}],
            'base_cobertura': {'aviso': 'base_sem_cobertura:Banco Master'},
        }
        itens, notas = ler_extras(doc)
        self.assertEqual(notas, [])
        self.assertEqual(itens[0]['id'], 'x1')
        self.assertEqual(itens[0]['data'], '2026-12-09T17:05:00-04:00')
        self.assertEqual(itens[0]['aviso'], 'base_sem_cobertura:Banco Master')
        self.assertEqual(itens[0]['contexto_base']['ligacoes'], [])
        self.assertEqual(itens[0]['fontes_item'][0]['url'], 'https://exemplo.test/folha')
        oficial = {
            'id': 'x2',
            'titulo': 'STF publica despacho sobre os relatórios da PF',
            'veiculo': 'STF',
            'link': 'https://portal.stf.jus.br/noticias/despacho',
            'confirmacao': [{
                'veiculo': 'STF',
                'link': 'https://portal.stf.jus.br/noticias/despacho',
                'titulo': 'Despacho',
            }],
        }
        self.assertTrue(confirmado(oficial))
        itens_of, _notas = ler_extras(oficial)
        self.assertEqual(itens_of[0]['id'], 'x2')

    def test_extra_fica_no_topo_e_abafa_a_pauta_do_mesmo_tema(self):
        pauta = {
            '_ids': ['n1'],
            '_ordem': 0,
            '_pontos': 20,
            '_promover': True,
            '_tema': 'Banco Master',
            'aviso': 'base_sem_cobertura:Banco Master',
            'id': 'n1',
        }
        entidade = {'id': 'n9', 'titulo': 'Cade'}
        extra = {'id': 'x1', 'aviso': 'base_sem_cobertura:Banco Master', '_ids': ['x1'], '_tema': 'Banco Master'}
        ordem = [item['id'] for item in ordenar_br([extra], [pauta], [entidade])]
        self.assertEqual(ordem, ['x1', 'n9'])

    def test_contexto_pesquisa_casa_url_e_nao_e_base(self):
        caminho = Path(__file__).resolve().parents[2] / 'in' / 'extras-1209-v2.json'
        extra = json.loads(caminho.read_text(encoding='utf-8'))
        item = item_de_extra(extra)
        self.assertIsNotNone(item)
        self.assertEqual(item['aviso'], 'base_sem_cobertura:Banco Master')
        self.assertLessEqual(len(item['fontes_item']), 12)
        self.assertGreaterEqual(len(item['fontes_item']), 8)
        ctx = item['contexto_pesquisa']
        self.assertEqual(len(ctx['linha_do_tempo']), 9)
        self.assertEqual(len(ctx['divergencias_nao_resolvidas']), 3)
        self.assertIn('sigilos', ctx['relatorios_sigilosos'])
        urls = [f['url'] for f in item['fontes_item']]
        for marco, bruto in zip(ctx['linha_do_tempo'], extra['contexto_pesquisa']['linha_do_tempo']):
            self.assertGreaterEqual(marco['fonte_i'], 1)
            self.assertEqual(urls[marco['fonte_i'] - 1], bruto['url_fonte_principal'])
        self.assertIn('28/03/2025', ctx['linha_do_tempo'][0]['data'])
        self.assertNotIn('origem', ctx)

    def test_contingencia_do_master_usa_sigilo_e_folha(self):
        caminho = Path(__file__).resolve().parents[2] / 'in' / 'extras-1209-v3.json'
        extra = json.loads(caminho.read_text(encoding='utf-8'))
        item = item_de_extra(extra)
        self.assertIn('não opina', item['resumo'])
        dia = dia_contingencia_prioritario(item)
        # v5.2: a frase «São relatórios sigilosos…» fica só no item 1; a tese do dia não a repete.
        self.assertNotIn('São relatórios sigilosos', dia['tese'])
        self.assertIn('A PF diz ver indícios sobre Alexandre de Moraes', dia['tese'])
        self.assertNotIn('assentada', dia['tese'])
        self.assertNotIn('nenhum inquérito foi pedido', dia['tese'])
        self.assertNotIn('nada foi provado', dia['tese'])
        seco = dia_contingencia_prioritario({'titulo': 'Outro', 'quem': [{'nome': 'Entidade Alfa'}]})
        self.assertIn('Indícios não são prova nem acusação formal.', seco['tese'])

    def test_extra_v3_copia_rotulo_contrato_e_valor(self):
        caminho = Path(__file__).resolve().parents[2] / 'in' / 'extras-1209-v3.json'
        extra = json.loads(caminho.read_text(encoding='utf-8'))
        item = item_de_extra(extra)
        self.assertEqual(len(item['fontes_item']), 12)
        self.assertEqual(
            item['fontes_item'][0]['rotulo'],
            extra['rotulo_fonte'],
        )
        urls = [f['url'] for f in item['fontes_item']]
        contrato = 'https://www.poder360.com.br/poder-justica/leia-a-integra-do-contrato-da-mulher-de-moraes-com-o-master/'
        self.assertIn(contrato, urls)
        fonte_contrato = next(f for f in item['fontes_item'] if f['url'] == contrato)
        self.assertIn('Barci de Moraes', fonte_contrato['rotulo'])
        self.assertNotIn('prisão', fonte_contrato['rotulo'].casefold())
        ctx = item['contexto_pesquisa']
        self.assertEqual(len(ctx['linha_do_tempo']), 10)
        self.assertEqual(len(ctx['divergencias_nao_resolvidas']), 2)
        marco = ctx['linha_do_tempo'][-1]
        self.assertEqual(marco['data'], '16/01/2024')
        self.assertEqual(urls[marco['fonte_i'] - 1], contrato)
        self.assertIn('131', ctx['valor_contrato_resolvido'])
        self.assertLessEqual(len(ctx['valor_contrato_resolvido']), 600)
        self.assertIn('prestação de serviços', marco['fato'])
        titulos = ' '.join(f['titulo'] for f in item['fontes_item'])
        self.assertIn('prisão', titulos.casefold())


if __name__ == '__main__':
    unittest.main()
