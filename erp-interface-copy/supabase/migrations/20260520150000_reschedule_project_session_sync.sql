create or replace function public.reschedule_calendar_booking_atomic(
  p_event_id text,
  p_date_key text,
  p_start_time text,
  p_group_id text default null::text,
  p_service_slots jsonb default null::jsonb
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_lock_unit text;
  v_updated_event public.calendar_events%rowtype;
  v_target record;
  v_duration integer;
  v_end_time text;
  v_service_slots jsonb := public._booking_as_jsonb_array(p_service_slots, 'null'::jsonb);
begin
  select coalesce("unitId"::text, 'all') into v_lock_unit
  from public.calendar_events
  where id = p_event_id
  limit 1;

  perform pg_advisory_xact_lock(hashtext('booking:' || coalesce(v_lock_unit, 'all') || ':' || p_date_key));

  for v_target in
    select *
    from public.calendar_events ce
    where ce.id = p_event_id
       or (p_group_id is not null and ce."groupId" = p_group_id)
  loop
    if nullif(v_target."barberId", '') is null then
      return jsonb_build_object('success', false, 'errorCode', 'NO_BARBER', 'message', 'Agendamento sem barbeiro definido.');
    end if;

    v_duration := coalesce(v_target.duration, public._booking_time_to_minutes(v_target."endTime") - public._booking_time_to_minutes(v_target."startTime"), 30);
    v_end_time := public._booking_minutes_to_time(public._booking_time_to_minutes(p_start_time) + v_duration);

    if not public._booking_barber_available(
      v_target."barberId"::text,
      p_date_key,
      p_start_time,
      v_end_time,
      v_target."unitId"::text,
      v_target.id,
      p_group_id
    ) then
      return jsonb_build_object('success', false, 'errorCode', 'UNAVAILABLE', 'message', 'Novo horario indisponivel.');
    end if;
  end loop;

  if not found then
    return jsonb_build_object('success', false, 'errorCode', 'NOT_FOUND', 'message', 'Agendamento nao encontrado.');
  end if;

  for v_target in
    select *
    from public.calendar_events ce
    where ce.id = p_event_id
       or (p_group_id is not null and ce."groupId" = p_group_id)
  loop
    v_duration := coalesce(v_target.duration, public._booking_time_to_minutes(v_target."endTime") - public._booking_time_to_minutes(v_target."startTime"), 30);
    v_end_time := public._booking_minutes_to_time(public._booking_time_to_minutes(p_start_time) + v_duration);

    update public.calendar_events
    set date = p_date_key::date::timestamp,
        "startTime" = p_start_time,
        "endTime" = v_end_time,
        "serviceSlots" = case
          when id = p_event_id and v_service_slots is not null and v_service_slots <> 'null'::jsonb then v_service_slots
          else "serviceSlots"
        end,
        "originalStartTime" = v_target."startTime",
        "originalEndTime" = v_target."endTime",
        "lastModifiedBy" = 'client',
        "lastModifiedByName" = 'Cliente',
        "updatedAt" = now()
    where id = v_target.id
    returning * into v_updated_event;

    update public.tattoo_project_sessions
    set "scheduledDate" = p_date_key::date,
        "startTime" = p_start_time,
        "endTime" = v_end_time,
        "updatedAt" = now()
    where id = v_target."projectSessionId";
  end loop;

  select *
  into v_updated_event
  from public.calendar_events
  where id = p_event_id
  limit 1;

  return jsonb_build_object('success', true, 'event', to_jsonb(v_updated_event));
exception when others then
  return jsonb_build_object('success', false, 'errorCode', sqlstate, 'message', sqlerrm);
end;
$$;
