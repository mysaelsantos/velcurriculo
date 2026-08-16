--
-- PostgreSQL database dump
--

-- Dumped from database version 17.6
-- Dumped by pg_dump version 17.9

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA IF NOT EXISTS public;


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: ClientStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ClientStatus" AS ENUM (
    'ACTIVE',
    'INACTIVE',
    'LEAD',
    'CHURNED'
);


--
-- Name: ContractStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ContractStatus" AS ENUM (
    'ACTIVE',
    'CANCELLED',
    'PENDING',
    'ENDED'
);


--
-- Name: EventType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."EventType" AS ENUM (
    'MEETING',
    'CALL',
    'PRESENTATION',
    'DEADLINE',
    'OTHER',
    'APPOINTMENT',
    'BLOCKED',
    'PERSONAL',
    'WORK',
    'DELIVERY'
);


--
-- Name: Priority; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."Priority" AS ENUM (
    'LOW',
    'MEDIUM',
    'HIGH'
);


--
-- Name: TaskStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."TaskStatus" AS ENUM (
    'TODO',
    'IN_PROGRESS',
    'IN_REVIEW',
    'DONE'
);


--
-- Name: TransactionStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."TransactionStatus" AS ENUM (
    'COMPLETED',
    'PENDING',
    'OVERDUE'
);


--
-- Name: TransactionType; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."TransactionType" AS ENUM (
    'INCOME',
    'EXPENSE',
    'COMMISSION'
);


--
-- Name: UserRole; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."UserRole" AS ENUM (
    'ADMIN',
    'MANAGER',
    'SALES',
    'SUPPORT',
    'BARBER',
    'ATTENDANT'
);


--
-- Name: VacationStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."VacationStatus" AS ENUM (
    'PENDING',
    'APPROVED',
    'REJECTED',
    'IN_PROGRESS',
    'COMPLETED'
);


