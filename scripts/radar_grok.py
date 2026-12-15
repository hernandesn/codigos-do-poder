"""Chama o grok CLI da box. O prompt vai em arquivo; nada de segredo no argv."""
from __future__ import annotations

import os
import shutil
import subprocess
import tempfile

GROK_PADRAO = '/home/box/.local/bin/grok'
TIMEOUT_PADRAO = 300


class GrokErro(RuntimeError):
    pass


def timeout_s() -> int:
    bruto = os.environ.get('RADAR_GROK_TIMEOUT', str(TIMEOUT_PADRAO))
    try:
        n = int(bruto)
    except ValueError:
        return TIMEOUT_PADRAO
    if n < 1:
        return 1
    return min(n, TIMEOUT_PADRAO)


def chamar_grok(prompt: str, timeout: int | None = None) -> str:
    binario = os.environ.get('RADAR_GROK_BIN', GROK_PADRAO)
    limite = timeout_s() if timeout is None else timeout
    if limite < 1:
        limite = 1
    tmp = tempfile.mkdtemp(prefix='radar-grok-')
    try:
        cwd = os.path.join(tmp, 'vazio')
        os.mkdir(cwd, 0o700)
        prompt_path = os.path.join(tmp, 'prompt.txt')
        with open(prompt_path, 'w', encoding='utf-8') as arquivo:
            arquivo.write(prompt)
        os.chmod(prompt_path, 0o600)
        cmd = [
            binario,
            '--prompt-file', prompt_path,
            '--reasoning-effort', os.environ.get('RADAR_GROK_EFFORT', 'low'),
            '--output-format', 'plain',
            '--disable-web-search',
            '--no-memory',
            '--no-subagents',
            '--permission-mode', 'plan',
            '--tools', 'todo_write',
            '--disallowed-tools', (
                'read_file,grep,list_dir,glob,run_terminal_cmd,run_terminal_command,'
                'search_replace,write,web_search,web_fetch,todo_write,task,spawn_subagent,'
                'enter_plan_mode,workflow,Agent'
            ),
            '--cwd', cwd,
        ]
        try:
            proc = subprocess.run(
                cmd,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=limite,
                check=False,
                cwd=cwd,
            )
        except subprocess.TimeoutExpired as exc:
            raise GrokErro('grok_timeout') from exc
        except FileNotFoundError as exc:
            raise GrokErro('grok_ausente') from exc
        if proc.returncode != 0:
            raise GrokErro('grok_falhou')
        return proc.stdout.decode('utf-8', errors='replace')
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
