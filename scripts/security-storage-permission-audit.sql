begin read only;
select jsonb_build_object(
 'currentUser',current_user,'sessionUser',session_user,'superuser',(select rolsuper from pg_roles where rolname=current_user),
 'storageOwnership',(select jsonb_agg(to_jsonb(t)) from (select c.oid::regclass::text as entity,pg_get_userbyid(c.relowner) as owner,pg_has_role(current_user,c.relowner,'USAGE') as owner_inherited,pg_has_role(current_user,c.relowner,'SET') as can_set_owner,c.relacl::text as acl from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='storage' and c.relname in ('objects','buckets','buckets_analytics')) t),
 'apiSchemas',(select jsonb_agg(setting) from pg_db_role_setting s cross join lateral unnest(s.setconfig) setting where setting like 'pgrst.db_schemas=%'),
 'extensions',(select jsonb_agg(to_jsonb(t)) from (select extname,extrelocatable,n.nspname as schema from pg_extension e join pg_namespace n on n.oid=e.extnamespace where extname='pg_net') t)
) as ownership_audit;
commit;
