-- Executado somente pelo harness local descartável. Não aponta para produção.
DO $$
DECLARE
  a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  c uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  sha_a text := repeat('a', 64);
  sha_b text := repeat('b', 64);
  sha_c text := repeat('c', 64);
  dia_alvo date := DATE '2026-12-08';
  outro date := DATE '2026-12-09';
  ids bigint[];
  rec bigint[];
  ativos bigint[];
  n integer;
  t text;
  def_store text;
  def_claim text;
BEGIN
  IF NOT (
    SELECT relrowsecurity FROM pg_class WHERE oid = 'chat_private.radar_assinantes'::regclass
  ) OR NOT (
    SELECT relrowsecurity FROM pg_class WHERE oid = 'chat_private.radar_diario'::regclass
  ) OR NOT (
    SELECT relrowsecurity FROM pg_class WHERE oid = 'chat_private.radar_envios'::regclass
  ) THEN
    RAISE EXCEPTION 'rls desligada';
  END IF;

  FOREACH t IN ARRAY ARRAY['radar_assinantes', 'radar_diario', 'radar_envios'] LOOP
    IF has_table_privilege('anon', format('chat_private.%I', t), 'SELECT,INSERT,UPDATE,DELETE')
       OR has_table_privilege('authenticated', format('chat_private.%I', t), 'SELECT,INSERT,UPDATE,DELETE')
       OR has_table_privilege('chat_fn', format('chat_private.%I', t), 'SELECT,INSERT,UPDATE,DELETE')
       OR has_table_privilege('chat_writer', format('chat_private.%I', t), 'SELECT,INSERT,UPDATE,DELETE') THEN
      RAISE EXCEPTION 'grant direto em %', t;
    END IF;
  END LOOP;

  IF NOT chat_private.radar_subscribe(10, 20) OR NOT chat_private.radar_subscribe(10, 20) THEN
    RAISE EXCEPTION 'subscribe idempotente';
  END IF;
  IF (SELECT count(*) FROM chat_private.radar_assinantes WHERE chat_id = 10) <> 1
     OR (SELECT ativo FROM chat_private.radar_assinantes WHERE chat_id = 10) IS NOT TRUE THEN
    RAISE EXCEPTION 'subscribe duplicou ou desligou';
  END IF;
  IF chat_private.radar_subscribe(0, 20) OR chat_private.radar_subscribe(-1, 20) OR chat_private.radar_subscribe(20, 0) THEN
    RAISE EXCEPTION 'subscribe aceitou id inválido';
  END IF;

  -- Recusa explícita sem linha prévia.
  IF NOT chat_private.radar_unsubscribe(11, 21) THEN
    RAISE EXCEPTION 'unsubscribe sem linha';
  END IF;
  IF (SELECT ativo FROM chat_private.radar_assinantes WHERE chat_id = 11) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'recusa não gravou';
  END IF;
  IF NOT chat_private.radar_unsubscribe(11, 21) THEN
    RAISE EXCEPTION 'unsubscribe idempotente';
  END IF;
  IF (SELECT count(*) FROM chat_private.radar_assinantes WHERE chat_id = 11) <> 1 THEN
    RAISE EXCEPTION 'unsubscribe duplicou';
  END IF;
  -- SELECT em outro comando: a mesma sentença SQL não vê a escrita da função.
  IF NOT chat_private.radar_subscribe(11, 21) THEN
    RAISE EXCEPTION 'reativar depois da recusa';
  END IF;
  IF (SELECT ativo FROM chat_private.radar_assinantes WHERE chat_id = 11) IS NOT TRUE THEN
    RAISE EXCEPTION 'reativar depois da recusa';
  END IF;
  IF NOT chat_private.radar_unsubscribe(10, 20) THEN
    RAISE EXCEPTION 'desligar assinante existente';
  END IF;
  IF (SELECT ativo FROM chat_private.radar_assinantes WHERE chat_id = 10) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'desligar assinante existente';
  END IF;

  IF chat_private.radar_store(dia_alvo, '{"v":1}'::jsonb, sha_a) IS DISTINCT FROM 'inserido' THEN
    RAISE EXCEPTION 'store inserido';
  END IF;
  IF chat_private.radar_store(dia_alvo, '{"v":1}'::jsonb, sha_a) IS DISTINCT FROM 'igual' THEN
    RAISE EXCEPTION 'store igual';
  END IF;
  IF chat_private.radar_store(dia_alvo, '{"v":2}'::jsonb, sha_b) IS DISTINCT FROM 'atualizado' THEN
    RAISE EXCEPTION 'store atualizado';
  END IF;
  IF (SELECT payload_sha256 FROM chat_private.radar_diario WHERE dia = dia_alvo) IS DISTINCT FROM sha_b THEN
    RAISE EXCEPTION 'sha não atualizou';
  END IF;
  IF chat_private.radar_get(dia_alvo)->>'v' IS DISTINCT FROM '2' THEN
    RAISE EXCEPTION 'get';
  END IF;
  IF chat_private.radar_get(outro) IS NOT NULL THEN
    RAISE EXCEPTION 'get ausente';
  END IF;

  IF chat_private.radar_envio_claim(dia_alvo, 501) IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'claim novo';
  END IF;
  -- Depois do claim, sha diferente não troca o texto já encaminhável.
  IF chat_private.radar_store(dia_alvo, '{"v":8}'::jsonb, sha_c) IS DISTINCT FROM 'bloqueado' THEN
    RAISE EXCEPTION 'store apos claim';
  END IF;
  IF (SELECT payload_sha256 FROM chat_private.radar_diario WHERE dia = dia_alvo) IS DISTINCT FROM sha_b THEN
    RAISE EXCEPTION 'store apos claim alterou o sha';
  END IF;
  IF chat_private.radar_envio_claim(dia_alvo, 501) IS DISTINCT FROM -1 THEN
    RAISE EXCEPTION 'claim enquanto enviando';
  END IF;
  PERFORM chat_private.radar_envio_progresso(dia_alvo, 501, 1);
  IF (SELECT partes_enviadas FROM chat_private.radar_envios WHERE dia = dia_alvo AND chat_id = 501) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'progresso';
  END IF;
  -- Travado em enviando: não retoma e não reenvia a parte já marcada.
  IF chat_private.radar_envio_claim(dia_alvo, 501) IS DISTINCT FROM -1 THEN
    RAISE EXCEPTION 'claim concorrente';
  END IF;
  PERFORM chat_private.radar_envio_fim(dia_alvo, 501, 'falha', 1);
  IF chat_private.radar_envio_claim(dia_alvo, 501) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'retomada após falha';
  END IF;
  IF (SELECT tentativas FROM chat_private.radar_envios WHERE dia = dia_alvo AND chat_id = 501) IS DISTINCT FROM 2 THEN
    RAISE EXCEPTION 'tentativas';
  END IF;
  IF (SELECT estado FROM chat_private.radar_envios WHERE dia = dia_alvo AND chat_id = 501) IS DISTINCT FROM 'enviando' THEN
    RAISE EXCEPTION 'voltou a enviando';
  END IF;
  PERFORM chat_private.radar_envio_fim(dia_alvo, 501, 'enviado', 2);
  IF chat_private.radar_envio_claim(dia_alvo, 501) IS DISTINCT FROM -1 THEN
    RAISE EXCEPTION 'claim depois de enviado';
  END IF;

  -- Já há envio do dia: sha novo é bloqueado; o mesmo sha continua igual.
  IF chat_private.radar_store(dia_alvo, '{"v":3}'::jsonb, sha_c) IS DISTINCT FROM 'bloqueado' THEN
    RAISE EXCEPTION 'store bloqueado';
  END IF;
  IF (SELECT payload_sha256 FROM chat_private.radar_diario WHERE dia = dia_alvo) IS DISTINCT FROM sha_b THEN
    RAISE EXCEPTION 'bloqueado alterou o sha';
  END IF;
  IF chat_private.radar_store(dia_alvo, '{"v":2}'::jsonb, sha_b) IS DISTINCT FROM 'igual' THEN
    RAISE EXCEPTION 'igual depois do envio';
  END IF;
  -- Outro dia segue livre.
  IF chat_private.radar_store(outro, '{"v":9}'::jsonb, sha_a) IS DISTINCT FROM 'inserido' THEN
    RAISE EXCEPTION 'outro dia';
  END IF;

  BEGIN
    PERFORM chat_private.radar_store(dia_alvo, '[]'::jsonb, sha_a);
    RAISE EXCEPTION 'array deveria falhar';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'array deveria falhar' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM chat_private.radar_store(dia_alvo, '{"v":1}'::jsonb, 'nao-e-sha');
    RAISE EXCEPTION 'sha curto deveria falhar';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'sha curto deveria falhar' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM chat_private.radar_envio_fim(dia_alvo, 501, 'enviando', 1);
    RAISE EXCEPTION 'estado deveria falhar';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'estado deveria falhar' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM chat_private.radar_assinantes_ativos(0);
    RAISE EXCEPTION 'limite 0 deveria falhar';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'limite 0 deveria falhar' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM chat_private.radar_assinantes_ativos(501);
    RAISE EXCEPTION 'limite 501 deveria falhar';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'limite 501 deveria falhar' THEN RAISE; END IF;
  END;

  INSERT INTO auth.users VALUES (a), (b), (c);
  INSERT INTO chat_private.telegram_links (telegram_id, user_id) VALUES (9001, a), (9002, c);
  ids := chat_private.radar_telegram_ids_de_usuarios(ARRAY[a, b]::uuid[]);
  IF ids IS DISTINCT FROM ARRAY[9001]::bigint[] THEN
    RAISE EXCEPTION 'allowlist derivada %', ids;
  END IF;
  IF chat_private.radar_telegram_ids_de_usuarios(ARRAY[]::uuid[]) IS DISTINCT FROM ARRAY[]::bigint[] THEN
    RAISE EXCEPTION 'allowlist vazia';
  END IF;
  IF chat_private.radar_telegram_ids_de_usuarios(NULL::uuid[]) IS DISTINCT FROM ARRAY[]::bigint[] THEN
    RAISE EXCEPTION 'allowlist nula';
  END IF;

  rec := chat_private.radar_recusas(ARRAY[10, 11, 501]::bigint[]);
  IF rec IS DISTINCT FROM ARRAY[10]::bigint[] THEN
    RAISE EXCEPTION 'recusas %', rec;
  END IF;

  PERFORM chat_private.radar_subscribe(30, 40);
  PERFORM chat_private.radar_subscribe(31, 41);
  PERFORM chat_private.radar_subscribe(32, 42);
  UPDATE chat_private.radar_assinantes SET criado_em = timestamptz '2026-01-03' WHERE chat_id = 30;
  UPDATE chat_private.radar_assinantes SET criado_em = timestamptz '2026-01-01' WHERE chat_id = 31;
  UPDATE chat_private.radar_assinantes SET criado_em = timestamptz '2026-01-02' WHERE chat_id = 32;
  PERFORM chat_private.radar_unsubscribe(32, 42);
  ativos := chat_private.radar_assinantes_ativos(2);
  -- 31 (01/01, ativo), 30 (03/01, ativo). 32 recusou. 11 foi reativado e é mais recente.
  IF NOT (31 = ANY (ativos) AND 30 = ANY (ativos)) OR 32 = ANY (ativos) OR cardinality(ativos) <> 2 THEN
    RAISE EXCEPTION 'ativos %', ativos;
  END IF;
  IF (SELECT ativo FROM chat_private.radar_assinantes WHERE chat_id = 32) IS DISTINCT FROM false THEN
    RAISE EXCEPTION '32 deveria estar recusado';
  END IF;

  SELECT count(*) INTO n
  FROM pg_proc p
  JOIN pg_namespace ns ON ns.oid = p.pronamespace
  WHERE ns.nspname = 'chat_private' AND p.proname LIKE 'radar_%';
  IF n <> 10 THEN
    RAISE EXCEPTION 'contagem de funções %', n;
  END IF;

  def_store := pg_get_functiondef('chat_private.radar_store(date, jsonb, text)'::regprocedure);
  def_claim := pg_get_functiondef('chat_private.radar_envio_claim(date, bigint)'::regprocedure);
  IF position($chk$pg_advisory_xact_lock(hashtextextended('radar-dia:' || p_dia::text, 0))$chk$ IN def_store) = 0
     OR position($chk$pg_advisory_xact_lock(hashtextextended('radar-dia:' || p_dia::text, 0))$chk$ IN def_claim) = 0 THEN
    RAISE EXCEPTION 'trava compartilhada ausente';
  END IF;
  IF position('radar-dia:' IN def_claim) = 0
     OR position('radar-dia:' IN def_claim) > position('radar-envio:' IN def_claim) THEN
    RAISE EXCEPTION 'claim trava o chat antes do dia';
  END IF;
END $$;
