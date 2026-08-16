ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS "isGuest" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "guestLastSeenAt" timestamp(3) without time zone;

CREATE TABLE IF NOT EXISTS public.public_guest_sessions (
  id text DEFAULT gen_random_uuid()::text NOT NULL,
  "clientId" text NOT NULL,
  phone text NOT NULL,
  "tokenHash" text NOT NULL,
  "expiresAt" timestamp(3) without time zone NOT NULL,
  "lastUsedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "userAgent" text,
  "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CONSTRAINT public_guest_sessions_pkey PRIMARY KEY (id),
  CONSTRAINT public_guest_sessions_client_fkey FOREIGN KEY ("clientId") REFERENCES public.clients(id) ON DELETE CASCADE,
  CONSTRAINT public_guest_sessions_token_hash_key UNIQUE ("tokenHash")
);

ALTER TABLE public.public_guest_sessions ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_public_guest_sessions_client
  ON public.public_guest_sessions USING btree ("clientId", "expiresAt" DESC);

CREATE INDEX IF NOT EXISTS idx_public_guest_sessions_phone
  ON public.public_guest_sessions USING btree (phone);

ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS "guestSessionId" text,
  ADD COLUMN IF NOT EXISTS "isGuest" boolean DEFAULT false NOT NULL;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_guest_session
  ON public.push_subscriptions USING btree ("guestSessionId")
  WHERE "guestSessionId" IS NOT NULL;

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
  v_event_id text := gen_random_uuid()::text;
  v_event_payload jsonb;
  v_booking jsonb;
  v_event jsonb;
BEGIN
  IF NULLIF(p_quote_id, '') IS NULL OR NULLIF(p_guest_session_id, '') IS NULL OR NULLIF(p_token_hash, '') IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Sessao visitante invalida.');
  END IF;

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

  IF v_quote."preferredDate" IS NULL OR NULLIF(v_quote."preferredTime", '') IS NULL THEN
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

  v_cursor := public._booking_time_to_minutes(v_quote."preferredTime");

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
    'startTime', v_quote."preferredTime",
    'endTime', public._booking_minutes_to_time(public._booking_time_to_minutes(v_quote."preferredTime") + v_duration),
    'date', v_quote."preferredDate",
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
    'updatedAt', CURRENT_TIMESTAMP
  );

  v_booking := public.create_calendar_booking_atomic(v_event_payload, v_quote."preferredDate"::text, false);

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
