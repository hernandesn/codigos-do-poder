import json
import os
import re
import stat
import subprocess
import sys
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_radar_compactar import fixture

SCRIPT = Path(__file__).resolve().parent / 'radar_diario.sh'
SEGREDO = 'z9Q-radar-token-teste-local'

STUB = r'''#!/usr/bin/env python3
import json, os, re, sys
from pathlib import Path

args = sys.argv[1:]
prompt = Path(args[args.index("--prompt-file") + 1]).read_text(encoding="utf-8")

def entre(texto, a, b):
    i = texto.index(a) + len(a)
    j = texto.index(b, i)
    return json.loads(texto[i:j].strip())

if prompt.startswith("TAREFA: traduzir"):
    lote = entre(prompt, "INICIO_LISTA", "FIM_LISTA")
    saida = []
    for texto in lote:
        nums = re.findall(r"\d+", texto)
        extra = (" " + " ".join(nums)) if nums else ""
        saida.append("Texto em português do Brasil, tradução livre e fiel." + extra)
    sys.stdout.write(json.dumps(saida, ensure_ascii=False))
    raise SystemExit(0)

def prosa(ins):
    n1 = ins["fontes_item"][0]["i"]
    quem = ins["quem"][0]["nome"] if ins["quem"] else "a entidade"
    nrel = ins["quem"][0]["n_relacoes"] if ins["quem"] else 0
    frases = [
        f"O veículo {ins['veiculo']} publicou a notícia {ins['titulo_pt']} [{n1}].",
        f"A base registra {nrel} relações anteriores de {quem} e nenhuma liga essa entidade ao fato deste dia.",
    ]
    for lig in ins["ligacoes"]:
        idx = lig["fontes"][0] if lig["fontes"] else n1
        editor = "a fonte"
        for fonte in ins["fontes_item"]:
            if fonte["i"] == idx and fonte.get("editor"):
                editor = fonte["editor"]
        corpo = lig["afirmacao"].strip().rstrip(".!?…")
        if lig["grau"] == "hipotese":
            frases.append(f"A hipótese, não comprovada, é que {corpo} [{idx}].")
        elif lig["grau"] == "indicado":
            frases.append(f"Segundo {editor}, {corpo} [{idx}].")
        else:
            frases.append(f"Um registro anterior informa que {corpo} [{idx}].")
        if lig.get("periodo"):
            if lig["grau"] == "hipotese":
                frases.append(f"A hipótese, não comprovada, é que o período anotado é {lig['periodo']} [{idx}].")
            elif lig["grau"] == "indicado":
                frases.append(f"Segundo {editor}, o período anotado é {lig['periodo']} [{idx}].")
            else:
                frases.append(f"O período anotado é {lig['periodo']} [{idx}].")
    frases.append("O contexto vem de registros anteriores e não do fato noticiado hoje.")
    texto = " ".join(frases)
    filler = f"O relato permanece dentro do insumo sobre {quem} e o veículo {ins['veiculo']} [{n1}]."
    while len(texto.split()) < 70:
        texto += " " + filler
    return texto

pedido = entre(prompt, "INICIO_JSON", "FIM_JSON")
if pedido.get("pedir_redacao_dia"):
    textos = []
    for ins in pedido.get("itens") or []:
        for nome in ins.get("entidades") or []:
            if isinstance(nome, str):
                textos.append(nome)
        for chave in ("titulo_pt", "fato"):
            valor = ins.get(chave)
            if isinstance(valor, str):
                textos.append(valor)
    palavras = []
    for texto in textos:
        for p in re.findall(r"[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÀ-ÿÁÉÍÓÚÂÊÔÃÕÇáéíóúâêôãõç]{2,}", texto):
            if p not in palavras:
                palavras.append(p)
    a = palavras[0] if palavras else "Folha"
    b = palavras[1] if len(palavras) > 1 else "Entidade"
    sys.stdout.write(json.dumps({
        "itens": [],
        "redacao_dia": {
            "tese": f"A cobertura de hoje cita {a} e também {b}.",
            "pergunta": f"O que {a} pede na próxima checagem?",
        },
    }, ensure_ascii=False))
    raise SystemExit(0)
itens = [{"id": ins["id"], "redacao": prosa(ins)} for ins in pedido.get("itens") or []]
sys.stdout.write(json.dumps({"itens": itens}, ensure_ascii=False))
'''


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get('content-length', '0'))
        body = self.rfile.read(n)
        token = self.headers.get('x-radar-token', '')
        srv = self.server
        srv.hits.append(self.path)
        srv.bodies.append(body)
        srv.token_ok = token == srv.esperado
        if srv.atraso:
            time.sleep(srv.atraso)
        if srv.refletir:
            data = json.dumps({'eco': token}).encode()
        elif self.path.rstrip('/').endswith('/ingest'):
            data = json.dumps({'estado': srv.estado, 'dia': 'x'}).encode()
        elif self.path.rstrip('/').endswith('/enviar'):
            data = json.dumps({
                'enviados': 1, 'estado': 'ok', 'falhas': 0, 'pulados': 0, 'restantes': 0,
            }).encode()
        else:
            self.send_response(404)
            self.end_headers()
            return
        self.send_response(srv.status)
        self.send_header('content-type', 'application/json')
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt, *args):
        return


