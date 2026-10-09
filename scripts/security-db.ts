import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { loadEnv } from 'vite';
import { secureDatabaseConnection } from '../server/security/databaseConnection.js';
import {buildSecurityMigrationSql,readSecurityMigrations} from './security-migration-plan.js';

Object.assign(process.env, { ...loadEnv('development', process.cwd(), ''), ...process.env });
const apply = process.argv.includes('--apply');
const withoutBackup=process.argv.includes('--without-backup');
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('Configure DATABASE_URL em .env.local. Nenhuma alteração foi aplicada.');
const client = new pg.Client(secureDatabaseConnection(connectionString,process.env.DB_SSL_CA_FILE));
const stamp = new Date().toISOString().replace(/[:.]/g,'-');
// Metadata only, outside the repository. This is not a backup of user data.
const backupDir = path.resolve('..', 'artifacts', 'security-db');
fs.mkdirSync(backupDir, { recursive: true });
async function audit() {
  return {
    policies: (await client.query("select schemaname,tablename,policyname,roles,cmd,permissive,qual,with_check from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname")).rows,
    grants: (await client.query("select table_schema,table_name,grantee,privilege_type from information_schema.table_privileges where table_schema in ('public','storage') and grantee in ('anon','authenticated','PUBLIC') order by table_name,grantee")).rows,
    columnGrants: (await client.query("select table_schema,table_name,column_name,grantee,privilege_type from information_schema.column_privileges where table_schema in ('public','storage') and grantee in ('anon','authenticated','PUBLIC') order by table_name,column_name")).rows,
    rpcGrants: (await client.query("select routine_schema,routine_name,grantee,privilege_type from information_schema.routine_privileges where routine_schema='public' and grantee in ('anon','authenticated','PUBLIC') order by routine_name")).rows,
    rpcSecurity: (await client.query("select p.oid::regprocedure::text as signature,p.prosecdef as security_definer,p.proconfig as settings from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' order by signature")).rows,
    rlsState: (await client.query("select n.nspname as schema,c.relname as name,c.relrowsecurity as enabled,c.relforcerowsecurity as forced from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','storage') and c.relkind='r' order by schema,name")).rows,
    publicBuckets: (await client.query("select id,public from storage.buckets")).rows,
  };
}
try {
  await client.connect();
  const before = await audit();
  fs.writeFileSync(path.join(backupDir, stamp+'-policies-before.json'), JSON.stringify(before,null,2));
  if (apply) {
    if (!withoutBackup&&process.env.SECURITY_DATABASE_BACKUP_CONFIRMED !== 'true') throw new Error('Confirme o backup ou use --without-backup somente quando o usuário dispensá-lo expressamente.');
    if(process.env.SUPABASE_PDF_BUCKET&&process.env.SUPABASE_PDF_BUCKET!=='pdf-renders')throw new Error('Bucket personalizado requer migração específica.');
    const migrations=readSecurityMigrations();
    const backupDecision=withoutBackup?'waived_by_user':'confirmed';
    const plan=buildSecurityMigrationSql(migrations,{rollback:false,backupDecision});
    fs.writeFileSync(path.join(backupDir,stamp+'-plan.json'),JSON.stringify({backupDecision,migrations:migrations.map(({version,checksum})=>({version,checksum}))},null,2));
    // One transaction prevents a later migration/checksum failure from leaving partial changes.
    try{await client.query(plan);}catch(error){await client.query('rollback').catch(()=>undefined);throw error;}
    fs.writeFileSync(path.join(backupDir,stamp+'-policies-after.json'), JSON.stringify(await audit(),null,2));
    console.log('Migrações de segurança aplicadas. Snapshots de políticas armazenados fora do repositório.');
  } else console.log('Auditoria somente leitura concluída. Políticas e privilégios salvos fora do repositório.');
} catch {
  console.error('Auditoria/aplicação não concluída. Verifique conexão, certificado e pré-requisitos; nenhuma credencial foi registrada.');
  process.exitCode=1;
} finally {
  await client.query('select pg_advisory_unlock(610080001)').catch(()=>undefined);
  await client.end().catch(()=>undefined);
}
