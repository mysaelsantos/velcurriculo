create table if not exists public.calendar_reschedule_requests (
  id text primary key,
  "eventId" text not null references public.calendar_events(id) on delete cascade,
  "groupId" text,
  "clientId" text,
  "clientName" text,
  "professionalId" text,
  "professionalName" text,
  "projectId" text,
  "projectSessionId" text,
  "currentDate" date,
  "currentStartTime" text,
  "currentEndTime" text,
  "requestedDate" date not null,
  "requestedStartTime" text not null,
  "requestedEndTime" text,
  "requestedServiceSlots" jsonb default '[]'::jsonb,
  reason text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  "reviewedBy" text,
  "reviewedByName" text,
  "reviewedAt" timestamptz,
  "reviewNote" text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create index if not exists idx_calendar_reschedule_requests_event
  on public.calendar_reschedule_requests ("eventId");
create index if not exists idx_calendar_reschedule_requests_status_created
  on public.calendar_reschedule_requests (status, "createdAt" desc);
create index if not exists idx_calendar_reschedule_requests_client
  on public.calendar_reschedule_requests ("clientId", status);
create index if not exists idx_calendar_reschedule_requests_professional
  on public.calendar_reschedule_requests ("professionalId", status);

alter table public.calendar_reschedule_requests enable row level security;

drop policy if exists calendar_reschedule_requests_staff_all on public.calendar_reschedule_requests;
drop policy if exists calendar_reschedule_requests_client_select on public.calendar_reschedule_requests;
drop policy if exists calendar_reschedule_requests_client_insert on public.calendar_reschedule_requests;

create policy calendar_reschedule_requests_staff_all
  on public.calendar_reschedule_requests
  for all
  to authenticated
  using (
    exists (
      select 1
      from public.users u
      where u.id = auth.uid()::text
        and upper(u.role::text) in ('ADMIN', 'MANAGER', 'ATTENDANT', 'SALES', 'SALES EXECUTIVE', 'TECHNICIAN', 'BARBER')
    )
  )
  with check (
    exists (
      select 1
      from public.users u
      where u.id = auth.uid()::text
        and upper(u.role::text) in ('ADMIN', 'MANAGER', 'ATTENDANT', 'SALES', 'SALES EXECUTIVE', 'TECHNICIAN', 'BARBER')
    )
  );

create policy calendar_reschedule_requests_client_select
  on public.calendar_reschedule_requests
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.clients c
      where c.id = "clientId"
        and c."authUserId" = auth.uid()::text
    )
  );

create policy calendar_reschedule_requests_client_insert
  on public.calendar_reschedule_requests
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.clients c
      where c.id = "clientId"
        and c."authUserId" = auth.uid()::text
    )
  );

alter table only public.calendar_reschedule_requests replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.calendar_reschedule_requests;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
