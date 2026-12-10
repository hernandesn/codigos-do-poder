#!/usr/bin/env bash
# Orquestrador diário do Radar, ~07:25 America/Cuiaba. Não imprime segredo e não liga set -x.
set -euo pipefail
umask 077
set +x
if [[ ${SHELLOPTS:-} == *xtrace* ]]; then
  echo "xtrace recusado" >&2
  exit 2
fi

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
RADAR_HOME=${RADAR_HOME:-/workspace/codigos-do-poder/analise-diaria/radar}
TOKEN_FILE=${RADAR_TOKEN_FILE:-/workspace/codigos-do-poder/radar-token.secret}
BASE_URL=${RADAR_URL:-https://ozeiyqpbtggvuyhplisa.supabase.co/functions/v1/radar-telegram}
BASE_URL=${BASE_URL%/}
MAX_BYTES=${RADAR_MAX_BYTES:-389120}
ESPERA=${RADAR_ESPERA_INTERVALO:-15}

uso() {
  echo "uso: radar_diario.sh [--dry-run] [--esperar MINUTOS]" >&2
  exit 2
}

if [[ ! $MAX_BYTES =~ ^[0-9]+$ ]]; then
  echo "RADAR_MAX_BYTES invalido" >&2
  exit 2
fi
if [[ ! $ESPERA =~ ^[0-9]+$ ]] || [[ $ESPERA -lt 1 ]]; then
  ESPERA=15
fi

dry=0
esperar=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) dry=1; shift ;;
    --esperar)
      [[ $# -ge 2 ]] || uso
      esperar=$2
      [[ $esperar =~ ^[0-9]+$ ]] || uso
      if [[ $esperar -gt 240 ]]; then
        echo "espera maxima e 240 minutos" >&2
        exit 2
      fi
      shift 2
      ;;
    -h|--help) uso ;;
    *) uso ;;
  esac
done

dia=$(TZ=America/Cuiaba date +%F)
entrada=$RADAR_HOME/$dia.json
saida=$RADAR_HOME/telegram/$dia
mkdir -p -- "$saida"

exec 9>"$RADAR_HOME/telegram/.radar_diario.lock"
if ! flock -n 9; then
  echo "outra execucao em andamento" >&2
  exit 4
fi

exec > >(tee -a "$saida/run.log") 2>&1

hdr=''
limpar() {
  if [[ -n ${hdr:-} ]]; then
    rm -f -- "$hdr"
  fi
  rm -f -- "$saida/.ultima-resposta.json"
}
trap limpar EXIT

pronto() {
  [[ ! -L "$entrada" && -f "$entrada" ]]
}

if ! pronto; then
  if [[ $esperar -gt 0 ]]; then
    fim=$((SECONDS + esperar * 60))
    while (( SECONDS < fim )); do
      sleep "$ESPERA"
      if pronto; then
        break
      fi
    done
  fi
fi
if ! pronto; then
  echo "ausente: $entrada"
  exit 3
fi

if ! python3 "$SCRIPT_DIR/radar_compactar.py" "$entrada" > "$saida/compacto.json"; then
  echo "compactar falhou" >&2
  exit 1
fi
entrada_txt=$saida/compacto.json
base_dados=$(dirname -- "$entrada")/..
cand=$base_dados/candidatos/$dia.json
coleta=$base_dados/coleta/$dia.json
if [[ -f $cand && -f $coleta ]]; then
  extras=""
  mmdd="${dia:5:2}${dia:8:2}"
  for candidato_extra in \
    "${RADAR_EXTRAS:-}" \
    "$base_dados/extras/$dia.json" \
    "$SCRIPT_DIR/../../in/extras-$dia.json" \
    "$SCRIPT_DIR/../../in/extras-$mmdd.json"
  do
    if [[ -n $candidato_extra && -f $candidato_extra ]]; then
      extras=$candidato_extra
      break
    fi
  done
  if [[ -n $extras ]]; then
    if ! python3 "$SCRIPT_DIR/radar_selecao_br.py" "$saida/compacto.json" "$cand" "$coleta" "$saida/br.json" "$extras"; then
      echo "selecao_br falhou" >&2
      exit 1
    fi
  elif ! python3 "$SCRIPT_DIR/radar_selecao_br.py" "$saida/compacto.json" "$cand" "$coleta" "$saida/br.json"; then
    echo "selecao_br falhou" >&2
    exit 1
  fi
  if ! python3 "$SCRIPT_DIR/radar_relacionadas.py" "$saida/br.json" "$coleta" "$saida/br.json"; then
    echo "relacionadas falhou" >&2
    exit 1
  fi
  entrada_txt=$saida/br.json
fi
if ! python3 "$SCRIPT_DIR/radar_traduzir.py" "$entrada_txt" "$saida/traduzido.json"; then
  echo "traduzir falhou" >&2
  exit 1
fi
if ! python3 "$SCRIPT_DIR/radar_redigir.py" "$saida/traduzido.json" "$saida/redigido.json"; then
  echo "redigir falhou" >&2
  exit 1
fi

python3 - "$saida/redigido.json" "$dia" "$MAX_BYTES" <<'PY'
import json
import pathlib
import sys

path, dia, limite = sys.argv[1], sys.argv[2], int(sys.argv[3])
bruto = pathlib.Path(path).read_bytes()
if len(bruto) > limite:
    sys.stderr.write('tamanho\n')
    raise SystemExit(5)
