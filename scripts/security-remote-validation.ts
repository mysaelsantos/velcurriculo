import fs from 'node:fs';
import path from 'node:path';
import {loadEnv} from 'vite';
import {readSecurityMigrations} from './security-migration-plan';

// GET metadata and zero-row queries only. Never print credentials or request provider payments.
const env={...loadEnv('development',process.cwd(),''),...process.env};
const base=env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const publicKey=env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;
if(!base || !publicKey)throw new Error('Configuração pública do Supabase ausente.');
const blockingFindings:string[]=[];
const report:{checkedAt:string;databaseConnectionConfigured:boolean;checks:unknown[];limitations:string[];blockingFindings:string[]}={
 checkedAt:new Date().toISOString(),databaseConnectionConfigured:Boolean(env.DATABASE_URL),checks:[],blockingFindings,
 limitations:['Consultas limit=0 verificam capacidade de consultar colunas, mas não provam visibilidade de linhas nem substituem auditoria SQL de políticas.','Não foram criados usuários, sessões, cobranças ou registros remotos.'],
};
async function get(resource:string,key:string,headers:Record<string,string>={}){
 try {
  const response=await fetch(new URL(resource,base),{headers:{apikey:key,Authorization:`Bearer ${key}`,...headers},signal:AbortSignal.timeout(15_000)});
  const data=await response.json().catch(()=>null);
  return {status:response.status,data};
 }catch{return {status:0,data:null};}
}
for(const [table,column] of [['coupons','pin'],['coupons','pin_hash'],['user_profiles','pin_hash'],['profile_sessions','token_hash'],['transactions','status_secret_hash'],['reviews','email'],['store_settings','key,value']]){
 const result=await get(`/rest/v1/${table}?select=${column}&limit=0`,publicKey);
 report.checks.push({kind:'anonymous-column-capability',table,column,status:result.status,code:result.data?.code || null,
  outcome:result.status===200?'query_accepted_rows_not_inspected':result.data?.code==='42501'?'permission_denied':result.data?.code==='PGRST205'?'relation_not_exposed':result.data?.code==='42703'?'column_missing':'inconclusive'});
 if(table!=='store_settings'&&result.status===200)blockingFindings.push(`Anonymous private-column query accepted: ${table}.${column}`);
 if(result.status===0)blockingFindings.push(`Remote check unavailable: ${table}.${column}`);
}
const service=env.SUPABASE_SERVICE_ROLE_KEY;
if(service){
 const schema=await get('/rest/v1/',service);
 const required=['api_rate_limit_check','check_auth_failures','record_auth_failure','claim_paid_file_cache','claim_pix_request','configure_profile_pin','redeem_coupon_usage','request_affiliate_withdraw','reconcile_resume_payment','provision_paid_resume','save_pin_resume_site','save_auth_resume_site','get_paid_public_resume_site','resolve_verified_profile','is_public_portal_setting','set_portal_saved_job','submit_portal_job_application'];
 report.checks.push({kind:'required-rpc-schema',status:schema.status,rpcs:Object.fromEntries(required.map(name=>[name,Boolean(schema.data?.paths?.['/rpc/'+name])]))});
 if(schema.status!==200)blockingFindings.push('Service-role schema inspection unavailable');
 else for(const name of required)if(!schema.data?.paths?.['/rpc/'+name])blockingFindings.push(`Required RPC not exposed in service-role schema: ${name}`);
 const ledger=await get('/rest/v1/security_migration_history?select=version&order=version',service);
 report.checks.push({kind:'security-migration-ledger',status:ledger.status,code:ledger.data?.code || null,
  versions:Array.isArray(ledger.data)?ledger.data.map(row=>String(row.version)).filter(version=>/^\d{12,}_[-a-zA-Z0-9_]+\.sql$/.test(version)):[]});
 if(ledger.status!==200)blockingFindings.push('Security migration ledger unavailable');
 const bucketId=env.SUPABASE_PDF_BUCKET || 'pdf-renders';
 const bucket=await get('/storage/v1/bucket/'+encodeURIComponent(bucketId),service);
 report.checks.push({kind:'official-file-bucket',status:bucket.status,public:typeof bucket.data?.public==='boolean'?bucket.data.public:null});
 if(bucket.status!==200||bucket.data?.public!==false)blockingFindings.push('Official-file bucket privacy not confirmed');
}else blockingFindings.push('Service-role metadata checks unavailable');
const storageApi=await get('/rest/v1/objects?select=id&limit=0',publicKey,{'Accept-Profile':'storage'});
report.checks.push({kind:'managed-storage-data-api',status:storageApi.status,code:storageApi.data?.code||null,notExposed:storageApi.data?.code==='PGRST106'});
if(storageApi.data?.code!=='PGRST106')blockingFindings.push('Storage Data API exposure could not be excluded');
const argument=(name:string)=>{const index=process.argv.indexOf(name);return index<0?undefined:process.argv[index+1];};
const sqlVerification=argument('--sql-verification'),sqlAudit=argument('--sql-audit');
if(sqlVerification&&sqlAudit){
 try{
  const verification=JSON.parse(fs.readFileSync(sqlVerification,'utf8')).rows?.find((row:any)=>row.verification)?.verification;
  const audit=JSON.parse(fs.readFileSync(sqlAudit,'utf8')).rows?.find((row:any)=>row.audit)?.audit;
  if(!verification?.checks||!Array.isArray(verification.history)||!Array.isArray(audit?.grants)||!Array.isArray(audit?.rpcGrants))throw new Error('Invalid SQL metadata');
  const recent=Date.now()-Date.parse(verification.checkedAt);
  if(!Number.isFinite(recent)||recent<0||recent>3_600_000)throw new Error('Stale verification');
  const migrations=readSecurityMigrations();
  const hashesMatch=migrations.every(item=>verification.history.some((entry:any)=>entry.version===item.version&&entry.checksum===item.checksum));
  if(!hashesMatch)blockingFindings.push('Applied migration checksums do not match this checkout');
  for(const [name,passed] of Object.entries(verification.checks)){
   // Report managed storage grants separately; do not silently mark them fixed.
   if(name==='no_browser_truncate_trigger_references'&&passed===false){
    const remaining=audit.grants.filter((entry:any)=>['TRUNCATE','TRIGGER','REFERENCES'].includes(entry.privilege_type));
    if(!remaining.length||remaining.some((entry:any)=>entry.table_schema!=='storage'))blockingFindings.push('Residual broad privileges outside managed storage');
    report.limitations.push('Managed storage tables retain provider-owned TRUNCATE/TRIGGER/REFERENCES grants; these were not revoked. Storage is not exposed through the Data API; residual internal grants alone do not demonstrate browser access.');
   }else if(passed!==true)blockingFindings.push('Effective SQL permission check failed: '+name);
  }
  report.checks.push({kind:'effective-sql-metadata',checkedAt:verification.checkedAt,policies:audit.policies.length,grants:audit.grants.length,checks:verification.checks,appliedMigrations:verification.history.length,checksumsMatch:hashesMatch});
 }catch{blockingFindings.push('Supplied CLI SQL audit/verification could not be validated');}
}else if(!env.DATABASE_URL)blockingFindings.push('Effective PostgreSQL audit required: provide DATABASE_URL or fresh CLI SQL metadata');
const directory=path.resolve('..','artifacts','security-validation');fs.mkdirSync(directory,{recursive:true});
fs.writeFileSync(path.join(directory,'remote-readonly.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
if(blockingFindings.length){console.error('FAIL remote environment has unresolved publication prerequisites; read-only report saved');process.exitCode=1;}
