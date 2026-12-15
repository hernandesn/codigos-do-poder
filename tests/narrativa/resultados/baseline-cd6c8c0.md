# Benchmark de Recall Narrativo — Corte antigo (cd6c8c0)

- **Executado em:** 2026-12-14T19:54:47.621Z (4009 ms)
- **Golden:** `golden-1.0` (10 casos, 49 ocorrências de elos esperados)
- **Retriever SQL:** `public.chat_context(entity_ids, query, 60, 40)` | **Migration 016 aplicada:** `false`
- **Core:** `<git:cd6c8c0>/supabase/functions/_shared` (`legado`) | **Variantes medidas:** `legado_16k` (16000 chars), `legado_8k` (8000 chars)
- **SQL de carga:** `../data/006_sync_publicado.sql`
- **Associações de casos derivadas:** `true` (`investigation_case_entities=49`, `investigation_case_relationships=728` — investigation_cases.map_entity_id e relationships.case_id do SQL de carga publicado (espelho de supabase/tests/run_016_pglite.mjs))
- **Contagens PGlite:** sources=997, entities=1833, investigation_cases=49, relationships=2744, evidence=4269

## Resumo de Recall por Estágio e Variante

| Estágio / Variante | Teto (chars) | Elos íntegros (rel+fonte) | Com evidência (trecho/loc) | Apenas relação | Esperados | Recall íntegro | Recall c/ evidência | Casos (completos) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Estágio 2 — Seleção SQL (`public.chat_context`) | bruto | 32 | 32 | 32 | 49 | **65.3%** | **65.3%** | 8 (0) |
| Estágio 3 — `legado_16k` | 16000 | 21 | 0 | 27 | 49 | **42.9%** | **0.0%** | 2 (0) |
| Estágio 3 — `legado_8k` | 8000 | 17 | 0 | 23 | 49 | **34.7%** | **0.0%** | 0 (0) |

## Tabela consolidada dos 12 elos obrigatórios (+ SOE04 e fonte SB-F05)

