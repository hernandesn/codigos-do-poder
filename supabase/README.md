# Supabase do chat (Códigos do Poder)

Cópia do que está em produção no projeto Supabase do atlas. Serve de registro e para revisão.
Nada aqui tem chave, senha ou URL de banco: tudo isso fica nos secrets da função e no painel do Supabase.

- `functions/chat/` e `functions/_shared/`: a edge function `chat` (versão 8, `verify_jwt` ligado).
  Inclui a lista de origens CORS (`CORS_ORIGINS` em `_shared/chat_core.ts`) e a nova repetição única
  com espera curta quando o OpenRouter devolve 429 (código `modelo_ocupado`).
  Testes: `deno test --allow-env --allow-read --allow-net=127.0.0.1 functions/`.
- `migrations/`: 001 a 005, 007 e 008, na ordem em que foram aplicadas.
  A 008 reescreve `chat_context`: aceita plural, ano abreviado ("golpe de 64") e alguns apelidos de eventos;
  quando a pergunta cita dois temas, escolhe raízes ligadas entre si, coloca primeiro as relações que as ligam
  (direto ou por um intermediário) e devolve `ligacoes_entre_raizes`.
  O número 006 foi a sincronização de dados do atlas, gerada por script; não é migration de esquema.
- `migrations/009_chat_context_genericos.sql` (LAT-FORA, **ainda não aplicada em produção**; depende de ordem do Hernandes):
  mesmo corpo da 008, com `anos`, `sentido` e `vida` na lista de palavras que não escolhem raiz sozinhas
  («qual o sentido da vida?» volta ao recorte vazio). A função `chat` traz a trava espelhada
  (`onlyGenericRootMatch` em `_shared/chat_core.ts`), que vale mesmo antes da 009.
  Em 007, a linha do usuário liberado foi omitida de propósito.
- `scripts/gerar_sync_atlas.py`: gera o SQL de sincronização (006) a partir de `dados/base-investigativa.json`
  e dos dados do site. O SQL gerado (cerca de 3,7 MB) não fica no repositório, e o JSON de base também não.

## Testes

- Função: `deno test --allow-env --allow-read --allow-net=127.0.0.1 supabase/functions/` (ou, sem Deno,
  `node --experimental-strip-types supabase/functions/_shared/chat_core_node_test.mjs`).
- SQL, num Postgres em memória (PGlite, offline): `npm i @electric-sql/pglite` e
  `ATLAS_SYNC_SQL=/caminho/006_sync_atlas_dataset.sql node supabase/tests/run_pglite.mjs`.
  O SQL de sincronização vem de `scripts/gerar_sync_atlas.py` e não fica no repositório.

Na v8, quando a pergunta cita dois temas sem ligação documentada e o modelo diz que não há base,
a função responde com o que a base tem sobre cada tema e avisa que a ligação direta não está documentada.

## Numeração das migrations (merge de históricos, 2026-12-15)

Este repositório juntou duas linhagens sem histórico comum (`main` do site e a linhagem do backend AION). Por isso existem **duas migrations 015 diferentes**, ambas válidas e com nomes distintos:

- `015_telegram_session_reopen.sql`: reabertura de sessão do mini app do Telegram (linhagem da `main`).
- `015_radar_telegram.sql`: tabelas e RPCs do Radar no Telegram (linhagem AION).

As duas já existem em produção (tabelas presentes), embora `public.schema_migrations` não registre 013/015. As seguintes são `016_chat_grafo_multisalto.sql`, `017_chat_context_casos_completos.sql` e `018_narrativa_hipoteses.sql`, registradas em `schema_migrations` ao serem aplicadas. Novas migrations começam em 019.

A edge `telegram` em produção corresponde ao código da `main` mais `supabase/patches/telegram-v6-radar.patch`, já aplicado em `supabase/functions/telegram/handler.ts` e `_shared/telegram_runtime.ts`.