--
-- Name: _booking_as_jsonb_array(jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public._booking_as_jsonb_array(p_value jsonb, p_default jsonb DEFAULT '[]'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql IMMUTABLE
    AS $$
BEGIN
  IF p_value IS NULL OR p_value = 'null'::jsonb THEN
    RETURN p_default;
  END IF;

  IF jsonb_typeof(p_value) = 'array' THEN
    RETURN p_value;
  END IF;

  IF jsonb_typeof(p_value) = 'string' THEN
    RETURN (p_value #>> '{}')::jsonb;
  END IF;

  RETURN p_default;
EXCEPTION WHEN OTHERS THEN
  RETURN p_default;
END;
$$;


--
-- Name: _booking_barber_available(text, text, text, text, text, text, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public._booking_barber_available(p_barber_id text, p_date_key text, p_start_time text, p_end_time text, p_unit_id text, p_exclude_event_id text DEFAULT NULL::text, p_exclude_group_id text DEFAULT NULL::text, p_default_start text DEFAULT '08:00'::text, p_default_end text DEFAULT '19:00'::text, p_default_break_start text DEFAULT ''::text, p_default_break_end text DEFAULT ''::text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_date date := p_date_key::date;
  v_day integer := extract(dow from p_date_key::date)::integer;
  v_start_min integer := public._booking_time_to_minutes(p_start_time);
  v_end_min integer := public._booking_time_to_minutes(p_end_time);
  v_schedule record;
BEGIN
  SELECT
    CASE
      WHEN ex.type = 'special_hours' THEN COALESCE(ex."startTime", ws."startTime", p_default_start)
      ELSE COALESCE(ws."startTime", p_default_start)
    END AS start_time,
    CASE
      WHEN ex.type = 'special_hours' THEN COALESCE(ex."endTime", ws."endTime", p_default_end)
      ELSE COALESCE(ws."endTime", p_default_end)
    END AS end_time,
    CASE
      WHEN ex.type = 'special_hours' THEN COALESCE(ex."breakStart", ws."breakStart", p_default_break_start)
      ELSE COALESCE(ws."breakStart", p_default_break_start)
    END AS break_start,
    CASE
      WHEN ex.type = 'special_hours' THEN COALESCE(ex."breakEnd", ws."breakEnd", p_default_break_end)
      ELSE COALESCE(ws."breakEnd", p_default_break_end)
    END AS break_end,
    COALESCE(ws."isOff", false) AS is_off,
    ex.type AS exception_type
  INTO v_schedule
  FROM (SELECT 1) seed
  LEFT JOIN LATERAL (
    SELECT *
    FROM public.work_schedules s
    WHERE s."dayOfWeek" = v_day
      AND (s."memberId"::text = p_barber_id OR s."teamMemberId"::text = p_barber_id)
    ORDER BY s."updatedAt" DESC NULLS LAST, s.id
    LIMIT 1
  ) ws ON true
  LEFT JOIN LATERAL (
    SELECT *
    FROM public.work_schedule_exceptions e
    WHERE e.date = v_date
      AND COALESCE(e.status, 'active') = 'active'
      AND (e."memberId"::text = p_barber_id OR e."teamMemberId"::text = p_barber_id)
    ORDER BY e."updatedAt" DESC NULLS LAST, e.id
    LIMIT 1
  ) ex ON true;

  IF v_schedule.exception_type IN ('day_off', 'blocked') OR v_schedule.is_off THEN
    RETURN false;
  END IF;

  IF v_start_min < public._booking_time_to_minutes(v_schedule.start_time)
     OR v_end_min > public._booking_time_to_minutes(v_schedule.end_time) THEN
    RETURN false;
  END IF;

  IF COALESCE(v_schedule.break_start, '') <> ''
     AND COALESCE(v_schedule.break_end, '') <> ''
     AND v_start_min < public._booking_time_to_minutes(v_schedule.break_end)
     AND v_end_min > public._booking_time_to_minutes(v_schedule.break_start) THEN
    RETURN false;
  END IF;

  RETURN NOT EXISTS (
    SELECT 1
    FROM public.calendar_events ce
    WHERE ce."barberId"::text = p_barber_id
      AND ce.date::date = v_date
      AND COALESCE(ce.status, 'confirmed') NOT IN ('cancelled', 'no_show')
      AND (p_unit_id IS NULL OR ce."unitId" IS NULL OR ce."unitId"::text = p_unit_id)
      AND (p_exclude_event_id IS NULL OR ce.id::text <> p_exclude_event_id)
      AND (p_exclude_group_id IS NULL OR COALESCE(ce."groupId", '') <> p_exclude_group_id)
      AND v_start_min < CASE
        WHEN COALESCE(ce."endTime", '') = '' THEN public._booking_time_to_minutes(ce."startTime") + COALESCE(ce.duration, 30)
        ELSE public._booking_time_to_minutes(ce."endTime")
      END
      AND v_end_min > public._booking_time_to_minutes(ce."startTime")
  );
END;
$$;


--
-- Name: _booking_minutes_to_time(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public._booking_minutes_to_time(p_minutes integer) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT lpad(((GREATEST(p_minutes, 0) / 60)::integer)::text, 2, '0')
      || ':'
      || lpad((GREATEST(p_minutes, 0) % 60)::text, 2, '0');
$$;


--
-- Name: _booking_time_to_minutes(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public._booking_time_to_minutes(p_time text) RETURNS integer
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT COALESCE(NULLIF(split_part(p_time, ':', 1), '')::integer, 0) * 60
       + COALESCE(NULLIF(split_part(p_time, ':', 2), '')::integer, 0);
$$;


--
-- Name: apply_comanda_stock_movements(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.apply_comanda_stock_movements(p_comanda_id uuid, p_created_by text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    item_row record;
    product_row record;
    movement_ref text;
    previous_stock integer;
    next_stock integer;
    applied_count integer := 0;
    skipped_count integer := 0;
begin
    for item_row in
        select *
        from public.comanda_items
        where "comandaId" = p_comanda_id
          and type = 'product'
    loop
        movement_ref := 'comanda-item:' || item_row.id::text;

        if exists (
            select 1
            from public.product_movements
            where "referenceId" = movement_ref
              and type = 'venda'
              and "reversedAt" is null
        ) then
            skipped_count := skipped_count + 1;
            continue;
        end if;

        select id, stock
        into product_row
        from public.products
        where id::text = item_row."itemId"
        for update;

        if not found then
            raise exception 'Produto % não encontrado para baixa da comanda %', item_row."itemId", p_comanda_id;
        end if;

        previous_stock := coalesce(product_row.stock, 0);
        next_stock := previous_stock - coalesce(item_row.quantity, 0);

        update public.products
        set stock = next_stock,
            "updatedAt" = now()
        where id = product_row.id;

        insert into public.product_movements (
            "productId",
            type,
            quantity,
            "previousStock",
            "newStock",
            reason,
            "referenceId",
            "createdBy"
        ) values (
            product_row.id,
            'venda',
            coalesce(item_row.quantity, 0),
            previous_stock,
            next_stock,
            'Baixa automática da comanda ' || p_comanda_id::text,
            movement_ref,
            p_created_by
        );

        applied_count := applied_count + 1;
    end loop;

    return jsonb_build_object('applied', applied_count, 'skipped', skipped_count);
end;
$$;


--
-- Name: barber_automation_enabled(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.barber_automation_enabled(_automation_id text) RETURNS boolean
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
  _enabled BOOLEAN;
BEGIN
  SELECT enabled INTO _enabled
  FROM push_automation_config
  WHERE id = _automation_id
  LIMIT 1;

  RETURN COALESCE(_enabled, true);
END;
$$;


--
-- Name: barber_automation_image(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.barber_automation_image(_automation_id text) RETURNS text
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
  _image TEXT;
BEGIN
  SELECT "imageUrl" INTO _image
  FROM push_automation_config
  WHERE id = _automation_id AND enabled = true
  LIMIT 1;

  RETURN NULLIF(_image, '');
END;
$$;


--
-- Name: barber_push_secret(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.barber_push_secret() RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  _secret TEXT;
BEGIN
  SELECT decrypted_secret INTO _secret
  FROM vault.decrypted_secrets
  WHERE name = 'push_api_secret'
  LIMIT 1;

  RETURN COALESCE(_secret, '');
EXCEPTION WHEN OTHERS THEN
  RETURN '';
END;
$$;


--
-- Name: barber_template_value(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.barber_template_value(_automation_id text, _fallback text) RETURNS text
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
  _template TEXT;
BEGIN
  SELECT "messageTemplate" INTO _template
  FROM push_automation_config
  WHERE id = _automation_id AND enabled = true
  LIMIT 1;

  RETURN COALESCE(_template, _fallback);
END;
$$;


--
-- Name: claim_legacy_client(text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.claim_legacy_client(p_phone text, p_email text, p_birthday text DEFAULT NULL::text, p_gender text DEFAULT NULL::text) RETURNS json
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  updated_count INTEGER;
  v_client_id TEXT;
  v_birthday TIMESTAMP;
BEGIN
  -- Bloquear chamadas sem autenticação (SECURITY DEFINER bypassa GRANT)
  IF auth.uid() IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'Autenticação necessária');
  END IF;

  -- Safe birthday parse: qualquer input inválido → NULL (nunca crasha)
  v_birthday := NULL;
  IF p_birthday IS NOT NULL AND p_birthday != '' THEN
    BEGIN
      v_birthday := p_birthday::TIMESTAMP;
    EXCEPTION WHEN OTHERS THEN
      v_birthday := NULL; -- Ignora data inválida
    END;
  END IF;

  -- Atualiza EXATAMENTE 1 registro (LIMIT 1 via subquery)
  UPDATE public.clients SET
    "authUserId" = auth.uid(),
    email = p_email,
    birthday = COALESCE(v_birthday, birthday),
    gender = CASE
      WHEN p_gender IS NOT NULL AND p_gender != ''
      THEN p_gender
      ELSE gender
    END,
    "updatedAt" = NOW()
  WHERE id = (
    SELECT id FROM public.clients
    WHERE phone = p_phone
      AND "authUserId" IS NULL
    LIMIT 1
  )
  RETURNING id INTO v_client_id;

  GET DIAGNOSTICS updated_count = ROW_COUNT;

  IF updated_count > 0 THEN
    RETURN json_build_object('success', true, 'clientId', v_client_id);
  ELSE
    RETURN json_build_object('success', false, 'error', 'Cliente já migrado ou telefone não encontrado');
  END IF;
END;
$$;


--
-- Name: create_calendar_booking_atomic(jsonb, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_calendar_booking_atomic(p_event jsonb, p_date_key text, p_no_preference boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_unit_id text := NULLIF(p_event->>'unitId', '');
  v_barber_id text := NULLIF(p_event->>'barberId', '');
  v_start_time text := p_event->>'startTime';
  v_duration integer := COALESCE(NULLIF(p_event->>'duration', '')::integer, 30);
  v_end_time text := COALESCE(NULLIF(p_event->>'endTime', ''), public._booking_minutes_to_time(public._booking_time_to_minutes(v_start_time) + v_duration));
  v_chosen record;
  v_service_ids jsonb := public._booking_as_jsonb_array(p_event->'serviceIds');
  v_service_slots jsonb := public._booking_as_jsonb_array(p_event->'serviceSlots', 'null'::jsonb);
  v_inserted public.calendar_events%rowtype;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('booking:' || COALESCE(v_unit_id, 'all') || ':' || p_date_key));

  IF v_start_time IS NULL THEN
    RETURN jsonb_build_object('success', false, 'errorCode', 'INVALID_PAYLOAD', 'message', 'Horario inicial ausente.');
  END IF;

  SELECT u.id, u.name
  INTO v_chosen
  FROM public.users u
  WHERE u.role::text = 'BARBER'
    AND (
      p_no_preference
      OR u.id::text = v_barber_id
    )
    AND (
      v_unit_id IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.unit_members um_any WHERE um_any."unitId"::text = v_unit_id)
      OR EXISTS (
        SELECT 1 FROM public.unit_members um
        WHERE um."userId"::text = u.id::text AND um."unitId"::text = v_unit_id
      )
    )
    AND public._booking_barber_available(
      u.id::text,
      p_date_key,
      v_start_time,
      v_end_time,
      v_unit_id,
      NULL,
      NULL,
      COALESCE(NULLIF(p_event->>'bookingDefaultStartTime', ''), '08:00'),
      COALESCE(NULLIF(p_event->>'bookingDefaultEndTime', ''), '19:00'),
      COALESCE(p_event->>'bookingDefaultBreakStart', ''),
      COALESCE(p_event->>'bookingDefaultBreakEnd', '')
    )
  ORDER BY
    CASE WHEN p_no_preference THEN (
      SELECT count(*)
      FROM public.calendar_events ce
      WHERE ce."barberId"::text = u.id::text
        AND COALESCE(ce.status, 'confirmed') NOT IN ('cancelled', 'no_show')
        AND ce.date >= (now() - interval '72 hours')
        AND ce.date <= now()
    ) ELSE 0 END,
    u.name,
    u.id
  LIMIT 1;

  IF v_chosen.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'errorCode', 'UNAVAILABLE', 'message', 'Horario indisponivel. Escolha outro horario.');
  END IF;

  IF v_service_slots IS NOT NULL AND v_service_slots <> 'null'::jsonb AND jsonb_typeof(v_service_slots) = 'array' THEN
    SELECT jsonb_agg(
      jsonb_set(
        jsonb_set(slot, '{barberId}', to_jsonb(v_chosen.id), true),
        '{barberName}', to_jsonb(v_chosen.name), true
      )
    )
    INTO v_service_slots
    FROM jsonb_array_elements(v_service_slots) AS slot;
  ELSE
    v_service_slots := NULL;
  END IF;

  INSERT INTO public.calendar_events (
    id, title, type, "startTime", "endTime", date, "clientName", observation, color,
    "barberId", "barberName", "serviceId", "serviceName", duration, "unitId",
    "clientId", source, status, "serviceIds", "serviceSlots", "finalPrice",
    "couponCode", "usedReferralCredit", "usedInPlan", "feedPostId", "feedSource",
    "createdAt", "updatedAt"
  )
  VALUES (
    COALESCE(NULLIF(p_event->>'id', ''), gen_random_uuid()::text),
    COALESCE(NULLIF(p_event->>'title', ''), 'Agendamento'),
    COALESCE(NULLIF(p_event->>'type', ''), 'APPOINTMENT')::public."EventType",
    v_start_time,
    v_end_time,
    p_date_key::date::timestamp,
    NULLIF(COALESCE(p_event->>'clientName', p_event->>'client'), ''),
    NULLIF(p_event->>'observation', ''),
    NULLIF(p_event->>'color', ''),
    v_chosen.id,
    v_chosen.name,
    NULLIF(p_event->>'serviceId', ''),
    NULLIF(p_event->>'serviceName', ''),
    v_duration,
    v_unit_id,
    NULLIF(p_event->>'clientId', ''),
    COALESCE(NULLIF(p_event->>'source', ''), 'app'),
    COALESCE(NULLIF(p_event->>'status', ''), 'confirmed'),
    v_service_ids,
    v_service_slots,
    NULLIF(p_event->>'finalPrice', '')::numeric,
    NULLIF(p_event->>'couponCode', ''),
    COALESCE((p_event->>'usedReferralCredit')::boolean, false),
    COALESCE((p_event->>'usedInPlan')::boolean, false),
    NULLIF(p_event->>'feedPostId', '')::uuid,
    NULLIF(p_event->>'feedSource', ''),
    COALESCE(NULLIF(p_event->>'createdAt', '')::timestamp, now()),
    COALESCE(NULLIF(p_event->>'updatedAt', '')::timestamp, now())
  )
  RETURNING * INTO v_inserted;

  RETURN jsonb_build_object(
    'success', true,
    'event', to_jsonb(v_inserted),
    'barberId', v_inserted."barberId",
    'barberName', v_inserted."barberName"
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'errorCode', SQLSTATE, 'message', SQLERRM);
END;
$$;


--
-- Name: feed_is_staff(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.feed_is_staff() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE id::text = auth.uid()::text
       OR lower(COALESCE(email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  );
$$;


--
-- Name: get_company_branding(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_company_branding() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    AS $$
  SELECT COALESCE(
    jsonb_build_object(
      'name', COALESCE(company->>'name', 'VINNX ERP'),
      'logo', COALESCE(company->>'logo', '')
    ),
    '{"name": "VINNX ERP", "logo": ""}'::jsonb
  )
  FROM app_settings
  LIMIT 1;
$$;


--
-- Name: get_user_role(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_user_role(p_user_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    AS $$
  SELECT role FROM users WHERE id = p_user_id::text LIMIT 1;
$$;


--
-- Name: handle_new_erp_user(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_new_erp_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  -- Verifica se o usuário já existe no auth para evitar erro
  if not exists (select 1 from auth.users where email = new.email) then
    insert into auth.users (
      id,
      instance_id,
      email,
      encrypted_password,
      email_confirmed_at,
      role,
      aud,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at
    )
    values (
      new.id, -- Usa o mesmo ID gerado pelo ERP
      '00000000-0000-0000-0000-000000000000',
      new.email,
      crypt(new.password, gen_salt('bf')), -- Usa a senha fornecida pelo ERP
      now(), -- Auto-confirma o email
      'authenticated',
      'authenticated',
      '{"provider":"email","providers":["email"]}',
      jsonb_build_object('name', new.name, 'role', new.role),
      now(),
      now()
    );
  end if;
  return new;
end;
$$;


--
-- Name: increment_subscription_uses(uuid, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.increment_subscription_uses(sub_id uuid, delta numeric) RETURNS void
    LANGUAGE sql
    AS $$
    UPDATE subscriptions
    SET "usesThisMonth" = GREATEST(0, COALESCE("usesThisMonth", 0) + delta)
    WHERE id = sub_id;
$$;


--
-- Name: is_staff(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_staff() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (SELECT 1 FROM public.users WHERE id::text = auth.uid()::text);
$$;


--
-- Name: is_staff_user(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_staff_user() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM users WHERE email = (auth.jwt()->>'email')
  );
$$;


--
-- Name: lookup_legacy_client(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lookup_legacy_client(p_phone text) RETURNS json
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    AS $$
DECLARE
  result JSON;
BEGIN
  SELECT json_build_object(
    'found', true,
    'firstName', split_part(name, ' ', 1),
    'phone', phone
  ) INTO result
  FROM public.clients
  WHERE phone = p_phone
    AND "authUserId" IS NULL
  LIMIT 1;

  RETURN COALESCE(result, json_build_object('found', false));
END;
$$;


--
-- Name: normalize_service_unit_scope(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.normalize_service_unit_scope() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    normalized_ids jsonb;
    first_unit_id text;
BEGIN
    IF NEW."unitScope" IS NULL OR NEW."unitScope" NOT IN ('all', 'specific') THEN
        NEW."unitScope" := 'all';
    END IF;

    IF NEW."allowedUnitIds" IS NULL OR jsonb_typeof(NEW."allowedUnitIds") <> 'array' THEN
        NEW."allowedUnitIds" := '[]'::jsonb;
    END IF;

    SELECT COALESCE(jsonb_agg(to_jsonb(unit_id)), '[]'::jsonb)
    INTO normalized_ids
    FROM (
        SELECT unit_id
        FROM (
            SELECT
                elem.value #>> '{}' AS unit_id,
                MIN(elem.ordinality) AS first_position
            FROM jsonb_array_elements(NEW."allowedUnitIds") WITH ORDINALITY AS elem(value, ordinality)
            WHERE elem.value #>> '{}' IS NOT NULL
              AND btrim(elem.value #>> '{}') <> ''
            GROUP BY elem.value #>> '{}'
        ) deduped
        ORDER BY first_position
    ) ids;

    NEW."allowedUnitIds" := normalized_ids;

    IF NEW."unitScope" = 'all' THEN
        NEW."allowedUnitIds" := '[]'::jsonb;
        NEW."unitId" := NULL;
        RETURN NEW;
    END IF;

    IF jsonb_array_length(NEW."allowedUnitIds") = 0
       AND NEW."unitId" IS NOT NULL
       AND btrim(NEW."unitId") <> '' THEN
        NEW."allowedUnitIds" := jsonb_build_array(NEW."unitId");
    END IF;

    IF jsonb_array_length(NEW."allowedUnitIds") > 0 THEN
        SELECT elem.value #>> '{}'
        INTO first_unit_id
        FROM jsonb_array_elements(NEW."allowedUnitIds") AS elem(value)
        LIMIT 1;

        NEW."unitId" := first_unit_id;
    ELSE
        NEW."unitId" := NULL;
    END IF;

    RETURN NEW;
END;
$$;


--
-- Name: notify_barber_on_calendar_event(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_barber_on_calendar_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  _automation_id TEXT;
  _title TEXT;
  _body TEXT;
  _template TEXT;
  _barber_id TEXT;
  _service TEXT;
  _client TEXT;
  _date TEXT;
  _time TEXT;
  _source_id TEXT;
BEGIN
  _barber_id := COALESCE(NEW."barberId", OLD."barberId");
  IF _barber_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT'
     AND COALESCE(NEW.status, 'confirmed') = 'confirmed'
     AND COALESCE(NEW.source, 'app') != 'admin_split' THEN
    _automation_id := 'barber_booking_new';
    _title := 'Novo agendamento';
  ELSIF TG_OP = 'UPDATE'
     AND NEW.status = 'cancelled'
     AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    _automation_id := 'barber_booking_cancelled';
    _title := 'Agendamento cancelado';
  ELSIF TG_OP = 'UPDATE'
     AND NEW.status IS DISTINCT FROM 'cancelled'
     AND (NEW."startTime" IS DISTINCT FROM OLD."startTime"
          OR NEW.date IS DISTINCT FROM OLD.date) THEN
    _automation_id := 'barber_booking_rescheduled';
    _title := 'Agendamento remarcado';
  ELSE
    RETURN NEW;
  END IF;

  _service := COALESCE(NEW."serviceName", 'Serviço');
  _client := COALESCE(NEW."clientName", 'Cliente');
  _date := TO_CHAR(NEW.date, 'DD/MM/YYYY');
  _time := COALESCE(NEW."startTime", '');
  _source_id := COALESCE(NEW."groupId", NEW.id::text);

  _template := barber_template_value(_automation_id, '{cliente} - {servico} em {data} as {hora}');
  _body := REPLACE(_template, '{cliente}', _client);
  _body := REPLACE(_body, '{servico}', _service);
  _body := REPLACE(_body, '{data}', _date);
  _body := REPLACE(_body, '{hora}', _time);

  PERFORM send_barber_notification(
    _barber_id,
    _automation_id,
    _title,
    _body,
    '/#/barbeiro?view=agenda',
    'calendar_events',
    _source_id
  );

  RETURN NEW;
END;
$$;


--
-- Name: notify_barber_on_task_insert(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_barber_on_task_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  _body TEXT;
BEGIN
  IF NEW."assigneeId" IS NULL THEN
    RETURN NEW;
  END IF;

  _body := barber_template_value('barber_task_new', 'Nova tarefa: {tarefa}');
  _body := REPLACE(_body, '{tarefa}', COALESCE(NEW.text, 'Tarefa'));

  PERFORM send_barber_notification(
    NEW."assigneeId",
    'barber_task_new',
    'Nova tarefa',
    _body,
    '/#/barbeiro?view=tasks',
    'personal_tasks',
    NEW.id::text
  );

  RETURN NEW;
END;
$$;


--
-- Name: notify_push_on_event_change(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_push_on_event_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  _client_id TEXT;
  _title TEXT;
  _body TEXT;
  _tag TEXT;
  _api_url TEXT := COALESCE(NULLIF(current_setting('app.vinnx_app_url', true), ''), 'https://configure-vinnx-app-url.invalid') || '/api/push?action=send';
  _secret TEXT;
BEGIN
  -- Busca o secret do Vault
  SELECT decrypted_secret INTO _secret
  FROM vault.decrypted_secrets
  WHERE name = 'push_api_secret'
  LIMIT 1;

  _client_id := COALESCE(NEW."clientId", OLD."clientId");
  IF _client_id IS NULL THEN RETURN NEW; END IF;

  -- 1. Novo agendamento confirmado (skip admin split — not a real new booking)
  IF TG_OP = 'INSERT' AND NEW.status = 'confirmed'
     AND COALESCE(NEW.source, 'app') != 'admin_split' THEN
    _title := '✅ Agendamento Confirmado!';
    _body := COALESCE(NEW."serviceName", 'Serviço') || ' - ' ||
             TO_CHAR(NEW.date, 'DD/MM') || ' às ' || NEW."startTime";
    _tag := 'booking-' || NEW.id;

  -- 2. Cancelamento
  ELSIF TG_OP = 'UPDATE' AND NEW.status = 'cancelled'
        AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    _title := '❌ Agendamento Cancelado';
    IF NEW."groupId" IS NOT NULL THEN
      _body := 'Agendamento cancelado - ' ||
               TO_CHAR(NEW.date, 'DD/MM') || ' às ' || NEW."startTime";
    ELSE
      _body := COALESCE(NEW."serviceName", 'Serviço') || ' - ' ||
               TO_CHAR(NEW.date, 'DD/MM') || ' às ' || NEW."startTime";
    END IF;
    _tag := 'cancel-' || COALESCE(NEW."groupId", NEW.id::text);

  -- 3. Reagendamento: data OU horário mudou
  ELSIF TG_OP = 'UPDATE'
        AND (NEW."startTime" IS DISTINCT FROM OLD."startTime"
             OR NEW.date IS DISTINCT FROM OLD.date)
        AND NEW.status IS DISTINCT FROM 'cancelled' THEN
    _title := '🔄 Horário Alterado';
    IF NEW."groupId" IS NOT NULL THEN
      _body := 'Agendamento reagendado para ' ||
               TO_CHAR(NEW.date, 'DD/MM') || ' às ' || NEW."startTime";
    ELSE
      _body := COALESCE(NEW."serviceName", 'Serviço') || ' reagendado para ' ||
               TO_CHAR(NEW.date, 'DD/MM') || ' às ' || NEW."startTime";
    END IF;
    _tag := 'reschedule-' || COALESCE(NEW."groupId", NEW.id::text);

  -- 4. Profissional alterado (sem mudança de data/horário)
  ELSIF TG_OP = 'UPDATE'
        AND NEW."barberId" IS DISTINCT FROM OLD."barberId"
        AND NEW.status IS DISTINCT FROM 'cancelled'
        AND NEW."startTime" IS NOT DISTINCT FROM OLD."startTime"
        AND NEW.date IS NOT DISTINCT FROM OLD.date THEN
    _title := '👤 Profissional Alterado';
    _body := COALESCE(NEW."serviceName", 'Serviço') || ' agora com ' ||
             COALESCE(NEW."barberName", 'outro profissional');
    _tag := 'barber-change-' || NEW.id;

  ELSE
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := _api_url,
    body := jsonb_build_object(
      'clientId', _client_id,
      'title', _title,
      'body', _body,
      'tag', _tag,
      'url', '/#/site?tab=historico&eventId=' || NEW.id::text
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-secret', COALESCE(_secret, '')
    )
  );

  RETURN NEW;
END;
$$;


--
-- Name: reschedule_calendar_booking_atomic(text, text, text, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reschedule_calendar_booking_atomic(p_event_id text, p_date_key text, p_start_time text, p_group_id text DEFAULT NULL::text, p_service_slots jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_lock_unit text;
  v_updated_event public.calendar_events%rowtype;
  v_target record;
  v_duration integer;
  v_end_time text;
  v_service_slots jsonb := public._booking_as_jsonb_array(p_service_slots, 'null'::jsonb);
BEGIN
  SELECT COALESCE("unitId"::text, 'all') INTO v_lock_unit
  FROM public.calendar_events
  WHERE id = p_event_id
  LIMIT 1;

  PERFORM pg_advisory_xact_lock(hashtext('booking:' || COALESCE(v_lock_unit, 'all') || ':' || p_date_key));

  FOR v_target IN
    SELECT *
    FROM public.calendar_events ce
    WHERE ce.id = p_event_id
       OR (p_group_id IS NOT NULL AND ce."groupId" = p_group_id)
  LOOP
    IF NULLIF(v_target."barberId", '') IS NULL THEN
      RETURN jsonb_build_object('success', false, 'errorCode', 'NO_BARBER', 'message', 'Agendamento sem barbeiro definido.');
    END IF;

    v_duration := COALESCE(v_target.duration, public._booking_time_to_minutes(v_target."endTime") - public._booking_time_to_minutes(v_target."startTime"), 30);
    v_end_time := public._booking_minutes_to_time(public._booking_time_to_minutes(p_start_time) + v_duration);

    IF NOT public._booking_barber_available(
      v_target."barberId"::text,
      p_date_key,
      p_start_time,
      v_end_time,
      v_target."unitId"::text,
      v_target.id,
      p_group_id
    ) THEN
      RETURN jsonb_build_object('success', false, 'errorCode', 'UNAVAILABLE', 'message', 'Novo horario indisponivel.');
    END IF;
  END LOOP;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'errorCode', 'NOT_FOUND', 'message', 'Agendamento nao encontrado.');
  END IF;

  FOR v_target IN
    SELECT *
    FROM public.calendar_events ce
    WHERE ce.id = p_event_id
       OR (p_group_id IS NOT NULL AND ce."groupId" = p_group_id)
  LOOP
    v_duration := COALESCE(v_target.duration, public._booking_time_to_minutes(v_target."endTime") - public._booking_time_to_minutes(v_target."startTime"), 30);
    v_end_time := public._booking_minutes_to_time(public._booking_time_to_minutes(p_start_time) + v_duration);

    UPDATE public.calendar_events
    SET date = p_date_key::date::timestamp,
        "startTime" = p_start_time,
        "endTime" = v_end_time,
        "serviceSlots" = CASE
          WHEN id = p_event_id AND v_service_slots IS NOT NULL AND v_service_slots <> 'null'::jsonb THEN v_service_slots
          ELSE "serviceSlots"
        END,
        "originalStartTime" = v_target."startTime",
        "originalEndTime" = v_target."endTime",
        "lastModifiedBy" = 'client',
        "lastModifiedByName" = 'Cliente',
        "updatedAt" = now()
    WHERE id = v_target.id
    RETURNING * INTO v_updated_event;
  END LOOP;

  SELECT *
  INTO v_updated_event
  FROM public.calendar_events
  WHERE id = p_event_id
  LIMIT 1;

  RETURN jsonb_build_object('success', true, 'event', to_jsonb(v_updated_event));
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('success', false, 'errorCode', SQLSTATE, 'message', SQLERRM);
END;
$$;


--
-- Name: revert_comanda_stock_movements(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.revert_comanda_stock_movements(p_comanda_id uuid, p_reversed_by text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
    movement_row record;
    product_row record;
    previous_stock integer;
    next_stock integer;
    reverted_count integer := 0;
begin
    for movement_row in
        select pm.*
        from public.product_movements pm
        join public.comanda_items ci
          on pm."referenceId" = 'comanda-item:' || ci.id::text
        where ci."comandaId" = p_comanda_id
          and pm.type = 'venda'
          and pm."reversedAt" is null
        order by pm."createdAt" desc
    loop
        select id, stock
        into product_row
        from public.products
        where id = movement_row."productId"
        for update;

        if not found then
            raise exception 'Produto % não encontrado para reversão da comanda %', movement_row."productId", p_comanda_id;
        end if;

        previous_stock := coalesce(product_row.stock, 0);
        next_stock := previous_stock + coalesce(movement_row.quantity, 0);

        update public.products
        set stock = next_stock,
            "updatedAt" = now()
        where id = product_row.id;

        update public.product_movements
        set "reversedAt" = now(),
            "reversedBy" = p_reversed_by,
            "reversalReason" = 'Reabertura da comanda ' || p_comanda_id::text
        where id = movement_row.id;

        insert into public.product_movements (
            "productId",
            type,
            quantity,
            "previousStock",
            "newStock",
            reason,
            "referenceId",
            "createdBy"
        ) values (
            product_row.id,
            'ajuste',
            coalesce(movement_row.quantity, 0),
            previous_stock,
            next_stock,
            'Reversão de baixa da comanda ' || p_comanda_id::text,
            'reversal:' || movement_row.id::text,
            p_reversed_by
        );

        reverted_count := reverted_count + 1;
    end loop;

    return jsonb_build_object('reverted', reverted_count);
end;
$$;


--
-- Name: rls_auto_enable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$$;


--
-- Name: send_barber_notification(text, text, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.send_barber_notification(_recipient_id text, _automation_id text, _title text, _body text, _target_url text, _source_table text, _source_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  _secret TEXT;
  _image_url TEXT;
BEGIN
  IF _recipient_id IS NULL OR NOT barber_automation_enabled(_automation_id) THEN
    RETURN;
  END IF;

  _image_url := barber_automation_image(_automation_id);

  INSERT INTO barber_notifications (
    "recipientId", type, title, body, "imageUrl", "targetUrl", "sourceTable", "sourceId"
  ) VALUES (
    _recipient_id, _automation_id, _title, _body, _image_url, _target_url, _source_table, _source_id
  );

  _secret := barber_push_secret();

  PERFORM net.http_post(
    url := COALESCE(NULLIF(current_setting('app.vinnx_app_url', true), ''), 'https://configure-vinnx-app-url.invalid') || '/api/push?action=send',
    body := jsonb_build_object(
      'recipientType', 'barber',
      'recipientId', _recipient_id,
      'title', _title,
      'body', COALESCE(_body, ''),
      'image', _image_url,
      'tag', _automation_id || '-' || COALESCE(_source_id, extract(epoch from now())::text),
      'url', COALESCE(_target_url, '/#/barbeiro'),
      'persistInbox', false
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-secret', COALESCE(_secret, '')
    )
  );
END;
$$;


--
-- Name: set_member_permission_overrides_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_member_permission_overrides_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW."updatedAt" = NOW();
    RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: ai_feed_suggestions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_feed_suggestions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "postId" uuid,
    provider text DEFAULT 'deepseek'::text,
    model text DEFAULT 'deepseek-v4-pro'::text,
    prompt text,
    response jsonb DEFAULT '{}'::jsonb,
    confidence numeric DEFAULT 0,
    status text DEFAULT 'auto_applied'::text,
    "createdAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT ai_feed_suggestions_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'auto_applied'::text, 'approved'::text, 'rejected'::text])))
);


--
-- Name: app_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_settings (
    id text NOT NULL,
    company jsonb DEFAULT '{}'::jsonb,
    hr jsonb DEFAULT '{}'::jsonb,
    financial jsonb DEFAULT '{}'::jsonb,
    projects jsonb DEFAULT '{}'::jsonb,
    notifications jsonb DEFAULT '{}'::jsonb,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);

ALTER TABLE ONLY public.app_settings REPLICA IDENTITY FULL;


--
-- Name: bank_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bank_accounts (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    name text NOT NULL,
    institution text,
    bank text,
    agency text,
    account text,
    type text NOT NULL,
    balance numeric(12,2) NOT NULL,
    "limit" numeric(12,2),
    "dueDate" integer,
    color text,
    archived boolean DEFAULT false NOT NULL,
    "isDefault" boolean DEFAULT false NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: barber_notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.barber_notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "recipientId" text NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    body text,
    "imageUrl" text,
    read boolean DEFAULT false,
    "targetUrl" text DEFAULT '/#/barbeiro'::text,
    "sourceTable" text,
    "sourceId" text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "readAt" timestamp with time zone
);

ALTER TABLE ONLY public.barber_notifications REPLICA IDENTITY FULL;


--
-- Name: billing_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.billing_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "subscriptionId" uuid,
    "clientId" text,
    "asaasPaymentId" text,
    event text NOT NULL,
    status text NOT NULL,
    amount numeric(10,2),
    "billingType" text,
    "dueDate" date,
    "paymentDate" date,
    "invoiceUrl" text,
    "bankSlipUrl" text,
    "pixQrCode" text,
    raw jsonb,
    "processedAt" timestamp with time zone DEFAULT now(),
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "netValue" numeric(10,2),
    "transactionReceiptUrl" text,
    "creditDate" date,
    "confirmedDate" date,
    "invoiceNumber" text
);


--
-- Name: billing_gateway_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.billing_gateway_config (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider text DEFAULT 'asaas'::text NOT NULL,
    environment text DEFAULT 'sandbox'::text NOT NULL,
    "apiKey" text NOT NULL,
    "webhookSecret" text,
    "webhookUrl" text,
    active boolean DEFAULT true,
    "autoCreateCustomer" boolean DEFAULT true,
    "autoCharge" boolean DEFAULT true,
    "sendNotifications" boolean DEFAULT true,
    "daysBeforeDue" integer DEFAULT 5,
    "maxRetries" integer DEFAULT 3,
    "finePercent" numeric(5,2) DEFAULT 2.00,
    "interestPercent" numeric(5,2) DEFAULT 1.00,
    "enableCredit" boolean DEFAULT true,
    "enableBoleto" boolean DEFAULT true,
    "enablePix" boolean DEFAULT true,
    "unitId" text,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    "lastReconcileReport" jsonb,
    CONSTRAINT billing_gateway_config_environment_check CHECK ((environment = ANY (ARRAY['sandbox'::text, 'production'::text])))
);


--
-- Name: budgets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.budgets (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "clientId" text NOT NULL,
    title text NOT NULL,
    status text DEFAULT 'Draft'::text NOT NULL,
    items jsonb NOT NULL,
    "totalValue" numeric(12,2) NOT NULL,
    discount numeric(12,2) DEFAULT 0 NOT NULL,
    "validUntil" timestamp(3) without time zone NOT NULL,
    notes text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.budgets REPLICA IDENTITY FULL;


--
-- Name: calendar_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_events (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    title text NOT NULL,
    type public."EventType" DEFAULT 'MEETING'::public."EventType" NOT NULL,
    "startTime" text NOT NULL,
    "endTime" text NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    "clientName" text,
    observation text,
    color text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "barberId" text,
    "barberName" text,
    "serviceId" text,
    "serviceName" text,
    duration integer DEFAULT 30,
    "reminderSent" boolean DEFAULT false,
    "ratingRequested" boolean DEFAULT false,
    "unitId" text,
    "serviceIds" jsonb DEFAULT '[]'::jsonb,
    "usedInPlan" boolean DEFAULT false,
    "finalPrice" numeric(10,2),
    "couponCode" text,
    "usedReferralCredit" boolean DEFAULT false,
    source text DEFAULT 'manual'::text,
    "clientId" text,
    status text DEFAULT 'confirmed'::text,
    rating integer,
    "ratingComment" text,
    "comandaId" text,
    "originalStartTime" text,
    "originalEndTime" text,
    "lastModifiedBy" text,
    "lastModifiedByName" text,
    "serviceSlots" jsonb,
    "groupId" text,
    "feedPostId" uuid,
    "feedSource" text
);

ALTER TABLE ONLY public.calendar_events REPLICA IDENTITY FULL;


--
-- Name: COLUMN calendar_events."serviceIds"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.calendar_events."serviceIds" IS 'JSON array of service IDs for multi-service bookings';


--
-- Name: COLUMN calendar_events."usedInPlan"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.calendar_events."usedInPlan" IS 'True if plan discount was applied to this booking';


--
-- Name: COLUMN calendar_events."originalStartTime"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.calendar_events."originalStartTime" IS 'Horário de início anterior à última remarcação (HH:MM)';


--
-- Name: COLUMN calendar_events."originalEndTime"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.calendar_events."originalEndTime" IS 'Horário de término anterior à última remarcação (HH:MM)';


--
-- Name: COLUMN calendar_events."lastModifiedBy"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.calendar_events."lastModifiedBy" IS 'ID do usuário que fez a última alteração, ou "client" se foi cliente';


--
-- Name: COLUMN calendar_events."lastModifiedByName"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.calendar_events."lastModifiedByName" IS 'Nome cacheado do responsável pela última alteração';


--
-- Name: client_gateway_customers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.client_gateway_customers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "clientId" text NOT NULL,
    "unitId" text,
    provider text DEFAULT 'asaas'::text NOT NULL,
    "gatewayCustomerId" text NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: client_interactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.client_interactions (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "clientId" text NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    description text,
    date timestamp(3) without time zone NOT NULL,
    notes text,
    "userId" text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ONLY public.client_interactions REPLICA IDENTITY FULL;


--
-- Name: client_notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.client_notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "recipientId" text NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    body text,
    "imageUrl" text,
    read boolean DEFAULT false,
    "targetUrl" text DEFAULT '/#/site'::text,
    "sourceTable" text,
    "sourceId" text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "readAt" timestamp with time zone
);

ALTER TABLE ONLY public.client_notifications REPLICA IDENTITY FULL;


--
-- Name: client_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.client_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "clientId" text NOT NULL,
    "barberId" text NOT NULL,
    "comandaId" text,
    rating integer NOT NULL,
    comment text,
    tags text[] DEFAULT '{}'::text[],
    "createdAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT client_reviews_rating_check CHECK (((rating >= 1) AND (rating <= 5)))
);

ALTER TABLE ONLY public.client_reviews REPLICA IDENTITY FULL;


--
-- Name: client_saved_inspirations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.client_saved_inspirations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "clientId" text NOT NULL,
    "postId" uuid NOT NULL,
    note text,
    "createdAt" timestamp with time zone DEFAULT now()
);


--
-- Name: clients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.clients (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    name text NOT NULL,
    company text,
    email text NOT NULL,
    phone text,
    "cpfCnpj" text,
    status public."ClientStatus" DEFAULT 'LEAD'::public."ClientStatus" NOT NULL,
    "monthlyValue" numeric(12,2) DEFAULT 0 NOT NULL,
    "setupValue" numeric(12,2) DEFAULT 0 NOT NULL,
    "totalValue" numeric(12,2) DEFAULT 0 NOT NULL,
    "monthsActive" integer DEFAULT 0 NOT NULL,
    origin text,
    segment text,
    "lastContact" timestamp(3) without time zone,
    avatar text,
    birthday timestamp(3) without time zone,
    "createdById" text,
    "salesExecutiveId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "unitId" text,
    "lastVisit" timestamp with time zone,
    "preferredBarberId" text,
    "totalVisits" integer DEFAULT 0,
    "profileNudgeCount" integer DEFAULT 0,
    "lastProfileNudge" timestamp with time zone,
    "asaasCustomerId" text,
    "authUserId" text,
    gender text
);

ALTER TABLE ONLY public.clients REPLICA IDENTITY FULL;


--
-- Name: comanda_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.comanda_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "comandaId" uuid NOT NULL,
    type text NOT NULL,
    "itemId" text NOT NULL,
    name text NOT NULL,
    quantity integer DEFAULT 1,
    "unitPrice" numeric(10,2) NOT NULL,
    "totalPrice" numeric(10,2) NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "barberId" text,
    "barberName" text,
    "subscriptionDiscount" numeric(5,2),
    "originalPrice" numeric(10,2),
    CONSTRAINT comanda_items_type_check CHECK ((type = ANY (ARRAY['service'::text, 'product'::text])))
);

ALTER TABLE ONLY public.comanda_items REPLICA IDENTITY FULL;


--
-- Name: comandas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.comandas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "clientId" text,
    "clientName" text,
    "barberId" text NOT NULL,
    "barberName" text,
    status text DEFAULT 'open'::text,
    "totalAmount" numeric(10,2) DEFAULT 0,
    "discountAmount" numeric(10,2) DEFAULT 0,
    "finalAmount" numeric(10,2) DEFAULT 0,
    "paymentMethod" text,
    notes text,
    "openedAt" timestamp with time zone DEFAULT now(),
    "closedAt" timestamp with time zone,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    "unitId" text,
    "appointmentId" text,
    origin text DEFAULT 'manual'::text,
    "openedBy" text,
    "closedBy" text,
    CONSTRAINT comandas_status_check CHECK ((status = ANY (ARRAY['open'::text, 'in_progress'::text, 'closed'::text, 'cancelled'::text])))
);

ALTER TABLE ONLY public.comandas REPLICA IDENTITY FULL;


--
-- Name: commission_calculation_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.commission_calculation_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    status text NOT NULL,
    period text,
    filters jsonb DEFAULT '{}'::jsonb NOT NULL,
    "totalBaseAmount" numeric DEFAULT 0 NOT NULL,
    "totalCommissionAmount" numeric DEFAULT 0 NOT NULL,
    "totalRows" integer DEFAULT 0 NOT NULL,
    "createdBy" text,
    error text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT commission_calculation_runs_status_check CHECK ((status = ANY (ARRAY['preview'::text, 'committed'::text, 'failed'::text])))
);


--
-- Name: commission_goals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.commission_goals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    "ruleId" uuid,
    "unitId" text,
    "memberId" text,
    "targetMetric" text NOT NULL,
    "targetValue" numeric DEFAULT 0 NOT NULL,
    "periodScope" text DEFAULT 'month'::text NOT NULL,
    "rewardType" text NOT NULL,
    "rewardValue" numeric DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    "startsAt" date,
    "endsAt" date,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "commission_goals_periodScope_check" CHECK (("periodScope" = ANY (ARRAY['day'::text, 'week'::text, 'month'::text]))),
    CONSTRAINT "commission_goals_rewardType_check" CHECK (("rewardType" = ANY (ARRAY['increase_rate'::text, 'increase_cap'::text, 'fixed_bonus'::text]))),
    CONSTRAINT "commission_goals_targetMetric_check" CHECK (("targetMetric" = ANY (ARRAY['revenue'::text, 'attendance'::text])))
);


--
-- Name: commission_pool_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.commission_pool_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "poolId" uuid NOT NULL,
    "comandaId" text NOT NULL,
    "comandaItemId" text NOT NULL,
    "employeeId" text NOT NULL,
    "baseAmount" numeric DEFAULT 0 NOT NULL,
    "quantityWeight" numeric DEFAULT 0 NOT NULL,
    "sourceType" text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "commission_pool_items_sourceType_check" CHECK (("sourceType" = ANY (ARRAY['single_service'::text, 'subscription_service'::text, 'product_sale'::text, 'subscription_sale'::text, 'manual_adjustment'::text])))
);

ALTER TABLE ONLY public.commission_pool_items REPLICA IDENTITY FULL;


--
-- Name: commission_pool_participants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.commission_pool_participants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "poolId" uuid NOT NULL,
    "employeeId" text NOT NULL,
    "quantityWeight" numeric DEFAULT 0 NOT NULL,
    "sharePercent" numeric DEFAULT 0 NOT NULL,
    amount numeric DEFAULT 0 NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.commission_pool_participants REPLICA IDENTITY FULL;


--
-- Name: commission_pools; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.commission_pools (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "ruleId" uuid NOT NULL,
    "ruleVersion" integer DEFAULT 1 NOT NULL,
    "unitId" text,
    period text NOT NULL,
    "totalBaseAmount" numeric DEFAULT 0 NOT NULL,
    "totalCommissionAmount" numeric DEFAULT 0 NOT NULL,
    "totalQuantity" numeric DEFAULT 0 NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT commission_pools_status_check CHECK ((status = ANY (ARRAY['preview'::text, 'pending'::text, 'paid'::text, 'cancelled'::text])))
);

ALTER TABLE ONLY public.commission_pools REPLICA IDENTITY FULL;


--
-- Name: commission_rule_targets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.commission_rule_targets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "ruleId" uuid NOT NULL,
    "targetType" text NOT NULL,
    "targetId" text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "commission_rule_targets_targetType_check" CHECK (("targetType" = ANY (ARRAY['service'::text, 'product'::text, 'subscription_plan'::text])))
);

ALTER TABLE ONLY public.commission_rule_targets REPLICA IDENTITY FULL;


--
-- Name: commission_rule_tiers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.commission_rule_tiers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "ruleId" uuid NOT NULL,
    metric text NOT NULL,
    "fromValue" numeric DEFAULT 0 NOT NULL,
    "toValue" numeric,
    "ratePercent" numeric,
    "fixedBonus" numeric,
    "capAmount" numeric,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT commission_rule_tiers_metric_check CHECK ((metric = ANY (ARRAY['revenue'::text, 'attendance'::text])))
);

ALTER TABLE ONLY public.commission_rule_tiers REPLICA IDENTITY FULL;


--
-- Name: commission_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.commission_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    "sourceType" text NOT NULL,
    "calculationMode" text DEFAULT 'individual'::text NOT NULL,
    "valueMode" text DEFAULT 'percent'::text NOT NULL,
    "ratePercent" numeric,
    "fixedAmount" numeric,
    "capAmount" numeric,
    "periodScope" text DEFAULT 'month'::text NOT NULL,
    priority integer DEFAULT 10 NOT NULL,
    "ruleVersion" integer DEFAULT 1 NOT NULL,
    "unitId" text,
    "eligibleRole" text,
    "eligibleMemberIds" jsonb DEFAULT '[]'::jsonb NOT NULL,
    "effectiveFrom" date,
    "effectiveTo" date,
    active boolean DEFAULT true NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "commission_rules_calculationMode_check" CHECK (("calculationMode" = ANY (ARRAY['individual'::text, 'shared_pool'::text]))),
    CONSTRAINT "commission_rules_periodScope_check" CHECK (("periodScope" = ANY (ARRAY['day'::text, 'week'::text, 'month'::text]))),
    CONSTRAINT commission_rules_sourcetype_check CHECK (("sourceType" = ANY (ARRAY['single_service'::text, 'subscription_service'::text, 'product_sale'::text, 'subscription_sale'::text, 'goal_bonus'::text, 'operational_bonus'::text, 'cash_balance_bonus'::text, 'manual_adjustment'::text]))),
    CONSTRAINT "commission_rules_valueMode_check" CHECK (("valueMode" = ANY (ARRAY['percent'::text, 'fixed'::text, 'tiered'::text])))
);

ALTER TABLE ONLY public.commission_rules REPLICA IDENTITY FULL;


--
-- Name: commissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.commissions (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "employeeId" text NOT NULL,
    amount numeric(12,2) NOT NULL,
    source text NOT NULL,
    period text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP,
    "comandaId" text,
    "comandaItemId" text,
    "ruleId" uuid,
    "ruleVersion" integer,
    "sourceType" text,
    "calculationMode" text,
    "baseAmount" numeric DEFAULT 0,
    "ratePercent" numeric DEFAULT 0,
    "quantityWeight" numeric DEFAULT 1,
    "poolId" uuid,
    "unitId" text,
    metadata jsonb DEFAULT '{}'::jsonb,
    "paymentRecordId" text,
    "paidAt" timestamp with time zone,
    CONSTRAINT commissions_sourcetype_check CHECK ((("sourceType" IS NULL) OR ("sourceType" = ANY (ARRAY['single_service'::text, 'subscription_service'::text, 'product_sale'::text, 'subscription_sale'::text, 'goal_bonus'::text, 'operational_bonus'::text, 'cash_balance_bonus'::text, 'manual_adjustment'::text]))))
);

ALTER TABLE ONLY public.commissions REPLICA IDENTITY FULL;


--
-- Name: contracts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contracts (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    title text NOT NULL,
    "clientId" text NOT NULL,
    "salesExecutiveId" text,
    "monthlyValue" numeric(12,2) NOT NULL,
    "setupValue" numeric(12,2) DEFAULT 0 NOT NULL,
    "contractDuration" integer NOT NULL,
    "startDate" timestamp(3) without time zone NOT NULL,
    "endDate" timestamp(3) without time zone,
    status public."ContractStatus" DEFAULT 'ACTIVE'::public."ContractStatus" NOT NULL,
    "autoRenew" boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.contracts REPLICA IDENTITY FULL;


--
-- Name: evaluations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.evaluations (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "teamMemberId" text NOT NULL,
    "reviewerId" text NOT NULL,
    direction text DEFAULT 'manager'::text NOT NULL,
    type text DEFAULT 'monthly'::text NOT NULL,
    period text NOT NULL,
    criteria jsonb NOT NULL,
    "overallScore" numeric(3,2) NOT NULL,
    positives text,
    improvements text,
    goals text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ONLY public.evaluations REPLICA IDENTITY FULL;


--
-- Name: feed_campaign_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feed_campaign_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "postId" uuid,
    "aiSuggestionId" uuid,
    title text NOT NULL,
    body text,
    "imageUrl" text,
    segment jsonb DEFAULT '{"segment": "clients"}'::jsonb,
    status text DEFAULT 'draft'::text,
    "sentAt" timestamp with time zone,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT feed_campaign_drafts_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'approved'::text, 'sent'::text, 'rejected'::text])))
);


--
-- Name: feed_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feed_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "postId" uuid,
    "clientId" text,
    "eventType" text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb,
    "createdAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT "feed_events_eventType_check" CHECK (("eventType" = ANY (ARRAY['impression'::text, 'open'::text, 'save'::text, 'unsave'::text, 'schedule_start'::text, 'schedule_complete'::text, 'external_open'::text])))
);


--
-- Name: feed_post_mappings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feed_post_mappings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "postId" uuid NOT NULL,
    "serviceId" text,
    "barberId" text,
    "unitId" text,
    confidence numeric DEFAULT 1,
    source text DEFAULT 'manual'::text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT feed_post_mappings_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'ai'::text])))
);


--
-- Name: feed_post_media; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feed_post_media (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "postId" uuid NOT NULL,
    "mediaType" text DEFAULT 'image'::text NOT NULL,
    url text NOT NULL,
    "thumbnailUrl" text,
    "position" integer DEFAULT 0,
    "createdAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT "feed_post_media_mediaType_check" CHECK (("mediaType" = ANY (ARRAY['image'::text, 'video'::text])))
);


--
-- Name: feed_posts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feed_posts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    source text DEFAULT 'manual'::text NOT NULL,
    "instagramMediaId" text,
    type text DEFAULT 'image'::text NOT NULL,
    status text DEFAULT 'published'::text NOT NULL,
    caption text,
    "shortCaption" text,
    permalink text,
    "mediaUrl" text,
    "thumbnailUrl" text,
    category text DEFAULT 'geral'::text,
    "ctaLabel" text DEFAULT 'Agendar esse estilo'::text,
    "ctaType" text DEFAULT 'schedule'::text,
    pinned boolean DEFAULT false,
    "aiEnabled" boolean DEFAULT true,
    "aiConfidence" numeric DEFAULT 0,
    "aiTags" jsonb DEFAULT '[]'::jsonb,
    "publishedAt" timestamp with time zone DEFAULT now(),
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT "feed_posts_ctaType_check" CHECK (("ctaType" = ANY (ARRAY['schedule'::text, 'save'::text, 'external'::text]))),
    CONSTRAINT feed_posts_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'instagram'::text]))),
    CONSTRAINT feed_posts_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text, 'hidden'::text]))),
    CONSTRAINT feed_posts_type_check CHECK ((type = ANY (ARRAY['image'::text, 'video'::text, 'carousel'::text])))
);


--
-- Name: fiscal_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fiscal_settings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "autoEmitOnClose" boolean DEFAULT false,
    "autoSendEmail" boolean DEFAULT false,
    "defaultDocType" text DEFAULT 'nfse'::text,
    "defaultEmitterId" text,
    "splitMixedComanda" boolean DEFAULT true,
    "apiProvider" text DEFAULT 'none'::text,
    "apiKey" text,
    "apiEnvironment" text DEFAULT 'sandbox'::text,
    "cancellationWindowHours" integer DEFAULT 24,
    "emailTemplate" text,
    "unitId" text,
    "autoEmitOnSubscription" boolean DEFAULT false,
    "includePlanDetails" boolean DEFAULT true,
    "pisRate" numeric(6,4) DEFAULT 0.0065,
    "cofinsRate" numeric(6,4) DEFAULT 0.0300,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now()
);


