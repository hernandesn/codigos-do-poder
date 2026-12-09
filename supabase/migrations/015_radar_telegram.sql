-- 015: radar diário no Telegram. Só aditiva.
-- Produção já tem a 014 (telegram_session_reopen), que não está neste repositório.
-- Não altera tabelas, funções, políticas nem grants das migrações 001–014.
-- O envio aos assinantes continua fechado na aplicação (RADAR_ENVIO_LIGADO / RADAR_FASE2_ASSINANTES).
-- Rollback futuro, não executado aqui:
-- BEGIN;
-- DROP FUNCTION IF EXISTS chat_private.radar_envio_fim(date, bigint, text, integer);
-- DROP FUNCTION IF EXISTS chat_private.radar_envio_progresso(date, bigint, integer);
-- DROP FUNCTION IF EXISTS chat_private.radar_envio_claim(date, bigint);
-- DROP FUNCTION IF EXISTS chat_private.radar_assinantes_ativos(integer);
-- DROP FUNCTION IF EXISTS chat_private.radar_recusas(bigint[]);
-- DROP FUNCTION IF EXISTS chat_private.radar_telegram_ids_de_usuarios(uuid[]);
-- DROP FUNCTION IF EXISTS chat_private.radar_get(date);
-- DROP FUNCTION IF EXISTS chat_private.radar_store(date, jsonb, text);
-- DROP FUNCTION IF EXISTS chat_private.radar_unsubscribe(bigint, bigint);
-- DROP FUNCTION IF EXISTS chat_private.radar_subscribe(bigint, bigint);
-- DROP TABLE IF EXISTS chat_private.radar_envios;
-- DROP TABLE IF EXISTS chat_private.radar_diario;
-- DROP TABLE IF EXISTS chat_private.radar_assinantes;
-- COMMIT;

BEGIN;

