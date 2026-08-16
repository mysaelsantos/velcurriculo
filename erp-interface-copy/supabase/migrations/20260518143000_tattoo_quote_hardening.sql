ALTER TABLE public.tattoo_quote_requests
  ADD COLUMN IF NOT EXISTS "serviceIds" jsonb DEFAULT '[]'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS "serviceDetails" jsonb DEFAULT '[]'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS "quotedServiceDetails" jsonb DEFAULT '[]'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS "referenceImagePaths" jsonb DEFAULT '[]'::jsonb NOT NULL;

UPDATE public.tattoo_quote_requests
SET
  "serviceIds" = CASE
    WHEN jsonb_typeof("serviceIds") = 'array' AND jsonb_array_length("serviceIds") > 0 THEN "serviceIds"
    ELSE jsonb_build_array("serviceId")
  END,
  "serviceDetails" = CASE
    WHEN jsonb_typeof("serviceDetails") = 'array' AND jsonb_array_length("serviceDetails") > 0 THEN "serviceDetails"
    ELSE jsonb_build_array(jsonb_build_object(
      'serviceId', "serviceId",
      'serviceName', "serviceName",
      'adminDuration', "requestedDuration"
    ))
  END
WHERE COALESCE("serviceId", '') <> '';

ALTER TABLE public.tattoo_quote_requests
  DROP CONSTRAINT IF EXISTS tattoo_quote_requests_service_ids_array_check,
  DROP CONSTRAINT IF EXISTS tattoo_quote_requests_service_details_array_check,
  DROP CONSTRAINT IF EXISTS tattoo_quote_requests_quoted_service_details_array_check,
  DROP CONSTRAINT IF EXISTS tattoo_quote_requests_reference_image_paths_array_check;

ALTER TABLE public.tattoo_quote_requests
  ADD CONSTRAINT tattoo_quote_requests_service_ids_array_check CHECK (jsonb_typeof("serviceIds") = 'array'),
  ADD CONSTRAINT tattoo_quote_requests_service_details_array_check CHECK (jsonb_typeof("serviceDetails") = 'array'),
  ADD CONSTRAINT tattoo_quote_requests_quoted_service_details_array_check CHECK (jsonb_typeof("quotedServiceDetails") = 'array'),
  ADD CONSTRAINT tattoo_quote_requests_reference_image_paths_array_check CHECK (jsonb_typeof("referenceImagePaths") = 'array');

CREATE INDEX IF NOT EXISTS idx_tattoo_quote_requests_service_ids
  ON public.tattoo_quote_requests USING gin ("serviceIds");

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

  IF v_quote."preferredDate" IS NULL OR NULLIF(v_quote."preferredTime", '') IS NULL THEN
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

UPDATE storage.buckets
SET public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml']::text[]
WHERE id = 'quote-reference-assets';

DROP POLICY IF EXISTS quote_reference_assets_public_read ON storage.objects;
DROP POLICY IF EXISTS quote_reference_assets_authenticated_write ON storage.objects;
DROP POLICY IF EXISTS quote_reference_assets_private_select ON storage.objects;
DROP POLICY IF EXISTS quote_reference_assets_private_insert ON storage.objects;
DROP POLICY IF EXISTS quote_reference_assets_private_update ON storage.objects;
DROP POLICY IF EXISTS quote_reference_assets_private_delete ON storage.objects;

CREATE OR REPLACE FUNCTION public.can_write_quote_reference_path(p_name text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public', 'storage'
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.clients c
      WHERE c.id = (storage.foldername(p_name))[1]
        AND c."authUserId" = auth.uid()::text
    );
$$;

CREATE OR REPLACE FUNCTION public.can_read_quote_reference_path(p_name text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public', 'storage'
AS $$
  SELECT auth.uid() IS NOT NULL
    AND (
      public.is_staff()
      OR public.is_staff_user()
      OR EXISTS (
        SELECT 1
        FROM public.clients c
        WHERE c.id = (storage.foldername(p_name))[1]
          AND c."authUserId" = auth.uid()::text
      )
      OR EXISTS (
        SELECT 1
        FROM public.tattoo_quote_requests q
        LEFT JOIN public.users u ON u.id = q."barberId"
        WHERE q.id = (storage.foldername(p_name))[2]
          AND q."clientId" = (storage.foldername(p_name))[1]
          AND (
            q."barberId" = auth.uid()::text
            OR lower(COALESCE(u.email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
          )
      )
    );
$$;

CREATE POLICY quote_reference_assets_private_select
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'quote-reference-assets'
    AND public.can_read_quote_reference_path(name)
  );

CREATE POLICY quote_reference_assets_private_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'quote-reference-assets'
    AND public.can_write_quote_reference_path(name)
  );

CREATE POLICY quote_reference_assets_private_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'quote-reference-assets'
    AND (public.is_staff() OR public.is_staff_user() OR public.can_write_quote_reference_path(name))
  )
  WITH CHECK (
    bucket_id = 'quote-reference-assets'
    AND (public.is_staff() OR public.is_staff_user() OR public.can_write_quote_reference_path(name))
  );

