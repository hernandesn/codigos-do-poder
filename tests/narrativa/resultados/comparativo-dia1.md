# Comparativo Dia 1 — Baseline (`cd6c8c0` 8k/16k) → Orçamento sem Grafo (`017`) → Orçamento com Grafo (`016` + `017`, E2E)

- **Data:** 2026-12-14
- **Branch:** `aion-narrativa-f1-20261214` (base `cd6c8c0`)
- **Padrão-ouro:** `tests/narrativa/golden/golden_v1.json` (`golden-1.0`: 10 casos, 49 ocorrências esperadas de elos)
- **Base carregada (PGlite offline):** `../data/006_sync_publicado.sql` (`sources=997`, `entities=1833`, `investigation_cases=49`, `relationships=2744`, `evidence=4269`)
- **Associações de casos derivadas em todos os cenários (comparação justa):** `investigation_case_entities=49` (de `investigation_cases.map_entity_id`) e `investigation_case_relationships=728` (de `relationships.case_id`), espelhando `supabase/tests/run_017_pglite.mjs`.
- **Fontes dos números:** regravados na tarefa F (2026-12-14), exceto o baseline, que não mudou.
  - `tests/narrativa/resultados/baseline-cd6c8c0.json` (`cd6c8c0`, `001..015`, sem `016`/`017`)
  - `tests/narrativa/resultados/novo-orcamento.json` (core atual com orçamento por modo + `017_chat_context_casos_completos.sql`, sem `grafoCaminhos`/`fichasDensas`)
  - `tests/narrativa/resultados/grafo-e2e.json` (core atual + `016_chat_grafo_multisalto.sql` + `017_chat_context_casos_completos.sql`, executado como role `chat_fn`, ponta a ponta via `prepareChat` real)

---

## 1. Resumo Global — Baseline 8k/16k → Orçamento sem Grafo → Orçamento com Grafo

> **Definição de elo íntegro (ponta a ponta):** relação presente no JSON final do `system` prompt entregue ao redator **com** fonte presente **e** evidência (localizador ou trecho). Na base publicada 2.2 (`../data/006_sync_publicado.sql`), as linhas `citation_reference` trazem `passage_locator` preenchido (e `excerpt_text` nulo na maioria dos registros).

| Etapa / Variante | Teto (chars) | Rel + fonte | Íntegros c/ evidência (trecho/loc) | Recall rel+fonte | Recall c/ evidência | 12 elos (`>=1` caso) | 12 elos (**todos os casos**, c/ ev.) | `SB-F05` (`4` casos) | Casos (completos `017`/`dossies`) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Baseline — S2 SQL (`cd6c8c0`, `009`)** | bruto | 32/49 | 32/49 | 65.3% | 65.3% | 12/12 | 0/12 | 3/4 | 8 (0) |
| **Baseline `legado_8k`** (`cd6c8c0`) | 8.000 | 17/49 | 0/49 | **34.7%** | **0.0%** | 10/12 (0 ev.) | 0/12 (0 ev.) | 1/4 (0 ev.) | 0 (0) |
| **Baseline `legado_16k`** (`cd6c8c0`) | 16.000 | 21/49 | 0/49 | **42.9%** | **0.0%** | 10/12 (0 ev.) | 0/12 (0 ev.) | 1/4 (0 ev.) | 2 (0) |
| **Sem grafo — S2 SQL (`017`)** | bruto | 43/49 | 43/49 | 87.8% | 87.8% | 12/12 | 6/12 (6 ev.) | 3/4 | 9 (9) |
| **Sem grafo `basico`** | 24.000 | 30/49 | 28/49 | **61.2%** | **57.1%** | 12/12 (12 ev.) | 4/12 (3 ev.) | 2/4 (2 ev.) | 6 (6) |
| **Sem grafo `avancado`** | 60.000 | 40/49 | 31/49 | **81.6%** | **63.3%** | 12/12 (12 ev.) | 6/12 (3 ev.) | 3/4 (2 ev.) | 9 (9) |
| **Sem grafo `roteiro`** | 120.000 | 43/49 | 43/49 | **87.8%** | **87.8%** | 12/12 (12 ev.) | 6/12 (6 ev.) | 3/4 (3 ev.) | 9 (9) |
| **Com grafo — S2 (`016` + `017`, `chat_fn`)** | bruto | **49/49** | **49/49** | **100.0%** | **100.0%** | **12/12** | **12/12 (12 ev.)** | **4/4** | **11 (11)** |
| **Com grafo `basico`** (E2E `prepareChat`) | 24.000 | **48/49** | **33/49** | **98.0%** | **67.3%** | **12/12** (12 ev.) | **12/12** (3 ev.) | **4/4** (3 ev.) | 4 (4) |
| **Com grafo `avancado`** (E2E `prepareChat`) | 60.000 | **48/49** | **48/49** | **98.0%** | **98.0%** | **12/12** (**12 ev.**) | **12/12** (**12 ev.**) | **4/4** (**4 ev.**) | **11 (11)** |
| **Com grafo `roteiro`** (E2E) | 120.000 | **49/49** | **49/49** | **100.0%** | **100.0%** | **12/12** (**12 ev.**) | **12/12** (**12 ev.**) | **4/4** (**4 ev.**) | **11 (11)** |