| Elo / Fonte | Casos | Estágio 2 (SQL) | `legado_16k` (ínt. / c/ ev.) | `legado_8k` (ínt. / c/ ev.) | Causas principais |
|---|---:|---:| ---: | ---: |---|
| `RL36` | 2 | 1/2 | 0/2 (0 ev.) | 0/2 (0 ev.) | legado_16k(CM-01):shrinkContextLists_nivel_3(12/15/8/1); legado_8k(CM-01):shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160); S2(CM-02):nao_alcancavel_por_arestas |
| `BR26_B01` | 3 | 2/3 | 2/3 (0 ev.) | 2/3 (0 ev.) | legado_16k-ev(CM-01):stripFonteEvidencias; legado_8k-ev(CM-01):stripFonteEvidencias; S2(CM-02):endpoint_fora_de_2_saltos; legado_16k-ev(INT-02):stripFonteEvidencias; legado_8k-ev(INT-02):stripFonteEvidencias |
| `RL01` | 4 | 3/4 | 3/4 (0 ev.) | 2/4 (0 ev.) | legado_16k-ev(CM-01):stripFonteEvidencias; legado_8k-ev(CM-01):stripFonteEvidencias; legado_16k-ev(CM-02):stripFonteEvidencias; legado_8k-ev(CM-02):stripFonteEvidencias; legado_16k-ev(ST-03):stripFonteEvidencias; legado_8k(ST-03):shrinkContextLists_nivel_6(0/0/0/0)+shortenContextText(80); S2(INT-02):endpoint_cortado_limite_3_raizes_e_fora_2_saltos |
| `SB07` | 3 | 2/3 | 2/3 (0 ev.) | 2/3 (0 ev.) | legado_16k-ev(MS-01):stripFonteEvidencias; legado_8k-ev(MS-01):stripFonteEvidencias; legado_16k-ev(MS-02):stripFonteEvidencias; legado_8k-ev(MS-02):stripFonteEvidencias; S2(MS-03):descartado_por_falso_positivo_pauta_expandPautaContext |
| `SB08` | 3 | 2/3 | 2/3 (0 ev.) | 1/3 (0 ev.) | legado_16k-ev(MS-01):stripFonteEvidencias; legado_8k(MS-01):shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160); legado_16k-ev(MS-02):stripFonteEvidencias; legado_8k-ev(MS-02):stripFonteEvidencias; S2(MS-03):endpoint_cortado_limite_3_raizes_e_fora_2_saltos |
| `SOE08` | 3 | 2/3 | 2/3 (0 ev.) | 1/3 (0 ev.) | legado_16k-ev(MS-01):stripFonteEvidencias; legado_8k(MS-01):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_16k-ev(MS-02):stripFonteEvidencias; legado_8k-ev(MS-02):stripFonteEvidencias; S2(MS-03):descartado_por_falso_positivo_pauta_expandPautaContext |
| `T17-E001` | 3 | 2/3 | 2/3 (0 ev.) | 2/3 (0 ev.) | legado_16k-ev(ST-01):stripFonteEvidencias; legado_8k-ev(ST-01):stripFonteEvidencias; legado_16k-ev(ST-02):stripFonteEvidencias; legado_8k-ev(ST-02):stripFonteEvidencias; S2(ST-03):endpoint_cortado_limite_3_raizes_e_fora_2_saltos |
| `T17-E002` | 3 | 2/3 | 1/3 (0 ev.) | 1/3 (0 ev.) | legado_16k-ev(ST-01):stripFonteEvidencias; legado_8k-ev(ST-01):stripFonteEvidencias; legado_16k(ST-02):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_8k(ST-02):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); S2(ST-03):endpoint_cortado_limite_3_raizes_e_fora_2_saltos |
| `SB01` | 3 | 2/3 | 0/3 (0 ev.) | 0/3 (0 ev.) | legado_16k(ST-01):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_8k(ST-01):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_16k(ST-02):shrinkContextLists_nivel_2(20/25/12/2); legado_8k(ST-02):shrinkContextLists_nivel_2(20/25/12/2); S2(ST-03):nao_alcancavel_por_arestas |
| `SB02` | 4 | 3/4 | 1/4 (0 ev.) | 1/4 (0 ev.) | legado_16k(ST-01):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_8k(ST-01):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_16k(ST-02):shrinkContextLists_nivel_3(12/15/8/1); legado_8k(ST-02):shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160); S2(ST-03):nao_alcancavel_por_arestas; legado_16k-ev(INT-01):stripFonteEvidencias; legado_8k-ev(INT-01):stripFonteEvidencias |
| `SB03` | 4 | 3/4 | 1/4 (0 ev.) | 1/4 (0 ev.) | legado_16k(ST-01):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_8k(ST-01):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_16k(ST-02):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_8k(ST-02):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); S2(ST-03):nao_alcancavel_por_arestas; legado_16k-ev(INT-01):stripFonteEvidencias; legado_8k-ev(INT-01):stripFonteEvidencias |
| `SB04` | 4 | 3/4 | 1/4 (0 ev.) | 1/4 (0 ev.) | legado_16k(ST-01):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_8k(ST-01):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_16k(ST-02):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_8k(ST-02):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); S2(ST-03):nao_alcancavel_por_arestas; legado_16k-ev(INT-01):stripFonteEvidencias; legado_8k-ev(INT-01):stripFonteEvidencias |
| `SOE04` | 3 | 2/3 | 1/3 (0 ev.) | 1/3 (0 ev.) | legado_16k-ev(MS-01):stripFonteEvidencias; legado_8k-ev(MS-01):stripFonteEvidencias; legado_16k(MS-02):shrinkContextLists_nivel_1(30/40/20/3); legado_8k(MS-02):shrinkContextLists_nivel_1(30/40/20/3); S2(MS-03):descartado_por_falso_positivo_pauta_expandPautaContext |
| `SB-F05` *(fonte 2017)* | 4 | 3/4 | 1/4 (0 ev.) | 1/4 (0 ev.) | legado_16k(ST-01):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_8k(ST-01):shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300); legado_16k(ST-02):shrinkContextLists_nivel_2(20/25/12/2); legado_8k(ST-02):shrinkContextLists_nivel_2(20/25/12/2); S2(ST-03):relacao_nao_selecionada_ou_fora_2_saltos |