--
-- Name: goals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.goals (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    "targetValue" numeric(12,2) NOT NULL,
    "currentValue" numeric(12,2) DEFAULT 0 NOT NULL,
    period text DEFAULT 'monthly'::text NOT NULL,
    "startDate" timestamp(3) without time zone NOT NULL,
    "endDate" timestamp(3) without time zone NOT NULL,
    "assignedTo" text[],
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.goals REPLICA IDENTITY FULL;


--
-- Name: incentive_payouts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.incentive_payouts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "planId" uuid NOT NULL,
    "ruleId" uuid,
    "memberId" text NOT NULL,
    period text NOT NULL,
    amount numeric DEFAULT 0 NOT NULL,
    status text DEFAULT 'preview'::text NOT NULL,
    "payrollTreatment" text NOT NULL,
    "commissionId" uuid,
    "paymentRecordId" text,
    "approvedBy" text,
    "approvedAt" timestamp with time zone,
    "paidAt" timestamp with time zone,
    notes text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "incentive_payouts_payrollTreatment_check" CHECK (("payrollTreatment" = ANY (ARRAY['clt_variable_pay'::text, 'pj_mei_payable'::text, 'informational'::text]))),
    CONSTRAINT incentive_payouts_status_check CHECK ((status = ANY (ARRAY['preview'::text, 'approved'::text, 'generated'::text, 'paid'::text, 'blocked'::text])))
);


--
-- Name: incentive_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.incentive_plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    "unitId" text,
    "audienceFunction" text DEFAULT 'all'::text NOT NULL,
    "eligibleRole" text DEFAULT 'Todos'::text,
    "eligibleMemberIds" jsonb DEFAULT '[]'::jsonb NOT NULL,
    "eligibleContractTypes" jsonb DEFAULT '[]'::jsonb NOT NULL,
    "periodScope" text DEFAULT 'month'::text NOT NULL,
    "startsAt" date,
    "endsAt" date,
    "payrollTreatment" text DEFAULT 'clt_variable_pay'::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    "createdBy" text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "incentive_plans_audienceFunction_check" CHECK (("audienceFunction" = ANY (ARRAY['all'::text, 'barber'::text, 'attendant'::text, 'cashier'::text, 'manager'::text, 'sales'::text]))),
    CONSTRAINT "incentive_plans_payrollTreatment_check" CHECK (("payrollTreatment" = ANY (ARRAY['clt_variable_pay'::text, 'pj_mei_payable'::text, 'informational'::text]))),
    CONSTRAINT "incentive_plans_periodScope_check" CHECK (("periodScope" = ANY (ARRAY['day'::text, 'week'::text, 'month'::text]))),
    CONSTRAINT incentive_plans_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'paused'::text, 'archived'::text])))
);


--
-- Name: incentive_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.incentive_results (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "planId" uuid NOT NULL,
    "ruleId" uuid NOT NULL,
    "memberId" text NOT NULL,
    period text NOT NULL,
    "metricValue" numeric DEFAULT 0 NOT NULL,
    "targetValue" numeric DEFAULT 0 NOT NULL,
    progress numeric DEFAULT 0 NOT NULL,
    "estimatedPayout" numeric DEFAULT 0 NOT NULL,
    "sourceSummary" jsonb DEFAULT '{}'::jsonb NOT NULL,
    "calculatedAt" timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: incentive_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.incentive_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "planId" uuid NOT NULL,
    metric text NOT NULL,
    "targetValue" numeric DEFAULT 0 NOT NULL,
    "rewardType" text DEFAULT 'fixed_bonus'::text NOT NULL,
    "rewardValue" numeric DEFAULT 0 NOT NULL,
    "acceleratorRate" numeric,
    "capAmount" numeric,
    "cashTolerance" numeric DEFAULT 5,
    active boolean DEFAULT true NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT incentive_rules_metric_check CHECK ((metric = ANY (ARRAY['revenue'::text, 'service_sales'::text, 'product_sales'::text, 'subscription_sales'::text, 'attendance'::text, 'cash_balance'::text, 'cash_difference'::text, 'manual'::text]))),
    CONSTRAINT "incentive_rules_rewardType_check" CHECK (("rewardType" = ANY (ARRAY['fixed_bonus'::text, 'commission_rate'::text, 'accelerator'::text])))
);


--
-- Name: instagram_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.instagram_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider text DEFAULT 'instagram'::text NOT NULL,
    "providerAccountId" text,
    username text,
    "accountType" text DEFAULT 'business'::text,
    "accessToken" text,
    "tokenExpiresAt" timestamp with time zone,
    status text DEFAULT 'disconnected'::text NOT NULL,
    "lastSyncAt" timestamp with time zone,
    "lastError" text,
    metadata jsonb DEFAULT '{}'::jsonb,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT instagram_connections_status_check CHECK ((status = ANY (ARRAY['connected'::text, 'disconnected'::text, 'error'::text])))
);


