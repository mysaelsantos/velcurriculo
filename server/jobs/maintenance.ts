import {createHash,timingSafeEqual} from 'node:crypto';
import {joobleApplyUrl} from './jooble.js';
import {getJobsCatalog} from './catalog.js';
import {refreshJobicyStatuses} from './jobicy.js';
import {getPublicJobs,saveSourceChecks,type SourceCheck,readJobsObject,jobsBucket} from './registry.js';
import {indexingIssues} from './publication.js';
import {processIndexingQueue,GOOGLE_DAILY_LIMIT} from './googleIndexing.js';
import {RequestSecurityError} from '../http/requestSecurity.js';
import {collectCatalogCopies} from './catalogGc.js';

export function maintenanceAuthorized(header:unknown){
  const expected=process.env.CRON_SECRET;
  if(!expected||typeof header!=='string')return false;
  return timingSafeEqual(createHash('sha256').update(header).digest(),createHash('sha256').update('Bearer '+expected).digest());
}
export async function checkSourceLink(url:string,request:typeof fetch=fetch):Promise<boolean|null>{
  if(!joobleApplyUrl(url))return null;
  try{
    const response=await request(url,{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(2_500)});
    if(response.status===404||response.status===410)return false;
    if(response.status>=200&&response.status<400)return true;
    return null;
  }catch{return null;}
}
export async function maintainJobs(){
  const deadline=Date.now()+53_000;
  const path=`jobs/publications/maintenance-locks/${new Date().toISOString().slice(0,10)}.json`;
  const lease=await jobsBucket().upload(path,Buffer.from(JSON.stringify({startedAt:new Date().toISOString()})),{contentType:'application/json',upsert:false});
  if(lease.error){
    if(['409','400'].includes(String((lease.error as {statusCode?:string}).statusCode))&&/exist|duplicate/i.test(lease.error.message))return {skipped:true,reason:'already-started-today'};
    throw new RequestSecurityError(503,'Não foi possível iniciar a atualização das vagas.');
  }
  try{
    const result=await runMaintenance(deadline);
    // Business maintenance has priority. Collection is bounded and affects
    // reconstructible derivatives only; failure must not replay indexing.
    if(Date.now()+20_000<deadline)try{await collectCatalogCopies(jobsBucket());}catch{console.warn('jobs.catalog_gc_unavailable');}
    return result;
  }catch(error){await jobsBucket().remove([path]);throw error;}
}
async function runMaintenance(deadline:number){
  const catalog=await getJobsCatalog();
  const entries=await getPublicJobs(catalog);
  const checks=await readJobsObject<Record<string,SourceCheck>>('jobs/publications/checks-v1.json')||{};
  const jobicy=await refreshJobicyStatuses(entries.map(entry=>entry.job).filter(job=>job.status!=='archived'),checks,deadline-17_000);
  let checked=0,attempted=0,inconclusive=0;
  const lastAttempt=(id:string)=>Date.parse(checks[id]?.lastAttemptAt||checks[id]?.checkedAt||'1970-01-01');
  const candidates=entries.filter(entry=>entry.job.sourceName==='Jooble'&&entry.job.status!=='archived'&&entry.job.applyUrl).sort((a,b)=>lastAttempt(a.job.id)-lastAttempt(b.job.id)).slice(0,80);
  for(let offset=0;offset<candidates.length;offset+=8){
    if(Date.now()+20_000>deadline)break;
    await Promise.all(candidates.slice(offset,offset+8).map(async entry=>{
      const result=await checkSourceLink(entry.job.applyUrl!);
      attempted++;
      const lastAttemptAt=new Date().toISOString();
      if(result!==null){checks[entry.job.id]={checkedAt:lastAttemptAt,unavailable:!result,lastAttemptAt};checked++;}
      else{checks[entry.job.id]={...(checks[entry.job.id]||{checkedAt:'',unavailable:false}),lastAttemptAt};inconclusive++;}
    }));
  }
  await saveSourceChecks(checks);
  const current=await getPublicJobs(catalog);
  const google=await processIndexingQueue(current,GOOGLE_DAILY_LIMIT,deadline);
  return {catalogUpdatedAt:catalog.fetchedAt,known:current.length,open:current.filter(item=>item.state==='open').length,closed:current.filter(item=>item.state==='closed').length,
    eligibleForGoogle:current.filter(item=>!indexingIssues(item.job,item.state).length).length,attempted,checked,inconclusive,jobicy,google};
}
export function requireMaintenance(header:unknown){if(!maintenanceAuthorized(header))throw new RequestSecurityError(403,'Acesso não autorizado.');}
