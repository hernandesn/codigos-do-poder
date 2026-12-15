-- 018: hipóteses e âncoras do motor narrativo. Só aditiva.
-- Tabelas em chat_private. RLS ligada. Sem grant a anon/authenticated.
-- Acesso só por funções SECURITY DEFINER. EXECUTE só para chat_fn.
-- Não cria SKU público e não altera chat_context, créditos nem Telegram.
-- Aplicar só em PGlite de teste. Não rodar em produção neste passo.

BEGIN;

CREATE TABLE chat_private.news_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo text NOT NULL CHECK (length(btrim(titulo)) > 0),
  data_fato date,
  publicado_em timestamptz,
  veiculo text,
  url text,
  radar_id text,
  resumo text,
  conteudo_hash text,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_private.news_entity_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  news_id uuid NOT NULL REFERENCES chat_private.news_items (id),
  entity_id text NOT NULL CHECK (length(btrim(entity_id)) > 0),
  papel text,
  trecho text,
  confianca text CHECK (confianca IS NULL OR confianca IN ('baixa', 'media', 'alta')),
  revisao text,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_private.narrative_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enunciado text NOT NULL CHECK (length(btrim(enunciado)) > 0),
  tipo text,
  sujeito text,
  objeto text,
  data_ref text,
  relacao_id text,
  fonte_id text,
  localizador text,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_private.hypotheses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tese text NOT NULL CHECK (length(btrim(tese)) > 0),
  rotulo text NOT NULL CHECK (length(btrim(rotulo)) > 0),
  mecanismo text NOT NULL CHECK (length(btrim(mecanismo)) > 0),
  motivo text,
  beneficiarios text[] NOT NULL DEFAULT ARRAY[]::text[],
  confianca text NOT NULL DEFAULT 'baixa' CHECK (confianca IN ('baixa', 'media', 'alta')),
  justificativa text,
  previsao text NOT NULL CHECK (length(btrim(previsao)) > 0),
  condicao_refutacao text NOT NULL CHECK (length(btrim(condicao_refutacao)) > 0),
  estado text NOT NULL DEFAULT 'aberta' CHECK (estado IN ('aberta', 'reforcada', 'enfraquecida', 'refutada')),
  versao integer NOT NULL DEFAULT 1 CHECK (versao >= 1),
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_private.hypothesis_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hypothesis_id uuid NOT NULL REFERENCES chat_private.hypotheses (id),
  claim_id uuid REFERENCES chat_private.narrative_claims (id),
  elo_id text,
  natureza text NOT NULL CHECK (natureza IN ('apoio', 'contra', 'neutro')),
  peso numeric,
  justificativa text,
  fonte_ids text[] NOT NULL CHECK (cardinality(fonte_ids) >= 1),
  criado_em timestamptz NOT NULL DEFAULT now(),
  CHECK (elo_id IS NOT NULL OR claim_id IS NOT NULL)
);

CREATE TABLE chat_private.relationship_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  origem text NOT NULL CHECK (length(btrim(origem)) > 0),
  destino text NOT NULL CHECK (length(btrim(destino)) > 0),
  tipo text,
  periodo text,
  afirmacao text NOT NULL CHECK (length(btrim(afirmacao)) > 0),
  limite text,
  confianca text CHECK (confianca IS NULL OR confianca IN ('baixa', 'media', 'alta')),
  estado text,
  fonte_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  revisor text,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_private.actor_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ator text NOT NULL CHECK (length(btrim(ator)) > 0),
  assunto text NOT NULL CHECK (length(btrim(assunto)) > 0),
  posicao text NOT NULL CHECK (length(btrim(posicao)) > 0),
  data_ref text,
  evidencia text,
  posicao_anterior text,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_private.narrative_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pauta text NOT NULL CHECK (length(btrim(pauta)) > 0),
  prompt_versao text,
  modelo text,
  tese text,
  resultado jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(resultado) = 'object'),
  custo numeric,
  avaliacao text,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_private.script_scenes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid REFERENCES chat_private.narrative_runs (id),
  ordem integer NOT NULL CHECK (ordem >= 1),
  bloco text,
  duracao_s integer CHECK (duracao_s IS NULL OR duracao_s >= 0),
  fala text NOT NULL CHECK (length(btrim(fala)) > 0),
  afirmacoes text[] NOT NULL DEFAULT ARRAY[]::text[],
  fonte_ids text[] NOT NULL DEFAULT ARRAY[]::text[],
  recorte text,
  imagem text,
  epoca text,
  criado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE chat_private.news_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_private.news_entity_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_private.narrative_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_private.hypotheses ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_private.hypothesis_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_private.relationship_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_private.actor_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_private.narrative_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_private.script_scenes ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'news_items',
    'news_entity_links',
    'narrative_claims',
    'hypotheses',
    'hypothesis_evidence',
    'relationship_candidates',
    'actor_positions',
    'narrative_runs',
    'script_scenes'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE chat_private.%I FROM PUBLIC, anon, authenticated, chat_fn, chat_writer', t);
  END LOOP;
