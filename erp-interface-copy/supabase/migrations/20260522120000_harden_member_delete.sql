DROP FUNCTION IF EXISTS public.delete_user_completely(uuid);

CREATE OR REPLACE FUNCTION public.delete_user_completely(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    caller_role text;
    target_role text;
    remaining_admins integer;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF target_user_id = auth.uid() THEN
        RAISE EXCEPTION 'You cannot delete your own user';
    END IF;

    SELECT role::text INTO caller_role
    FROM public.users
    WHERE id = auth.uid()::text;

    IF caller_role IS NULL OR caller_role <> 'ADMIN' THEN
        RAISE EXCEPTION 'Only admins can delete users';
    END IF;

    SELECT role::text INTO target_role
    FROM public.users
    WHERE id = target_user_id::text;

    IF target_role IS NULL THEN
        RAISE EXCEPTION 'User not found';
    END IF;

    IF target_role = 'ADMIN' THEN
        SELECT count(*) INTO remaining_admins
        FROM public.users
        WHERE role::text = 'ADMIN'
          AND id <> target_user_id::text;

        IF remaining_admins < 1 THEN
            RAISE EXCEPTION 'Cannot delete the last admin user';
        END IF;
    END IF;

    DELETE FROM public.unit_members WHERE "userId" = target_user_id::text;
    DELETE FROM public.team_members WHERE "userId" = target_user_id::text;
    DELETE FROM public.users WHERE id = target_user_id::text;
    DELETE FROM auth.users WHERE id = target_user_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_user_completely(uuid) TO authenticated;
