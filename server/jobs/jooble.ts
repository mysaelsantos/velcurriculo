import {createHash,randomUUID} from 'node:crypto';
import type {JobPost} from '../../types.js';
import {getSupabaseServerClient} from '../supabase/serverClient.js';
import {RequestSecurityError} from '../http/requestSecurity.js';
import {rememberCatalog} from './registry.js';

export const JOOBLE_TOPICS=[''] as const;
export const JOOBLE_PRIORITY_LOCATION='Nova Serrana, MG';
const DAY=86_400_000;
export type JobsCatalog={version:1;fetchedAt:string;provider:'Jooble';jobs:JobPost[];queries?:{keywords:string;location?:string;page:number;received:number;totalCount:number|null}[];nextPage?:number};
const clean=(value:unknown,max=200)=>typeof value==='string'?value.replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;/gi,"'").replace(/\s+/g,' ').trim().slice(0,max):'';
export function joobleApplyUrl(value:unknown):string|null {
  try{
    const url=new URL(typeof value==='string'?value:'');
    if(url.protocol!=='https:'||url.hostname!=='br.jooble.org'||url.username||url.password||url.port
      ||!/^\/(?:away|jdp)\/-?\d+\/?$/.test(url.pathname))return null;
    return url.href;
  }catch{return null;}
}
export function normalizeJooble(raw:unknown,observedAt:string):JobPost|null {
  if(!raw||typeof raw!=='object')return null;
  const value=raw as Record<string,unknown>,title=clean(value.title),applyUrl=joobleApplyUrl(value.link);
  if(!title||!applyUrl)return null;
  // The provider uses 64-bit numeric IDs; derive identity from the exact string URL.
  const externalId=new URL(applyUrl).pathname.split('/').filter(Boolean).at(-1)!;
  const hash=createHash('sha256').update('jooble-br:'+externalId).digest('hex');
  const id=`${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
  const modeText=clean([value.title,value.type].filter(item=>typeof item==='string').join(' ')).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const workMode=/\b(hibrido|hybrid)\b/.test(modeText)?'Híbrido':/\b(remoto|remote|home[ -]?office)\b/.test(modeText)?'Remoto':/\b(presencial|on[ -]?site)\b/.test(modeText)?'Presencial':null;
  return {id,title,company:clean(value.company)||null,location:clean(value.location)||null,
    workMode,salary:clean(value.salary)||null,description:clean(value.snippet,8000)||null,applyUrl,
    tags:[clean(value.type,60)].filter(Boolean),status:'published',featured:false,
    publishedAt:null,createdAt:observedAt,updatedAt:typeof value.updated==='string'&&Number.isFinite(Date.parse(value.updated))?new Date(value.updated).toISOString():observedAt,
    sourceName:'Jooble',originName:clean(value.source,150)||null,fetchedAt:observedAt,descriptionIsSnippet:true};
}
export async function fetchJoobleCatalog(key:string,request:typeof fetch=fetch,now=new Date(),previous?:JobsCatalog):Promise<JobsCatalog>{
  const fetchedAt=now.toISOString(),seen=new Map<string,JobPost>(),queries:NonNullable<JobsCatalog['queries']>=[];
  // Keep recent observed records, not only the latest page; never renew their
  // availability merely because another page was refreshed.
  for(const job of previous?.jobs||[]){const age=now.getTime()-Date.parse(job.fetchedAt||previous!.fetchedAt);if(age>=0&&age<2*DAY)seen.set(job.id,job);}
  const nextPage=Math.max(2,previous?.nextPage||2),planned=[1,nextPage,nextPage+1,nextPage+2].map(page=>({page,location:'Brasil'}));
  // Keep the existing five-call budget: four national pages and one local page.
  planned.push({page:1,location:JOOBLE_PRIORITY_LOCATION});
  let continuation=nextPage+3,countryComplete=false;
  for(const {page,location} of planned){
    if(countryComplete&&location==='Brasil'&&page>1)continue;
    const keywords='';
    let data:unknown;
    try{
      const response=await request('https://br.jooble.org/api/'+encodeURIComponent(key),{
        method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(8_000),
        body:JSON.stringify({keywords,location,page,ResultOnPage:100,companysearch:false}),
      });
      if(!response.ok)throw new Error('provider');
      data=await response.json();
    }catch{throw new RequestSecurityError(503,'Não foi possível atualizar as vagas agora. Tente novamente mais tarde.');}
    if(!data||typeof data!=='object'||!Array.isArray((data as {jobs?:unknown}).jobs))throw new RequestSecurityError(503,'A fonte de vagas está temporariamente indisponível.');
    const count=(data as {totalCount?:unknown}).totalCount;
    queries.push({keywords,location,page,received:(data as {jobs:unknown[]}).jobs.length,totalCount:typeof count==='number'&&Number.isSafeInteger(count)&&count>=0?count:null});
    for(const raw of (data as {jobs:unknown[]}).jobs.slice(0,100)){
      const job=normalizeJooble(raw,fetchedAt);if(job)seen.set(job.id,job);
    }
    if(location==='Brasil'&&page>1&&(!(data as {jobs:unknown[]}).jobs.length||(typeof count==='number'&&page*100>=count))){continuation=2;countryComplete=true;}
  }
  return {version:1,fetchedAt,provider:'Jooble',jobs:[...seen.values()].sort((a,b)=>Date.parse(b.fetchedAt||'')-Date.parse(a.fetchedAt||'')||a.id.localeCompare(b.id)).slice(0,5000),queries,nextPage:continuation};
}

export async function saveJoobleCatalog(catalog:JobsCatalog){
  if(!validCatalog(catalog))throw new Error('Catálogo Jooble inválido.');
  await rememberCatalog(catalog);
  const result=await getSupabaseServerClient().storage.from(process.env.SUPABASE_PDF_BUCKET||'pdf-renders').upload('jobs/jooble-br/catalog-v1.json',Buffer.from(JSON.stringify(catalog)),{contentType:'application/json',cacheControl:'0',upsert:true});
  if(result.error)throw new RequestSecurityError(503,'Não foi possível guardar as vagas.');
}

export function validCatalog(value:unknown):value is JobsCatalog {
  if(!value||typeof value!=='object')return false;
  const data=value as JobsCatalog;
  return data.version===1&&data.provider==='Jooble'&&typeof data.fetchedAt==='string'&&Number.isFinite(Date.parse(data.fetchedAt))
    &&Array.isArray(data.jobs)&&data.jobs.length<=5000&&data.jobs.every(job=>job&&typeof job.id==='string'&&typeof job.title==='string'
      &&job.status==='published'&&Array.isArray(job.tags)&&job.tags.every(tag=>typeof tag==='string')&&!!joobleApplyUrl(job.applyUrl));
}
export type CatalogStorage={read:()=>Promise<JobsCatalog|null>;claim:(day:string)=>Promise<boolean>;write:(catalog:JobsCatalog)=>Promise<void>};
export async function updateJobsCatalog(storage:CatalogStorage,key:string,request:typeof fetch=fetch,now=new Date()):Promise<JobsCatalog>{
  const cached=await storage.read();
  const age=cached?now.getTime()-Date.parse(cached.fetchedAt):Infinity;
  if(cached&&age>=0&&age<DAY)return cached;
  const servePrevious=()=>{
    if(cached&&age>=0&&age<2*DAY)return cached;
    throw new RequestSecurityError(503,'As vagas estão sendo atualizadas. Tente novamente em alguns minutos.');
  };
  // Storage's unique object name gives a cross-instance lock, including cold starts.
  if(!await storage.claim(now.toISOString().slice(0,10)))return servePrevious();
  try{
    const next=await fetchJoobleCatalog(key,request,now,cached||undefined);
    if(!next.jobs.length&&cached?.jobs.length)return servePrevious();
    await storage.write(next);return next;
  }catch{return servePrevious();}
}

let memory:JobsCatalog|null=null,memoryUntil=0,inFlight:Promise<JobsCatalog>|null=null;
export async function getJoobleCatalog():Promise<JobsCatalog>{
  if(memory&&Date.now()<memoryUntil)return memory;
  if(inFlight)return inFlight;
  const key=process.env.JOOBLE_API_KEY?.trim();
  if(!key)throw new RequestSecurityError(503,'As vagas estão temporariamente indisponíveis.');
  inFlight=(async()=>{
    const bucket=getSupabaseServerClient().storage.from(process.env.SUPABASE_PDF_BUCKET||'pdf-renders');
    const storage:CatalogStorage={
      read:async()=>{
        const result=await bucket.download('jobs/jooble-br/catalog-v1.json',{cacheNonce:randomUUID()},{cache:'no-store'});
        if(result.error){if(['404','400'].includes(String((result.error as {statusCode?:string}).statusCode)))return null;throw new RequestSecurityError(503,'Não foi possível carregar as vagas.');}
        try{const value:unknown=JSON.parse(await result.data.text());return validCatalog(value)?value:null;}catch{return null;}
      },
      claim:async(day)=>{
        const result=await bucket.upload(`jobs/jooble-br/locks/${day}.json`,Buffer.from(JSON.stringify({startedAt:new Date().toISOString()})),{contentType:'application/json',upsert:false});
        if(!result.error)return true;
        if(['409','400'].includes(String((result.error as {statusCode?:string}).statusCode))&&/exist|duplicate/i.test(result.error.message))return false;
        throw new RequestSecurityError(503,'Não foi possível atualizar as vagas.');
      },
      write:saveJoobleCatalog,
    };
    const catalog=await updateJobsCatalog(storage,key);
    memory=catalog;memoryUntil=Math.min(Date.now()+60_000,Date.parse(catalog.fetchedAt)+DAY);
    return catalog;
  })();
  try{return await inFlight;}finally{inFlight=null;}
}