--
-- Name: invoice_emitters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_emitters (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    type text DEFAULT 'company'::text NOT NULL,
    name text NOT NULL,
    "tradeName" text,
    cnpj text NOT NULL,
    "taxRegime" text,
    "municipalRegistration" text,
    "stateRegistration" text,
    cnae text,
    address text,
    city text,
    state text,
    zip text,
    email text,
    phone text,
    "nfseEnvironment" text,
    "nfseSeries" text,
    "nfseNextNumber" integer DEFAULT 1,
    "nfseIssRate" numeric(6,4) DEFAULT 5,
    "defaultServiceCode" text,
    "nfceEnvironment" text,
    "nfceSeries" text,
    "nfceCsc" text,
    "nfceTokenId" text,
    series text,
    "nextNumber" integer DEFAULT 1,
    "certificateFile" text,
    "certificatePassword" text,
    "certificateName" text,
    "certificateExpiry" timestamp with time zone,
    "certificateStatus" text DEFAULT 'missing'::text,
    "focusNfeToken" text,
    "ibgeMunicipio" text,
    active boolean DEFAULT true,
    "memberId" text,
    "unitId" text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now()
);


--
-- Name: invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    number text,
    series text,
    "docType" text DEFAULT 'nfse'::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    "emitterId" text,
    "emitterName" text,
    "clientId" text,
    "clientName" text,
    "clientCpfCnpj" text,
    "clientEmail" text,
    "clientAddress" text,
    "clientPhone" text,
    "comandaId" uuid,
    "appointmentId" text,
    "subscriptionId" uuid,
    period text,
    "paymentMethod" text,
    "professionalId" text,
    "professionalName" text,
    items jsonb DEFAULT '[]'::jsonb,
    "totalServices" numeric(12,2) DEFAULT 0,
    "totalProducts" numeric(12,2) DEFAULT 0,
    "totalAmount" numeric(12,2) DEFAULT 0,
    "discountAmount" numeric(12,2) DEFAULT 0,
    "issTotal" numeric(12,2),
    "icmsTotal" numeric(12,2),
    "pisTotal" numeric(12,2),
    "cofinsTotal" numeric(12,2),
    "taxSummary" text,
    "protocolNumber" text,
    "authorizationDate" timestamp with time zone,
    "rejectionReason" text,
    "cancellationReason" text,
    "correctionText" text,
    "pdfUrl" text,
    "xmlUrl" text,
    "focusNfeRef" text,
    "focusNfeChave" text,
    "danfeUrl" text,
    "unitId" text,
    events jsonb DEFAULT '[]'::jsonb,
    notes text,
    "createdBy" text DEFAULT 'system'::text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now()
);


--
-- Name: member_permission_overrides; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.member_permission_overrides (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "userId" text NOT NULL,
    permissions jsonb DEFAULT '{}'::jsonb NOT NULL,
    reason text,
    "updatedBy" text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now()
);


--
-- Name: payment_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_records (
    id text NOT NULL,
    "employeeId" text NOT NULL,
    period text NOT NULL,
    "grossSalary" numeric(12,2) NOT NULL,
    "netSalary" numeric(12,2) NOT NULL,
    inss numeric(12,2) DEFAULT 0 NOT NULL,
    irrf numeric(12,2) DEFAULT 0 NOT NULL,
    fgts numeric(12,2) DEFAULT 0 NOT NULL,
    commissions numeric(12,2) DEFAULT 0 NOT NULL,
    deductions numeric(12,2) DEFAULT 0 NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    "paidAt" timestamp(3) without time zone,
    "paidBy" text,
    "paymentMethod" text,
    "transactionId" text,
    notes text,
    "receiptUrl" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "unitId" text,
    "scopeUnitIds" jsonb DEFAULT '[]'::jsonb NOT NULL,
    "commissionIds" jsonb DEFAULT '[]'::jsonb NOT NULL,
    "withdrawalIds" jsonb DEFAULT '[]'::jsonb NOT NULL
);

ALTER TABLE ONLY public.payment_records REPLICA IDENTITY FULL;


--
-- Name: payroll_periods; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payroll_periods (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    period text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    "closedAt" timestamp with time zone,
    "closedBy" text,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: personal_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.personal_tasks (
    id integer NOT NULL,
    text text NOT NULL,
    scope text NOT NULL,
    completed boolean DEFAULT false NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "completedAt" timestamp(3) without time zone,
    "assigneeId" text NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ONLY public.personal_tasks REPLICA IDENTITY FULL;


--
-- Name: personal_tasks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.personal_tasks_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: personal_tasks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.personal_tasks_id_seq OWNED BY public.personal_tasks.id;


--
-- Name: pipeline_notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pipeline_notes (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "clientId" text,
    client_id text,
    note text,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: pipeline_stages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pipeline_stages (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "clientId" text NOT NULL,
    stage text NOT NULL,
    notes text,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.pipeline_stages REPLICA IDENTITY FULL;


--
-- Name: product_movements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_movements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "productId" uuid NOT NULL,
    type text NOT NULL,
    quantity integer NOT NULL,
    "previousStock" integer DEFAULT 0 NOT NULL,
    "newStock" integer DEFAULT 0 NOT NULL,
    reason text,
    "referenceId" text,
    "createdBy" text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "reversedAt" timestamp with time zone,
    "reversedBy" text,
    "reversalReason" text,
    CONSTRAINT product_movements_type_check CHECK ((type = ANY (ARRAY['entrada'::text, 'saida'::text, 'ajuste'::text, 'venda'::text])))
);


--
-- Name: product_suppliers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_suppliers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    "contactName" text,
    phone text,
    email text,
    website text,
    cnpj text,
    address text,
    notes text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now()
);


--
-- Name: products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.products (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    brand text,
    category text DEFAULT 'pomada'::text,
    "costPrice" numeric(10,2) DEFAULT 0,
    "sellPrice" numeric(10,2) DEFAULT 0 NOT NULL,
    stock integer DEFAULT 0,
    "minStock" integer DEFAULT 5,
    active boolean DEFAULT true,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    image text,
    barcode text,
    unit text DEFAULT 'un'::text,
    weight numeric(10,2) DEFAULT NULL::numeric,
    notes text,
    "supplierId" uuid,
    "unitId" text
);

ALTER TABLE ONLY public.products REPLICA IDENTITY FULL;


--
-- Name: professional_fiscal_data; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.professional_fiscal_data (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "memberId" text NOT NULL,
    cnpj text NOT NULL,
    "razaoSocial" text NOT NULL,
    "nomeFantasia" text,
    "taxRegime" text DEFAULT 'mei'::text,
    "emissionVia" text DEFAULT 'cnpj_empresa'::text,
    "municipalRegistration" text,
    "stateRegistration" text,
    cnae text,
    address text,
    city text,
    state text,
    zip text,
    "certificateFile" text,
    "certificatePassword" text,
    "certificateName" text,
    "certificateExpiry" timestamp with time zone,
    "certificateStatus" text DEFAULT 'missing'::text,
    "fiscalStatus" text DEFAULT 'pending'::text,
    active boolean DEFAULT true,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now()
);


--
-- Name: projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projects (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    title text NOT NULL,
    description text,
    "clientId" text NOT NULL,
    status public."TaskStatus" DEFAULT 'TODO'::public."TaskStatus" NOT NULL,
    priority public."Priority" DEFAULT 'MEDIUM'::public."Priority" NOT NULL,
    progress integer DEFAULT 0 NOT NULL,
    "startDate" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "dueDate" timestamp(3) without time zone,
    budget numeric(12,2) DEFAULT 0 NOT NULL,
    tags text[],
    "createdById" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: purchase_order_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_order_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "purchaseOrderId" uuid NOT NULL,
    "productId" uuid,
    "productName" text NOT NULL,
    quantity integer DEFAULT 1 NOT NULL,
    "unitCost" numeric(12,2) DEFAULT 0 NOT NULL,
    "totalCost" numeric(12,2) DEFAULT 0 NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now()
);


--
-- Name: purchase_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "supplierId" uuid,
    "supplierName" text NOT NULL,
    "nfNumber" text,
    "orderDate" timestamp with time zone DEFAULT now() NOT NULL,
    "deliveryDate" timestamp with time zone,
    status text DEFAULT 'pending'::text NOT NULL,
    "totalAmount" numeric(12,2) DEFAULT 0 NOT NULL,
    notes text,
    "createdBy" text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT purchase_orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'received'::text, 'cancelled'::text])))
);


--
-- Name: push_automation_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_automation_config (
    id text NOT NULL,
    enabled boolean DEFAULT true,
    config jsonb NOT NULL,
    "messageTemplate" text NOT NULL,
    "imageUrl" text,
    "updatedAt" timestamp with time zone DEFAULT now()
);

ALTER TABLE ONLY public.push_automation_config REPLICA IDENTITY FULL;


--
-- Name: push_campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_campaigns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    type text DEFAULT 'campaign'::text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    "imageUrl" text,
    "targetUrl" text DEFAULT '/#/site'::text,
    segment text DEFAULT 'all'::text,
    "targetClientId" text,
    "filterCriteria" jsonb,
    schedule text,
    recurrence text,
    enabled boolean DEFAULT true,
    status text DEFAULT 'draft'::text,
    "sentCount" integer DEFAULT 0,
    "failedCount" integer DEFAULT 0,
    "scheduledAt" timestamp with time zone,
    "sentAt" timestamp with time zone,
    "createdAt" timestamp with time zone DEFAULT now(),
    "createdBy" text
);


--
-- Name: push_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "campaignId" uuid,
    "clientId" text,
    type text NOT NULL,
    title text NOT NULL,
    body text,
    status text DEFAULT 'sent'::text,
    "errorDetail" text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "recipientType" text DEFAULT 'client'::text,
    "recipientId" text
);


--
-- Name: push_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "clientId" text NOT NULL,
    "authUserId" text NOT NULL,
    endpoint text NOT NULL,
    keys jsonb NOT NULL,
    "userAgent" text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    "recipientType" text DEFAULT 'client'::text,
    "recipientId" text
);


--
-- Name: recurring_expenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recurring_expenses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    amount numeric(12,2) NOT NULL,
    category text DEFAULT 'other'::text NOT NULL,
    "dueDay" integer DEFAULT 1 NOT NULL,
    recurrence text DEFAULT 'monthly'::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    "lastPaidAt" timestamp with time zone,
    "lastPaidAmount" numeric(12,2),
    notes text,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.recurring_expenses REPLICA IDENTITY FULL;


--
-- Name: role_permissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.role_permissions (
    id text NOT NULL,
    role public."UserRole" NOT NULL,
    permissions jsonb DEFAULT '{}'::jsonb NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL
);


--
-- Name: schedule_change_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_change_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "memberId" text NOT NULL,
    "teamMemberId" text,
    "requestedBy" text,
    type text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    date date NOT NULL,
    "targetMemberId" text,
    "startTime" text,
    "endTime" text,
    "breakStart" text,
    "breakEnd" text,
    reason text,
    "managerNote" text,
    "reviewedBy" text,
    "reviewedAt" timestamp with time zone,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT schedule_change_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text]))),
    CONSTRAINT schedule_change_requests_type_check CHECK ((type = ANY (ARRAY['day_off'::text, 'shift_swap'::text, 'special_hours'::text])))
);

ALTER TABLE ONLY public.schedule_change_requests REPLICA IDENTITY FULL;


--
-- Name: schedule_publications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_publications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "weekStart" date NOT NULL,
    "unitId" text,
    status text DEFAULT 'draft'::text NOT NULL,
    "publishedBy" text,
    "publishedAt" timestamp with time zone,
    notes text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT schedule_publications_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text])))
);

ALTER TABLE ONLY public.schedule_publications REPLICA IDENTITY FULL;


--
-- Name: service_credentials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.service_credentials (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "clientId" text NOT NULL,
    "serviceName" text NOT NULL,
    category text DEFAULT 'other'::text NOT NULL,
    url text,
    username text,
    password text NOT NULL,
    notes text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.service_credentials REPLICA IDENTITY FULL;


--
-- Name: services; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.services (
    id text NOT NULL,
    name text NOT NULL,
    description text,
    price numeric(12,2) NOT NULL,
    cost numeric(12,2) NOT NULL,
    type text DEFAULT 'One-Time'::text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone NOT NULL,
    "unitId" text,
    duration integer DEFAULT 30,
    category text DEFAULT 'corte'::text,
    commission numeric(5,2) DEFAULT 50.00,
    "assistantCommission" numeric(5,2) DEFAULT 0,
    "priceVaries" boolean DEFAULT false,
    "returnForecast" integer DEFAULT 30,
    "allowsOnlineBooking" boolean DEFAULT true,
    "registerAllProfessionals" boolean DEFAULT true,
    image text,
    "unitScope" text DEFAULT 'all'::text NOT NULL,
    "allowedUnitIds" jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT services_allowed_unit_ids_array_check CHECK ((jsonb_typeof("allowedUnitIds") = 'array'::text)),
    CONSTRAINT services_unit_scope_check CHECK (("unitScope" = ANY (ARRAY['all'::text, 'specific'::text])))
);

ALTER TABLE ONLY public.services REPLICA IDENTITY FULL;


--
-- Name: store_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.store_settings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    key text NOT NULL,
    value text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: subscription_interests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subscription_interests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "clientId" text NOT NULL,
    "clientName" text,
    "planId" uuid,
    "planName" text,
    status text DEFAULT 'pending'::text,
    "createdAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT subscription_interests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'contacted'::text, 'converted'::text, 'dismissed'::text])))
);


--
-- Name: subscription_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subscription_plans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    price numeric(10,2) DEFAULT 0 NOT NULL,
    "servicesIncluded" text[] DEFAULT '{}'::text[],
    "maxUsesPerMonth" integer,
    "durationDays" integer DEFAULT 30,
    active boolean DEFAULT true,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    recurrence text DEFAULT 'monthly'::text,
    "availableForSale" boolean DEFAULT true,
    "creditEnabled" boolean DEFAULT true,
    "creditPrice" numeric(10,2),
    "boletoEnabled" boolean DEFAULT false,
    "boletoPrice" numeric(10,2),
    benefits text[] DEFAULT '{}'::text[],
    "planServices" jsonb DEFAULT '[]'::jsonb,
    "planProducts" jsonb DEFAULT '[]'::jsonb,
    "disabledDays" integer[] DEFAULT '{}'::integer[],
    "excludedProfessionals" text[] DEFAULT '{}'::text[],
    "unitScope" text DEFAULT 'all'::text,
    "allowedUnitIds" text[] DEFAULT '{}'::text[],
    "comboMode" boolean DEFAULT false,
    "comboServiceIds" jsonb DEFAULT '[]'::jsonb,
    "saleCommission" numeric(10,2),
    "saleCommissionType" text,
    CONSTRAINT subscription_plans_recurrence_check CHECK ((recurrence = ANY (ARRAY['monthly'::text, 'quarterly'::text, 'semiannual'::text, 'annual'::text]))),
    CONSTRAINT "subscription_plans_saleCommissionType_check" CHECK (("saleCommissionType" = ANY (ARRAY['fixed'::text, 'percentage'::text])))
);

ALTER TABLE ONLY public.subscription_plans REPLICA IDENTITY FULL;


--
-- Name: COLUMN subscription_plans."comboMode"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.subscription_plans."comboMode" IS 'When true, booking all combo services = 1 use, partial = 0.5';


--
-- Name: COLUMN subscription_plans."comboServiceIds"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.subscription_plans."comboServiceIds" IS 'Service IDs that form the combo group';


--
-- Name: subscription_unit_transfers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subscription_unit_transfers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "subscriptionId" uuid NOT NULL,
    "clientId" text NOT NULL,
    "fromUnitId" text,
    "toUnitId" text NOT NULL,
    status text DEFAULT 'scheduled'::text NOT NULL,
    "requestedAt" timestamp with time zone DEFAULT now() NOT NULL,
    "effectiveDate" date NOT NULL,
    "prepareAt" timestamp with time zone NOT NULL,
    "oldGatewaySubscriptionId" text,
    "oldGatewayCancelledAt" timestamp with time zone,
    "newGatewaySubscriptionId" text,
    "targetGatewayCustomerId" text,
    "targetCreditCardToken" text,
    "cardBrand" text,
    "cardLast4" text,
    "oldPendingPaymentIds" text[] DEFAULT '{}'::text[],
    error text,
    "completedAt" timestamp with time zone,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT subscription_unit_transfers_status_check CHECK ((status = ANY (ARRAY['scheduled'::text, 'card_ready'::text, 'preparing'::text, 'prepared'::text, 'payment_failed'::text, 'completed'::text, 'failed'::text, 'cancelled'::text])))
);


--
-- Name: subscription_usage_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subscription_usage_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "subscriptionId" uuid NOT NULL,
    "comandaId" uuid,
    "comandaItemId" uuid,
    "itemId" text NOT NULL,
    type text NOT NULL,
    "discountApplied" numeric(5,2) NOT NULL,
    "originalPrice" numeric(10,2),
    "finalPrice" numeric(10,2),
    "usedAt" timestamp with time zone DEFAULT now(),
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT subscription_usage_log_type_check CHECK ((type = ANY (ARRAY['service'::text, 'product'::text])))
);


--
-- Name: subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "planId" uuid NOT NULL,
    "clientId" text NOT NULL,
    "clientName" text,
    status text DEFAULT 'active'::text,
    "startDate" timestamp with time zone DEFAULT now() NOT NULL,
    "endDate" timestamp with time zone,
    "usesThisMonth" numeric(5,1) DEFAULT 0,
    "paymentDay" integer DEFAULT 5,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    "paymentMethod" text,
    "gatewayCustomerId" text,
    "gatewaySubscriptionId" text,
    "lastPaymentDate" timestamp with time zone,
    "nextPaymentDate" timestamp with time zone,
    "invoiceUrl" text,
    "cardBrand" text,
    "cardLast4" text,
    "billingEmail" text,
    "soldBy" text,
    "soldByName" text,
    "saleChannel" text,
    "saleCommission" numeric(10,2),
    "saleCommissionType" text,
    "autoRenew" boolean DEFAULT true,
    "cancellationReason" text,
    notes text,
    "creditCardToken" text,
    "unitId" text,
    "currentInvoiceUrl" text,
    "currentBankSlipUrl" text,
    "currentPixQrCode" text,
    "lastWebhookAt" timestamp with time zone,
    "failedAttempts" integer DEFAULT 0,
    "pausedAt" timestamp with time zone,
    "cancelledAt" timestamp with time zone,
    CONSTRAINT "subscriptions_paymentMethod_check" CHECK (("paymentMethod" = ANY (ARRAY['credit'::text, 'boleto'::text, 'pix'::text]))),
    CONSTRAINT "subscriptions_saleCommissionType_check" CHECK (("saleCommissionType" = ANY (ARRAY['fixed'::text, 'percentage'::text]))),
    CONSTRAINT subscriptions_status_check CHECK ((status = ANY (ARRAY['active'::text, 'paused'::text, 'cancelled'::text, 'overdue'::text, 'pending_payment'::text])))
);

ALTER TABLE ONLY public.subscriptions REPLICA IDENTITY FULL;


--
-- Name: COLUMN subscriptions."usesThisMonth"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.subscriptions."usesThisMonth" IS 'DECIMAL for fractional combo usage (1.0 = full, 0.5 = partial)';


--
-- Name: COLUMN subscriptions."creditCardToken"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.subscriptions."creditCardToken" IS 'Asaas tokenized credit card for reactivation without re-entering card data';


