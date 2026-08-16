CREATE TABLE IF NOT EXISTS public.cash_sessions (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "unitId" text,
    "barberId" text NOT NULL,
    "barberName" text,
    "openedBy" text NOT NULL,
    "closedBy" text,
    status text DEFAULT 'open'::text NOT NULL,
    "openingAmount" numeric(12,2) DEFAULT 0 NOT NULL,
    "expectedAmount" numeric(12,2) DEFAULT 0 NOT NULL,
    "countedAmount" numeric(12,2),
    "differenceAmount" numeric(12,2),
    "openedAt" timestamp with time zone DEFAULT now() NOT NULL,
    "closedAt" timestamp with time zone,
    notes text,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cash_sessions_pkey PRIMARY KEY (id),
    CONSTRAINT cash_sessions_status_check CHECK (status = ANY (ARRAY['open'::text, 'closed'::text, 'cancelled'::text]))
);

CREATE TABLE IF NOT EXISTS public.cash_movements (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    "sessionId" text NOT NULL,
    "unitId" text,
    "barberId" text NOT NULL,
    type text DEFAULT 'adjustment'::text NOT NULL,
    amount numeric(12,2) DEFAULT 0 NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    "paymentMethod" text,
    "comandaId" text,
    "appointmentId" text,
    "createdBy" text NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cash_movements_pkey PRIMARY KEY (id),
    CONSTRAINT cash_movements_sessionId_fkey FOREIGN KEY ("sessionId") REFERENCES public.cash_sessions(id) ON DELETE CASCADE,
    CONSTRAINT cash_movements_type_check CHECK (type = ANY (ARRAY['opening'::text, 'sale'::text, 'withdrawal'::text, 'supply'::text, 'adjustment'::text, 'closing'::text]))
);

ALTER TABLE ONLY public.cash_sessions REPLICA IDENTITY FULL;
ALTER TABLE ONLY public.cash_movements REPLICA IDENTITY FULL;

CREATE INDEX IF NOT EXISTS idx_cash_sessions_barber_opened ON public.cash_sessions USING btree ("barberId", "openedAt" DESC);
CREATE INDEX IF NOT EXISTS idx_cash_sessions_status ON public.cash_sessions USING btree (status);
CREATE INDEX IF NOT EXISTS idx_cash_sessions_unit_opened ON public.cash_sessions USING btree ("unitId", "openedAt" DESC);
CREATE INDEX IF NOT EXISTS idx_cash_movements_session_created ON public.cash_movements USING btree ("sessionId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS idx_cash_movements_barber_created ON public.cash_movements USING btree ("barberId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS idx_cash_movements_comanda ON public.cash_movements USING btree ("comandaId") WHERE ("comandaId" IS NOT NULL);

ALTER TABLE public.cash_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_movements ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'cash_sessions'
      AND policyname = 'cash_sessions_select_authenticated'
  ) THEN
    CREATE POLICY cash_sessions_select_authenticated
      ON public.cash_sessions
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'cash_sessions'
      AND policyname = 'cash_sessions_manage_authenticated'
  ) THEN
    CREATE POLICY cash_sessions_manage_authenticated
      ON public.cash_sessions
      FOR ALL
      TO authenticated
      USING (true)
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'cash_movements'
      AND policyname = 'cash_movements_select_authenticated'
  ) THEN
    CREATE POLICY cash_movements_select_authenticated
      ON public.cash_movements
      FOR SELECT
      TO authenticated
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'cash_movements'
      AND policyname = 'cash_movements_manage_authenticated'
  ) THEN
    CREATE POLICY cash_movements_manage_authenticated
      ON public.cash_movements
      FOR ALL
      TO authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
