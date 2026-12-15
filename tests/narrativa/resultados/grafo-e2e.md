# Benchmark de Recall Narrativo — supabase/functions/_shared (novo_orcamento)

- **Executado em:** 2026-12-14T21:25:35.621Z (10305 ms)
- **Golden:** `golden-1.0` (10 casos, 49 ocorrências de elos esperados)
- **Retriever SQL:** `public.chat_context + chat_grafo_caminhos + chat_fichas_densas` | **Grafo 016:** `true` | **Casos 017:** `true` | **Role `chat_fn`:** `true`
- **Core:** `supabase/functions/_shared` (`novo_orcamento`) | **Variantes medidas:** `basico` (24000 chars), `avancado` (60000 chars), `roteiro` (120000 chars)
- **SQL de carga:** `../data/006_sync_publicado.sql`
- **Associações de casos derivadas:** `true` (`investigation_case_entities=49`, `investigation_case_relationships=728` — investigation_cases.map_entity_id e relationships.case_id do SQL de carga publicado (espelho de supabase/tests/run_017_pglite.mjs))
- **Contagens PGlite:** sources=997, entities=1833, investigation_cases=49, relationships=2744, evidence=4269

## Resumo de Recall por Estágio e Variante

| Estágio / Variante | Teto (chars) | Elos íntegros (rel+fonte) | Com evidência (trecho/loc) | Apenas relação | Esperados | Recall íntegro | Recall c/ evidência | Casos (completos) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Estágio 2 — Seleção SQL (`public.chat_context + chat_grafo_caminhos + chat_fichas_densas`) | bruto | 49 | 49 | 49 | 49 | **100.0%** | **100.0%** | 11 (11) |
| Estágio 3 — `basico` | 24000 | 48 | 33 | 48 | 49 | **98.0%** | **67.3%** | 4 (4) |
| Estágio 3 — `avancado` | 60000 | 48 | 48 | 48 | 49 | **98.0%** | **98.0%** | 11 (11) |
| Estágio 3 — `roteiro` | 120000 | 49 | 49 | 49 | 49 | **100.0%** | **100.0%** | 11 (11) |

## Tabela consolidada dos 12 elos obrigatórios (+ SOE04 e fonte SB-F05)

| Elo / Fonte | Casos | Estágio 2 (SQL) | `basico` (ínt. / c/ ev.) | `avancado` (ínt. / c/ ev.) | `roteiro` (ínt. / c/ ev.) | Causas principais |
|---|---:|---:| ---: | ---: | ---: |---|
| `RL36` | 2 | 2/2 | 2/2 (1 ev.) | 2/2 (2 ev.) | 2/2 (2 ev.) | basico-ev(CM-02):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `BR26_B01` | 3 | 3/3 | 3/3 (1 ev.) | 3/3 (3 ev.) | 3/3 (3 ev.) | basico-ev(CM-02):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida); basico-ev(INT-02):passo_2_poda_periferica(evidencia_cadeia_removida) |
| `RL01` | 4 | 4/4 | 4/4 (1 ev.) | 4/4 (4 ev.) | 4/4 (4 ev.) | basico-ev(CM-02):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida); basico-ev(ST-03):passo_6_enforce_hard_budget(evidencia_cadeia_removida); basico-ev(INT-02):passo_2_poda_periferica(evidencia_cadeia_removida) |
| `SB07` | 3 | 3/3 | 3/3 (3 ev.) | 3/3 (3 ev.) | 3/3 (3 ev.) | OK |
| `SB08` | 3 | 3/3 | 3/3 (3 ev.) | 3/3 (3 ev.) | 3/3 (3 ev.) | OK |
| `SOE08` | 3 | 3/3 | 3/3 (3 ev.) | 3/3 (3 ev.) | 3/3 (3 ev.) | OK |
| `T17-E001` | 3 | 3/3 | 3/3 (2 ev.) | 3/3 (3 ev.) | 3/3 (3 ev.) | basico-ev(ST-03):passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `T17-E002` | 3 | 3/3 | 3/3 (2 ev.) | 3/3 (3 ev.) | 3/3 (3 ev.) | basico-ev(ST-03):passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `SB01` | 3 | 3/3 | 3/3 (2 ev.) | 3/3 (3 ev.) | 3/3 (3 ev.) | basico-ev(ST-03):passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `SB02` | 4 | 4/4 | 4/4 (3 ev.) | 4/4 (4 ev.) | 4/4 (4 ev.) | basico-ev(ST-03):passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `SB03` | 4 | 4/4 | 4/4 (3 ev.) | 4/4 (4 ev.) | 4/4 (4 ev.) | basico-ev(ST-03):passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `SB04` | 4 | 4/4 | 4/4 (3 ev.) | 4/4 (4 ev.) | 4/4 (4 ev.) | basico-ev(ST-03):passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `SOE04` | 3 | 3/3 | 3/3 (3 ev.) | 3/3 (3 ev.) | 3/3 (3 ev.) | OK |
| `SB-F05` *(fonte 2017)* | 4 | 4/4 | 4/4 (3 ev.) | 4/4 (4 ev.) | 4/4 (4 ev.) | OK |