--
-- Name: system_notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_notifications (
    id text NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    message text NOT NULL,
    read boolean DEFAULT false NOT NULL,
    "actionLabel" text,
    "actionPath" text,
    "userId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ONLY public.system_notifications REPLICA IDENTITY FULL;


--
-- Name: tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tasks (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    title text NOT NULL,
    description text,
    status public."TaskStatus" DEFAULT 'TODO'::public."TaskStatus" NOT NULL,
    priority public."Priority" DEFAULT 'MEDIUM'::public."Priority" NOT NULL,
    "dueDate" timestamp(3) without time zone,
    "projectId" text,
    "assignedToId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "salesExecutiveId" text,
    "clientName" text DEFAULT ''::text,
    "clientPhone" text DEFAULT ''::text,
    segment text DEFAULT ''::text,
    deadline integer DEFAULT 7,
    "daysLeft" integer DEFAULT 0
);


--
-- Name: team_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.team_members (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "userId" text NOT NULL,
    "baseSalary" numeric(10,2) NOT NULL,
    "commissionRate" numeric(5,4) DEFAULT 0.20 NOT NULL,
    "joinDate" timestamp(3) without time zone NOT NULL,
    department text,
    "birthDate" timestamp(3) without time zone,
    cpf text,
    address text,
    "totalSales" numeric(12,2) DEFAULT 0 NOT NULL,
    "totalCommissions" numeric(12,2) DEFAULT 0 NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    contract_type text DEFAULT 'CLT'::text,
    payment_preference text DEFAULT 'Mensal'::text,
    pix_key text,
    bank_info jsonb DEFAULT '{}'::jsonb,
    admission_date date,
    salary numeric(10,2) DEFAULT 0,
    specialties text[] DEFAULT '{}'::text[],
    station text,
    "subscriptionCommission" numeric(5,4) DEFAULT 0.20,
    "productCommission" numeric(5,4) DEFAULT 0.10,
    "contractType" text DEFAULT 'CLT'::text,
    "paymentPreference" text DEFAULT 'Mensal'::text,
    "pixKey" text,
    "bankInfo" jsonb,
    "admissionDate" timestamp(3) without time zone
);

ALTER TABLE ONLY public.team_members REPLICA IDENTITY FULL;


--
-- Name: time_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.time_entries (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "teamMemberId" text NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    "clockIn" text,
    "clockOut" text,
    "breakMinutes" integer,
    "totalMinutes" integer,
    type text DEFAULT 'regular'::text NOT NULL,
    notes text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.time_entries REPLICA IDENTITY FULL;


--
-- Name: transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.transactions (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    description text NOT NULL,
    amount numeric(12,2) NOT NULL,
    type public."TransactionType" NOT NULL,
    date timestamp(3) without time zone NOT NULL,
    status public."TransactionStatus" DEFAULT 'PENDING'::public."TransactionStatus" NOT NULL,
    category text,
    "clientId" text,
    "accountId" text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "unitId" text
);

ALTER TABLE ONLY public.transactions REPLICA IDENTITY FULL;


--
-- Name: unit_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.unit_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "unitId" uuid NOT NULL,
    "userId" text NOT NULL,
    role text DEFAULT 'member'::text,
    "isPrimary" boolean DEFAULT false,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.unit_members REPLICA IDENTITY FULL;


--
-- Name: units; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.units (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    "tradeName" text,
    cnpj text,
    address text NOT NULL,
    city text NOT NULL,
    state text DEFAULT 'SP'::text NOT NULL,
    zip text,
    phone text NOT NULL,
    email text,
    "managerId" text,
    "managerName" text,
    status text DEFAULT 'active'::text,
    image text,
    "openingDate" date,
    "maxCapacity" integer DEFAULT 6,
    "operatingHours" text DEFAULT '09:00 - 20:00'::text,
    notes text,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    "deletedAt" timestamp with time zone,
    CONSTRAINT units_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'opening'::text])))
);

ALTER TABLE ONLY public.units REPLICA IDENTITY FULL;


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    email text NOT NULL,
    name text NOT NULL,
    password text,
    role public."UserRole" DEFAULT 'SUPPORT'::public."UserRole" NOT NULL,
    phone text,
    avatar text,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.users REPLICA IDENTITY FULL;


--
-- Name: vacations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vacations (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "teamMemberId" text NOT NULL,
    "startDate" timestamp(3) without time zone NOT NULL,
    "endDate" timestamp(3) without time zone NOT NULL,
    days integer NOT NULL,
    type text DEFAULT 'vacation'::text NOT NULL,
    status public."VacationStatus" DEFAULT 'PENDING'::public."VacationStatus" NOT NULL,
    notes text,
    "approvedBy" text,
    "approvedAt" timestamp(3) without time zone,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

ALTER TABLE ONLY public.vacations REPLICA IDENTITY FULL;


--
-- Name: weekly_checkins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.weekly_checkins (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "employeeId" text NOT NULL,
    "periodStart" text NOT NULL,
    satisfaction integer DEFAULT 3 NOT NULL,
    highlights text,
    blockers text,
    "needHelp" text,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT satisfaction_range CHECK (((satisfaction >= 1) AND (satisfaction <= 5)))
);

ALTER TABLE ONLY public.weekly_checkins REPLICA IDENTITY FULL;


--
-- Name: withdrawals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.withdrawals (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "employeeId" text NOT NULL,
    amount numeric(12,2) NOT NULL,
    reason text NOT NULL,
    description text,
    date timestamp(3) without time zone NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP,
    "unitId" text,
    "paymentRecordId" text,
    "compensatedAt" timestamp with time zone
);

ALTER TABLE ONLY public.withdrawals REPLICA IDENTITY FULL;


--
-- Name: work_schedule_exceptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.work_schedule_exceptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "memberId" text NOT NULL,
    "teamMemberId" text,
    date date NOT NULL,
    type text NOT NULL,
    "startTime" text,
    "endTime" text,
    "breakStart" text,
    "breakEnd" text,
    reason text,
    status text DEFAULT 'active'::text NOT NULL,
    source text DEFAULT 'manual'::text,
    "requestId" uuid,
    "createdBy" text,
    "approvedBy" text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    CONSTRAINT work_schedule_exceptions_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'request'::text, 'vacation'::text]))),
    CONSTRAINT work_schedule_exceptions_status_check CHECK ((status = ANY (ARRAY['active'::text, 'cancelled'::text]))),
    CONSTRAINT work_schedule_exceptions_type_check CHECK ((type = ANY (ARRAY['day_off'::text, 'special_hours'::text, 'blocked'::text])))
);

ALTER TABLE ONLY public.work_schedule_exceptions REPLICA IDENTITY FULL;


--
-- Name: work_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.work_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "memberId" text NOT NULL,
    "dayOfWeek" integer NOT NULL,
    "startTime" text,
    "endTime" text,
    "breakStart" text,
    "breakEnd" text,
    "isOff" boolean DEFAULT false,
    "templateName" text,
    "createdAt" timestamp with time zone DEFAULT now(),
    "updatedAt" timestamp with time zone DEFAULT now(),
    "teamMemberId" text,
    CONSTRAINT "work_schedules_dayOfWeek_check" CHECK ((("dayOfWeek" >= 0) AND ("dayOfWeek" <= 6)))
);

ALTER TABLE ONLY public.work_schedules REPLICA IDENTITY FULL;


--
-- Name: personal_tasks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_tasks ALTER COLUMN id SET DEFAULT nextval('public.personal_tasks_id_seq'::regclass);


--
-- Name: ai_feed_suggestions ai_feed_suggestions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_feed_suggestions
    ADD CONSTRAINT ai_feed_suggestions_pkey PRIMARY KEY (id);


--
-- Name: app_settings app_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_settings
    ADD CONSTRAINT app_settings_pkey PRIMARY KEY (id);


--
-- Name: bank_accounts bank_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_accounts
    ADD CONSTRAINT bank_accounts_pkey PRIMARY KEY (id);


--
-- Name: barber_notifications barber_notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.barber_notifications
    ADD CONSTRAINT barber_notifications_pkey PRIMARY KEY (id);


--
-- Name: billing_events billing_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.billing_events
    ADD CONSTRAINT billing_events_pkey PRIMARY KEY (id);


--
-- Name: billing_gateway_config billing_gateway_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.billing_gateway_config
    ADD CONSTRAINT billing_gateway_config_pkey PRIMARY KEY (id);


--
-- Name: budgets budgets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.budgets
    ADD CONSTRAINT budgets_pkey PRIMARY KEY (id);


--
-- Name: calendar_events calendar_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_events
    ADD CONSTRAINT calendar_events_pkey PRIMARY KEY (id);


--
-- Name: client_gateway_customers client_gateway_customers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_gateway_customers
    ADD CONSTRAINT client_gateway_customers_pkey PRIMARY KEY (id);


--
-- Name: client_interactions client_interactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_interactions
    ADD CONSTRAINT client_interactions_pkey PRIMARY KEY (id);


--
-- Name: client_notifications client_notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_notifications
    ADD CONSTRAINT client_notifications_pkey PRIMARY KEY (id);


--
-- Name: client_reviews client_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_reviews
    ADD CONSTRAINT client_reviews_pkey PRIMARY KEY (id);


--
-- Name: client_saved_inspirations client_saved_inspirations_clientId_postId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_saved_inspirations
    ADD CONSTRAINT "client_saved_inspirations_clientId_postId_key" UNIQUE ("clientId", "postId");


--
-- Name: client_saved_inspirations client_saved_inspirations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_saved_inspirations
    ADD CONSTRAINT client_saved_inspirations_pkey PRIMARY KEY (id);


--
-- Name: clients clients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.clients
    ADD CONSTRAINT clients_pkey PRIMARY KEY (id);


--
-- Name: comanda_items comanda_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comanda_items
    ADD CONSTRAINT comanda_items_pkey PRIMARY KEY (id);


--
-- Name: comandas comandas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comandas
    ADD CONSTRAINT comandas_pkey PRIMARY KEY (id);


--
-- Name: commission_calculation_runs commission_calculation_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_calculation_runs
    ADD CONSTRAINT commission_calculation_runs_pkey PRIMARY KEY (id);


--
-- Name: commission_goals commission_goals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_goals
    ADD CONSTRAINT commission_goals_pkey PRIMARY KEY (id);


--
-- Name: commission_pool_items commission_pool_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_pool_items
    ADD CONSTRAINT commission_pool_items_pkey PRIMARY KEY (id);


--
-- Name: commission_pool_items commission_pool_items_poolId_comandaItemId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_pool_items
    ADD CONSTRAINT "commission_pool_items_poolId_comandaItemId_key" UNIQUE ("poolId", "comandaItemId");


--
-- Name: commission_pool_participants commission_pool_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_pool_participants
    ADD CONSTRAINT commission_pool_participants_pkey PRIMARY KEY (id);


--
-- Name: commission_pools commission_pools_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_pools
    ADD CONSTRAINT commission_pools_pkey PRIMARY KEY (id);


--
-- Name: commission_rule_targets commission_rule_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_rule_targets
    ADD CONSTRAINT commission_rule_targets_pkey PRIMARY KEY (id);


--
-- Name: commission_rule_targets commission_rule_targets_ruleId_targetType_targetId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_rule_targets
    ADD CONSTRAINT "commission_rule_targets_ruleId_targetType_targetId_key" UNIQUE ("ruleId", "targetType", "targetId");


--
-- Name: commission_rule_tiers commission_rule_tiers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_rule_tiers
    ADD CONSTRAINT commission_rule_tiers_pkey PRIMARY KEY (id);


--
-- Name: commission_rules commission_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_rules
    ADD CONSTRAINT commission_rules_pkey PRIMARY KEY (id);


--
-- Name: commissions commissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commissions
    ADD CONSTRAINT commissions_pkey PRIMARY KEY (id);


--
-- Name: contracts contracts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contracts
    ADD CONSTRAINT contracts_pkey PRIMARY KEY (id);


--
-- Name: evaluations evaluations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.evaluations
    ADD CONSTRAINT evaluations_pkey PRIMARY KEY (id);


--
-- Name: feed_campaign_drafts feed_campaign_drafts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_campaign_drafts
    ADD CONSTRAINT feed_campaign_drafts_pkey PRIMARY KEY (id);


--
-- Name: feed_events feed_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_events
    ADD CONSTRAINT feed_events_pkey PRIMARY KEY (id);


--
-- Name: feed_post_mappings feed_post_mappings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_post_mappings
    ADD CONSTRAINT feed_post_mappings_pkey PRIMARY KEY (id);


--
-- Name: feed_post_mappings feed_post_mappings_postId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_post_mappings
    ADD CONSTRAINT "feed_post_mappings_postId_key" UNIQUE ("postId");


--
-- Name: feed_post_media feed_post_media_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_post_media
    ADD CONSTRAINT feed_post_media_pkey PRIMARY KEY (id);


--
-- Name: feed_posts feed_posts_instagramMediaId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_posts
    ADD CONSTRAINT "feed_posts_instagramMediaId_key" UNIQUE ("instagramMediaId");


--
-- Name: feed_posts feed_posts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_posts
    ADD CONSTRAINT feed_posts_pkey PRIMARY KEY (id);


--
-- Name: fiscal_settings fiscal_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fiscal_settings
    ADD CONSTRAINT fiscal_settings_pkey PRIMARY KEY (id);


--
-- Name: goals goals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.goals
    ADD CONSTRAINT goals_pkey PRIMARY KEY (id);


--
-- Name: incentive_payouts incentive_payouts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incentive_payouts
    ADD CONSTRAINT incentive_payouts_pkey PRIMARY KEY (id);


--
-- Name: incentive_plans incentive_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incentive_plans
    ADD CONSTRAINT incentive_plans_pkey PRIMARY KEY (id);


--
-- Name: incentive_results incentive_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incentive_results
    ADD CONSTRAINT incentive_results_pkey PRIMARY KEY (id);


--
-- Name: incentive_results incentive_results_ruleId_memberId_period_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incentive_results
    ADD CONSTRAINT "incentive_results_ruleId_memberId_period_key" UNIQUE ("ruleId", "memberId", period);


--
-- Name: incentive_rules incentive_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incentive_rules
    ADD CONSTRAINT incentive_rules_pkey PRIMARY KEY (id);


--
-- Name: instagram_connections instagram_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.instagram_connections
    ADD CONSTRAINT instagram_connections_pkey PRIMARY KEY (id);


--
-- Name: instagram_connections instagram_connections_providerAccountId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.instagram_connections
    ADD CONSTRAINT "instagram_connections_providerAccountId_key" UNIQUE ("providerAccountId");


--
-- Name: invoice_emitters invoice_emitters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_emitters
    ADD CONSTRAINT invoice_emitters_pkey PRIMARY KEY (id);


--
-- Name: invoices invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_pkey PRIMARY KEY (id);


--
-- Name: member_permission_overrides member_permission_overrides_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.member_permission_overrides
    ADD CONSTRAINT member_permission_overrides_pkey PRIMARY KEY (id);


--
-- Name: payment_records payment_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_records
    ADD CONSTRAINT payment_records_pkey PRIMARY KEY (id);


--
-- Name: payroll_periods payroll_periods_period_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_periods
    ADD CONSTRAINT payroll_periods_period_key UNIQUE (period);


--
-- Name: payroll_periods payroll_periods_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_periods
    ADD CONSTRAINT payroll_periods_pkey PRIMARY KEY (id);


--
-- Name: personal_tasks personal_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personal_tasks
    ADD CONSTRAINT personal_tasks_pkey PRIMARY KEY (id);


--
-- Name: pipeline_notes pipeline_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pipeline_notes
    ADD CONSTRAINT pipeline_notes_pkey PRIMARY KEY (id);


--
-- Name: pipeline_stages pipeline_stages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pipeline_stages
    ADD CONSTRAINT pipeline_stages_pkey PRIMARY KEY (id);


--
-- Name: product_movements product_movements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_movements
    ADD CONSTRAINT product_movements_pkey PRIMARY KEY (id);


--
-- Name: product_suppliers product_suppliers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_suppliers
    ADD CONSTRAINT product_suppliers_pkey PRIMARY KEY (id);


--
-- Name: products products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);


--
-- Name: professional_fiscal_data professional_fiscal_data_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.professional_fiscal_data
    ADD CONSTRAINT professional_fiscal_data_pkey PRIMARY KEY (id);


--
-- Name: projects projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);


--
-- Name: purchase_order_items purchase_order_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_order_items
    ADD CONSTRAINT purchase_order_items_pkey PRIMARY KEY (id);


--
-- Name: purchase_orders purchase_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_pkey PRIMARY KEY (id);


--
-- Name: push_automation_config push_automation_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_automation_config
    ADD CONSTRAINT push_automation_config_pkey PRIMARY KEY (id);


--
-- Name: push_campaigns push_campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_campaigns
    ADD CONSTRAINT push_campaigns_pkey PRIMARY KEY (id);


--
-- Name: push_log push_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_log
    ADD CONSTRAINT push_log_pkey PRIMARY KEY (id);


--
-- Name: push_subscriptions push_subscriptions_endpoint_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint);


--
-- Name: push_subscriptions push_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: recurring_expenses recurring_expenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recurring_expenses
    ADD CONSTRAINT recurring_expenses_pkey PRIMARY KEY (id);


--
-- Name: role_permissions role_permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_permissions
    ADD CONSTRAINT role_permissions_pkey PRIMARY KEY (id);


--
-- Name: schedule_change_requests schedule_change_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_change_requests
    ADD CONSTRAINT schedule_change_requests_pkey PRIMARY KEY (id);


--
-- Name: schedule_publications schedule_publications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_publications
    ADD CONSTRAINT schedule_publications_pkey PRIMARY KEY (id);


--
-- Name: schedule_publications schedule_publications_weekStart_unitId_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_publications
    ADD CONSTRAINT "schedule_publications_weekStart_unitId_key" UNIQUE ("weekStart", "unitId");


--
-- Name: service_credentials service_credentials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_credentials
    ADD CONSTRAINT service_credentials_pkey PRIMARY KEY (id);


--
-- Name: services services_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.services
    ADD CONSTRAINT services_pkey PRIMARY KEY (id);


--
-- Name: store_settings store_settings_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store_settings
    ADD CONSTRAINT store_settings_key_key UNIQUE (key);


--
-- Name: store_settings store_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store_settings
    ADD CONSTRAINT store_settings_pkey PRIMARY KEY (id);


--
-- Name: subscription_interests subscription_interests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscription_interests
    ADD CONSTRAINT subscription_interests_pkey PRIMARY KEY (id);


--
-- Name: subscription_plans subscription_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscription_plans
    ADD CONSTRAINT subscription_plans_pkey PRIMARY KEY (id);


--
-- Name: subscription_unit_transfers subscription_unit_transfers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscription_unit_transfers
    ADD CONSTRAINT subscription_unit_transfers_pkey PRIMARY KEY (id);


--
-- Name: subscription_usage_log subscription_usage_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscription_usage_log
    ADD CONSTRAINT subscription_usage_log_pkey PRIMARY KEY (id);


--
-- Name: subscriptions subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscriptions
    ADD CONSTRAINT subscriptions_pkey PRIMARY KEY (id);


--
-- Name: system_notifications system_notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_notifications
    ADD CONSTRAINT system_notifications_pkey PRIMARY KEY (id);


--
-- Name: tasks tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_pkey PRIMARY KEY (id);


--
-- Name: team_members team_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_pkey PRIMARY KEY (id);


--
-- Name: time_entries time_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.time_entries
    ADD CONSTRAINT time_entries_pkey PRIMARY KEY (id);


--
-- Name: transactions transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_pkey PRIMARY KEY (id);


--
-- Name: unit_members unit_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.unit_members
    ADD CONSTRAINT unit_members_pkey PRIMARY KEY (id);


--
-- Name: units units_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.units
    ADD CONSTRAINT units_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: vacations vacations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vacations
    ADD CONSTRAINT vacations_pkey PRIMARY KEY (id);


--
-- Name: weekly_checkins weekly_checkins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weekly_checkins
    ADD CONSTRAINT weekly_checkins_pkey PRIMARY KEY (id);


--
-- Name: withdrawals withdrawals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.withdrawals
    ADD CONSTRAINT withdrawals_pkey PRIMARY KEY (id);


--
-- Name: work_schedule_exceptions work_schedule_exceptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_schedule_exceptions
    ADD CONSTRAINT work_schedule_exceptions_pkey PRIMARY KEY (id);


--
-- Name: work_schedules work_schedules_memberId_dayOfWeek_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_schedules
    ADD CONSTRAINT "work_schedules_memberId_dayOfWeek_key" UNIQUE ("memberId", "dayOfWeek");


--
-- Name: work_schedules work_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_schedules
    ADD CONSTRAINT work_schedules_pkey PRIMARY KEY (id);


--
-- Name: clients_cpfCnpj_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "clients_cpfCnpj_key" ON public.clients USING btree ("cpfCnpj");


--
-- Name: clients_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX clients_email_key ON public.clients USING btree (email);


--
-- Name: idx_barber_notifications_recipient; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_barber_notifications_recipient ON public.barber_notifications USING btree ("recipientId", read, "createdAt" DESC);


--
-- Name: idx_barber_notifications_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_barber_notifications_source ON public.barber_notifications USING btree ("sourceTable", "sourceId");


--
-- Name: idx_be_asaas_payment; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_be_asaas_payment ON public.billing_events USING btree ("asaasPaymentId");


--
-- Name: idx_be_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_be_client ON public.billing_events USING btree ("clientId");


--
-- Name: idx_be_event_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_be_event_date ON public.billing_events USING btree ("processedAt" DESC);


--
-- Name: idx_be_subscription; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_be_subscription ON public.billing_events USING btree ("subscriptionId");


--
-- Name: idx_calendar_events_barber; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_calendar_events_barber ON public.calendar_events USING btree ("barberId");


--
-- Name: idx_calendar_events_comanda; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_calendar_events_comanda ON public.calendar_events USING btree ("comandaId") WHERE ("comandaId" IS NOT NULL);


--
-- Name: idx_calendar_events_date_barber; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_calendar_events_date_barber ON public.calendar_events USING btree (date, "barberId");


