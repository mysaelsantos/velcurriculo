create extension if not exists pgcrypto;

-- Compatibility layer for the copied ERP public/client interface.
-- Keep the copied UI untouched and provide the tables/RPCs it already expects.

alter table public.coupons add column if not exists active boolean not null default true;
alter table public.coupons add column if not exists used_count integer not null default 0;
alter table public.coupons add column if not exists discount_type text;
alter table public.coupons add column if not exists discount_value numeric(10,2);

create table if not exists public.users (
  id text primary key default gen_random_uuid()::text,
  email text not null default '',
  name text not null default 'Profissional',
  password text,
  role text not null default 'BARBER',
  phone text,
  avatar text,
  status text not null default 'Active',
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.units (
  id text primary key default gen_random_uuid()::text,
  name text not null default 'Unidade Principal',
  "tradeName" text,
  cnpj text,
  address text not null default '',
  city text not null default '',
  state text not null default 'SP',
  zip text,
  phone text not null default '',
  email text,
  "managerId" text,
  "managerName" text,
  status text default 'active',
  image text,
  "openingDate" date,
  "maxCapacity" integer default 6,
  "operatingHours" text default '09:00 - 20:00',
  notes text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(),
  "deletedAt" timestamptz
);

create table if not exists public.unit_members (
  id text primary key default gen_random_uuid()::text,
  "userId" text not null,
  "unitId" text not null,
  "createdAt" timestamptz not null default now()
);

create table if not exists public.services (
  id text primary key default gen_random_uuid()::text,
  name text not null default 'Servico',
  description text,
  price numeric(10,2) not null default 0,
  duration integer not null default 30,
  active boolean not null default true,
  image text,
  "bookingMode" text not null default 'direct',
  "priceVaries" boolean not null default false,
  "quoteSettings" jsonb not null default '{}'::jsonb,
  "categoryId" text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.work_schedules (
  id text primary key default gen_random_uuid()::text,
  "userId" text,
  "unitId" text,
  weekday integer,
  "dayOfWeek" integer,
  "startTime" text not null default '09:00',
  "endTime" text not null default '18:00',
  "breakStart" text,
  "breakEnd" text,
  active boolean not null default true,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.work_schedule_exceptions (
  id text primary key default gen_random_uuid()::text,
  "userId" text,
  "unitId" text,
  date date,
  status text not null default 'active',
  "startTime" text,
  "endTime" text,
  reason text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.clients (
  id text primary key default gen_random_uuid()::text,
  name text not null default 'Cliente',
  company text,
  email text not null default '',
  phone text,
  "cpfCnpj" text,
  status text not null default 'ACTIVE',
  "monthlyValue" numeric(12,2) not null default 0,
  "setupValue" numeric(12,2) not null default 0,
  "totalValue" numeric(12,2) not null default 0,
  "monthsActive" integer not null default 0,
  origin text,
  segment text,
  "lastContact" timestamptz,
  avatar text,
  birthday timestamptz,
  "createdById" text,
  "salesExecutiveId" text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(),
  "unitId" text,
  "lastVisit" timestamptz,
  "preferredBarberId" text,
  "preferredTechnicianId" text,
  "totalVisits" integer default 0,
  "profileNudgeCount" integer default 0,
  "lastProfileNudge" timestamptz,
  "asaasCustomerId" text,
  "authUserId" text,
  gender text,
  "profilePic" text,
  "notificationPreferences" jsonb not null default '{}'::jsonb,
  "referralCredits" numeric(10,2) not null default 0,
  "referralsMade" integer not null default 0,
  "redeemedGoals" text[] not null default '{}',
  "isGuest" boolean not null default false
);

create table if not exists public.calendar_events (
  id text primary key default gen_random_uuid()::text,
  title text not null default 'Agendamento',
  type text not null default 'MEETING',
  "startTime" text not null,
  "endTime" text not null,
  date timestamptz not null default now(),
  "clientName" text,
  observation text,
  color text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(),
  "barberId" text,
  "barberName" text,
  "technicianId" text,
  "technicianName" text,
  "serviceId" text,
  "serviceName" text,
  duration integer default 30,
  "reminderSent" boolean default false,
  "ratingRequested" boolean default false,
  "unitId" text,
  "serviceIds" jsonb default '[]'::jsonb,
  "usedInPlan" boolean default false,
  "finalPrice" numeric(10,2),
  "couponCode" text,
  "usedReferralCredit" boolean default false,
  source text default 'app',
  "clientId" text,
  status text default 'confirmed',
  rating integer,
  "ratingComment" text,
  "comandaId" text,
  "originalStartTime" text,
  "originalEndTime" text,
  "lastModifiedBy" text,
  "lastModifiedByName" text,
  "serviceSlots" jsonb,
  "groupId" text,
  "feedPostId" uuid,
  "feedSource" text
);

create table if not exists public.subscription_plans (
  id text primary key default gen_random_uuid()::text,
  name text not null default 'Plano',
  description text,
  price numeric(10,2) not null default 0,
  active boolean not null default true,
  "billingCycle" text default 'monthly',
  "benefits" jsonb not null default '[]'::jsonb,
  "serviceCredits" jsonb not null default '[]'::jsonb,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.subscriptions (
  id text primary key default gen_random_uuid()::text,
  "clientId" text,
  "planId" text,
  status text not null default 'active',
  "startedAt" timestamptz default now(),
  "nextBillingDate" timestamptz,
  "usesThisMonth" numeric(10,2) default 0,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(),
  "unitId" text,
  "paymentMethod" text,
  "currentInvoiceUrl" text,
  "currentBankSlipUrl" text,
  "currentPixQrCode" text
);

create table if not exists public.referral_goals (
  id text primary key default gen_random_uuid()::text,
  title text not null default 'Indicacao',
  description text,
  active boolean not null default true,
  goal integer not null default 1,
  reward numeric(10,2) not null default 0,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.feed_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  caption text,
  description text,
  status text not null default 'draft',
  pinned boolean not null default false,
  "publishedAt" timestamptz,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(),
  "createdBy" text,
  "unitId" text,
  "serviceId" text,
  "technicianId" text,
  "ctaLabel" text,
  "ctaType" text,
  "metadata" jsonb not null default '{}'::jsonb
);

create table if not exists public.feed_post_media (
  id uuid primary key default gen_random_uuid(),
  "postId" uuid not null,
  url text not null,
  type text not null default 'image',
  position integer not null default 0,
  alt text,
  "createdAt" timestamptz not null default now()
);

create table if not exists public.feed_post_mappings (
  id uuid primary key default gen_random_uuid(),
  "postId" uuid not null,
  "serviceId" text,
  "technicianId" text,
  "unitId" text,
  "createdAt" timestamptz not null default now()
);

create table if not exists public.feed_campaign_drafts (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  prompt text,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'draft',
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.feed_events (
  id uuid primary key default gen_random_uuid(),
  "postId" uuid,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  "clientId" text,
  "calendarEventId" text,
  "createdAt" timestamptz not null default now()
);

create table if not exists public.client_saved_inspirations (
  id uuid primary key default gen_random_uuid(),
  "clientId" text not null,
  "postId" uuid not null,
  "createdAt" timestamptz not null default now()
);

create table if not exists public.client_notifications (
  id uuid primary key default gen_random_uuid(),
  "recipientId" text not null,
  type text not null default 'info',
  title text not null default '',
  body text not null default '',
  read boolean not null default false,
  "readAt" timestamptz,
  "targetUrl" text,
  "sourceTable" text,
  "sourceId" text,
  data jsonb not null default '{}'::jsonb,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.barber_notifications (
  id text primary key default gen_random_uuid()::text,
  "recipientId" text not null,
  type text not null default 'info',
  title text not null default '',
  body text not null default '',
  read boolean not null default false,
  "targetUrl" text,
  "sourceTable" text,
  "sourceId" text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.client_reviews (
  id uuid primary key default gen_random_uuid(),
  "clientId" text,
  "calendarEventId" text,
  rating integer,
  comment text,
  approved boolean not null default false,
  "createdAt" timestamptz not null default now()
);

create table if not exists public.calendar_reschedule_requests (
  id text primary key default gen_random_uuid()::text,
  "calendarEventId" text,
  "clientId" text,
  "clientName" text,
  "professionalId" text,
  "currentDate" text,
  "currentStartTime" text,
  "currentEndTime" text,
  "requestedDate" text,
  "requestedStartTime" text,
  "requestedEndTime" text,
  "requestedServiceSlots" jsonb default '[]'::jsonb,
  status text not null default 'pending',
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.tattoo_projects (
  id text primary key default gen_random_uuid()::text,
  "clientId" text,
  "quoteId" text,
  title text,
  status text not null default 'draft',
  data jsonb not null default '{}'::jsonb,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.tattoo_quote_requests (
  id text primary key default gen_random_uuid()::text,
  "clientId" text,
  "clientName" text,
  "clientEmail" text,
  "clientPhone" text,
  "barberId" text,
  "barberName" text,
  "unitId" text,
  "serviceId" text,
  "serviceIds" jsonb default '[]'::jsonb,
  "serviceName" text,
  status text not null default 'pending',
  description text,
  "referenceImageUrls" jsonb not null default '[]'::jsonb,
  "preferredDate" date,
  "preferredTime" text,
  "requestedDuration" integer,
  "quotedDate" date,
  "quotedTime" text,
  "quotedDuration" integer,
  "quotedPrice" numeric(10,2),
  "quoteDetails" jsonb not null default '{}'::jsonb,
  "declineReason" text,
  "expiresAt" timestamptz,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.instagram_connections (
  id uuid primary key default gen_random_uuid(),
  username text,
  status text not null default 'disconnected',
  "lastSyncAt" timestamptz,
  "lastError" text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  "clientId" text,
  endpoint text not null,
  subscription jsonb not null default '{}'::jsonb,
  keys jsonb not null default '{}'::jsonb,
  user_agent text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

alter table public.push_subscriptions add column if not exists "clientId" text;
alter table public.push_subscriptions add column if not exists subscription jsonb not null default '{}'::jsonb;
alter table public.push_subscriptions add column if not exists keys jsonb not null default '{}'::jsonb;
alter table public.push_subscriptions add column if not exists "createdAt" timestamptz not null default now();
alter table public.push_subscriptions add column if not exists "updatedAt" timestamptz not null default now();

create index if not exists clients_email_idx on public.clients(lower(email));
create unique index if not exists push_subscriptions_endpoint_unique_idx on public.push_subscriptions(endpoint);
create unique index if not exists client_saved_inspirations_unique_idx on public.client_saved_inspirations("clientId", "postId");
create index if not exists calendar_events_client_created_idx on public.calendar_events("clientId", "createdAt" desc);
create index if not exists tattoo_quote_requests_client_created_idx on public.tattoo_quote_requests("clientId", "createdAt" desc);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'users','units','unit_members','services','work_schedules','work_schedule_exceptions',
    'clients','calendar_events','subscription_plans','subscriptions','referral_goals',
    'feed_posts','feed_post_media','feed_post_mappings','feed_campaign_drafts','feed_events',
    'client_saved_inspirations','client_notifications','barber_notifications','client_reviews',
    'calendar_reschedule_requests','tattoo_projects','tattoo_quote_requests',
    'instagram_connections','push_subscriptions'
  ]
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_public_read', table_name);
    execute format('create policy %I on public.%I for select using (true)', table_name || '_public_read', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_authenticated_write', table_name);
    execute format('create policy %I on public.%I for all to authenticated using (true) with check (true)', table_name || '_authenticated_write', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_service_role_all', table_name);
    execute format('create policy %I on public.%I for all to service_role using (true) with check (true)', table_name || '_service_role_all', table_name);
  end loop;
end $$;

grant select on public.users, public.units, public.unit_members, public.services, public.work_schedules,
  public.work_schedule_exceptions, public.subscription_plans, public.referral_goals, public.feed_posts,
  public.feed_post_media, public.feed_post_mappings, public.feed_campaign_drafts, public.feed_events,
  public.instagram_connections to anon, authenticated;

grant select, insert, update, delete on public.clients, public.calendar_events, public.subscriptions,
  public.client_saved_inspirations, public.client_notifications, public.barber_notifications,
  public.client_reviews, public.calendar_reschedule_requests, public.tattoo_projects,
  public.tattoo_quote_requests, public.push_subscriptions to anon, authenticated;

grant all on public.users, public.units, public.unit_members, public.services, public.work_schedules,
  public.work_schedule_exceptions, public.clients, public.calendar_events, public.subscription_plans,
  public.subscriptions, public.referral_goals, public.feed_posts, public.feed_post_media,
  public.feed_post_mappings, public.feed_campaign_drafts, public.feed_events, public.client_saved_inspirations,
  public.client_notifications, public.barber_notifications, public.client_reviews,
  public.calendar_reschedule_requests, public.tattoo_projects, public.tattoo_quote_requests,
  public.instagram_connections, public.push_subscriptions to service_role;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'clients','subscriptions','client_saved_inspirations','client_notifications',
    'barber_notifications','client_reviews','calendar_reschedule_requests',
    'tattoo_projects','tattoo_quote_requests','push_subscriptions'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', table_name || '_public_read', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_authenticated_write', table_name);
  end loop;
end $$;

drop policy if exists calendar_events_authenticated_write on public.calendar_events;
drop policy if exists calendar_events_public_read on public.calendar_events;

revoke all on public.clients, public.subscriptions, public.client_saved_inspirations,
  public.client_notifications, public.barber_notifications, public.client_reviews,
  public.calendar_reschedule_requests, public.tattoo_projects, public.tattoo_quote_requests,
  public.push_subscriptions from anon, authenticated;

revoke all on public.calendar_events from anon, authenticated;

grant select, insert, update on public.clients to authenticated;
grant select, insert, update on public.subscriptions to authenticated;
grant select, insert, delete on public.client_saved_inspirations to authenticated;
grant select, insert, update on public.client_notifications to authenticated;
grant insert on public.barber_notifications to authenticated;
grant select, insert on public.client_reviews to authenticated;
grant select, insert, update on public.calendar_reschedule_requests to authenticated;
grant select, insert, update on public.tattoo_projects to authenticated;
grant select, insert, update on public.tattoo_quote_requests to authenticated;
grant select, insert, update, delete on public.calendar_events to authenticated;
grant select, insert, update on public.push_subscriptions to authenticated;
grant select (id, date, "startTime", "endTime", "barberId", "unitId", status, duration)
  on public.calendar_events to anon;

drop policy if exists calendar_events_anon_availability on public.calendar_events;
create policy calendar_events_anon_availability
  on public.calendar_events for select
  to anon
  using (coalesce(status, 'confirmed') <> 'cancelled');

drop policy if exists clients_own_access on public.clients;
create policy clients_own_access
  on public.clients for all
  to authenticated
  using ("authUserId" = auth.uid()::text)
  with check ("authUserId" = auth.uid()::text);

drop policy if exists subscriptions_own_access on public.subscriptions;
create policy subscriptions_own_access
  on public.subscriptions for all
  to authenticated
  using (exists (
    select 1 from public.clients c
    where c.id = subscriptions."clientId"
      and c."authUserId" = auth.uid()::text
  ))
  with check (exists (
    select 1 from public.clients c
    where c.id = subscriptions."clientId"
      and c."authUserId" = auth.uid()::text
  ));

drop policy if exists client_saved_inspirations_own_access on public.client_saved_inspirations;
create policy client_saved_inspirations_own_access
  on public.client_saved_inspirations for all
  to authenticated
  using (exists (
    select 1 from public.clients c
    where c.id = client_saved_inspirations."clientId"
      and c."authUserId" = auth.uid()::text
  ))
  with check (exists (
    select 1 from public.clients c
    where c.id = client_saved_inspirations."clientId"
      and c."authUserId" = auth.uid()::text
  ));

drop policy if exists client_notifications_own_access on public.client_notifications;
create policy client_notifications_own_access
  on public.client_notifications for all
  to authenticated
  using (exists (
    select 1 from public.clients c
    where c.id = client_notifications."recipientId"
      and c."authUserId" = auth.uid()::text
  ))
  with check (exists (
    select 1 from public.clients c
    where c.id = client_notifications."recipientId"
      and c."authUserId" = auth.uid()::text
  ));

drop policy if exists barber_notifications_authenticated_insert on public.barber_notifications;
create policy barber_notifications_authenticated_insert
  on public.barber_notifications for insert
  to authenticated
  with check (true);

drop policy if exists client_reviews_own_access on public.client_reviews;
create policy client_reviews_own_access
  on public.client_reviews for all
  to authenticated
  using (exists (
    select 1 from public.clients c
    where c.id = client_reviews."clientId"
      and c."authUserId" = auth.uid()::text
  ))
  with check (exists (
    select 1 from public.clients c
    where c.id = client_reviews."clientId"
      and c."authUserId" = auth.uid()::text
  ));

drop policy if exists calendar_reschedule_requests_own_access on public.calendar_reschedule_requests;
create policy calendar_reschedule_requests_own_access
  on public.calendar_reschedule_requests for all
  to authenticated
  using (exists (
    select 1 from public.clients c
    where c.id = calendar_reschedule_requests."clientId"
      and c."authUserId" = auth.uid()::text
  ))
  with check (exists (
    select 1 from public.clients c
    where c.id = calendar_reschedule_requests."clientId"
      and c."authUserId" = auth.uid()::text
  ));

drop policy if exists tattoo_projects_own_access on public.tattoo_projects;
create policy tattoo_projects_own_access
  on public.tattoo_projects for all
  to authenticated
  using (exists (
    select 1 from public.clients c
    where c.id = tattoo_projects."clientId"
      and c."authUserId" = auth.uid()::text
  ))
  with check (exists (
    select 1 from public.clients c
    where c.id = tattoo_projects."clientId"
      and c."authUserId" = auth.uid()::text
  ));

drop policy if exists tattoo_quote_requests_own_access on public.tattoo_quote_requests;
create policy tattoo_quote_requests_own_access
  on public.tattoo_quote_requests for all
  to authenticated
  using (exists (
    select 1 from public.clients c
    where c.id = tattoo_quote_requests."clientId"
      and c."authUserId" = auth.uid()::text
  ))
  with check (exists (
    select 1 from public.clients c
    where c.id = tattoo_quote_requests."clientId"
      and c."authUserId" = auth.uid()::text
  ));

drop policy if exists push_subscriptions_own_access on public.push_subscriptions;
create policy push_subscriptions_own_access
  on public.push_subscriptions for all
  to authenticated
  using (
    "clientId" is null
    or exists (
      select 1 from public.clients c
      where c.id = push_subscriptions."clientId"
        and c."authUserId" = auth.uid()::text
    )
  )
  with check (
    "clientId" is null
    or exists (
      select 1 from public.clients c
      where c.id = push_subscriptions."clientId"
        and c."authUserId" = auth.uid()::text
    )
  );

drop policy if exists calendar_events_own_write on public.calendar_events;
create policy calendar_events_own_write
  on public.calendar_events for all
  to authenticated
  using (exists (
    select 1 from public.clients c
    where c.id = calendar_events."clientId"
      and c."authUserId" = auth.uid()::text
  ))
  with check (exists (
    select 1 from public.clients c
    where c.id = calendar_events."clientId"
      and c."authUserId" = auth.uid()::text
  ));

insert into public.units(id, name, address, city, state, phone, status)
values ('00000000-0000-4000-8000-000000000101', 'Unidade Principal', 'Online', 'Sao Paulo', 'SP', '', 'active')
on conflict (id) do nothing;

insert into public.users(id, email, name, role, status)
values ('00000000-0000-4000-8000-000000000201', 'profissional@velcurriculo.local', 'Profissional', 'BARBER', 'Active')
on conflict (id) do nothing;

insert into public.unit_members(id, "userId", "unitId")
values ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000101')
on conflict (id) do nothing;

insert into public.services(id, name, description, price, duration, active, "bookingMode")
values ('00000000-0000-4000-8000-000000000401', 'Consulta', 'Atendimento inicial', 0, 30, true, 'direct')
on conflict (id) do nothing;

insert into public.work_schedules("userId", "unitId", weekday, "dayOfWeek", "startTime", "endTime", "breakStart", "breakEnd", active)
select '00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000101', d, d, '09:00', '18:00', '12:00', '13:00', true
from generate_series(1, 5) as d
where not exists (
  select 1 from public.work_schedules
  where "userId" = '00000000-0000-4000-8000-000000000201'
    and "unitId" = '00000000-0000-4000-8000-000000000101'
    and coalesce(weekday, "dayOfWeek") = d
);

insert into public.store_settings(key, value) values
  ('theme.primary_color', '#00BF62'),
  ('theme.bg_color', '#111111'),
  ('theme.card_bg_color', '#222222'),
  ('theme.text_color', '#ffffff'),
  ('theme.font_family', 'Inter, sans-serif'),
  ('theme.heading_font', 'Inter, sans-serif'),
  ('theme.btn_radius', '8'),
  ('theme.card_radius', '12'),
  ('navbar.default_tab', 'agendar'),
  ('navbar.active_color', '#00BF62'),
  ('navbar.tab_order', '["agendar","historico","feed","planos","perfil"]'),
  ('navbar.tab_agendar_visible', 'true'),
  ('navbar.tab_historico_visible', 'true'),
  ('navbar.tab_feed_visible', 'true'),
  ('navbar.tab_planos_visible', 'true'),
  ('navbar.tab_perfil_visible', 'true'),
  ('navbar.tab_agendar_label', 'Agendar'),
  ('navbar.tab_historico_label', 'Historico'),
  ('navbar.tab_feed_label', 'Feed'),
  ('navbar.tab_planos_label', 'Projetos'),
  ('navbar.tab_perfil_label', 'Perfil'),
  ('booking.max_advance_days', '30'),
  ('booking.max_open_appointments', '2'),
  ('booking.slot_interval', '30'),
  ('booking.show_prices', 'true'),
  ('booking.show_duration', 'true'),
  ('booking.allow_no_preference', 'true'),
  ('booking.default_start_time', '09:00'),
  ('booking.default_end_time', '18:00'),
  ('booking.default_break_start', '12:00'),
  ('booking.default_break_end', '13:00')
on conflict (key) do update set value = excluded.value, updated_at = now();

create or replace function public.get_or_create_public_client_profile(
  p_email text default null,
  p_name text default null,
  p_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auth_id text := auth.uid()::text;
  v_email text := lower(nullif(coalesce(auth.jwt() ->> 'email', p_email), ''));
  v_name text := coalesce(nullif(trim(p_name), ''), split_part(coalesce(v_email, 'cliente'), '@', 1), 'Cliente');
  v_phone text := coalesce(p_phone, '');
  v_client public.clients%rowtype;
begin
  if v_auth_id is null then
    return jsonb_build_object('success', false, 'message', 'Sessao expirada.');
  end if;

  select * into v_client
  from public.clients
  where "authUserId" = v_auth_id
  order by "updatedAt" desc
  limit 1;

  if found then
    return jsonb_build_object('success', true, 'client', to_jsonb(v_client));
  end if;

  if v_email is not null then
    select * into v_client
    from public.clients
    where lower(email) = v_email
    order by case when "authUserId" is null then 0 else 1 end, "updatedAt" desc
    limit 1;

    if found then
      update public.clients
      set "authUserId" = v_auth_id,
          name = coalesce(nullif(v_client.name, ''), v_name),
          phone = coalesce(nullif(v_client.phone, ''), v_phone),
          status = 'ACTIVE',
          "updatedAt" = now()
      where id = v_client.id
      returning * into v_client;

      return jsonb_build_object('success', true, 'client', to_jsonb(v_client), 'claimed', true);
    end if;
  end if;

  insert into public.clients(name, email, phone, status, "authUserId", "createdAt", "updatedAt")
  values (v_name, coalesce(v_email, ''), v_phone, 'ACTIVE', v_auth_id, now(), now())
  returning * into v_client;

  return jsonb_build_object('success', true, 'client', to_jsonb(v_client), 'created', true);
end;
$$;

create or replace function public.lookup_legacy_client(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_client public.clients%rowtype;
begin
  select * into v_client
  from public.clients
  where regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_digits
    and coalesce("authUserId", '') = ''
  order by "updatedAt" desc
  limit 1;

  if not found then
    return jsonb_build_object('found', false);
  end if;

  return jsonb_build_object(
    'found', true,
    'client', jsonb_build_object('id', v_client.id, 'name', v_client.name, 'email', v_client.email, 'phone', v_client.phone)
  );
end;
$$;

create or replace function public.claim_legacy_client(
  p_client_id text,
  p_email text default null,
  p_name text default null,
  p_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_auth_id text := auth.uid()::text;
  v_client public.clients%rowtype;
begin
  if v_auth_id is null then
    return jsonb_build_object('success', false, 'message', 'Sessao expirada.');
  end if;

  update public.clients
  set "authUserId" = v_auth_id,
      email = coalesce(nullif(lower(p_email), ''), email),
      name = coalesce(nullif(trim(p_name), ''), name),
      phone = coalesce(nullif(trim(p_phone), ''), phone),
      status = 'ACTIVE',
      "updatedAt" = now()
  where id = p_client_id
    and coalesce("authUserId", '') = ''
  returning * into v_client;

  if not found then
    return jsonb_build_object('success', false, 'message', 'Cliente nao encontrado.');
  end if;

  return jsonb_build_object('success', true, 'client', to_jsonb(v_client));
end;
$$;

create or replace function public.create_calendar_booking_atomic(
  p_event jsonb,
  p_date_key text,
  p_no_preference boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.calendar_events%rowtype;
  v_barber_id text := nullif(p_event->>'barberId', '');
  v_barber_name text := p_event->>'barberName';
begin
  if p_event->>'startTime' is null then
    return jsonb_build_object('success', false, 'errorCode', 'INVALID_PAYLOAD', 'message', 'Horario inicial ausente.');
  end if;

  if p_no_preference or v_barber_id is null then
    select id, name into v_barber_id, v_barber_name
    from public.users
    where role = 'BARBER'
    order by "createdAt" asc
    limit 1;
  end if;

  insert into public.calendar_events(
    id, title, "startTime", "endTime", date, "clientName", observation,
    "barberId", "barberName", "technicianId", "technicianName",
    "serviceId", "serviceName", duration, "unitId", "serviceIds",
    "finalPrice", "couponCode", "usedReferralCredit", source, "clientId",
    status, "serviceSlots", "groupId", "feedPostId", "feedSource", "createdAt", "updatedAt"
  )
  values (
    coalesce(nullif(p_event->>'id', ''), gen_random_uuid()::text),
    coalesce(nullif(p_event->>'title', ''), 'Agendamento'),
    p_event->>'startTime',
    coalesce(nullif(p_event->>'endTime', ''), p_event->>'startTime'),
    coalesce(nullif(p_date_key, '')::date, current_date),
    p_event->>'clientName',
    p_event->>'observation',
    v_barber_id,
    v_barber_name,
    coalesce(nullif(p_event->>'technicianId', ''), v_barber_id),
    coalesce(nullif(p_event->>'technicianName', ''), v_barber_name),
    p_event->>'serviceId',
    p_event->>'serviceName',
    coalesce(nullif(p_event->>'duration', '')::integer, 30),
    p_event->>'unitId',
    coalesce(p_event->'serviceIds', '[]'::jsonb),
    nullif(p_event->>'finalPrice', '')::numeric,
    p_event->>'couponCode',
    coalesce((p_event->>'usedReferralCredit')::boolean, false),
    coalesce(nullif(p_event->>'source', ''), 'app'),
    p_event->>'clientId',
    coalesce(nullif(p_event->>'status', ''), 'confirmed'),
    p_event->'serviceSlots',
    p_event->>'groupId',
    nullif(p_event->>'feedPostId', '')::uuid,
    p_event->>'feedSource',
    now(),
    now()
  )
  returning * into v_event;

  return jsonb_build_object(
    'success', true,
    'event', to_jsonb(v_event),
    'booking', to_jsonb(v_event),
    'technicianId', v_barber_id,
    'technicianName', v_barber_name
  );
end;
$$;

create or replace function public.accept_tattoo_quote_and_create_booking(p_quote_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.tattoo_quote_requests
  set status = 'accepted', "updatedAt" = now()
  where id = p_quote_id;

  if not found then
    return jsonb_build_object('success', false, 'message', 'Orcamento nao encontrado.');
  end if;

  return jsonb_build_object('success', true, 'quoteId', p_quote_id);
end;
$$;

create or replace function public.decline_tattoo_quote_request(p_quote_id text, p_decline_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.tattoo_quote_requests
  set status = 'declined',
      "declineReason" = nullif(p_decline_reason, ''),
      "updatedAt" = now()
  where id = p_quote_id;

  if not found then
    return jsonb_build_object('success', false, 'message', 'Orcamento nao encontrado.');
  end if;

  return jsonb_build_object('success', true, 'quoteId', p_quote_id);
end;
$$;

grant execute on function public.get_or_create_public_client_profile(text, text, text) to anon, authenticated;
grant execute on function public.lookup_legacy_client(text) to anon, authenticated;
grant execute on function public.claim_legacy_client(text, text, text, text) to anon, authenticated;
grant execute on function public.create_calendar_booking_atomic(jsonb, text, boolean) to anon, authenticated;
grant execute on function public.accept_tattoo_quote_and_create_booking(text) to anon, authenticated;
grant execute on function public.decline_tattoo_quote_request(text, text) to anon, authenticated;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public)
    values ('store-assets', 'store-assets', true), ('avatars', 'avatars', true), ('quote-reference-assets', 'quote-reference-assets', true)
    on conflict (id) do update set public = excluded.public;
  end if;
end $$;