## Resumo por caso (tamanhos e recall)

| Caso | Cenário | Raízes finais | Bruto (chars / ~tok) | Recall S2 | `legado_16k` (chars / recall / ev.) | `legado_8k` (chars / recall / ev.) |
|---|---|---|---:|---:| ---: | ---: |
| **CM-01** | nomes_explicitos | luiz_carlos_trabuco_cappi, andre_esteves, andre_mendonca | 87523 / ~21881 | 3/3 (100.0%) | 10956 / 2/3 (66.7%) / 0 ev. | 7781 / 2/3 (66.7%) / 0 ev. |
| **CM-02** | noticia | fazenda_br, dpf_br | 77641 / ~19410 | 2/4 (50.0%) | 15972 / 2/4 (50.0%) / 0 ev. | 7486 / 2/4 (50.0%) / 0 ev. |
| **MS-01** | nomes_explicitos | osf, sfm, pedro_abramovay | 99231 / ~24808 | 4/4 (100.0%) | 15439 / 4/4 (100.0%) / 0 ev. | 6517 / 2/4 (50.0%) / 0 ev. |
| **MS-02** | texto_livre | pedro_abramovay, arminio_fraga, bcb | 92843 / ~23211 | 4/4 (100.0%) | 10227 / 3/4 (75.0%) / 0 ev. | 6637 / 3/4 (75.0%) / 0 ev. |
| **MS-03** | noticia | george_soros, osf, pedro_abramovay | 21305 / ~5326 | 0/6 (0.0%) | 9696 / 0/6 (0.0%) / 0 ev. | 7331 / 0/6 (0.0%) / 0 ev. |
| **ST-01** | nomes_explicitos | osf, laura_carvalho, pampas_humedas | 94668 / ~23667 | 6/6 (100.0%) | 11551 / 2/6 (33.3%) / 0 ev. | 7743 / 2/6 (33.3%) / 0 ev. |
| **ST-02** | texto_livre | george_soros, laura_carvalho, adecoagro | 89429 / ~22357 | 6/6 (100.0%) | 13477 / 1/6 (16.7%) / 0 ev. | 2617 / 1/6 (16.7%) / 0 ev. |
| **ST-03** | noticia | luiz_carlos_trabuco_cappi, fazenda_br, fundacao_bradesco | 76669 / ~19167 | 2/9 (22.2%) | 15846 / 2/9 (22.2%) / 0 ev. | 3326 / 1/9 (11.1%) / 0 ev. |
| **INT-01** | integridade | george_soros, adecoagro, quantum_partners_lp | 93521 / ~23380 | 3/3 (100.0%) | 11739 / 3/3 (100.0%) / 0 ev. | 7341 / 3/3 (100.0%) / 0 ev. |
| **INT-02** | integridade | andre_esteves, setubal, donald_trump | 98880 / ~24720 | 2/4 (50.0%) | 15476 / 2/4 (50.0%) / 0 ev. | 6892 / 1/4 (25.0%) / 0 ev. |

## Diagnóstico detalhado por caso e por elo