def dia_cuiaba():
    return subprocess.check_output(
        ['bash', '-lc', 'TZ=America/Cuiaba date +%F'],
        text=True,
    ).strip()


class DiarioTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(subprocess.check_output(['mktemp', '-d'], text=True).strip())
        self.home = self.tmp / 'radar'
        self.home.mkdir()
        self.stub = self.tmp / 'stub.py'
        self.stub.write_text(STUB, encoding='utf-8')
        self.stub.chmod(0o700)
        self.cache = self.tmp / 'cache.json'
        self.token_path = self.tmp / 'token'
        self.segredo = SEGREDO
        self.dia = dia_cuiaba()

    def tearDown(self):
        subprocess.run(['rm', '-rf', str(self.tmp)], check=False)

    def ambiente(self, **extra):
        env = {
            'PATH': os.environ.get('PATH', '/usr/bin:/bin'),
            'HOME': os.environ.get('HOME', '/tmp'),
            'LANG': 'C.UTF-8',
            'TMPDIR': str(self.tmp),
            'RADAR_HOME': str(self.home),
            'RADAR_GROK_BIN': str(self.stub),
            'RADAR_CACHE': str(self.cache),
            'RADAR_TOKEN_FILE': str(self.token_path),
            'RADAR_ESPERA_INTERVALO': '1',
        }
        env.update(extra)
        return env

    def escrever_entrada(self, dia_json=None):
        doc = fixture()
        doc['dia'] = self.dia if dia_json is None else dia_json
        doc['gerado_em'] = f'{doc["dia"]}T06:29:49-04:00'
        doc['itens'][0]['titulo'] = 'Federal court blocks the release of the files in 2024'
        destino = self.home / f'{self.dia}.json'
        destino.write_text(json.dumps(doc), encoding='utf-8')
        return destino

    def gravar_token(self, modo=0o600):
        self.token_path.write_text(self.segredo + '\n', encoding='utf-8')
        os.chmod(self.token_path, modo)

    def assert_sem(self, blob, onde):
        if self.segredo and self.segredo in blob:
            self.fail(f'token apareceu em {onde}')

    def servir(self, atraso=0.0, estado='inserido', status=200, refletir=False):
        srv = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        srv.atraso = atraso
        srv.estado = estado
        srv.status = status
        srv.refletir = refletir
        srv.esperado = self.segredo
        srv.hits = []
        srv.bodies = []
        srv.token_ok = False
        thread = threading.Thread(target=srv.serve_forever, daemon=True)
        thread.start()

        def fechar(servidor=srv):
            servidor.shutdown()
            servidor.server_close()

        self.addCleanup(fechar)
        return srv

    def rodar(self, args, env, timeout=40):
        return subprocess.run(
            ['bash', str(SCRIPT), *args],
            env=env,
            text=True,
            capture_output=True,
            timeout=timeout,
            check=False,
        )

    def varrer(self):
        vazou = False
        hdr = None
        modo = None
        com_token = False
        bruto = self.segredo.encode()
        for pid in os.listdir('/proc'):
            if not pid.isdigit():
                continue
            base = '/proc/' + pid
            try:
                with open(base + '/cmdline', 'rb') as arquivo:
                    cmd = arquivo.read().replace(b'\x00', b' ')
                with open(base + '/environ', 'rb') as arquivo:
                    envb = arquivo.read().replace(b'\x00', b'\n')
            except OSError:
                continue
            if bruto in cmd or bruto in envb:
                vazou = True
            achou = re.search(br'-H\s+@(\S+)', cmd)
            if achou and b'curl' in cmd:
                hdr = achou.group(1).decode()
                try:
                    modo = stat.S_IMODE(os.stat(hdr).st_mode)
                    texto = Path(hdr).read_text(encoding='utf-8')
                    com_token = self.segredo in texto and 'x-radar-token:' in texto
                except OSError:
                    pass
        return vazou, hdr, modo, com_token

    def test_bash_n(self):
        proc = subprocess.run(['bash', '-n', str(SCRIPT)], capture_output=True, text=True, check=False)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertTrue(os.access(SCRIPT, os.X_OK))

    def test_ordem_compactar_selecao_traduzir_redigir(self):
        texto = SCRIPT.read_text(encoding='utf-8')
        i_compactar = texto.index('radar_compactar.py')
        i_selecao = texto.index('radar_selecao_br.py')
        i_relacionadas = texto.index('radar_relacionadas.py')
        i_traduzir = texto.index('radar_traduzir.py')
        i_redigir = texto.index('radar_redigir.py')
        self.assertLess(i_compactar, i_selecao)
        self.assertLess(i_selecao, i_relacionadas)
        self.assertLess(i_relacionadas, i_traduzir)
        self.assertLess(i_traduzir, i_redigir)

    def test_ausente_e_espera(self):
        proc = self.rodar(['--esperar', '0'], self.ambiente())
        self.assertEqual(proc.returncode, 3, proc.stdout + proc.stderr)
        self.assert_sem(proc.stdout + proc.stderr, 'ausente')
        thread = threading.Thread(target=self._aparece, daemon=True)
        thread.start()
        proc = self.rodar(['--esperar', '1'], self.ambiente())
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn('modo=dry-run', proc.stdout)

    def _aparece(self):
        time.sleep(0.4)
        self.escrever_entrada()

    def test_prioritario_descartado_avisa_e_nao_envia(self):
        doc = fixture()
        extra = json.loads(json.dumps(doc['itens'][0]))
        extra['id'] = 'x_master_pf_stf_1209'
        extra['titulo'] = 'Relatórios da PF sobre Moraes enviados ao STF'
        extra['link'] = 'https://exemplo.test/master'
        extra['brasileiro'] = True
        extra['aviso'] = 'base_sem_cobertura:Banco Master'
        doc['itens'].append(extra)
        doc['dia'] = self.dia
        doc['gerado_em'] = f'{self.dia}T06:29:49-04:00'
        (self.home / f'{self.dia}.json').write_text(json.dumps(doc), encoding='utf-8')
        proc = self.rodar(['--dry-run'], self.ambiente())
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn('item_prioritario_descartado:x_master_pf_stf_1209', proc.stdout)
        self.gravar_token()
        srv = self.servir()
        env = self.ambiente(RADAR_URL=f'http://127.0.0.1:{srv.server_address[1]}')
        proc = self.rodar([], env)
        self.assertNotEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn('item_prioritario_descartado:x_master_pf_stf_1209', proc.stdout)
        self.assertNotIn('/enviar', srv.hits)

    def test_dry_run_nao_abre_rede(self):
        self.escrever_entrada()
        self.gravar_token()
        srv = self.servir()
        env = self.ambiente(RADAR_URL=f'http://127.0.0.1:{srv.server_address[1]}')
        proc = self.rodar(['--dry-run'], env)
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn('modo=dry-run', proc.stdout)
        self.assertEqual(srv.hits, [])
        self.assert_sem(proc.stdout + proc.stderr, 'dry-run')
        log = (self.home / 'telegram' / self.dia / 'run.log').read_text(encoding='utf-8')
        self.assert_sem(log, 'log dry-run')

    def test_modo_errado_e_symlink_abortam_sem_rede(self):
        self.escrever_entrada()
        srv = self.servir()
        env = self.ambiente(RADAR_URL=f'http://127.0.0.1:{srv.server_address[1]}')
        self.gravar_token(0o640)
        proc = self.rodar([], env)
        self.assertEqual(proc.returncode, 2, proc.stdout + proc.stderr)
        self.assertIn('dono ou modo', proc.stdout + proc.stderr)
        self.assertEqual(srv.hits, [])
        self.assert_sem(proc.stdout + proc.stderr, 'modo')
        self.token_path.unlink()
        alvo = self.tmp / 'alvo-token'
        alvo.write_text(self.segredo + '\n', encoding='utf-8')
        os.chmod(alvo, 0o600)
        self.token_path.symlink_to(alvo)
        proc = self.rodar([], env)
        self.assertEqual(proc.returncode, 2, proc.stdout + proc.stderr)
        self.assertIn('symlink', proc.stdout + proc.stderr)
        self.assertEqual(srv.hits, [])
        self.assert_sem(proc.stdout + proc.stderr, 'symlink')

    def test_dia_e_tamanho(self):
        self.escrever_entrada(dia_json='1999-01-01')
        proc = self.rodar(['--dry-run'], self.ambiente())
        self.assertEqual(proc.returncode, 5, proc.stdout + proc.stderr)
        self.escrever_entrada()
        proc = self.rodar(['--dry-run'], self.ambiente(RADAR_MAX_BYTES='30'))
        self.assertEqual(proc.returncode, 5, proc.stdout + proc.stderr)
        self.assertIn('tamanho', proc.stdout + proc.stderr)

    def test_envio_local_nao_vaza_token(self):
        self.escrever_entrada()
        self.gravar_token()
        srv = self.servir(atraso=1.2)
        env = self.ambiente(RADAR_URL=f'http://127.0.0.1:{srv.server_address[1]}')
        proc = subprocess.Popen(
            ['bash', str(SCRIPT)],
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        vazou = False
        hdr = None
        modo = None
        com_token = False
        t0 = time.time()
        while proc.poll() is None and time.time() - t0 < 25:
            v, h, m, c = self.varrer()
            vazou = vazou or v
            if h:
                hdr = h
                modo = m
                com_token = com_token or c
            time.sleep(0.05)
        out, err = proc.communicate(timeout=10)
        self.assertEqual(proc.returncode, 0, out + err)
        self.assertFalse(vazou)
        self.assertTrue(com_token)
        self.assertEqual(modo, 0o600)
        self.assertIsNotNone(hdr)
        self.assertFalse(Path(hdr).exists())
        self.assertEqual(srv.hits, ['/ingest', '/enviar'])
        self.assertTrue(srv.token_ok)
        corpo = json.loads(srv.bodies[0])
        self.assertEqual(corpo['versao'], 2)
        self.assertEqual(corpo['dia'], self.dia)
        self.assertNotIn('_traducao_pendente', corpo)
        self.assertEqual(json.loads(srv.bodies[1]), {})
        self.assertIn('http=200', out)
        self.assertIn('inserido', out)
        self.assertIn('enviados', out)
        self.assertIn('modo=envio', out)
        self.assertIn('redacoes=1', out)
        self.assert_sem(out + err, 'stdout')
        log = (self.home / 'telegram' / self.dia / 'run.log').read_text(encoding='utf-8')
        self.assert_sem(log, 'log')
        self.assertEqual(stat.S_IMODE((self.home / 'telegram' / self.dia / 'run.log').stat().st_mode), 0o600)

    def test_estado_recusado_nao_envia(self):
        self.escrever_entrada()
        self.gravar_token()
        srv = self.servir(estado='bloqueado')
        env = self.ambiente(RADAR_URL=f'http://127.0.0.1:{srv.server_address[1]}')
        proc = self.rodar([], env)
        self.assertEqual(proc.returncode, 1, proc.stdout + proc.stderr)
        self.assertEqual(srv.hits, ['/ingest'])
        self.assert_sem(proc.stdout + proc.stderr, 'estado')

    def test_resposta_que_ecoaria_token_e_descartada(self):
        self.escrever_entrada()
        self.gravar_token()
        srv = self.servir(refletir=True)
        env = self.ambiente(RADAR_URL=f'http://127.0.0.1:{srv.server_address[1]}')
        proc = self.rodar([], env)
        self.assertEqual(proc.returncode, 1, proc.stdout + proc.stderr)
        self.assertIn('resposta recusada', proc.stdout + proc.stderr)
        self.assertEqual(srv.hits, ['/ingest'])
        self.assert_sem(proc.stdout + proc.stderr, 'eco')
        log = (self.home / 'telegram' / self.dia / 'run.log').read_text(encoding='utf-8')
        self.assert_sem(log, 'log eco')

    def test_lock(self):
        self.escrever_entrada()
        self.gravar_token()
        srv = self.servir(atraso=2.0)
        env = self.ambiente(RADAR_URL=f'http://127.0.0.1:{srv.server_address[1]}')
        primeiro = subprocess.Popen(
            ['bash', str(SCRIPT)],
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        t0 = time.time()
        while not srv.hits and time.time() - t0 < 20:
            time.sleep(0.05)
        segundo = self.rodar([], env, timeout=15)
        self.assertEqual(segundo.returncode, 4, segundo.stdout + segundo.stderr)
        self.assertIn('outra execucao', segundo.stderr + segundo.stdout)
        self.assert_sem(segundo.stdout + segundo.stderr, 'lock')
        out, err = primeiro.communicate(timeout=20)
        self.assertEqual(primeiro.returncode, 0, out + err)
        self.assert_sem(out + err, 'primeiro')


if __name__ == '__main__':
    unittest.main()
