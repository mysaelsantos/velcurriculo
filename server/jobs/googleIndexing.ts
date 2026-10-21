import {createHash,createSign} from 'node:crypto';
import {indexingIssues,jobPosting,jobUrl,JOBS_ORIGIN,JOB_ID} from './publication.js';
import {readJobsObject,writeJobsObject,jobsBucket,type PublicJob} from './registry.js';
import {acquireJobsWorker} from './workerLease.js';
import {priorityJob,placeKey} from './priorityLocations.js';

export type NotificationType='URL_UPDATED'|'URL_DELETED';
export type IndexingTask={url:string;type:NotificationType;revision:string;attempts:number;firstQueuedAt?:string;lastAttemptAt?:string;retryAt?:string};
type Task=IndexingTask;
type IndexState={version:1;published:Record<string,{url:string;revision:string}>;pending:Record<string,Task>;daily?:{date:string;attempted:number}};
const PATH='jobs/publications/google-indexing-v1.json';
const LOCK='jobs/publications/google-indexing-worker.json';
export const GOOGLE_DAILY_LIMIT=200;
export function googleQuotaDay(now=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);}
export function googleIndexingConfigured(){return !!process.env.GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON;}
export function validIndexingUrl(value:string){
  try{const url=new URL(value);return url.origin===JOBS_ORIGIN&&!url.username&&!url.password&&!url.search&&!url.hash&&JOB_ID.test(url.pathname.split('/')[2]||'')&&/^\/vagas\/[^/]+\/[^/]+$/.test(url.pathname);}catch{return false;}
}
const accessTokens=new Map<string,{value:string;until:number}>();
export async function serviceAccountAccessToken(kind:'indexing'|'searchConsole'|'searchConsoleManage',request:typeof fetch=fetch){
  const accessToken=accessTokens.get(kind);if(accessToken&&Date.now()<accessToken.until)return accessToken.value;
  let account:{client_email?:string;private_key?:string};
  try{account=JSON.parse(process.env.GOOGLE_INDEXING_SERVICE_ACCOUNT_JSON||'');}catch{throw new Error('Google Indexing não configurado.');}
  if(!account.client_email?.endsWith('.gserviceaccount.com')||!account.private_key?.includes('PRIVATE KEY'))throw new Error('Credencial de serviço inválida.');
  const issued=Math.floor(Date.now()/1000),encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const scope=kind==='indexing'?'https://www.googleapis.com/auth/indexing':kind==='searchConsoleManage'?'https://www.googleapis.com/auth/webmasters':'https://www.googleapis.com/auth/webmasters.readonly';
  const unsigned=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:account.client_email,scope,aud:'https://oauth2.googleapis.com/token',iat:issued,exp:issued+3600});
  const signer=createSign('RSA-SHA256');signer.update(unsigned);signer.end();
  const assertion=unsigned+'.'+signer.sign(account.private_key,'base64url');
  const response=await request('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8_000),headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
  const value=await response.json();
  if(!response.ok||typeof value.access_token!=='string')throw new Error('Google não autorizou a conta de serviço.');
  accessTokens.set(kind,{value:value.access_token,until:Date.now()+Math.min(Number(value.expires_in)||3600,3600)*1000-60_000});
  return value.access_token as string;
}
export async function indexingAccessToken(request:typeof fetch=fetch){return serviceAccountAccessToken('indexing',request);}
export async function notifyGoogle(url:string,type:NotificationType,request:typeof fetch=fetch){
  if(!validIndexingUrl(url))throw new Error('Somente URLs de vagas do VelCurrículo podem ser enviadas.');
  const token=await indexingAccessToken(request);
  const response=await request('https://indexing.googleapis.com/v3/urlNotifications:publish',{method:'POST',redirect:'error',signal:AbortSignal.timeout(6_000),headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({url,type})});
  if(!response.ok){const value=response.headers.get('retry-after')||'',seconds=Number(value),until=value&&Number.isFinite(seconds)?Date.now()+seconds*1000:Date.parse(value);
    throw Object.assign(new Error('Google recusou a notificação (HTTP '+response.status+').'),{retryAt:new Date(Math.max(Date.now()+300_000,Number.isFinite(until)?until:Date.now()+([400,401,403].includes(response.status)?86400_000:3600_000))).toISOString()});}
}
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
export function reconcileIndexing(previous:IndexState,entries:PublicJob[],now=new Date()):IndexState{
  const state:IndexState={version:1,published:{...previous.published},pending:{...previous.pending},...(previous.daily?{daily:{...previous.daily}}:{})};
  const desired=new Map(entries.filter(entry=>!indexingIssues(entry.job,entry.state,now).length).map(entry=>{
    const posting=jobPosting(entry.job,entry.state,now)!;
    return [entry.job.id,{url:jobUrl(entry.job),revision:hash(JSON.stringify(posting))}] as const;
  }));
  const desiredUrls=new Set([...desired.values()].map(item=>item.url));
  for(const [id,task] of Object.entries(state.pending)){
    if(task.type==='URL_DELETED'&&desiredUrls.has(task.url)){
      const entry=[...desired].find(([,item])=>item.url===task.url);
      if(entry)delete state.published[entry[0]];
    }
    if((task.type==='URL_UPDATED'&&!desiredUrls.has(task.url))||(task.type==='URL_DELETED'&&desiredUrls.has(task.url)))delete state.pending[id];
  }
  for(const [id,item] of desired){
    if(state.published[id]?.revision!==item.revision){const key=hash(item.url+':URL_UPDATED');state.pending[key]={...state.pending[key],url:item.url,type:'URL_UPDATED',revision:item.revision,attempts:state.pending[key]?.attempts||0,firstQueuedAt:state.pending[key]?.firstQueuedAt||now.toISOString()};}
  }
  for(const [id,item] of Object.entries(state.published)){
    if(desired.get(id)?.url===item.url)continue;
    // A closed/stale page is noindex or gone. It is safe to request removal.
    const key=hash(item.url+':URL_DELETED');state.pending[key]={...state.pending[key],url:item.url,type:'URL_DELETED',revision:item.revision,attempts:state.pending[key]?.attempts||0,firstQueuedAt:state.pending[key]?.firstQueuedAt||now.toISOString()};
  }
  return state;
}
/** Removals first, then 25% priority cities, 50% recent changes, 25% oldest backlog.
 * Empty lanes lend their slots. City/source round robin prevents a large feed
 * from taking every slot, and failed requests retain their place with backoff. */
