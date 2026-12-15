# Benchmark de Recall Narrativo — supabase/functions/_shared (novo_orcamento)

- **Executado em:** 2026-12-14T21:25:25.226Z (6657 ms)
- **Golden:** `golden-1.0` (10 casos, 49 ocorrências de elos esperados)
- **Retriever SQL:** `public.chat_context` | **Grafo 016:** `false` | **Casos 017:** `true` | **Role `chat_fn`:** `false`
- **Core:** `supabase/functions/_shared` (`novo_orcamento`) | **Variantes medidas:** `basico` (24000 chars), `avancado` (60000 chars), `roteiro` (120000 chars)
- **SQL de carga:** `../data/006_sync_publicado.sql`
- **Associações de casos derivadas:** `true` (`investigation_case_entities=49`, `investigation_case_relationships=728` — investigation_cases.map_entity_id e relationships.case_id do SQL de carga publicado (espelho de supabase/tests/run_017_pglite.mjs))
- **Contagens PGlite:** sources=997, entities=1833, investigation_cases=49, relationships=2744, evidence=4269

## Resumo de Recall por Estágio e Variante

| Estágio / Variante | Teto (chars) | Elos íntegros (rel+fonte) | Com evidência (trecho/loc) | Apenas relação | Esperados | Recall íntegro | Recall c/ evidência | Casos (completos) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Estágio 2 — Seleção SQL (`public.chat_context`) | bruto | 43 | 43 | 43 | 49 | **87.8%** | **87.8%** | 9 (9) |
| Estágio 3 — `basico` | 24000 | 30 | 28 | 37 | 49 | **61.2%** | **57.1%** | 6 (6) |
| Estágio 3 — `avancado` | 60000 | 40 | 31 | 42 | 49 | **81.6%** | **63.3%** | 9 (9) |
| Estágio 3 — `roteiro` | 120000 | 43 | 43 | 43 | 49 | **87.8%** | **87.8%** | 9 (9) |

## Tabela consolidada dos 12 elos obrigatórios (+ SOE04 e fonte SB-F05)

