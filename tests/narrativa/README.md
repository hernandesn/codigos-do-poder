# `tests/narrativa/` — Padrão-Ouro e Benchmark de Recall Narrativo

Suíte 100% offline (Node >= 22 + PGlite WASM) para medir o recall de recuperação e compactação do motor investigativo do AION sobre a base publicada 2.2 (`../data/006_sync_publicado.sql` e `../data/base-publicada-2.2.json`).

## Estrutura

- Transcrições e planos de edição dos 3 vídeos de referência são **privados** e ficam FORA do repositório; os testes os leem de `NARRATIVA_GOLDEN_PRIVADO` (padrão: pasta privada no box) e seguem só com `golden_v1.json` (resumo estruturado, sem texto literal) quando ela não existe.
- `golden/golden_v1.json` — padrão-ouro versionado (`golden-1.0`) com 10 casos (nomes explícitos, texto livre, notícia sem IDs e integridade documental da seção 8), cobrindo todos os 12 elos obrigatórios + `SOE04` + fonte `SB-F05`. Nenhuma pergunta contém IDs.
- `golden/rubrica.json` — rubrica editorial da seção 8 do plano (pesos somando 100, aprovação >= 85/100, mínimos >= 4/5 em tese, ousadia e ligação de pontos; diretriz de não suavização).
- `benchmark_recall.mjs` — harness plugável de 3 estágios:
  1. **Estágio 1 (Identificação):** executa o `prepareChat()` real de `chat_core.ts` contra um `ChatDb` ligado ao PGlite (mesmas queries de `pg_chat_db.ts`), registrando todas as chamadas `(entityIds, query)`.
  2. **Estágio 2 (Seleção SQL):** executa o retriever SQL (padrão `public.chat_context(ids, query, 60, 40)`), derivando `investigation_case_entities` e `investigation_case_relationships` dos dados carregados em ambos os modos (baseline e novo, como `supabase/tests/run_017_pglite.mjs`) e aplicando `017_chat_context_casos_completos.sql` com `--with-016` (padrão no core novo).
  3. **Estágio 3 (Compactação por variante):**
     - **Core novo (`CHAT_CONTEXT_BUDGET`):** mede `boundContextJson(ctx, mode)` para `basico` (24k), `avancado` (60k) e `roteiro` (120k) — ou apenas o `--mode` pedido — avaliando elos íntegros, sobrevivência de evidências (`excerpt_text`/`passage_locator`) e casos completos da `016`.
     - **Core legado (`--baseline-ref`):** mantém a medição em `legado_16k` (16.000 chars) e `legado_8k` (8.000 chars).
- `recall_test.mjs` — valida o golden contra a base publicada e confere pisos por variante em `recall_piso.json`:
  - padrão: core atual (novo, com `016`) nos modos `basico`/`avancado`/`roteiro`;
  - `--baseline`: corte antigo (`cd6c8c0`, sem `016`) nas variantes `legado_16k`/`legado_8k`;
  - `--meta`: exige 100% de elos íntegros (relação + fonte + evidência com trecho/localizador) no modo `avancado`.
- `resultados/` — relatórios `.json` e `.md` com caminhos estritamente relativos ao repositório (`baseline-cd6c8c0.{json,md}`, `novo-orcamento.{json,md}`, `comparativo-dia1.md`).

## Como rodar

Pré-requisito offline: `@electric-sql/pglite@0.6.3` em `../tools` (autodetectado pelo script ou informado via `PGLITE_PATH`).

```bash
# 1. Teste rápido do core atual + 016 (valida golden + pisos por modo)
node tests/narrativa/recall_test.mjs

# 2. Conferir piso do corte antigo (cd6c8c0)
node tests/narrativa/recall_test.mjs --baseline

# 3. Exigir meta de 100% de recall íntegro com evidência no modo avancado
node tests/narrativa/recall_test.mjs --meta

# 4. Benchmarks gravados em tests/narrativa/resultados/
node tests/narrativa/benchmark_recall.mjs --baseline-ref cd6c8c0 --label baseline-cd6c8c0
node tests/narrativa/benchmark_recall.mjs --with-016 --label novo-orcamento

# 5. Exemplo plugável (novo retriever SQL multissalto + SQL extra + modo)
ATLAS_SYNC_SQL=../data/006_sync_publicado.sql \
node tests/narrativa/benchmark_recall.mjs \
  --core-dir supabase/functions/_shared \
  --with-016 \
  --extra-sql path/to/novo_retriever.sql \
  --retriever investigacao.narrative_paths_context \
  --mode avancado \
  --label fase2-multissalto
```

## Dia 2 — motor narrativo

O modo `roteiro` fica atrás de `CHAT_ROTEIRO_HABILITADO` (padrão desligado) e não entra em `CHAT_CREDITS`. A migration `018` só é aplicada por `supabase/tests/run_018_pglite.mjs`. O harness de recall não a carrega.

```bash
node supabase/functions/_shared/narrative_node_test.mjs
node tests/narrativa/cabeca_moraes_roteiro_test.mjs
node tests/narrativa/sem_texto_privado_test.mjs
```

`cabeca_moraes_cobertura.json` lista, por item do vídeo, presença ou ausência e os ids achados na base 2.2. `resultados/cabeca-moraes-lacunas.md` resume o que não pode virar fato. O teste de roteiro usa LLM mockado e o grafo real. O teste de 7-gramas lê a pasta privada por `NARRATIVA_GOLDEN_PRIVADO` e termina com SKIP limpo se ela não existir.
