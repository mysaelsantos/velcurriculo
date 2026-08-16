create extension if not exists pgcrypto;

create table if not exists stats_daily (
  date date primary key,
  visitors numeric not null default 0,
  resumes numeric not null default 0,
  sales_count numeric not null default 0,
  revenue numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists stats_general (
  id text primary key default 'general',
  total_resumes numeric not null default 0,
  total_revenue numeric not null default 0,
  active_visitors numeric not null default 0,
  last_updated timestamptz not null default now()
);

create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  name text,
  email text,
  phone text,
  age text,
  city text,
  job_title text,
  template text,
  full_data_backup jsonb,
  generated_at timestamptz not null default now()
);

create table if not exists coupons (
  code text primary key,
  type text not null check (type in ('fixed', 'percentage')),
  value numeric not null default 0,
  max_uses integer not null default 1,
  usage_count integer not null default 0,
  max_uses_per_user integer not null default 1,
  used_by text[] not null default '{}',
  is_active boolean not null default true,
  pin text,
  commission_per_use numeric not null default 1,
  total_withdrawn numeric not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  amount numeric not null default 0,
  customer_name text,
  customer_email text,
  payment_id text,
  external_reference text unique,
  coupon_code text references coupons(code),
  status text not null default 'pending',
  payment_method text not null default 'pix',
  approved_at timestamptz,
  raw_payment jsonb,
  created_at timestamptz not null default now()
);

alter table transactions add column if not exists customer_email text;
alter table transactions add column if not exists external_reference text;
alter table transactions add column if not exists coupon_code text references coupons(code);
alter table transactions add column if not exists approved_at timestamptz;
alter table transactions add column if not exists raw_payment jsonb;
alter table transactions add column if not exists resume_snapshot jsonb;
alter table transactions add column if not exists resume_hash text;
alter table transactions add column if not exists status_secret_hash text;