### CM-01 — Cabeça Moraes — nomes explícitos (Mendonça, Esteves, Trabuco)
- **Vídeo / Cenário:** `cabeca-moraes` / `nomes_explicitos`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[luiz_carlos_trabuco_cappi, andre_esteves, andre_mendonca]`, v_has_ids=`true`, chamadas_sql=8, ausentes=`[STF]`
- **Casos no S2:** 2 (0 completos) | **Bruto:** 87523 chars (~21881 tok)
- **Variantes S3:** `legado_16k`: 10956 chars (~2739 tok, etapa=`shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300)`, casos=0/0 comp., ev=0) | `legado_8k`: 7781 chars (~1945 tok, etapa=`shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160)`, casos=0/0 comp., ev=0)

| Elo | S2 (SQL) | S3 `legado_16k` | S3 `legado_8k` | Diagnóstico / Causa |
|---|---| --- | --- |---|
| `RL36` | OK | SEM FONTE | PERDIDO | legado_16k: shrinkContextLists_nivel_3(12/15/8/1) ; legado_8k: shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160) |
| `BR26_B01` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `RL01` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |

### CM-02 — Cabeça Moraes — notícia sem IDs (PF→STF, Master, Mendonça, banqueiros)
- **Vídeo / Cenário:** `cabeca-moraes` / `noticia`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[fazenda_br, dpf_br]`, v_has_ids=`true`, chamadas_sql=8, ausentes=`[STF, Banco Master]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 77641 chars (~19410 tok)
- **Variantes S3:** `legado_16k`: 15972 chars (~3993 tok, etapa=`shrinkContextLists_nivel_3(12/15/8/1)`, casos=0/0 comp., ev=0) | `legado_8k`: 7486 chars (~1872 tok, etapa=`shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160)`, casos=0/0 comp., ev=0)

| Elo | S2 (SQL) | S3 `legado_16k` | S3 `legado_8k` | Diagnóstico / Causa |
|---|---| --- | --- |---|
| `RL36` | PERDIDO | PERDIDO | PERDIDO | S2: nao_alcancavel_por_arestas — Sem caminho de arestas no grafo inteiro entre as raízes selecionadas (fazenda_br,dpf_br) e os endpoints do elo (andre_mendonca -> stf). |
| `BR26_B01` | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_fora_de_2_saltos — Endpoint mais próximo (btg_pactual) está a 5 saltos das raízes (fazenda_br,dpf_br); a relação exigiria 6 saltos (limite SQL = 2 saltos). |
| `RL01` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `RL11` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |

### MS-01 — Moraes Soros — nomes explícitos (cadeia Fraga–SFM–OSF–Abramovay)
- **Vídeo / Cenário:** `moraes-soros` / `nomes_explicitos`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[osf, sfm, pedro_abramovay]`, v_has_ids=`false`, chamadas_sql=5, ausentes=`[]`
- **Casos no S2:** 2 (0 completos) | **Bruto:** 99231 chars (~24808 tok)
- **Variantes S3:** `legado_16k`: 15439 chars (~3860 tok, etapa=`shrinkContextLists_nivel_3(12/15/8/1)`, casos=1/0 comp., ev=0) | `legado_8k`: 6517 chars (~1629 tok, etapa=`shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160)`, casos=0/0 comp., ev=0)

| Elo | S2 (SQL) | S3 `legado_16k` | S3 `legado_8k` | Diagnóstico / Causa |
|---|---| --- | --- |---|
| `SB07` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `SB08` | OK | OK (sem ev) | SEM FONTE | legado_16k-ev: stripFonteEvidencias ; legado_8k: shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160) |
| `SOE04` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `SOE08` | OK | OK (sem ev) | SEM FONTE | legado_16k-ev: stripFonteEvidencias ; legado_8k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) |

