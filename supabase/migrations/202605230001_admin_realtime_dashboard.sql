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
  title text;
  body text;
begin
  if TG_OP = 'DELETE' then
    record_id := coalesce(to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'code', to_jsonb(old) ->> 'date');
  else
    record_id := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'code', to_jsonb(new) ->> 'date');
  end if;
  title := TG_TABLE_NAME || ' ' || lower(TG_OP);
  body := 'Atualizacao em ' || TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME;

  insert into public.admin_notifications(event_name, entity, entity_id, title, body)
  values ('dashboard_changed', TG_TABLE_NAME, record_id, title, body);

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
revoke execute on function public.admin_leads_page(integer, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.admin_transactions_page(integer, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.increment_daily_stat(date, text, numeric) from public, anon, authenticated;
grant execute on function public.admin_dashboard_summary(date, date) to service_role;
grant execute on function public.admin_recent_activity(integer) to service_role;
grant execute on function public.admin_leads_page(integer, timestamptz, text) to service_role;
grant execute on function public.admin_transactions_page(integer, timestamptz, text) to service_role;
grant execute on function public.increment_daily_stat(date, text, numeric) to service_role;
