import {createHash} from 'node:crypto';
import {Parser} from 'htmlparser2';
import type {JobPost} from '../../types.js';
import {plainJobHtml} from './jobicy.js';
import {jobCategory,normalizeJobText} from '../../shared/jobCategories.js';
import {jobsBucket,readJobsObject,readPublicJobsObject,readImmutableJobsObject,writeJobsObject,rememberCatalog} from './registry.js';
import {RequestSecurityError} from '../http/requestSecurity.js';
const ROOT='jobs/empregando-br',HOUR=3_600_000;
const UF=new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
export type EmpregandoCatalog={version:1;provider:'Empregando Brasil';fetchedAt:string;jobs:JobPost[];received:number;excluded:number;complete:true;sourceSnapshot:string};
export function empregandoUrl(value:unknown):string|null{
  try{const u=new URL(String(value));return u.protocol==='https:'&&u.hostname==='empregandobrasil.com.br'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&(/^\/vagas\/[a-z0-9-]+\/$/.test(u.pathname)||/^\/empresas-contratando\/[a-z0-9-]+\/[a-z0-9-]+\/$/.test(u.pathname))?u.href:null;}catch{return null;}
}
export function parseEmpregandoXml(xml:string):Record<string,string>[] {
  if(Buffer.byteLength(xml)>32_000_000||/<!DOCTYPE|<!ENTITY/i.test(xml)||!/^\s*(?:<\?xml[^>]*>\s*)?<jobs[\s>]/.test(xml)||!xml.trimEnd().endsWith('</jobs>'))throw new Error('Feed Empregando Brasil incompleto ou inválido.');
  const items:Record<string,string>[]=[],stack:string[]=[];let item:Record<string,string>|null=null;
  new Parser({onopentag(name){stack.push(name);if(name==='job')item={};},ontext(value){if(item&&stack.at(-2)==='job'){const key=stack.at(-1)!;item[key]=(item[key]||'')+value;}},onclosetag(name){if(name==='job'&&item){items.push(item);item=null;}stack.pop();}},{xmlMode:true,decodeEntities:true}).end(xml);
  if(!items.length||items.length>30_000)throw new Error('Feed sem anúncios válidos ou acima do orçamento.');
  return items;
}
export function normalizeEmpregando(raw:Record<string,string>,observedAt:string):JobPost|null{
  const externalId=raw.id?.trim(),title=plainJobHtml(raw.title||''),city=plainJobHtml(raw.city||''),state=(raw.state||'').trim().toUpperCase(),url=empregandoUrl(raw.url);
  const description=plainJobHtml(raw.description||''),published=Date.parse(raw.published||'');
  if(!/^[a-zA-Z0-9_-]{1,100}$/.test(externalId||'')||!title||title.length>500||!city||city.length>200||!UF.has(state)||!url||!description||description.length>200_000||!Number.isFinite(published)||published>Date.parse(observedAt))return null;
  const company=plainJobHtml(raw.company||'').trim().slice(0,500)||null;
  const lines=description.split(/\n+/).map(normalizeJobText);
  const workMode=lines.includes('hibrido')?'Híbrido':lines.includes('remoto')?'Remoto':lines.includes('presencial')?'Presencial':null;
  const hash=createHash('sha256').update('empregando-br:'+externalId).digest('hex');
  const id=`${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
  const category=jobCategory({title});
  return {id,externalId,title,company,location:city+', '+state,locationDetails:{addressLocality:city,addressRegion:state,addressCountry:'BR'},workMode,
    ...(workMode==='Remoto'?{applicantCountries:['BR']}:{}),description,applyUrl:url,sourceUrl:url,sourceName:'Empregando Brasil',tags:category==='Outras áreas'?[]:[category],category,
    status:'published',featured:false,publishedAt:new Date(published).toISOString(),publicationDateIsOriginal:false,
    createdAt:observedAt,updatedAt:new Date(published).toISOString(),fetchedAt:observedAt,descriptionIsSnippet:false,descriptionHash:createHash('sha256').update(description).digest('hex')};
}
export function empregandoCatalog(xml:string,now=new Date()):EmpregandoCatalog{
  const items=parseEmpregandoXml(xml),jobs=new Map<string,JobPost>(),sourceSnapshot=createHash('sha256').update(xml).digest('hex');
  for(const raw of items){const job=normalizeEmpregando(raw,now.toISOString());if(job)jobs.set(job.id,{...job,sourceSnapshot});}
  if(!jobs.size)throw new Error('Feed sem anúncios utilizáveis.');
  return {version:1,provider:'Empregando Brasil',fetchedAt:now.toISOString(),jobs:[...jobs.values()],received:items.length,excluded:items.length-jobs.size,complete:true,sourceSnapshot};
}
export async function fetchEmpregandoCatalog(request:typeof fetch=fetch,now=new Date()){
  const response=await request('https://empregandobrasil.com.br/feeds/partners/jobs.xml',{headers:{Accept:'application/xml'},redirect:'error',signal:AbortSignal.timeout(22_000)});
  if(!response.ok||!response.body)throw new Error('Feed Empregando Brasil indisponível.');
  const reader=response.body.getReader(),decoder=new TextDecoder();let xml='',bytes=0;
  for(;;){const item=await reader.read();if(item.done)break;bytes+=item.value.byteLength;if(bytes>32_000_000){await reader.cancel();throw new Error('Feed acima do orçamento.');}xml+=decoder.decode(item.value,{stream:true});}
  return empregandoCatalog(xml+decoder.decode(),now);
}
function valid(value:EmpregandoCatalog|null):value is EmpregandoCatalog{
  return !!value&&value.version===1&&value.provider==='Empregando Brasil'&&Number.isFinite(Date.parse(value.fetchedAt))&&/^[a-f0-9]{64}$/.test(value.sourceSnapshot)&&Array.isArray(value.jobs)&&value.jobs.length<=30_000&&value.jobs.every(job=>job.sourceName==='Empregando Brasil'&&empregandoUrl(job.applyUrl)&&job.sourceSnapshot===value.sourceSnapshot);
}
export async function saveEmpregandoCatalog(catalog:EmpregandoCatalog){
  if(!valid(catalog))throw new Error('Catálogo inválido.');
  // Keep descriptions out of discovery responses and the historical search index.
  const shards=Array.from({length:16},()=>({} as Record<string,JobPost>));
  for(const job of catalog.jobs)shards[parseInt(job.id[0],16)][job.id]=job;
  for(let offset=0;offset<16;offset+=4)await Promise.all(shards.slice(offset,offset+4).map((shard,index)=>writeJobsObject(`${ROOT}/snapshots/${catalog.sourceSnapshot}/${(offset+index).toString(16)}.json`,shard)));
  const index={...catalog,jobs:catalog.jobs.map(job=>({...job,description:null,descriptionNeedsLoading:true}))};
  await rememberCatalog(index);await writeJobsObject(`${ROOT}/catalog-v1.json`,index);
  return index;
}
export async function getEmpregandoDetail(job:JobPost):Promise<JobPost>{
  if(job.sourceName!=='Empregando Brasil'||!/^[a-f0-9]{64}$/.test(job.sourceSnapshot||''))throw new Error('Referência de descrição inválida.');
  const shard=await readImmutableJobsObject<Record<string,JobPost>>(`${ROOT}/snapshots/${job.sourceSnapshot}/${job.id[0]}.json`);
  const detail=shard?.[job.id];if(!detail||detail.id!==job.id||detail.applyUrl!==job.applyUrl||!detail.description)throw new RequestSecurityError(503,'Não foi possível carregar a descrição da vaga.');
  return {...detail,...job,description:job.description||detail.description,descriptionNeedsLoading:false};
}
let memory:EmpregandoCatalog|null=null,until=0,inflight:Promise<EmpregandoCatalog>|null=null;
export async function getEmpregandoCatalog():Promise<EmpregandoCatalog>{
  if(memory&&Date.now()<until)return memory;if(inflight)return inflight;
  inflight=(async()=>{
    const value=await readPublicJobsObject<EmpregandoCatalog>(`${ROOT}/catalog-v1.json`),cached=valid(value)?value:null,age=cached?Date.now()-Date.parse(cached.fetchedAt):Infinity;
    const previous=()=>{if(cached&&age>=0&&age<48*HOUR)return cached;throw new RequestSecurityError(503,'As vagas Empregando Brasil estão sendo atualizadas.');};
    let catalog:EmpregandoCatalog;
    if(cached&&age>=0&&age<12*HOUR)catalog=cached;
    else{
      const lease=await jobsBucket().upload(`${ROOT}/locks/${Math.floor(Date.now()/(12*HOUR))}.json`,Buffer.from('{}'),{upsert:false,contentType:'application/json'});
      if(lease.error){if(['409','400'].includes(String((lease.error as {statusCode?:string}).statusCode))&&/exist|duplicate/i.test(lease.error.message))catalog=previous();else throw new Error('Falha na atualização Empregando Brasil.');}
      else{try{catalog=await saveEmpregandoCatalog(await fetchEmpregandoCatalog());}catch{catalog=previous();}}
    }
    memory=catalog;until=Math.min(Date.now()+60_000,Date.parse(catalog.fetchedAt)+12*HOUR);return catalog;
  })();try{return await inflight;}finally{inflight=null;}
}
