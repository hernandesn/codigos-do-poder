#!/usr/bin/env python3
"""Compacta o Radar e faz POST /ingest. --dry-run não abre rede nem lê segredo."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request

from radar_compactar import compactar, dumps


class SemRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, 'redirect', headers, fp)


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description='Publica o Radar compacto em /ingest')
    ap.add_argument('entrada')
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args(argv[1:])
    with open(args.entrada, encoding='utf-8') as arquivo:
        doc = json.load(arquivo)
    corpo = dumps(compactar(doc)).encode('utf-8')
    sha = hashlib.sha256(corpo).hexdigest()
    if args.dry_run:
        sys.stdout.write(f'tamanho={len(corpo)} sha256={sha}\n')
        return 0
    base = os.environ.get('RADAR_URL', '').rstrip('/')
    token = os.environ.get('RADAR_TOKEN', '')
    if not base or not token:
        sys.stderr.write('RADAR_URL e RADAR_TOKEN sao obrigatorios fora do dry-run\n')
        return 2
    pedido = urllib.request.Request(
        base + '/ingest',
        data=corpo,
        method='POST',
        headers={'content-type': 'application/json; charset=utf-8', 'x-radar-token': token},
    )
    try:
        with urllib.request.build_opener(SemRedirect()).open(pedido, timeout=30) as resp:
            bruto = resp.read(4096)
    except urllib.error.HTTPError as exc:
        sys.stderr.write(f'http {exc.code}\n')
        return 1
    except urllib.error.URLError:
        sys.stderr.write('rede\n')
        return 1
    try:
        dados = json.loads(bruto.decode())
        estado = dados.get('estado')
        dia = dados.get('dia')
    except json.JSONDecodeError:
        sys.stderr.write('resposta invalida\n')
        return 1
    if estado not in {'inserido', 'igual', 'atualizado', 'bloqueado'}:
        sys.stderr.write('estado inesperado\n')
        return 1
    sys.stdout.write(f'estado={estado} dia={dia} sha256={sha}\n')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv))
