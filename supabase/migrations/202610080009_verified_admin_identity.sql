begin;
-- RLS and realtime must use the same verified identity as the administrative API.
-- JWT email/user_metadata alone cannot prove that an account owns an admin email.
create or replace function public.is_admin_user()
returns boolean language sql stable security definer set search_path='' as $$
 with identity as (
   select id,email from auth.users
   where id=auth.uid() and email is not null and email_confirmed_at is not null
 )
 select coalesce(
   (select au.is_active and au.role in ('owner','admin','viewer')
    from public.admin_users au join identity u on au.user_id=u.id),
   exists(select 1 from public.admin_users au join identity u
     on au.user_id is null and lower(au.email)=lower(u.email)
     where au.is_active and au.role in ('owner','admin','viewer'))
 );
$$;
revoke all on function public.is_admin_user() from public,anon;
grant execute on function public.is_admin_user() to authenticated,service_role;

-- Restrictive policies also protect installations retaining older permissive policies.
do $guards$
declare name text;
begin
 foreach name in array array['admin_users','analytics_events','leads_light','lead_snapshots','admin_notifications'] loop
   if to_regclass('public.'||name) is not null then
     execute format('alter table public.%I enable row level security',name);
     execute format('drop policy if exists "verified administrator read required" on public.%I',name);
     execute format('create policy "verified administrator read required" on public.%I as restrictive for select to anon,authenticated using (public.is_admin_user())',name);
   end if;
 end loop;
 if to_regclass('realtime.messages') is not null then
   drop policy if exists "verified administrator broadcast required" on realtime.messages;
   create policy "verified administrator broadcast required" on realtime.messages as restrictive for select to authenticated
     using(realtime.topic()<>'admin:dashboard' or public.is_admin_user());
 end if;
end $guards$;
commit;
