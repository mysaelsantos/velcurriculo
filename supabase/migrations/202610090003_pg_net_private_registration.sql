begin;
do $net_preflight$
begin
  -- Disposable test databases need no network extension. Production uses 0.20.0.
  if not exists(select 1 from pg_extension where extname='pg_net') then return; end if;
  if exists(select 1 from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pg_net' and n.nspname='extensions') then return; end if;
  if not exists(select 1 from pg_extension where extname='pg_net' and extversion='0.20.0') then raise exception 'Unexpected pg_net version'; end if;
  if exists(select 1 from cron.job where active and command ~* '(net["[:space:]]*\.["[:space:]]*http_|http_request_queue|_http_response)') then raise exception 'Pause network jobs before maintenance'; end if;
  if exists(select 1 from cron.job_run_details where status='running' and jobid in (select jobid from cron.job where command ~* '(net["[:space:]]*\.["[:space:]]*http_|http_request_queue|_http_response)')) then raise exception 'A network job is still running'; end if;
  lock table net.http_request_queue in access exclusive mode;
  lock table net._http_response in access exclusive mode;
  if exists(select 1 from net.http_request_queue) then raise exception 'Drain pending network requests before maintenance'; end if;
  create temporary table vel_net_response_preserved on commit drop as select * from net._http_response;
  create temporary table vel_net_sequence_preserved on commit drop as select last_value,is_called from net.http_request_queue_id_seq;
  create temporary view vel_net_contract_live as
    select p.proname,pg_get_function_identity_arguments(p.oid) as arguments,format_type(p.prorettype,null) as result,p.provolatile,p.prosecdef,p.proconfig,
      (select jsonb_agg(jsonb_build_array(a.grantee,a.grantor,a.privilege_type,a.is_grantable) order by a.grantee,a.grantor,a.privilege_type,a.is_grantable) from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a) as acl
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='net';
  create temporary table vel_net_contract_preserved on commit drop as select * from vel_net_contract_live;
  create temporary view vel_net_grants_live as
    select c.relname,c.relkind,
      (select jsonb_agg(jsonb_build_array(a.grantee,a.grantor,a.privilege_type,a.is_grantable) order by a.grantee,a.grantor,a.privilege_type,a.is_grantable) from aclexplode(coalesce(c.relacl,acldefault(case when c.relkind='S' then 's'::"char" else 'r'::"char" end,c.relowner))) a) as acl
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='net' and c.relkind in ('r','S');
  create temporary table vel_net_grants_preserved on commit drop as select * from vel_net_grants_live;
  create schema if not exists extensions;
  -- No CASCADE: an unexpected external dependency aborts the whole transaction.
  drop extension pg_net;
  create extension pg_net with schema extensions version '0.20.0';
  if exists(
    (select * from vel_net_contract_preserved except select * from vel_net_contract_live)
    union all
    (select * from vel_net_contract_live except select * from vel_net_contract_preserved)
  ) then raise exception 'pg_net function contracts or grants changed; rolling back'; end if;
  if exists(
    (select * from vel_net_grants_preserved except select * from vel_net_grants_live)
    union all
    (select * from vel_net_grants_live except select * from vel_net_grants_preserved)
  ) then raise exception 'pg_net table/sequence grants changed; rolling back'; end if;
  insert into net._http_response select * from vel_net_response_preserved;
  perform setval('net.http_request_queue_id_seq',last_value,is_called) from vel_net_sequence_preserved;
  if (select count(*) from net._http_response)<>(select count(*) from vel_net_response_preserved) then raise exception 'Network response preservation failed'; end if;
end $net_preflight$;
commit;