| Elo / Fonte | Casos | Estágio 2 (SQL) | `basico` (ínt. / c/ ev.) | `avancado` (ínt. / c/ ev.) | `roteiro` (ínt. / c/ ev.) | Causas principais |
|---|---:|---:| ---: | ---: | ---: |---|
| `RL36` | 2 | 1/2 | 1/2 (1 ev.) | 1/2 (1 ev.) | 1/2 (1 ev.) | S2(CM-02):endpoint_cortado_limite_3_raizes_e_desconectado |
| `BR26_B01` | 3 | 2/3 | 2/3 (2 ev.) | 2/3 (2 ev.) | 2/3 (2 ev.) | S2(CM-02):endpoint_cortado_limite_3_raizes_e_fora_2_saltos |
| `RL01` | 4 | 4/4 | 4/4 (2 ev.) | 4/4 (4 ev.) | 4/4 (4 ev.) | basico-ev(CM-02):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida); basico-ev(ST-03):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `SB07` | 3 | 3/3 | 3/3 (3 ev.) | 3/3 (3 ev.) | 3/3 (3 ev.) | OK |
| `SB08` | 3 | 3/3 | 3/3 (3 ev.) | 3/3 (2 ev.) | 3/3 (3 ev.) | avancado-ev(MS-01):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `SOE08` | 3 | 3/3 | 3/3 (3 ev.) | 3/3 (3 ev.) | 3/3 (3 ev.) | OK |
| `T17-E001` | 3 | 3/3 | 2/3 (2 ev.) | 3/3 (2 ev.) | 3/3 (3 ev.) | basico(ST-03):passo_2_poda_periferica(fora_cadeia_protegida); avancado-ev(ST-03):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `T17-E002` | 3 | 3/3 | 1/3 (1 ev.) | 3/3 (2 ev.) | 3/3 (3 ev.) | basico(ST-02):passo_2_poda_periferica(fora_cadeia_protegida); basico(ST-03):passo_2_poda_periferica(fora_cadeia_protegida); avancado-ev(ST-03):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `SB01` | 3 | 2/3 | 1/3 (1 ev.) | 2/3 (1 ev.) | 2/3 (2 ev.) | basico(ST-02):passo_2_poda_periferica(fora_cadeia_protegida); avancado-ev(ST-02):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida); S2(ST-03):endpoint_cortado_limite_3_raizes_e_desconectado |
| `SB02` | 4 | 3/4 | 2/4 (2 ev.) | 3/4 (2 ev.) | 3/4 (3 ev.) | avancado-ev(ST-01):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida); basico(ST-02):passo_2_poda_periferica(fora_cadeia_protegida); S2(ST-03):endpoint_cortado_limite_3_raizes_e_desconectado |
| `SB03` | 4 | 3/4 | 2/4 (2 ev.) | 3/4 (2 ev.) | 3/4 (3 ev.) | avancado-ev(ST-01):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida); basico(ST-02):passo_2_poda_periferica(fora_cadeia_protegida); S2(ST-03):endpoint_cortado_limite_3_raizes_e_desconectado |
| `SB04` | 4 | 3/4 | 2/4 (2 ev.) | 3/4 (2 ev.) | 3/4 (3 ev.) | avancado-ev(ST-01):passo_1_strip_evidencias_perifericas(fora_cadeia_protegida); basico(ST-02):passo_2_poda_periferica(fora_cadeia_protegida); S2(ST-03):endpoint_cortado_limite_3_raizes_e_desconectado |
| `SOE04` | 3 | 3/3 | 1/3 (1 ev.) | 1/3 (1 ev.) | 3/3 (3 ev.) | basico(MS-02):passo_2_poda_periferica(fora_cadeia_protegida); avancado(MS-02):passo_2_poda_periferica(fora_cadeia_protegida); basico(MS-03):passo_2_poda_periferica(fora_cadeia_protegida); avancado(MS-03):passo_2_poda_periferica(fora_cadeia_protegida) |
| `SB-F05` *(fonte 2017)* | 4 | 3/4 | 2/4 (2 ev.) | 3/4 (2 ev.) | 3/4 (3 ev.) | basico(ST-02):passo_2_poda_periferica(fora_cadeia_protegida); S2(ST-03):relacao_nao_selecionada_ou_fora_2_saltos |

## Resumo por caso (tamanhos e recall)

