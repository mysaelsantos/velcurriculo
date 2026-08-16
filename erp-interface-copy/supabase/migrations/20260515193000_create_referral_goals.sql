CREATE TABLE IF NOT EXISTS public.referral_goals (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    target integer NOT NULL,
    prize text NOT NULL,
    icon text DEFAULT 'gift'::text NOT NULL,
    "serviceId" text,
    active boolean DEFAULT true NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT referral_goals_pkey PRIMARY KEY (id),
    CONSTRAINT referral_goals_target_check CHECK (target > 0)
);

ALTER TABLE ONLY public.referral_goals REPLICA IDENTITY FULL;

CREATE INDEX IF NOT EXISTS idx_referral_goals_active_target
    ON public.referral_goals USING btree (active, target);

ALTER TABLE public.referral_goals ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'referral_goals'
      AND policyname = 'referral_goals_select_public'
  ) THEN
    CREATE POLICY referral_goals_select_public
      ON public.referral_goals
      FOR SELECT
      TO public
      USING (active = true OR auth.role() = 'authenticated');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'referral_goals'
      AND policyname = 'referral_goals_manage_authenticated'
  ) THEN
    CREATE POLICY referral_goals_manage_authenticated
      ON public.referral_goals
      FOR ALL
      TO authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
