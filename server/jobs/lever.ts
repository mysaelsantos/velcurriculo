import {createHash} from 'node:crypto';
import {Parser} from 'htmlparser2';
import type {JobPost} from '../../types.js';
import type {EmployerBoard,EmployerRegistry} from './employers.js';
import {plainJobHtml} from './jobicy.js';
import {jobCategory} from '../../shared/jobCategories.js';
import {salaryFromBounds,salaryLabel,confirmedEmploymentType} from './structuredMetadata.js';
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const text=(value:unknown)=>typeof value==='string'?plainJobHtml(value):'';
const normal=(value:string)=>text(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
type DateEvidence={datePosted:string;validThrough?:string};
export function leverJobUrl(value:unknown,board:EmployerBoard,id:string,apply=false){
  try{const url=new URL(String(value));return UUID.test(id)&&url.origin==='https://jobs.lever.co'&&!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname===`/${board.token}/${id}${apply?'/apply':''}`?url.href:null;}catch{return null;}
}
export function leverCandidate(raw:any,board:EmployerBoard){
  return !!raw&&UUID.test(raw.id)&&typeof raw.text==='string'&&raw.text.length>0&&raw.text.length<=500&&!/banco de talentos|talent pool|general (?:interest|application)|future opportunities/i.test(raw.text)&&raw.country==='BR'&&Number.isSafeInteger(raw.createdAt)&&raw.createdAt>0&&raw.createdAt<8640000000000000&&!!leverJobUrl(raw.hostedUrl,board,raw.id)&&!!leverJobUrl(raw.applyUrl,board,raw.id,true);
}
/** Only an exact original employer page can certify the creation timestamp as
 * datePosted. An API creation date alone is not publication evidence. */
export function leverDateEvidence(html:string,raw:any,board:EmployerBoard,at:string):DateEvidence|null{
  if(!leverCandidate(raw,board)||Buffer.byteLength(html)>1500000)return null;
  let canonical='',script='',inside=false,matchingApplication=false;const postings:any[]=[];
  new Parser({onopentag(name,attrs){if(name==='link'&&attrs.rel==='canonical')canonical=attrs.href||'';if(name==='a'&&attrs.href){try{if(new URL(attrs.href,'https://jobs.lever.co').href===raw.applyUrl)matchingApplication=true;}catch{}}if(name==='script'&&attrs.type==='application/ld+json'){inside=true;script='';}},ontext(value){if(inside)script+=value;},onclosetag(name){if(name==='script'&&inside){inside=false;try{const data=JSON.parse(script);for(const row of Array.isArray(data)?data:Array.isArray(data['@graph'])?data['@graph']:[data])if(row?.['@type']==='JobPosting')postings.push(row);}catch{}}}}).end(html);
  if(canonical?canonical!==raw.hostedUrl:!matchingApplication)return null;
  const posting=postings.find(row=>normal(row.title||'')===normal(raw.text)&&normal(row.hiringOrganization?.name||'')===normal(board.company));
  const date=posting?.datePosted;
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date!==new Date(raw.createdAt).toISOString().slice(0,10)||Date.parse(date)>Date.parse(at))return null;
  if(posting.validThrough!==undefined&&(!Number.isFinite(Date.parse(posting.validThrough))||Date.parse(posting.validThrough)<=Date.parse(at)))return null;
  return {datePosted:date,...(posting.validThrough?{validThrough:posting.validThrough}:{})};
}
export function normalizeLeverJob(raw:any,board:EmployerBoard,evidence:DateEvidence,at:string):JobPost|null{
  if(!leverCandidate(raw,board)||!/^\d{4}-\d{2}-\d{2}$/.test(evidence.datePosted)||!Number.isFinite(Date.parse(evidence.datePosted))||new Date(evidence.datePosted).toISOString().slice(0,10)!==evidence.datePosted||evidence.datePosted!==new Date(raw.createdAt).toISOString().slice(0,10)||Date.parse(evidence.datePosted)>Date.parse(at))return null;
  const title=text(raw.text),location=text(raw.categories?.location),workMode=raw.workplaceType==='remote'?'Remoto':raw.workplaceType==='hybrid'?'Híbrido':raw.workplaceType==='on-site'?'Presencial':null;
  const description=text([raw.description,...(Array.isArray(raw.lists)?raw.lists.flatMap((list:any)=>[list.text,list.content]):[]),raw.additional].filter(value=>typeof value==='string').join('\n\n'));
  if(!location||description.length<100||description.length>200000||typeof raw.description!=='string'||!Array.isArray(raw.lists)||raw.lists.some((list:any)=>typeof list?.content!=='string')||(raw.additional!==undefined&&raw.additional!==null&&typeof raw.additional!=='string'))return null;
  const physical=workMode!=='Remoto'&&!/brazil|brasil|remote|remoto|multiple|various|[;|/]/i.test(location)?location.split(',')[0].trim():null;
  const hash=createHash('sha256').update('lever:'+board.token+':'+raw.id).digest('hex'),category=jobCategory({title});
  const baseSalary=salaryFromBounds(raw.salaryRange?.currency,raw.salaryRange?.interval,raw.salaryRange?.min,raw.salaryRange?.max),employmentType=confirmedEmploymentType(raw.categories?.commitment);
  return {id:`${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`,externalId:'lever-'+board.token+':'+raw.id,
    title,company:board.company,description,descriptionIsSnippet:false,descriptionNeedsLoading:false,descriptionHash:createHash('sha256').update(description).digest('hex'),
    location,workMode,...(workMode==='Remoto'?{applicantCountries:['BR']}:physical?{locationDetails:{addressLocality:physical,addressCountry:'BR'}}:{}),
    ...(baseSalary?{baseSalary,salary:salaryLabel(baseSalary)}:{}),...(employmentType?{employmentType}:{}),
    sourceName:'Lever',sourceUrl:raw.hostedUrl,applyUrl:raw.applyUrl,originName:board.company,publishedAt:evidence.datePosted,publicationDateIsOriginal:true,...(evidence.validThrough?{validThrough:evidence.validThrough}:{}),
    createdAt:at,updatedAt:evidence.datePosted,fetchedAt:at,status:'published',featured:false,tags:category==='Outras áreas'?[]:[category],category};
}
async function limitedText(response:Response,max:number){
  if(!response.ok||!response.body||Number(response.headers.get('content-length'))>max)throw Object.assign(Error('employer-feed-unavailable'),{retryAt:sourceRetryAt(response)});
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error('employer-feed-size');}chunks.push(value);}
  return Buffer.concat(chunks).toString('utf8');
}
function sourceRetryAt(response:Response){
  if(![401,403,429].includes(response.status))return undefined;
  const header=response.headers.get('retry-after')||'',seconds=Number(header),parsed=header&&Number.isFinite(seconds)?Date.now()+seconds*1000:Date.parse(header);
  return new Date(Math.max(Date.now()+60000,Number.isFinite(parsed)?parsed:Date.now()+3600000)).toISOString();
}
export async function fetchLeverBoard(board:EmployerBoard,registry:EmployerRegistry,at:string,deadline:number,request:typeof fetch=fetch){
  const all=JSON.parse(await limitedText(await request('https://api.lever.co/v0/postings/'+board.token+'?mode=json',{redirect:'error',signal:AbortSignal.timeout(10000)}),12000000));
  if(!Array.isArray(all)||all.length>1500||all.some(raw=>!UUID.test(raw?.id||''))||new Set(all.map(raw=>raw.id)).size!==all.length)throw Error('employer-feed-incomplete');
  const candidates=all.filter(raw=>leverCandidate(raw,board)),jobs:JobPost[]=[],waiting:any[]=[];
  const previous=new Map(Object.values(registry.entries).filter(entry=>entry.job.sourceName==='Lever'&&entry.job.externalId?.startsWith('lever-'+board.token+':')).map(entry=>[entry.job.externalId!.split(':')[1],entry.job]));
  for(const raw of candidates){const old=previous.get(raw.id);let job:JobPost|null=null;
    if(old?.publicationDateIsOriginal===true&&old.company===board.company&&old.sourceUrl===raw.hostedUrl&&old.publishedAt?.slice(0,10)===new Date(raw.createdAt).toISOString().slice(0,10))job=normalizeLeverJob(raw,board,{datePosted:old.publishedAt,...(old.validThrough?{validThrough:old.validThrough}:{})},at);
    if(job)jobs.push(job);else waiting.push(raw);
  }
  const attempts={...(registry.boards[board.token]?.evidenceAttempts||{})};
  waiting.sort((a,b)=>Date.parse(attempts[a.id]||'1970-01-01')-Date.parse(attempts[b.id]||'1970-01-01'));
  let lookedUp=0,retryAt:string|undefined;
  for(let offset=0;offset<waiting.length&&lookedUp<8;offset+=4){
    if(Date.now()+8000>deadline)break;
    const batch=waiting.slice(offset,offset+Math.min(4,8-lookedUp)).filter(raw=>!attempts[raw.id]||Date.parse(at)-Date.parse(attempts[raw.id])>=3600000);if(!batch.length)continue;
    lookedUp+=batch.length;
    await Promise.all(batch.map(async raw=>{attempts[raw.id]=at;try{const html=await limitedText(await request(raw.hostedUrl,{redirect:'error',signal:AbortSignal.timeout(6000)}),1500000),evidence=leverDateEvidence(html,raw,board,at),job=evidence?normalizeLeverJob(raw,board,evidence,at):null;if(job){jobs.push(job);delete attempts[raw.id];}}catch(error){const pause=(error as {retryAt?:string})?.retryAt;if(pause&&(!retryAt||pause>retryAt))retryAt=pause;}}));
    if(retryAt)break;
  }
  const ids=new Set(all.map(raw=>String(raw.id)));for(const id of Object.keys(attempts))if(!ids.has(id))delete attempts[id];
  return {jobs,observedIds:ids,received:all.length,excluded:all.length-candidates.length,pending:candidates.length-jobs.length,evidenceAttempts:attempts,lookedUp,retryAt};
}
