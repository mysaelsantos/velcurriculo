-- Tattoo projects replace the final product experience previously modeled as recurring subscriptions.
-- Legacy subscription tables remain in place during the migration period.

create table if not exists public.tattoo_projects (
  id text primary key,
  "clientId" text not null references public.clients(id) on delete cascade,
  "clientName" text,
  "quoteId" text references public.tattoo_quote_requests(id) on delete set null,
  title text not null default 'Projeto de tatuagem',
  status text not null default 'approved' check (status in ('draft', 'quoted', 'approved', 'in_progress', 'paused', 'completed', 'cancelled')),
  "unitId" text,
  "primaryProfessionalId" text,
  "primaryProfessionalName" text,
  "approvedAmount" numeric(12,2) not null default 0,
  "signalAmount" numeric(12,2) not null default 0,
  "paidAmount" numeric(12,2) not null default 0,
  "balanceAmount" numeric(12,2) not null default 0,
  "plannedSessions" numeric(8,2) not null default 0,
  "completedSessions" numeric(8,2) not null default 0,
  "remainingSessions" numeric(8,2) not null default 0,
  "plannedHours" numeric(8,2) not null default 0,
  "completedHours" numeric(8,2) not null default 0,
  "remainingHours" numeric(8,2) not null default 0,
  description text,
  notes text,
  "acceptedAt" timestamptz,
  "completedAt" timestamptz,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.tattoo_project_sessions (
  id text primary key,
  "projectId" text not null references public.tattoo_projects(id) on delete cascade,
  "calendarEventId" text,
  "comandaId" text,
  "professionalId" text,
  "professionalName" text,
  title text,
  status text not null default 'planned' check (status in ('planned', 'scheduled', 'in_service', 'completed', 'cancelled', 'no_show')),
  "scheduledDate" date,
  "startTime" text,
  "endTime" text,
  "plannedMinutes" integer not null default 0,
  "actualMinutes" integer not null default 0,
  "quotaSessions" numeric(8,2) not null default 1,
  "quotaHours" numeric(8,2) not null default 0,
  "completedAt" timestamptz,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.tattoo_project_payments (
  id text primary key,
  "projectId" text not null references public.tattoo_projects(id) on delete cascade,
  "comandaId" text,
  "billingEventId" text,
  "gatewayPaymentId" text,
  amount numeric(12,2) not null default 0,
  method text,
  status text not null default 'pending' check (status in ('pending', 'received', 'refunded', 'cancelled')),
  "receivedAt" timestamptz,
  "fiscalTrigger" text not null default 'manual' check ("fiscalTrigger" in ('single_session_payment', 'multi_session_completion', 'manual')),
  "commissionStatus" text not null default 'pending' check ("commissionStatus" in ('not_applicable', 'pending', 'generated')),
  notes text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists public.tattoo_project_adjustments (
  id text primary key,
  "projectId" text not null references public.tattoo_projects(id) on delete cascade,
  type text not null check (type in ('sessions', 'hours', 'amount', 'note')),
  "deltaSessions" numeric(8,2) not null default 0,
  "deltaHours" numeric(8,2) not null default 0,
  "deltaAmount" numeric(12,2) not null default 0,
  reason text,
  "createdBy" text,
  "createdAt" timestamptz not null default now()
);

alter table public.calendar_events add column if not exists "projectId" text;
alter table public.calendar_events add column if not exists "projectSessionId" text;

alter table public.comandas add column if not exists "projectId" text;
alter table public.comandas add column if not exists "projectSessionId" text;

alter table public.comanda_items add column if not exists "projectId" text;
alter table public.comanda_items add column if not exists "projectSessionId" text;
alter table public.comanda_items add column if not exists "projectQuotaHours" numeric(8,2);

alter table public.commissions add column if not exists "projectId" text;
alter table public.commissions add column if not exists "projectSessionId" text;
alter table public.commissions add column if not exists "projectPaymentId" text;
alter table public.commissions add column if not exists "earnedAt" timestamptz;

alter table public.invoices add column if not exists "projectId" text;

alter table public.tattoo_projects enable row level security;
alter table public.tattoo_project_sessions enable row level security;
alter table public.tattoo_project_payments enable row level security;
alter table public.tattoo_project_adjustments enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'tattoo_projects' and policyname = 'authenticated_manage_tattoo_projects') then
    create policy authenticated_manage_tattoo_projects on public.tattoo_projects for all to authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'tattoo_project_sessions' and policyname = 'authenticated_manage_tattoo_project_sessions') then
    create policy authenticated_manage_tattoo_project_sessions on public.tattoo_project_sessions for all to authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'tattoo_project_payments' and policyname = 'authenticated_manage_tattoo_project_payments') then
    create policy authenticated_manage_tattoo_project_payments on public.tattoo_project_payments for all to authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'tattoo_project_adjustments' and policyname = 'authenticated_manage_tattoo_project_adjustments') then
    create policy authenticated_manage_tattoo_project_adjustments on public.tattoo_project_adjustments for all to authenticated using (true) with check (true);
  end if;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.tattoo_projects;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.tattoo_project_sessions;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.tattoo_project_payments;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.tattoo_project_adjustments;
exception when duplicate_object then null;
end $$;