### Saltos principais (Baseline → Sem Grafo → Com Grafo)

- **`basico` (24k):** de `17/49` (`34.7%`, `0` ev.) no 8k / `21/49` (`42.9%`, `0` ev.) no 16k → `30/49` (`61.2%`, `28` ev.) sem grafo → **`48/49` (`98.0%`, `33` ev.)** com grafo, com **12/12** elos obrigatórios em todos os casos e `4/4` `SB-F05` (`3` c/ ev.). O único movimento sem grafo em relação à tarefa E é `SOE08` no básico: `2/3 (2 ev.)` → `3/3 (3 ev.)`. Avançado e roteiro sem grafo ficaram nos mesmos `40/49` e `43/49`.
- **`avancado` (60k):** de `21/49` (`42.9%`, `0` ev.) no 16k → `40/49` (`81.6%`, `31` ev.) sem grafo → **`48/49` (`98.0%`) íntegros com `48/49` (`98.0%`) evidências**, **`12/12` elos obrigatórios com evidência em TODOS os casos**, **`SOE04 = 3/3 (3 ev.)`**, **`SB-F05 = 4/4 (4 ev.)`** e **`11/11` casos completos**.
- **`roteiro` (120k):** **`49/49` (`100.0%`) íntegros com `49/49` (`100.0%`) evidências** e `11/11` casos completos.

---

## 2. Tabela Consolidada — 12 Elos Obrigatórios + `SOE04` + Fonte `SB-F05`

Notação nas células: `rel+fonte/esperados (com evidência)`.

