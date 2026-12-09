# radar-telegram

Envia o Radar diário do Códigos do Poder por Telegram. O texto é um template determinístico: esta função não chama modelo de IA.

A autenticação é o header `x-radar-token`. O gateway fica com `verify_jwt = false`.

## Rotas

`POST /radar-telegram/ingest` — grava o payload compacto (versão 1), no máximo 400 KB. Responde `{estado, dia}` com `inserido`, `igual`, `atualizado` ou `bloqueado`.

`POST /radar-telegram/enviar` — corpo opcional `{dry_run?: boolean, dia?: "YYYY-MM-DD"}`. O envio real só acontece para o dia de hoje em America/Cuiaba. `dry_run` devolve a contagem de caracteres de cada parte e quantos destinatários seriam elegíveis, sem texto, sem ids, sem escrita e sem rede.

## Variáveis

- `RADAR_TOKEN` — segredo do header. Ausente: 503.
- `RADAR_ENVIO_LIGADO` — só `on` entrega de verdade. Qualquer outro valor responde `envio_desligado`.
- `RADAR_ALLOWLIST_USER_IDS` — UUIDs do vínculo, separados por vírgula. O chat sai de `telegram_links`, não de uma lista de ids solta. Vazio: ninguém na fase 1.
- `RADAR_FASE2_ASSINANTES` — só `on` acrescenta `radar_assinantes` ativos. Sem a flag, assinante não recebe.
- `RADAR_LOTE_MAX` — padrão 20, teto 50. Quem já está `enviado` ou `enviando` não consome vaga.
- `TELEGRAM_BOT_TOKEN` — token do bot, só na hora do `sendMessage`.
- `ATLAS_CHAT_DB_URL` — Postgres como `chat_fn`, igual ao webhook.

Quem respondeu `/radar_off` entra em `radar_recusas` e sai da lista, também na fase 1.

## Fluxo do dia

1. Por volta das 6h30 (Cuiabá) a box gera o JSON bruto, compacta com `scripts/radar_compactar.py` e faz `POST /ingest` (`scripts/radar_publicar.py`).
2. Às 7h30 (Cuiabá) um gatilho faz `POST /enviar`. Reexecuções às 7h35 e 7h40 drenam o lote. O claim é at-most-once: `enviando` travado não é reenviado.
3. O modelo de cron está em `supabase/cron/radar_cron.sql.template` e **não está aplicado**. A alternativa é o agendador da box, com curl, sem `pg_cron` nem `pg_net`.

## Orçamento de CPU

A mensagem é montada uma vez por execução, não por destinatário. O lint usa expressões lineares. Cada `sendMessage` tem timeout de 10 s e há uma pausa de cerca de 60 ms entre mensagens. O lote curto existe para caber no limite de CPU da Edge Function (cerca de 2 s de processamento, fora a espera de rede).