### MS-02 — Moraes Soros — texto livre sem nomear SFM nem OSF
- **Vídeo / Cenário:** `moraes-soros` / `texto_livre`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[pedro_abramovay, arminio_fraga, bcb]`, v_has_ids=`false`, chamadas_sql=2, ausentes=`[]`
- **Casos no S2:** 1 (0 completos) | **Bruto:** 92843 chars (~23211 tok)
- **Variantes S3:** `legado_16k`: 10227 chars (~2557 tok, etapa=`shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300)`, casos=0/0 comp., ev=0) | `legado_8k`: 6637 chars (~1659 tok, etapa=`shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160)`, casos=0/0 comp., ev=0)

| Elo | S2 (SQL) | S3 `legado_16k` | S3 `legado_8k` | Diagnóstico / Causa |
|---|---| --- | --- |---|
| `SB07` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `SB08` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `SOE04` | OK | PERDIDO | PERDIDO | legado_16k: shrinkContextLists_nivel_1(30/40/20/3) ; legado_8k: shrinkContextLists_nivel_1(30/40/20/3) |
| `SOE08` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |

### MS-03 — Moraes Soros — notícia sem IDs (manifesto de Fraga + pressão de Abramovay)
- **Vídeo / Cenário:** `moraes-soros` / `noticia`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[george_soros, osf, pedro_abramovay]`, v_has_ids=`false`, chamadas_sql=7, ausentes=`[Banco Master, Judiciário]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 21305 chars (~5326 tok)
- **Variantes S3:** `legado_16k`: 9696 chars (~2424 tok, etapa=`stripFonteEvidencias_sem_corte`, casos=0/0 comp., ev=0) | `legado_8k`: 7331 chars (~1833 tok, etapa=`shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300)`, casos=0/0 comp., ev=0)

| Elo | S2 (SQL) | S3 `legado_16k` | S3 `legado_8k` | Diagnóstico / Causa |
|---|---| --- | --- |---|
| `SB07` | PERDIDO | PERDIDO | PERDIDO | S2: descartado_por_falso_positivo_pauta_expandPautaContext — SQL chat_context selecionou o elo (grau=2, rn=54 <= 60, presente_na_chamada_sql=true), mas isPautaRequest() disparou falso positivo na pergunta e expandPautaContext() substituiu o recorte. |
| `SB08` | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_fora_2_saltos — Endpoint mais próximo (arminio_fraga) está a 2 saltos das raízes (george_soros,osf,pedro_abramovay); a relação exigiria 3 saltos (limite SQL = 2 saltos). Além disso, um endpoint foi encontrado em busca auxiliar e descartado por CHAT_ENTITY_MAX=3. |
| `SOE04` | PERDIDO | PERDIDO | PERDIDO | S2: descartado_por_falso_positivo_pauta_expandPautaContext — SQL chat_context selecionou o elo (grau=1, rn=7 <= 60, presente_na_chamada_sql=true), mas isPautaRequest() disparou falso positivo na pergunta e expandPautaContext() substituiu o recorte. |
| `SOE08` | PERDIDO | PERDIDO | PERDIDO | S2: descartado_por_falso_positivo_pauta_expandPautaContext — SQL chat_context selecionou o elo (grau=1, rn=4 <= 60, presente_na_chamada_sql=true), mas isPautaRequest() disparou falso positivo na pergunta e expandPautaContext() substituiu o recorte. |
| `SOE02` | PERDIDO | PERDIDO | PERDIDO | S2: descartado_por_falso_positivo_pauta_expandPautaContext — SQL chat_context selecionou o elo (grau=1, rn=2 <= 60, presente_na_chamada_sql=true), mas isPautaRequest() disparou falso positivo na pergunta e expandPautaContext() substituiu o recorte. |
| `SOE03` | PERDIDO | PERDIDO | PERDIDO | S2: descartado_por_falso_positivo_pauta_expandPautaContext — SQL chat_context selecionou o elo (grau=1, rn=3 <= 60, presente_na_chamada_sql=true), mas isPautaRequest() disparou falso positivo na pergunta e expandPautaContext() substituiu o recorte. |

### ST-01 — Soros Terras — nomes explícitos (Laura Carvalho, OSF, Pampas Humedas, Quantum Partners, Adecoagro)
- **Vídeo / Cenário:** `soros-terras` / `nomes_explicitos`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[osf, laura_carvalho, pampas_humedas]`, v_has_ids=`true`, chamadas_sql=7, ausentes=`[]`
- **Casos no S2:** 1 (0 completos) | **Bruto:** 94668 chars (~23667 tok)
- **Variantes S3:** `legado_16k`: 11551 chars (~2888 tok, etapa=`shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300)`, casos=0/0 comp., ev=0) | `legado_8k`: 7743 chars (~1936 tok, etapa=`shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160)`, casos=0/0 comp., ev=0)

| Elo | S2 (SQL) | S3 `legado_16k` | S3 `legado_8k` | Diagnóstico / Causa |
|---|---| --- | --- |---|
| `T17-E001` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `T17-E002` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `SB01` | OK | SEM FONTE | SEM FONTE | legado_16k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) ; legado_8k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) |
| `SB02` | OK | SEM FONTE | SEM FONTE | legado_16k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) ; legado_8k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) |
| `SB03` | OK | SEM FONTE | SEM FONTE | legado_16k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) ; legado_8k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) |
| `SB04` | OK | SEM FONTE | SEM FONTE | legado_16k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) ; legado_8k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) |

