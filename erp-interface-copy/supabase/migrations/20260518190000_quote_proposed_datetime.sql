ALTER TABLE public.tattoo_quote_requests
  ADD COLUMN IF NOT EXISTS "quotedDate" date,
  ADD COLUMN IF NOT EXISTS "quotedTime" text;

CREATE OR REPLACE FUNCTION public.create_calendar_booking_atomic(p_event jsonb, p_date_key text, p_no_preference boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_unit_id text := NULLIF(p_event->>'unitId', '');
  v_barber_id text := NULLIF(p_event->>'barberId', '');
  v_start_time text := p_event->>'startTime';
  v_duration integer := COALESCE(NULLIF(p_event->>'duration', '')::integer, 30);
  v_end_time text := COALESCE(NULLIF(p_event->>'endTime', ''), public._booking_minutes_to_time(public._booking_time_to_minutes(v_start_time) + v_duration));
  v_allow_outside_schedule boolean := COALESCE((p_event->>'bookingAllowOutsideSchedule')::boolean, false);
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
    AND (
      (
        v_allow_outside_schedule
        AND NOT EXISTS (
          SELECT 1
          FROM public.calendar_events ce
          WHERE ce."barberId"::text = u.id::text
            AND ce.date::date = p_date_key::date
            AND COALESCE(ce.status, 'confirmed') NOT IN ('cancelled', 'no_show')
            AND (v_unit_id IS NULL OR ce."unitId" IS NULL OR ce."unitId"::text = v_unit_id)
            AND public._booking_time_to_minutes(v_start_time) < CASE
              WHEN COALESCE(ce."endTime", '') = '' THEN public._booking_time_to_minutes(ce."startTime") + COALESCE(ce.duration, 30)
              ELSE public._booking_time_to_minutes(ce."endTime")
            END
            AND public._booking_time_to_minutes(v_end_time) > public._booking_time_to_minutes(ce."startTime")
        )
      )
      OR public._booking_barber_available(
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
    RETURN jsonb_build_object(
      'success', false,
      'errorCode', 'UNAVAILABLE',
      'message', CASE
        WHEN v_allow_outside_schedule THEN 'Esse horario entrou em conflito com outro agendamento.'
        ELSE 'Horario indisponivel. Escolha outro horario.'
      END
    );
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

CREATE OR REPLACE FUNCTION public.accept_tattoo_quote_and_create_booking(p_quote_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_quote public.tattoo_quote_requests%ROWTYPE;
  v_service_ids jsonb := '[]'::jsonb;
  v_detail jsonb;
  v_details jsonb := '[]'::jsonb;
  v_slots jsonb := '[]'::jsonb;
  v_slot_duration integer;
  v_cursor integer;
  v_duration integer;
  v_booking_date text;
  v_booking_time text;
  v_event_id text := gen_random_uuid()::text;
  v_event_payload jsonb;
  v_booking jsonb;
  v_event jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sessão expirada.');
  END IF;

  SELECT q.*
    INTO v_quote
  FROM public.tattoo_quote_requests q
  JOIN public.clients c ON c.id = q."clientId"
  WHERE q.id = p_quote_id
    AND c."authUserId" = auth.uid()::text
  FOR UPDATE OF q;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Orçamento não encontrado.');
  END IF;

  IF v_quote.status <> 'quoted' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Esse orçamento não está disponível para aceite.');
  END IF;

  IF v_quote."expiresAt" IS NOT NULL AND v_quote."expiresAt" < CURRENT_TIMESTAMP THEN
    UPDATE public.tattoo_quote_requests
    SET status = 'expired', "updatedAt" = CURRENT_TIMESTAMP
    WHERE id = p_quote_id;
    RETURN jsonb_build_object('success', false, 'message', 'Essa proposta expirou.');
  END IF;

  IF NULLIF(v_quote."barberId", '') IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Essa proposta precisa de um artista definido.');
  END IF;

  v_booking_date := COALESCE(v_quote."quotedDate", v_quote."preferredDate")::text;
  v_booking_time := COALESCE(NULLIF(v_quote."quotedTime", ''), NULLIF(v_quote."preferredTime", ''));

  IF v_booking_date IS NULL OR v_booking_time IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Essa proposta precisa de data e horário.');
  END IF;

  v_duration := COALESCE(v_quote."quotedDuration", v_quote."requestedDuration", 30);
  v_service_ids := CASE
    WHEN jsonb_typeof(v_quote."serviceIds") = 'array' AND jsonb_array_length(v_quote."serviceIds") > 0 THEN v_quote."serviceIds"
    WHEN NULLIF(v_quote."serviceId", '') IS NOT NULL THEN jsonb_build_array(v_quote."serviceId")
    ELSE '[]'::jsonb
  END;

  v_details := CASE
    WHEN jsonb_typeof(v_quote."quotedServiceDetails") = 'array' AND jsonb_array_length(v_quote."quotedServiceDetails") > 0 THEN v_quote."quotedServiceDetails"
    WHEN jsonb_typeof(v_quote."serviceDetails") = 'array' AND jsonb_array_length(v_quote."serviceDetails") > 0 THEN v_quote."serviceDetails"
    ELSE jsonb_build_array(jsonb_build_object(
      'serviceId', v_quote."serviceId",
      'serviceName', v_quote."serviceName",
      'adminDuration', v_duration
    ))
  END;

  v_cursor := public._booking_time_to_minutes(v_booking_time);

  FOR v_detail IN SELECT value FROM jsonb_array_elements(v_details)
  LOOP
    v_slot_duration := COALESCE(
      CASE WHEN COALESCE(v_detail->>'quotedDuration', '') ~ '^[0-9]+$' THEN (v_detail->>'quotedDuration')::integer END,
      CASE WHEN COALESCE(v_detail->>'adminDuration', '') ~ '^[0-9]+$' THEN (v_detail->>'adminDuration')::integer END,
      CASE WHEN COALESCE(v_detail->>'duration', '') ~ '^[0-9]+$' THEN (v_detail->>'duration')::integer END,
      v_duration
    );

    v_slots := v_slots || jsonb_build_array(jsonb_build_object(
      'serviceId', COALESCE(NULLIF(v_detail->>'serviceId', ''), v_quote."serviceId"),
      'serviceName', COALESCE(NULLIF(v_detail->>'serviceName', ''), v_quote."serviceName"),
      'quotedPrice', CASE WHEN COALESCE(v_detail->>'quotedPrice', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN (v_detail->>'quotedPrice')::numeric ELSE NULL END,
      'adminPrice', CASE WHEN COALESCE(v_detail->>'adminPrice', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN (v_detail->>'adminPrice')::numeric ELSE NULL END,
      'artistNote', NULLIF(v_detail->>'artistNote', ''),
      'duration', v_slot_duration,
      'startTime', public._booking_minutes_to_time(v_cursor),
      'endTime', public._booking_minutes_to_time(v_cursor + v_slot_duration)
    ));
    v_cursor := v_cursor + v_slot_duration;
  END LOOP;

  v_event_payload := jsonb_build_object(
    'id', v_event_id,
    'title', concat(v_quote."clientName", ' - ', v_quote."serviceName"),
    'type', 'APPOINTMENT',
    'startTime', v_booking_time,
    'endTime', public._booking_minutes_to_time(public._booking_time_to_minutes(v_booking_time) + v_duration),
    'date', v_booking_date,
    'clientName', v_quote."clientName",
    'clientId', v_quote."clientId",
    'observation', NULLIF(array_to_string(ARRAY[
      NULLIF(v_quote."bodyPlacement", ''),
      CASE WHEN v_quote."sizeCm" IS NOT NULL THEN concat(v_quote."sizeCm", ' cm') END,
      NULLIF(v_quote."colorMode", ''),
      NULLIF(v_quote.description, ''),
      NULLIF(v_quote.notes, '')
    ], ' | '), ''),
    'barberId', v_quote."barberId",
    'barberName', v_quote."barberName",
    'serviceId', v_quote."serviceId",
    'serviceName', v_quote."serviceName",
    'serviceIds', v_service_ids,
    'serviceSlots', v_slots,
    'duration', v_duration,
    'unitId', v_quote."unitId",
    'source', 'app',
    'status', 'confirmed',
    'finalPrice', COALESCE(v_quote."quotedPrice", 0),
    'bookingAllowOutsideSchedule', true,
    'updatedAt', CURRENT_TIMESTAMP
  );

  v_booking := public.create_calendar_booking_atomic(v_event_payload, v_booking_date, false);

  IF COALESCE((v_booking->>'success')::boolean, false) IS NOT TRUE THEN
    RETURN v_booking;
  END IF;

  v_event := v_booking->'event';

  UPDATE public.tattoo_quote_requests
  SET status = 'accepted',
      "calendarEventId" = COALESCE(v_event->>'id', v_event_id),
      "updatedAt" = CURRENT_TIMESTAMP
  WHERE id = p_quote_id
  RETURNING * INTO v_quote;

  RETURN jsonb_build_object('success', true, 'event', v_event, 'quote', to_jsonb(v_quote));
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_guest_tattoo_quote_and_create_booking(
  p_quote_id text,
  p_guest_session_id text,
  p_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_session public.public_guest_sessions%ROWTYPE;
  v_quote public.tattoo_quote_requests%ROWTYPE;
  v_service_ids jsonb := '[]'::jsonb;
  v_detail jsonb;
  v_details jsonb := '[]'::jsonb;
  v_slots jsonb := '[]'::jsonb;
  v_slot_duration integer;
  v_cursor integer;
  v_duration integer;
  v_booking_date text;
  v_booking_time text;
  v_event_id text := gen_random_uuid()::text;
  v_event_payload jsonb;
  v_booking jsonb;
  v_event jsonb;
BEGIN
  SELECT *
    INTO v_session
  FROM public.public_guest_sessions
  WHERE id = p_guest_session_id
    AND "tokenHash" = p_token_hash
    AND "expiresAt" > CURRENT_TIMESTAMP
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sessao visitante expirada.');
  END IF;

  UPDATE public.public_guest_sessions
  SET "lastUsedAt" = CURRENT_TIMESTAMP,
      "updatedAt" = CURRENT_TIMESTAMP
  WHERE id = v_session.id;

  SELECT q.*
    INTO v_quote
  FROM public.tattoo_quote_requests q
  WHERE q.id = p_quote_id
    AND q."clientId" = v_session."clientId"
  FOR UPDATE OF q;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Orcamento nao encontrado.');
  END IF;

  IF v_quote.status <> 'quoted' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Esse orcamento nao esta disponivel para aceite.');
  END IF;

  IF v_quote."expiresAt" IS NOT NULL AND v_quote."expiresAt" < CURRENT_TIMESTAMP THEN
    UPDATE public.tattoo_quote_requests
    SET status = 'expired', "updatedAt" = CURRENT_TIMESTAMP
    WHERE id = p_quote_id;
    RETURN jsonb_build_object('success', false, 'message', 'Essa proposta expirou.');
  END IF;

  IF NULLIF(v_quote."barberId", '') IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Essa proposta precisa de um artista definido.');
  END IF;

  v_booking_date := COALESCE(v_quote."quotedDate", v_quote."preferredDate")::text;
  v_booking_time := COALESCE(NULLIF(v_quote."quotedTime", ''), NULLIF(v_quote."preferredTime", ''));

  IF v_booking_date IS NULL OR v_booking_time IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Essa proposta precisa de data e horario.');
  END IF;

  v_duration := COALESCE(v_quote."quotedDuration", v_quote."requestedDuration", 30);
  v_service_ids := CASE
    WHEN jsonb_typeof(v_quote."serviceIds") = 'array' AND jsonb_array_length(v_quote."serviceIds") > 0 THEN v_quote."serviceIds"
    WHEN NULLIF(v_quote."serviceId", '') IS NOT NULL THEN jsonb_build_array(v_quote."serviceId")
    ELSE '[]'::jsonb
  END;

  v_details := CASE
    WHEN jsonb_typeof(v_quote."quotedServiceDetails") = 'array' AND jsonb_array_length(v_quote."quotedServiceDetails") > 0 THEN v_quote."quotedServiceDetails"
    WHEN jsonb_typeof(v_quote."serviceDetails") = 'array' AND jsonb_array_length(v_quote."serviceDetails") > 0 THEN v_quote."serviceDetails"
    ELSE jsonb_build_array(jsonb_build_object(
      'serviceId', v_quote."serviceId",
      'serviceName', v_quote."serviceName",
      'adminDuration', v_duration
    ))
  END;

  v_cursor := public._booking_time_to_minutes(v_booking_time);

  FOR v_detail IN SELECT value FROM jsonb_array_elements(v_details)
  LOOP
    v_slot_duration := COALESCE(
      CASE WHEN COALESCE(v_detail->>'quotedDuration', '') ~ '^[0-9]+$' THEN (v_detail->>'quotedDuration')::integer END,
      CASE WHEN COALESCE(v_detail->>'adminDuration', '') ~ '^[0-9]+$' THEN (v_detail->>'adminDuration')::integer END,
      CASE WHEN COALESCE(v_detail->>'duration', '') ~ '^[0-9]+$' THEN (v_detail->>'duration')::integer END,
      v_duration
    );

    v_slots := v_slots || jsonb_build_array(jsonb_build_object(
      'serviceId', COALESCE(NULLIF(v_detail->>'serviceId', ''), v_quote."serviceId"),
      'serviceName', COALESCE(NULLIF(v_detail->>'serviceName', ''), v_quote."serviceName"),
      'quotedPrice', CASE WHEN COALESCE(v_detail->>'quotedPrice', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN (v_detail->>'quotedPrice')::numeric ELSE NULL END,
      'adminPrice', CASE WHEN COALESCE(v_detail->>'adminPrice', '') ~ '^[0-9]+(\.[0-9]+)?$' THEN (v_detail->>'adminPrice')::numeric ELSE NULL END,
      'artistNote', NULLIF(v_detail->>'artistNote', ''),
      'duration', v_slot_duration,
      'startTime', public._booking_minutes_to_time(v_cursor),
      'endTime', public._booking_minutes_to_time(v_cursor + v_slot_duration)
    ));
    v_cursor := v_cursor + v_slot_duration;
  END LOOP;

  v_event_payload := jsonb_build_object(
    'id', v_event_id,
    'title', concat(v_quote."clientName", ' - ', v_quote."serviceName"),
    'type', 'APPOINTMENT',
    'startTime', v_booking_time,
    'endTime', public._booking_minutes_to_time(public._booking_time_to_minutes(v_booking_time) + v_duration),
    'date', v_booking_date,
    'clientName', v_quote."clientName",
    'clientId', v_quote."clientId",
    'observation', NULLIF(array_to_string(ARRAY[
      NULLIF(v_quote."bodyPlacement", ''),
      CASE WHEN v_quote."sizeCm" IS NOT NULL THEN concat(v_quote."sizeCm", ' cm') END,
      NULLIF(v_quote."colorMode", ''),
      NULLIF(v_quote.description, ''),
      NULLIF(v_quote.notes, '')
    ], ' | '), ''),
    'barberId', v_quote."barberId",
    'barberName', v_quote."barberName",
    'serviceId', v_quote."serviceId",
    'serviceName', v_quote."serviceName",
    'serviceIds', v_service_ids,
    'serviceSlots', v_slots,
    'duration', v_duration,
    'unitId', v_quote."unitId",
    'source', 'app',
    'status', 'confirmed',
    'finalPrice', COALESCE(v_quote."quotedPrice", 0),
    'bookingAllowOutsideSchedule', true,
    'updatedAt', CURRENT_TIMESTAMP
  );

  v_booking := public.create_calendar_booking_atomic(v_event_payload, v_booking_date, false);

  IF COALESCE((v_booking->>'success')::boolean, false) IS NOT TRUE THEN
    RETURN v_booking;
  END IF;

  v_event := v_booking->'event';

  UPDATE public.tattoo_quote_requests
  SET status = 'accepted',
      "calendarEventId" = COALESCE(v_event->>'id', v_event_id),
      "updatedAt" = CURRENT_TIMESTAMP
  WHERE id = p_quote_id
  RETURNING * INTO v_quote;

  RETURN jsonb_build_object('success', true, 'event', v_event, 'quote', to_jsonb(v_quote));
END;
$$;
