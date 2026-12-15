-- 019: lease pago por usuário e semáforo de 4 vagas (CHAT_LEASE_SLOTS).
-- Só aditiva. Não altera nem apaga paid_lease. RLS ligada. Sem grant a anon/authenticated.
-- Funções SECURITY DEFINER, search_path fixo, EXECUTE só para chat_fn.
-- Lease vencido (expires_at <= now) é reaproveitado. O teto diário de US$ 3 fica em budget_daily.

BEGIN;

CREATE TABLE chat_private.paid_lease_usuario (
  user_id uuid PRIMARY KEY,
  pedido_id uuid NOT NULL,
  acquired_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);

ALTER TABLE chat_private.paid_lease_usuario ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE chat_private.paid_lease_usuario FROM PUBLIC, anon, authenticated, chat_fn, chat_writer;

CREATE FUNCTION chat_private.chat_paid_acquire_usuario(p_user uuid, p_pedido uuid, p_hold interval)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
DECLARE
  v_n integer;
BEGIN
  IF p_user IS NULL OR p_pedido IS NULL OR p_hold IS NULL OR p_hold <= interval '0' THEN
    RETURN false;
  END IF;
  -- CHAT_LEASE_SLOTS = 4. Uma vaga por usuário.
  PERFORM pg_catalog.pg_advisory_xact_lock(19019);
  DELETE FROM chat_private.paid_lease_usuario
  WHERE expires_at <= clock_timestamp();
  IF EXISTS (
    SELECT 1
    FROM chat_private.paid_lease_usuario
    WHERE user_id = p_user
      AND expires_at > clock_timestamp()
  ) THEN
    RETURN false;
  END IF;
  SELECT count(*)::integer INTO v_n
  FROM chat_private.paid_lease_usuario
  WHERE expires_at > clock_timestamp();
  IF v_n >= 4 THEN
    RETURN false;
  END IF;
  INSERT INTO chat_private.paid_lease_usuario (user_id, pedido_id, acquired_at, expires_at)
  VALUES (p_user, p_pedido, clock_timestamp(), clock_timestamp() + p_hold);
  RETURN true;
END;
$$;

CREATE FUNCTION chat_private.chat_paid_release_usuario(p_pedido uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, chat_private
AS $$
BEGIN
  DELETE FROM chat_private.paid_lease_usuario
  WHERE pedido_id = p_pedido;
END;
$$;

DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'chat_private'
      AND p.proname IN ('chat_paid_acquire_usuario', 'chat_paid_release_usuario')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, chat_writer', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO chat_fn', f);
  END LOOP;
END $$;

INSERT INTO public.schema_migrations (version, name)
VALUES ('019', 'Lease pago por usuário com semáforo de 4 vagas')
ON CONFLICT (version) DO NOTHING;

COMMIT;
