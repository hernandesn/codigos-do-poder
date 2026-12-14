-- 016: busca em grafo multissalto (até 4 saltos, até 6 raízes) + fichas densas
-- com dossiês completos para o chat. Migração estritamente aditiva.
-- Não altera nem substitui tabelas, funções, políticas ou grants de 001–015.

BEGIN;

-- Índice aditivo para acelerar lookup de dossiês por relationship_id em chat_fichas_densas
-- (a PK de investigation_case_relationships começa por case_id).
CREATE INDEX IF NOT EXISTS icr_relationship_idx
  ON public.investigation_case_relationships (relationship_id, case_id);

-- ============================================================================
-- Função A: public.chat_grafo_caminhos
-- ============================================================================
-- Busca bidirecional (meio-a-meio até ceil(k/2) = 2 saltos por raiz) de caminhos
-- simples (sem ciclos) entre todos os pares de raízes (até 6 raízes, até 4 saltos)
-- sobre o grafo não direcionado public.relationships, combinada com:
--   - vizinhança de 1 salto (top 15 arestas por raiz);
--   - ponte documental quando não existe caminho de arestas entre um par de raízes.
--
-- Fórmula de pontuação de aresta (edge_score):
--   conf_score = alta: 1.00 | media/média: 0.70 | baixa: 0.40 | outro: 0.50
--   epist_mult = source_linked_claim: 1.00 | identification: 0.95 | announced: 0.85
--              | inference: 0.65 | needs_review: 0.55 | hypothesis: 0.50
--              | contradicted: 0.20 | outro: 0.70
--   edge_conf  = conf_score * epist_mult
--   edge_score = round(edge_conf * 10.0 + weight * 2.0 + least(indep_cnt, 5) * 0.6, 3)
--
-- Fórmula de pontuação de caminho (pontuacao):
--   min_edge_conf        = menor edge_conf entre os elos do caminho (elo mais fraco)
--   avg_weight           = média de weight (1..5) dos elos do caminho
--   penalidade_distancia = (saltos - 1) * 3.5  (menos saltos é melhor)
--   bonus_temporal       = soma, para cada par consecutivo de elos com período conhecido,
--                          de +1.5 se os intervalos [inicio, fim] se sobrepõem,
--                          ou +0.5 se a distância entre intervalos for <= 5 anos
--   bonus_fontes         = least(fontes_independentes_distintas_do_caminho, 8) * 0.5
--   pontuacao            = round(
--                            min_edge_conf * 12.0
--                            + avg_weight * 2.5
--                            - (saltos - 1) * 3.5
--                            + bonus_temporal
--                            + bonus_fontes,
--                          3)
-- Ordenação por par: menor número de saltos primeiro, depois maior pontuação.
CREATE FUNCTION public.chat_grafo_caminhos(
  p_raizes text[],
  p_max_saltos integer DEFAULT 3,
  p_max_caminhos integer DEFAULT 40,
  p_por_par integer DEFAULT 5
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
SET statement_timeout = '3s'
AS $fn$
DECLARE
  v_max_saltos integer := least(greatest(coalesce(p_max_saltos, 3), 1), 4);
  v_max_caminhos integer := least(greatest(coalesce(p_max_caminhos, 40), 1), 80);
  v_por_par integer := least(greatest(coalesce(p_por_par, 5), 1), 8);
  v_max_entrada integer := 64;
  v_max_raizes integer := 6;
  v_viz_limit integer := 15;
  v_leque_max integer := 40;
  v_hub_grau_max integer := 150;
  v_teto_f2_por_raiz integer := 800;
  v_teto_f2 integer := 4000;
  v_teto_hop4_por_end integer := 3;
  v_ponte_por_par integer := 8;
  v_ponte_max integer := 24;
  v_result jsonb;
BEGIN
  WITH input_ids AS MATERIALIZED (
    SELECT left(btrim(coalesce(u.raw_id, '')), 200) AS clean_id,
           u.ord::integer AS ord
    FROM unnest(coalesce(p_raizes, ARRAY[]::text[])) WITH ORDINALITY AS u(raw_id, ord)
    LIMIT v_max_entrada
  ),
  raw_roots AS MATERIALIZED (
    SELECT e.entity_id, e.canonical_name, e.entity_type, min(i.ord)::integer AS ord
    FROM input_ids i
    JOIN public.entities e ON e.entity_id = i.clean_id
    WHERE i.clean_id <> ''
    GROUP BY e.entity_id, e.canonical_name, e.entity_type
  ),
  roots AS MATERIALIZED (
    SELECT entity_id, canonical_name, entity_type, ord
    FROM raw_roots
    ORDER BY ord, entity_id
    LIMIT v_max_raizes
  ),
  root_count AS (
    SELECT count(*)::integer AS n FROM roots
  ),
  -- Hubs com grau > v_hub_grau_max não são expandidos como intermediários
  -- (a menos que sejam raízes).
  high_degree_hubs AS MATERIALIZED (
    SELECT d.eid AS entity_id
    FROM (
      SELECT r.source_entity_id AS eid FROM public.relationships r
      UNION ALL
      SELECT r.target_entity_id AS eid FROM public.relationships r
    ) d
    GROUP BY d.eid
    HAVING count(*) > v_hub_grau_max
  ),
  -- Arestas incidentes nas raízes (1 salto), explorando índices de source e target (sem auto-laços).
  f1_incident AS MATERIALIZED (
    SELECT r.relationship_id, rt.entity_id AS root_id, r.target_entity_id AS neighbor_id,
           r.relation_type, r.weight, r.confidence, r.epistemic_status,
           r.period_label, r.period_start_year, r.period_end_year,
           r.start_year, r.end_year, r.reference_year
    FROM roots rt
    JOIN public.relationships r ON r.source_entity_id = rt.entity_id
    WHERE r.source_entity_id <> r.target_entity_id
    UNION ALL
    SELECT r.relationship_id, rt.entity_id AS root_id, r.source_entity_id AS neighbor_id,
           r.relation_type, r.weight, r.confidence, r.epistemic_status,
           r.period_label, r.period_start_year, r.period_end_year,
           r.start_year, r.end_year, r.reference_year
    FROM roots rt
    JOIN public.relationships r ON r.target_entity_id = rt.entity_id
    WHERE r.source_entity_id <> r.target_entity_id
  ),
  f1_indep AS MATERIALIZED (
    SELECT ev.relationship_id,
           count(DISTINCT coalesce(
             nullif(btrim(ev.independence_key), ''),
             nullif(btrim(s.independence_key), ''),
             'src:' || ev.source_id
           ))::integer AS indep_cnt,
           coalesce(array_agg(DISTINCT coalesce(
             nullif(btrim(ev.independence_key), ''),
             nullif(btrim(s.independence_key), ''),
             'src:' || ev.source_id
           )), ARRAY[]::text[]) AS indep_keys
    FROM (SELECT DISTINCT relationship_id FROM f1_incident) ids
    JOIN public.evidence ev ON ev.relationship_id = ids.relationship_id
    JOIN public.sources s ON s.source_id = ev.source_id
    GROUP BY ev.relationship_id
  ),
  f1_scored AS MATERIALIZED (
    SELECT i.relationship_id,
           i.root_id,
           i.neighbor_id,
           i.relation_type,
           i.weight,
           i.confidence,
           i.epistemic_status,
           i.period_label,
           CASE lower(btrim(coalesce(i.confidence, '')))
             WHEN 'alta' THEN 3
             WHEN 'media' THEN 2
             WHEN 'média' THEN 2
             WHEN 'baixa' THEN 1
             ELSE 0
           END AS conf_rank,
           (
             CASE lower(btrim(coalesce(i.confidence, '')))
               WHEN 'alta' THEN 1.00
               WHEN 'media' THEN 0.70
               WHEN 'média' THEN 0.70
               WHEN 'baixa' THEN 0.40
               ELSE 0.50
             END
             *
             CASE i.epistemic_status
               WHEN 'source_linked_claim' THEN 1.00
               WHEN 'identification' THEN 0.95
               WHEN 'announced' THEN 0.85
               WHEN 'inference' THEN 0.65
               WHEN 'needs_review' THEN 0.55
               WHEN 'hypothesis' THEN 0.50
               WHEN 'contradicted' THEN 0.20
               ELSE 0.70
             END
           )::numeric AS edge_conf,
           (SELECT min(y) FROM unnest(ARRAY[
             coalesce(i.period_start_year, i.start_year, i.reference_year),
             coalesce(i.period_end_year, i.end_year, i.period_start_year, i.start_year, i.reference_year)
           ]) AS y WHERE y IS NOT NULL) AS ano_inicio,
           (SELECT max(y) FROM unnest(ARRAY[
             coalesce(i.period_start_year, i.start_year, i.reference_year),
             coalesce(i.period_end_year, i.end_year, i.period_start_year, i.start_year, i.reference_year)
           ]) AS y WHERE y IS NOT NULL) AS ano_fim,
           coalesce(ind.indep_cnt, 0) AS indep_cnt,
           coalesce(ind.indep_keys, ARRAY[]::text[]) AS indep_keys,
           round((
             (
               CASE lower(btrim(coalesce(i.confidence, '')))
                 WHEN 'alta' THEN 1.00
                 WHEN 'media' THEN 0.70
                 WHEN 'média' THEN 0.70
                 WHEN 'baixa' THEN 0.40
                 ELSE 0.50
               END
               *
               CASE i.epistemic_status
                 WHEN 'source_linked_claim' THEN 1.00
                 WHEN 'identification' THEN 0.95
                 WHEN 'announced' THEN 0.85
                 WHEN 'inference' THEN 0.65
                 WHEN 'needs_review' THEN 0.55
                 WHEN 'hypothesis' THEN 0.50
                 WHEN 'contradicted' THEN 0.20
                 ELSE 0.70
               END
             ) * 10.0
             + i.weight * 2.0
             + least(coalesce(ind.indep_cnt, 0), 5) * 0.6
           )::numeric, 3) AS edge_score
    FROM f1_incident i
    LEFT JOIN f1_indep ind ON ind.relationship_id = i.relationship_id
  ),
  f1_ranked AS MATERIALIZED (
    SELECT s.*,
           row_number() OVER (
             PARTITION BY s.root_id
             ORDER BY s.edge_score DESC, s.weight DESC, s.relationship_id
           ) AS rn_root,
           count(*) OVER (PARTITION BY s.root_id) AS deg_root
    FROM f1_scored s
  ),
  -- Fronteira de 1 salto (top leque_max por raiz, sempre preservando elos diretos raiz-a-raiz).
  f1 AS MATERIALIZED (
    SELECT *
    FROM f1_ranked
    WHERE rn_root <= v_leque_max
       OR neighbor_id IN (SELECT entity_id FROM roots)
  ),
  -- Nós intermediários elegíveis para expansão ao 2º salto (somente quando max_saltos >= 3 e >= 2 raízes).
  f1_mid_nodes AS MATERIALIZED (
    SELECT DISTINCT f.neighbor_id AS node_id
    FROM f1 f
    WHERE v_max_saltos >= 3
      AND (SELECT n FROM root_count) >= 2
      AND (
        f.neighbor_id IN (SELECT entity_id FROM roots)
        OR f.neighbor_id NOT IN (SELECT entity_id FROM high_degree_hubs)
      )
  ),
  step2_incident AS MATERIALIZED (
    SELECT r.relationship_id, m.node_id AS from_id, r.target_entity_id AS to_id,
           r.weight, r.confidence, r.epistemic_status,
           r.period_start_year, r.period_end_year, r.start_year, r.end_year, r.reference_year
    FROM f1_mid_nodes m
    JOIN public.relationships r ON r.source_entity_id = m.node_id
    WHERE r.source_entity_id <> r.target_entity_id
    UNION ALL
    SELECT r.relationship_id, m.node_id AS from_id, r.source_entity_id AS to_id,
           r.weight, r.confidence, r.epistemic_status,
           r.period_start_year, r.period_end_year, r.start_year, r.end_year, r.reference_year
    FROM f1_mid_nodes m
    JOIN public.relationships r ON r.target_entity_id = m.node_id
    WHERE r.source_entity_id <> r.target_entity_id
  ),
  step2_indep AS MATERIALIZED (
    SELECT ev.relationship_id,
           count(DISTINCT coalesce(
             nullif(btrim(ev.independence_key), ''),
             nullif(btrim(s.independence_key), ''),
             'src:' || ev.source_id
           ))::integer AS indep_cnt,
           coalesce(array_agg(DISTINCT coalesce(
             nullif(btrim(ev.independence_key), ''),
             nullif(btrim(s.independence_key), ''),
             'src:' || ev.source_id
           )), ARRAY[]::text[]) AS indep_keys
    FROM (SELECT DISTINCT relationship_id FROM step2_incident) ids
    JOIN public.evidence ev ON ev.relationship_id = ids.relationship_id
    JOIN public.sources s ON s.source_id = ev.source_id
    GROUP BY ev.relationship_id
  ),
  step2_scored AS MATERIALIZED (
    SELECT i.relationship_id,
           i.from_id,
           i.to_id,
           i.weight,
           CASE lower(btrim(coalesce(i.confidence, '')))
             WHEN 'alta' THEN 3
             WHEN 'media' THEN 2
             WHEN 'média' THEN 2
             WHEN 'baixa' THEN 1
             ELSE 0
           END AS conf_rank,
           (
             CASE lower(btrim(coalesce(i.confidence, '')))
               WHEN 'alta' THEN 1.00
               WHEN 'media' THEN 0.70
               WHEN 'média' THEN 0.70
               WHEN 'baixa' THEN 0.40
               ELSE 0.50
             END
             *
             CASE i.epistemic_status
               WHEN 'source_linked_claim' THEN 1.00
               WHEN 'identification' THEN 0.95
               WHEN 'announced' THEN 0.85
               WHEN 'inference' THEN 0.65
               WHEN 'needs_review' THEN 0.55
               WHEN 'hypothesis' THEN 0.50
               WHEN 'contradicted' THEN 0.20
               ELSE 0.70
             END
           )::numeric AS edge_conf,
           (SELECT min(y) FROM unnest(ARRAY[
             coalesce(i.period_start_year, i.start_year, i.reference_year),
             coalesce(i.period_end_year, i.end_year, i.period_start_year, i.start_year, i.reference_year)
           ]) AS y WHERE y IS NOT NULL) AS ano_inicio,
           (SELECT max(y) FROM unnest(ARRAY[
             coalesce(i.period_start_year, i.start_year, i.reference_year),
             coalesce(i.period_end_year, i.end_year, i.period_start_year, i.start_year, i.reference_year)
           ]) AS y WHERE y IS NOT NULL) AS ano_fim,
           coalesce(ind.indep_keys, ARRAY[]::text[]) AS indep_keys,
           round((
             (
               CASE lower(btrim(coalesce(i.confidence, '')))
                 WHEN 'alta' THEN 1.00
                 WHEN 'media' THEN 0.70
                 WHEN 'média' THEN 0.70
                 WHEN 'baixa' THEN 0.40
                 ELSE 0.50
               END
               *
               CASE i.epistemic_status
                 WHEN 'source_linked_claim' THEN 1.00
                 WHEN 'identification' THEN 0.95
                 WHEN 'announced' THEN 0.85
                 WHEN 'inference' THEN 0.65
                 WHEN 'needs_review' THEN 0.55
                 WHEN 'hypothesis' THEN 0.50
                 WHEN 'contradicted' THEN 0.20
                 ELSE 0.70
               END
             ) * 10.0
             + i.weight * 2.0
             + least(coalesce(ind.indep_cnt, 0), 5) * 0.6
           )::numeric, 3) AS edge_score
    FROM step2_incident i
    LEFT JOIN step2_indep ind ON ind.relationship_id = i.relationship_id
  ),
  step2_ranked AS MATERIALIZED (
    SELECT s.*,
           row_number() OVER (
             PARTITION BY s.from_id
             ORDER BY s.edge_score DESC, s.weight DESC, s.relationship_id
           ) AS rn_node
    FROM step2_scored s
  ),
  step2_kept AS MATERIALIZED (
    SELECT *
    FROM step2_ranked
    WHERE rn_node <= v_leque_max
       OR to_id IN (SELECT entity_id FROM roots)
  ),
  -- Fronteira de 2 saltos a partir de cada raiz (limitada por raiz e globalmente).
  f2_all AS MATERIALIZED (
    SELECT f.root_id,
           f.neighbor_id AS mid_id,
           s2.to_id AS end_id,
           f.relationship_id AS rel1,
           s2.relationship_id AS rel2,
           least(f.conf_rank, s2.conf_rank) AS min_conf_rank,
           least(f.edge_conf, s2.edge_conf) AS min_edge_conf,
           (f.weight + s2.weight) AS sum_weight,
           (f.edge_score + s2.edge_score) AS sum_edge_score,
           (f.indep_keys || s2.indep_keys) AS indep_keys,
           f.ano_inicio AS a1_ini,
           f.ano_fim AS a1_fim,
           s2.ano_inicio AS a2_ini,
           s2.ano_fim AS a2_fim,
           CASE
             WHEN f.ano_inicio IS NOT NULL AND f.ano_fim IS NOT NULL
              AND s2.ano_inicio IS NOT NULL AND s2.ano_fim IS NOT NULL THEN
               CASE
                 WHEN f.ano_inicio <= s2.ano_fim AND s2.ano_inicio <= f.ano_fim THEN 1.5::numeric
                 WHEN least(abs(f.ano_inicio - s2.ano_fim), abs(s2.ano_inicio - f.ano_fim)) <= 5 THEN 0.5::numeric
                 ELSE 0.0::numeric
               END
             ELSE 0.0::numeric
           END AS temp_bonus_12,
           row_number() OVER (
             PARTITION BY f.root_id
             ORDER BY (f.edge_score + s2.edge_score) DESC, f.relationship_id, s2.relationship_id
           ) AS rn_f2_root
    FROM f1 f
    JOIN step2_kept s2 ON s2.from_id = f.neighbor_id
    WHERE v_max_saltos >= 3
      AND (SELECT n FROM root_count) >= 2
      AND f.neighbor_id <> f.root_id
      AND (
        f.neighbor_id IN (SELECT entity_id FROM roots)
        OR f.neighbor_id NOT IN (SELECT entity_id FROM high_degree_hubs)
      )
      AND s2.to_id <> f.root_id
      AND s2.to_id <> f.neighbor_id
      AND s2.relationship_id <> f.relationship_id
  ),
  f2_bounded AS MATERIALIZED (
    SELECT *,
           row_number() OVER (ORDER BY sum_edge_score DESC, root_id, rel1, rel2) AS rn_f2_global
    FROM f2_all
    WHERE rn_f2_root <= v_teto_f2_por_raiz
  ),
  f2 AS MATERIALIZED (
    SELECT * FROM f2_bounded WHERE rn_f2_global <= v_teto_f2
  ),
  -- Para o encontro de 4 saltos, mantém até v_teto_hop4_por_end (3) melhores subcaminhos por (root_id, end_id)
  -- evitando explosão combinatória em nós de convergência.
  f2_for_hop4_ranked AS MATERIALIZED (
    SELECT f2.*,
           row_number() OVER (
             PARTITION BY f2.root_id, f2.end_id
             ORDER BY f2.sum_edge_score DESC, f2.rel1, f2.rel2
           ) AS rn_end
    FROM f2
    WHERE v_max_saltos >= 4
      AND (
        f2.end_id IN (SELECT entity_id FROM roots)
        OR f2.end_id NOT IN (SELECT entity_id FROM high_degree_hubs)
      )
  ),
  f2_for_hop4 AS MATERIALIZED (
    SELECT * FROM f2_for_hop4_ranked WHERE rn_end <= v_teto_hop4_por_end
  ),
  -- União dos caminhos simples (nenhum nó repete) de 1, 2, 3 e 4 saltos entre pares ordenados (par_a < par_b).
  paths_raw AS (
    -- 1 salto
    SELECT a.root_id AS par_a,
           a.neighbor_id AS par_b,
           1 AS saltos,
           ARRAY[a.root_id, a.neighbor_id]::text[] AS nos,
           ARRAY[a.relationship_id]::text[] AS elos,
           ARRAY[]::text[] AS intermediarios_ids,
           a.conf_rank AS min_conf_rank,
           a.edge_conf AS min_edge_conf,
           a.weight::numeric AS sum_weight,
           0.0::numeric AS bonus_temporal,
           a.ano_inicio AS p_inicio,
           a.ano_fim AS p_fim,
           a.indep_keys AS indep_keys
    FROM f1 a
    WHERE v_max_saltos >= 1
      AND a.neighbor_id IN (SELECT entity_id FROM roots)
      AND a.root_id < a.neighbor_id

    UNION ALL

    -- 2 saltos: a - m - b
    SELECT a.root_id AS par_a,
           b.root_id AS par_b,
           2 AS saltos,
           ARRAY[a.root_id, a.neighbor_id, b.root_id]::text[] AS nos,
           ARRAY[a.relationship_id, b.relationship_id]::text[] AS elos,
           ARRAY[a.neighbor_id]::text[] AS intermediarios_ids,
           least(a.conf_rank, b.conf_rank) AS min_conf_rank,
           least(a.edge_conf, b.edge_conf) AS min_edge_conf,
           (a.weight + b.weight)::numeric AS sum_weight,
           CASE
             WHEN a.ano_inicio IS NOT NULL AND a.ano_fim IS NOT NULL
              AND b.ano_inicio IS NOT NULL AND b.ano_fim IS NOT NULL THEN
               CASE
                 WHEN a.ano_inicio <= b.ano_fim AND b.ano_inicio <= a.ano_fim THEN 1.5::numeric
                 WHEN least(abs(a.ano_inicio - b.ano_fim), abs(b.ano_inicio - a.ano_fim)) <= 5 THEN 0.5::numeric
                 ELSE 0.0::numeric
               END
             ELSE 0.0::numeric
           END AS bonus_temporal,
           (SELECT min(y) FROM unnest(ARRAY[a.ano_inicio, b.ano_inicio]) AS y WHERE y IS NOT NULL) AS p_inicio,
           (SELECT max(y) FROM unnest(ARRAY[a.ano_fim, b.ano_fim]) AS y WHERE y IS NOT NULL) AS p_fim,
           (a.indep_keys || b.indep_keys) AS indep_keys
    FROM f1 a
    JOIN f1 b ON a.neighbor_id = b.neighbor_id AND a.root_id < b.root_id
    WHERE v_max_saltos >= 2
      AND a.neighbor_id <> a.root_id
      AND a.neighbor_id <> b.root_id
      AND a.relationship_id <> b.relationship_id
      AND (
        a.neighbor_id IN (SELECT entity_id FROM roots)
        OR a.neighbor_id NOT IN (SELECT entity_id FROM high_degree_hubs)
      )

    UNION ALL

    -- 3 saltos (lado A): f2(a) encontra f1(b) em a.end_id = b.neighbor_id
    SELECT a.root_id AS par_a,
           b.root_id AS par_b,
           3 AS saltos,
           ARRAY[a.root_id, a.mid_id, a.end_id, b.root_id]::text[] AS nos,
           ARRAY[a.rel1, a.rel2, b.relationship_id]::text[] AS elos,
           ARRAY[a.mid_id, a.end_id]::text[] AS intermediarios_ids,
           least(a.min_conf_rank, b.conf_rank) AS min_conf_rank,
           least(a.min_edge_conf, b.edge_conf) AS min_edge_conf,
           (a.sum_weight + b.weight)::numeric AS sum_weight,
           a.temp_bonus_12 + CASE
             WHEN a.a2_ini IS NOT NULL AND a.a2_fim IS NOT NULL
              AND b.ano_inicio IS NOT NULL AND b.ano_fim IS NOT NULL THEN
               CASE
                 WHEN a.a2_ini <= b.ano_fim AND b.ano_inicio <= a.a2_fim THEN 1.5::numeric
                 WHEN least(abs(a.a2_ini - b.ano_fim), abs(b.ano_inicio - a.a2_fim)) <= 5 THEN 0.5::numeric
                 ELSE 0.0::numeric
               END
             ELSE 0.0::numeric
           END AS bonus_temporal,
           (SELECT min(y) FROM unnest(ARRAY[a.a1_ini, a.a2_ini, b.ano_inicio]) AS y WHERE y IS NOT NULL) AS p_inicio,
           (SELECT max(y) FROM unnest(ARRAY[a.a1_fim, a.a2_fim, b.ano_fim]) AS y WHERE y IS NOT NULL) AS p_fim,
           (a.indep_keys || b.indep_keys) AS indep_keys
    FROM f2 a
    JOIN f1 b ON a.end_id = b.neighbor_id AND a.root_id < b.root_id
    WHERE v_max_saltos >= 3
      AND a.mid_id <> a.root_id
      AND a.mid_id <> a.end_id
      AND a.mid_id <> b.root_id
      AND a.end_id <> a.root_id
      AND a.end_id <> b.root_id
      AND b.neighbor_id <> b.root_id
      AND b.relationship_id <> a.rel1
      AND b.relationship_id <> a.rel2
      AND (
        a.end_id IN (SELECT entity_id FROM roots)
        OR a.end_id NOT IN (SELECT entity_id FROM high_degree_hubs)
      )

    UNION ALL

    -- 3 saltos (lado B, simétrico): f1(a) encontra f2(b) em a.neighbor_id = b.end_id
    SELECT a.root_id AS par_a,
           b.root_id AS par_b,
           3 AS saltos,
           ARRAY[a.root_id, b.end_id, b.mid_id, b.root_id]::text[] AS nos,
           ARRAY[a.relationship_id, b.rel2, b.rel1]::text[] AS elos,
           ARRAY[b.end_id, b.mid_id]::text[] AS intermediarios_ids,
           least(a.conf_rank, b.min_conf_rank) AS min_conf_rank,
           least(a.edge_conf, b.min_edge_conf) AS min_edge_conf,
           (a.weight + b.sum_weight)::numeric AS sum_weight,
           b.temp_bonus_12 + CASE
             WHEN a.ano_inicio IS NOT NULL AND a.ano_fim IS NOT NULL
              AND b.a2_ini IS NOT NULL AND b.a2_fim IS NOT NULL THEN
               CASE
                 WHEN a.ano_inicio <= b.a2_fim AND b.a2_ini <= a.ano_fim THEN 1.5::numeric
                 WHEN least(abs(a.ano_inicio - b.a2_fim), abs(b.a2_ini - a.ano_fim)) <= 5 THEN 0.5::numeric
                 ELSE 0.0::numeric
               END
             ELSE 0.0::numeric
           END AS bonus_temporal,
           (SELECT min(y) FROM unnest(ARRAY[a.ano_inicio, b.a2_ini, b.a1_ini]) AS y WHERE y IS NOT NULL) AS p_inicio,
           (SELECT max(y) FROM unnest(ARRAY[a.ano_fim, b.a2_fim, b.a1_fim]) AS y WHERE y IS NOT NULL) AS p_fim,
           (a.indep_keys || b.indep_keys) AS indep_keys
    FROM f1 a
    JOIN f2 b ON a.neighbor_id = b.end_id AND a.root_id < b.root_id
    WHERE v_max_saltos >= 3
      AND a.neighbor_id <> a.root_id
      AND b.mid_id <> a.root_id
      AND b.mid_id <> b.root_id
      AND b.mid_id <> b.end_id
      AND b.end_id <> a.root_id
      AND b.end_id <> b.root_id
      AND a.relationship_id <> b.rel1
      AND a.relationship_id <> b.rel2
      AND (
        b.end_id IN (SELECT entity_id FROM roots)
        OR b.end_id NOT IN (SELECT entity_id FROM high_degree_hubs)
      )

    UNION ALL

    -- 4 saltos: f2(a) encontra f2(b) em a.end_id = b.end_id
    SELECT a.root_id AS par_a,
           b.root_id AS par_b,
           4 AS saltos,
           ARRAY[a.root_id, a.mid_id, a.end_id, b.mid_id, b.root_id]::text[] AS nos,
           ARRAY[a.rel1, a.rel2, b.rel2, b.rel1]::text[] AS elos,
           ARRAY[a.mid_id, a.end_id, b.mid_id]::text[] AS intermediarios_ids,
           least(a.min_conf_rank, b.min_conf_rank) AS min_conf_rank,
           least(a.min_edge_conf, b.min_edge_conf) AS min_edge_conf,
           (a.sum_weight + b.sum_weight)::numeric AS sum_weight,
           a.temp_bonus_12 + b.temp_bonus_12 + CASE
             WHEN a.a2_ini IS NOT NULL AND a.a2_fim IS NOT NULL
              AND b.a2_ini IS NOT NULL AND b.a2_fim IS NOT NULL THEN
               CASE
                 WHEN a.a2_ini <= b.a2_fim AND b.a2_ini <= a.a2_fim THEN 1.5::numeric
                 WHEN least(abs(a.a2_ini - b.a2_fim), abs(b.a2_ini - a.a2_fim)) <= 5 THEN 0.5::numeric
                 ELSE 0.0::numeric
               END
             ELSE 0.0::numeric
           END AS bonus_temporal,
           (SELECT min(y) FROM unnest(ARRAY[a.a1_ini, a.a2_ini, b.a2_ini, b.a1_ini]) AS y WHERE y IS NOT NULL) AS p_inicio,
           (SELECT max(y) FROM unnest(ARRAY[a.a1_fim, a.a2_fim, b.a2_fim, b.a1_fim]) AS y WHERE y IS NOT NULL) AS p_fim,
           (a.indep_keys || b.indep_keys) AS indep_keys
    FROM f2_for_hop4 a
    JOIN f2_for_hop4 b ON a.end_id = b.end_id AND a.root_id < b.root_id
    WHERE v_max_saltos >= 4
      AND a.mid_id <> a.root_id
      AND a.mid_id <> a.end_id
      AND a.mid_id <> b.root_id
      AND b.mid_id <> a.root_id
      AND b.mid_id <> b.root_id
      AND b.mid_id <> b.end_id
      AND a.mid_id <> b.mid_id
      AND a.end_id <> a.root_id
      AND a.end_id <> b.root_id
      AND a.rel1 <> b.rel1
      AND a.rel1 <> b.rel2
      AND a.rel2 <> b.rel1
      AND a.rel2 <> b.rel2
  ),
  paths_dedup AS MATERIALIZED (
    SELECT d.par_a, d.par_b, d.saltos, d.nos, d.elos, d.intermediarios_ids,
           d.min_conf_rank, d.min_edge_conf, d.sum_weight, d.bonus_temporal,
           d.p_inicio, d.p_fim,
           ic.fontes_independentes,
           (
             d.min_edge_conf * 12.0
             + (d.sum_weight / d.saltos::numeric) * 2.5
             - (d.saltos - 1) * 3.5
             + d.bonus_temporal
             + least(ic.fontes_independentes, 8) * 0.5
           ) AS base_score
    FROM (
      SELECT DISTINCT ON (par_a, par_b, elos)
             par_a, par_b, saltos, nos, elos, intermediarios_ids,
             min_conf_rank, min_edge_conf, sum_weight, bonus_temporal,
             p_inicio, p_fim, indep_keys
      FROM paths_raw
      ORDER BY par_a, par_b, elos, saltos ASC
    ) d
    CROSS JOIN LATERAL (
      SELECT count(DISTINCT k)::integer AS fontes_independentes
      FROM unnest(d.indep_keys) AS k
    ) ic
  ),
  -- Pré-seleção por par já incluindo o bônus de fontes independentes (teto 8) no base_score.
  paths_pre AS MATERIALIZED (
    SELECT p.*,
           row_number() OVER (
             PARTITION BY p.par_a, p.par_b
             ORDER BY p.saltos ASC, p.base_score DESC, p.elos ASC
           ) AS pre_rn
    FROM paths_dedup p
  ),
  paths_pre_kept AS MATERIALIZED (
    SELECT * FROM paths_pre WHERE pre_rn <= v_por_par * 3
  ),
  paths_scored AS MATERIALIZED (
    SELECT p.par_a, p.par_b, p.saltos, p.nos, p.elos, p.intermediarios_ids,
           CASE p.min_conf_rank
             WHEN 3 THEN 'alta'
             WHEN 2 THEN 'media'
             WHEN 1 THEN 'baixa'
             ELSE 'indefinida'
           END AS confianca_minima,
           p.p_inicio, p.p_fim,
           p.fontes_independentes,
           round(p.base_score::numeric, 3) AS pontuacao
    FROM paths_pre_kept p
  ),
  ranked_paths AS MATERIALIZED (
    SELECT ps.*,
           row_number() OVER (
             PARTITION BY ps.par_a, ps.par_b
             ORDER BY ps.saltos ASC, ps.pontuacao DESC, ps.elos ASC
           ) AS rn_par
    FROM paths_scored ps
  ),
  capped_par_paths AS MATERIALIZED (
    SELECT rp.*,
           row_number() OVER (
             ORDER BY rp.saltos ASC, rp.pontuacao DESC, rp.par_a, rp.par_b, rp.elos
           ) AS rn_global
    FROM ranked_paths rp
    WHERE rp.rn_par <= v_por_par
  ),
  chosen_paths AS MATERIALIZED (
    SELECT * FROM capped_par_paths WHERE rn_global <= v_max_caminhos
  ),
  -- Vizinhança de 1 salto (top v_viz_limit = 15 por raiz).
  viz_edges AS MATERIALIZED (
    SELECT * FROM f1_ranked WHERE rn_root <= v_viz_limit
  ),
  -- Ponte documental para pares de raízes sem caminho de arestas (testado antes do corte global).
  pairs_without_path AS MATERIALIZED (
    SELECT a.entity_id AS par_a, b.entity_id AS par_b
    FROM roots a
    JOIN roots b ON a.entity_id < b.entity_id
    WHERE NOT EXISTS (
      SELECT 1 FROM paths_dedup pd
      WHERE pd.par_a = a.entity_id AND pd.par_b = b.entity_id
    )
  ),
  bridge_roots AS MATERIALIZED (
    SELECT par_a AS entity_id FROM pairs_without_path
    UNION
    SELECT par_b AS entity_id FROM pairs_without_path
  ),
  -- Entidades vizinhas de 1 salto das raízes sem caminho que sejam organização/fundo controlado.
  root_controlled_orgs AS MATERIALIZED (
    SELECT DISTINCT
           f.root_id AS owner_root_id,
           e.entity_id AS via_id,
           e.canonical_name AS via_nome,
           e.entity_type AS via_tipo
    FROM f1 f
    JOIN bridge_roots br ON br.entity_id = f.root_id
    JOIN public.entities e ON e.entity_id = f.neighbor_id
    WHERE f.neighbor_id <> f.root_id
      AND f.neighbor_id NOT IN (SELECT entity_id FROM roots)
      AND f.neighbor_id NOT IN (SELECT entity_id FROM high_degree_hubs)
      AND e.entity_type IN (
        'empresa', 'fundo', 'fundacao', 'gestora', 'holding', 'banco',
        'trust', 'grupo_empresarial', 'conjunto', 'fundo_soberano',
        'corretora', 'consorcio', 'instituicao', 'ong'
      )
      AND lower(translate(
        coalesce(f.relation_type, ''),
        'áàâãäåéèêëíìîïóòôõöúùûüç',
        'aaaaaaeeeeiiiiooooouuuuc'
      )) ~ '(fundac|fundad|control|propriet|gestao|gestor|administra|presid|titular|acionista|participacao_acionaria|participacao_societaria|socio|sociedade|direcao|cargo_diretivo|cargo_decisorio|origem_de_firma)'
  ),
  root_search_terms AS MATERIALIZED (
    SELECT DISTINCT ON (t.entity_id, t.termo)
           t.entity_id, t.termo, t.via_id, t.via_nome, t.via_tipo
    FROM (
      -- Nome canônico direto da raiz
      SELECT e.entity_id,
             btrim(regexp_replace(
               translate(lower(raw_term), 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ', 'aaaaaaeeeeiiiiooooouuuucnyy'),
               '\s+', ' ', 'g'
             )) AS termo,
             NULL::text AS via_id,
             NULL::text AS via_nome,
             NULL::text AS via_tipo
      FROM bridge_roots br
      JOIN public.entities e ON e.entity_id = br.entity_id
      CROSS JOIN LATERAL (
        VALUES
          (e.canonical_name),
          (split_part(e.canonical_name, ' · ', 1)),
          (split_part(e.canonical_name, '(', 1)),
          (regexp_replace(split_part(split_part(e.canonical_name, ' · ', 1), '(', 1),
            '\s+(s\.a\.|s/a|sa|llc|inc\.|inc|ltda\.|ltda|l\.p\.|lp|n\.v\.|nv|ltd\.|ltd|corp\.|corp)\.?$', '', 'i'))
      ) AS v(raw_term)
      UNION ALL
      -- Aliases diretos da raiz
      SELECT al.entity_id,
             btrim(regexp_replace(
               translate(lower(raw_al), 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ', 'aaaaaaeeeeiiiiooooouuuucnyy'),
               '\s+', ' ', 'g'
             )) AS termo,
             NULL::text AS via_id,
             NULL::text AS via_nome,
             NULL::text AS via_tipo
      FROM bridge_roots br
      JOIN public.entity_aliases al ON al.entity_id = br.entity_id
      CROSS JOIN LATERAL (VALUES (al.alias), (al.normalized_alias)) AS va(raw_al)
      UNION ALL
      -- Nome canônico de organização/fundo controlado a 1 salto da raiz
      SELECT o.owner_root_id AS entity_id,
             btrim(regexp_replace(
               translate(lower(raw_term), 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ', 'aaaaaaeeeeiiiiooooouuuucnyy'),
               '\s+', ' ', 'g'
             )) AS termo,
             o.via_id,
             o.via_nome,
             o.via_tipo
      FROM root_controlled_orgs o
      CROSS JOIN LATERAL (
        VALUES
          (o.via_nome),
          (split_part(o.via_nome, ' · ', 1)),
          (split_part(o.via_nome, '(', 1)),
          (regexp_replace(split_part(split_part(o.via_nome, ' · ', 1), '(', 1),
            '\s+(s\.a\.|s/a|sa|llc|inc\.|inc|ltda\.|ltda|l\.p\.|lp|n\.v\.|nv|ltd\.|ltd|corp\.|corp)\.?$', '', 'i'))
      ) AS v(raw_term)
      UNION ALL
      -- Aliases de organização/fundo controlado a 1 salto da raiz
      SELECT o.owner_root_id AS entity_id,
             btrim(regexp_replace(
               translate(lower(raw_al), 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ', 'aaaaaaeeeeiiiiooooouuuucnyy'),
               '\s+', ' ', 'g'
             )) AS termo,
             o.via_id,
             o.via_nome,
             o.via_tipo
      FROM root_controlled_orgs o
      JOIN public.entity_aliases al ON al.entity_id = o.via_id
      CROSS JOIN LATERAL (VALUES (al.alias), (al.normalized_alias)) AS va(raw_al)
    ) t
    WHERE char_length(t.termo) >= 5
    ORDER BY t.entity_id, t.termo, (t.via_id IS NOT NULL) ASC, t.via_id ASC NULLS FIRST
  ),
  bridge_docs AS MATERIALIZED (
    SELECT f.root_id,
           f.relationship_id,
           f.edge_score,
           ev.source_id,
           regexp_replace(
             translate(
               lower(concat_ws(' ',
                 coalesce(s.title, ''),
                 coalesce(s.passage_locator, ''),
                 coalesce(ev.excerpt_text, ''),
                 coalesce(ev.summary, ''),
                 coalesce(ev.passage_locator, '')
               )),
               'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ',
               'aaaaaaeeeeiiiiooooouuuucnyy'
             ),
             '\s+', ' ', 'g'
           ) AS doc_norm
    FROM f1 f
    JOIN bridge_roots br ON br.entity_id = f.root_id
    JOIN public.evidence ev ON ev.relationship_id = f.relationship_id
    JOIN public.sources s ON s.source_id = ev.source_id
  ),
  bridges_matched AS MATERIALIZED (
    SELECT DISTINCT ON (p.par_a, p.par_b, d.relationship_id)
           p.par_a,
           p.par_b,
           d.relationship_id,
           tm.termo,
           tm.via_id,
           tm.via_nome,
           tm.via_tipo,
           d.source_id,
           d.edge_score
    FROM pairs_without_path p
    JOIN bridge_docs d ON d.root_id = p.par_a OR d.root_id = p.par_b
    JOIN root_search_terms tm
      ON tm.entity_id = CASE WHEN d.root_id = p.par_a THEN p.par_b ELSE p.par_a END
    WHERE strpos(d.doc_norm, tm.termo) > 0
    ORDER BY p.par_a, p.par_b, d.relationship_id,
             (tm.via_id IS NOT NULL) ASC,
             char_length(tm.termo) DESC,
             tm.via_id ASC NULLS FIRST,
             d.source_id ASC
  ),
  ranked_bridges AS MATERIALIZED (
    SELECT bm.*,
           row_number() OVER (
             PARTITION BY bm.par_a, bm.par_b
             ORDER BY (bm.via_id IS NOT NULL) ASC, bm.edge_score DESC, char_length(bm.termo) DESC, bm.relationship_id
           ) AS rn_par,
           row_number() OVER (
             ORDER BY (bm.via_id IS NOT NULL) ASC, bm.edge_score DESC, char_length(bm.termo) DESC, bm.par_a, bm.par_b, bm.relationship_id
           ) AS rn_global
    FROM bridges_matched bm
  ),
  chosen_bridges AS MATERIALIZED (
    SELECT * FROM ranked_bridges
    WHERE rn_par <= v_ponte_por_par
      AND rn_global <= v_ponte_max
  ),
  -- Lista unificada e ordenada por relevância de todos os relationship_ids selecionados.
  all_rel_candidates AS (
    SELECT u.rel_id AS relationship_id,
           1 AS prio,
           cp.rn_global AS path_rank,
           cp.pontuacao AS score,
           u.pos::integer AS pos
    FROM chosen_paths cp
    CROSS JOIN LATERAL unnest(cp.elos) WITH ORDINALITY AS u(rel_id, pos)
    UNION ALL
    SELECT cb.relationship_id,
           2 AS prio,
           cb.rn_global AS path_rank,
           cb.edge_score AS score,
           1 AS pos
    FROM chosen_bridges cb
    UNION ALL
    SELECT v.relationship_id,
           3 AS prio,
           v.rn_root AS path_rank,
           v.edge_score AS score,
           1 AS pos
    FROM viz_edges v
  ),
  ordered_rels AS (
    SELECT relationship_id,
           min(prio) AS best_prio,
           min(path_rank) FILTER (WHERE prio = min_prio) AS best_rank,
           max(score) AS best_score,
           min(pos) AS best_pos
    FROM (
      SELECT c.*, min(c.prio) OVER (PARTITION BY c.relationship_id) AS min_prio
      FROM all_rel_candidates c
    ) t
    GROUP BY relationship_id
  )
  SELECT jsonb_build_object(
    'versao', '016',
    'raizes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.entity_id,
        'nome', r.canonical_name,
        'tipo', r.entity_type
      ) ORDER BY r.ord, r.entity_id)
      FROM roots r
    ), '[]'::jsonb),
    'parametros', jsonb_build_object(
      'max_saltos', v_max_saltos,
      'max_caminhos', v_max_caminhos,
      'por_par', v_por_par,
      'max_raizes', v_max_raizes,
      'max_entrada', v_max_entrada,
      'vizinhanca_por_raiz', v_viz_limit,
      'leque_max', v_leque_max,
      'hub_grau_max', v_hub_grau_max
    ),
    'caminhos', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'par', jsonb_build_array(cp.par_a, cp.par_b),
        'saltos', cp.saltos,
        'pontuacao', cp.pontuacao,
        'nos', to_jsonb(cp.nos),
        'elos', to_jsonb(cp.elos),
        'intermediarios', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', e.entity_id,
            'nome', e.canonical_name,
            'tipo', e.entity_type
          ) ORDER BY u.ord)
          FROM unnest(cp.intermediarios_ids) WITH ORDINALITY AS u(mid_id, ord)
          JOIN public.entities e ON e.entity_id = u.mid_id
        ), '[]'::jsonb),
        'confianca_minima', cp.confianca_minima,
        'periodo', jsonb_build_object('inicio', cp.p_inicio, 'fim', cp.p_fim),
        'fontes_independentes', cp.fontes_independentes
      ) ORDER BY cp.rn_global)
      FROM chosen_paths cp
    ), '[]'::jsonb),
    'vizinhanca', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'raiz', r.entity_id,
        'elos', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'relationship_id', v.relationship_id,
            'vizinho', v.neighbor_id,
            'relation_type', v.relation_type,
            'weight', v.weight,
            'confidence', v.confidence,
            'periodo', v.period_label,
            'pontuacao', v.edge_score
          ) ORDER BY v.rn_root)
          FROM viz_edges v
          WHERE v.root_id = r.entity_id
        ), '[]'::jsonb)
      ) ORDER BY r.ord, r.entity_id)
      FROM roots r
    ), '[]'::jsonb),
    'pontes_documentais', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'tipo', 'ponte_documental',
        'par', jsonb_build_array(cb.par_a, cb.par_b),
        'relationship_id', cb.relationship_id,
        'termo', cb.termo,
        'via', CASE
          WHEN cb.via_id IS NOT NULL THEN jsonb_build_object(
            'id', cb.via_id,
            'nome', cb.via_nome,
            'tipo', cb.via_tipo
          )
          ELSE NULL
        END,
        'source_id', cb.source_id
      ) ORDER BY cb.rn_global)
      FROM chosen_bridges cb
    ), '[]'::jsonb),
    'relacoes', coalesce((
      SELECT jsonb_agg(o.relationship_id ORDER BY o.best_prio ASC, o.best_rank ASC, o.best_score DESC, o.best_pos ASC, o.relationship_id ASC)
      FROM ordered_rels o
    ), '[]'::jsonb),
    'truncado', (
      coalesce(cardinality(p_raizes), 0) > v_max_entrada
      OR (SELECT count(*) > v_max_raizes FROM raw_roots)
      OR EXISTS (SELECT 1 FROM f1_ranked WHERE deg_root > v_viz_limit)
      OR EXISTS (
        SELECT 1 FROM f1_ranked
        WHERE rn_root > v_leque_max
          AND neighbor_id NOT IN (SELECT entity_id FROM roots)
      )
      OR EXISTS (
        SELECT 1 FROM f1 f
        WHERE v_max_saltos >= 3
          AND (SELECT n FROM root_count) >= 2
          AND f.neighbor_id NOT IN (SELECT entity_id FROM roots)
          AND f.neighbor_id IN (SELECT entity_id FROM high_degree_hubs)
      )
      OR EXISTS (
        SELECT 1 FROM f1 a
        JOIN f1 b ON a.neighbor_id = b.neighbor_id AND a.root_id < b.root_id
        WHERE v_max_saltos = 2
          AND a.neighbor_id NOT IN (SELECT entity_id FROM roots)
          AND a.neighbor_id IN (SELECT entity_id FROM high_degree_hubs)
      )
      OR EXISTS (
        SELECT 1 FROM f2 f
        WHERE v_max_saltos >= 4
          AND f.end_id NOT IN (SELECT entity_id FROM roots)
          AND f.end_id IN (SELECT entity_id FROM high_degree_hubs)
      )
      OR EXISTS (
        SELECT 1 FROM step2_ranked
        WHERE rn_node > v_leque_max
          AND to_id NOT IN (SELECT entity_id FROM roots)
      )
      OR EXISTS (SELECT 1 FROM f2_all WHERE rn_f2_root > v_teto_f2_por_raiz)
      OR EXISTS (SELECT 1 FROM f2_bounded WHERE rn_f2_global > v_teto_f2)
      OR EXISTS (SELECT 1 FROM f2_for_hop4_ranked WHERE rn_end > v_teto_hop4_por_end)
      OR EXISTS (SELECT 1 FROM paths_pre WHERE pre_rn > v_por_par * 3)
      OR EXISTS (SELECT 1 FROM ranked_paths WHERE rn_par > v_por_par)
      OR EXISTS (SELECT 1 FROM capped_par_paths WHERE rn_global > v_max_caminhos)
      OR EXISTS (SELECT 1 FROM ranked_bridges WHERE rn_par > v_ponte_por_par OR rn_global > v_ponte_max)
    )
  )
  INTO v_result;

  RETURN v_result;