### ST-02 — Soros Terras — texto livre sem nomear Pampas Humedas, Quantum Partners nem OSF
- **Vídeo / Cenário:** `soros-terras` / `texto_livre`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[george_soros, laura_carvalho, adecoagro]`, v_has_ids=`false`, chamadas_sql=8, ausentes=`[]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 89429 chars (~22357 tok)
- **Variantes S3:** `legado_16k`: 13477 chars (~3369 tok, etapa=`shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300)`, casos=0/0 comp., ev=0) | `legado_8k`: 2617 chars (~654 tok, etapa=`fallback_esqueleto`, casos=0/0 comp., ev=0)

| Elo | S2 (SQL) | S3 `legado_16k` | S3 `legado_8k` | Diagnóstico / Causa |
|---|---| --- | --- |---|
| `T17-E001` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `T17-E002` | OK | PERDIDO | PERDIDO | legado_16k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) ; legado_8k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) |
| `SB01` | OK | PERDIDO | PERDIDO | legado_16k: shrinkContextLists_nivel_2(20/25/12/2) ; legado_8k: shrinkContextLists_nivel_2(20/25/12/2) |
| `SB02` | OK | SEM FONTE | PERDIDO | legado_16k: shrinkContextLists_nivel_3(12/15/8/1) ; legado_8k: shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160) |
| `SB03` | OK | PERDIDO | PERDIDO | legado_16k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) ; legado_8k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) |
| `SB04` | OK | PERDIDO | PERDIDO | legado_16k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) ; legado_8k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) |

### ST-03 — Soros Terras — notícia sem IDs (Trabuco na Fazenda, tributação do agro, Laura Carvalho e Adecoagro)
- **Vídeo / Cenário:** `soros-terras` / `noticia`
- **Estágio 1:** prepared_ok=`true`, origem=`texto`, raízes=`[luiz_carlos_trabuco_cappi, fazenda_br, fundacao_bradesco]`, v_has_ids=`false`, chamadas_sql=8, ausentes=`[]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 76669 chars (~19167 tok)
- **Variantes S3:** `legado_16k`: 15846 chars (~3962 tok, etapa=`shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300)`, casos=0/0 comp., ev=0) | `legado_8k`: 3326 chars (~832 tok, etapa=`fallback_esqueleto`, casos=0/0 comp., ev=0)

| Elo | S2 (SQL) | S3 `legado_16k` | S3 `legado_8k` | Diagnóstico / Causa |
|---|---| --- | --- |---|
| `RL01` | OK | OK (sem ev) | PERDIDO | legado_16k-ev: stripFonteEvidencias ; legado_8k: shrinkContextLists_nivel_6(0/0/0/0)+shortenContextText(80) |
| `RL11` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `T17-E001` | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_fora_2_saltos — Endpoint mais próximo (laura_carvalho) está a 3 saltos das raízes (luiz_carlos_trabuco_cappi,fazenda_br,fundacao_bradesco); a relação exigiria 4 saltos (limite SQL = 2 saltos). Além disso, um endpoint foi encontrado em busca auxiliar e descartado por CHAT_ENTITY_MAX=3. |
| `T17-E002` | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_fora_2_saltos — Endpoint mais próximo (laura_carvalho) está a 3 saltos das raízes (luiz_carlos_trabuco_cappi,fazenda_br,fundacao_bradesco); a relação exigiria 4 saltos (limite SQL = 2 saltos). Além disso, um endpoint foi encontrado em busca auxiliar e descartado por CHAT_ENTITY_MAX=3. |
| `T17-E004` | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_fora_2_saltos — Endpoint mais próximo (laura_carvalho) está a 3 saltos das raízes (luiz_carlos_trabuco_cappi,fazenda_br,fundacao_bradesco); a relação exigiria 4 saltos (limite SQL = 2 saltos). Além disso, um endpoint foi encontrado em busca auxiliar e descartado por CHAT_ENTITY_MAX=3. |
| `SB01` | PERDIDO | PERDIDO | PERDIDO | S2: nao_alcancavel_por_arestas — Sem caminho de arestas no grafo inteiro entre as raízes selecionadas (luiz_carlos_trabuco_cappi,fazenda_br,fundacao_bradesco) e os endpoints do elo (pampas_humedas -> adecoagro). |
| `SB02` | PERDIDO | PERDIDO | PERDIDO | S2: nao_alcancavel_por_arestas — Sem caminho de arestas no grafo inteiro entre as raízes selecionadas (luiz_carlos_trabuco_cappi,fazenda_br,fundacao_bradesco) e os endpoints do elo (quantum_partners_lp -> adecoagro). |
| `SB03` | PERDIDO | PERDIDO | PERDIDO | S2: nao_alcancavel_por_arestas — Sem caminho de arestas no grafo inteiro entre as raízes selecionadas (luiz_carlos_trabuco_cappi,fazenda_br,fundacao_bradesco) e os endpoints do elo (quantum_partners_lp -> adecoagro). |
| `SB04` | PERDIDO | PERDIDO | PERDIDO | S2: nao_alcancavel_por_arestas — Sem caminho de arestas no grafo inteiro entre as raízes selecionadas (luiz_carlos_trabuco_cappi,fazenda_br,fundacao_bradesco) e os endpoints do elo (quantum_partners_lp -> adecoagro). |

### INT-01 — Integridade — participação histórica apresentada como posição acionária atual (SB02–SB04 + SB-F05)
- **Vídeo / Cenário:** `soros-terras` / `integridade`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[george_soros, adecoagro, quantum_partners_lp]`, v_has_ids=`true`, chamadas_sql=8, ausentes=`[SEC]`
- **Casos no S2:** 0 (0 completos) | **Bruto:** 93521 chars (~23380 tok)
- **Variantes S3:** `legado_16k`: 11739 chars (~2935 tok, etapa=`shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300)`, casos=0/0 comp., ev=0) | `legado_8k`: 7341 chars (~1835 tok, etapa=`shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160)`, casos=0/0 comp., ev=0)

