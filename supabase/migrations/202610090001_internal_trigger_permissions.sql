begin;
-- These functions are infrastructure triggers, never browser RPCs. Revoking
-- direct EXECUTE does not remove triggers or change their normal execution.
do $internal_triggers$
declare item record;
begin
 for item in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.prorettype in ('pg_catalog.trigger'::regtype,'pg_catalog.event_trigger'::regtype) loop
  execute format('revoke execute on function %s from public,anon,authenticated',item.signature);
 end loop;
end $internal_triggers$;
commit;
