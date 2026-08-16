CREATE OR REPLACE FUNCTION public.get_or_create_public_client_profile(
  p_email text DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_phone text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_auth_id text := auth.uid()::text;
  v_auth_email text := lower(NULLIF(COALESCE(auth.jwt() ->> 'email', p_email), ''));
  v_name text := COALESCE(NULLIF(trim(p_name), ''), split_part(COALESCE(v_auth_email, 'cliente'), '@', 1), 'Cliente');
  v_phone text := COALESCE(p_phone, '');
  v_client public.clients%ROWTYPE;
BEGIN
  IF v_auth_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sessão expirada.');
  END IF;

  SELECT *
    INTO v_client
  FROM public.clients
  WHERE "authUserId" = v_auth_id
  ORDER BY "updatedAt" DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object('success', true, 'client', to_jsonb(v_client));
  END IF;

  IF v_auth_email IS NOT NULL THEN
    SELECT *
      INTO v_client
    FROM public.clients
    WHERE lower(email) = v_auth_email
    ORDER BY
      CASE WHEN "authUserId" IS NULL THEN 0 ELSE 1 END,
      "updatedAt" DESC
    LIMIT 1;

    IF FOUND THEN
      IF v_client."authUserId" IS NULL THEN
        UPDATE public.clients
        SET
          "authUserId" = v_auth_id,
          name = COALESCE(NULLIF(v_client.name, ''), v_name),
          phone = COALESCE(NULLIF(v_client.phone, ''), v_phone),
          status = CASE WHEN v_client.status = 'LEAD' THEN 'ACTIVE'::public."ClientStatus" ELSE v_client.status END,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE id = v_client.id
        RETURNING * INTO v_client;

        RETURN jsonb_build_object('success', true, 'client', to_jsonb(v_client), 'claimed', true);
      END IF;

      RETURN jsonb_build_object(
        'success', false,
        'message', 'Este e-mail já está vinculado a outro acesso.'
      );
    END IF;
  END IF;

  INSERT INTO public.clients (
    id,
    name,
    email,
    phone,
    company,
    status,
    "monthlyValue",
    "setupValue",
    "totalValue",
    "monthsActive",
    "authUserId",
    "updatedAt"
  )
  VALUES (
    gen_random_uuid()::text,
    v_name,
    COALESCE(v_auth_email, v_auth_id || '@cliente.local'),
    v_phone,
    '',
    'ACTIVE'::public."ClientStatus",
    0,
    0,
    0,
    0,
    v_auth_id,
    CURRENT_TIMESTAMP
  )
  RETURNING * INTO v_client;

  RETURN jsonb_build_object('success', true, 'client', to_jsonb(v_client), 'created', true);
EXCEPTION
  WHEN unique_violation THEN
    SELECT *
      INTO v_client
    FROM public.clients
    WHERE "authUserId" = v_auth_id
       OR (v_auth_email IS NOT NULL AND lower(email) = v_auth_email AND "authUserId" IS NULL)
    ORDER BY "updatedAt" DESC
    LIMIT 1;

    IF FOUND AND v_client."authUserId" IS NULL THEN
      UPDATE public.clients
      SET "authUserId" = v_auth_id, "updatedAt" = CURRENT_TIMESTAMP
      WHERE id = v_client.id
      RETURNING * INTO v_client;
    END IF;

    IF FOUND AND v_client."authUserId" = v_auth_id THEN
      RETURN jsonb_build_object('success', true, 'client', to_jsonb(v_client), 'recovered', true);
    END IF;

    RETURN jsonb_build_object('success', false, 'message', 'Não foi possível vincular o perfil do cliente.');
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_or_create_public_client_profile(text, text, text) TO authenticated;