| Elo | S2 (SQL) | S3 `legado_16k` | S3 `legado_8k` | Diagnóstico / Causa |
|---|---| --- | --- |---|
| `SB02` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `SB03` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `SB04` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |

### INT-02 — Integridade — jantar organizado por Lula vs reunião exclusiva de Esteves e posse vs anúncio de Trabuco
- **Vídeo / Cenário:** `cabeca-moraes` / `integridade`
- **Estágio 1:** prepared_ok=`true`, origem=`nomes`, raízes=`[andre_esteves, setubal, donald_trump]`, v_has_ids=`true`, chamadas_sql=8, ausentes=`[]`
- **Casos no S2:** 2 (0 completos) | **Bruto:** 98880 chars (~24720 tok)
- **Variantes S3:** `legado_16k`: 15476 chars (~3869 tok, etapa=`shrinkContextLists_nivel_3(12/15/8/1)`, casos=1/0 comp., ev=0) | `legado_8k`: 6892 chars (~1723 tok, etapa=`shrinkContextLists_nivel_5(5/8/3/0)+shortenContextText(160)`, casos=0/0 comp., ev=0)

| Elo | S2 (SQL) | S3 `legado_16k` | S3 `legado_8k` | Diagnóstico / Causa |
|---|---| --- | --- |---|
| `BR26_B01` | OK | OK (sem ev) | OK (sem ev) | legado_16k-ev: stripFonteEvidencias ; legado_8k-ev: stripFonteEvidencias |
| `RL01` | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_fora_2_saltos — Endpoint mais próximo (luiz_carlos_trabuco_cappi) está a 6 saltos das raízes (andre_esteves,setubal,donald_trump); a relação exigiria 7 saltos (limite SQL = 2 saltos). Além disso, um endpoint foi encontrado em busca auxiliar e descartado por CHAT_ENTITY_MAX=3. |
| `RL11` | PERDIDO | PERDIDO | PERDIDO | S2: endpoint_cortado_limite_3_raizes_e_fora_2_saltos — Endpoint mais próximo (fazenda_br) está a 5 saltos das raízes (andre_esteves,setubal,donald_trump); a relação exigiria 6 saltos (limite SQL = 2 saltos). Além disso, um endpoint foi encontrado em busca auxiliar e descartado por CHAT_ENTITY_MAX=3. |
| `E169` | OK | OK (sem ev) | PERDIDO | legado_16k-ev: stripFonteEvidencias ; legado_8k: shrinkContextLists_nivel_4(8/10/5/0)+shortenContextText(300) |