END $$;

CREATE FUNCTION chat_private.hypothesis_get(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
DECLARE
  v jsonb;
BEGIN
  IF p_id IS NULL THEN
    RAISE EXCEPTION 'hypothesis_get_invalido';
  END IF;
  SELECT jsonb_build_object(
    'id', h.id,
    'tese', h.tese,
    'rotulo', h.rotulo,
    'mecanismo', h.mecanismo,
    'motivo', h.motivo,
    'beneficiarios', to_jsonb(h.beneficiarios),
    'confianca', h.confianca,
    'justificativa', h.justificativa,
    'previsao', h.previsao,
    'condicao_refutacao', h.condicao_refutacao,
    'estado', h.estado,
    'versao', h.versao,
    'ancoras', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', e.id,
        'elo_id', e.elo_id,
        'claim_id', e.claim_id,
        'natureza', e.natureza,
        'peso', e.peso,
        'justificativa', e.justificativa,
        'fonte_ids', to_jsonb(e.fonte_ids),
        'enunciado', c.enunciado
      ) ORDER BY e.criado_em)
      FROM chat_private.hypothesis_evidence e
      LEFT JOIN chat_private.narrative_claims c ON c.id = e.claim_id
      WHERE e.hypothesis_id = h.id
    ), '[]'::jsonb)
  )
  INTO v
  FROM chat_private.hypotheses h
  WHERE h.id = p_id;
  RETURN v;
END $$;