| Caso | Cenário | Raízes finais | Bruto (chars / ~tok) | Recall S2 | `basico` (chars / recall / ev.) | `avancado` (chars / recall / ev.) | `roteiro` (chars / recall / ev.) |
|---|---|---|---:|---:| ---: | ---: | ---: |
| **CM-01** | nomes_explicitos | luiz_carlos_trabuco_cappi, andre_esteves, andre_mendonca | 91119 / ~22780 | 3/3 (100.0%) | 23431 / 3/3 (100.0%) / 3 ev. | 59983 / 3/3 (100.0%) / 3 ev. | 91113 / 3/3 (100.0%) / 3 ev. |
| **CM-02** | noticia | luiz_carlos_trabuco_cappi, fazenda_br, dpf_br | 81118 / ~20280 | 2/4 (50.0%) | 23627 / 2/4 (50.0%) / 1 ev. | 59936 / 2/4 (50.0%) / 2 ev. | 80954 / 2/4 (50.0%) / 2 ev. |
| **MS-01** | nomes_explicitos | osf, sfm, pedro_abramovay | 102443 / ~25611 | 4/4 (100.0%) | 21879 / 4/4 (100.0%) / 4 ev. | 59085 / 4/4 (100.0%) / 3 ev. | 102413 / 4/4 (100.0%) / 4 ev. |
| **MS-02** | texto_livre | pedro_abramovay, arminio_fraga, bcb | 94197 / ~23549 | 4/4 (100.0%) | 20661 / 3/4 (75.0%) / 3 ev. | 59965 / 3/4 (75.0%) / 3 ev. | 94165 / 4/4 (100.0%) / 4 ev. |
| **MS-03** | noticia | george_soros, pedro_abramovay, arminio_fraga | 87864 / ~21966 | 6/6 (100.0%) | 23793 / 3/6 (50.0%) / 3 ev. | 59911 / 4/6 (66.7%) / 4 ev. | 87858 / 6/6 (100.0%) / 6 ev. |
| **ST-01** | nomes_explicitos | osf, laura_carvalho, pampas_humedas | 95990 / ~23998 | 6/6 (100.0%) | 22174 / 6/6 (100.0%) / 6 ev. | 59607 / 6/6 (100.0%) / 3 ev. | 95528 / 6/6 (100.0%) / 6 ev. |
| **ST-02** | texto_livre | george_soros, laura_carvalho, adecoagro | 89407 / ~22352 | 6/6 (100.0%) | 21472 / 1/6 (16.7%) / 1 ev. | 59939 / 6/6 (100.0%) / 5 ev. | 89264 / 6/6 (100.0%) / 6 ev. |
| **ST-03** | noticia | luiz_carlos_trabuco_cappi, fazenda_br, laura_carvalho | 88417 / ~22104 | 5/9 (55.6%) | 23177 / 2/9 (22.2%) / 1 ev. | 59980 / 5/9 (55.6%) / 2 ev. | 88347 / 5/9 (55.6%) / 5 ev. |
| **INT-01** | integridade | george_soros, adecoagro, quantum_partners_lp | 93521 / ~23380 | 3/3 (100.0%) | 21241 / 3/3 (100.0%) / 3 ev. | 59022 / 3/3 (100.0%) / 3 ev. | 93504 / 3/3 (100.0%) / 3 ev. |
| **INT-02** | integridade | luiz_carlos_trabuco_cappi, andre_esteves, setubal | 93784 / ~23446 | 4/4 (100.0%) | 23175 / 3/4 (75.0%) / 3 ev. | 59595 / 4/4 (100.0%) / 3 ev. | 93778 / 4/4 (100.0%) / 4 ev. |

## Diagnóstico detalhado por caso e por elo

