DO $$
BEGIN
    DELETE FROM public.unit_members um
    WHERE NOT EXISTS (
        SELECT 1
        FROM public.users u
        WHERE u.id = um."userId"
    );

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.table_constraints
        WHERE constraint_schema = 'public'
          AND table_name = 'unit_members'
          AND constraint_name = 'unit_members_userId_fkey'
    ) THEN
        ALTER TABLE public.unit_members
            ADD CONSTRAINT "unit_members_userId_fkey"
            FOREIGN KEY ("userId")
            REFERENCES public.users(id)
            ON UPDATE CASCADE
            ON DELETE CASCADE;
    END IF;
END $$;