CREATE FUNCTION chat_private.hypothesis_save(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
DECLARE
  v_id uuid;
  v_ancora jsonb;
  v_claim uuid;
  v_fontes text[];
  v_elo text;
  v_enunciado text;
  v_beneficiarios text[];
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'hypothesis_save_invalido';
  END IF;
  IF coalesce(btrim(p_payload->>'tese'), '') = ''
     OR coalesce(btrim(p_payload->>'rotulo'), '') = ''
     OR coalesce(btrim(p_payload->>'mecanismo'), '') = ''
     OR coalesce(btrim(p_payload->>'previsao'), '') = ''
     OR coalesce(btrim(p_payload->>'condicao_refutacao'), '') = ''
     OR jsonb_typeof(p_payload->'ancoras') IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_payload->'ancoras') < 1 THEN
    RAISE EXCEPTION 'hypothesis_save_invalido';
  END IF;
  IF jsonb_exists(p_payload, 'confianca') AND (p_payload->>'confianca') NOT IN ('baixa', 'media', 'alta') THEN
    RAISE EXCEPTION 'hypothesis_save_invalido';
  END IF;
  IF jsonb_exists(p_payload, 'estado') AND (p_payload->>'estado') NOT IN ('aberta', 'reforcada', 'enfraquecida', 'refutada') THEN
    RAISE EXCEPTION 'hypothesis_save_invalido';
  END IF;
  IF jsonb_typeof(p_payload->'beneficiarios') = 'array' THEN
    v_beneficiarios := ARRAY(SELECT jsonb_array_elements_text(p_payload->'beneficiarios'));
  ELSE
    v_beneficiarios := ARRAY[]::text[];
  END IF;

  INSERT INTO chat_private.hypotheses (
    tese, rotulo, mecanismo, motivo, beneficiarios, confianca, justificativa,
    previsao, condicao_refutacao, estado, versao
  ) VALUES (
    p_payload->>'tese',
    p_payload->>'rotulo',
    p_payload->>'mecanismo',
    NULLIF(p_payload->>'motivo', ''),
    v_beneficiarios,
    COALESCE(p_payload->>'confianca', 'baixa'),
    NULLIF(p_payload->>'justificativa', ''),
    p_payload->>'previsao',
    p_payload->>'condicao_refutacao',
    COALESCE(p_payload->>'estado', 'aberta'),
    COALESCE(NULLIF(p_payload->>'versao', '')::integer, 1)
  )
  RETURNING id INTO v_id;

  FOR v_ancora IN SELECT value FROM jsonb_array_elements(p_payload->'ancoras')
  LOOP
    v_elo := NULLIF(btrim(v_ancora->>'elo_id'), '');
    v_enunciado := NULLIF(btrim(v_ancora->>'enunciado'), '');
    IF v_elo IS NULL AND v_enunciado IS NULL THEN
      RAISE EXCEPTION 'hypothesis_save_invalido';
    END IF;
    IF jsonb_typeof(v_ancora->'fonte_ids') IS DISTINCT FROM 'array'
       OR jsonb_array_length(v_ancora->'fonte_ids') < 1 THEN
      RAISE EXCEPTION 'hypothesis_save_invalido';
    END IF;
    IF jsonb_exists(v_ancora, 'natureza') AND (v_ancora->>'natureza') NOT IN ('apoio', 'contra', 'neutro') THEN
      RAISE EXCEPTION 'hypothesis_save_invalido';
    END IF;
    v_fontes := ARRAY(SELECT jsonb_array_elements_text(v_ancora->'fonte_ids'));
    v_claim := NULL;
    IF v_enunciado IS NOT NULL THEN
      INSERT INTO chat_private.narrative_claims (
        enunciado, tipo, sujeito, objeto, data_ref, relacao_id, fonte_id, localizador
      ) VALUES (
        v_enunciado,
        NULLIF(v_ancora->>'tipo', ''),
        NULLIF(v_ancora->>'sujeito', ''),
        NULLIF(v_ancora->>'objeto', ''),
        NULLIF(v_ancora->>'data', ''),
        v_elo,
        v_fontes[1],
        NULLIF(v_ancora->>'localizador', '')
      )
      RETURNING id INTO v_claim;
    END IF;
    INSERT INTO chat_private.hypothesis_evidence (
      hypothesis_id, claim_id, elo_id, natureza, peso, justificativa, fonte_ids
    ) VALUES (
      v_id,
      v_claim,
      v_elo,
      COALESCE(NULLIF(v_ancora->>'natureza', ''), 'apoio'),
      NULLIF(v_ancora->>'peso', '')::numeric,
      NULLIF(v_ancora->>'justificativa', ''),
      v_fontes
    );
  END LOOP;

  RETURN chat_private.hypothesis_get(v_id);
END $$;