--
-- Name: idx_calendar_events_feed_post; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_calendar_events_feed_post ON public.calendar_events USING btree ("feedPostId") WHERE ("feedPostId" IS NOT NULL);


--
-- Name: idx_calendar_events_group_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_calendar_events_group_id ON public.calendar_events USING btree ("groupId") WHERE ("groupId" IS NOT NULL);


--
-- Name: idx_calendar_events_service; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_calendar_events_service ON public.calendar_events USING btree ("serviceId");


--
-- Name: idx_calendar_events_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_calendar_events_unit ON public.calendar_events USING btree ("unitId");


--
-- Name: idx_cgc_gateway_customer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cgc_gateway_customer ON public.client_gateway_customers USING btree ("gatewayCustomerId");


--
-- Name: idx_client_notifications_recipient; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_client_notifications_recipient ON public.client_notifications USING btree ("recipientId", read, "createdAt" DESC);


--
-- Name: idx_client_notifications_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_client_notifications_source ON public.client_notifications USING btree ("sourceTable", "sourceId");


--
-- Name: idx_client_reviews_barber; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_client_reviews_barber ON public.client_reviews USING btree ("barberId");


--
-- Name: idx_client_reviews_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_client_reviews_client ON public.client_reviews USING btree ("clientId");


--
-- Name: idx_client_saved_inspirations_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_client_saved_inspirations_client ON public.client_saved_inspirations USING btree ("clientId", "createdAt" DESC);


--
-- Name: idx_clients_asaas; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_clients_asaas ON public.clients USING btree ("asaasCustomerId");


--
-- Name: idx_clients_auth_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_clients_auth_user_id ON public.clients USING btree ("authUserId");


--
-- Name: idx_clients_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_clients_phone ON public.clients USING btree (phone);


--
-- Name: idx_clients_preferred_barber; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_clients_preferred_barber ON public.clients USING btree ("preferredBarberId");


--
-- Name: idx_clients_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_clients_unit ON public.clients USING btree ("unitId");


--
-- Name: idx_comanda_items_barber; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comanda_items_barber ON public.comanda_items USING btree ("barberId");


--
-- Name: idx_comanda_items_comanda; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comanda_items_comanda ON public.comanda_items USING btree ("comandaId");


--
-- Name: idx_comanda_items_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comanda_items_type ON public.comanda_items USING btree (type);


--
-- Name: idx_comandas_appointment; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_comandas_appointment ON public.comandas USING btree ("appointmentId") WHERE ("appointmentId" IS NOT NULL);


--
-- Name: idx_comandas_barber; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comandas_barber ON public.comandas USING btree ("barberId");


--
-- Name: idx_comandas_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comandas_client ON public.comandas USING btree ("clientId");


--
-- Name: idx_comandas_opened; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comandas_opened ON public.comandas USING btree ("openedAt" DESC);


--
-- Name: idx_comandas_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comandas_status ON public.comandas USING btree (status);


--
-- Name: idx_comandas_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_comandas_unit ON public.comandas USING btree ("unitId");


--
-- Name: idx_commission_goals_rule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commission_goals_rule ON public.commission_goals USING btree ("ruleId", active);


--
-- Name: idx_commission_participants_pool; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commission_participants_pool ON public.commission_pool_participants USING btree ("poolId", "employeeId");


--
-- Name: idx_commission_pool_items_comanda; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commission_pool_items_comanda ON public.commission_pool_items USING btree ("comandaId", "comandaItemId");


--
-- Name: idx_commission_pool_items_pool; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commission_pool_items_pool ON public.commission_pool_items USING btree ("poolId");


--
-- Name: idx_commission_pools_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commission_pools_period ON public.commission_pools USING btree ("ruleId", "unitId", period);


--
-- Name: idx_commission_rule_targets_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commission_rule_targets_lookup ON public.commission_rule_targets USING btree ("targetType", "targetId", "ruleId");


--
-- Name: idx_commission_rules_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commission_rules_active ON public.commission_rules USING btree (active, "sourceType", "calculationMode", "unitId");


--
-- Name: idx_commission_runs_status_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commission_runs_status_period ON public.commission_calculation_runs USING btree (status, period, "createdAt");


--
-- Name: idx_commission_tiers_rule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commission_tiers_rule ON public.commission_rule_tiers USING btree ("ruleId", metric, "fromValue");


--
-- Name: idx_commissions_comanda; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commissions_comanda ON public.commissions USING btree ("comandaId", "comandaItemId");


--
-- Name: idx_commissions_comanda_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commissions_comanda_status ON public.commissions USING btree ("comandaId", status) WHERE ("comandaId" IS NOT NULL);


--
-- Name: idx_commissions_employee_period_status_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commissions_employee_period_status_unit ON public.commissions USING btree ("employeeId", period, status, "unitId");


--
-- Name: idx_commissions_employeeid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commissions_employeeid ON public.commissions USING btree ("employeeId");


--
-- Name: idx_commissions_payment_record; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commissions_payment_record ON public.commissions USING btree ("paymentRecordId") WHERE ("paymentRecordId" IS NOT NULL);


--
-- Name: idx_commissions_pool; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commissions_pool ON public.commissions USING btree ("poolId");


--
-- Name: idx_commissions_rule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_commissions_rule ON public.commissions USING btree ("ruleId", "ruleVersion");


--
-- Name: idx_contracts_clientid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_contracts_clientid ON public.contracts USING btree ("clientId");


--
-- Name: idx_emitters_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emitters_unit ON public.invoice_emitters USING btree ("unitId") WHERE ("unitId" IS NOT NULL);


--
-- Name: idx_feed_events_post_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feed_events_post_type ON public.feed_events USING btree ("postId", "eventType", "createdAt" DESC);


--
-- Name: idx_feed_post_mappings_post; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feed_post_mappings_post ON public.feed_post_mappings USING btree ("postId");


--
-- Name: idx_feed_post_media_post; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feed_post_media_post ON public.feed_post_media USING btree ("postId", "position");


--
-- Name: idx_feed_posts_status_pinned_published; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feed_posts_status_pinned_published ON public.feed_posts USING btree (status, pinned DESC, "publishedAt" DESC);


--
-- Name: idx_incentive_payouts_member_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_incentive_payouts_member_period ON public.incentive_payouts USING btree ("memberId", period);


--
-- Name: idx_incentive_payouts_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_incentive_payouts_status ON public.incentive_payouts USING btree (status);


--
-- Name: idx_incentive_plans_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_incentive_plans_status ON public.incentive_plans USING btree (status);


--
-- Name: idx_incentive_plans_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_incentive_plans_unit ON public.incentive_plans USING btree ("unitId");


--
-- Name: idx_incentive_rules_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_incentive_rules_plan ON public.incentive_rules USING btree ("planId");


--
-- Name: idx_invoices_focus_nfe_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoices_focus_nfe_ref ON public.invoices USING btree ("focusNfeRef") WHERE ("focusNfeRef" IS NOT NULL);


--
-- Name: idx_invoices_subscription_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoices_subscription_period ON public.invoices USING btree ("subscriptionId", period) WHERE ("subscriptionId" IS NOT NULL);


--
-- Name: idx_invoices_subscription_period_doctype_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_invoices_subscription_period_doctype_active ON public.invoices USING btree ("subscriptionId", period, "docType") WHERE (("subscriptionId" IS NOT NULL) AND (status <> 'cancelled'::text));


--
-- Name: idx_invoices_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invoices_unit ON public.invoices USING btree ("unitId") WHERE ("unitId" IS NOT NULL);


--
-- Name: idx_member_permission_overrides_updated; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_member_permission_overrides_updated ON public.member_permission_overrides USING btree ("updatedAt" DESC);


--
-- Name: idx_member_permission_overrides_user; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_member_permission_overrides_user ON public.member_permission_overrides USING btree ("userId");


--
-- Name: idx_payment_records_employee_period_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payment_records_employee_period_unit ON public.payment_records USING btree ("employeeId", period, "unitId");


--
-- Name: idx_payroll_periods_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_periods_period ON public.payroll_periods USING btree (period DESC);


--
-- Name: idx_payroll_periods_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payroll_periods_status ON public.payroll_periods USING btree (status);


--
-- Name: idx_pipeline_notes_client_id_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_pipeline_notes_client_id_unique ON public.pipeline_notes USING btree (client_id) WHERE (client_id IS NOT NULL);


--
-- Name: idx_pipeline_notes_clientid_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_pipeline_notes_clientid_unique ON public.pipeline_notes USING btree ("clientId") WHERE ("clientId" IS NOT NULL);


--
-- Name: idx_product_movements_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_movements_date ON public.product_movements USING btree ("createdAt");


--
-- Name: idx_product_movements_product; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_product_movements_product ON public.product_movements USING btree ("productId");


--
-- Name: idx_products_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_active ON public.products USING btree (active);


--
-- Name: idx_products_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_category ON public.products USING btree (category);


--
-- Name: idx_products_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_products_unit ON public.products USING btree ("unitId");


--
-- Name: idx_purchase_order_items_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_purchase_order_items_order ON public.purchase_order_items USING btree ("purchaseOrderId");


--
-- Name: idx_purchase_order_items_product; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_purchase_order_items_product ON public.purchase_order_items USING btree ("productId");


--
-- Name: idx_purchase_orders_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_purchase_orders_date ON public.purchase_orders USING btree ("orderDate");


--
-- Name: idx_purchase_orders_supplier; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_purchase_orders_supplier ON public.purchase_orders USING btree ("supplierId");


--
-- Name: idx_push_log_campaign; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_log_campaign ON public.push_log USING btree ("campaignId");


--
-- Name: idx_push_log_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_log_client ON public.push_log USING btree ("clientId");


--
-- Name: idx_push_log_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_log_created ON public.push_log USING btree ("createdAt");


--
-- Name: idx_push_log_recipient; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_log_recipient ON public.push_log USING btree ("recipientType", "recipientId");


--
-- Name: idx_push_subs_auth; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_subs_auth ON public.push_subscriptions USING btree ("authUserId");


--
-- Name: idx_push_subs_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_subs_client ON public.push_subscriptions USING btree ("clientId");


--
-- Name: idx_push_subs_recipient; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_push_subs_recipient ON public.push_subscriptions USING btree ("recipientType", "recipientId");


--
-- Name: idx_schedule_change_requests_member_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_schedule_change_requests_member_date ON public.schedule_change_requests USING btree ("memberId", date);


--
-- Name: idx_schedule_change_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_schedule_change_requests_status ON public.schedule_change_requests USING btree (status);


--
-- Name: idx_services_allowed_unit_ids_gin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_services_allowed_unit_ids_gin ON public.services USING gin ("allowedUnitIds");


--
-- Name: idx_services_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_services_category ON public.services USING btree (category);


--
-- Name: idx_services_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_services_unit ON public.services USING btree ("unitId");


--
-- Name: idx_services_unit_scope; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_services_unit_scope ON public.services USING btree ("unitScope");


--
-- Name: idx_services_unit_scope_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_services_unit_scope_active ON public.services USING btree ("unitScope", active);


--
-- Name: idx_si_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_si_client ON public.subscription_interests USING btree ("clientId");


--
-- Name: idx_si_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_si_status ON public.subscription_interests USING btree (status);


--
-- Name: idx_subscription_plans_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subscription_plans_active ON public.subscription_plans USING btree (active);


--
-- Name: idx_subscriptions_client; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subscriptions_client ON public.subscriptions USING btree ("clientId");


--
-- Name: idx_subscriptions_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subscriptions_plan ON public.subscriptions USING btree ("planId");


--
-- Name: idx_subscriptions_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subscriptions_status ON public.subscriptions USING btree (status);


--
-- Name: idx_subscriptions_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subscriptions_unit ON public.subscriptions USING btree ("unitId");


--
-- Name: idx_sul_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sul_month ON public.subscription_usage_log USING btree ("usedAt");


--
-- Name: idx_sul_sub_item; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sul_sub_item ON public.subscription_usage_log USING btree ("subscriptionId", "itemId");


--
-- Name: idx_sut_new_gateway; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sut_new_gateway ON public.subscription_unit_transfers USING btree ("newGatewaySubscriptionId");


--
-- Name: idx_sut_old_gateway; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sut_old_gateway ON public.subscription_unit_transfers USING btree ("oldGatewaySubscriptionId");


--
-- Name: idx_sut_prepare; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sut_prepare ON public.subscription_unit_transfers USING btree (status, "prepareAt");


--
-- Name: idx_sut_subscription; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sut_subscription ON public.subscription_unit_transfers USING btree ("subscriptionId");


--
-- Name: idx_team_members_userid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_team_members_userid ON public.team_members USING btree ("userId");


--
-- Name: idx_transactions_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_transactions_date ON public.transactions USING btree (date);


--
-- Name: idx_transactions_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_transactions_unit ON public.transactions USING btree ("unitId");


--
-- Name: idx_unit_members_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_unit_members_unique ON public.unit_members USING btree ("unitId", "userId");


--
-- Name: idx_unit_members_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_unit_members_unit ON public.unit_members USING btree ("unitId");


--
-- Name: idx_unit_members_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_unit_members_user ON public.unit_members USING btree ("userId");


--
-- Name: idx_units_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_units_status ON public.units USING btree (status);


--
-- Name: idx_users_role; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_role ON public.users USING btree (role);


--
-- Name: idx_weekly_checkins_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_weekly_checkins_employee ON public.weekly_checkins USING btree ("employeeId");


--
-- Name: idx_weekly_checkins_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_weekly_checkins_period ON public.weekly_checkins USING btree ("periodStart" DESC);


--
-- Name: idx_withdrawals_employee_date_status_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_withdrawals_employee_date_status_unit ON public.withdrawals USING btree ("employeeId", date, status, "unitId");


--
-- Name: idx_withdrawals_employeeid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_withdrawals_employeeid ON public.withdrawals USING btree ("employeeId");


--
-- Name: idx_withdrawals_payment_record; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_withdrawals_payment_record ON public.withdrawals USING btree ("paymentRecordId") WHERE ("paymentRecordId" IS NOT NULL);


--
-- Name: idx_work_schedule_exceptions_member_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_work_schedule_exceptions_member_date ON public.work_schedule_exceptions USING btree ("memberId", date);


--
-- Name: idx_work_schedule_exceptions_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_work_schedule_exceptions_status ON public.work_schedule_exceptions USING btree (status);


--
-- Name: idx_work_schedules_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_work_schedules_day ON public.work_schedules USING btree ("dayOfWeek");


--
-- Name: idx_work_schedules_member; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_work_schedules_member ON public.work_schedules USING btree ("memberId");


--
-- Name: idx_work_schedules_team_member; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_work_schedules_team_member ON public.work_schedules USING btree ("teamMemberId");


--
-- Name: invoices_subscription_period_doc_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX invoices_subscription_period_doc_idx ON public.invoices USING btree ("appointmentId", period, "docType") WHERE (("appointmentId" IS NOT NULL) AND ("comandaId" IS NULL) AND (period IS NOT NULL));


--
-- Name: payment_records_employeeId_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX "payment_records_employeeId_idx" ON public.payment_records USING btree ("employeeId");


--
-- Name: payment_records_employee_period_unit_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX payment_records_employee_period_unit_idx ON public.payment_records USING btree ("employeeId", period, COALESCE("unitId", ''::text));


--
-- Name: payment_records_period_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payment_records_period_idx ON public.payment_records USING btree (period);


--
-- Name: payment_records_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payment_records_status_idx ON public.payment_records USING btree (status);


--
-- Name: pipeline_stages_clientId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "pipeline_stages_clientId_key" ON public.pipeline_stages USING btree ("clientId");


--
-- Name: product_movements_active_comanda_item_ref_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX product_movements_active_comanda_item_ref_idx ON public.product_movements USING btree ("referenceId") WHERE ((type = 'venda'::text) AND ("reversedAt" IS NULL) AND ("referenceId" ~~ 'comanda-item:%'::text));


--
-- Name: role_permissions_role_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX role_permissions_role_key ON public.role_permissions USING btree (role);


--
-- Name: team_members_cpf_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX team_members_cpf_key ON public.team_members USING btree (cpf);


--
-- Name: team_members_userId_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "team_members_userId_key" ON public.team_members USING btree ("userId");


--
-- Name: uq_bgc_active_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_bgc_active_unit ON public.billing_gateway_config USING btree (COALESCE("unitId", ''::text)) WHERE (active = true);


--
-- Name: uq_bgc_webhook_secret; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_bgc_webhook_secret ON public.billing_gateway_config USING btree ("webhookSecret") WHERE ((active = true) AND ("webhookSecret" IS NOT NULL));


--
-- Name: uq_billing_events_payment_event; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_billing_events_payment_event ON public.billing_events USING btree ("asaasPaymentId", event) WHERE ("asaasPaymentId" IS NOT NULL);


--
-- Name: uq_client_gateway_customer_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_client_gateway_customer_unit ON public.client_gateway_customers USING btree ("clientId", COALESCE("unitId", ''::text), provider);


--
-- Name: uq_fiscal_settings_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_fiscal_settings_unit ON public.fiscal_settings USING btree ("unitId") WHERE ("unitId" IS NOT NULL);


--
-- Name: uq_sut_active_subscription; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sut_active_subscription ON public.subscription_unit_transfers USING btree ("subscriptionId") WHERE (status = ANY (ARRAY['scheduled'::text, 'card_ready'::text, 'preparing'::text, 'prepared'::text, 'payment_failed'::text]));


--
-- Name: users_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_email_key ON public.users USING btree (email);


--
-- Name: member_permission_overrides member_permission_overrides_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER member_permission_overrides_updated_at BEFORE UPDATE ON public.member_permission_overrides FOR EACH ROW EXECUTE FUNCTION public.set_member_permission_overrides_updated_at();


--
-- Name: users on_file_user_created; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER on_file_user_created AFTER INSERT ON public.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_erp_user();


--
-- Name: calendar_events trg_barber_calendar_notification; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_barber_calendar_notification AFTER INSERT OR UPDATE ON public.calendar_events FOR EACH ROW EXECUTE FUNCTION public.notify_barber_on_calendar_event();


--
-- Name: personal_tasks trg_barber_task_notification; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_barber_task_notification AFTER INSERT ON public.personal_tasks FOR EACH ROW EXECUTE FUNCTION public.notify_barber_on_task_insert();


--
-- Name: calendar_events trg_push_on_calendar_event; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_push_on_calendar_event AFTER INSERT OR UPDATE ON public.calendar_events FOR EACH ROW EXECUTE FUNCTION public.notify_push_on_event_change();


--
-- Name: services trg_services_normalize_unit_scope; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_services_normalize_unit_scope BEFORE INSERT OR UPDATE OF "unitScope", "allowedUnitIds", "unitId" ON public.services FOR EACH ROW EXECUTE FUNCTION public.normalize_service_unit_scope();


--
-- Name: ai_feed_suggestions ai_feed_suggestions_postId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_feed_suggestions
    ADD CONSTRAINT "ai_feed_suggestions_postId_fkey" FOREIGN KEY ("postId") REFERENCES public.feed_posts(id) ON DELETE CASCADE;


--
-- Name: billing_events billing_events_subscriptionId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.billing_events
    ADD CONSTRAINT "billing_events_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES public.subscriptions(id) ON DELETE SET NULL;


--
-- Name: budgets budgets_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.budgets
    ADD CONSTRAINT "budgets_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public.clients(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: client_reviews client_reviews_barberId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_reviews
    ADD CONSTRAINT "client_reviews_barberId_fkey" FOREIGN KEY ("barberId") REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: client_reviews client_reviews_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_reviews
    ADD CONSTRAINT "client_reviews_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public.clients(id) ON DELETE CASCADE;


--
-- Name: client_saved_inspirations client_saved_inspirations_postId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_saved_inspirations
    ADD CONSTRAINT "client_saved_inspirations_postId_fkey" FOREIGN KEY ("postId") REFERENCES public.feed_posts(id) ON DELETE CASCADE;


--
-- Name: clients clients_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.clients
    ADD CONSTRAINT "clients_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: comanda_items comanda_items_comandaId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.comanda_items
    ADD CONSTRAINT "comanda_items_comandaId_fkey" FOREIGN KEY ("comandaId") REFERENCES public.comandas(id) ON DELETE CASCADE;


--
-- Name: commission_goals commission_goals_ruleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_goals
    ADD CONSTRAINT "commission_goals_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES public.commission_rules(id) ON DELETE SET NULL;


--
-- Name: commission_pool_items commission_pool_items_poolId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_pool_items
    ADD CONSTRAINT "commission_pool_items_poolId_fkey" FOREIGN KEY ("poolId") REFERENCES public.commission_pools(id) ON DELETE CASCADE;


--
-- Name: commission_pool_participants commission_pool_participants_poolId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_pool_participants
    ADD CONSTRAINT "commission_pool_participants_poolId_fkey" FOREIGN KEY ("poolId") REFERENCES public.commission_pools(id) ON DELETE CASCADE;