doc = json.loads(bruto)
if doc.get('dia') != dia or doc.get('versao') != 2:
    sys.stderr.write('dia\n')
    raise SystemExit(5)
PY

python3 - "$saida/redigido.json" "$saida/envio.json" <<'PY'
import json
import pathlib
import sys

doc = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8'))
limpo = {k: v for k, v in doc.items() if not str(k).startswith('_')}
pathlib.Path(sys.argv[2]).write_text(
    json.dumps(limpo, ensure_ascii=False, sort_keys=True, separators=(',', ':')),
    encoding='utf-8',
)
PY
chmod 600 "$saida/envio.json"

if [[ $dry -eq 1 ]]; then
  modo=dry-run
elif [[ ! -e "$TOKEN_FILE" && ! -L "$TOKEN_FILE" ]]; then
  modo=dry-run
else
  modo=envio
fi

python3 - "$saida/redigido.json" "$modo" <<'PY'
import hashlib
import json
import pathlib
import sys

path, modo = sys.argv[1], sys.argv[2]
bruto = pathlib.Path(path).read_bytes()
doc = json.loads(bruto)
itens = doc.get('itens') or []
com = sum(1 for item in itens if isinstance(item, dict) and item.get('redacao'))
pend = doc.get('_traducao_pendente') or []
sha = hashlib.sha256(bruto).hexdigest()
print(f"dia={doc.get('dia')}")
print(f"itens={len(itens)}")
print(f"redacoes={com}")
print(f"traducao_pendente={len(pend)}")
print(f"bytes={len(bruto)}")
print(f"sha256={sha}")
print(f"modo={modo}")
vistos = []
for row in doc.get('_descartes') or []:
    if not isinstance(row, dict) or not row.get('prioritario'):
        continue
    ident = str(row.get('id') or '')
    if ident and ident not in vistos:
        vistos.append(ident)
for ident in vistos:
    print(f"item_prioritario_descartado:{ident}")
if vistos and modo != 'dry-run':
    raise SystemExit(1)
PY

if [[ $modo == "dry-run" ]]; then
  exit 0
fi

if [[ -L "$TOKEN_FILE" ]]; then
  echo "token: symlink recusado" >&2
  exit 2
fi
if [[ ! -f "$TOKEN_FILE" ]]; then
  echo "token: nao e arquivo regular" >&2
  exit 2
fi
dono=$(stat -c '%u' -- "$TOKEN_FILE")
modo_arq=$(stat -c '%a' -- "$TOKEN_FILE")
if [[ $dono != "$(id -u)" || $modo_arq != "600" ]]; then
  echo "token: dono ou modo invalido" >&2
  exit 2
fi

token=$(<"$TOKEN_FILE")
if [[ -z $token || $token =~ [[:space:]] || ${#token} -gt 4096 ]]; then
  echo "token: conteudo recusado" >&2
  exit 2
fi

hdr=$(mktemp "${TMPDIR:-/tmp}/radar-hdr.XXXXXX")
chmod 600 -- "$hdr"
{
  printf 'content-type: application/json; charset=utf-8\n'
  printf 'x-radar-token: %s\n' "$token"
} > "$hdr"

postar() {
  local url=$1
  local data=$2
  local corpo status code texto
  corpo=$(mktemp "${TMPDIR:-/tmp}/radar-resp.XXXXXX")
  chmod 600 -- "$corpo"
  set +e
  code=$(curl --silent --show-error --max-time 60 --max-redirs 0 \
    --proto -all,http,https \
    -H @"$hdr" \
    --output "$corpo" \
    --write-out '%{http_code}' \
    --request POST \
    --data-binary @"$data" \
    --url "$url")
  status=$?
  set -e
  if [[ $status -ne 0 || -z ${code:-} ]]; then
    rm -f -- "$corpo"
    echo "curl falhou" >&2
    exit 1
  fi
  texto=$(<"$corpo")
  rm -f -- "$corpo"
  if [[ $texto == *"$token"* ]]; then
    echo "resposta recusada" >&2
    exit 1
  fi
  printf 'http=%s\n' "$code"
  printf '%s\n' "$texto"
  if [[ $code != "200" ]]; then
    echo "http inesperado" >&2
    exit 1
  fi
  printf '%s' "$texto" > "$saida/.ultima-resposta.json"
  chmod 600 -- "$saida/.ultima-resposta.json"
  python3 - "$saida/.ultima-resposta.json" <<'PY'
import json
import pathlib
import sys

doc = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8'))
if not isinstance(doc, dict):
    sys.stderr.write('resposta invalida\n')
    raise SystemExit(1)
PY
}

postar "$BASE_URL/ingest" "$saida/envio.json"
python3 - "$saida/.ultima-resposta.json" <<'PY'
import json
import pathlib
import sys

doc = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8'))
if doc.get('estado') not in ('inserido', 'igual', 'atualizado'):
    sys.stderr.write('estado\n')
    raise SystemExit(1)
PY
printf '%s' '{}' > "$saida/enviar-corpo.json"
chmod 600 -- "$saida/enviar-corpo.json"
postar "$BASE_URL/enviar" "$saida/enviar-corpo.json"
unset token
exit 0