CREATE FUNCTION chat_private.narrative_run_save(p_payload jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
DECLARE
  v_id uuid;
  v_cena jsonb;
  v_ordem integer := 0;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
     OR coalesce(btrim(p_payload->>'pauta'), '') = '' THEN
    RAISE EXCEPTION 'narrative_run_save_invalido';
  END IF;
  INSERT INTO chat_private.narrative_runs (
    pauta, prompt_versao, modelo, tese, resultado, custo, avaliacao
  ) VALUES (
    p_payload->>'pauta',
    NULLIF(p_payload->>'prompt_versao', ''),
    NULLIF(p_payload->>'modelo', ''),
    NULLIF(p_payload->>'tese', ''),
    CASE
      WHEN jsonb_typeof(p_payload->'resultado') = 'object' THEN p_payload->'resultado'
      ELSE '{}'::jsonb
    END,
    NULLIF(p_payload->>'custo', '')::numeric,
    NULLIF(p_payload->>'avaliacao', '')
  )
  RETURNING id INTO v_id;

  IF jsonb_typeof(p_payload->'cenas') = 'array' THEN
    FOR v_cena IN SELECT value FROM jsonb_array_elements(p_payload->'cenas')
    LOOP
      v_ordem := v_ordem + 1;
      IF coalesce(btrim(v_cena->>'fala'), '') = '' THEN
        RAISE EXCEPTION 'narrative_run_save_invalido';
      END IF;
      INSERT INTO chat_private.script_scenes (
        run_id, ordem, bloco, duracao_s, fala, afirmacoes, fonte_ids, recorte, imagem, epoca
      ) VALUES (
        v_id,
        COALESCE(NULLIF(v_cena->>'ordem', '')::integer, v_ordem),
        NULLIF(v_cena->>'bloco', ''),
        NULLIF(v_cena->>'duracao_s', '')::integer,
        v_cena->>'fala',
        CASE
          WHEN jsonb_typeof(v_cena->'afirmacoes') = 'array'
            THEN ARRAY(SELECT jsonb_array_elements_text(v_cena->'afirmacoes'))
          ELSE ARRAY[]::text[]
        END,
        CASE
          WHEN jsonb_typeof(v_cena->'fonte_ids') = 'array'
            THEN ARRAY(SELECT jsonb_array_elements_text(v_cena->'fonte_ids'))
          ELSE ARRAY[]::text[]
        END,
        NULLIF(v_cena->>'recorte', ''),
        NULLIF(v_cena->>'imagem', ''),
        NULLIF(v_cena->>'epoca', '')
      );
    END LOOP;
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION chat_private.news_item_save(p_payload jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
     OR coalesce(btrim(p_payload->>'titulo'), '') = '' THEN
    RAISE EXCEPTION 'news_item_save_invalido';
  END IF;
  INSERT INTO chat_private.news_items (
    titulo, data_fato, publicado_em, veiculo, url, radar_id, resumo, conteudo_hash
  ) VALUES (
    p_payload->>'titulo',
    NULLIF(p_payload->>'data_fato', '')::date,
    NULLIF(p_payload->>'publicado_em', '')::timestamptz,
    NULLIF(p_payload->>'veiculo', ''),
    NULLIF(p_payload->>'url', ''),
    NULLIF(p_payload->>'radar_id', ''),
    NULLIF(p_payload->>'resumo', ''),
    NULLIF(p_payload->>'conteudo_hash', '')
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION chat_private.relationship_candidate_save(p_payload jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
     OR coalesce(btrim(p_payload->>'origem'), '') = ''
     OR coalesce(btrim(p_payload->>'destino'), '') = ''
     OR coalesce(btrim(p_payload->>'afirmacao'), '') = '' THEN
    RAISE EXCEPTION 'relationship_candidate_save_invalido';
  END IF;
  INSERT INTO chat_private.relationship_candidates (
    origem, destino, tipo, periodo, afirmacao, limite, confianca, estado, fonte_ids, revisor
  ) VALUES (
    p_payload->>'origem',
    p_payload->>'destino',
    NULLIF(p_payload->>'tipo', ''),
    NULLIF(p_payload->>'periodo', ''),
    p_payload->>'afirmacao',
    NULLIF(p_payload->>'limite', ''),
    NULLIF(p_payload->>'confianca', ''),
    NULLIF(p_payload->>'estado', ''),
    CASE
      WHEN jsonb_typeof(p_payload->'fonte_ids') = 'array'
        THEN ARRAY(SELECT jsonb_array_elements_text(p_payload->'fonte_ids'))
      ELSE ARRAY[]::text[]
    END,
    NULLIF(p_payload->>'revisor', '')
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION chat_private.actor_position_save(p_payload jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
     OR coalesce(btrim(p_payload->>'ator'), '') = ''
     OR coalesce(btrim(p_payload->>'assunto'), '') = ''
     OR coalesce(btrim(p_payload->>'posicao'), '') = '' THEN
    RAISE EXCEPTION 'actor_position_save_invalido';
  END IF;
  INSERT INTO chat_private.actor_positions (
    ator, assunto, posicao, data_ref, evidencia, posicao_anterior
  ) VALUES (
    p_payload->>'ator',
    p_payload->>'assunto',
    p_payload->>'posicao',
    NULLIF(p_payload->>'data_ref', ''),
    NULLIF(p_payload->>'evidencia', ''),
    NULLIF(p_payload->>'posicao_anterior', '')
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'chat_private'
      AND p.proname IN (
        'hypothesis_get',
        'hypothesis_save',
        'narrative_run_save',
        'news_item_save',
        'relationship_candidate_save',
        'actor_position_save'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, chat_writer', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO chat_fn', f);
  END LOOP;
END $$;

INSERT INTO public.schema_migrations (version, name)
VALUES ('018', 'Hipóteses, âncoras e rodadas narrativas em chat_private')
ON CONFLICT (version) DO NOTHING;

COMMIT;
