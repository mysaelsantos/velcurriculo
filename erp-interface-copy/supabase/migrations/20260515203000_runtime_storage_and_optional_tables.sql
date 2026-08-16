INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', true, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml']::text[]),
  ('fiscal', 'fiscal', false, 10485760, ARRAY['application/x-pkcs12', 'application/octet-stream']::text[]),
  ('fiscal-xmls', 'fiscal-xmls', false, 10485760, ARRAY['application/xml', 'text/xml']::text[])
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.coupons (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  code text NOT NULL,
  active boolean DEFAULT true NOT NULL,
  discount_type text DEFAULT 'percent'::text NOT NULL,
  discount_value numeric DEFAULT 10 NOT NULL,
  min_amount numeric DEFAULT 0,
  max_uses integer,
  used_count integer DEFAULT 0 NOT NULL,
  valid_from timestamp with time zone,
  valid_until timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT coupons_pkey PRIMARY KEY (id),
  CONSTRAINT coupons_code_key UNIQUE (code),
  CONSTRAINT coupons_discount_type_check CHECK (discount_type = ANY (ARRAY['percent'::text, 'fixed'::text])),
  CONSTRAINT coupons_discount_value_check CHECK (discount_value >= 0),
  CONSTRAINT coupons_used_count_check CHECK (used_count >= 0)
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid,
  user_email text,
  action text NOT NULL,
  table_name text NOT NULL,
  record_id text NOT NULL,
  old_data jsonb,
  new_data jsonb,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT audit_logs_pkey PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS idx_coupons_active_code
  ON public.coupons USING btree (active, code);

CREATE INDEX IF NOT EXISTS idx_audit_logs_record
  ON public.audit_logs USING btree (table_name, record_id, created_at DESC);

ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'coupons'
      AND policyname = 'coupons_select_public'
  ) THEN
    CREATE POLICY coupons_select_public
      ON public.coupons
      FOR SELECT
      TO public
      USING (active = true OR auth.role() = 'authenticated');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'coupons'
      AND policyname = 'coupons_manage_authenticated'
  ) THEN
    CREATE POLICY coupons_manage_authenticated
      ON public.coupons
      FOR ALL
      TO authenticated
      USING (true)
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'audit_logs'
      AND policyname = 'audit_logs_select_authenticated'
  ) THEN
    CREATE POLICY audit_logs_select_authenticated
      ON public.audit_logs
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'audit_logs'
      AND policyname = 'audit_logs_insert_authenticated'
  ) THEN
    CREATE POLICY audit_logs_insert_authenticated
      ON public.audit_logs
      FOR INSERT
      TO authenticated
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'avatars_public_read'
  ) THEN
    CREATE POLICY avatars_public_read
      ON storage.objects
      FOR SELECT
      TO public
      USING (bucket_id = 'avatars');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'avatars_authenticated_write'
  ) THEN
    CREATE POLICY avatars_authenticated_write
      ON storage.objects
      FOR ALL
      TO authenticated
      USING (bucket_id = 'avatars')
      WITH CHECK (bucket_id = 'avatars');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'fiscal_authenticated_private_access'
  ) THEN
    CREATE POLICY fiscal_authenticated_private_access
      ON storage.objects
      FOR ALL
      TO authenticated
      USING (bucket_id IN ('fiscal', 'fiscal-xmls'))
      WITH CHECK (bucket_id IN ('fiscal', 'fiscal-xmls'));
  END IF;
END $$;