CREATE POLICY quote_reference_assets_private_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'quote-reference-assets'
    AND (public.is_staff() OR public.is_staff_user() OR public.can_write_quote_reference_path(name))
  );

CREATE OR REPLACE FUNCTION public.notify_push_on_event_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  _client_id text;
  _title text;
  _body text;
  _tag text;
  _api_url text := COALESCE(NULLIF(current_setting('app.vinnx_app_url', true), ''), 'https://configure-vinnx-app-url.invalid') || '/api/push?action=send';
  _secret text;
BEGIN
  SELECT decrypted_secret INTO _secret
  FROM vault.decrypted_secrets
  WHERE name = 'push_api_secret'
  LIMIT 1;

  _client_id := COALESCE(NEW."clientId", OLD."clientId");
  IF _client_id IS NULL THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' AND NEW.status = 'confirmed' AND COALESCE(NEW.source, 'app') != 'admin_split' THEN
    _title := 'Agendamento confirmado';
    _body := COALESCE(NEW."serviceName", 'Servico') || ' - ' || TO_CHAR(NEW.date, 'DD/MM') || ' as ' || NEW."startTime";
    _tag := 'booking-' || NEW.id;
  ELSIF TG_OP = 'UPDATE' AND NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
    _title := 'Agendamento cancelado';
    _body := COALESCE(NEW."serviceName", 'Servico') || ' - ' || TO_CHAR(NEW.date, 'DD/MM') || ' as ' || NEW."startTime";
    _tag := 'cancel-' || COALESCE(NEW."groupId", NEW.id::text);
  ELSIF TG_OP = 'UPDATE'
        AND (NEW."startTime" IS DISTINCT FROM OLD."startTime" OR NEW.date IS DISTINCT FROM OLD.date)
        AND NEW.status IS DISTINCT FROM 'cancelled' THEN
    _title := 'Horario alterado';
    _body := COALESCE(NEW."serviceName", 'Servico') || ' reagendado para ' || TO_CHAR(NEW.date, 'DD/MM') || ' as ' || NEW."startTime";
    _tag := 'reschedule-' || COALESCE(NEW."groupId", NEW.id::text);
  ELSIF TG_OP = 'UPDATE'
        AND NEW."barberId" IS DISTINCT FROM OLD."barberId"
        AND NEW.status IS DISTINCT FROM 'cancelled'
        AND NEW."startTime" IS NOT DISTINCT FROM OLD."startTime"
        AND NEW.date IS NOT DISTINCT FROM OLD.date THEN
    _title := 'Profissional alterado';
    _body := COALESCE(NEW."serviceName", 'Servico') || ' agora com ' || COALESCE(NEW."barberName", 'outro profissional');
    _tag := 'barber-change-' || NEW.id;
  ELSE
    RETURN NEW;
  END IF;

  BEGIN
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
  EXCEPTION
    WHEN invalid_schema_name OR undefined_function THEN
      RAISE LOG 'notify_push_on_event_change skipped: net extension unavailable';
    WHEN OTHERS THEN
      RAISE LOG 'notify_push_on_event_change skipped: %', SQLERRM;
  END;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.send_barber_notification(_recipient_id text, _automation_id text, _title text, _body text, _target_url text, _source_table text, _source_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  _secret text;
  _image_url text;
BEGIN
  IF _recipient_id IS NULL OR NOT public.barber_automation_enabled(_automation_id) THEN
    RETURN;
  END IF;

  _image_url := public.barber_automation_image(_automation_id);

  INSERT INTO public.barber_notifications (
    "recipientId", type, title, body, "imageUrl", "targetUrl", "sourceTable", "sourceId"
  ) VALUES (
    _recipient_id, _automation_id, _title, _body, _image_url, _target_url, _source_table, _source_id
  );

  _secret := public.barber_push_secret();

  BEGIN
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
  EXCEPTION
    WHEN invalid_schema_name OR undefined_function THEN
      RAISE LOG 'send_barber_notification push skipped: net extension unavailable';
    WHEN OTHERS THEN
      RAISE LOG 'send_barber_notification push skipped: %', SQLERRM;
  END;
END;
$$;
