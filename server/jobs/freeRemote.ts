import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import type {JobPost} from '../../types.js';
import {plainJobHtml} from './jobicy.js';
import {jobCategory} from '../../shared/jobCategories.js';
import {jobsBucket,readJobsObject,readImmutableJobsObject,writeJobsObject,clearPublicationCache} from './registry.js';
import {RequestSecurityError} from '../http/requestSecurity.js';
import {acquireJobsWorker} from './workerLease.js';
import {readRevalidatedJobCatalog,invalidateRevalidatedJobCatalog} from './catalogStorage.js';
import {publicCatalogJson} from './catalogJson.js';

const ROOT='jobs/free-remote',DAY=86_400_000;
export const FREE_REMOTE_SOURCES=['Himalayas','Remotive'] as const;
export type FreeRemoteSource=typeof FREE_REMOTE_SOURCES[number];
export type FreeRemoteCatalog={version:1;provider:'Fontes remotas gratuitas';fetchedAt:string;jobs:JobPost[];complete:false};
export type FreeRemoteProgress={version:1;day:string;requestsToday:number;nextPage:number;cycleStartedAt:string;completedAt?:string;matchingEstimate?:number;received:number;excluded:number;remotiveAt?:string;remotiveReceived?:number;retryUntil?:string;lastError?:string;gcOffset?:number;capacityReached?:boolean};
const text=(value:unknown)=>typeof value==='string'?plainJobHtml(value):'';
const idFor=(source:string,key:string)=>{const hash=createHash('sha256').update(source+':'+key).digest('hex');return `${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;};
export function freeRemoteUrl(value:unknown,source:FreeRemoteSource,application=false):string|null{
  try{const url=new URL(String(value));
    if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash)return null;
    if(source==='Himalayas'){
      if(url.hostname!=='himalayas.app'||!/^\/companies\/[a-z0-9_-]+\/jobs\/[a-z0-9_-]+$/.test(url.pathname))return null;
      if(url.search&&(!application||[...url.searchParams].some(([key,value])=>key!=='utm_source'||value!=='api')))return null;
    }else if(url.hostname!=='remotive.com'||url.search||!/^\/remote-jobs\/[a-z0-9-]+\/[a-z0-9-]+-\d+$/.test(url.pathname))return null;
    return url.href;
  }catch{return null;}
}
export function himalayasBrazil(raw:Record<string,unknown>):boolean{
  const countries=raw.locationRestrictions,zones=raw.timezoneRestrictions;
  return Array.isArray(countries)&&countries.every(item=>typeof item==='string')
    &&(!countries.length||countries.some(item=>['brazil','brasil','br'].includes(item.trim().toLowerCase())))
    &&Array.isArray(zones)&&zones.length>0&&zones.every(zone=>typeof zone==='number'&&Number.isFinite(zone)&&zone>=-12&&zone<=14)
    &&zones.some(zone=>[-5,-4,-3,-2].includes(zone));
}
export function remotiveBrazil(value:unknown):boolean{
  return typeof value==='string'&&value.split(/[,;|]/).some(part=>['brazil','brasil','br','worldwide','anywhere in the world','latam','latin america','south america','americas'].includes(part.trim().toLowerCase()));
}
export function freeRemoteLocationConflict(title:string,description:string):boolean{
  const foreign='(?:united states|united kingdom|u\\.s\\.?a?\\.?|usa|us|uk|canada|europe|eu|eea|emea|apac|india|philippines|australia|new zealand|germany|france|poland|romania|portugal|spain|italy|netherlands|singapore|japan|mexico)';
  const content=(title+'\n'+description).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\*\*/g,'');
  if(/\bnot (?:currently |actively )?hiring\b|\bnot an active (?:vacancy|position)\b/i.test(description)||/\b(?:talent pool|general interest|banco de talentos)\b/i.test(title))return true;
  for(const line of content.split(/\n+/)){
    // Keep explicit multi-country options that include Brazil/LATAM for review
    // by their stated country/timezone fields; don't confuse an HQ with a restriction.
    if(/\b(?:brazil|brasil|latam|latin america|south america|the americas)\b/i.test(line)||/^\s*if\b[^\n]{0,80}\b(?:US|United States)\b/i.test(line))continue;
    if(new RegExp('^\\s*(?:location|work location|job location|localizacao|local de trabalho)\\s*[:–-]\\s*[^\\n]{0,80}\\b'+foreign+'\\b','i').test(line)
      ||new RegExp('\\bremote\\s*[-–/:(]\\s*'+foreign+'\\b','i').test(line)
      ||new RegExp('\\b'+foreign+'\\s*[-– ]?only\\b','i').test(line)
      ||new RegExp('\\b(?:must|required to|need to)\\s+(?:be\\s+)?(?:based|located|living|resid(?:e|ing))\\s+in\\s+(?:the\\s+)?'+foreign+'\\b','i').test(line)
      ||new RegExp('\\b(?:must|require[sd]?|need|necessary)[^\\n]{0,70}\\b(?:authori[sz](?:ed|ation)|right|eligib(?:le|ility))\\s+to\\s+work\\s+in\\s+(?:the\\s+)?'+foreign+'\\b','i').test(line)
      ||new RegExp('\\b(?:remote|hiring|candidates?|applicants?)\\s+(?:only\\s+)?(?:in|within|from|based in|located in)\\s+(?:the\\s+)?'+foreign+'\\b','i').test(line))return true;
  }
  return /\b(?:hybrid|on[- ]site|presencial|hibrido)\b/i.test(title);
}
const contracts:Record<string,string>={'Full Time':'FULL_TIME','Part Time':'PART_TIME',Contractor:'CONTRACTOR',Temporary:'TEMPORARY',Intern:'INTERN',Volunteer:'VOLUNTEER',Other:'OTHER',full_time:'FULL_TIME',part_time:'PART_TIME',contract:'CONTRACTOR',freelance:'CONTRACTOR',internship:'INTERN'};
function himalayasSalary(raw:Record<string,unknown>){
  const min=raw.minSalary,max=raw.maxSalary,currency=raw.currency;
  const periods:Record<string,string>={hourly:'hora',weekly:'semana',fortnightly:'quinzena',monthly:'mês',annual:'ano'};
  if(typeof currency!=='string'||! /^[A-Z]{3}$/.test(currency)||!periods[String(raw.salaryPeriod)]
    ||(min!==null&&(typeof min!=='number'||!Number.isFinite(min)||min<0))||(max!==null&&(typeof max!=='number'||!Number.isFinite(max)||max<0))||(min===null&&max===null)||(typeof min==='number'&&typeof max==='number'&&max<min))return null;
  const format=(n:number)=>new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2}).format(n);
  return `${currency} ${min===null?'até '+format(max as number):max===null?'a partir de '+format(min as number):min===max?format(min as number):format(min as number)+' – '+format(max as number)} / ${periods[String(raw.salaryPeriod)]}`;
}
export function normalizeFreeRemote(value:unknown,source:FreeRemoteSource,observedAt:string):JobPost|null{
  if(!value||typeof value!=='object')return null;
  const raw=value as Record<string,unknown>,h=source==='Himalayas';
  if(h?!himalayasBrazil(raw):!remotiveBrazil(raw.candidate_required_location))return null;
  const sourceUrl=freeRemoteUrl(h?raw.guid:raw.url,source),applyUrl=freeRemoteUrl(h?raw.applicationLink:raw.url,source,true);
  const externalId=h?sourceUrl:typeof raw.id==='number'&&Number.isSafeInteger(raw.id)&&raw.id>0?String(raw.id):null;
  // These API fields are plain text (a company may literally be called <Name>).
  // React and the public HTML renderer escape them at their output boundaries.
  const title=typeof raw.title==='string'?raw.title.trim():'',companyValue=h?raw.companyName:raw.company_name;
  const company=typeof companyValue==='string'?companyValue.trim():'',description=text(raw.description);
  if(freeRemoteLocationConflict(title,description))return null;
  const date=h?(typeof raw.pubDate==='number'?raw.pubDate*1000:NaN):Date.parse(typeof raw.publication_date==='string'?raw.publication_date+( /(?:Z|[+-]\d\d:\d\d)$/.test(raw.publication_date)?'':'Z'):'');
  const expiry=h&&typeof raw.expiryDate==='number'?raw.expiryDate*1000:undefined;
  if(!sourceUrl||!applyUrl||!externalId||!title||title.length>500||!company||company.length>500||!description||description.length>200_000||!Number.isFinite(date)||date>Date.parse(observedAt)||(h&&(!Number.isFinite(expiry)||expiry!<=Date.parse(observedAt))))return null;
  if(h&&new URL(applyUrl).pathname!==new URL(sourceUrl).pathname)return null;
  if(!h&&!sourceUrl.endsWith('-'+externalId))return null;
  const tags=h?(raw.categories as unknown[]):Array.isArray(raw.tags)?raw.tags:[];
  const timezone=h?(raw.timezoneRestrictions as number[]).filter(zone=>[-5,-4,-3,-2].includes(zone)):[];
  return {id:idFor(source,externalId),externalId,title,company,description,descriptionIsSnippet:false,
    sourceName:source,sourceUrl,applyUrl,workMode:'Remoto',location:h?'Brasil · fusos compatíveis: '+timezone.map(zone=>'UTC'+zone).join(', '):'Brasil · remoto',
    applicantCountries:['BR'],salary:h?himalayasSalary(raw):text(raw.salary).slice(0,300)||null,
    employmentType:contracts[String(h?raw.employmentType:raw.job_type)],tags:[...(Array.isArray(tags)?tags.filter((tag):tag is string=>typeof tag==='string').slice(0,5).map(tag=>text(tag).slice(0,100)):[]),...timezone.map(zone=>'UTC'+zone)],
    category:jobCategory({title}),publishedAt:new Date(date).toISOString(),publicationDateIsOriginal:false,
    ...(expiry?{validThrough:new Date(expiry).toISOString()}:{}),status:'published',featured:false,createdAt:observedAt,updatedAt:new Date(date).toISOString(),fetchedAt:observedAt,descriptionHash:createHash('sha256').update(description).digest('hex')};
}
export function mergeFreeRemote(previous:JobPost[],incoming:JobPost[],now=new Date()){
  const map=new Map(previous.map(job=>[job.id,job]));
  for(const job of incoming)map.set(job.id,{...job,createdAt:map.get(job.id)?.createdAt||job.createdAt});
  return [...map.values()].filter(job=>now.getTime()-Date.parse(job.fetchedAt||'')<30*DAY).sort((a,b)=>Date.parse(b.fetchedAt||'')-Date.parse(a.fetchedAt||'')).slice(0,12_000);
}
export function invalidateRejectedSourceJobs(previous:JobPost[],raw:unknown[],source:FreeRemoteSource,incoming:JobPost[]){
  const accepted=new Set(incoming.map(job=>job.id)),observed=new Set<string>();
  for(const item of raw){if(!item||typeof item!=='object')continue;const value=item as Record<string,unknown>;
    const key=source==='Himalayas'?freeRemoteUrl(value.guid,source):typeof value.id==='number'&&Number.isSafeInteger(value.id)&&value.id>0?String(value.id):null;
    if(key)observed.add(idFor(source,key));
  }
  return previous.map(job=>job.sourceName===source&&observed.has(job.id)&&!accepted.has(job.id)?{...job,status:'draft' as const}:job);
}
export async function storeFreeRemotePage(raw:unknown[],source:FreeRemoteSource,observedAt:string){
  const snapshot=createHash('sha256').update(source+JSON.stringify(raw)).digest('hex');
  const jobs=raw.map(value=>normalizeFreeRemote(value,source,observedAt)).filter((job):job is JobPost=>!!job).map(job=>({...job,sourceSnapshot:snapshot}));
  if(jobs.length)await writeJobsObject(`${ROOT}/details/${snapshot}.json`,Object.fromEntries(jobs.map(job=>[job.id,job])));
  return jobs.map(job=>({...job,description:null,descriptionNeedsLoading:true}));
}
export async function getFreeRemoteDetail(job:JobPost):Promise<JobPost>{
  if(!FREE_REMOTE_SOURCES.includes(job.sourceName as FreeRemoteSource)||!/^[a-f0-9]{64}$/.test(job.sourceSnapshot||''))throw new Error('Referência de vaga inválida.');
  const data=await readImmutableJobsObject<Record<string,JobPost>>(`${ROOT}/details/${job.sourceSnapshot}.json`),detail=data?.[job.id];
  if(!detail?.description||detail.applyUrl!==job.applyUrl||detail.sourceName!==job.sourceName)throw new RequestSecurityError(503,'Não foi possível carregar os detalhes da vaga.');
  return {...detail,...job,description:job.description||detail.description,descriptionNeedsLoading:false};
}
let memory:FreeRemoteCatalog|null=null,until=0;
export function clearFreeRemoteCache(){memory=null;until=0;}
export function validFreeRemoteCatalog(value:FreeRemoteCatalog|null):value is FreeRemoteCatalog{
  return !!value&&value.version===1&&value.provider==='Fontes remotas gratuitas'&&Number.isFinite(Date.parse(value.fetchedAt))&&Array.isArray(value.jobs)&&value.jobs.length<=12_000&&value.jobs.every(job=>FREE_REMOTE_SOURCES.includes(job.sourceName as FreeRemoteSource)&&/^[a-f0-9]{64}$/.test(job.sourceSnapshot||'')&&!!freeRemoteUrl(job.applyUrl,job.sourceName as FreeRemoteSource,true));
}
export async function getFreeRemoteCatalog():Promise<FreeRemoteCatalog>{
  if(memory&&Date.now()<until)return memory;
  const response=await readRevalidatedJobCatalog(`${ROOT}/catalog-v1.json.gz`);
  let catalog:FreeRemoteCatalog|null;
  if(response.error){
    const error=response.error as {statusCode?:string;message?:string};
    if(!['404','400'].includes(String(error.statusCode))||!/not.found|does.not.exist/i.test(error.message||''))throw new RequestSecurityError(503,'Não foi possível ler as fontes gratuitas.');
    catalog=await readJobsObject<FreeRemoteCatalog>(`${ROOT}/catalog-v1.json`);
  }else{
    catalog=await publicCatalogJson.read<FreeRemoteCatalog>(response.data!,'gzip');
  }
  if(!validFreeRemoteCatalog(catalog))throw new RequestSecurityError(503,'As fontes remotas gratuitas ainda não estão disponíveis.');
  memory=catalog;until=Date.now()+60_000;return catalog;
}
export async function saveFreeRemoteCatalog(jobs:JobPost[],now=new Date()){
  const catalog:FreeRemoteCatalog={version:1,provider:'Fontes remotas gratuitas',fetchedAt:now.toISOString(),jobs,complete:false};
  if(!validFreeRemoteCatalog(catalog))throw new Error('Catálogo remoto inválido.');
  const compressed=gzipSync(Buffer.from(JSON.stringify(catalog)),{level:6});
  const result=await jobsBucket().upload(`${ROOT}/catalog-v1.json.gz`,compressed,{contentType:'application/gzip',cacheControl:'0',upsert:true});
  if(result.error)throw new RequestSecurityError(503,'Não foi possível publicar as fontes gratuitas.');
  invalidateRevalidatedJobCatalog(`${ROOT}/catalog-v1.json.gz`);
  clearPublicationCache();memory=catalog;until=Date.now()+60_000;return catalog;
}
export const freshProgress=(now=new Date()):FreeRemoteProgress=>({version:1,day:now.toISOString().slice(0,10),requestsToday:0,nextPage:1,cycleStartedAt:now.toISOString(),received:0,excluded:0});
export function retryTime(value:string|null,now=Date.now()){
  const seconds=value&&/^\d+$/.test(value)?Number(value):NaN,date=value?Date.parse(value):NaN;
  return new Date(Number.isFinite(seconds)?now+Math.max(60,Math.min(seconds,86400))*1000:Number.isFinite(date)?Math.max(now+60_000,date):now+3_600_000).toISOString();
}
async function collectUnusedSnapshots(jobs:JobPost[],progress:FreeRemoteProgress){
  const refs=new Set(jobs.map(job=>job.sourceSnapshot)),offset=progress.gcOffset||0;
  const result=await jobsBucket().list(`${ROOT}/details`,{limit:200,offset,sortBy:{column:'name',order:'asc'}});if(result.error)return;
  const remove=(result.data||[]).filter(file=>/^[a-f0-9]{64}\.json$/.test(file.name)&&!refs.has(file.name.slice(0,-5))&&Date.parse(file.updated_at||file.created_at||'')<Date.now()-3*DAY).map(file=>`${ROOT}/details/${file.name}`);
  if(remove.length){const removed=await jobsBucket().remove(remove);if(removed.error)return;}
  progress.gcOffset=(result.data||[]).length<200?0:offset+200-remove.length;
}
/** Bounded resumable import. Public searches never call providers. A key is optional and free. */
export async function syncFreeRemoteBatch(request:typeof fetch=fetch,deadline=Date.now()+48_000){
  const lock=`${ROOT}/worker.json`,bucket=jobsBucket();
  const lease=await acquireJobsWorker(lock);
  if(!lease)return {skipped:true,reason:'worker-active-or-requires-recovery'};
  try{
    const now=new Date(),day=now.toISOString().slice(0,10);
    let progress=await readJobsObject<FreeRemoteProgress>(`${ROOT}/progress-v1.json`)||freshProgress(now);
    if(progress.day!==day)progress={...progress,day,requestsToday:0};
    if(progress.completedAt&&Date.parse(progress.cycleStartedAt)<now.getTime()-DAY)progress={...freshProgress(now),requestsToday:progress.requestsToday,remotiveAt:progress.remotiveAt,gcOffset:progress.gcOffset};
    let jobs=(await getFreeRemoteCatalog().catch(()=>null))?.jobs||[],processed=0,lastRequest=0;
    const reserve=async()=>{progress.requestsToday++;await writeJobsObject(`${ROOT}/progress-v1.json`,progress);};
    // At most one Remotive request per UTC day. Its documented allowance is four/day.
    if((!progress.remotiveAt||Date.parse(progress.remotiveAt)<now.getTime()-DAY)&&Date.now()+15_000<deadline){
      progress.remotiveAt=now.toISOString();await reserve();
      try{const response=await request('https://remotive.com/api/remote-jobs',{redirect:'error',signal:AbortSignal.timeout(10_000)});if(!response.ok)throw Error('Fonte indisponível');const data=await response.json();if(!Array.isArray(data.jobs)||data.jobs.length>10_000)throw Error('Resposta inválida');const incoming=await storeFreeRemotePage(data.jobs,'Remotive',new Date().toISOString());jobs=mergeFreeRemote(invalidateRejectedSourceJobs(jobs,data.jobs,'Remotive',incoming),incoming);progress.remotiveReceived=data.jobs.length;}catch{progress.lastError='Não foi possível atualizar Remotive; dados anteriores preservados.';}
    }
    let nextPage=progress.nextPage,completedAt=progress.completedAt;
    while(!completedAt&&progress.requestsToday<500&&processed<35&&Date.now()+12_000<deadline&&(!progress.retryUntil||Date.parse(progress.retryUntil)<=Date.now())){
      await new Promise(resolve=>setTimeout(resolve,Math.max(0,1200-(Date.now()-lastRequest))));lastRequest=Date.now();await reserve();
      try{
        const key=process.env.HIMALAYAS_API_KEY?.trim();
        const response=await request('https://himalayas.app/jobs/api/search?country=BR&sort=recent&page='+nextPage,{redirect:'error',signal:AbortSignal.timeout(8_000),headers:key?{Authorization:'Bearer '+key}:{}});
        if(!response.ok){progress.retryUntil=retryTime(response.headers.get('retry-after'));progress.lastError=`Himalayas respondeu ${response.status}; atualização pausada sem descartar anúncios.`;break;}
        const body=await response.text();if(Buffer.byteLength(body)>4_000_000)throw Error('Página muito grande');
        const data=JSON.parse(body);if(!Array.isArray(data.jobs)||data.jobs.length>20)throw Error('Página inválida');
        const incoming=await storeFreeRemotePage(data.jobs,'Himalayas',new Date().toISOString());jobs=mergeFreeRemote(invalidateRejectedSourceJobs(jobs,data.jobs,'Himalayas',incoming),incoming);processed++;
        progress.received+=data.jobs.length;progress.excluded+=data.jobs.length-incoming.length;progress.matchingEstimate=Number.isSafeInteger(data.totalCount)&&data.totalCount>=0?data.totalCount:progress.matchingEstimate;
        delete progress.retryUntil;delete progress.lastError;
        nextPage++;if(!data.jobs.length)completedAt=new Date().toISOString();
        if(jobs.length>=12_000){progress.capacityReached=true;break;}
      }catch{progress.retryUntil=retryTime(null);progress.lastError='Falha na leitura Himalayas; retomar da página pendente.';break;}
    }
    await saveFreeRemoteCatalog(jobs);
    progress.nextPage=nextPage;progress.completedAt=completedAt;
    if(Date.now()+4_000<deadline)await collectUnusedSnapshots(jobs,progress).catch(()=>undefined);
    await writeJobsObject(`${ROOT}/progress-v1.json`,progress);
    return {processed,known:jobs.length,progress};
  }finally{await lease.release();}
}
