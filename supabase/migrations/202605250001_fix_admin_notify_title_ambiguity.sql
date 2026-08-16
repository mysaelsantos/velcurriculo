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
