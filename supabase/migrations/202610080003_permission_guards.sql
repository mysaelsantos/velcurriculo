begin;
-- PUBLIC grants are inherited by anon/authenticated even after revoking those roles.
revoke all on public.coupons,public.reviews,public.bug_reports from public,anon,authenticated;
grant all on public.coupons,public.reviews,public.bug_reports to service_role;
grant select(id,author,rating,text,approved,created_at) on public.reviews to anon,authenticated;
drop policy if exists "approved reviews required" on public.reviews;
create policy "approved reviews required" on public.reviews as restrictive for select to anon,authenticated using(approved=true);

do $readonly$
declare name text; columns text;
begin
 foreach name in array array['admin_users','users','units','unit_members','services','work_schedules','work_schedule_exceptions','subscription_plans','referral_goals','feed_posts','feed_post_media','feed_post_mappings','store_settings'] loop
   if to_regclass('public.'||name) is not null then
     execute format('alter table public.%I enable row level security',name);
     select string_agg(quote_ident(column_name),',') into columns from information_schema.columns where table_schema='public' and table_name=name;
     execute format('revoke insert,update,delete,truncate,references,trigger on public.%I from public,anon,authenticated',name);
     execute format('revoke insert(%1$s),update(%1$s),references(%1$s) on public.%2$I from public,anon,authenticated',columns,name);
   end if;
 end loop;
end $readonly$;
-- Only the column-restricted published staff fields remain readable.
do $$ begin
 if to_regclass('public.users') is not null then
   drop policy if exists "published staff fields" on public.users;
   create policy "published staff fields" on public.users for select to anon,authenticated using(true);
 end if;
end $$;

-- A restrictive ownership policy also protects deployments retaining permissive legacy policies.
do $ownership$
declare item record; columns text;
begin
 if to_regprocedure('auth.uid()') is null then return; end if;
 if to_regclass('public.clients') is not null then
   alter table public.clients enable row level security;
   drop policy if exists "client identity required" on public.clients;
   create policy "client identity required" on public.clients as restrictive for all to anon,authenticated
     using("authUserId"=auth.uid()::text) with check("authUserId"=auth.uid()::text);
 end if;
 for item in select * from (values
   ('subscriptions','clientId'),('client_saved_inspirations','clientId'),('client_notifications','recipientId'),
   ('client_reviews','clientId'),('calendar_reschedule_requests','clientId'),('tattoo_projects','clientId'),
   ('tattoo_quote_requests','clientId'),('push_subscriptions','clientId')) as entities(name,owner_column) loop
   if to_regclass('public.'||item.name) is not null and to_regclass('public.clients') is not null then
     execute format('alter table public.%I enable row level security',item.name);
     execute format('drop policy if exists "verified client ownership" on public.%I',item.name);
     execute format('create policy "verified client ownership" on public.%I as restrictive for all to anon,authenticated using (exists(select 1 from public.clients c where c.id=%I and c."authUserId"=auth.uid()::text)) with check (exists(select 1 from public.clients c where c.id=%I and c."authUserId"=auth.uid()::text))',item.name,item.owner_column,item.owner_column);
   end if;
 end loop;
 if to_regclass('public.calendar_events') is not null and to_regclass('public.clients') is not null then
   alter table public.calendar_events enable row level security;
   drop policy if exists "calendar verified ownership" on public.calendar_events;
   create policy "calendar verified ownership" on public.calendar_events as restrictive for all to authenticated
     using(exists(select 1 from public.clients c where c.id="clientId" and c."authUserId"=auth.uid()::text))
     with check(exists(select 1 from public.clients c where c.id="clientId" and c."authUserId"=auth.uid()::text));
   -- Anonymous availability reading keeps only intentionally public columns, even with old column grants.
   select string_agg(quote_ident(column_name),',') into columns from information_schema.columns where table_schema='public' and table_name='calendar_events';
   execute format('revoke select,select(%s) on public.calendar_events from public,anon',columns);
   grant select(id,date,"startTime","endTime","barberId","unitId",status,duration) on public.calendar_events to anon;
 end if;
end $ownership$;
commit;
