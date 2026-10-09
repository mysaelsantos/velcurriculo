begin read only;
select jsonb_build_object(
 'checkedAt',now(),
 'checks',jsonb_build_object(
  'admin_helper_not_public_rpc',to_regprocedure('public.is_admin_user()') is null and to_regprocedure('vel_private.is_admin_user()') is not null,
  'network_extension_registration_private',exists(select 1 from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pg_net' and n.nspname='extensions'),
  'no_browser_truncate_trigger_references',not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join (values('anon'),('authenticated')) r(name) where n.nspname in ('public','storage') and c.relkind in ('r','p') and (has_table_privilege(r.name,c.oid,'TRUNCATE') or has_table_privilege(r.name,c.oid,'TRIGGER') or has_table_privilege(r.name,c.oid,'REFERENCES'))),
  'no_application_truncate_trigger_references',not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join (values('anon'),('authenticated')) r(name) where n.nspname='public' and c.relkind in ('r','p') and (has_table_privilege(r.name,c.oid,'TRUNCATE') or has_table_privilege(r.name,c.oid,'TRIGGER') or has_table_privilege(r.name,c.oid,'REFERENCES'))),
  'internal_triggers_not_browser_callable',not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join (values('anon'),('authenticated')) r(name) where n.nspname='public' and p.prorettype in ('pg_catalog.trigger'::regtype,'pg_catalog.event_trigger'::regtype) and has_function_privilege(r.name,p.oid,'EXECUTE')),
  'no_direct_application_writes',not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join (values('anon'),('authenticated')) r(name) where n.nspname='public' and c.relkind in ('r','p') and (has_table_privilege(r.name,c.oid,'INSERT') or has_table_privilege(r.name,c.oid,'UPDATE') or has_table_privilege(r.name,c.oid,'DELETE') or has_any_column_privilege(r.name,c.oid,'INSERT') or has_any_column_privilege(r.name,c.oid,'UPDATE') or has_any_column_privilege(r.name,c.oid,'REFERENCES'))),
  'private_coupon_credentials',not has_any_column_privilege('anon','public.coupons','SELECT') and not has_any_column_privilege('authenticated','public.coupons','SELECT'),
  'private_migration_history',not has_any_column_privilege('anon','public.security_migration_history','SELECT') and not has_any_column_privilege('authenticated','public.security_migration_history','SELECT'),
  'official_file_bucket_private',exists(select 1 from storage.buckets where id='pdf-renders' and public=false),
  'published_job_reads_preserved',has_table_privilege('anon','public.job_posts','SELECT') and exists(select 1 from pg_policies where schemaname='public' and tablename='job_posts' and cmd='SELECT'),
  'server_profile_writes_preserved',has_table_privilege('service_role','public.user_profiles','UPDATE') and has_table_privilege('service_role','public.transactions','UPDATE'),
  'current_owner_future_table_default_private',not exists(select 1 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a where d.defaclrole=(select oid from pg_roles where rolname=current_user) and d.defaclnamespace in (0,'public'::regnamespace::oid) and d.defaclobjtype='r' and (a.grantee=0 or pg_get_userbyid(a.grantee) in ('anon','authenticated'))),
  'current_owner_future_rpc_default_private',exists(select 1 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a where d.defaclrole=(select oid from pg_roles where rolname=current_user) and d.defaclnamespace=0 and d.defaclobjtype='f') and not exists(select 1 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a where d.defaclrole=(select oid from pg_roles where rolname=current_user) and d.defaclnamespace=0 and d.defaclobjtype='f' and a.privilege_type='EXECUTE' and (a.grantee=0 or pg_get_userbyid(a.grantee) in ('anon','authenticated')))
 ),
 'history',(select jsonb_agg(jsonb_build_object('version',version,'checksum',checksum,'appliedAt',applied_at,'backupDecision',backup_decision) order by version) from public.security_migration_history)
) as verification;
commit;
