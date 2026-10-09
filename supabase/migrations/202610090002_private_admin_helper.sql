begin;
create schema if not exists vel_private;
revoke all on schema vel_private from public,anon;
grant usage on schema vel_private to authenticated,service_role;
do $private_admin$
begin
  if to_regprocedure('public.is_admin_user()') is not null then
    if to_regprocedure('vel_private.is_admin_user()') is not null then
      raise exception 'Conflicting administrator helper; manual reconciliation required';
    end if;
    -- Preserve the OID, implementation and existing RLS/Realtime dependencies.
    alter function public.is_admin_user() set schema vel_private;
  end if;
  if to_regprocedure('vel_private.is_admin_user()') is null then
    raise exception 'Verified administrator helper is missing';
  end if;
end $private_admin$;
revoke all on function vel_private.is_admin_user() from public,anon;
grant execute on function vel_private.is_admin_user() to authenticated,service_role;
alter function vel_private.is_admin_user() set search_path='';
commit;