| Elo / Fonte | Casos | Base `8k` | Base `16k` | Sem grafo `basico` | Sem grafo `avancado` | Sem grafo `roteiro` | **Grafo `basico`** | **Grafo `avancado`** | **Grafo `roteiro`** | Causas das perdas restantes (cenário com grafo) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `RL36` (Mendonça → STF) | 2 | 0/2 (0) | 0/2 (0) | 1/2 (1) | 1/2 (1) | 1/2 (1) | 2/2 (1) | **2/2 (2)** | **2/2 (2)** | **`avancado`/`roteiro`: OK (0 perdas)**; `basico(CM-02)`: ev. cortada na remoção gradual para caber em 24k (fora de caminho entre raízes) |
| `BR26_B01` (Esteves → BTG) | 3 | 2/3 (0) | 2/3 (0) | 2/3 (2) | 2/3 (2) | 2/3 (2) | 3/3 (1) | **3/3 (3)** | **3/3 (3)** | **`avancado`/`roteiro`: OK (0 perdas)**; `basico(CM-02, INT-02)`: ev. removida em 24k por orçamento apertado |
| `RL01` (Trabuco → Bradesco) | 4 | 2/4 (0) | 3/4 (0) | 4/4 (2) | 4/4 (4) | 4/4 (4) | 4/4 (1) | **4/4 (4)** | **4/4 (4)** | **`avancado`/`roteiro`: OK (0 perdas)**; `basico(CM-02, INT-02, ST-03)`: ev. removida em 24k (`ST-03` 6 raízes/121k cai no passo 6 em 24k) |
| `SB07` (Fraga → SFM) | 3 | 2/3 (0) | 2/3 (0) | 3/3 (3) | 3/3 (3) | 3/3 (3) | **3/3 (3)** | **3/3 (3)** | **3/3 (3)** | **OK (0 perdas em todos os modos)** |
| `SB08` (Fraga → BC) | 3 | 1/3 (0) | 2/3 (0) | 3/3 (3) | 3/3 (2) | 3/3 (3) | **3/3 (3)** | **3/3 (3)** | **3/3 (3)** | **OK (0 perdas em todos os modos)** |
| `SOE08` (Abramovay → OSF) | 3 | 1/3 (0) | 2/3 (0) | 3/3 (3) | 3/3 (3) | 3/3 (3) | **3/3 (3)** | **3/3 (3)** | **3/3 (3)** | **OK (0 perdas em todos os modos).** Sem grafo, o básico subiu de `2/3 (2 ev.)` na tarefa E para `3/3 (3 ev.)`. |
| `T17-E001` (Laura → OSF 22–24) | 3 | 2/3 (0) | 2/3 (0) | 2/3 (2) | 3/3 (2) | 3/3 (3) | 3/3 (2) | **3/3 (3)** | **3/3 (3)** | **`avancado`/`roteiro`: OK (0 perdas)**; `basico(ST-03)`: 6 raízes/121k excedem 24k (passo 6 remove ev.) |
| `T17-E002` (Laura → OSF 24–) | 3 | 1/3 (0) | 1/3 (0) | 1/3 (1) | 3/3 (2) | 3/3 (3) | 3/3 (2) | **3/3 (3)** | **3/3 (3)** | **`avancado`/`roteiro`: OK (0 perdas)**; `basico(ST-03)`: passo 6 em 24k |
| `SB01` (Pampas → Adecoagro) | 3 | 0/3 (0) | 0/3 (0) | 1/3 (1) | 2/3 (1) | 2/3 (2) | 3/3 (2) | **3/3 (3)** | **3/3 (3)** | **`avancado`/`roteiro`: OK (0 perdas)**; `basico(ST-03)`: passo 6 em 24k |
| `SB02` (Quantum → Adecoagro 11) | 4 | 1/4 (0) | 1/4 (0) | 2/4 (2) | 3/4 (2) | 3/4 (3) | 4/4 (3) | **4/4 (4)** | **4/4 (4)** | **`avancado`/`roteiro`: OK (0 perdas)**; `basico(ST-03)`: passo 6 em 24k |
| `SB03` (Quantum → Adecoagro 12) | 4 | 1/4 (0) | 1/4 (0) | 2/4 (2) | 3/4 (2) | 3/4 (3) | 4/4 (3) | **4/4 (4)** | **4/4 (4)** | **`avancado`/`roteiro`: OK (0 perdas)**; `basico(ST-03)`: passo 6 em 24k |
| `SB04` (Quantum → Adecoagro 16) | 4 | 1/4 (0) | 1/4 (0) | 2/4 (2) | 3/4 (2) | 3/4 (3) | 4/4 (3) | **4/4 (4)** | **4/4 (4)** | **`avancado`/`roteiro`: OK (0 perdas)**; `basico(ST-03)`: passo 6 em 24k |
| `SOE04` (SFM → OSF) *(extra)* | 3 | 1/3 (0) | 1/3 (0) | 1/3 (1) | 1/3 (1) | 3/3 (3) | **3/3 (3)** | **3/3 (3)** | **3/3 (3)** | **OK (0 perdas em todos os modos)** |
| `SB-F05` *(fonte 2017)* | 4 | 1/4 (0) | 1/4 (0) | 2/4 (2) | 3/4 (2) | 3/4 (3) | 4/4 (3) | **4/4 (4)** | **4/4 (4)** | **`avancado`/`roteiro`: OK (0 perdas)**; `basico(ST-03)`: presente sem ev. no passo 6 em 24k |

---

## 3. Comparativo por Caso (Orçamento com Grafo E2E vs Sem Grafo vs Baseline)