## Resumo por caso (tamanhos e recall)

| Caso | Cenário | Raízes finais | Bruto (chars / ~tok) | Recall S2 | `basico` (chars / recall / ev.) | `avancado` (chars / recall / ev.) | `roteiro` (chars / recall / ev.) |
|---|---|---|---:|---:| ---: | ---: | ---: |
| **CM-01** | nomes_explicitos | luiz_carlos_trabuco_cappi, andre_esteves, andre_mendonca, btg_pactual, stf, fundacao_bradesco | 95272 / ~23818 | 3/3 (100.0%) | 13760 / 3/3 (100.0%) / 3 ev. | 59879 / 3/3 (100.0%) / 3 ev. | 95260 / 3/3 (100.0%) / 3 ev. |
| **CM-02** | noticia | luiz_carlos_trabuco_cappi, fazenda_br, dpf_br, andre_mendonca, andre_esteves | 97891 / ~24473 | 4/4 (100.0%) | 20881 / 4/4 (100.0%) / 1 ev. | 59728 / 4/4 (100.0%) / 4 ev. | 97721 / 4/4 (100.0%) / 4 ev. |
| **MS-01** | nomes_explicitos | osf, sfm, pedro_abramovay, arminio_fraga, bcb, george_soros | 141478 / ~35370 | 4/4 (100.0%) | 18917 / 4/4 (100.0%) / 4 ev. | 58710 / 4/4 (100.0%) / 4 ev. | 119622 / 4/4 (100.0%) / 4 ev. |
| **MS-02** | texto_livre | pedro_abramovay, arminio_fraga, bcb | 95086 / ~23772 | 4/4 (100.0%) | 22495 / 4/4 (100.0%) / 4 ev. | 59776 / 4/4 (100.0%) / 4 ev. | 95067 / 4/4 (100.0%) / 4 ev. |
| **MS-03** | noticia | george_soros, pedro_abramovay, arminio_fraga | 91211 / ~22803 | 6/6 (100.0%) | 23736 / 6/6 (100.0%) / 6 ev. | 59540 / 6/6 (100.0%) / 6 ev. | 91208 / 6/6 (100.0%) / 6 ev. |
| **ST-01** | nomes_explicitos | osf, laura_carvalho, pampas_humedas, quantum_partners_lp, adecoagro | 102382 / ~25596 | 6/6 (100.0%) | 20797 / 6/6 (100.0%) / 6 ev. | 54591 / 6/6 (100.0%) / 6 ev. | 101928 / 6/6 (100.0%) / 6 ev. |
| **ST-02** | texto_livre | george_soros, laura_carvalho, adecoagro | 90599 / ~22650 | 6/6 (100.0%) | 23968 / 6/6 (100.0%) / 6 ev. | 59614 / 6/6 (100.0%) / 6 ev. | 90453 / 6/6 (100.0%) / 6 ev. |
| **ST-03** | noticia | luiz_carlos_trabuco_cappi, fazenda_br, laura_carvalho, george_soros, adecoagro, fundacao_bradesco | 121329 / ~30332 | 9/9 (100.0%) | 12225 / 8/9 (88.9%) / 0 ev. | 59569 / 8/9 (88.9%) / 8 ev. | 119863 / 9/9 (100.0%) / 9 ev. |
| **INT-01** | integridade | george_soros, adecoagro, quantum_partners_lp | 95242 / ~23811 | 3/3 (100.0%) | 23113 / 3/3 (100.0%) / 3 ev. | 59855 / 3/3 (100.0%) / 3 ev. | 95219 / 3/3 (100.0%) / 3 ev. |
| **INT-02** | integridade | luiz_carlos_trabuco_cappi, andre_esteves, setubal, donald_trump | 99983 / ~24996 | 4/4 (100.0%) | 22266 / 4/4 (100.0%) / 0 ev. | 59114 / 4/4 (100.0%) / 4 ev. | 99971 / 4/4 (100.0%) / 4 ev. |

## Diagnóstico detalhado por caso e por elo

