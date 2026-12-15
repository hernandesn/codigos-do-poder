import json
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from radar_relacionadas import enriquecer

RAIZ = Path(__file__).resolve().parents[2]
COLETA = Path('/workspace/codigos-do-poder/analise-diaria/coleta/2026-12-09.json')
BR = RAIZ / 'in' / 'br-1209-q.json'


class RelacionadasTest(unittest.TestCase):
    def setUp(self):
        if not COLETA.is_file() or not BR.is_file():
            self.skipTest('coleta ou br ausente')
        self.coleta = json.loads(COLETA.read_text(encoding='utf-8'))
        self.doc = json.loads(BR.read_text(encoding='utf-8'))

    def test_csll_qi_pacote_e_cade_curto(self):
        doc = enriquecer(self.doc, self.coleta)
        por = {item['id']: item for item in doc['itens']}
        master = por['x_master_pf_stf_1209']
        self.assertNotIn('relacionadas', master)
        csll = {rel['link'] for rel in por['n0511']['relacionadas']}
        ids = {n['id'] for n in self.coleta['noticias'] if n.get('link') in csll}
        for ident in ('n0484', 'n1095', 'n1428', 'n1091', 'n0104', 'n0106'):
            self.assertIn(ident, ids)
        self.assertNotIn('n0414', ids)
        self.assertLessEqual(len(por['n0511']['relacionadas']), 8)
        qi = por['n0326']
        qi_ids = {n['id'] for n in self.coleta['noticias'] if n.get('link') in {r['link'] for r in qi['relacionadas']}}
        self.assertIn('n0451', qi_ids)
        self.assertEqual(qi['ligacoes'], [])
        self.assertNotIn('BNDESPAR', json.dumps(qi['contexto_base'], ensure_ascii=False))
        self.assertNotIn('sem data de início', json.dumps(qi, ensure_ascii=False))
        self.assertFalse(qi.get('_curto'))
        for ident in ('n0126', 'n0102'):
            links = {n['id'] for n in self.coleta['noticias'] if n.get('link') in {r['link'] for r in por[ident]['relacionadas']}}
            self.assertIn('n0104', links)
            self.assertIn('n0106', links)
            self.assertFalse(por[ident].get('_curto'))
        cade = por['n0271']
        self.assertEqual(cade['relacionadas'], [])
        self.assertTrue(cade['_curto'])

    def test_idempotente(self):
        uma = enriquecer(json.loads(BR.read_text(encoding='utf-8')), self.coleta)
        duas = enriquecer(json.loads(json.dumps(uma)), self.coleta)
        self.assertEqual(
            [item.get('relacionadas') for item in uma['itens']],
            [item.get('relacionadas') for item in duas['itens']],
        )
        self.assertEqual(
            [[f.get('url') for f in item.get('fontes_item') or []] for item in uma['itens']],
            [[f.get('url') for f in item.get('fontes_item') or []] for item in duas['itens']],
        )


if __name__ == '__main__':
    unittest.main()