| Caso | Cenário | Raízes finais (com grafo) | S2 Base → Sem grafo → **Com grafo** | `legado_16k` | Sem grafo `avancado` | **Grafo `basico` (24k)** | **Grafo `avancado` (60k)** | **Grafo `roteiro` (120k)** |
|---|---|---|---:|---:|---:|---:|---:|---:|
| **CM-01** | nomes_explicitos | `trabuco`, `fundacao_bradesco`, `esteves`, `mendonca`, `btg_pactual`, `stf` | 3/3 → 3/3 → **3/3** | 2/3 (0 ev.) | 3/3 (3 ev.) | 3/3 (**3 ev.**) | **3/3 (3 ev.)** | **3/3 (3 ev.)** |
| **CM-02** | noticia | `trabuco`, `fazenda_br`, `dpf_br`, `mendonca`, `esteves` | 2/4 → 2/4 → **4/4** | 2/4 (0 ev.) | 2/4 (2 ev.) | 4/4 (1 ev.) | **4/4 (4 ev.)** | **4/4 (4 ev.)** |
| **MS-01** | nomes_explicitos | `osf`, `sfm`, `abramovay`, `fraga`, `bcb`, `george_soros` | 4/4 → 4/4 → **4/4** | 4/4 (0 ev.) | 4/4 (3 ev.) | **4/4 (4 ev.)** | **4/4 (4 ev.)** | **4/4 (4 ev.)** |
| **MS-02** | texto_livre | `abramovay`, `fraga`, `bcb` | 4/4 → 4/4 → **4/4** | 3/4 (0 ev.) | 3/4 (3 ev.) | **4/4 (4 ev.)** | **4/4 (4 ev.)** | **4/4 (4 ev.)** |
| **MS-03** | noticia | `george_soros`, `abramovay`, `fraga`, `bcb` | 0/6 → 6/6 → **6/6** | 0/6 (0 ev.) | 4/6 (4 ev.) | **6/6 (6 ev.)** | **6/6 (6 ev.)** | **6/6 (6 ev.)** |
| **ST-01** | nomes_explicitos | `osf`, `laura_carvalho`, `pampas_humedas`, `quantum_partners_lp`, `adecoagro` | 6/6 → 6/6 → **6/6** | 2/6 (0 ev.) | 6/6 (3 ev.) | **6/6 (6 ev.)** | **6/6 (6 ev.)** | **6/6 (6 ev.)** |
| **ST-02** | texto_livre | `george_soros`, `laura_carvalho`, `adecoagro` | 6/6 → 6/6 → **6/6** | 1/6 (0 ev.) | 6/6 (5 ev.) | **6/6 (6 ev.)** | **6/6 (6 ev.)** | **6/6 (6 ev.)** |
| **ST-03** | noticia | `trabuco`, `fazenda_br`, `fundacao_bradesco`, `laura_carvalho`, `george_soros`, `adecoagro` | 2/9 → 2/9 → **9/9** | 2/9 (0 ev.) | 2/9 (2 ev.) | 8/9 (0 ev.) | **8/9 (8 ev.)** | **9/9 (9 ev.)** |
| **INT-01** | integridade | `george_soros`, `adecoagro`, `quantum_partners_lp` | 3/3 → 3/3 → **3/3** | 3/3 (0 ev.) | 3/3 (3 ev.) | **3/3 (3 ev.)** | **3/3 (3 ev.)** | **3/3 (3 ev.)** |
| **INT-02** | integridade | `trabuco`, `esteves`, `setubal`, `donald_trump` | 2/4 → 4/4 → **4/4** | 2/4 (0 ev.) | 4/4 (3 ev.) | 4/4 (0 ev.) | **4/4 (4 ev.)** | **4/4 (4 ev.)** |

---

## 4. Causa Exata da Única Perda Remanescente em `avancado` (`48/49`) e das Perdas de Evidência em `basico`

1. **Estágio 2 (SQL + Grafo + Fichas):** **0 perdas (`49/49 = 100.0%`)** em todos os 10 casos.
2. **Estágio 3 — `avancado` (60.000 chars):** **1 perda em 49 (`48/49 = 98.0%`)**, **0 perdas nos 12 elos obrigatórios (`12/12` com evidência em todos os casos)**, **0 perdas em `SOE04` (`3/3`)** e **0 perdas em `SB-F05` (`4/4`)**:
   - **`T17-E004` (`laura_carvalho → cdess`, elo não incluído nos 12 obrigatórios) no caso `ST-03`:** `ST-03` envolve **6 raízes simultâneas** (`121.329` chars brutos, `18` caminhos, `5` pontes documentais, `37` relações do grafo). O bruto subiu de `117.591` na tarefa E porque as fichas agora levam `acesso` sanitizado. Dentro do teto de `60.000` chars, a compactação mantém `28` relações prioritárias (`31` fontes, `45` evidências, `59.569` chars — na E eram `50` evidências e `58.712` chars). Continuam íntegros com evidência os caminhos + pontes + `RL01`, `RL11`, `T17-E001`, `T17-E002`, `SB01–SB04` + `SB-F05`. `T17-E004` segue de fora: aresta de vizinhança de `laura_carvalho` fora de caminhos/pontes (`cdess` não está entre as 6 raízes), cortada no passo 2 (`passo_2_poda_periferica`). Em `roteiro` (`120k`), `T17-E004` entra íntegro com evidência (`49/49 = 100.0%`).
3. **Estágio 3 — `basico` (24.000 chars):** **`48/49` (`98.0%`) íntegros rel+fonte** (só `T17-E004` fora em `ST-03`) e **`33/49` (`67.3%`) com evidência**:
   - `ST-03` (`121.329` chars brutos com 6 raízes, 18 caminhos e 5 pontes): o conjunto protegido de caminhos + pontes sozinho excede `24.000` chars, levando ao passo 6 (`enforceHardBudget`: mantém os `8/9` elos obrigatórios com suas fontes, mas sem evidências para respeitar o teto duro de `24.000` chars).
   - `CM-02` e `INT-02` (`96k–99k` chars brutos, sem caminhos entre raízes em `INT-02` e apenas 1 em `CM-02`): no orçamento de `24.000` chars, a remoção gradual de evidências libera espaço para preservar todas as relações e fontes (`4/4` em ambos).
4. **Estágio 3 — `roteiro` (120.000 chars):** **0 perdas (`49/49 = 100.0%` íntegros com evidência, `11/11` casos completos)**.