CREATE TABLE chat_private.radar_assinantes (
  chat_id bigint PRIMARY KEY CHECK (chat_id > 0),
  telegram_user_id bigint NOT NULL CHECK (telegram_user_id > 0),
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX radar_assinantes_ativos_idx
  ON chat_private.radar_assinantes (criado_em, chat_id)
  WHERE ativo;

CREATE TABLE chat_private.radar_diario (
  dia date PRIMARY KEY,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  recebido_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_private.radar_envios (
  dia date NOT NULL,
  chat_id bigint NOT NULL CHECK (chat_id > 0),
  estado text NOT NULL CHECK (estado IN ('enviando', 'enviado', 'falha')),
  partes_enviadas integer NOT NULL DEFAULT 0 CHECK (partes_enviadas >= 0),
  tentativas integer NOT NULL DEFAULT 1 CHECK (tentativas >= 1),
  iniciado_em timestamptz NOT NULL DEFAULT now(),
  concluido_em timestamptz,
  PRIMARY KEY (dia, chat_id)
);

ALTER TABLE chat_private.radar_assinantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_private.radar_diario ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_private.radar_envios ENABLE ROW LEVEL SECURITY;

-- Sem policy: o dono da migração bypassa a RLS; os demais papéis não recebem grant.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['radar_assinantes', 'radar_diario', 'radar_envios'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE chat_private.%I FROM PUBLIC, anon, authenticated, chat_fn, chat_writer', t);
  END LOOP;
END $$;

CREATE FUNCTION chat_private.radar_subscribe(p_chat bigint, p_user bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
BEGIN
  IF p_chat IS NULL OR p_chat <= 0 OR p_user IS NULL OR p_user <= 0 THEN
    RETURN false;
  END IF;
  INSERT INTO chat_private.radar_assinantes AS a (chat_id, telegram_user_id, ativo, atualizado_em)
  VALUES (p_chat, p_user, true, now())
  ON CONFLICT (chat_id) DO UPDATE
    SET telegram_user_id = EXCLUDED.telegram_user_id,
        ativo = true,
        atualizado_em = now();
  RETURN true;
END $$;

-- Recusa explícita: grava ativo=false mesmo sem linha prévia.
CREATE FUNCTION chat_private.radar_unsubscribe(p_chat bigint, p_user bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
BEGIN
  IF p_chat IS NULL OR p_chat <= 0 OR p_user IS NULL OR p_user <= 0 THEN
    RETURN false;
  END IF;
  INSERT INTO chat_private.radar_assinantes AS a (chat_id, telegram_user_id, ativo, atualizado_em)
  VALUES (p_chat, p_user, false, now())
  ON CONFLICT (chat_id) DO UPDATE
    SET telegram_user_id = EXCLUDED.telegram_user_id,
        ativo = false,
        atualizado_em = now();
  RETURN true;
END $$;

-- inserido | igual | atualizado | bloqueado.
-- Igual (mesmo sha) não regrava, mesmo que o dia já tenha envio.
-- Sha diferente com envio do dia não substitui o texto já encaminhado.
CREATE FUNCTION chat_private.radar_store(p_dia date, p_payload jsonb, p_sha text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
DECLARE v_sha text;
BEGIN
  IF p_dia IS NULL OR p_payload IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
     OR p_sha IS NULL OR p_sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'radar_store_invalido';
  END IF;
  -- Mesma chave de radar_envio_claim. Segura o EXISTS e o UPDATE: um claim
  -- concorrente não grava envio no meio e ainda deixa trocar o payload.
  PERFORM pg_advisory_xact_lock(hashtextextended('radar-dia:' || p_dia::text, 0));
  SELECT payload_sha256 INTO v_sha FROM chat_private.radar_diario WHERE dia = p_dia;
  IF v_sha IS NOT NULL AND v_sha = p_sha THEN
    RETURN 'igual';
  END IF;
  IF EXISTS (SELECT 1 FROM chat_private.radar_envios WHERE dia = p_dia) THEN
    RETURN 'bloqueado';
  END IF;
  IF v_sha IS NULL THEN
    INSERT INTO chat_private.radar_diario (dia, payload, payload_sha256)
    VALUES (p_dia, p_payload, p_sha);
    RETURN 'inserido';
  END IF;
  UPDATE chat_private.radar_diario
    SET payload = p_payload, payload_sha256 = p_sha, recebido_em = now()
    WHERE dia = p_dia;
  RETURN 'atualizado';
END $$;

CREATE FUNCTION chat_private.radar_get(p_dia date)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
  SELECT payload FROM chat_private.radar_diario WHERE dia = p_dia;
$$;

-- Allowlist da fase 1: o chat sai do vínculo, não de uma lista solta de ids.
CREATE FUNCTION chat_private.radar_telegram_ids_de_usuarios(p_users uuid[])
RETURNS bigint[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
  SELECT coalesce(
    (SELECT array_agg(l.telegram_id ORDER BY l.telegram_id)
     FROM chat_private.telegram_links l
     WHERE p_users IS NOT NULL AND l.user_id = ANY (p_users)),
    ARRAY[]::bigint[]
  );
$$;

CREATE FUNCTION chat_private.radar_recusas(p_chats bigint[])
RETURNS bigint[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
  SELECT coalesce(
    (SELECT array_agg(a.chat_id ORDER BY a.chat_id)
     FROM chat_private.radar_assinantes a
     WHERE p_chats IS NOT NULL AND a.chat_id = ANY (p_chats) AND a.ativo = false),
    ARRAY[]::bigint[]
  );
$$;

CREATE FUNCTION chat_private.radar_assinantes_ativos(p_limit integer)
RETURNS bigint[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
DECLARE v bigint[];
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 500 THEN
    RAISE EXCEPTION 'limite_invalido';
  END IF;
  SELECT coalesce(array_agg(s.chat_id ORDER BY s.criado_em, s.chat_id), ARRAY[]::bigint[])
    INTO v
  FROM (
    SELECT chat_id, criado_em
    FROM chat_private.radar_assinantes
    WHERE ativo
    ORDER BY criado_em, chat_id
    LIMIT p_limit
  ) s;
  RETURN v;
END $$;

-- -1 = não enviar (já enviado ou já em 'enviando').
-- Caso contrário devolve partes_enviadas e marca 'enviando'.
-- Falha anterior retoma do trecho gravado e soma uma tentativa.
-- 'enviando' travado não é reenviado: at-most-once.
CREATE FUNCTION chat_private.radar_envio_claim(p_dia date, p_chat bigint)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
DECLARE v_estado text;
DECLARE v_partes integer;
BEGIN
  IF p_dia IS NULL OR p_chat IS NULL OR p_chat <= 0 THEN
    RETURN -1;
  END IF;
  -- Mesma chave de radar_store, antes de ler ou gravar o envio.
  PERFORM pg_advisory_xact_lock(hashtextextended('radar-dia:' || p_dia::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('radar-envio:' || p_dia::text || ':' || p_chat::text, 0));
  SELECT estado, partes_enviadas INTO v_estado, v_partes
    FROM chat_private.radar_envios
    WHERE dia = p_dia AND chat_id = p_chat
    FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO chat_private.radar_envios (dia, chat_id, estado, partes_enviadas, tentativas)
    VALUES (p_dia, p_chat, 'enviando', 0, 1);
    RETURN 0;
  END IF;
  IF v_estado = 'enviado' OR v_estado = 'enviando' THEN
    RETURN -1;
  END IF;
  UPDATE chat_private.radar_envios
    SET estado = 'enviando',
        tentativas = tentativas + 1,
        iniciado_em = now(),
        concluido_em = NULL
    WHERE dia = p_dia AND chat_id = p_chat;
  RETURN v_partes;
END $$;

CREATE FUNCTION chat_private.radar_envio_progresso(p_dia date, p_chat bigint, p_partes integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
BEGIN
  IF p_dia IS NULL OR p_chat IS NULL OR p_chat <= 0 OR p_partes IS NULL OR p_partes < 0 OR p_partes > 100 THEN
    RAISE EXCEPTION 'progresso_invalido';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('radar-envio:' || p_dia::text || ':' || p_chat::text, 0));
  UPDATE chat_private.radar_envios
    SET partes_enviadas = p_partes
    WHERE dia = p_dia AND chat_id = p_chat AND estado = 'enviando' AND p_partes >= partes_enviadas;
END $$;

CREATE FUNCTION chat_private.radar_envio_fim(p_dia date, p_chat bigint, p_estado text, p_partes integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
BEGIN
  IF p_estado IS DISTINCT FROM 'enviado' AND p_estado IS DISTINCT FROM 'falha' THEN
    RAISE EXCEPTION 'estado_invalido';
  END IF;
  IF p_dia IS NULL OR p_chat IS NULL OR p_chat <= 0 OR p_partes IS NULL OR p_partes < 0 OR p_partes > 100 THEN
    RAISE EXCEPTION 'fim_invalido';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('radar-envio:' || p_dia::text || ':' || p_chat::text, 0));
  UPDATE chat_private.radar_envios
    SET estado = p_estado,
        partes_enviadas = p_partes,
        concluido_em = now()
    WHERE dia = p_dia AND chat_id = p_chat AND estado = 'enviando';
END $$;

-- EXECUTE só para chat_fn. Nomes novos; não mexe nas funções telegram_*.
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'chat_private'
      AND p.proname IN (
        'radar_subscribe',
        'radar_unsubscribe',
        'radar_store',
        'radar_get',
        'radar_telegram_ids_de_usuarios',
        'radar_recusas',
        'radar_assinantes_ativos',
        'radar_envio_claim',
        'radar_envio_progresso',
        'radar_envio_fim'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, chat_writer', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO chat_fn', f);
  END LOOP;
END $$;

COMMIT;
