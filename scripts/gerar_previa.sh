#!/bin/sh
# Prévia local do Radar. Não envia mensagem e não lê segredo.
set -eu
DIR=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
REPO=$(CDPATH= cd -- "$DIR/.." && pwd)
JOB=$(CDPATH= cd -- "$REPO/.." && pwd)
mkdir -p "$JOB/out" "$JOB/notes"

if [ "$#" -eq 0 ]; then
  python3 "$DIR/radar_compactar.py" "$JOB/in/radar-2026-12-08.json" > "$JOB/out/radar-2026-12-08.compacto.json"
  deno run --allow-read --allow-write "$DIR/gerar_previa.ts" \
    "$JOB/out/radar-2026-12-08.compacto.json" \
    "$JOB/notes/previa-radar-2026-12-08.txt" \
    "$JOB/notes/previa-radar-2026-12-08.plain.txt"
  exit 0
fi

if [ "$#" -ne 3 ]; then
  echo "uso: gerar_previa.sh [<compacto.json> <AAAA-MM-DD> <sufixo>]" >&2
  exit 2
fi

COMPACTO=$1
DIA=$2
SUFIXO=$3
printf '%s\n' "$DIA" | grep -Eq '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' || { echo "dia invalido" >&2; exit 2; }
printf '%s\n' "$SUFIXO" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9._-]*$' || { echo "sufixo invalido" >&2; exit 2; }

deno run --allow-read --allow-write "$DIR/gerar_previa.ts" \
  "$COMPACTO" "$DIA" "$SUFIXO"
