import type {JobPost} from '../../types.js';
import {randomUUID,createHash} from 'node:crypto';
import {getSupabaseServerClient} from '../supabase/serverClient.js';
import {RequestSecurityError} from '../http/requestSecurity.js';
import {availability,JOB_ID,type JobAvailability} from './publication.js';

export type JobEntry={job:JobPost;firstSeenAt:string;lastSeenAt:string;contentRevision?:string;contentUpdatedAt?:string};
export type JobOverride={jobId:string;reviewedAt:string;reviewerId:string;evidenceUrl:string;fields:Partial<JobPost>;closed:boolean};
export type SourceCheck={checkedAt:string;unavailable:boolean;lastAttemptAt?:string;sourceState?:'active'|'closed'|'unknown'};
export type PublicationCatalog={fetchedAt:string;jobs:JobPost[];provider?:string};
type Registry={version:1;entries:Record<string,JobEntry>};
const ROOT='jobs/publications';
const immutableObjects=new Map<string,{data:unknown;bytes:number}>(),immutablePending=new Map<string,Promise<unknown>>();
export async function readImmutableJobsObject<T>(path:string):Promise<T|null>{
  if(!/^jobs\/(?:empregando-br\/snapshots\/[a-f0-9]{64}\/[a-f0-9]|free-remote\/details\/[a-f0-9]{64})\.json$/.test(path))throw new Error('Referência imutável inválida.');
  const hit=immutableObjects.get(path);if(hit){immutableObjects.delete(path);immutableObjects.set(path,hit);return hit.data as T;}
  if(immutablePending.has(path))return immutablePending.get(path)! as Promise<T|null>;
  const task=(async()=>{const data=await readJobsObject<T>(path);if(data){const bytes=Buffer.byteLength(JSON.stringify(data));if(bytes<=8_000_000){immutableObjects.set(path,{data,bytes});while(immutableObjects.size>24||[...immutableObjects.values()].reduce((sum,item)=>sum+item.bytes,0)>24_000_000)immutableObjects.delete(immutableObjects.keys().next().value!);}}return data;})();
  immutablePending.set(path,task);try{return await task;}finally{immutablePending.delete(path);}
}
export function jobContentRevision(job:JobPost){
  const {fetchedAt:_,createdAt:__,updatedAt:___,publicUrl:____,sourceSnapshot,descriptionHash,descriptionNeedsLoading:_____,description,...content}=job;
  const textRevision=descriptionHash||(description?createHash('sha256').update(description).digest('hex'):sourceSnapshot||null);
  return createHash('sha256').update(JSON.stringify({...content,textRevision})).digest('hex');
}
export function rememberedJob(job:JobPost,previous:JobEntry|undefined,observedAt:string):JobEntry{
  const contentRevision=jobContentRevision(job),unchanged=previous&&(previous.contentRevision||jobContentRevision(previous.job))===contentRevision;
  return {job,firstSeenAt:previous?.firstSeenAt||observedAt,lastSeenAt:observedAt,contentRevision,
    contentUpdatedAt:unchanged?previous.contentUpdatedAt||previous.job.updatedAt||previous.firstSeenAt:observedAt};
}
export function jobsBucket(){return getSupabaseServerClient().storage.from(process.env.SUPABASE_PDF_BUCKET||'pdf-renders');}
export async function readJobsObject<T>(path:string):Promise<T|null>{
  // These objects contain mutable publication and delivery state. A CDN copy
  // can otherwise hide a successful write and cause duplicate Google sends.
  const result=await jobsBucket().download(path,{cacheNonce:randomUUID()},{cache:'no-store'});
  if(result.error){
    if(['404','400'].includes(String((result.error as {statusCode?:string}).statusCode))&&/not.found|does.not.exist/i.test(result.error.message))return null;
    throw new RequestSecurityError(503,'Não foi possível carregar as vagas agora.');
  }
  try{return JSON.parse(await result.data.text()) as T;}catch{throw new RequestSecurityError(503,'Não foi possível ler o catálogo de vagas.');}
}
export async function writeJobsObject(path:string,value:unknown){
  const result=await jobsBucket().upload(path,Buffer.from(JSON.stringify(value)),{contentType:'application/json',cacheControl:'0',upsert:true});
  if(result.error)throw new RequestSecurityError(503,'Não foi possível guardar a atualização das vagas.');
  immutableObjects.delete(path);
  clearPublicationCache();
}
export async function rememberCatalog(catalog:PublicationCatalog){
  if(catalog.provider==='Empregando Brasil'){
    for(let offset=0;offset<16;offset+=4)await Promise.all(Array.from({length:4},async(_,index)=>{
      const prefix=(offset+index).toString(16),path=`${ROOT}/registry-empregando-${prefix}-v1.json`;
      const previous=await readJobsObject<Registry>(path),entries=previous?.version===1?{...previous.entries}:{};
      for(const job of catalog.jobs)if(job.id[0]===prefix)entries[job.id]=rememberedJob(job,entries[job.id],job.fetchedAt||catalog.fetchedAt);
      await writeJobsObject(path,{version:1,entries});
    }));
    return;
  }
  const path=`${ROOT}/${catalog.provider==='Jobicy'?'registry-jobicy-v1.json':catalog.provider==='We Work Remotely'?'registry-wwr-v1.json':'registry-v1.json'}`;
  const previous=await readJobsObject<Registry>(path);
  const entries=previous?.version===1?{...previous.entries}:{};
  for(const job of catalog.jobs)entries[job.id]=rememberedJob(job,entries[job.id],job.fetchedAt||catalog.fetchedAt);
  await writeJobsObject(path,{version:1,entries});
}
export type PublicJob={job:JobPost;state:JobAvailability;firstSeenAt:string;lastSeenAt:string;contentUpdatedAt?:string;sourceCheck?:SourceCheck};
type PublicationRecords={until:number;entries:JobEntry[];overrides:Map<string,JobOverride>;checks:Record<string,SourceCheck>};
let cached:PublicationRecords|null=null,recordsPending:Promise<PublicationRecords>|null=null,recordsGeneration=0;
export function clearPublicationCache(){cached=null;recordsPending=null;recordsGeneration++;}
async function records(){
  if(cached&&Date.now()<cached.until)return cached;
  if(recordsPending)return recordsPending;
  const task=loadRecords(recordsGeneration);recordsPending=task;
  try{return await task;}finally{if(recordsPending===task)recordsPending=null;}
}
async function loadRecords(generation:number):Promise<PublicationRecords>{
  const [registry,jobicyRegistry,wwrRegistry,checks,empregando,freeRemote,employers]=await Promise.all([
    readJobsObject<Registry>(`${ROOT}/registry-v1.json`),readJobsObject<Registry>(`${ROOT}/registry-jobicy-v1.json`),
    readJobsObject<Registry>(`${ROOT}/registry-wwr-v1.json`),
    readJobsObject<Record<string,SourceCheck>>(`${ROOT}/checks-v1.json`),
    Promise.all(Array.from({length:16},(_,index)=>readJobsObject<Registry>(`${ROOT}/registry-empregando-${index.toString(16)}-v1.json`))),
    import('./freeRemote.js').then(module=>module.getFreeRemoteCatalog()).catch(()=>null),
    import('./employers.js').then(module=>module.readEmployerRegistry()),
  ]);
  const overrides=new Map<string,JobOverride>();
  const names:{name:string}[]=[];
  for(let offset=0;;offset+=1000){
    const files=await jobsBucket().list(`${ROOT}/overrides`,{limit:1000,offset,sortBy:{column:'name',order:'asc'}});
    if(files.error)throw new RequestSecurityError(503,'Não foi possível carregar as publicações.');
    names.push(...(files.data||[]).filter(file=>JOB_ID.test(file.name.replace(/\.json$/,''))&&file.name.endsWith('.json')));
    if((files.data||[]).length<1000)break;
  }
  for(let offset=0;offset<names.length;offset+=8){
    const batch=await Promise.all(names.slice(offset,offset+8).map(file=>readJobsObject<JobOverride>(`${ROOT}/overrides/${file.name}`)));
    for(const override of batch)if(override&&JOB_ID.test(override.jobId))overrides.set(override.jobId,override);
  }
  const entries=[registry,jobicyRegistry,wwrRegistry,employers,...empregando].flatMap(item=>item?.version===1?Object.values(item.entries):[]);
  for(const job of freeRemote?.version===1&&Array.isArray(freeRemote.jobs)?freeRemote.jobs:[])entries.push({job,firstSeenAt:job.createdAt,lastSeenAt:job.fetchedAt||job.createdAt});
  const value={until:Date.now()+60_000,entries,overrides,checks:checks||{}};
  if(generation===recordsGeneration)cached=value;
  return value;
}
export async function hydratePublicJob(entry:PublicJob):Promise<PublicJob>{
  if(!entry.job.descriptionNeedsLoading)return entry;
  if(['Himalayas','Remotive'].includes(entry.job.sourceName||'')){
    const {getFreeRemoteDetail}=await import('./freeRemote.js');return {...entry,job:await getFreeRemoteDetail(entry.job)};
  }
  if(entry.job.sourceName!=='Empregando Brasil')throw new RequestSecurityError(503,'Descrição indisponível.');
  const {getEmpregandoDetail}=await import('./empregando.js');
  return {...entry,job:await getEmpregandoDetail(entry.job)};
}
export async function getPublicJobs(catalog?:PublicationCatalog,now=new Date()):Promise<PublicJob[]>{
  const data=await records(),entries=new Map(data.entries.map(entry=>[entry.job.id,entry]));
  for(const job of catalog?.jobs||[]){const previous=entries.get(job.id),observedAt=job.fetchedAt||catalog!.fetchedAt;entries.set(job.id,rememberedJob(job,previous,observedAt));}
  return [...entries.values()].map(entry=>{
    const override=data.overrides.get(entry.job.id),check=data.checks[entry.job.id];
    const job={...entry.job,...override?.fields,id:entry.job.id,applyUrl:entry.job.applyUrl,
      ...(override?.closed?{status:'archived' as const}:{})};
    let lastSeenAt=override?.reviewedAt&&Date.parse(override.reviewedAt)>Date.parse(entry.lastSeenAt)?override.reviewedAt:entry.lastSeenAt;
    if(job.sourceName==='Jobicy'&&check?.sourceState==='active'&&Date.parse(check.checkedAt)>Date.parse(lastSeenAt))lastSeenAt=check.checkedAt;
    const authoritative=job.sourceName==='Jobicy'&&(!override||Date.parse(check?.checkedAt||'')>=Date.parse(override.reviewedAt));
    const sourceUnavailable=!!check?.unavailable&&(authoritative||Date.parse(check.checkedAt)>=Date.parse(lastSeenAt));
    const state=availability(job,lastSeenAt,now,sourceUnavailable);
    const unknown=job.sourceName==='Jobicy'&&check?.sourceState==='unknown'&&(authoritative||Date.parse(check.checkedAt)>=Date.parse(lastSeenAt));
    return {job,state:state==='open'&&unknown?'unverified':state,firstSeenAt:entry.firstSeenAt,lastSeenAt,contentUpdatedAt:override?.reviewedAt||entry.contentUpdatedAt||job.updatedAt||entry.firstSeenAt,sourceCheck:check};
  });
}
export async function savePublicationOverride(value:JobOverride){await writeJobsObject(`${ROOT}/overrides/${value.jobId}.json`,value);}
export async function saveSourceChecks(value:Record<string,SourceCheck>){await writeJobsObject(`${ROOT}/checks-v1.json`,value);}
