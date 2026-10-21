import {createHash} from 'node:crypto';
import {parseDocument} from 'htmlparser2';
import {findAll,textContent,getOuterHTML} from 'domutils';
import type {JobPost} from '../../types.js';
import type {EmployerBoard,EmployerRegistry} from './employers.js';
import {plainJobHtml} from './jobicy.js';
import {sourceText} from './sourceHttp.js';
import {jobCategory} from '../../shared/jobCategories.js';
import {sourceAddressDetails} from './sourceAddress.js';
import {salaryFromJsonLd,salaryLabel,confirmedEmploymentType} from './structuredMetadata.js';
const normal=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const UF=new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
const publicOpening=(row:RecrutaiListing)=>!/(?:\[\s*(?:interna|internal)\s*\]|\b(?:vaga|oportunidade|recrutamento)\s+interna\b|banco de talentos|talent pool|general (?:interest|application)|future opportunities)/i.test(row.title);
export function recrutaiUrl(board:EmployerBoard,code:string){
 if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(board.token)||!/^\w{6}$/.test(code))throw Error('recrutai-identity');
 return `https://${board.token}.jobs.recrut.ai/job/${code}`;
}
export type RecrutaiListing={code:string;title:string;city:string;region:string};
/** The employer's own browser uses this complete, unfiltered HTML feed. */
export function recrutaiListings(html:string):RecrutaiListing[]{
 const doc=parseDocument(html),rows:RecrutaiListing[]=[];let city='',region='',expected=0;
 const visit=(nodes:any[])=>{for(const node of nodes){if(node.type==='tag'&&node.name==='h4'){
   const heading=textContent(node).replace(/\s+/g,' ').trim(),count=heading.match(/^(?:Vagas operadas por Recrutadores Digitais|Demais vagas)\s*\((\d+)\)$/);
   if(count)expected+=Number(count[1]);
   const place=heading.match(/^(.+?)\s*\/\s*([A-Z]{2})\s+\d+$/);if(place){city=place[1].trim();region=place[2];}
  }
  if(node.type==='tag'&&node.name==='a'&&/^job\/[A-Za-z0-9_]{6}$/.test(node.attribs.href||'')){
   const code=node.attribs.href.split('/')[1],container=node.parent,heading=findAll((n:any)=>n.type==='tag'&&n.name==='h5',container?.children||[])[0];
   const title=(heading?textContent(heading).replace(new RegExp('^\\s*'+code+'\\s*'),''):textContent(node)).replace(/\s+/g,' ').trim();
   if(!title||!city||!UF.has(region))throw Error('recrutai-list-identity:'+code+':'+city+':'+region);rows.push({code,title,city,region});
  }
  if(node.children)visit(node.children);
 }};visit(doc.children);
 if(expected!==rows.length||expected>1500||new Set(rows.map(r=>r.code)).size!==rows.length)throw Error('recrutai-feed-incomplete');
 if(!expected&&!/nenhuma vaga|n[aã]o (?:há|existem) vagas/i.test(textContent(doc)))throw Error('recrutai-empty-unconfirmed');
 return rows;
}
export function normalizeRecrutai(html:string,row:RecrutaiListing,board:EmployerBoard,at:string):JobPost|null{
 if(!publicOpening(row))return null;
 const doc=parseDocument(html),nodes=findAll((n:any)=>n.type==='script'&&n.attribs.type==='application/ld+json',doc.children);
 const schemas=nodes.flatMap(n=>{try{const value=JSON.parse(textContent(n));return Array.isArray(value)?value:value['@graph']||[value];}catch{return [];}}).filter(p=>p?.['@type']==='JobPosting');
 if(schemas.length>1)return null;const p=schemas[0],a=p?.jobLocation?.address;
 const inputs=findAll((n:any)=>n.type==='tag'&&n.name==='input'&&n.attribs.name==='inputJobCode'&&n.attribs.value===row.code,doc.children);
 const headingMatches=findAll((n:any)=>n.type==='tag'&&n.name==='h3',doc.children).some(n=>normal(textContent(n))===normal(row.title+' '+row.code));
 const active=inputs.some((n:any)=>n.parent?.name==='form'&&n.parent.attribs.action==='/job-apply/'&&findAll((b:any)=>b.type==='tag'&&b.name==='button'&&b.attribs.type==='submit'&&b.attribs.disabled===undefined,n.parent.children).length);
 const visible=plainJobHtml(html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,''));
 if(!p){
  // A page without JobPosting may still be a real open advertisement. Retain
  // its visible full text, but do not manufacture an original date or address.
  const pageTitle=findAll((n:any)=>n.type==='tag'&&n.name==='title',doc.children).map(textContent).join(' ');
  let body=inputs[0]?.parent?.nextSibling;while(body&&body.type==='text')body=body.nextSibling;
  const description=body?.type==='tag'&&body.name==='div'?plainJobHtml(getOuterHTML(body)):'';
  if(!active||!headingMatches||normal(pageTitle)!==normal(`${board.company} - [${row.code}] ${row.title}`)||description.length<100||description.length>200000)return null;
  const hash=createHash('sha256').update('recrutai:'+board.token+':'+row.code).digest('hex'),category=jobCategory({title:row.title}),url=recrutaiUrl(board,row.code);
  return {id:`${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`,externalId:'recrutai-'+board.token+':'+row.code,
    title:row.title,company:board.company,description,descriptionIsSnippet:false,descriptionNeedsLoading:false,descriptionHash:createHash('sha256').update(description).digest('hex'),publishedAt:null,publicationDateIsOriginal:false,
    location:row.city+', '+row.region,workMode:null,sourceName:'Recrut.ai',originName:board.company,sourceUrl:url,applyUrl:url,fetchedAt:at,createdAt:at,updatedAt:at,category,tags:category==='Outras áreas'?[]:[category],status:'published',featured:false};
 }
 const description=typeof p.description==='string'?plainJobHtml(p.description):'',published=Date.parse(p.datePosted||''),expiry=p.validThrough?Date.parse(p.validThrough):null;
 if(!active||!headingMatches||normal(p.title||'')!==normal(row.title)||normal(p.hiringOrganization?.name||'')!==normal(board.company)||p.identifier?.value!==board.companyId
  ||description.length<100||description.length>200000||!normal(visible).includes(normal(description))||!visible.includes(row.code)
  ||!Number.isFinite(published)||published>Date.parse(at)||expiry!==null&&(!Number.isFinite(expiry)||expiry<=Date.parse(at))
  ||a?.addressCountry!=='BR'||normal(a.addressLocality||'')!==normal(row.city)||a.addressRegion!==row.region)return null;
 const hash=createHash('sha256').update('recrutai:'+board.token+':'+row.code).digest('hex'),url=recrutaiUrl(board,row.code),title=plainJobHtml(p.title),category=jobCategory({title});
 const mode=/\bPresencial\b/.test(visible)?'Presencial':/\bH[ií]brido\b/.test(visible)?'Híbrido':null,baseSalary=salaryFromJsonLd(p.baseSalary),employmentType=confirmedEmploymentType(p.employmentType);
 return {id:`${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`,externalId:'recrutai-'+board.token+':'+row.code,
 title,company:board.company,description,descriptionIsSnippet:false,descriptionNeedsLoading:false,descriptionHash:createHash('sha256').update(description).digest('hex'),
 publishedAt:new Date(published).toISOString(),publicationDateIsOriginal:true,...(expiry!==null?{validThrough:new Date(expiry).toISOString()}:{}),
 location:a.addressLocality+', '+a.addressRegion,locationDetails:{addressLocality:a.addressLocality,addressRegion:a.addressRegion,addressCountry:'BR',...sourceAddressDetails(a)},workMode:mode,
 ...(employmentType?{employmentType}:{}),...(baseSalary?{baseSalary,salary:salaryLabel(baseSalary)}:{}),sourceName:'Recrut.ai',originName:board.company,sourceUrl:url,applyUrl:url,
 fetchedAt:at,createdAt:at,updatedAt:new Date(published).toISOString(),category,tags:category==='Outras áreas'?[]:[category],status:'published',featured:false};
}
export async function fetchRecrutaiBoard(board:EmployerBoard,registry:EmployerRegistry,at:string,deadline:number,request:typeof fetch=fetch){
 recrutaiUrl(board,'AAAAAA');if(!/^[a-f0-9-]{36}$/.test(board.companyId||''))throw Error('recrutai-company');
 const body=JSON.parse(await sourceText(await request(`https://${board.token}.jobs.recrut.ai/company/public-jobs/*/*/*/*/?search=`,{redirect:'error',signal:AbortSignal.timeout(8000)}),5_000_000));
 if(typeof body.html!=='string')throw Error('recrutai-feed');const allListings=recrutaiListings(body.html),listings=allListings.filter(publicOpening),observedIds=new Set(allListings.map(r=>r.code));
 const old=new Map(Object.values(registry.entries).filter(e=>e.job.externalId?.startsWith('recrutai-'+board.token+':')).map(e=>[e.job.externalId!.split(':')[1],e.job]));
 const attempts={...(registry.boards[board.token]?.evidenceAttempts||{})},detailChecks={...(registry.boards[board.token]?.detailVersion===1?registry.boards[board.token]?.detailChecks||{}:{})},jobs=new Map<string,JobPost>(),attempted=new Set<string>();let lookedUp=0,retryAt:string|undefined;
 for(const row of listings){const previous=old.get(row.code);if(previous&&previous.status==='published'&&Date.parse(at)-Date.parse(detailChecks[row.code]||'')<24*3600_000&&normal(previous.title)===normal(row.title)&&normal(previous.locationDetails?.addressLocality||'')===normal(row.city))jobs.set(row.code,{...previous,fetchedAt:at});}
 const waiting=listings.filter(r=>!jobs.has(r.code)&&(!attempts[r.code]||Date.parse(at)-Date.parse(attempts[r.code])>=3600_000)).sort((a,b)=>Number(normal(b.city)==='nova serrana')-Number(normal(a.city)==='nova serrana')||Date.parse(attempts[a.code]||'1970-01-01')-Date.parse(attempts[b.code]||'1970-01-01'));
 for(let offset=0;offset<waiting.length&&lookedUp<20;offset+=4){if(Date.now()+8000>deadline)break;
  const batch=waiting.slice(offset,offset+Math.min(4,20-lookedUp));lookedUp+=batch.length;
  await Promise.all(batch.map(async row=>{attempted.add(row.code);attempts[row.code]=at;try{const html=await sourceText(await request(recrutaiUrl(board,row.code),{redirect:'error',signal:AbortSignal.timeout(6000)}));const job=normalizeRecrutai(html,row,board,at);if(job){jobs.set(row.code,job);detailChecks[row.code]=at;delete attempts[row.code];}else delete detailChecks[row.code];}
   catch(error){const failure=error as {retryAt?:string;status?:number};if(failure.retryAt)retryAt=failure.retryAt;if(failure.status===404||failure.status===410)observedIds.delete(row.code);else{const previous=old.get(row.code);if(previous)jobs.set(row.code,previous);}}}));if(retryAt)break;
 }
 // Unprocessed old records keep their previous confirmation until their turn;
 // the per-run work bound must not close an otherwise still observed posting.
 for(const row of listings){const previous=old.get(row.code);if(!jobs.has(row.code)&&!attempted.has(row.code)&&previous?.status==='published'&&normal(previous.title)===normal(row.title)&&normal(previous.locationDetails?.addressLocality||'')===normal(row.city))jobs.set(row.code,previous);}
 for(const code of Object.keys(attempts))if(!observedIds.has(code))delete attempts[code];for(const code of Object.keys(detailChecks))if(!observedIds.has(code))delete detailChecks[code];
 return {jobs:[...jobs.values()],received:allListings.length,observedIds,excluded:allListings.length-listings.length,pending:listings.filter(r=>!jobs.has(r.code)||Date.parse(at)-Date.parse(detailChecks[r.code]||'1970-01-01')>=24*3600_000).length,evidenceAttempts:attempts,detailChecks,detailVersion:1,lookedUp,retryAt};
}
