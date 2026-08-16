DO $$
BEGIN
  IF to_regclass('public.units') IS NOT NULL THEN
    ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'units'
        AND policyname = 'units_public_read_active'
    ) THEN
      CREATE POLICY units_public_read_active
        ON public.units
        FOR SELECT
        TO anon, authenticated
        USING (
          status = 'active'
          AND "deletedAt" IS NULL
        );
    END IF;
  END IF;

  IF to_regclass('public.unit_members') IS NOT NULL THEN
    ALTER TABLE public.unit_members ENABLE ROW LEVEL SECURITY;

    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'unit_members'
        AND policyname = 'unit_members_public_read_active_barbers'
    ) THEN
      CREATE POLICY unit_members_public_read_active_barbers
        ON public.unit_members
        FOR SELECT
        TO anon, authenticated
        USING (
          EXISTS (
            SELECT 1
            FROM public.units u
            WHERE u.id::text = unit_members."unitId"::text
              AND u.status = 'active'
              AND u."deletedAt" IS NULL
          )
          AND EXISTS (
            SELECT 1
            FROM public.users usr
            WHERE usr.id::text = unit_members."userId"::text
              AND usr.role = 'BARBER'::public."UserRole"
          )
        );
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