END;
$fn$;

-- ============================================================================
-- Função B: public.chat_fichas_densas
-- ============================================================================
-- Devolve fichas completas das relações pedidas (preservando a ordem da entrada,
-- cortada em no máximo 64 itens e 200 chars por ID antes do join), incluindo afirmação
-- integral, evidências com fonte detalhada, contagem de fontes independentes
-- (fonte_unica e sem_evidencia) e dossiês completos (com todos os campos de
-- investigation_cases) deduplicados no mapa superior "dossies".
CREATE FUNCTION public.chat_fichas_densas(
  p_relacoes text[],
  p_max integer DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
SET statement_timeout = '3s'
AS $fn$
DECLARE
  v_max_entrada integer := 64;
  v_max integer := least(greatest(coalesce(p_max, 60), 1), v_max_entrada);
  v_result jsonb;
BEGIN
  WITH input_ids AS MATERIALIZED (
    SELECT left(btrim(coalesce(u.raw_id, '')), 200) AS clean_id,
           u.ord::integer AS ord
    FROM unnest(coalesce(p_relacoes, ARRAY[]::text[])) WITH ORDINALITY AS u(raw_id, ord)
    LIMIT v_max_entrada
  ),
  requested AS MATERIALIZED (
    SELECT r.relationship_id, min(i.ord)::integer AS ord
    FROM input_ids i
    JOIN public.relationships r ON r.relationship_id = i.clean_id
    WHERE i.clean_id <> ''
    GROUP BY r.relationship_id
    ORDER BY min(i.ord), r.relationship_id
    LIMIT v_max
  ),
  rel_rows AS MATERIALIZED (
    SELECT req.ord,
           r.relationship_id,
           r.source_entity_id,
           r.target_entity_id,
           r.relation_type,
           r.weight,
           r.period_label,
           r.period_start_year,
           r.period_end_year,
           r.start_year,
           r.end_year,
           r.start_raw,
           r.end_raw,
           r.epistemic_status,
           r.review_status,
           r.confidence,
           r.assertion,
           r.limitation,
           r.amount,
           r.currency,
           r.amount_nature,
           r.capital_pct,
           r.case_id,
           es.canonical_name AS src_nome,
           es.entity_type AS src_tipo,
           et.canonical_name AS dst_nome,
           et.entity_type AS dst_tipo
    FROM requested req
    JOIN public.relationships r ON r.relationship_id = req.relationship_id
    JOIN public.entities es ON es.entity_id = r.source_entity_id
    JOIN public.entities et ON et.entity_id = r.target_entity_id
  ),
  ev_rows AS MATERIALIZED (
    SELECT ev.relationship_id,
           ev.evidence_id,
           ev.evidence_level,
           CASE
             WHEN ev.excerpt_text IS NULL THEN NULL
             ELSE left(ev.excerpt_text, 1200)
           END AS trecho,
           ev.summary AS resumo,
           coalesce(ev.passage_locator, s.passage_locator) AS localizador,
           coalesce(nullif(btrim(ev.independence_key), ''), nullif(btrim(s.independence_key), '')) AS chave_independencia,
           coalesce(
             nullif(btrim(ev.independence_key), ''),
             nullif(btrim(s.independence_key), ''),
             'src:' || ev.source_id
           ) AS chave_contagem,
           ev.verification_note AS nota_verificacao,
           s.source_id,
           s.title,
           s.source_url,
           s.publisher,
           s.author,
           s.source_type,
           s.published_on,
           s.published_year,
           s.independence_assessment
    FROM rel_rows rr
    JOIN public.evidence ev ON ev.relationship_id = rr.relationship_id
    JOIN public.sources s ON s.source_id = ev.source_id
  ),
  ev_stats AS MATERIALIZED (
    SELECT relationship_id,
           count(DISTINCT chave_contagem)::integer AS fontes_independentes
    FROM ev_rows
    GROUP BY relationship_id
  ),
  rel_cases AS MATERIALIZED (
    SELECT rr.relationship_id, rr.case_id
    FROM rel_rows rr
    WHERE rr.case_id IS NOT NULL
    UNION
    SELECT icr.relationship_id, icr.case_id
    FROM rel_rows rr
    JOIN public.investigation_case_relationships icr
      ON icr.relationship_id = rr.relationship_id
  ),
  distinct_cases AS MATERIALIZED (
    SELECT DISTINCT rc.case_id FROM rel_cases rc
  )
  SELECT jsonb_build_object(
    'fichas', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', rr.relationship_id,
        'origem', jsonb_build_object(
          'id', rr.source_entity_id,
          'nome', rr.src_nome,
          'tipo', rr.src_tipo
        ),
        'destino', jsonb_build_object(
          'id', rr.target_entity_id,
          'nome', rr.dst_nome,
          'tipo', rr.dst_tipo
        ),
        'relation_type', rr.relation_type,
        'weight', rr.weight,
        'periodo', jsonb_build_object(
          'label', rr.period_label,
          'inicio', coalesce(rr.period_start_year, rr.start_year),
          'fim', coalesce(rr.period_end_year, rr.end_year),
          'start_raw', rr.start_raw,
          'end_raw', rr.end_raw
        ),
        'epistemic_status', rr.epistemic_status,
        'review_status', rr.review_status,
        'confidence', rr.confidence,
        'assertion', rr.assertion,
        'limitation', rr.limitation,
        'valor', CASE
          WHEN rr.amount IS NOT NULL
            OR rr.currency IS NOT NULL
            OR rr.amount_nature IS NOT NULL
            OR rr.capital_pct IS NOT NULL
          THEN jsonb_build_object(
            'amount', rr.amount,
            'currency', rr.currency,
            'amount_nature', rr.amount_nature,
            'capital_pct', rr.capital_pct
          )
          ELSE NULL
        END,
        'evidencias', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'evidence_id', er.evidence_id,
            'evidence_level', er.evidence_level,
            'trecho', er.trecho,
            'resumo', er.resumo,
            'localizador', er.localizador,
            'chave_independencia', er.chave_independencia,
            'nota_verificacao', er.nota_verificacao,
            'fonte', jsonb_build_object(
              'source_id', er.source_id,
              'title', er.title,
              'url', er.source_url,
              'publisher', er.publisher,
              'author', er.author,
              'source_type', er.source_type,
              'published_on', er.published_on,
              'published_year', er.published_year,
              'independence_assessment', er.independence_assessment
            )
          ) ORDER BY er.evidence_id)
          FROM ev_rows er
          WHERE er.relationship_id = rr.relationship_id
        ), '[]'::jsonb),
        'fontes_independentes', coalesce(st.fontes_independentes, 0),
        'fonte_unica', coalesce(st.fontes_independentes, 0) = 1,
        'sem_evidencia', coalesce(st.fontes_independentes, 0) = 0,
        'dossies', coalesce((
          SELECT jsonb_agg(rc.case_id ORDER BY rc.case_id)
          FROM rel_cases rc
          WHERE rc.relationship_id = rr.relationship_id
        ), '[]'::jsonb)
      ) ORDER BY rr.ord, rr.relationship_id)
      FROM rel_rows rr
      LEFT JOIN ev_stats st ON st.relationship_id = rr.relationship_id
    ), '[]'::jsonb),
    'dossies', coalesce((
      SELECT jsonb_object_agg(
        ic.case_id,
        jsonb_build_object(
          'case_id', ic.case_id,
          'title', ic.title,
          'period_label', ic.period_label,
          'sphere', ic.sphere,
          'actors', ic.actors,
          'mechanism', ic.mechanism,
          'intended_decision', ic.intended_decision,
          'outcome', ic.outcome,
          'beneficiaries', ic.beneficiaries,
          'competing_explanations', ic.competing_explanations,
          'conclusion', ic.conclusion,
          'limitations', ic.limitations,
          'missing_documents', ic.missing_documents
        )
        ORDER BY ic.case_id
      )
      FROM distinct_cases dc
      JOIN public.investigation_cases ic ON ic.case_id = dc.case_id
    ), '{}'::jsonb)
  )
  INTO v_result;

  RETURN v_result;
