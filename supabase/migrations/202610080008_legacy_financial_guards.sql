begin;

-- Row ownership alone does not authorize a customer to grant credits or approve payment.
-- Keep ordinary profile creation/editing, but reserve financial fields for the server.
create or replace function public.guard_client_financial_fields()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  field text;
  incoming jsonb := to_jsonb(new);
  previous jsonb;
  defaults constant jsonb := '{"monthlyValue":0,"setupValue":0,"totalValue":0,"monthsActive":0,"referralCredits":0,"referralsMade":0,"totalVisits":0,"redeemedGoals":[],"asaasCustomerId":null,"createdById":null,"salesExecutiveId":null,"status":"ACTIVE"}';
begin
  -- These are PostgreSQL roles, never user-editable JWT metadata.
  if current_user not in ('anon','authenticated') then return new; end if;
  if tg_op='UPDATE' then previous := to_jsonb(old); end if;
  for field in select jsonb_object_keys(defaults) loop
    if incoming ? field and (
      (tg_op='INSERT' and (incoming->field) is distinct from (defaults->field)) or
      (tg_op='UPDATE' and (incoming->field) is distinct from (previous->field))
    ) then
      raise exception 'Server-managed client field' using errcode='42501';
    end if;
  end loop;
  if tg_op='UPDATE' and (
    incoming->'id' is distinct from previous->'id' or
    incoming->'authUserId' is distinct from previous->'authUserId'
  ) then
    raise exception 'Client identity is immutable' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_client_financial_fields() from public,anon,authenticated;

do $guards$
declare columns text;
begin
  if to_regclass('public.clients') is not null then
    drop trigger if exists client_financial_fields_guard on public.clients;
    create trigger client_financial_fields_guard before insert or update on public.clients
      for each row execute function public.guard_client_financial_fields();
  end if;
  if to_regclass('public.subscriptions') is not null then
    select string_agg(quote_ident(column_name),',') into columns
      from information_schema.columns where table_schema='public' and table_name='subscriptions';
    revoke insert,update,delete,truncate,references,trigger on public.subscriptions from public,anon,authenticated;
    execute format('revoke insert(%1$s),update(%1$s),references(%1$s) on public.subscriptions from public,anon,authenticated',columns);
    grant select on public.subscriptions to authenticated;
    grant all on public.subscriptions to service_role;
  end if;
end $guards$;
commit;
