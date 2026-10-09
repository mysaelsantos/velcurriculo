import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

export const SECURITY_MIGRATIONS=[
 '202610050001_api_rate_limits.sql','202610080001_security_hardening.sql','202610080002_payment_reconciliation.sql',
 '202610080003_permission_guards.sql','202610080004_profile_capabilities.sql','202610080005_site_entitlements.sql',
 '202610080006_verified_profile_binding.sql','202610080007_public_settings_catalog.sql','202610080008_legacy_financial_guards.sql',
 '202610080009_verified_admin_identity.sql','202610080010_portal_job_actions.sql','202610080011_retire_erp_browser_access.sql',
 '202610080012_remove_inherited_browser_writes.sql',
 '202610090001_internal_trigger_permissions.sql',
 '202610090002_private_admin_helper.sql',
 '202610090003_pg_net_private_registration.sql',
 '202610090004_coupon_resume_identity.sql',
 '202610090005_coupon_identity_review.sql',
] as const;
export type SecurityMigration={version:string;checksum:string;sql:string};
export function readSecurityMigrations(directory=path.join('supabase','migrations')):SecurityMigration[] {
 return SECURITY_MIGRATIONS.map(version=>{const sql=fs.readFileSync(path.join(directory,version),'utf8');return {version,sql,checksum:createHash('sha256').update(sql).digest('hex')};});
}
const literal=(value:string)=>"'"+value.replace(/'/g,"''")+"'";

/** One transaction/lock for the whole reviewed plan, including its checksums.
 * Used through PostgreSQL or CLI Management API; it needs no persistent session.
 */
export function buildSecurityMigrationSql(migrations:SecurityMigration[],options:{rollback:boolean;backupDecision:'confirmed'|'waived_by_user'}) {
 const checks=migrations.map(item=>`if exists(select 1 from public.security_migration_history where version=${literal(item.version)} and checksum<>${literal(item.checksum)}) then raise exception 'Applied migration checksum mismatch' using errcode='22023'; end if;`).join('\n');
 const steps=migrations.map((item,index)=>{
  const sql=item.sql.replace(/^\s*begin;/i,'').replace(/\s*commit;\s*$/i,'');
  const tag=`$vel_migration_step_${index}$`;
  if(sql.includes(tag))throw new Error('Unexpected migration delimiter.');
  return `do ${tag} begin
   if not exists(select 1 from public.security_migration_history where version=${literal(item.version)}) then
     execute ${literal(sql)};
     insert into public.security_migration_history(version,checksum,backup_decision) values(${literal(item.version)},${literal(item.checksum)},${literal(options.backupDecision)});
   end if;
  end ${tag};`;
 }).join('\n');
 return `begin;
set local lock_timeout='8s';
set local statement_timeout='60s';
set local standard_conforming_strings=on;
select pg_advisory_xact_lock(610080001);
create table if not exists public.security_migration_history(version text primary key,checksum text not null,applied_at timestamptz not null default now(),backup_decision text not null default 'not_recorded');
alter table public.security_migration_history add column if not exists backup_decision text not null default 'not_recorded';
alter table public.security_migration_history enable row level security;
revoke all on public.security_migration_history from public,anon,authenticated;
revoke select(version,checksum,applied_at,backup_decision),insert(version,checksum,applied_at,backup_decision),update(version,checksum,applied_at,backup_decision),references(version,checksum,applied_at,backup_decision) on public.security_migration_history from public,anon,authenticated;
grant all on public.security_migration_history to service_role;
do $vel_migration_checks$ begin ${checks} end $vel_migration_checks$;
${steps}
select version,checksum,applied_at,backup_decision from public.security_migration_history order by version;
notify pgrst,'reload schema';
${options.rollback?'rollback':'commit'};\n`;
}