--
-- Name: commission_pools commission_pools_ruleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_pools
    ADD CONSTRAINT "commission_pools_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES public.commission_rules(id) ON DELETE RESTRICT;


--
-- Name: commission_rule_targets commission_rule_targets_ruleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_rule_targets
    ADD CONSTRAINT "commission_rule_targets_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES public.commission_rules(id) ON DELETE CASCADE;


--
-- Name: commission_rule_tiers commission_rule_tiers_ruleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.commission_rule_tiers
    ADD CONSTRAINT "commission_rule_tiers_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES public.commission_rules(id) ON DELETE CASCADE;


--
-- Name: contracts contracts_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contracts
    ADD CONSTRAINT "contracts_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public.clients(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: contracts contracts_salesExecutiveId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contracts
    ADD CONSTRAINT "contracts_salesExecutiveId_fkey" FOREIGN KEY ("salesExecutiveId") REFERENCES public.team_members(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: evaluations evaluations_teamMemberId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.evaluations
    ADD CONSTRAINT "evaluations_teamMemberId_fkey" FOREIGN KEY ("teamMemberId") REFERENCES public.team_members(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: feed_campaign_drafts feed_campaign_drafts_aiSuggestionId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_campaign_drafts
    ADD CONSTRAINT "feed_campaign_drafts_aiSuggestionId_fkey" FOREIGN KEY ("aiSuggestionId") REFERENCES public.ai_feed_suggestions(id) ON DELETE SET NULL;


--
-- Name: feed_campaign_drafts feed_campaign_drafts_postId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_campaign_drafts
    ADD CONSTRAINT "feed_campaign_drafts_postId_fkey" FOREIGN KEY ("postId") REFERENCES public.feed_posts(id) ON DELETE SET NULL;


--
-- Name: feed_events feed_events_postId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_events
    ADD CONSTRAINT "feed_events_postId_fkey" FOREIGN KEY ("postId") REFERENCES public.feed_posts(id) ON DELETE SET NULL;


--
-- Name: feed_post_mappings feed_post_mappings_postId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_post_mappings
    ADD CONSTRAINT "feed_post_mappings_postId_fkey" FOREIGN KEY ("postId") REFERENCES public.feed_posts(id) ON DELETE CASCADE;


--
-- Name: feed_post_media feed_post_media_postId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feed_post_media
    ADD CONSTRAINT "feed_post_media_postId_fkey" FOREIGN KEY ("postId") REFERENCES public.feed_posts(id) ON DELETE CASCADE;


--
-- Name: incentive_payouts incentive_payouts_planId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incentive_payouts
    ADD CONSTRAINT "incentive_payouts_planId_fkey" FOREIGN KEY ("planId") REFERENCES public.incentive_plans(id) ON DELETE RESTRICT;


--
-- Name: incentive_payouts incentive_payouts_ruleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incentive_payouts
    ADD CONSTRAINT "incentive_payouts_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES public.incentive_rules(id) ON DELETE SET NULL;


--
-- Name: incentive_results incentive_results_planId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incentive_results
    ADD CONSTRAINT "incentive_results_planId_fkey" FOREIGN KEY ("planId") REFERENCES public.incentive_plans(id) ON DELETE CASCADE;


--
-- Name: incentive_results incentive_results_ruleId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incentive_results
    ADD CONSTRAINT "incentive_results_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES public.incentive_rules(id) ON DELETE CASCADE;


--
-- Name: incentive_rules incentive_rules_planId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.incentive_rules
    ADD CONSTRAINT "incentive_rules_planId_fkey" FOREIGN KEY ("planId") REFERENCES public.incentive_plans(id) ON DELETE CASCADE;


--
-- Name: member_permission_overrides member_permission_overrides_updatedBy_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.member_permission_overrides
    ADD CONSTRAINT "member_permission_overrides_updatedBy_fkey" FOREIGN KEY ("updatedBy") REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: member_permission_overrides member_permission_overrides_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.member_permission_overrides
    ADD CONSTRAINT "member_permission_overrides_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: pipeline_notes pipeline_notes_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pipeline_notes
    ADD CONSTRAINT "pipeline_notes_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public.clients(id) ON DELETE CASCADE;


--
-- Name: pipeline_stages pipeline_stages_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pipeline_stages
    ADD CONSTRAINT "pipeline_stages_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public.clients(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: product_movements product_movements_productId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_movements
    ADD CONSTRAINT "product_movements_productId_fkey" FOREIGN KEY ("productId") REFERENCES public.products(id) ON DELETE CASCADE;


--
-- Name: products products_supplierId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.products
    ADD CONSTRAINT "products_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES public.product_suppliers(id) ON DELETE SET NULL;


--
-- Name: projects projects_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT "projects_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public.clients(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: projects projects_createdById_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT "projects_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: purchase_order_items purchase_order_items_productId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_order_items
    ADD CONSTRAINT "purchase_order_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES public.products(id) ON DELETE SET NULL;


--
-- Name: purchase_order_items purchase_order_items_purchaseOrderId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_order_items
    ADD CONSTRAINT "purchase_order_items_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES public.purchase_orders(id) ON DELETE CASCADE;


--
-- Name: purchase_orders purchase_orders_supplierId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT "purchase_orders_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES public.product_suppliers(id) ON DELETE SET NULL;


--
-- Name: service_credentials service_credentials_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_credentials
    ADD CONSTRAINT "service_credentials_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public.clients(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: subscription_interests subscription_interests_planId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscription_interests
    ADD CONSTRAINT "subscription_interests_planId_fkey" FOREIGN KEY ("planId") REFERENCES public.subscription_plans(id) ON DELETE SET NULL;


--
-- Name: subscription_unit_transfers subscription_unit_transfers_subscriptionId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscription_unit_transfers
    ADD CONSTRAINT "subscription_unit_transfers_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES public.subscriptions(id) ON DELETE CASCADE;


--
-- Name: subscription_usage_log subscription_usage_log_comandaId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscription_usage_log
    ADD CONSTRAINT "subscription_usage_log_comandaId_fkey" FOREIGN KEY ("comandaId") REFERENCES public.comandas(id) ON DELETE CASCADE;


--
-- Name: subscription_usage_log subscription_usage_log_subscriptionId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscription_usage_log
    ADD CONSTRAINT "subscription_usage_log_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES public.subscriptions(id) ON DELETE CASCADE;


--
-- Name: subscriptions subscriptions_planId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscriptions
    ADD CONSTRAINT "subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES public.subscription_plans(id) ON DELETE CASCADE;


--
-- Name: tasks tasks_assignedToId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT "tasks_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: tasks tasks_projectId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT "tasks_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES public.projects(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: team_members team_members_userId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT "team_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: time_entries time_entries_teamMemberId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.time_entries
    ADD CONSTRAINT "time_entries_teamMemberId_fkey" FOREIGN KEY ("teamMemberId") REFERENCES public.team_members(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: transactions transactions_accountId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT "transactions_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES public.bank_accounts(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: transactions transactions_clientId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT "transactions_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public.clients(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: unit_members unit_members_unitId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.unit_members
    ADD CONSTRAINT "unit_members_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES public.units(id) ON DELETE CASCADE;


--
-- Name: vacations vacations_teamMemberId_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vacations
    ADD CONSTRAINT "vacations_teamMemberId_fkey" FOREIGN KEY ("teamMemberId") REFERENCES public.team_members(id) ON UPDATE CASCADE ON DELETE CASCADE;


--
-- Name: client_reviews Authenticated users can insert client_reviews; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Authenticated users can insert client_reviews" ON public.client_reviews FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: client_reviews Authenticated users can read client_reviews; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Authenticated users can read client_reviews" ON public.client_reviews FOR SELECT TO authenticated USING (true);


--
-- Name: pipeline_notes Enable all for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Enable all for authenticated users" ON public.pipeline_notes TO authenticated USING (true) WITH CHECK (true);


--
-- Name: ai_feed_suggestions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_feed_suggestions ENABLE ROW LEVEL SECURITY;

--
-- Name: app_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: bank_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: bank_accounts bank_accounts_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bank_accounts_delete ON public.bank_accounts FOR DELETE USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: bank_accounts bank_accounts_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bank_accounts_insert ON public.bank_accounts FOR INSERT WITH CHECK ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: bank_accounts bank_accounts_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bank_accounts_select ON public.bank_accounts FOR SELECT USING ((public.get_user_role(auth.uid()) = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text])));


--
-- Name: bank_accounts bank_accounts_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bank_accounts_update ON public.bank_accounts FOR UPDATE USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: barber_notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.barber_notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: barber_notifications barber_notifications_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY barber_notifications_authenticated ON public.barber_notifications TO authenticated USING (true) WITH CHECK (true);


--
-- Name: billing_events be_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY be_all ON public.billing_events USING ((auth.role() = 'authenticated'::text));


--
-- Name: billing_gateway_config bgc_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bgc_delete ON public.billing_gateway_config FOR DELETE USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: billing_gateway_config bgc_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bgc_insert ON public.billing_gateway_config FOR INSERT WITH CHECK ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: billing_gateway_config bgc_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bgc_select ON public.billing_gateway_config FOR SELECT USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: billing_gateway_config bgc_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bgc_update ON public.billing_gateway_config FOR UPDATE USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: billing_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.billing_events ENABLE ROW LEVEL SECURITY;

--
-- Name: billing_gateway_config; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.billing_gateway_config ENABLE ROW LEVEL SECURITY;

--
-- Name: budgets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;

--
-- Name: budgets budgets_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY budgets_all ON public.budgets USING ((auth.role() = 'authenticated'::text));


--
-- Name: calendar_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;

--
-- Name: calendar_events calendar_events_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY calendar_events_all ON public.calendar_events USING ((auth.role() = 'authenticated'::text));


--
-- Name: client_gateway_customers cgc_admin_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cgc_admin_all ON public.client_gateway_customers USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text)) WITH CHECK ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: client_gateway_customers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.client_gateway_customers ENABLE ROW LEVEL SECURITY;

--
-- Name: client_interactions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.client_interactions ENABLE ROW LEVEL SECURITY;

--
-- Name: client_interactions client_interactions_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY client_interactions_all ON public.client_interactions USING ((auth.role() = 'authenticated'::text));


--
-- Name: client_notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.client_notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: client_notifications client_notifications_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY client_notifications_authenticated ON public.client_notifications TO authenticated USING (true) WITH CHECK (true);


--
-- Name: client_reviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.client_reviews ENABLE ROW LEVEL SECURITY;

--
-- Name: client_saved_inspirations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.client_saved_inspirations ENABLE ROW LEVEL SECURITY;

--
-- Name: clients; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;

--
-- Name: clients clients_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY clients_delete ON public.clients FOR DELETE USING ((public.get_user_role(auth.uid()) = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text])));


--
-- Name: clients clients_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY clients_insert ON public.clients FOR INSERT WITH CHECK ((auth.role() = 'authenticated'::text));


--
-- Name: clients clients_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY clients_select ON public.clients FOR SELECT USING ((auth.role() = 'authenticated'::text));


--
-- Name: clients clients_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY clients_update ON public.clients FOR UPDATE USING ((auth.role() = 'authenticated'::text));


--
-- Name: comanda_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.comanda_items ENABLE ROW LEVEL SECURITY;

--
-- Name: comanda_items comanda_items_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY comanda_items_delete ON public.comanda_items FOR DELETE TO authenticated USING (true);


--
-- Name: comanda_items comanda_items_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY comanda_items_insert ON public.comanda_items FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: comanda_items comanda_items_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY comanda_items_select ON public.comanda_items FOR SELECT TO authenticated USING (true);


--
-- Name: comanda_items comanda_items_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY comanda_items_update ON public.comanda_items FOR UPDATE TO authenticated USING (true);


--
-- Name: comandas; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.comandas ENABLE ROW LEVEL SECURITY;

--
-- Name: comandas comandas_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY comandas_delete ON public.comandas FOR DELETE TO authenticated USING (true);


--
-- Name: comandas comandas_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY comandas_insert ON public.comandas FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: comandas comandas_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY comandas_select ON public.comandas FOR SELECT TO authenticated USING (true);


--
-- Name: comandas comandas_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY comandas_update ON public.comandas FOR UPDATE TO authenticated USING (true);


--
-- Name: commission_calculation_runs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.commission_calculation_runs ENABLE ROW LEVEL SECURITY;

--
-- Name: commission_goals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.commission_goals ENABLE ROW LEVEL SECURITY;

--
-- Name: commission_goals commission_goals_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_goals_manage_admin_manager ON public.commission_goals TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"]))))));


--
-- Name: commission_goals commission_goals_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_goals_select_authenticated ON public.commission_goals FOR SELECT TO authenticated USING (true);


--
-- Name: commission_pool_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.commission_pool_items ENABLE ROW LEVEL SECURITY;

--
-- Name: commission_pool_items commission_pool_items_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_pool_items_manage_admin_manager ON public.commission_pool_items TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"]))))));


--
-- Name: commission_pool_items commission_pool_items_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_pool_items_select_authenticated ON public.commission_pool_items FOR SELECT TO authenticated USING (true);


--
-- Name: commission_pool_participants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.commission_pool_participants ENABLE ROW LEVEL SECURITY;

--
-- Name: commission_pool_participants commission_pool_participants_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_pool_participants_manage_admin_manager ON public.commission_pool_participants TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"]))))));


--
-- Name: commission_pool_participants commission_pool_participants_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_pool_participants_select_authenticated ON public.commission_pool_participants FOR SELECT TO authenticated USING (true);


--
-- Name: commission_pools; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.commission_pools ENABLE ROW LEVEL SECURITY;

--
-- Name: commission_pools commission_pools_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_pools_manage_admin_manager ON public.commission_pools TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"]))))));


--
-- Name: commission_pools commission_pools_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_pools_select_authenticated ON public.commission_pools FOR SELECT TO authenticated USING (true);


--
-- Name: commission_rule_targets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.commission_rule_targets ENABLE ROW LEVEL SECURITY;

--
-- Name: commission_rule_targets commission_rule_targets_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_rule_targets_manage_admin_manager ON public.commission_rule_targets TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"]))))));


--
-- Name: commission_rule_targets commission_rule_targets_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_rule_targets_select_authenticated ON public.commission_rule_targets FOR SELECT TO authenticated USING (true);


--
-- Name: commission_rule_tiers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.commission_rule_tiers ENABLE ROW LEVEL SECURITY;

--
-- Name: commission_rule_tiers commission_rule_tiers_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_rule_tiers_manage_admin_manager ON public.commission_rule_tiers TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"]))))));


--
-- Name: commission_rule_tiers commission_rule_tiers_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_rule_tiers_select_authenticated ON public.commission_rule_tiers FOR SELECT TO authenticated USING (true);


--
-- Name: commission_rules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.commission_rules ENABLE ROW LEVEL SECURITY;

--
-- Name: commission_rules commission_rules_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_rules_manage_admin_manager ON public.commission_rules TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"]))))));


--
-- Name: commission_rules commission_rules_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_rules_select_authenticated ON public.commission_rules FOR SELECT TO authenticated USING (true);


--
-- Name: commission_calculation_runs commission_runs_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_runs_manage_admin_manager ON public.commission_calculation_runs TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND (u.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"]))))));


--
-- Name: commission_calculation_runs commission_runs_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commission_runs_select_authenticated ON public.commission_calculation_runs FOR SELECT TO authenticated USING (true);


--
-- Name: commissions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.commissions ENABLE ROW LEVEL SECURITY;

--
-- Name: commissions commissions_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commissions_all ON public.commissions USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: commissions commissions_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY commissions_select ON public.commissions FOR SELECT USING ((("employeeId" = (auth.uid())::text) OR (public.get_user_role(auth.uid()) = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text]))));


--
-- Name: contracts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;

--
-- Name: contracts contracts_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY contracts_delete ON public.contracts FOR DELETE USING ((public.get_user_role(auth.uid()) = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text])));


--
-- Name: contracts contracts_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY contracts_insert ON public.contracts FOR INSERT WITH CHECK ((auth.role() = 'authenticated'::text));


--
-- Name: contracts contracts_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY contracts_select ON public.contracts FOR SELECT USING ((auth.role() = 'authenticated'::text));


--
-- Name: contracts contracts_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY contracts_update ON public.contracts FOR UPDATE USING ((auth.role() = 'authenticated'::text));


--
-- Name: service_credentials credentials_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY credentials_delete ON public.service_credentials FOR DELETE USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: service_credentials credentials_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY credentials_insert ON public.service_credentials FOR INSERT WITH CHECK ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: service_credentials credentials_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY credentials_select ON public.service_credentials FOR SELECT USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: service_credentials credentials_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY credentials_update ON public.service_credentials FOR UPDATE USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: evaluations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.evaluations ENABLE ROW LEVEL SECURITY;

--
-- Name: evaluations evaluations_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY evaluations_all ON public.evaluations USING ((auth.role() = 'authenticated'::text));


--
-- Name: feed_campaign_drafts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feed_campaign_drafts ENABLE ROW LEVEL SECURITY;

--
-- Name: client_saved_inspirations feed_client_delete_saved; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_client_delete_saved ON public.client_saved_inspirations FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.clients c
  WHERE ((c.id = client_saved_inspirations."clientId") AND (c."authUserId" = (auth.uid())::text)))));


--
-- Name: client_saved_inspirations feed_client_insert_saved; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_client_insert_saved ON public.client_saved_inspirations FOR INSERT TO authenticated WITH CHECK (((EXISTS ( SELECT 1
   FROM public.clients c
  WHERE ((c.id = client_saved_inspirations."clientId") AND (c."authUserId" = (auth.uid())::text)))) AND (EXISTS ( SELECT 1
   FROM public.feed_posts p
  WHERE (((p.id)::text = (client_saved_inspirations."postId")::text) AND (p.status = 'published'::text))))));


--
-- Name: client_saved_inspirations feed_client_read_saved; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_client_read_saved ON public.client_saved_inspirations FOR SELECT TO authenticated USING (((EXISTS ( SELECT 1
   FROM public.clients c
  WHERE ((c.id = client_saved_inspirations."clientId") AND (c."authUserId" = (auth.uid())::text)))) AND (EXISTS ( SELECT 1
   FROM public.feed_posts p
  WHERE (((p.id)::text = (client_saved_inspirations."postId")::text) AND (p.status = 'published'::text))))));


--
-- Name: feed_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feed_events ENABLE ROW LEVEL SECURITY;

--
-- Name: feed_post_mappings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feed_post_mappings ENABLE ROW LEVEL SECURITY;

--
-- Name: feed_post_media; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feed_post_media ENABLE ROW LEVEL SECURITY;

--
-- Name: feed_posts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feed_posts ENABLE ROW LEVEL SECURITY;

--
-- Name: feed_events feed_public_insert_events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_public_insert_events ON public.feed_events FOR INSERT TO authenticated, anon WITH CHECK (((("postId" IS NULL) OR (EXISTS ( SELECT 1
   FROM public.feed_posts p
  WHERE (((p.id)::text = (feed_events."postId")::text) AND (p.status = 'published'::text))))) AND (("clientId" IS NULL) OR (EXISTS ( SELECT 1
   FROM public.clients c
  WHERE ((c.id = feed_events."clientId") AND (c."authUserId" = (auth.uid())::text)))))));


--
-- Name: feed_post_mappings feed_public_read_mappings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_public_read_mappings ON public.feed_post_mappings FOR SELECT TO authenticated, anon USING ((EXISTS ( SELECT 1
   FROM public.feed_posts p
  WHERE (((p.id)::text = (feed_post_mappings."postId")::text) AND (p.status = 'published'::text)))));


--
-- Name: feed_post_media feed_public_read_media; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_public_read_media ON public.feed_post_media FOR SELECT TO authenticated, anon USING ((EXISTS ( SELECT 1
   FROM public.feed_posts p
  WHERE (((p.id)::text = (feed_post_media."postId")::text) AND (p.status = 'published'::text)))));


--
-- Name: feed_posts feed_public_read_posts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_public_read_posts ON public.feed_posts FOR SELECT TO authenticated, anon USING ((status = 'published'::text));


--
-- Name: ai_feed_suggestions feed_staff_ai_suggestions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_staff_ai_suggestions ON public.ai_feed_suggestions TO authenticated USING (public.feed_is_staff()) WITH CHECK (public.feed_is_staff());


--
-- Name: feed_events feed_staff_all_events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_staff_all_events ON public.feed_events TO authenticated USING (public.feed_is_staff()) WITH CHECK (public.feed_is_staff());


--
-- Name: feed_campaign_drafts feed_staff_campaign_drafts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_staff_campaign_drafts ON public.feed_campaign_drafts TO authenticated USING (public.feed_is_staff()) WITH CHECK (public.feed_is_staff());