### CM-01 — Cabeça Moraes — nomes explícitos (Mendonça, Esteves, Trabuco)
- **Vídeo / Cenário:** `cabeca-moraes` / `nomes_explicitos`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[luiz_carlos_trabuco_cappi, andre_esteves, andre_mendonca]`, v_has_ids=`true`, chamadas_sql=8, ausentes=`[STF]`
- **Casos no S2:** 2 (2 completos) | **Bruto:** 91119 chars (~22780 tok)
- **Variantes S3:** `basico`: 23431 chars (~5858 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=9) | `avancado`: 59983 chars (~14996 tok, etapa=`passo_1_strip_evidencias_perifericas`, casos=2/2 comp., ev=16) | `roteiro`: 91113 chars (~22778 tok, etapa=`passo_0_inteiro_sem_corte`, casos=2/2 comp., ev=95)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `RL36` | OK | OK+EV | OK+EV | OK+EV | OK |
| `BR26_B01` | OK | OK+EV | OK+EV | OK+EV | OK |
| `RL01` | OK | OK+EV | OK+EV | OK+EV | OK |

### CM-02 — Cabeça Moraes — notícia sem IDs (PF→STF, Master, Mendonça, banqueiros)
- **Vídeo / Cenário:** `cabeca-moraes` / `noticia`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[luiz_carlos_trabuco_cappi, fazenda_br, dpf_br]`, v_has_ids=`true`, chamadas_sql=8, ausentes=`[STF, Banco Master, Brasília]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 81118 chars (~20280 tok)
- **Variantes S3:** `basico`: 23627 chars (~5907 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=2) | `avancado`: 59936 chars (~14984 tok, etapa=`passo_1_strip_evidencias_perifericas`, casos=0/0 comp., ev=24) | `roteiro`: 80954 chars (~20239 tok, etapa=`passo_0_inteiro_sem_corte`, casos=0/0 comp., ev=77)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `RL36` | PERDIDO | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_desconectado — Endpoint (andre_mendonca/stf) foi achado em busca auxiliar, mas eliminado pelo corte CHAT_ENTITY_MAX=3 (raízes finais: luiz_carlos_trabuco_cappi,fazenda_br,dpf_br); a partir dessas raízes, o elo não é alcançável por arestas no grafo. |
| `BR26_B01` | PERDIDO | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_fora_2_saltos — Endpoint mais próximo (btg_pactual) está a 5 saltos das raízes (luiz_carlos_trabuco_cappi,fazenda_br,dpf_br); a relação exigiria 6 saltos (limite SQL = 2 saltos). Além disso, um endpoint foi encontrado em busca auxiliar e descartado por CHAT_ENTITY_MAX=3. |
| `RL01` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `RL11` | OK | OK+EV | OK+EV | OK+EV | OK |

### MS-01 — Moraes Soros — nomes explícitos (cadeia Fraga–SFM–OSF–Abramovay)
- **Vídeo / Cenário:** `moraes-soros` / `nomes_explicitos`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[osf, sfm, pedro_abramovay]`, v_has_ids=`false`, chamadas_sql=5, ausentes=`[]`
- **Casos no S2:** 2 (2 completos) | **Bruto:** 102443 chars (~25611 tok)
- **Variantes S3:** `basico`: 21879 chars (~5470 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=15) | `avancado`: 59085 chars (~14771 tok, etapa=`passo_2_poda_periferica`, casos=2/2 comp., ev=23) | `roteiro`: 102413 chars (~25603 tok, etapa=`passo_0_inteiro_sem_corte`, casos=2/2 comp., ev=105)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `SB07` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB08` | OK | OK+EV | OK (sem ev) | OK+EV | avancado-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `SOE04` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE08` | OK | OK+EV | OK+EV | OK+EV | OK |

### MS-02 — Moraes Soros — texto livre sem nomear SFM nem OSF
- **Vídeo / Cenário:** `moraes-soros` / `texto_livre`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[pedro_abramovay, arminio_fraga, bcb]`, v_has_ids=`false`, chamadas_sql=5, ausentes=`[]`
- **Casos no S2:** 1 (1 completos) | **Bruto:** 94197 chars (~23549 tok)
- **Variantes S3:** `basico`: 20661 chars (~5165 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=11) | `avancado`: 59965 chars (~14991 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=35) | `roteiro`: 94165 chars (~23541 tok, etapa=`passo_0_inteiro_sem_corte`, casos=1/1 comp., ev=86)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `SB07` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB08` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE04` | OK | PERDIDO | PERDIDO | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) ; avancado: passo_2_poda_periferica(fora_cadeia_protegida) |
| `SOE08` | OK | OK+EV | OK+EV | OK+EV | OK |

### MS-03 — Moraes Soros — notícia sem IDs (manifesto de Fraga + pressão de Abramovay)
- **Vídeo / Cenário:** `moraes-soros` / `noticia`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[george_soros, pedro_abramovay, arminio_fraga]`, v_has_ids=`true`, chamadas_sql=8, ausentes=`[Banco Master, Judiciário]`
- **Casos no S2:** 1 (1 completos) | **Bruto:** 87864 chars (~21966 tok)
- **Variantes S3:** `basico`: 23793 chars (~5948 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=16) | `avancado`: 59911 chars (~14978 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=33) | `roteiro`: 87858 chars (~21965 tok, etapa=`passo_0_inteiro_sem_corte`, casos=1/1 comp., ev=70)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `SB07` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB08` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE04` | OK | PERDIDO | SEM FONTE | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) ; avancado: passo_2_poda_periferica(fora_cadeia_protegida) |
| `SOE08` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SOE02` | OK | PERDIDO | SEM FONTE | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) ; avancado: passo_2_poda_periferica(fora_cadeia_protegida) |
| `SOE03` | OK | PERDIDO | OK+EV | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) |

### ST-01 — Soros Terras — nomes explícitos (Laura Carvalho, OSF, Pampas Humedas, Quantum Partners, Adecoagro)
- **Vídeo / Cenário:** `soros-terras` / `nomes_explicitos`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[osf, laura_carvalho, pampas_humedas]`, v_has_ids=`true`, chamadas_sql=7, ausentes=`[]`
- **Casos no S2:** 1 (1 completos) | **Bruto:** 95990 chars (~23998 tok)
- **Variantes S3:** `basico`: 22174 chars (~5544 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=11) | `avancado`: 59607 chars (~14902 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=27) | `roteiro`: 95528 chars (~23882 tok, etapa=`passo_0_inteiro_sem_corte`, casos=1/1 comp., ev=78)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `T17-E001` | OK | OK+EV | OK+EV | OK+EV | OK |
| `T17-E002` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB01` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB02` | OK | OK+EV | OK (sem ev) | OK+EV | avancado-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `SB03` | OK | OK+EV | OK (sem ev) | OK+EV | avancado-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `SB04` | OK | OK+EV | OK (sem ev) | OK+EV | avancado-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |

### ST-02 — Soros Terras — texto livre sem nomear Pampas Humedas, Quantum Partners nem OSF
- **Vídeo / Cenário:** `soros-terras` / `texto_livre`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[george_soros, laura_carvalho, adecoagro]`, v_has_ids=`false`, chamadas_sql=8, ausentes=`[]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 89407 chars (~22352 tok)
- **Variantes S3:** `basico`: 21472 chars (~5368 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=9) | `avancado`: 59939 chars (~14985 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=26) | `roteiro`: 89264 chars (~22316 tok, etapa=`passo_0_inteiro_sem_corte`, casos=0/0 comp., ev=62)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `T17-E001` | OK | OK+EV | OK+EV | OK+EV | OK |
| `T17-E002` | OK | SEM FONTE | OK+EV | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) |
| `SB01` | OK | PERDIDO | OK (sem ev) | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) ; avancado-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `SB02` | OK | SEM FONTE | OK+EV | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) |
| `SB03` | OK | SEM FONTE | OK+EV | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) |
| `SB04` | OK | SEM FONTE | OK+EV | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) |

### ST-03 — Soros Terras — notícia sem IDs (Trabuco na Fazenda, tributação do agro, Laura Carvalho e Adecoagro)
- **Vídeo / Cenário:** `soros-terras` / `noticia`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[luiz_carlos_trabuco_cappi, fazenda_br, laura_carvalho]`, v_has_ids=`true`, chamadas_sql=7, ausentes=`[]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 88417 chars (~22104 tok)
- **Variantes S3:** `basico`: 23177 chars (~5794 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=2) | `avancado`: 59980 chars (~14995 tok, etapa=`passo_1_strip_evidencias_perifericas`, casos=0/0 comp., ev=10) | `roteiro`: 88347 chars (~22087 tok, etapa=`passo_0_inteiro_sem_corte`, casos=0/0 comp., ev=78)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `RL01` | OK | OK (sem ev) | OK+EV | OK+EV | basico-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `RL11` | OK | OK+EV | OK+EV | OK+EV | OK |
| `T17-E001` | OK | SEM FONTE | OK (sem ev) | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) ; avancado-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `T17-E002` | OK | PERDIDO | OK (sem ev) | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) ; avancado-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `T17-E004` | OK | SEM FONTE | OK (sem ev) | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) ; avancado-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |
| `SB01` | PERDIDO | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_desconectado — Endpoint (pampas_humedas/adecoagro) foi achado em busca auxiliar, mas eliminado pelo corte CHAT_ENTITY_MAX=3 (raízes finais: luiz_carlos_trabuco_cappi,fazenda_br,laura_carvalho); a partir dessas raízes, o elo não é alcançável por arestas no grafo. |
| `SB02` | PERDIDO | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_desconectado — Endpoint (quantum_partners_lp/adecoagro) foi achado em busca auxiliar, mas eliminado pelo corte CHAT_ENTITY_MAX=3 (raízes finais: luiz_carlos_trabuco_cappi,fazenda_br,laura_carvalho); a partir dessas raízes, o elo não é alcançável por arestas no grafo. |
| `SB03` | PERDIDO | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_desconectado — Endpoint (quantum_partners_lp/adecoagro) foi achado em busca auxiliar, mas eliminado pelo corte CHAT_ENTITY_MAX=3 (raízes finais: luiz_carlos_trabuco_cappi,fazenda_br,laura_carvalho); a partir dessas raízes, o elo não é alcançável por arestas no grafo. |
| `SB04` | PERDIDO | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_desconectado — Endpoint (quantum_partners_lp/adecoagro) foi achado em busca auxiliar, mas eliminado pelo corte CHAT_ENTITY_MAX=3 (raízes finais: luiz_carlos_trabuco_cappi,fazenda_br,laura_carvalho); a partir dessas raízes, o elo não é alcançável por arestas no grafo. |

