CREATE TABLE IF NOT EXISTS public.tattoo_quote_requests (
  id text DEFAULT (gen_random_uuid())::text NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  "clientId" text NOT NULL,
  "clientName" text NOT NULL,
  "clientPhone" text,
  "unitId" text,
  "unitName" text,
  "barberId" text,
  "barberName" text,
  "serviceId" text NOT NULL,
  "serviceName" text NOT NULL,
  "bodyPlacement" text,
  "sizeCm" numeric(8,2),
  "colorMode" text,
  description text,
  notes text,
  "referenceImageUrls" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "preferredDate" date,
  "preferredTime" text,
  "requestedDuration" integer,
  "quotedPrice" numeric(12,2),
  "quotedDuration" integer,
  "artistMessage" text,
  "quotedAt" timestamp(3) without time zone,
  "expiresAt" timestamp(3) without time zone,
  "calendarEventId" text,
  "declineReason" text,
  "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
  "updatedAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CONSTRAINT tattoo_quote_requests_pkey PRIMARY KEY (id),
  CONSTRAINT tattoo_quote_requests_status_check CHECK (status = ANY (ARRAY['pending'::text, 'quoted'::text, 'accepted'::text, 'declined'::text, 'expired'::text, 'cancelled'::text])),
  CONSTRAINT tattoo_quote_requests_color_check CHECK (("colorMode" IS NULL) OR ("colorMode" = ANY (ARRAY['black_gray'::text, 'color'::text, 'not_sure'::text]))),
  CONSTRAINT tattoo_quote_requests_reference_images_array_check CHECK (jsonb_typeof("referenceImageUrls") = 'array'::text)
);

ALTER TABLE ONLY public.tattoo_quote_requests REPLICA IDENTITY FULL;

CREATE INDEX IF NOT EXISTS idx_tattoo_quote_requests_client_status
  ON public.tattoo_quote_requests USING btree ("clientId", status, "createdAt" DESC);

CREATE INDEX IF NOT EXISTS idx_tattoo_quote_requests_barber_status
  ON public.tattoo_quote_requests USING btree ("barberId", status, "createdAt" DESC);

CREATE INDEX IF NOT EXISTS idx_tattoo_quote_requests_service
  ON public.tattoo_quote_requests USING btree ("serviceId");

ALTER TABLE public.tattoo_quote_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tattoo_quote_requests_authenticated_select ON public.tattoo_quote_requests;
DROP POLICY IF EXISTS tattoo_quote_requests_authenticated_insert ON public.tattoo_quote_requests;
DROP POLICY IF EXISTS tattoo_quote_requests_authenticated_update ON public.tattoo_quote_requests;

CREATE POLICY tattoo_quote_requests_authenticated_select
  ON public.tattoo_quote_requests
  FOR SELECT
  TO authenticated
  USING (
    public.is_staff()
    OR public.is_staff_user()
    OR "barberId" = auth.uid()::text
    OR EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = "barberId"
        AND lower(COALESCE(u.email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    )
    OR EXISTS (
      SELECT 1
      FROM public.clients c
      WHERE c.id = "clientId"
        AND c."authUserId" = auth.uid()::text
    )
  );

CREATE POLICY tattoo_quote_requests_authenticated_insert
  ON public.tattoo_quote_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_staff()
    OR public.is_staff_user()
    OR EXISTS (
      SELECT 1
      FROM public.clients c
      WHERE c.id = "clientId"
        AND c."authUserId" = auth.uid()::text
    )
  );

CREATE POLICY tattoo_quote_requests_authenticated_update
  ON public.tattoo_quote_requests
  FOR UPDATE
  TO authenticated
  USING (
    public.is_staff()
    OR public.is_staff_user()
    OR "barberId" = auth.uid()::text
    OR EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = "barberId"
        AND lower(COALESCE(u.email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    )
  )
  WITH CHECK (
    public.is_staff()
    OR public.is_staff_user()
    OR "barberId" = auth.uid()::text
    OR EXISTS (
      SELECT 1
      FROM public.users u
      WHERE u.id = "barberId"
        AND lower(COALESCE(u.email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    )
  );

CREATE OR REPLACE FUNCTION public.accept_tattoo_quote_request(p_quote_id text, p_calendar_event_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_quote public.tattoo_quote_requests%ROWTYPE;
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
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Orçamento não encontrado.');
  END IF;

  IF v_quote.status <> 'quoted' THEN
    RETURN jsonb_build_object('success', false, 'message', 'Esse orçamento não está disponível para aceite.');
  END IF;

  UPDATE public.tattoo_quote_requests
  SET status = 'accepted',
      "calendarEventId" = p_calendar_event_id,
      "updatedAt" = CURRENT_TIMESTAMP
  WHERE id = p_quote_id;

  RETURN jsonb_build_object('success', true, 'quoteId', p_quote_id, 'calendarEventId', p_calendar_event_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.decline_tattoo_quote_request(p_quote_id text, p_decline_reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_quote public.tattoo_quote_requests%ROWTYPE;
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
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Orçamento não encontrado.');
  END IF;

  IF v_quote.status NOT IN ('pending', 'quoted') THEN
    RETURN jsonb_build_object('success', false, 'message', 'Esse orçamento não pode ser recusado.');
  END IF;

  UPDATE public.tattoo_quote_requests
  SET status = 'declined',
      "declineReason" = NULLIF(p_decline_reason, ''),
      "updatedAt" = CURRENT_TIMESTAMP
  WHERE id = p_quote_id;

  RETURN jsonb_build_object('success', true, 'quoteId', p_quote_id);
END;
$$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'quote-reference-assets',
  'quote-reference-assets',
  true,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'quote_reference_assets_public_read'
  ) THEN
    CREATE POLICY quote_reference_assets_public_read
      ON storage.objects
      FOR SELECT
      USING (bucket_id = 'quote-reference-assets');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'quote_reference_assets_authenticated_write'
  ) THEN
    CREATE POLICY quote_reference_assets_authenticated_write
      ON storage.objects
      FOR ALL
      TO authenticated
      USING (bucket_id = 'quote-reference-assets')
      WITH CHECK (bucket_id = 'quote-reference-assets');
  END IF;
END $$;

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS "bookingMode" text DEFAULT 'direct'::text NOT NULL,
  ADD COLUMN IF NOT EXISTS "quoteSettings" jsonb DEFAULT '{}'::jsonb NOT NULL;

ALTER TABLE public.services
  DROP CONSTRAINT IF EXISTS services_booking_mode_check;

ALTER TABLE public.services
  ADD CONSTRAINT services_booking_mode_check
  CHECK ("bookingMode" = ANY (ARRAY['direct'::text, 'quote'::text]));

CREATE INDEX IF NOT EXISTS idx_services_booking_mode
  ON public.services USING btree ("bookingMode");

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.tattoo_quote_requests;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;