### CM-01 — Cabeça Moraes — nomes explícitos (Mendonça, Esteves, Trabuco)
- **Vídeo / Cenário:** `cabeca-moraes` / `nomes_explicitos`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[luiz_carlos_trabuco_cappi, andre_esteves, andre_mendonca, btg_pactual, stf, fundacao_bradesco]`, v_has_ids=`false`, chamadas_sql=8, ausentes=`[STF]`
- **Casos no S2:** 2 (2 completos) | **Bruto:** 95272 chars (~23818 tok)
- **Variantes S3:** `basico`: 13760 chars (~3440 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=8) | `avancado`: 59879 chars (~14970 tok, etapa=`passo_2_poda_periferica`, casos=2/2 comp., ev=55) | `roteiro`: 95260 chars (~23815 tok, etapa=`passo_0_inteiro_sem_corte`, casos=2/2 comp., ev=95)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `RL36` | OK | OK+EV | OK+EV | OK+EV | OK |
| `BR26_B01` | OK | OK+EV | OK+EV | OK+EV | OK |
| `RL01` | OK | OK+EV | OK+EV | OK+EV | OK |

### CM-02 — Cabeça Moraes — notícia sem IDs (PF→STF, Master, Mendonça, banqueiros)
- **Vídeo / Cenário:** `cabeca-moraes` / `noticia`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[luiz_carlos_trabuco_cappi, fazenda_br, dpf_br, andre_mendonca, andre_esteves]`, v_has_ids=`false`, chamadas_sql=8, ausentes=`[STF, Banco Master, Brasília]`
- **Casos no S2:** 2 (2 completos) | **Bruto:** 97891 chars (~24473 tok)
- **Variantes S3:** `basico`: 20881 chars (~5220 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=11) | `avancado`: 59728 chars (~14932 tok, etapa=`passo_2_poda_periferica`, casos=2/2 comp., ev=45) | `roteiro`: 97721 chars (~24430 tok, etapa=`passo_0_inteiro_sem_corte`, casos=2/2 comp., ev=88)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `RL36` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `BR26_B01` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `RL01` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `RL11` | OK | OK+EV | OK+EV | OK+EV | OK |

### MS-01 — Moraes Soros — nomes explícitos (cadeia Fraga–SFM–OSF–Abramovay)
- **Vídeo / Cenário:** `moraes-soros` / `nomes_explicitos`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[osf, sfm, pedro_abramovay, arminio_fraga, bcb, george_soros]`, v_has_ids=`false`, chamadas_sql=5, ausentes=`[]`
- **Casos no S2:** 2 (2 completos) | **Bruto:** 141478 chars (~35370 tok)
- **Variantes S3:** `basico`: 18917 chars (~4729 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=8) | `avancado`: 58710 chars (~14678 tok, etapa=`passo_2_poda_periferica`, casos=2/2 comp., ev=33) | `roteiro`: 119622 chars (~29906 tok, etapa=`passo_1_strip_evidencias_perifericas`, casos=2/2 comp., ev=82)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `SB07` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB08` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE04` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE08` | OK | OK+EV | OK+EV | OK+EV | OK |

### MS-02 — Moraes Soros — texto livre sem nomear SFM nem OSF
- **Vídeo / Cenário:** `moraes-soros` / `texto_livre`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[pedro_abramovay, arminio_fraga, bcb]`, v_has_ids=`false`, chamadas_sql=5, ausentes=`[]`
- **Casos no S2:** 1 (1 completos) | **Bruto:** 95086 chars (~23772 tok)
- **Variantes S3:** `basico`: 22495 chars (~5624 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=9) | `avancado`: 59776 chars (~14944 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=41) | `roteiro`: 95067 chars (~23767 tok, etapa=`passo_0_inteiro_sem_corte`, casos=1/1 comp., ev=86)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `SB07` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB08` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE04` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE08` | OK | OK+EV | OK+EV | OK+EV | OK |

### MS-03 — Moraes Soros — notícia sem IDs (manifesto de Fraga + pressão de Abramovay)
- **Vídeo / Cenário:** `moraes-soros` / `noticia`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[george_soros, pedro_abramovay, arminio_fraga]`, v_has_ids=`true`, chamadas_sql=8, ausentes=`[Banco Master, Judiciário]`
- **Casos no S2:** 1 (1 completos) | **Bruto:** 91211 chars (~22803 tok)
- **Variantes S3:** `basico`: 23736 chars (~5934 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=15) | `avancado`: 59540 chars (~14885 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=37) | `roteiro`: 91208 chars (~22802 tok, etapa=`passo_0_inteiro_sem_corte`, casos=1/1 comp., ev=70)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `SB07` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB08` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE04` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE08` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE02` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE03` | OK | OK+EV | OK+EV | OK+EV | OK |