create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  author text,
  email text,
  rating integer not null,
  text text,
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists bug_reports (
  id uuid primary key default gen_random_uuid(),
  description text not null,
  images jsonb not null default '[]',
  user_name text,
  user_email text,
  user_agent text,
  url text,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

create table if not exists withdraw_requests (
  id uuid primary key default gen_random_uuid(),
  coupon_code text references coupons(code),
  requested_at timestamptz not null default now(),
  amount numeric not null default 0,
  pix_key text not null,
  status text not null default 'pending'
);

create table if not exists pdf_renders (
  id uuid primary key default gen_random_uuid(),
  storage_path text,
  file_name text not null,
  byte_length integer not null,
  page_count integer not null,
  template text,
  source text,
  customer_email text,
  customer_name text,
  diagnostics jsonb,
  created_at timestamptz not null default now()
);

create table if not exists render_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  payment_id text not null,
  customer_email text,
  resume_hash text not null,
  expires_at timestamptz not null,
  claimed_at timestamptz,
  claim_expires_at timestamptz,
  claim_id uuid,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists user_profiles (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text,
  pin_hash text,
  pin_set_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists profile_sessions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references user_profiles(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists profile_setup_tokens (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references user_profiles(id) on delete cascade,
  payment_id text,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists user_resumes (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references user_profiles(id) on delete cascade,
  transaction_id uuid references transactions(id) on delete set null,
  payment_id text,
  resume_hash text not null,
  resume_snapshot jsonb not null,
  product text not null default 'pdf_only' check (product in ('pdf_only', 'pdf_plus_site')),
  created_at timestamptz not null default now()
);

create table if not exists public_resume_sites (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references user_profiles(id) on delete cascade,
  published_resume_id uuid references user_resumes(id) on delete set null,
  slug text,
  is_published boolean not null default false,
  title text,
  bio text,
  about text,
  portfolio_url text,
  linkedin_url text,
  whatsapp_url text,
  theme_color text,
  resume_snapshot jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table render_tokens add column if not exists resume_hash text;
alter table render_tokens add column if not exists claimed_at timestamptz;
alter table render_tokens add column if not exists claim_expires_at timestamptz;
alter table render_tokens add column if not exists claim_id uuid;
alter table transactions add column if not exists product text not null default 'pdf_only';
alter table transactions add column if not exists profile_id uuid references user_profiles(id) on delete set null;
alter table transactions add column if not exists user_resume_id uuid references user_resumes(id) on delete set null;

create table if not exists coupon_redemptions (
  payment_id text primary key,
  coupon_code text not null references coupons(code),
  user_email text not null,
  created_at timestamptz not null default now()
);

create or replace function increment_daily_stat(stat_date date, stat_name text, amount numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if stat_name not in ('visitors', 'resumes', 'sales_count', 'revenue') then
    raise exception 'invalid stat name: %', stat_name;
  end if;

  insert into public.stats_daily(date) values (stat_date)
  on conflict (date) do nothing;

  execute format(
    'update public.stats_daily set %I = coalesce(%I, 0) + $1, updated_at = now() where date = $2',
    stat_name,
    stat_name
  ) using amount, stat_date;
end;
$$;

create or replace function redeem_coupon_usage(coupon_code text, user_email text, payment_id_value text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  coupon_row public.coupons%rowtype;
  normalized_code text := upper(trim(coupon_code));
  normalized_email text := lower(trim(user_email));
begin
  if normalized_code = '' or normalized_email = '' then
    return false;
  end if;

  select * into coupon_row
  from public.coupons
  where code = normalized_code
  for update;

  if not found or not coupon_row.is_active then
    return false;
  end if;

  if exists (select 1 from public.coupon_redemptions where payment_id = payment_id_value) then
    return true;
  end if;

  if coupon_row.usage_count >= coupon_row.max_uses then
    return false;
  end if;

  if (
    select count(*)
    from unnest(coupon_row.used_by) as used_email
    where used_email = normalized_email
  ) >= coalesce(coupon_row.max_uses_per_user, 1) then
    return false;
  end if;

  update public.coupons
  set usage_count = usage_count + 1,
      used_by = array_append(used_by, normalized_email)
  where code = normalized_code;

  insert into public.coupon_redemptions(payment_id, coupon_code, user_email)
  values (payment_id_value, normalized_code, normalized_email)
  on conflict (payment_id) do nothing;

  return true;
end;
$$;

alter table stats_daily enable row level security;
alter table stats_general enable row level security;
alter table leads enable row level security;
alter table transactions enable row level security;
alter table coupons enable row level security;
alter table reviews enable row level security;
alter table bug_reports enable row level security;
alter table withdraw_requests enable row level security;
alter table pdf_renders enable row level security;
alter table render_tokens enable row level security;
alter table coupon_redemptions enable row level security;
alter table user_profiles enable row level security;
alter table profile_sessions enable row level security;
alter table profile_setup_tokens enable row level security;
alter table user_resumes enable row level security;
alter table public_resume_sites enable row level security;

create index if not exists transactions_payment_id_idx on transactions(payment_id);
create unique index if not exists transactions_external_reference_unique_idx on transactions(external_reference) where external_reference is not null;
create index if not exists transactions_external_reference_idx on transactions(external_reference);
create index if not exists transactions_status_created_at_idx on transactions(status, created_at desc);
create index if not exists transactions_coupon_code_idx on transactions(coupon_code);
create index if not exists transactions_resume_hash_idx on transactions(resume_hash);
create index if not exists pdf_renders_created_at_idx on pdf_renders(created_at desc);
create index if not exists render_tokens_token_hash_idx on render_tokens(token_hash);
create index if not exists render_tokens_payment_id_idx on render_tokens(payment_id);
create index if not exists render_tokens_resume_hash_idx on render_tokens(resume_hash);
create index if not exists render_tokens_claim_id_idx on render_tokens(claim_id);
create index if not exists render_tokens_claim_expires_at_idx on render_tokens(claim_expires_at);
create index if not exists coupon_redemptions_payment_id_idx on coupon_redemptions(payment_id);
create index if not exists coupon_redemptions_coupon_code_idx on coupon_redemptions(coupon_code);
create unique index if not exists user_profiles_email_unique_idx on user_profiles(lower(email));
create index if not exists profile_sessions_profile_id_idx on profile_sessions(profile_id);
create index if not exists profile_sessions_token_hash_idx on profile_sessions(token_hash);
create index if not exists profile_setup_tokens_token_hash_idx on profile_setup_tokens(token_hash);
create index if not exists profile_setup_tokens_profile_id_idx on profile_setup_tokens(profile_id);
create unique index if not exists user_resumes_transaction_id_unique_idx on user_resumes(transaction_id) where transaction_id is not null;
create unique index if not exists user_resumes_payment_id_unique_idx on user_resumes(payment_id) where payment_id is not null;
create index if not exists user_resumes_profile_id_created_at_idx on user_resumes(profile_id, created_at desc);
create unique index if not exists public_resume_sites_profile_unique_idx on public_resume_sites(profile_id);
create unique index if not exists public_resume_sites_slug_unique_idx on public_resume_sites(lower(slug)) where slug is not null;
create index if not exists public_resume_sites_published_slug_idx on public_resume_sites(lower(slug), is_published);
create index if not exists transactions_product_idx on transactions(product);
create index if not exists transactions_profile_id_idx on transactions(profile_id);

drop policy if exists "public read active coupons" on public.coupons;
drop policy if exists "public insert reviews" on public.reviews;
drop policy if exists "public insert bugs" on public.bug_reports;

create policy "public read active coupons" on public.coupons for select using (is_active = true);
create policy "public insert reviews" on public.reviews for insert with check (true);
create policy "public insert bugs" on public.bug_reports for insert with check (true);

insert into storage.buckets (id, name, public)
values ('pdf-renders', 'pdf-renders', false)
on conflict (id) do nothing;

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select on public.coupons to anon, authenticated;
grant insert on public.reviews to anon, authenticated;
grant insert on public.bug_reports to anon, authenticated;
grant all on public.user_profiles to service_role;
grant all on public.profile_sessions to service_role;
grant all on public.profile_setup_tokens to service_role;
grant all on public.user_resumes to service_role;
grant all on public.public_resume_sites to service_role;

revoke execute on function public.increment_daily_stat(date, text, numeric) from public, anon, authenticated;
revoke execute on function public.redeem_coupon_usage(text, text, text) from public, anon, authenticated;
grant execute on function public.increment_daily_stat(date, text, numeric) to service_role;
grant execute on function public.redeem_coupon_usage(text, text, text) to service_role;
create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique,
  email text not null,
  role text not null default 'admin' check (role in ('owner', 'admin', 'viewer')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists admin_users_email_unique_idx on public.admin_users(lower(email));
create index if not exists admin_users_active_idx on public.admin_users(is_active);

alter table public.stats_daily add column if not exists leads numeric not null default 0;

create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  event_name text not null,
  entity text,
  entity_id text,
  amount numeric,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.leads_light (
  id uuid primary key default gen_random_uuid(),
  name text,
  email text,
  phone text,
  age text,
  city text,
  job_title text,
  template text,
  generated_at timestamptz not null default now()
);

create table if not exists public.lead_snapshots (
  lead_id uuid primary key references public.leads_light(id) on delete cascade,
  resume_snapshot jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.admin_notifications (
  id uuid primary key default gen_random_uuid(),
  event_name text not null,
  entity text,
  entity_id text,
  title text not null,
  body text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

insert into public.leads_light(id, name, email, phone, age, city, job_title, template, generated_at)
select id, name, email, phone, age, city, job_title, template, generated_at
from public.leads
on conflict (id) do update set
  name = excluded.name,
  email = excluded.email,
  phone = excluded.phone,
  age = excluded.age,
  city = excluded.city,
  job_title = excluded.job_title,
  template = excluded.template,
  generated_at = excluded.generated_at
where (
  public.leads_light.name,
  public.leads_light.email,
  public.leads_light.phone,
  public.leads_light.age,
  public.leads_light.city,
  public.leads_light.job_title,
  public.leads_light.template,
  public.leads_light.generated_at
) is distinct from (
  excluded.name,
  excluded.email,
  excluded.phone,
  excluded.age,
  excluded.city,
  excluded.job_title,
  excluded.template,
  excluded.generated_at
);

insert into public.lead_snapshots(lead_id, resume_snapshot, created_at)
select id, full_data_backup, generated_at
from public.leads
where full_data_backup is not null
on conflict (lead_id) do update set
  resume_snapshot = excluded.resume_snapshot
where public.lead_snapshots.resume_snapshot is distinct from excluded.resume_snapshot;

update public.stats_daily sd
set leads = coalesce(source.count_value, 0)
from (
  select generated_at::date as date, count(*)::numeric as count_value
  from public.leads_light
  group by generated_at::date
) source
where sd.date = source.date
  and sd.leads is distinct from coalesce(source.count_value, 0);

insert into public.stats_daily(date, leads, resumes)
select generated_at::date, count(*)::numeric, count(*)::numeric
from public.leads_light
group by generated_at::date
on conflict (date) do update set
  leads = greatest(public.stats_daily.leads, excluded.leads),
  resumes = greatest(public.stats_daily.resumes, excluded.resumes),
  updated_at = now()
where public.stats_daily.leads is distinct from greatest(public.stats_daily.leads, excluded.leads)
   or public.stats_daily.resumes is distinct from greatest(public.stats_daily.resumes, excluded.resumes);

create index if not exists stats_daily_date_idx on public.stats_daily(date);
create index if not exists analytics_events_created_at_idx on public.analytics_events(created_at desc);
create index if not exists analytics_events_event_name_idx on public.analytics_events(event_name, created_at desc);
create index if not exists leads_light_generated_at_idx on public.leads_light(generated_at desc);
create index if not exists leads_light_email_idx on public.leads_light(lower(email));
create index if not exists leads_light_phone_idx on public.leads_light(phone);
create index if not exists leads_light_name_idx on public.leads_light(lower(name));
create index if not exists leads_light_job_title_idx on public.leads_light(lower(job_title));
create index if not exists admin_notifications_created_at_idx on public.admin_notifications(created_at desc);
create index if not exists admin_notifications_read_idx on public.admin_notifications(is_read, created_at desc);
create index if not exists transactions_created_at_idx on public.transactions(created_at desc);
create index if not exists transactions_status_idx on public.transactions(status);
create index if not exists transactions_customer_email_idx on public.transactions(lower(customer_email));
create index if not exists transactions_payment_id_idx on public.transactions(payment_id);
create index if not exists transactions_coupon_code_idx on public.transactions(coupon_code);
create index if not exists reviews_created_at_idx on public.reviews(created_at desc);
create index if not exists bug_reports_created_at_idx on public.bug_reports(created_at desc);
create index if not exists coupons_created_at_idx on public.coupons(created_at desc);

create or replace function public.increment_daily_stat(stat_date date, stat_name text, amount numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if stat_name not in ('visitors', 'leads', 'resumes', 'sales_count', 'revenue') then
    raise exception 'invalid stat name: %', stat_name;
  end if;

  insert into public.stats_daily(date) values (stat_date)
  on conflict (date) do nothing;

  execute format(
    'update public.stats_daily set %I = coalesce(%I, 0) + $1, updated_at = now() where date = $2',
    stat_name,
    stat_name
  ) using amount, stat_date;
end;
$$;

create or replace function public.is_admin_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_users au
    where au.is_active = true
      and (
        au.user_id = auth.uid()
        or lower(au.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      )
  );
$$;

create or replace function public.admin_dashboard_summary(start_date date, end_date date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with bounds as (
    select least(start_date, end_date) as start_date, greatest(start_date, end_date) as end_date
  ),
  day_series as (
    select generate_series((select start_date from bounds), (select end_date from bounds), interval '1 day')::date as date
  ),
  stat_rows as (
    select
      ds.date,
      coalesce(sd.visitors, 0)::numeric as visitors,
      coalesce(sd.leads, 0)::numeric as leads,
      coalesce(sd.resumes, 0)::numeric as resumes,
      coalesce(sd.sales_count, 0)::numeric as sales_count,
      coalesce(sd.revenue, 0)::numeric as revenue
    from day_series ds
    left join public.stats_daily sd on sd.date = ds.date
  ),
  totals as (
    select
      coalesce(sum(visitors), 0)::numeric as visitors,
      coalesce(sum(leads), 0)::numeric as leads,
      coalesce(sum(resumes), 0)::numeric as resumes,
      coalesce(sum(sales_count), 0)::numeric as sales_count,
      coalesce(sum(revenue), 0)::numeric as revenue
    from stat_rows
  ),
  daily_chart as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'date', to_char(date, 'DD/MM'),
      'isoDate', date,
      'visitantes', visitors,
      'leads', leads,
      'curriculos', resumes,
      'vendas', sales_count,
      'receita', revenue
    ) order by date), '[]'::jsonb) as data
    from stat_rows
  ),
  templates as (
    select coalesce(jsonb_agg(row_to_json(t)::jsonb order by value desc), '[]'::jsonb) as data
    from (
      select coalesce(nullif(template, ''), 'sem-template') as name, count(*) as value
      from public.leads_light, bounds
      where generated_at::date between bounds.start_date and bounds.end_date
      group by 1
      order by 2 desc
      limit 8
    ) t
  ),
  cities as (
    select coalesce(jsonb_agg(row_to_json(t)::jsonb order by value desc), '[]'::jsonb) as data
    from (
      select coalesce(nullif(city, ''), 'Nao informada') as name, count(*) as value
      from public.leads_light, bounds
      where generated_at::date between bounds.start_date and bounds.end_date
      group by 1
      order by 2 desc
      limit 8
    ) t
  ),
  jobs as (
    select coalesce(jsonb_agg(row_to_json(t)::jsonb order by value desc), '[]'::jsonb) as data
    from (
      select coalesce(nullif(job_title, ''), 'Geral') as name, count(*) as value
      from public.leads_light, bounds
      where generated_at::date between bounds.start_date and bounds.end_date
      group by 1
      order by 2 desc
      limit 8
    ) t
  ),
  recent_activity as (
    select coalesce(jsonb_agg(row_to_json(a)::jsonb order by created_at desc), '[]'::jsonb) as data
    from (
      select id::text, event_name, entity, entity_id, title, body, is_read, created_at
      from public.admin_notifications
      order by created_at desc
      limit 12
    ) a
  )
  select jsonb_build_object(
    'range', jsonb_build_object('start', (select start_date from bounds), 'end', (select end_date from bounds)),
    'kpis', jsonb_build_object(
      'revenue', (select revenue from totals),
      'salesCount', (select sales_count from totals),
      'avgTicket', case when (select sales_count from totals) > 0 then round((select revenue from totals) / (select sales_count from totals), 2) else 0 end,
      'visitors', (select visitors from totals),
      'leads', (select leads from totals),
      'resumes', (select resumes from totals),
      'conversionRate', case when (select visitors from totals) > 0 then round(((select sales_count from totals) / (select visitors from totals)) * 100, 2) else 0 end
    ),
    'dailyChart', (select data from daily_chart),
    'funnel', jsonb_build_array(
      jsonb_build_object('name', 'Visitantes', 'value', (select visitors from totals), 'fill', '#3b82f6'),
      jsonb_build_object('name', 'Leads', 'value', (select leads from totals), 'fill', '#8b5cf6'),
      jsonb_build_object('name', 'Vendas', 'value', (select sales_count from totals), 'fill', '#10b981')
    ),
    'rankings', jsonb_build_object(
      'templates', (select data from templates),
      'cities', (select data from cities),
      'jobs', (select data from jobs)
    ),
    'recentActivity', (select data from recent_activity),
    'lastUpdated', now()
  );
$$;

create or replace function public.admin_recent_activity(activity_limit integer default 20)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(row_to_json(a)::jsonb order by created_at desc), '[]'::jsonb)
  from (
    select id::text, event_name, entity, entity_id, title, body, is_read, created_at
    from public.admin_notifications
    order by created_at desc
    limit greatest(1, least(coalesce(activity_limit, 20), 100))
  ) a;
$$;

create or replace function public.admin_realtime_health()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with expected(trigger_name, relation_name) as (
    values
      ('admin_realtime_leads_light', 'public.leads_light'),
      ('admin_realtime_transactions', 'public.transactions'),
      ('admin_realtime_stats_daily', 'public.stats_daily'),
      ('admin_realtime_reviews', 'public.reviews'),
      ('admin_realtime_bug_reports', 'public.bug_reports'),
      ('admin_realtime_coupons', 'public.coupons'),
      ('admin_realtime_pdf_renders', 'public.pdf_renders'),
      ('admin_realtime_public_resume_sites', 'public.public_resume_sites')
  ),
  checks as (
    select
      expected.trigger_name,
      expected.relation_name,
      exists (
        select 1
        from pg_catalog.pg_trigger trigger_row
        where trigger_row.tgname = expected.trigger_name
          and trigger_row.tgrelid = pg_catalog.to_regclass(expected.relation_name)
          and not trigger_row.tgisinternal
      ) as present
    from expected
  )
  select jsonb_build_object(
    'ok', bool_and(present),
    'missingCount', count(*) filter (where not present),
    'triggers', coalesce(jsonb_agg(jsonb_build_object(
      'name', trigger_name,
      'table', relation_name,
      'present', present
    ) order by trigger_name), '[]'::jsonb)
  )
  from checks;
$$;

create or replace function public.admin_leads_page(page_limit integer default 25, before timestamptz default null, search_query text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with params as (
    select greatest(1, least(coalesce(page_limit, 25), 100)) as page_limit,
           nullif(trim(coalesce(search_query, '')), '') as search_query
  ),
  rows as (
    select id::text, name, email, phone, age, city, job_title as "jobTitle", template, generated_at as "generatedAt"
    from public.leads_light, params
    where (before is null or generated_at < before)
      and (
        params.search_query is null
        or lower(coalesce(name, '')) like '%' || lower(params.search_query) || '%'
        or lower(coalesce(email, '')) like '%' || lower(params.search_query) || '%'
        or coalesce(phone, '') like '%' || params.search_query || '%'
        or lower(coalesce(job_title, '')) like '%' || lower(params.search_query) || '%'
      )
    order by generated_at desc
    limit (select page_limit + 1 from params)
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(r) order by "generatedAt" desc) from (select * from rows limit (select page_limit from params)) r), '[]'::jsonb),
    'nextCursor', (select case when count(*) > (select page_limit from params) then min("generatedAt")::text else null end from rows)
  );
$$;

create or replace function public.admin_transactions_page(page_limit integer default 25, before timestamptz default null, search_query text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with params as (
    select greatest(1, least(coalesce(page_limit, 25), 100)) as page_limit,
           nullif(trim(coalesce(search_query, '')), '') as search_query
  ),
  rows as (
    select id::text, amount, customer_name as "customerName", customer_email as "customerEmail",
           payment_id as "paymentId", external_reference as "externalReference", coupon_code as "couponCode",
           status, product, created_at as "createdAt", approved_at as "approvedAt"
    from public.transactions, params
    where (before is null or created_at < before)
      and (
        params.search_query is null
        or lower(coalesce(customer_name, '')) like '%' || lower(params.search_query) || '%'
        or lower(coalesce(customer_email, '')) like '%' || lower(params.search_query) || '%'
        or coalesce(payment_id, '') like '%' || params.search_query || '%'
        or lower(coalesce(coupon_code, '')) like '%' || lower(params.search_query) || '%'
      )
    order by created_at desc
    limit (select page_limit + 1 from params)
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(r) order by "createdAt" desc) from (select * from rows limit (select page_limit from params)) r), '[]'::jsonb),
    'nextCursor', (select case when count(*) > (select page_limit from params) then min("createdAt")::text else null end from rows)
  );
$$;

create or replace function public.notify_admin_dashboard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  record_id text;
  notification_title text;
  notification_body text;
begin
  if TG_OP = 'DELETE' then
    record_id := coalesce(to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'code', to_jsonb(old) ->> 'date');
  else
    record_id := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'code', to_jsonb(new) ->> 'date');
  end if;
  notification_title := TG_TABLE_NAME || ' ' || lower(TG_OP);
  notification_body := 'Atualizacao em ' || TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME;

  if not exists (
    select 1
    from public.admin_notifications n
    where n.event_name = 'dashboard_changed'
      and n.entity = TG_TABLE_NAME
      and n.entity_id is not distinct from record_id
      and n.title = notification_title
      and n.created_at > now() - interval '45 seconds'
  ) then
    insert into public.admin_notifications(event_name, entity, entity_id, title, body)
    values ('dashboard_changed', TG_TABLE_NAME, record_id, notification_title, notification_body);
  end if;

  perform realtime.send(
    jsonb_build_object(
      'entity', TG_TABLE_NAME,
      'operation', TG_OP,
      'recordId', record_id,
      'occurredAt', now()
    ),
    'dashboard_changed',
    'admin:dashboard',
    true
  );

  if TG_OP = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

drop trigger if exists admin_realtime_leads_light on public.leads_light;
create trigger admin_realtime_leads_light
after insert or update or delete on public.leads_light
for each row execute function public.notify_admin_dashboard();

drop trigger if exists admin_realtime_transactions on public.transactions;
create trigger admin_realtime_transactions
after insert or update or delete on public.transactions
for each row execute function public.notify_admin_dashboard();

drop trigger if exists admin_realtime_stats_daily on public.stats_daily;
create trigger admin_realtime_stats_daily
after insert or update or delete on public.stats_daily
for each row execute function public.notify_admin_dashboard();

drop trigger if exists admin_realtime_reviews on public.reviews;
create trigger admin_realtime_reviews
after insert or update or delete on public.reviews
for each row execute function public.notify_admin_dashboard();

drop trigger if exists admin_realtime_bug_reports on public.bug_reports;
create trigger admin_realtime_bug_reports
after insert or update or delete on public.bug_reports
for each row execute function public.notify_admin_dashboard();

drop trigger if exists admin_realtime_coupons on public.coupons;
create trigger admin_realtime_coupons
after insert or update or delete on public.coupons
for each row execute function public.notify_admin_dashboard();

drop trigger if exists admin_realtime_pdf_renders on public.pdf_renders;
create trigger admin_realtime_pdf_renders
after insert or update or delete on public.pdf_renders
for each row execute function public.notify_admin_dashboard();

drop trigger if exists admin_realtime_public_resume_sites on public.public_resume_sites;
create trigger admin_realtime_public_resume_sites
after insert or update or delete on public.public_resume_sites
for each row execute function public.notify_admin_dashboard();

alter table public.admin_users enable row level security;
alter table public.analytics_events enable row level security;
alter table public.leads_light enable row level security;
alter table public.lead_snapshots enable row level security;
alter table public.admin_notifications enable row level security;

drop policy if exists "admins read admin_users" on public.admin_users;
drop policy if exists "admins read analytics_events" on public.analytics_events;
drop policy if exists "admins read leads_light" on public.leads_light;
drop policy if exists "admins read lead_snapshots" on public.lead_snapshots;
drop policy if exists "admins read notifications" on public.admin_notifications;

create policy "admins read admin_users" on public.admin_users for select to authenticated using (public.is_admin_user());
create policy "admins read analytics_events" on public.analytics_events for select to authenticated using (public.is_admin_user());
create policy "admins read leads_light" on public.leads_light for select to authenticated using (public.is_admin_user());
create policy "admins read lead_snapshots" on public.lead_snapshots for select to authenticated using (public.is_admin_user());
create policy "admins read notifications" on public.admin_notifications for select to authenticated using (public.is_admin_user());

drop policy if exists "admins receive dashboard broadcasts" on realtime.messages;
create policy "admins receive dashboard broadcasts"
on realtime.messages
for select
to authenticated
using (
  realtime.topic() = 'admin:dashboard'
  and public.is_admin_user()
);

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema realtime to authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select on public.admin_users to authenticated;
grant select on public.analytics_events to authenticated;
grant select on public.leads_light to authenticated;
grant select on public.lead_snapshots to authenticated;
grant select on public.admin_notifications to authenticated;

revoke execute on function public.admin_dashboard_summary(date, date) from public, anon, authenticated;
revoke execute on function public.admin_recent_activity(integer) from public, anon, authenticated;
revoke execute on function public.admin_realtime_health() from public, anon, authenticated;
revoke execute on function public.admin_leads_page(integer, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.admin_transactions_page(integer, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.increment_daily_stat(date, text, numeric) from public, anon, authenticated;
grant execute on function public.admin_dashboard_summary(date, date) to service_role;
grant execute on function public.admin_recent_activity(integer) to service_role;

-- Portal ERP UX / Vel Curriculo app shell
alter table public.user_profiles
  add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;

create index if not exists user_profiles_auth_user_id_idx
  on public.user_profiles(auth_user_id);

create table if not exists public.store_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  value text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.user_profiles(id) on delete cascade,
  auth_user_id uuid references auth.users(id) on delete set null,
  type text not null default 'info' check (type in ('info', 'success', 'warning', 'error')),
  title text not null,
  message text,
  action_label text,
  action_url text,
  category text not null default 'profile',
  read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.user_profiles(id) on delete cascade,
  auth_user_id uuid references auth.users(id) on delete set null,
  endpoint text not null unique,
  subscription jsonb not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  company text,
  location text,
  work_mode text,
  salary text,
  description text,
  apply_url text,
  tags text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  featured boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.saved_jobs (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.user_profiles(id) on delete cascade,
  job_id uuid not null references public.job_posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(profile_id, job_id)
);

create table if not exists public.job_applications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.user_profiles(id) on delete cascade,
  job_id uuid not null references public.job_posts(id) on delete cascade,
  resume_id uuid references public.user_resumes(id) on delete set null,
  status text not null default 'started' check (status in ('started', 'applied', 'viewed', 'rejected', 'hired')),
  cover_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(profile_id, job_id)
);

alter table public.store_settings enable row level security;
alter table public.user_notifications enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.job_posts enable row level security;
alter table public.saved_jobs enable row level security;
alter table public.job_applications enable row level security;

create index if not exists store_settings_key_idx on public.store_settings(key);
create index if not exists user_notifications_profile_idx on public.user_notifications(profile_id, read, created_at desc);
create index if not exists user_notifications_auth_user_idx on public.user_notifications(auth_user_id, read, created_at desc);
create index if not exists push_subscriptions_profile_idx on public.push_subscriptions(profile_id);
create index if not exists job_posts_status_featured_idx on public.job_posts(status, featured desc, published_at desc);
create index if not exists saved_jobs_profile_idx on public.saved_jobs(profile_id, created_at desc);
create index if not exists job_applications_profile_idx on public.job_applications(profile_id, created_at desc);

drop policy if exists "public read portal settings" on public.store_settings;
create policy "public read portal settings"
  on public.store_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "public read published jobs" on public.job_posts;
create policy "public read published jobs"
  on public.job_posts for select
  to anon, authenticated
  using (status = 'published');

drop policy if exists "users read own notifications" on public.user_notifications;
create policy "users read own notifications"
  on public.user_notifications for select
  to authenticated
  using (
    auth_user_id = auth.uid()
    or exists (
      select 1 from public.user_profiles p
      where p.id = user_notifications.profile_id
        and p.auth_user_id = auth.uid()
    )
  );

drop policy if exists "users read own saved jobs" on public.saved_jobs;
create policy "users read own saved jobs"
  on public.saved_jobs for select
  to authenticated
  using (
    exists (
      select 1 from public.user_profiles p
      where p.id = saved_jobs.profile_id
        and p.auth_user_id = auth.uid()
    )
  );

drop policy if exists "users read own applications" on public.job_applications;
create policy "users read own applications"
  on public.job_applications for select
  to authenticated
  using (
    exists (
      select 1 from public.user_profiles p
      where p.id = job_applications.profile_id
        and p.auth_user_id = auth.uid()
    )
  );

grant select on public.store_settings to anon, authenticated;
grant select on public.job_posts to anon, authenticated;
grant all on public.store_settings to service_role;
grant all on public.user_notifications to service_role;
grant all on public.push_subscriptions to service_role;
grant all on public.job_posts to service_role;
grant all on public.saved_jobs to service_role;
grant all on public.job_applications to service_role;

insert into public.store_settings(key, value) values
  ('store_name', 'Vel Curriculo'),
  ('theme.primary_color', '#0056d6'),
  ('theme.bg_color', '#07152f'),
  ('theme.card_bg_color', '#111827'),
  ('theme.text_color', '#ffffff'),
  ('theme.font_family', 'Poppins, sans-serif'),
  ('theme.heading_font', 'Poppins, sans-serif'),
  ('theme.btn_radius', '14'),
  ('theme.card_radius', '24'),
  ('theme.card_shadow', 'true'),
  ('navbar.default_tab', 'curriculos'),
  ('navbar.show_labels', 'true'),
  ('navbar.active_color', '#4da3ff'),
  ('navbar.tab_order', '["curriculos","site","vagas","notificacoes","perfil"]'),
  ('navbar.tab_curriculos_visible', 'true'),
  ('navbar.tab_site_visible', 'true'),
  ('navbar.tab_vagas_visible', 'true'),
  ('navbar.tab_notificacoes_visible', 'true'),
  ('navbar.tab_perfil_visible', 'true'),
  ('navbar.tab_curriculos_label', 'Curriculos'),
  ('navbar.tab_site_label', 'Site'),
  ('navbar.tab_vagas_label', 'Vagas'),
  ('navbar.tab_notificacoes_label', 'Avisos'),
  ('navbar.tab_perfil_label', 'Perfil'),
  ('loading.enabled', 'true'),
  ('loading.title', 'Vel Curriculo'),
  ('loading.subtitle', 'Preparando seu painel profissional'),
  ('hero.title', 'Seu painel profissional'),
  ('hero.subtitle', 'Curriculos, site publico, vagas e notificacoes em uma experiencia de app.'),
  ('hero.badge', 'Area do usuario'),
  ('curriculos.empty_title', 'Nenhum curriculo pago'),
  ('curriculos.empty_body', 'Quando uma compra for aprovada, seus curriculos aparecem aqui.'),
  ('site.empty_title', 'Site publico'),
  ('site.empty_body', 'Publique uma pagina profissional a partir do seu curriculo.'),
  ('vagas.empty_title', 'Vagas chegando'),
  ('vagas.empty_body', 'Este modulo fica preparado para oportunidades e candidaturas.'),
  ('notificacoes.empty_title', 'Sem notificacoes'),
  ('notificacoes.empty_body', 'Alertas sobre curriculos, sites e vagas vao aparecer aqui.'),
  ('profile.title', 'Meu Perfil'),
  ('pwa_store_name', 'Vel Curriculo'),
  ('pwa_store_short_name', 'Vel'),
  ('pwa_store_description', 'Crie curriculos, publique seu site profissional e acompanhe vagas.'),
  ('pwa_store_start_url', '/#/portal'),
  ('pwa_store_theme_color', '#0056d6'),
  ('pwa_store_bg_color', '#07152f'),
  ('pwa_store_display', 'standalone'),
  ('pwa_store_orientation', 'portrait-primary'),
  ('pwa_store_categories', 'business,productivity'),
  ('pwa.install_prompt_enabled', 'true'),
  ('announcement.enabled', 'false'),
  ('announcement.text', ''),
  ('announcement.type', 'info'),
  ('announcement.dismissible', 'true'),
  ('footer.text', 'Vel Curriculo'),
  ('branding.show_powered_by', 'false'),
  ('seo.title', 'Vel Curriculo | Painel profissional'),
  ('seo.description', 'Gerencie curriculos, site publico e oportunidades em um painel profissional.')
on conflict (key) do nothing;
grant execute on function public.admin_realtime_health() to service_role;
grant execute on function public.admin_leads_page(integer, timestamptz, text) to service_role;
grant execute on function public.admin_transactions_page(integer, timestamptz, text) to service_role;
grant execute on function public.increment_daily_stat(date, text, numeric) to service_role;
