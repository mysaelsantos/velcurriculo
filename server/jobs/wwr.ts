import {createHash} from 'node:crypto';
import {Parser} from 'htmlparser2';
import type {JobPost} from '../../types.js';
import {plainJobHtml} from './jobicy.js';
import {jobsBucket,readJobsObject,readPublicJobsObject,writeJobsObject,rememberCatalog} from './registry.js';
import {RequestSecurityError} from '../http/requestSecurity.js';

const ROOT='jobs/wwr-br',DAY=86_400_000,REFRESH=6*3_600_000;
export type WwrItem=Record<string,string>;
export type WwrCatalog={version:1;provider:'We Work Remotely';fetchedAt:string;jobs:JobPost[];received:number;excluded:number;complete:true};
export function wwrUrl(value:unknown):string|null{
  try{const url=new URL(String(value));
    return url.protocol==='https:'&&url.hostname==='weworkremotely.com'&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash&&/^\/remote-jobs\/[a-z0-9-]+$/.test(url.pathname)?url.href:null;
  }catch{return null;}
}
export function parseWwrRss(xml:string):WwrItem[]{
  if(xml.length>8_000_000||/<!DOCTYPE|<!ENTITY/i.test(xml))throw new Error('RSS inválido.');
  const items:WwrItem[]=[],stack:string[]=[];let item:WwrItem|null=null;
  const parser=new Parser({
    onopentag(name){stack.push(name);if(name==='item')item={};},
    ontext(value){if(item&&stack.at(-2)==='item'){const field=stack.at(-1)!;item[field]=(item[field]||'')+value;}},
    onclosetag(name){if(name==='item'&&item){items.push(item);item=null;}stack.pop();},
  },{xmlMode:true,decodeEntities:true});
  parser.end(xml);
  if(!/<rss[\s>]/i.test(xml)||!/<\/rss>\s*$/i.test(xml)||items.length>2000)throw new Error('RSS incompleto.');
  return items;
}
export function wwrBrazilEligibility(item:WwrItem):boolean{
  const country=plainJobHtml(item.country||'').trim();
  // A specific country list takes precedence over the generic region label.
  if(country)return /\b(?:Brazil|Brasil)\b/i.test(country);
  const region=(item.region||'').trim().toLowerCase();
  return ['anywhere in the world','worldwide','brazil','brasil','latam','latin america','south america','remote - americas'].includes(region);
}
export function wwrLocationConflict(item:WwrItem):boolean{
  const description=plainJobHtml(item.description||'');
  // The RSS sometimes says "Anywhere" for a country-restricted vacancy. Such
  // contradictory records need review; they must not be sent to Google as BR.
  const content=(item.title+'\n'+description).replace(/\*\*/g,'');
  if(/Headquarters:[^\n]*\b(?:remote[^\n]*(?:Mexico|Hong Kong|Germany)|(?:Mexico|Hong Kong|Germany)[^\n]*remote)\b/i.test(content))return true;
  return /\b(?:must|need to|required to) (?:be |live |reside )|\bonly (?:hiring|residents|candidates|applicants)\b|\b(?:authorized|authorization|eligible) to work in\b|\b(?:hiring|based|located|residing) in (?:the )?(?:US|UK|USA|United States|United Kingdom|Canada|Europe|India|Philippines|Mexico|Hong Kong|Germany)\b|\b(?:US|USA|UK|United States|United Kingdom|Canada|India|Philippines)\b[^\n]{0,15}\b(?:remote|based|only|residents?)\b|\bremote\b[^\n]{0,15}\b(?:US|USA|UK|United States|United Kingdom|Canada|Europe|India|Philippines|Mexico|Hong Kong|Germany)\b|\b(?:hybrid|on[- ]?site|Saudi National|EMEA|APAC|talent pool)\b|join the network|application to join|\bEST[-–]PST\b/i.test(content);
}
export function normalizeWwr(item:WwrItem,observedAt:string):JobPost|null{
  if(!wwrBrazilEligibility(item)||wwrLocationConflict(item))return null;
  const applyUrl=wwrUrl(item.link),separator=(item.title||'').indexOf(':');
  const company=plainJobHtml((item.title||'').slice(0,separator)).trim(),title=plainJobHtml((item.title||'').slice(separator+1)).trim();
  const description=plainJobHtml(item.description||''),date=Date.parse(item.pubDate||'');
  if(!applyUrl||separator<1||!company||!title||company.length>500||title.length>500||!description||description.length>200_000||!Number.isFinite(date))return null;
  const hash=createHash('sha256').update('wwr:'+applyUrl).digest('hex');
  const id=`${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
  const employment:Record<string,string>={'full-time':'FULL_TIME','part-time':'PART_TIME',contract:'CONTRACTOR'};
  return {id,title,company,description,applyUrl,sourceUrl:applyUrl,externalId:applyUrl.split('/').at(-1),sourceName:'We Work Remotely',
    status:'published',featured:false,tags:[item.category,item.type].filter(Boolean),
    location:'Brasil · Remoto',workMode:'Remoto',applicantCountries:['BR'],employmentType:employment[(item.type||'').toLowerCase()],
    publishedAt:new Date(date).toISOString(),createdAt:observedAt,updatedAt:new Date(date).toISOString(),fetchedAt:observedAt,descriptionIsSnippet:false};
}
export function wwrCatalog(xml:string,now=new Date()):WwrCatalog{
  const items=parseWwrRss(xml),jobs=new Map<string,JobPost>();
  for(const item of items){const job=normalizeWwr(item,now.toISOString());if(job)jobs.set(job.id,job);}
  return {version:1,provider:'We Work Remotely',fetchedAt:now.toISOString(),jobs:[...jobs.values()],received:items.length,excluded:items.length-jobs.size,complete:true};
}
export async function fetchWwrCatalog(request:typeof fetch=fetch,now=new Date()):Promise<WwrCatalog>{
  const response=await request('https://weworkremotely.com/remote-jobs.rss',{headers:{Accept:'application/rss+xml, application/xml'},redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw new Error('RSS WWR indisponível.');
  return wwrCatalog(await response.text(),now);
}
function valid(value:WwrCatalog|null):value is WwrCatalog{
  return !!value&&value.version===1&&value.provider==='We Work Remotely'&&Number.isFinite(Date.parse(value.fetchedAt))&&Array.isArray(value.jobs)&&value.jobs.length<=2000&&value.jobs.every(job=>job.sourceName==='We Work Remotely'&&wwrUrl(job.applyUrl)&&job.descriptionIsSnippet===false);
}
export async function saveWwrCatalog(catalog:WwrCatalog){
  if(!valid(catalog))throw new Error('Catálogo WWR inválido.');
  await rememberCatalog(catalog);await writeJobsObject(`${ROOT}/catalog-v1.json`,catalog);
}
let memory:WwrCatalog|null=null,until=0,inflight:Promise<WwrCatalog>|null=null;
export async function getWwrCatalog():Promise<WwrCatalog>{
  if(memory&&Date.now()<until)return memory;
  if(inflight)return inflight;
  inflight=(async()=>{
    const value=await readPublicJobsObject<WwrCatalog>(`${ROOT}/catalog-v1.json`),cached=valid(value)?value:null;
    const age=cached?Date.now()-Date.parse(cached.fetchedAt):Infinity;
    const previous=()=>{if(cached&&age>=0&&age<2*DAY)return cached;throw new RequestSecurityError(503,'As vagas WWR estão sendo atualizadas.');};
    let catalog:WwrCatalog;
    if(cached&&age>=0&&age<REFRESH)catalog=cached;
    else{
      const lease=await jobsBucket().upload(`${ROOT}/locks/${Math.floor(Date.now()/REFRESH)}.json`,Buffer.from('{}'),{upsert:false,contentType:'application/json'});
      if(lease.error){
        if(['409','400'].includes(String((lease.error as {statusCode?:string}).statusCode))&&/exist|duplicate/i.test(lease.error.message))catalog=previous();
        else throw new RequestSecurityError(503,'Não foi possível atualizar as vagas WWR.');
      }else{try{catalog=await fetchWwrCatalog();await saveWwrCatalog(catalog);}catch{catalog=previous();}}
    }
    memory=catalog;until=Math.min(Date.now()+60_000,Date.parse(catalog.fetchedAt)+REFRESH);return catalog;
  })();
  try{return await inflight;}finally{inflight=null;}
}