### ST-01 — Soros Terras — nomes explícitos (Laura Carvalho, OSF, Pampas Humedas, Quantum Partners, Adecoagro)
- **Vídeo / Cenário:** `soros-terras` / `nomes_explicitos`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[osf, laura_carvalho, pampas_humedas, quantum_partners_lp, adecoagro]`, v_has_ids=`false`, chamadas_sql=7, ausentes=`[]`
- **Casos no S2:** 1 (1 completos) | **Bruto:** 102382 chars (~25596 tok)
- **Variantes S3:** `basico`: 20797 chars (~5199 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=12) | `avancado`: 54591 chars (~13648 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=39) | `roteiro`: 101928 chars (~25482 tok, etapa=`passo_0_inteiro_sem_corte`, casos=1/1 comp., ev=79)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `T17-E001` | OK | OK+EV | OK+EV | OK+EV | OK |
| `T17-E002` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB01` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB02` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB03` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB04` | OK | OK+EV | OK+EV | OK+EV | OK |

### ST-02 — Soros Terras — texto livre sem nomear Pampas Humedas, Quantum Partners nem OSF
- **Vídeo / Cenário:** `soros-terras` / `texto_livre`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[george_soros, laura_carvalho, adecoagro]`, v_has_ids=`false`, chamadas_sql=4, ausentes=`[]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 90599 chars (~22650 tok)
- **Variantes S3:** `basico`: 23968 chars (~5992 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=16) | `avancado`: 59614 chars (~14904 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=33) | `roteiro`: 90453 chars (~22613 tok, etapa=`passo_0_inteiro_sem_corte`, casos=0/0 comp., ev=62)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `T17-E001` | OK | OK+EV | OK+EV | OK+EV | OK |
| `T17-E002` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB01` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB02` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB03` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB04` | OK | OK+EV | OK+EV | OK+EV | OK |

### ST-03 — Soros Terras — notícia sem IDs (Trabuco na Fazenda, tributação do agro, Laura Carvalho e Adecoagro)
- **Vídeo / Cenário:** `soros-terras` / `noticia`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[luiz_carlos_trabuco_cappi, fazenda_br, laura_carvalho, george_soros, adecoagro, fundacao_bradesco]`, v_has_ids=`false`, chamadas_sql=7, ausentes=`[]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 121329 chars (~30332 tok)
- **Variantes S3:** `basico`: 12225 chars (~3056 tok, etapa=`passo_6_enforce_hard_budget`, casos=0/0 comp., ev=0) | `avancado`: 59569 chars (~14892 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=45) | `roteiro`: 119863 chars (~29966 tok, etapa=`passo_1_strip_evidencias_perifericas`, casos=0/0 comp., ev=95)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `RL01` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `RL11` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `T17-E001` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `T17-E002` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `T17-E004` | OK | PERDIDO | PERDIDO | OK+EV | basico: passo_6_enforce_hard_budget(fora_cadeia_protegida) ; avancado: passo_2_poda_periferica(fora_cadeia_protegida) |
| `SB01` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `SB02` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `SB03` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_6_enforce_hard_budget(evidencia_cadeia_removida) |
| `SB04` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_6_enforce_hard_budget(evidencia_cadeia_removida) |

### INT-01 — Integridade — participação histórica apresentada como posição acionária atual (SB02–SB04 + SB-F05)
- **Vídeo / Cenário:** `soros-terras` / `integridade`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[george_soros, adecoagro, quantum_partners_lp]`, v_has_ids=`true`, chamadas_sql=8, ausentes=`[SEC]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 95242 chars (~23811 tok)
- **Variantes S3:** `basico`: 23113 chars (~5778 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=11) | `avancado`: 59855 chars (~14964 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=31) | `roteiro`: 95219 chars (~23805 tok, etapa=`passo_0_inteiro_sem_corte`, casos=0/0 comp., ev=67)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `SB02` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB03` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB04` | OK | OK+EV | OK+EV | OK+EV | OK |

### INT-02 — Integridade — jantar organizado por Lula vs reunião exclusiva de Esteves e posse vs anúncio de Trabuco
- **Vídeo / Cenário:** `cabeca-moraes` / `integridade`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[luiz_carlos_trabuco_cappi, andre_esteves, setubal, donald_trump]`, v_has_ids=`false`, chamadas_sql=8, ausentes=`[]`
- **Casos no S2:** 2 (2 completos) | **Bruto:** 99983 chars (~24996 tok)
- **Variantes S3:** `basico`: 22266 chars (~5567 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=0) | `avancado`: 59114 chars (~14779 tok, etapa=`passo_2_poda_periferica`, casos=2/2 comp., ev=41) | `roteiro`: 99971 chars (~24993 tok, etapa=`passo_0_inteiro_sem_corte`, casos=2/2 comp., ev=103)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `BR26_B01` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_2_poda_periferica(evidencia_cadeia_removida) |
| `RL01` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_2_poda_periferica(evidencia_cadeia_removida) |
| `RL11` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `E169` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |

