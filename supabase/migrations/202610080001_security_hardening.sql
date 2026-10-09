begin;
revoke create on schema public from public, anon, authenticated;
alter table public.coupons add column if not exists pin_hash text;
-- Existing affiliates are test accounts. Never migrate potentially exposed plaintext into a valid credential.
update public.coupons set pin = null where pin is not null;
alter table public.coupons enable row level security;
alter table public.reviews enable row level security;
alter table public.bug_reports enable row level security;
revoke all on public.coupons, public.reviews, public.bug_reports from anon, authenticated;
drop policy if exists "public read active coupons" on public.coupons;
drop policy if exists "public insert reviews" on public.reviews;
drop policy if exists "public insert bugs" on public.bug_reports;

-- Table-level REVOKE does not remove grants previously made on individual columns.
do $columns$
declare name text; cols text;
begin
 foreach name in array array['coupons','reviews','bug_reports','transactions','render_tokens','coupon_redemptions','withdraw_requests','user_profiles','user_resumes','profile_sessions','profile_setup_tokens','public_resume_sites','wa_curriculos','wa_links_site','instagram_connections','feed_campaign_drafts','feed_events','users'] loop
  if to_regclass('public.'||name) is not null then
   select string_agg(quote_ident(column_name),',') into cols from information_schema.columns where table_schema='public' and table_name=name;
   execute format('revoke select (%1$s),insert (%1$s),update (%1$s),references (%1$s) on public.%2$I from public,anon,authenticated',cols,name);
  end if;
 end loop;
end $columns$;

-- Public reading of approved reviews is preserved; writes are only through the backend.
grant select (id, author, rating, text, approved, created_at) on public.reviews to anon, authenticated;
drop policy if exists "public read approved reviews" on public.reviews;
create policy "public read approved reviews" on public.reviews for select to anon, authenticated using (approved = true);

create table if not exists public.paid_file_cache (
  cache_key text primary key,
  owner uuid not null,
  lease_until timestamptz,
  files jsonb,
  page_count integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.paid_file_cache enable row level security;
revoke all on public.paid_file_cache from public, anon, authenticated;
grant all on public.paid_file_cache to service_role;
create or replace function public.claim_paid_file_cache(cache_key_value text, owner_value uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare claimed text;
begin
  insert into paid_file_cache(cache_key, owner, lease_until) values(cache_key_value, owner_value, now() + interval '2 minutes')
  on conflict (cache_key) do update set owner = excluded.owner, lease_until = excluded.lease_until
    where paid_file_cache.files is null and paid_file_cache.lease_until < now()
  returning cache_key into claimed;
  return claimed is not null;
end $$;
revoke all on function public.claim_paid_file_cache(text, uuid) from public, anon, authenticated;
grant execute on function public.claim_paid_file_cache(text, uuid) to service_role;

create or replace function public.request_affiliate_withdraw(coupon_code_value text, pix_key_value text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c coupons%rowtype; balance numeric; item withdraw_requests%rowtype;
begin
  select * into c from coupons where code = coupon_code_value for update;
  if not found then raise exception 'Invalid coupon'; end if;
  if extract(isodow from now() at time zone 'America/Sao_Paulo') <> 5 then
    return jsonb_build_object('ok', false, 'status', 400, 'message', 'Saques ficam disponíveis às sextas-feiras.');
  end if;
  if exists(select 1 from withdraw_requests where coupon_code = c.code and status = 'pending') then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'Já existe um saque pendente.');
  end if;
  balance := greatest(0, c.usage_count * c.commission_per_use - c.total_withdrawn);
  if balance < 5 then return jsonb_build_object('ok', false, 'status', 400, 'message', 'Saldo mínimo de R$ 5,00.'); end if;
  insert into withdraw_requests(coupon_code, amount, pix_key) values(c.code, balance, pix_key_value) returning * into item;
  return jsonb_build_object('ok', true, 'withdrawRequest', jsonb_build_object('id', item.id, 'couponCode', item.coupon_code, 'requestedAt', item.requested_at, 'amount', item.amount, 'pixKey', item.pix_key, 'status', item.status));
end $$;
revoke all on function public.request_affiliate_withdraw(text, text) from public, anon, authenticated;
grant execute on function public.request_affiliate_withdraw(text, text) to service_role;
-- Claim the payment before incrementing, including conflicting calls with different coupon codes.
create or replace function public.redeem_coupon_usage(coupon_code text, user_email text, payment_id_value text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $body$
declare c coupons%rowtype; existing coupon_redemptions%rowtype; claimed text;
  normalized_code text := upper(trim(coupon_code)); normalized_email text := lower(trim(user_email));
begin
  if coalesce(normalized_code,'')='' or coalesce(normalized_email,'')='' or coalesce(payment_id_value,'')='' then return false; end if;
  select * into c from coupons where code=normalized_code for update;
  if not found or not c.is_active then return false; end if;
  select * into existing from coupon_redemptions where payment_id=payment_id_value;
  if found then return existing.coupon_code=normalized_code and existing.user_email=normalized_email; end if;
  if c.usage_count>=c.max_uses or (select count(*) from unnest(c.used_by) as email where email=normalized_email)>=coalesce(c.max_uses_per_user,1) then return false; end if;
  insert into coupon_redemptions(payment_id,coupon_code,user_email) values(payment_id_value,normalized_code,normalized_email)
    on conflict(payment_id) do nothing returning payment_id into claimed;
  if claimed is null then return false; end if;
  update coupons set usage_count=usage_count+1,used_by=array_append(used_by,normalized_email) where code=normalized_code;
  return true;
end $body$;
revoke all on function public.redeem_coupon_usage(text,text,text) from public, anon, authenticated;
grant execute on function public.redeem_coupon_usage(text,text,text) to service_role;
revoke execute on function public.api_rate_limit_check(text, integer, integer) from public, anon, authenticated;
grant execute on function public.api_rate_limit_check(text, integer, integer) to service_role;
create or replace function public.api_rate_limit_check(chave_value text, limite_por_janela integer, janela_segundos integer default 3600)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare requests integer;
begin
  if limite_por_janela <= 0 or janela_segundos <= 0 or length(chave_value) > 200 then return false; end if;
  insert into api_rate_limits(chave, janela, contagem, atualizado_em) values(chave_value, now(), 1, now())
  on conflict(chave) do update set
    janela = case when api_rate_limits.janela < now() - make_interval(secs => janela_segundos) then now() else api_rate_limits.janela end,
    contagem = case when api_rate_limits.janela < now() - make_interval(secs => janela_segundos) then 1 else least(api_rate_limits.contagem + 1, limite_por_janela + 1) end,
    atualizado_em = now()
  returning contagem into requests;
  return requests <= limite_por_janela;
end $$;
create or replace function public.record_auth_failure(key_value text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform api_rate_limit_check('auth-failed:' || key_value, 1000, 900);
end $$;
create or replace function public.check_auth_failures(ip_key text, pair_key text, ip_limit integer, pair_limit integer)
returns boolean language sql security definer set search_path = public, pg_temp as $$
  select not exists(select 1 from api_rate_limits where janela >= now() - interval '15 minutes'
    and ((chave = 'auth-failed:' || ip_key and contagem >= ip_limit) or (chave = 'auth-failed:' || pair_key and contagem >= pair_limit)));
$$;
revoke all on function public.record_auth_failure(text), public.check_auth_failures(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.record_auth_failure(text), public.check_auth_failures(text, text, integer, integer) to service_role;
create table if not exists public.payment_requests (
 request_key text primary key, fingerprint text not null, owner uuid not null,
 external_reference uuid not null, secret text not null, response text, lease_until timestamptz,
 created_at timestamptz not null default now()
);
alter table public.payment_requests enable row level security;
revoke all on public.payment_requests from public, anon, authenticated;
grant all on public.payment_requests to service_role;
create or replace function public.claim_pix_request(key_value text, fingerprint_value text, owner_value uuid, reference_value uuid, secret_value text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare claimed text;
begin
 insert into payment_requests(request_key, fingerprint, owner, external_reference, secret, lease_until)
 values(key_value, fingerprint_value, owner_value, reference_value, secret_value, now() + interval '2 minutes')
 on conflict(request_key) do update set owner = excluded.owner, lease_until = excluded.lease_until
 where payment_requests.fingerprint = excluded.fingerprint and payment_requests.response is null and payment_requests.lease_until < now()
 returning request_key into claimed;
 return claimed is not null;
end $$;
revoke all on function public.claim_pix_request(text, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_pix_request(text, text, uuid, uuid, text) to service_role;

-- Known private entities remain server-only even if older deployments granted broader access.
do $body$
declare name text;
begin
 foreach name in array array['transactions','render_tokens','coupon_redemptions','withdraw_requests','user_profiles','user_resumes','profile_sessions','profile_setup_tokens','public_resume_sites','wa_curriculos','wa_links_site'] loop
  if to_regclass('public.' || name) is not null then
   execute format('alter table public.%I enable row level security',name);
   execute format('revoke all on public.%I from public, anon, authenticated',name);
   execute format('grant all on public.%I to service_role',name);
  end if;
 end loop;
 if to_regclass('storage.buckets') is not null then
  update storage.buckets set public=false where id=coalesce(nullif(current_setting('app.pdf_bucket',true),''),'pdf-renders');
 end if;
 if to_regclass('storage.objects') is not null then
  execute 'drop policy if exists "deny direct paid files" on storage.objects';
  execute 'create policy "deny direct paid files" on storage.objects as restrictive for all to anon, authenticated using (bucket_id <> ''pdf-renders'') with check (bucket_id <> ''pdf-renders'')';
 end if;
end $body$;

-- Remove privileges inherited from legacy ERP compatibility without dropping published content.
do $legacy$
declare name text; proc record; columns text;
begin
 foreach name in array array['instagram_connections','feed_campaign_drafts','feed_events'] loop
  if to_regclass('public.'||name) is not null then execute format('revoke all on public.%I from public,anon,authenticated',name); end if;
 end loop;
 foreach name in array array['users','units','unit_members','services','work_schedules','work_schedule_exceptions','subscription_plans','referral_goals','feed_posts','feed_post_media','feed_post_mappings','store_settings'] loop
  if to_regclass('public.'||name) is not null then
   execute format('revoke insert,update,delete,truncate,references,trigger on public.%I from public,anon,authenticated',name);
  end if;
 end loop;
 if to_regclass('public.users') is not null then
  execute 'revoke select on public.users from public,anon,authenticated';
  select string_agg(quote_ident(column_name),',') into columns from information_schema.columns where table_schema='public' and table_name='users' and column_name in ('id','name','avatar','role','status','createdAt','updatedAt');
  if columns is not null then execute format('grant select (%s) on public.users to anon,authenticated',columns); end if;
 end if;

 if to_regclass('public.push_subscriptions') is not null and to_regclass('public.clients') is not null and to_regprocedure('auth.uid()') is not null and exists(select 1 from information_schema.columns where table_schema='public' and table_name='push_subscriptions' and column_name='clientId') then
  execute 'drop policy if exists "push ownership required" on public.push_subscriptions';
  execute 'create policy "push ownership required" on public.push_subscriptions as restrictive for all to authenticated using ("clientId" is not null and exists(select 1 from public.clients where id="clientId" and "authUserId"=auth.uid()::text)) with check ("clientId" is not null and exists(select 1 from public.clients where id="clientId" and "authUserId"=auth.uid()::text))';
 end if;
 if to_regclass('public.store_settings') is not null then
  execute 'drop policy if exists "public settings exclude credentials" on public.store_settings';
  execute 'create policy "public settings exclude credentials" on public.store_settings as restrictive for select to anon,authenticated using (key !~* ''token|secret|password|credential|api.?key|private|bank|commission|asaas'')';
 end if;
 if to_regclass('public.feed_posts') is not null then
  execute 'drop policy if exists "only published feed" on public.feed_posts';
  execute 'create policy "only published feed" on public.feed_posts as restrictive for select to anon,authenticated using (status=''published'')';
  foreach name in array array['feed_post_media','feed_post_mappings'] loop
   if to_regclass('public.'||name) is not null then
    execute format('drop policy if exists "only published feed children" on public.%I',name);
    execute format('create policy "only published feed children" on public.%I as restrictive for select to anon,authenticated using (exists(select 1 from public.feed_posts where id="postId" and status=''published''))',name);
   end if;
  end loop;
 end if;
 -- Legacy security-definer RPCs bypassed ownership RLS. Invoker rights preserve owned operations.
 for proc in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in ('get_or_create_public_client_profile','lookup_legacy_client','claim_legacy_client','create_calendar_booking_atomic','accept_tattoo_quote_and_create_booking','decline_tattoo_quote_request') loop
  execute format('alter function %s security invoker',proc.signature);
 end loop;
 if to_regclass('storage.objects') is not null then
  execute 'drop policy if exists "admin portal assets via API only" on storage.objects';
  execute 'create policy "admin portal assets via API only" on storage.objects as restrictive for insert to anon,authenticated with check (bucket_id<>''store-assets'')';
  execute 'drop policy if exists "admin portal assets update via API only" on storage.objects';
  execute 'create policy "admin portal assets update via API only" on storage.objects as restrictive for update to anon,authenticated using (bucket_id<>''store-assets'') with check (bucket_id<>''store-assets'')';
  execute 'drop policy if exists "admin portal assets delete via API only" on storage.objects';
  execute 'create policy "admin portal assets delete via API only" on storage.objects as restrictive for delete to anon,authenticated using (bucket_id<>''store-assets'')';
 end if;
end $legacy$;

commit;
