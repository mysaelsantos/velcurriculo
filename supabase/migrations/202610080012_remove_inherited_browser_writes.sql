begin;
-- Remote audit found inherited TRUNCATE/TRIGGER/REFERENCES grants even on
-- otherwise private tables. RLS does not guard TRUNCATE. Browser writes to
-- application data now use verified APIs; published and admin reads remain.
do $browser_writes$
declare item record; columns text;
begin
 for item in select n.nspname as schema_name,c.relname as table_name
   from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname in ('public','storage') and c.relkind in ('r','p') loop
   execute format('revoke truncate,references,trigger on %I.%I from public,anon,authenticated',item.schema_name,item.table_name);
   select string_agg(quote_ident(column_name),',') into columns from information_schema.columns
     where table_schema=item.schema_name and table_name=item.table_name;
   if columns is not null then execute format('revoke references(%s) on %I.%I from public,anon,authenticated',columns,item.schema_name,item.table_name); end if;
   if item.schema_name='public' then
     execute format('revoke insert,update,delete on public.%I from public,anon,authenticated',item.table_name);
     if columns is not null then execute format('revoke insert(%1$s),update(%1$s) on public.%2$I from public,anon,authenticated',columns,item.table_name); end if;
   end if;
 end loop;
end $browser_writes$;
-- Do not propagate the inherited broad grants to future app tables/RPCs.
-- Intentionally public objects must receive explicit grants in their migration.
alter default privileges in schema public revoke all on tables from public,anon,authenticated;
-- PostgreSQL's built-in PUBLIC EXECUTE default is global. A schema-only
-- REVOKE cannot subtract it; revoke globally for this migration owner first.
alter default privileges revoke execute on functions from public,anon,authenticated;
alter default privileges in schema public revoke execute on functions from public,anon,authenticated;
commit;
