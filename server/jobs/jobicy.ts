import {createHash} from 'node:crypto';
import {Parser} from 'htmlparser2';
import type {JobPost} from '../../types.js';
import {RequestSecurityError} from '../http/requestSecurity.js';
import {jobsBucket,readJobsObject,readPublicJobsObject,writeJobsObject,rememberCatalog,type SourceCheck} from './registry.js';
import {salaryFromBounds,salaryLabel} from './structuredMetadata.js';

const DAY=86_400_000,REFRESH=6*3_600_000,ROOT='jobs/jobicy-br';
export type JobicyCatalog={version:1;provider:'Jobicy';fetchedAt:string;jobs:JobPost[];complete:boolean;pages:number};
export function plainJobHtml(value:string):string{
  let text='',hidden=0;
  const blocks=new Set(['p','div','section','article','h1','h2','h3','h4','h5','h6','ul','ol','li','br','tr']);
  const parser=new Parser({
    onopentag(name){if(['script','style','template','iframe','noscript'].includes(name))hidden++;if(!hidden&&blocks.has(name))text+='\n\n';},
    ontext(value){if(!hidden)text+=value;},
    onclosetag(name){if(['script','style','template','iframe','noscript'].includes(name))hidden=Math.max(0,hidden-1);if(!hidden&&blocks.has(name))text+='\n\n';},
  },{decodeEntities:true});
  parser.end(value);
  return text.replace(/[\t\r \u00a0]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
const text=(value:unknown)=>typeof value==='string'?plainJobHtml(value).trim():'';
export function jobicyUrl(value:unknown,id?:string):string|null{
  try{const url=new URL(typeof value==='string'?value:'');
    if(url.protocol!=='https:'||url.hostname!=='jobicy.com'||url.username||url.password||url.port||url.search||url.hash||!/^\/jobs\/[1-9]\d*(?:-[a-z0-9-]+)?\/?$/i.test(url.pathname))return null;
    if(id&&!url.pathname.startsWith('/jobs/'+id+'-')&&url.pathname!=='/jobs/'+id&&url.pathname!=='/jobs/'+id+'/')return null;
    return url.href;
  }catch{return null;}
}
export function jobicyBrazilEligibility(value:unknown):boolean{
  return typeof value==='string'&&value.split(/[,;|]/).some(part=>['brazil','brasil','br','anywhere','worldwide','global','latam','latin america','south america','americas'].includes(part.trim().toLowerCase()));
}
function suppliedSalary(value:Record<string,unknown>):string|null{
  return salaryLabel(salaryFromBounds(value.salaryCurrency,value.salaryPeriod,value.salaryMin,value.salaryMax))||null;
}
export function normalizeJobicy(raw:unknown,observedAt:string):JobPost|null{
  if(!raw||typeof raw!=='object')return null;
  const value=raw as Record<string,unknown>,externalId=String(value.id||'');
  if(!/^[1-9]\d{0,14}$/.test(externalId)||!jobicyBrazilEligibility(value.jobGeo))return null;
  const applyUrl=jobicyUrl(value.url,externalId),title=text(value.jobTitle),company=text(value.companyName);
  if(!applyUrl||!title||title.length>500||!company||company.length>500||typeof value.jobDescription!=='string'||value.jobDescription.length>200_000)return null;
  const description=plainJobHtml(value.jobDescription);
  if(!description||!/^\d{4}-\d{2}-\d{2}T/.test(String(value.pubDate))||!Number.isFinite(Date.parse(String(value.pubDate))))return null;
  const hash=createHash('sha256').update('jobicy:'+externalId).digest('hex');
  const id=`${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
  const jobTypes=Array.isArray(value.jobType)?value.jobType.filter((item):item is string=>typeof item==='string'):[];
  const employment:Record<string,string>={'full-time':'FULL_TIME','part-time':'PART_TIME',contract:'CONTRACTOR',contractor:'CONTRACTOR',temporary:'TEMPORARY',internship:'INTERN',intern:'INTERN',volunteer:'VOLUNTEER','per-diem':'PER_DIEM',other:'OTHER'};
  const employmentType=jobTypes.map(item=>employment[item.toLowerCase().replace(/\s+/g,'-')]).find(Boolean);
  const tags=Array.isArray(value.jobIndustry)?value.jobIndustry.filter((item):item is string=>typeof item==='string').map(item=>text(item).slice(0,100)).filter(Boolean):[];
  const baseSalary=salaryFromBounds(value.salaryCurrency,value.salaryPeriod,value.salaryMin,value.salaryMax);
  return {id,title,company,description,applyUrl,salary:suppliedSalary(value),...(baseSalary?{baseSalary}:{}),tags:[...new Set([...jobTypes,...tags])],status:'published',featured:false,
    location:'Brasil · Remoto',workMode:'Remoto',applicantCountries:['BR'],employmentType,
    publishedAt:new Date(String(value.pubDate)).toISOString(),createdAt:observedAt,updatedAt:new Date(String(value.pubDate)).toISOString(),
    fetchedAt:observedAt,descriptionIsSnippet:false,sourceName:'Jobicy',sourceUrl:applyUrl,externalId};
}
export async function fetchJobicyCatalog(request:typeof fetch=fetch,now=new Date()):Promise<JobicyCatalog>{
  const jobs=new Map<string,JobPost>(),cursors=new Set<string>(),deadline=Date.now()+14_000;
  let cursor:string|undefined,pages=0,complete=false;
  for(;pages<5;){
    const url=new URL('https://jobicy.com/api/jobs');url.searchParams.set('count','200');url.searchParams.set('geo','brazil');
    if(cursor)url.searchParams.set('cursor',cursor);
    const remaining=deadline-Date.now();if(remaining<1000)break;
    const response=await request(url.href,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(Math.min(6000,remaining))});
    if(!response.ok)throw new RequestSecurityError(503,'Não foi possível atualizar as vagas Jobicy.');
    const data=await response.json();
    if(!data||data.success===false||!Array.isArray(data.jobs)||data.jobs.length>200||(data.jobCount!==undefined&&data.jobCount!==data.jobs.length))throw new RequestSecurityError(503,'Resposta de vagas Jobicy inválida.');
    for(const raw of data.jobs){const job=normalizeJobicy(raw,now.toISOString());if(job)jobs.set(job.id,job);}
    pages++;
    if(data.nextCursor===null||data.nextCursor===undefined){if(data.hasMore===true)throw new RequestSecurityError(503,'Página de vagas incompleta.');complete=true;break;}
    if(typeof data.nextCursor!=='string'||!data.nextCursor||data.nextCursor.length>8000||cursors.has(data.nextCursor)||!data.jobs.length)throw new RequestSecurityError(503,'Paginação de vagas inválida.');
    const nextCursor:string=data.nextCursor;cursor=nextCursor;cursors.add(nextCursor);
  }
  return {version:1,provider:'Jobicy',fetchedAt:now.toISOString(),jobs:[...jobs.values()],pages,complete};
}
function validCatalog(value:JobicyCatalog|null):value is JobicyCatalog{
  return !!value&&value.version===1&&value.provider==='Jobicy'&&Number.isFinite(Date.parse(value.fetchedAt))&&Array.isArray(value.jobs)&&value.jobs.length<=1000&&value.jobs.every(job=>job.sourceName==='Jobicy'&&job.externalId&&jobicyUrl(job.applyUrl,job.externalId)&&job.descriptionIsSnippet===false&&typeof job.id==='string'&&typeof job.title==='string'&&Array.isArray(job.tags));
}
export async function saveJobicyCatalog(catalog:JobicyCatalog){
  if(!validCatalog(catalog))throw new RequestSecurityError(400,'Catálogo Jobicy inválido.');
  await rememberCatalog(catalog);await writeJobsObject(`${ROOT}/catalog-v1.json`,catalog);
}
let memory:JobicyCatalog|null=null,until=0,inflight:Promise<JobicyCatalog>|null=null;
export async function getJobicyCatalog():Promise<JobicyCatalog>{
  if(memory&&Date.now()<until)return memory;
  if(inflight)return inflight;
  inflight=(async()=>{
    const value=await readPublicJobsObject<JobicyCatalog>(`${ROOT}/catalog-v1.json`),cached=validCatalog(value)?value:null;
    const age=cached?Date.now()-Date.parse(cached.fetchedAt):Infinity;
    const previous=()=>{if(cached&&age>=0&&age<2*DAY)return cached;throw new RequestSecurityError(503,'As vagas Jobicy estão sendo atualizadas.');};
    let catalog:JobicyCatalog;
    if(cached&&age>=0&&age<REFRESH)catalog=cached;
    else{
      const lease=await jobsBucket().upload(`${ROOT}/locks/${Math.floor(Date.now()/REFRESH)}.json`,Buffer.from('{}'),{upsert:false,contentType:'application/json'});
      if(lease.error){
        if(['409','400'].includes(String((lease.error as {statusCode?:string}).statusCode))&&/exist|duplicate/i.test(lease.error.message))catalog=previous();
        else throw new RequestSecurityError(503,'Não foi possível iniciar a atualização Jobicy.');
      }else{try{catalog=await fetchJobicyCatalog();await saveJobicyCatalog(catalog);}catch{catalog=previous();}}
    }
    memory=catalog;until=Math.min(Date.now()+60_000,Date.parse(catalog.fetchedAt)+REFRESH);return catalog;
  })();
  try{return await inflight;}finally{inflight=null;}
}
export async function jobicyStatuses(ids:string[],request:typeof fetch=fetch):Promise<Map<string,'active'|'closed'|'unknown'>>{
  const unique=[...new Set(ids)];
  if(!unique.length)return new Map();
  if(unique.length>100||unique.some(id=>!/^[1-9]\d{0,14}$/.test(id)))throw new Error('IDs Jobicy inválidos.');
  const url=new URL('https://jobicy.com/api/jobs/status');url.searchParams.set('ids',unique.join(','));
  const response=await request(url.href,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw new Error('Estado Jobicy indisponível.');
  const data=await response.json();if(data.success===false||!Array.isArray(data.jobs))throw new Error('Estado Jobicy inválido.');
  const result=new Map<string,'active'|'closed'|'unknown'>();
  for(const item of data.jobs){const id=String(item.id);if(!unique.includes(id)||!['active','closed','unknown'].includes(item.status)||result.has(id))throw new Error('Estado Jobicy inválido.');result.set(id,item.status);}
  for(const id of unique)if(!result.has(id))result.set(id,'unknown');
  return result;
}
export async function refreshJobicyStatuses(jobs:JobPost[],checks:Record<string,SourceCheck>,deadline:number){
  let checked=0,unknown=0;
  const candidates=jobs.filter(job=>{
    const attempted=Date.parse(checks[job.id]?.lastAttemptAt||'');
    return job.sourceName==='Jobicy'&&job.externalId&&(!Number.isFinite(attempted)||Date.now()-attempted>=3_600_000);
  }).sort((a,b)=>Date.parse(checks[a.id]?.lastAttemptAt||'1970-01-01')-Date.parse(checks[b.id]?.lastAttemptAt||'1970-01-01'));
  for(let offset=0;offset<candidates.length;offset+=100){
    if(Date.now()+7000>deadline)break;
    const batch=candidates.slice(offset,offset+100),at=new Date().toISOString();
    try{
      const statuses=await jobicyStatuses(batch.map(job=>job.externalId!));
      for(const job of batch){const state=statuses.get(job.externalId!)||'unknown';checks[job.id]={checkedAt:at,lastAttemptAt:at,sourceState:state,unavailable:state==='closed'||(state==='unknown'&&!!checks[job.id]?.unavailable)};if(state==='unknown')unknown++;else checked++;}
    }catch{for(const job of batch){checks[job.id]={...(checks[job.id]||{checkedAt:'',unavailable:false}),lastAttemptAt:at};unknown++;}}
  }
  return {checked,unknown};
}