### INT-01 — Integridade — participação histórica apresentada como posição acionária atual (SB02–SB04 + SB-F05)
- **Vídeo / Cenário:** `soros-terras` / `integridade`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[george_soros, adecoagro, quantum_partners_lp]`, v_has_ids=`true`, chamadas_sql=8, ausentes=`[SEC]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 93521 chars (~23380 tok)
- **Variantes S3:** `basico`: 21241 chars (~5310 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=11) | `avancado`: 59022 chars (~14756 tok, etapa=`passo_2_poda_periferica`, casos=0/0 comp., ev=31) | `roteiro`: 93504 chars (~23376 tok, etapa=`passo_0_inteiro_sem_corte`, casos=0/0 comp., ev=67)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `SB02` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB03` | OK | OK+EV | OK+EV | OK+EV | OK |
| `SB04` | OK | OK+EV | OK+EV | OK+EV | OK |

### INT-02 — Integridade — jantar organizado por Lula vs reunião exclusiva de Esteves e posse vs anúncio de Trabuco
- **Vídeo / Cenário:** `cabeca-moraes` / `integridade`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[luiz_carlos_trabuco_cappi, andre_esteves, setubal]`, v_has_ids=`false`, chamadas_sql=8, ausentes=`[]`
- **Casos no S2:** 2 (2 completos) | **Bruto:** 93784 chars (~23446 tok)
- **Variantes S3:** `basico`: 23175 chars (~5794 tok, etapa=`passo_2_poda_periferica`, casos=1/1 comp., ev=10) | `avancado`: 59595 chars (~14899 tok, etapa=`passo_1_strip_evidencias_perifericas`, casos=2/2 comp., ev=10) | `roteiro`: 93778 chars (~23445 tok, etapa=`passo_0_inteiro_sem_corte`, casos=2/2 comp., ev=99)

| Elo | S2 (SQL) | S3 `basico` | S3 `avancado` | S3 `roteiro` | Diagnóstico / Causa |
|---|---| --- | --- | --- |---|
| `BR26_B01` | OK | OK+EV | OK+EV | OK+EV | OK |
| `RL01` | OK | OK+EV | OK+EV | OK+EV | OK |
| `RL11` | OK | OK+EV | OK+EV | OK+EV | OK |
| `E169` | OK | SEM FONTE | OK (sem ev) | OK+EV | basico: passo_2_poda_periferica(fora_cadeia_protegida) ; avancado-ev: passo_1_strip_evidencias_perifericas(fora_cadeia_protegida) |

