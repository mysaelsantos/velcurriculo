-- Keep quote acceptance as the source of truth for project creation.
-- This trigger covers authenticated and guest acceptance functions without rewriting both RPCs.

create or replace function public.create_tattoo_project_from_quote_acceptance()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_project_id text;
  v_session_id text;
  v_minutes integer;
  v_hours numeric(8,2);
begin
  if new.status <> 'accepted' then
    return new;
  end if;

  if old.status = 'accepted' then
    return new;
  end if;

  if new."calendarEventId" is null then
    return new;
  end if;

  select id
    into v_project_id
  from public.tattoo_projects
  where "quoteId" = new.id
  limit 1;

  if v_project_id is not null then
    return new;
  end if;

  v_project_id := gen_random_uuid()::text;
  v_session_id := gen_random_uuid()::text;
  v_minutes := coalesce(new."quotedDuration", new."requestedDuration", 0);
  v_hours := round((greatest(v_minutes, 0)::numeric / 60), 2);

  insert into public.tattoo_projects (
    id,
    "clientId",
    "clientName",
    "quoteId",
    title,
    status,
    "unitId",
    "primaryProfessionalId",
    "primaryProfessionalName",
    "approvedAmount",
    "signalAmount",
    "paidAmount",
    "balanceAmount",
    "plannedSessions",
    "completedSessions",
    "remainingSessions",
    "plannedHours",
    "completedHours",
    "remainingHours",
    description,
    notes,
    "acceptedAt",
    "createdAt",
    "updatedAt"
  )
  values (
    v_project_id,
    new."clientId",
    new."clientName",
    new.id,
    coalesce(nullif(new."serviceName", ''), 'Projeto de tatuagem'),
    'approved',
    new."unitId",
    new."barberId",
    new."barberName",
    coalesce(new."quotedPrice", 0),
    0,
    0,
    coalesce(new."quotedPrice", 0),
    1,
    0,
    1,
    v_hours,
    0,
    v_hours,
    new.description,
    nullif(array_to_string(array[
      nullif(new."bodyPlacement", ''),
      case when new."sizeCm" is not null then concat(new."sizeCm", ' cm') end,
      nullif(new."colorMode", ''),
      nullif(new.notes, ''),
      nullif(new."artistMessage", '')
    ], ' | '), ''),
    current_timestamp,
    current_timestamp,
    current_timestamp
  );

  insert into public.tattoo_project_sessions (
    id,
    "projectId",
    "calendarEventId",
    "professionalId",
    "professionalName",
    title,
    status,
    "scheduledDate",
    "startTime",
    "endTime",
    "plannedMinutes",
    "actualMinutes",
    "quotaSessions",
    "quotaHours",
    "createdAt",
    "updatedAt"
  )
  select
    v_session_id,
    v_project_id,
    ce.id,
    ce."barberId",
    ce."barberName",
    'Sessao 1',
    'scheduled',
    ce.date::date,
    ce."startTime",
    ce."endTime",
    coalesce(ce.duration, v_minutes, 0),
    0,
    1,
    case
      when v_hours > 0 then v_hours
      else round((greatest(coalesce(ce.duration, 0), 0)::numeric / 60), 2)
    end,
    current_timestamp,
    current_timestamp
  from public.calendar_events ce
  where ce.id = new."calendarEventId";

  update public.calendar_events
  set "projectId" = v_project_id,
      "projectSessionId" = v_session_id,
      "updatedAt" = current_timestamp
  where id = new."calendarEventId";

  return new;
end;
$$;

drop trigger if exists trg_tattoo_quote_acceptance_project on public.tattoo_quote_requests;

create trigger trg_tattoo_quote_acceptance_project
after update of status, "calendarEventId" on public.tattoo_quote_requests
for each row
execute function public.create_tattoo_project_from_quote_acceptance();
