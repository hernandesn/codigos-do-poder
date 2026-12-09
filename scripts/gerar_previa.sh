#!/bin/sh
# Prévia local do Radar. Não envia mensagem e não lê segredo.
set -eu
DIR=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
REPO=$(CDPATH= cd -- "$DIR/.." && pwd)
JOB=$(CDPATH= cd -- "$REPO/.." && pwd)
mkdir -p "$JOB/out" "$JOB/notes"
python3 "$DIR/radar_compactar.py" "$JOB/in/radar-2026-12-08.json" > "$JOB/out/radar-2026-12-08.compacto.json"
deno run --allow-read --allow-write "$DIR/gerar_previa.ts" \
  "$JOB/out/radar-2026-12-08.compacto.json" \
  "$JOB/notes/previa-radar-2026-12-08.txt" \
  "$JOB/notes/previa-radar-2026-12-08.plain.txt"