export function selectIndexingTasks(pending:Record<string,Task>,entries:PublicJob[],max:number,now=Date.now()){
 const byId=new Map(entries.map(e=>[e.job.id,e])),entry=(t:Task)=>byId.get(new URL(t.url).pathname.split('/')[2]);
 const time=(v?:string)=>Number.isFinite(Date.parse(v||''))?Date.parse(v!):0;
 const ready=Object.entries(pending).filter(([,t])=>validIndexingUrl(t.url)&&(!t.retryAt||time(t.retryAt)<=now)&&(!t.lastAttemptAt||time(t.lastAttemptAt)+Math.min(6*3600_000,300_000*2**Math.min(t.attempts,6))<=now));
 const age=(a:[string,Task],b:[string,Task])=>time(a[1].firstQueuedAt||entry(a[1])?.firstSeenAt)-time(b[1].firstQueuedAt||entry(b[1])?.firstSeenAt)||a[0].localeCompare(b[0]);
 const deleted=ready.filter(([,t])=>t.type==='URL_DELETED').sort(age),updates=ready.filter(([,t])=>t.type==='URL_UPDATED');
 const fair=(values:[string,Task][])=>{const groups=new Map<string,[string,Task][]>();for(const item of values){const j=entry(item[1])?.job,key=(j?.sourceName||'')+':'+placeKey(j?.locationDetails?.addressLocality||j?.location||'Remoto');const group=groups.get(key)||[];group.push(item);groups.set(key,group);}const result:[string,Task][]=[];while(groups.size)for(const [key,group] of groups){result.push(group.shift()!);if(!group.length)groups.delete(key);}return result;};
 const lanes=[fair(updates.filter(([,t])=>{const e=entry(t);return e&&priorityJob(e.job);}).sort(age)),fair([...updates].sort((a,b)=>time(entry(b[1])?.contentUpdatedAt||entry(b[1])?.firstSeenAt)-time(entry(a[1])?.contentUpdatedAt||entry(a[1])?.firstSeenAt)||age(a,b))),[...updates].sort(age)];
 const result=deleted.slice(0,max),used=new Set(result.map(([key])=>key)),schedule=[0,1,1,2];let cursor=0;
 while(result.length<max){let chosen:[string,Task]|undefined;for(let step=0;step<4&&!chosen;step++){const lane=lanes[schedule[cursor++%4]];while(lane.length&&used.has(lane[0][0]))lane.shift();chosen=lane.shift();}if(!chosen)break;result.push(chosen);used.add(chosen[0]);}
 return result;
}
export async function processIndexingQueue(entries:PublicJob[],max=GOOGLE_DAILY_LIMIT,deadline=Date.now()+45_000){
  const lease=await acquireJobsWorker(LOCK);
  if(!lease)return {configured:googleIndexingConfigured(),notified:0,failed:0,pending:null,skipped:'worker-busy'};
  try{return await runQueue(entries,max,deadline);}finally{
    await lease.release();
  }
}
async function runQueue(entries:PublicJob[],max:number,deadline:number){
  const previous=await readJobsObject<IndexState>(PATH)||{version:1,published:{},pending:{}};
  const state=reconcileIndexing(previous,entries);
  const date=googleQuotaDay();
  // The old ledger has no timestamps. On its one-time migration, conservatively
  // reserve all its accepted requests against today's budget, rather than resend.
  state.daily=previous.daily?.date===date?{...previous.daily}:{date,attempted:previous.daily?0:Math.min(GOOGLE_DAILY_LIMIT,Object.keys(previous.published).length)};
  let notified=0,failed=0;
  const tasks=selectIndexingTasks(state.pending,entries,Math.max(0,Math.min(GOOGLE_DAILY_LIMIT,GOOGLE_DAILY_LIMIT-state.daily.attempted,Math.floor(max))));
  if(googleIndexingConfigured()&&tasks.length&&Date.now()+16_000<=deadline)await indexingAccessToken();
  if(googleIndexingConfigured())for(let offset=0;offset<tasks.length;offset+=4){
    if(Date.now()+16_000>deadline)break;
    const remaining=GOOGLE_DAILY_LIMIT-state.daily.attempted;if(remaining<=0)break;
    const batch=tasks.slice(offset,offset+Math.min(4,remaining));
    // Persist reservations before external requests. A crash can waste a few
    // slots but cannot silently exceed the configured daily project quota.
    state.daily.attempted+=batch.length;await writeJobsObject(PATH,state);
    await Promise.all(batch.map(async([key,task])=>{
      try{
        await notifyGoogle(task.url,task.type);
        const id=new URL(task.url).pathname.split('/')[2];
        if(task.type==='URL_UPDATED')state.published[id]={url:task.url,revision:task.revision};
        else if(state.published[id]?.url===task.url)delete state.published[id];
        delete state.pending[key];notified++;
      }catch(error){task.attempts++;task.lastAttemptAt=new Date().toISOString();task.retryAt=(error as {retryAt?:string}).retryAt;failed++;}
    }));
    await writeJobsObject(PATH,state);
  }
  await writeJobsObject(PATH,state);
  return {configured:googleIndexingConfigured(),notified,failed,pending:Object.keys(state.pending).length,daily:{...state.daily,limit:GOOGLE_DAILY_LIMIT}};
}