END;
$fn$;

-- ============================================================================
-- ACL / Grants (padrão 015 + proteção de papéis com IF EXISTS como na 004)
-- Somente chat_fn pode executar. Nenhum acesso a PUBLIC, anon, authenticated,
-- atlas_reader, chat_writer ou service_role.
-- ============================================================================
REVOKE ALL ON FUNCTION public.chat_grafo_caminhos(text[], integer, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.chat_fichas_densas(text[], integer) FROM PUBLIC;

DO $acl$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.chat_grafo_caminhos(text[], integer, integer, integer) FROM anon;
    REVOKE ALL ON FUNCTION public.chat_fichas_densas(text[], integer) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.chat_grafo_caminhos(text[], integer, integer, integer) FROM authenticated;
    REVOKE ALL ON FUNCTION public.chat_fichas_densas(text[], integer) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'atlas_reader') THEN
    REVOKE ALL ON FUNCTION public.chat_grafo_caminhos(text[], integer, integer, integer) FROM atlas_reader;
    REVOKE ALL ON FUNCTION public.chat_fichas_densas(text[], integer) FROM atlas_reader;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'chat_writer') THEN
    REVOKE ALL ON FUNCTION public.chat_grafo_caminhos(text[], integer, integer, integer) FROM chat_writer;
    REVOKE ALL ON FUNCTION public.chat_fichas_densas(text[], integer) FROM chat_writer;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON FUNCTION public.chat_grafo_caminhos(text[], integer, integer, integer) FROM service_role;
    REVOKE ALL ON FUNCTION public.chat_fichas_densas(text[], integer) FROM service_role;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'chat_fn') THEN
    GRANT EXECUTE ON FUNCTION public.chat_grafo_caminhos(text[], integer, integer, integer) TO chat_fn;
    GRANT EXECUTE ON FUNCTION public.chat_fichas_densas(text[], integer) TO chat_fn;
  END IF;
END
$acl$;

INSERT INTO public.schema_migrations (version, name)
VALUES ('016', 'Multi-hop graph path search and dense relationship cards for chat')
ON CONFLICT (version) DO NOTHING;

COMMIT;
