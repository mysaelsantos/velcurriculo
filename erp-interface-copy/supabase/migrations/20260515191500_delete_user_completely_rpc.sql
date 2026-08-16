DROP FUNCTION IF EXISTS public.delete_user_completely(uuid);

CREATE OR REPLACE FUNCTION public.delete_user_completely(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    caller_role text;
BEGIN
    SELECT role::text INTO caller_role
    FROM public.users
    WHERE id = auth.uid()::text;

    IF caller_role IS NULL OR caller_role <> 'ADMIN' THEN
        RAISE EXCEPTION 'Only admins can delete users';
    END IF;

    DELETE FROM public.team_members WHERE "userId" = target_user_id::text;
    DELETE FROM public.users WHERE id = target_user_id::text;
    DELETE FROM auth.users WHERE id = target_user_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_user_completely(uuid) TO authenticated;