--
-- Name: instagram_connections feed_staff_instagram_connections; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_staff_instagram_connections ON public.instagram_connections TO authenticated USING (public.feed_is_staff()) WITH CHECK (public.feed_is_staff());


--
-- Name: feed_post_mappings feed_staff_mappings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_staff_mappings ON public.feed_post_mappings TO authenticated USING (public.feed_is_staff()) WITH CHECK (public.feed_is_staff());


--
-- Name: feed_post_media feed_staff_media; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_staff_media ON public.feed_post_media TO authenticated USING (public.feed_is_staff()) WITH CHECK (public.feed_is_staff());


--
-- Name: feed_posts feed_staff_posts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_staff_posts ON public.feed_posts TO authenticated USING (public.feed_is_staff()) WITH CHECK (public.feed_is_staff());


--
-- Name: feed_events feed_staff_read_events; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_staff_read_events ON public.feed_events FOR SELECT TO authenticated USING (public.feed_is_staff());


--
-- Name: client_saved_inspirations feed_staff_saved_inspirations; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY feed_staff_saved_inspirations ON public.client_saved_inspirations TO authenticated USING (public.feed_is_staff()) WITH CHECK (public.feed_is_staff());


--
-- Name: fiscal_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fiscal_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: goals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;

--
-- Name: goals goals_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY goals_all ON public.goals USING ((auth.role() = 'authenticated'::text));


--
-- Name: incentive_payouts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.incentive_payouts ENABLE ROW LEVEL SECURITY;

--
-- Name: incentive_payouts incentive_payouts_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incentive_payouts_manage_admin_manager ON public.incentive_payouts TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND ((u.role)::text = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text, 'Admin'::text, 'Manager'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND ((u.role)::text = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text, 'Admin'::text, 'Manager'::text]))))));


--
-- Name: incentive_payouts incentive_payouts_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incentive_payouts_select_authenticated ON public.incentive_payouts FOR SELECT TO authenticated USING ((("memberId" = (auth.uid())::text) OR (EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND ((u.role)::text = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text, 'Admin'::text, 'Manager'::text])))))));


--
-- Name: incentive_plans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.incentive_plans ENABLE ROW LEVEL SECURITY;

--
-- Name: incentive_plans incentive_plans_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incentive_plans_manage_admin_manager ON public.incentive_plans TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND ((u.role)::text = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text, 'Admin'::text, 'Manager'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND ((u.role)::text = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text, 'Admin'::text, 'Manager'::text]))))));


--
-- Name: incentive_plans incentive_plans_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incentive_plans_select_authenticated ON public.incentive_plans FOR SELECT TO authenticated USING (true);


--
-- Name: incentive_results; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.incentive_results ENABLE ROW LEVEL SECURITY;

--
-- Name: incentive_results incentive_results_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incentive_results_manage_admin_manager ON public.incentive_results TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND ((u.role)::text = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text, 'Admin'::text, 'Manager'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND ((u.role)::text = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text, 'Admin'::text, 'Manager'::text]))))));


--
-- Name: incentive_results incentive_results_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incentive_results_select_authenticated ON public.incentive_results FOR SELECT TO authenticated USING ((("memberId" = (auth.uid())::text) OR (EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND ((u.role)::text = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text, 'Admin'::text, 'Manager'::text])))))));


--
-- Name: incentive_rules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.incentive_rules ENABLE ROW LEVEL SECURITY;

--
-- Name: incentive_rules incentive_rules_manage_admin_manager; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incentive_rules_manage_admin_manager ON public.incentive_rules TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND ((u.role)::text = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text, 'Admin'::text, 'Manager'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users u
  WHERE ((u.id = (auth.uid())::text) AND ((u.role)::text = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text, 'Admin'::text, 'Manager'::text]))))));


--
-- Name: incentive_rules incentive_rules_select_authenticated; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY incentive_rules_select_authenticated ON public.incentive_rules FOR SELECT TO authenticated USING (true);


--
-- Name: instagram_connections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.instagram_connections ENABLE ROW LEVEL SECURITY;

--
-- Name: invoice_emitters; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoice_emitters ENABLE ROW LEVEL SECURITY;

--
-- Name: invoices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

--
-- Name: member_permission_overrides; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.member_permission_overrides ENABLE ROW LEVEL SECURITY;

--
-- Name: member_permission_overrides member_permission_overrides_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY member_permission_overrides_select ON public.member_permission_overrides FOR SELECT USING ((auth.role() = 'authenticated'::text));


--
-- Name: member_permission_overrides member_permission_overrides_write_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY member_permission_overrides_write_admin ON public.member_permission_overrides USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text)) WITH CHECK ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: system_notifications notifications_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY notifications_all ON public.system_notifications USING ((auth.role() = 'authenticated'::text));


--
-- Name: payment_records; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payment_records ENABLE ROW LEVEL SECURITY;

--
-- Name: payment_records payment_records_delete_policy; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payment_records_delete_policy ON public.payment_records FOR DELETE TO authenticated USING (true);


--
-- Name: payment_records payment_records_insert_policy; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payment_records_insert_policy ON public.payment_records FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: payment_records payment_records_select_policy; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payment_records_select_policy ON public.payment_records FOR SELECT TO authenticated USING (true);


--
-- Name: payment_records payment_records_update_policy; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payment_records_update_policy ON public.payment_records FOR UPDATE TO authenticated USING (true);


--
-- Name: payroll_periods; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payroll_periods ENABLE ROW LEVEL SECURITY;

--
-- Name: payroll_periods payroll_periods_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payroll_periods_delete ON public.payroll_periods FOR DELETE TO authenticated USING (true);


--
-- Name: payroll_periods payroll_periods_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payroll_periods_insert ON public.payroll_periods FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: payroll_periods payroll_periods_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payroll_periods_select ON public.payroll_periods FOR SELECT TO authenticated USING (true);


--
-- Name: payroll_periods payroll_periods_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY payroll_periods_update ON public.payroll_periods FOR UPDATE TO authenticated USING (true);


--
-- Name: role_permissions permissions_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY permissions_select ON public.role_permissions FOR SELECT USING ((auth.role() = 'authenticated'::text));


--
-- Name: role_permissions permissions_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY permissions_update ON public.role_permissions USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: personal_tasks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.personal_tasks ENABLE ROW LEVEL SECURITY;

--
-- Name: personal_tasks personal_tasks_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY personal_tasks_all ON public.personal_tasks USING ((auth.role() = 'authenticated'::text));


--
-- Name: pipeline_notes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pipeline_notes ENABLE ROW LEVEL SECURITY;

--
-- Name: pipeline_stages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pipeline_stages ENABLE ROW LEVEL SECURITY;

--
-- Name: pipeline_stages pipeline_stages_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pipeline_stages_all ON public.pipeline_stages USING ((auth.role() = 'authenticated'::text));


--
-- Name: product_movements; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.product_movements ENABLE ROW LEVEL SECURITY;

--
-- Name: product_movements product_movements_auth_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY product_movements_auth_all ON public.product_movements USING ((auth.role() = 'authenticated'::text));


--
-- Name: product_suppliers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.product_suppliers ENABLE ROW LEVEL SECURITY;

--
-- Name: product_suppliers product_suppliers_auth_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY product_suppliers_auth_all ON public.product_suppliers USING ((auth.role() = 'authenticated'::text));


--
-- Name: products; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

--
-- Name: products products_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY products_delete ON public.products FOR DELETE TO authenticated USING (true);


--
-- Name: products products_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY products_insert ON public.products FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: products products_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY products_select ON public.products FOR SELECT TO authenticated USING (true);


--
-- Name: products products_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY products_update ON public.products FOR UPDATE TO authenticated USING (true);


--
-- Name: professional_fiscal_data; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.professional_fiscal_data ENABLE ROW LEVEL SECURITY;

--
-- Name: projects; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

--
-- Name: projects projects_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY projects_all ON public.projects USING ((auth.role() = 'authenticated'::text));


--
-- Name: users ps_anon_read_barbers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ps_anon_read_barbers ON public.users FOR SELECT TO anon USING ((role = 'BARBER'::public."UserRole"));


--
-- Name: calendar_events ps_calendar_events_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ps_calendar_events_delete ON public.calendar_events FOR DELETE TO authenticated USING (true);


--
-- Name: calendar_events ps_calendar_events_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ps_calendar_events_insert ON public.calendar_events FOR INSERT TO authenticated WITH CHECK ((auth.uid() IS NOT NULL));


--
-- Name: calendar_events ps_calendar_events_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ps_calendar_events_select ON public.calendar_events FOR SELECT TO authenticated USING (true);


--
-- Name: calendar_events ps_calendar_events_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ps_calendar_events_update ON public.calendar_events FOR UPDATE TO authenticated USING (true) WITH CHECK (true);


--
-- Name: users ps_client_read_barbers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ps_client_read_barbers ON public.users FOR SELECT TO authenticated USING (((NOT public.is_staff()) AND (role = 'BARBER'::public."UserRole")));


--
-- Name: work_schedule_exceptions public_read_active_work_schedule_exceptions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_read_active_work_schedule_exceptions ON public.work_schedule_exceptions FOR SELECT TO authenticated, anon USING ((COALESCE(status, 'active'::text) = 'active'::text));


--
-- Name: purchase_order_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.purchase_order_items ENABLE ROW LEVEL SECURITY;

--
-- Name: purchase_order_items purchase_order_items_auth_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY purchase_order_items_auth_all ON public.purchase_order_items USING ((auth.role() = 'authenticated'::text));


--
-- Name: purchase_orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;

--
-- Name: purchase_orders purchase_orders_auth_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY purchase_orders_auth_all ON public.purchase_orders USING ((auth.role() = 'authenticated'::text));


--
-- Name: push_automation_config push_auto_config_staff; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY push_auto_config_staff ON public.push_automation_config TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE (users.email = (auth.jwt() ->> 'email'::text)))));


--
-- Name: push_automation_config; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.push_automation_config ENABLE ROW LEVEL SECURITY;

--
-- Name: push_campaigns; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.push_campaigns ENABLE ROW LEVEL SECURITY;

--
-- Name: push_campaigns push_campaigns_staff; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY push_campaigns_staff ON public.push_campaigns TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE (users.email = (auth.jwt() ->> 'email'::text)))));


--
-- Name: push_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.push_log ENABLE ROW LEVEL SECURITY;

--
-- Name: push_log push_log_staff_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY push_log_staff_read ON public.push_log FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE (users.email = (auth.jwt() ->> 'email'::text)))));


--
-- Name: push_subscriptions push_subs_access; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY push_subs_access ON public.push_subscriptions FOR SELECT TO authenticated USING ((((auth.uid())::text = "authUserId") OR public.is_staff_user()));


--
-- Name: push_subscriptions push_subs_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY push_subs_write ON public.push_subscriptions TO authenticated USING (((auth.uid())::text = "authUserId")) WITH CHECK (((auth.uid())::text = "authUserId"));


--
-- Name: push_subscriptions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

--
-- Name: recurring_expenses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.recurring_expenses ENABLE ROW LEVEL SECURITY;

--
-- Name: recurring_expenses recurring_expenses_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY recurring_expenses_delete ON public.recurring_expenses FOR DELETE TO authenticated USING (true);


--
-- Name: recurring_expenses recurring_expenses_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY recurring_expenses_insert ON public.recurring_expenses FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: recurring_expenses recurring_expenses_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY recurring_expenses_select ON public.recurring_expenses FOR SELECT TO authenticated USING (true);


--
-- Name: recurring_expenses recurring_expenses_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY recurring_expenses_update ON public.recurring_expenses FOR UPDATE TO authenticated USING (true);


--
-- Name: role_permissions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;

--
-- Name: schedule_change_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_change_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: schedule_change_requests schedule_change_requests_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY schedule_change_requests_all ON public.schedule_change_requests TO authenticated USING (true) WITH CHECK (true);


--
-- Name: schedule_publications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.schedule_publications ENABLE ROW LEVEL SECURITY;

--
-- Name: schedule_publications schedule_publications_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY schedule_publications_all ON public.schedule_publications TO authenticated USING (true) WITH CHECK (true);


--
-- Name: service_credentials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.service_credentials ENABLE ROW LEVEL SECURITY;

--
-- Name: services; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;

--
-- Name: app_settings settings_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY settings_insert ON public.app_settings FOR INSERT WITH CHECK ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: app_settings settings_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY settings_select ON public.app_settings FOR SELECT USING ((auth.role() = 'authenticated'::text));


--
-- Name: app_settings settings_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY settings_update ON public.app_settings FOR UPDATE USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: subscription_interests si_auth_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY si_auth_all ON public.subscription_interests TO authenticated USING (true) WITH CHECK (true);


--
-- Name: store_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: store_settings store_settings_authenticated_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY store_settings_authenticated_write ON public.store_settings TO authenticated USING (true) WITH CHECK (true);


--
-- Name: store_settings store_settings_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY store_settings_public_read ON public.store_settings FOR SELECT TO authenticated, anon USING (true);


--
-- Name: subscription_interests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.subscription_interests ENABLE ROW LEVEL SECURITY;

--
-- Name: subscription_plans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;

--
-- Name: subscription_plans subscription_plans_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subscription_plans_delete ON public.subscription_plans FOR DELETE TO authenticated USING (true);


--
-- Name: subscription_plans subscription_plans_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subscription_plans_insert ON public.subscription_plans FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: subscription_plans subscription_plans_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subscription_plans_select ON public.subscription_plans FOR SELECT TO authenticated USING (true);


--
-- Name: subscription_plans subscription_plans_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subscription_plans_update ON public.subscription_plans FOR UPDATE TO authenticated USING (true);


--
-- Name: subscription_unit_transfers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.subscription_unit_transfers ENABLE ROW LEVEL SECURITY;

--
-- Name: subscription_usage_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.subscription_usage_log ENABLE ROW LEVEL SECURITY;

--
-- Name: subscriptions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

--
-- Name: subscriptions subscriptions_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subscriptions_delete ON public.subscriptions FOR DELETE TO authenticated USING (true);


--
-- Name: subscriptions subscriptions_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subscriptions_insert ON public.subscriptions FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: subscriptions subscriptions_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subscriptions_select ON public.subscriptions FOR SELECT TO authenticated USING (true);


--
-- Name: subscriptions subscriptions_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY subscriptions_update ON public.subscriptions FOR UPDATE TO authenticated USING (true);


--
-- Name: subscription_usage_log sul_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sul_all ON public.subscription_usage_log USING ((auth.role() = 'authenticated'::text));


--
-- Name: subscription_unit_transfers sut_admin_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sut_admin_all ON public.subscription_unit_transfers USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text)) WITH CHECK ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: system_notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.system_notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: tasks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

--
-- Name: tasks tasks_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tasks_all ON public.tasks USING ((auth.role() = 'authenticated'::text));


--
-- Name: tasks tasks_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tasks_delete ON public.tasks FOR DELETE USING ((((auth.uid())::text = "salesExecutiveId") OR (EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = (auth.uid())::text) AND (users.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"])))))));


--
-- Name: tasks tasks_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tasks_insert ON public.tasks FOR INSERT WITH CHECK ((auth.role() = 'authenticated'::text));


--
-- Name: tasks tasks_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tasks_select ON public.tasks FOR SELECT USING ((((auth.uid())::text = "salesExecutiveId") OR (EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = (auth.uid())::text) AND (users.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"])))))));


--
-- Name: tasks tasks_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tasks_update ON public.tasks FOR UPDATE USING ((((auth.uid())::text = "salesExecutiveId") OR (EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = (auth.uid())::text) AND (users.role = ANY (ARRAY['ADMIN'::public."UserRole", 'MANAGER'::public."UserRole"])))))));


--
-- Name: team_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;

--
-- Name: team_members team_members_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY team_members_delete ON public.team_members FOR DELETE USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: team_members team_members_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY team_members_insert ON public.team_members FOR INSERT WITH CHECK ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: team_members team_members_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY team_members_select ON public.team_members FOR SELECT USING ((auth.role() = 'authenticated'::text));


--
-- Name: team_members team_members_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY team_members_update ON public.team_members FOR UPDATE USING ((("userId" = (auth.uid())::text) OR (public.get_user_role(auth.uid()) = 'ADMIN'::text)));


--
-- Name: time_entries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.time_entries ENABLE ROW LEVEL SECURITY;

--
-- Name: time_entries time_entries_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY time_entries_all ON public.time_entries USING ((auth.role() = 'authenticated'::text));


--
-- Name: transactions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

--
-- Name: transactions transactions_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY transactions_delete ON public.transactions FOR DELETE USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: transactions transactions_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY transactions_insert ON public.transactions FOR INSERT WITH CHECK ((public.get_user_role(auth.uid()) = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text])));


--
-- Name: transactions transactions_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY transactions_select ON public.transactions FOR SELECT USING ((public.get_user_role(auth.uid()) = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text])));


--
-- Name: transactions transactions_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY transactions_update ON public.transactions FOR UPDATE USING ((public.get_user_role(auth.uid()) = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text])));


--
-- Name: unit_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.unit_members ENABLE ROW LEVEL SECURITY;

--
-- Name: unit_members unit_members_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY unit_members_delete ON public.unit_members FOR DELETE TO authenticated USING (true);


--
-- Name: unit_members unit_members_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY unit_members_insert ON public.unit_members FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: unit_members unit_members_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY unit_members_select ON public.unit_members FOR SELECT TO authenticated USING (true);


--
-- Name: unit_members unit_members_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY unit_members_update ON public.unit_members FOR UPDATE TO authenticated USING (true);


--
-- Name: units; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;

--
-- Name: units units_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY units_delete ON public.units FOR DELETE TO authenticated USING (true);


--
-- Name: units units_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY units_insert ON public.units FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: units units_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY units_select ON public.units FOR SELECT TO authenticated USING (true);


--
-- Name: units units_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY units_update ON public.units FOR UPDATE TO authenticated USING (true);


--
-- Name: users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

--
-- Name: users users_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_delete ON public.users FOR DELETE USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: users users_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_insert ON public.users FOR INSERT WITH CHECK ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: users users_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_select ON public.users FOR SELECT USING ((((auth.uid())::text = id) OR (public.get_user_role(auth.uid()) = 'ADMIN'::text)));


--
-- Name: users users_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_update ON public.users FOR UPDATE USING ((((auth.uid())::text = id) OR (public.get_user_role(auth.uid()) = 'ADMIN'::text)));


--
-- Name: vacations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.vacations ENABLE ROW LEVEL SECURITY;

--
-- Name: vacations vacations_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY vacations_all ON public.vacations USING ((auth.role() = 'authenticated'::text));


--
-- Name: weekly_checkins; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.weekly_checkins ENABLE ROW LEVEL SECURITY;

--
-- Name: weekly_checkins weekly_checkins_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY weekly_checkins_delete ON public.weekly_checkins FOR DELETE TO authenticated USING (true);


--
-- Name: weekly_checkins weekly_checkins_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY weekly_checkins_insert ON public.weekly_checkins FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: weekly_checkins weekly_checkins_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY weekly_checkins_select ON public.weekly_checkins FOR SELECT TO authenticated USING (true);


--
-- Name: weekly_checkins weekly_checkins_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY weekly_checkins_update ON public.weekly_checkins FOR UPDATE TO authenticated USING (true);


--
-- Name: withdrawals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;

--
-- Name: withdrawals withdrawals_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY withdrawals_all ON public.withdrawals USING ((public.get_user_role(auth.uid()) = 'ADMIN'::text));


--
-- Name: withdrawals withdrawals_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY withdrawals_select ON public.withdrawals FOR SELECT USING ((("employeeId" = (auth.uid())::text) OR (public.get_user_role(auth.uid()) = ANY (ARRAY['ADMIN'::text, 'MANAGER'::text]))));


--
-- Name: work_schedule_exceptions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.work_schedule_exceptions ENABLE ROW LEVEL SECURITY;

--
-- Name: work_schedule_exceptions work_schedule_exceptions_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY work_schedule_exceptions_all ON public.work_schedule_exceptions TO authenticated USING (true) WITH CHECK (true);


--
-- Name: work_schedules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.work_schedules ENABLE ROW LEVEL SECURITY;

--
-- Name: work_schedules work_schedules_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY work_schedules_delete ON public.work_schedules FOR DELETE TO authenticated USING (true);


--
-- Name: work_schedules work_schedules_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY work_schedules_insert ON public.work_schedules FOR INSERT TO authenticated WITH CHECK (true);


--
-- Name: work_schedules work_schedules_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY work_schedules_select ON public.work_schedules FOR SELECT TO authenticated USING (true);


--
-- Name: work_schedules work_schedules_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY work_schedules_update ON public.work_schedules FOR UPDATE TO authenticated USING (true);


--
-- PostgreSQL database dump complete
--
