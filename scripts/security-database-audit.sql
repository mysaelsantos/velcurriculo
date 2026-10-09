begin read only;
select jsonb_build_object(
 'checkedAt',now(),
 'database',current_database(),
 'databaseVersion',current_setting('server_version'),
 'policies',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from (select schemaname,tablename,policyname,roles,cmd,permissive,qual,with_check from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname) p),
 'grants',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from (select table_schema,table_name,grantee,privilege_type from information_schema.table_privileges where table_schema in ('public','storage') and grantee in ('anon','authenticated','PUBLIC') order by table_schema,table_name,grantee,privilege_type) p),
 'columnGrants',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from (select table_schema,table_name,column_name,grantee,privilege_type from information_schema.column_privileges where table_schema in ('public','storage') and grantee in ('anon','authenticated','PUBLIC') order by table_schema,table_name,column_name,grantee) p),
 'rpcGrants',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from (select p.oid::regprocedure::text as signature,case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee,a.privilege_type from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where n.nspname='public' and (a.grantee=0 or pg_get_userbyid(a.grantee) in ('anon','authenticated')) order by signature,grantee) p),
 'rpcSecurity',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from (select p.oid::regprocedure::text as signature,p.prosecdef as security_definer,p.proconfig as settings from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' order by signature) p),
 'rlsState',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from (select n.nspname as schema,c.relname as name,c.relrowsecurity as enabled,c.relforcerowsecurity as forced from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','storage') and c.relkind='r' order by schema,name) p),
 'columns',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from (select table_schema,table_name,column_name,data_type,is_nullable,column_default from information_schema.columns where table_schema in ('public','storage') order by table_schema,table_name,ordinal_position) p),
 'constraints',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from (select c.conrelid::regclass::text as entity,c.conname as name,c.contype as type,pg_get_constraintdef(c.oid) as definition from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public' order by entity,name) p),
 'defaultPrivileges',(select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) from (select pg_get_userbyid(d.defaclrole) as owner,coalesce(n.nspname,'global') as schema,d.defaclobjtype as object_type,case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee,a.privilege_type from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace cross join lateral aclexplode(d.defaclacl) a order by owner,schema,object_type,grantee) p),
 'publicBuckets',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'public',public)),'[]'::jsonb) from storage.buckets),
 'historyExists',to_regclass('public.security_migration_history') is not null
) as audit;
commit;
