DO $$
BEGIN
  IF to_regclass('public.services') IS NOT NULL THEN
    ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'services'
        AND policyname = 'services_public_read_active'
    ) THEN
      CREATE POLICY services_public_read_active
        ON public.services
        FOR SELECT
        TO anon, authenticated
        USING (active = true OR auth.role() = 'authenticated');
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'services'
        AND policyname = 'services_authenticated_manage'
    ) THEN
      CREATE POLICY services_authenticated_manage
        ON public.services
        FOR ALL
        TO authenticated
        USING (true)
        WITH CHECK (true);
    END IF;
  END IF;

  IF to_regclass('public.fiscal_settings') IS NOT NULL THEN
    ALTER TABLE public.fiscal_settings ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'fiscal_settings'
        AND policyname = 'fiscal_settings_authenticated_manage'
    ) THEN
      CREATE POLICY fiscal_settings_authenticated_manage
        ON public.fiscal_settings
        FOR ALL
        TO authenticated
        USING (true)
        WITH CHECK (true);
    END IF;
  END IF;

  IF to_regclass('public.invoice_emitters') IS NOT NULL THEN
    ALTER TABLE public.invoice_emitters ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'invoice_emitters'
        AND policyname = 'invoice_emitters_authenticated_manage'
    ) THEN
      CREATE POLICY invoice_emitters_authenticated_manage
        ON public.invoice_emitters
        FOR ALL
        TO authenticated
        USING (true)
        WITH CHECK (true);
    END IF;
  END IF;

  IF to_regclass('public.invoices') IS NOT NULL THEN
    ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'invoices'
        AND policyname = 'invoices_authenticated_manage'
    ) THEN
      CREATE POLICY invoices_authenticated_manage
        ON public.invoices
        FOR ALL
        TO authenticated
        USING (true)
        WITH CHECK (true);
    END IF;
  END IF;

  IF to_regclass('public.professional_fiscal_data') IS NOT NULL THEN
    ALTER TABLE public.professional_fiscal_data ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'professional_fiscal_data'
        AND policyname = 'professional_fiscal_data_authenticated_manage'
    ) THEN
      CREATE POLICY professional_fiscal_data_authenticated_manage
        ON public.professional_fiscal_data
        FOR ALL
        TO authenticated
        USING (true)
        WITH CHECK (true);
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
