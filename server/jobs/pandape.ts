import {createHash} from 'node:crypto';
import {parseDocument} from 'htmlparser2';
import {findAll,textContent,getOuterHTML} from 'domutils';
import type {JobPost} from '../../types.js';
import type {EmployerBoard,EmployerRegistry} from './employers.js';
import {plainJobHtml} from './jobicy.js';
import {sourceText} from './sourceHttp.js';
import {salaryFromJsonLd,salaryLabel,confirmedEmploymentType} from './structuredMetadata.js';
import {sourceAddressDetails} from './sourceAddress.js';
import {jobCategory} from '../../shared/jobCategories.js';
const normal=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const hasClass=(node:any,name:string)=>(node.attribs?.class||'').split(/\s+/).includes(name);
export function pandapeUrl(board:EmployerBoard,id?:string){
 if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(board.token)||id!==undefined&&!/^[1-9]\d{0,9}$/.test(id))throw Error('pandape-identity');
 return `https://${board.token}.pandape.infojobs.com.br/`+(id?'Detail/'+id:'');
}
export type PandapeListing={id:string;title:string;location:string};
export function pandapeListings(html:string):PandapeListing[]{
 const doc=parseDocument(html);return findAll((n:any)=>n.name==='a'&&hasClass(n,'card-vacancy'),doc.children).map((n:any)=>{
  const id=(n.attribs.href||'').match(/^\/Detail\/([1-9]\d{0,9})$/)?.[1],title=findAll((h:any)=>h.name==='h3',n.children).map(textContent).join(' ').trim(),icon=findAll((i:any)=>i.name==='i'&&hasClass(i,'icon-location-pin-1'),n.children)[0];
  const location=icon?.parent?.parent?textContent(icon.parent.parent).replace(/\s+/g,' ').trim():'';
  if(!id||!title||title.length>500||!location||location.length>300)throw Error('pandape-list-identity');return {id,title,location};
 });
}
const months:Record<string,string>={jan:'01',janeiro:'01',fev:'02',fevereiro:'02',mar:'03',marco:'03',abr:'04',abril:'04',mai:'05',maio:'05',jun:'06',junho:'06',jul:'07',julho:'07',ago:'08',agosto:'08',set:'09',setembro:'09',out:'10',outubro:'10',nov:'11',novembro:'11',dez:'12',dezembro:'12'};
const validDay=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
/** Visible employer publication dates may precede republication in its schema.
 * Preserve the earliest confirmed employer date; never date the job as today. */
function publicationDay(tags:string[],schemaDate:unknown,at:string){
 if(typeof schemaDate!=='string'||!validDay(schemaDate.slice(0,10))||Date.parse(schemaDate.slice(0,10))>Date.parse(at))return null;
 const days=[schemaDate.slice(0,10)];for(const tag of tags){const m=normal(tag).match(/^(\d{1,2}) ([a-z]+) (\d{4})$/);if(m&&months[m[2]]){const day=`${m[3]}-${months[m[2]]}-${m[1].padStart(2,'0')}`;if(!validDay(day)||Date.parse(day)>Date.parse(at))return null;days.push(day);}}
 return days.sort()[0];
}
export function normalizePandape(html:string,row:PandapeListing,board:EmployerBoard,at:string):JobPost|null{
 const url=pandapeUrl(board,row.id),scope=board.locationFilter;if(!scope||normal(row.location)!==normal(scope.city+' - '+scope.region))return null;
 const doc=parseDocument(html),scripts=findAll((n:any)=>n.type==='script'&&n.attribs.type==='application/ld+json',doc.children),schemas=scripts.flatMap(n=>{try{const p=JSON.parse(textContent(n));return Array.isArray(p)?p:p['@graph']||[p];}catch{return [];}}).filter(p=>p?.['@type']==='JobPosting');if(schemas.length!==1)return null;
 const p=schemas[0],a=p.jobLocation?.address,heading=findAll((n:any)=>n.name==='h1',doc.children).map(textContent).join(' '),canonical=findAll((n:any)=>n.name==='link'&&n.attribs.rel==='canonical',doc.children)[0]?.attribs.href;
 const body=findAll((n:any)=>n.attribs?.id==='description',doc.children)[0],visible=body?plainJobHtml(getOuterHTML(body)):'',description=typeof p.description==='string'?plainJobHtml(p.description):'';
 const identity=findAll((n:any)=>n.name==='input'&&n.attribs.id==='HdnIdVacancy'&&n.attribs.value===row.id,doc.children).length===1,apply=findAll((n:any)=>n.name==='a'&&n.attribs.href==='/Apply/'+row.id,doc.children).length>0;
 const tags=findAll((n:any)=>hasClass(n,'js_tagText'),doc.children).map(n=>textContent(n).replace(/\s+/g,' ').trim()),publishedAt=publicationDay(tags,p.datePosted,at),expiry=p.validThrough?Date.parse(p.validThrough):null;
 if(!identity||!apply||canonical!==url||normal(p.title||'')!==normal(row.title)||normal(heading)!==normal(row.title)||normal(p.hiringOrganization?.name||'')!==normal(board.company)
  ||!publishedAt||expiry!==null&&!Number.isFinite(expiry)||description.length<100||description.length>100000||!normal(visible).includes(normal(description))
  ||a?.addressCountry!=='BR'||normal(a.addressLocality||'')!==normal(scope.city)||a.addressRegion!==scope.region||/banco de talentos|talent pool|general application|future opportunities/i.test(row.title))return null;
 const hash=createHash('sha256').update('pandape:'+board.token+':'+row.id).digest('hex'),baseSalary=salaryFromJsonLd(p.baseSalary),employmentType=confirmedEmploymentType(p.employmentType),category=jobCategory({title:row.title});
 const mode=tags.find(t=>['Presencial','Híbrido','Remoto'].includes(t))||null;
 return {id:`${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`,externalId:'pandape-'+board.token+':'+row.id,title:row.title,company:board.company,
  description,descriptionIsSnippet:false,descriptionNeedsLoading:false,descriptionHash:createHash('sha256').update(description).digest('hex'),publishedAt,publicationDateIsOriginal:true,
  ...(expiry!==null?{validThrough:new Date(expiry).toISOString()}:{}),...(employmentType?{employmentType}:{}),...(baseSalary?{baseSalary,salary:salaryLabel(baseSalary)}:{}),
  location:scope.city+', '+scope.region,locationDetails:{addressLocality:a.addressLocality,addressRegion:a.addressRegion,addressCountry:'BR',...sourceAddressDetails(a)},workMode:mode,...(mode==='Remoto'?{applicantCountries:['BR']}:{}),
  sourceName:'Pandapé',originName:board.company,sourceUrl:url,applyUrl:url,fetchedAt:at,createdAt:at,updatedAt:publishedAt,category,tags:category==='Outras áreas'?[]:[category],status:expiry!==null&&expiry<=Date.parse(at)?'archived':'published',featured:false};
}
/** The same anonymous, city-filtered POST used by the employer's public board.
 * Complete pagination precedes any closure decisions. No candidate APIs. */
export async function fetchPandapeBoard(board:EmployerBoard,registry:EmployerRegistry,at:string,deadline:number,request:typeof fetch=fetch){
 const root=pandapeUrl(board),scope=board.locationFilter;if(!scope||!Number.isSafeInteger(scope.id)||scope.id<=0)throw Error('pandape-scope');
 const all:PandapeListing[]=[];let expected:number|undefined,complete=false;
 for(let page=1;page<=10;page++){
  if(Date.now()+8000>deadline)throw Error('pandape-feed-deadline');
  const data=JSON.parse(await sourceText(await request(root+'ListVacancies',{method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),headers:{'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','X-Requested-With':'XMLHttpRequest'},body:new URLSearchParams({PageNumber:String(page),PageSize:'20','IdLocation3List[]':String(scope.id)})}),2_000_000));
  if(typeof data.view!=='string'||typeof data.counter!=='string'||typeof data.isLast!=='boolean')throw Error('pandape-feed-format');
  const counterDoc=parseDocument(data.counter),countText=findAll((n:any)=>n.attribs?.id==='MatchSearchTotal',counterDoc.children).map(textContent).join('').trim();if(!/^\d+$/.test(countText))throw Error('pandape-feed-count');const count=Number(countText);
  if(count>200||expected!==undefined&&count!==expected)throw Error('pandape-feed-incomplete');expected=count;const rows=pandapeListings(data.view);all.push(...rows);
  if(new Set(all.map(r=>r.id)).size!==all.length||all.length>count)throw Error('pandape-feed-duplicates');
  if(data.isLast){if(all.length!==count)throw Error('pandape-feed-incomplete');complete=true;break;}if(!rows.length)throw Error('pandape-feed-incomplete');
 }
 if(!complete)throw Error('pandape-feed-incomplete');
 const rows=all.filter(r=>normal(r.location)===normal(scope.city+' - '+scope.region)&&!/banco de talentos|talent pool|general application|future opportunities/i.test(r.title)),observedIds=new Set(all.map(r=>r.id));
 const state=registry.boards[board.token],old=new Map(Object.values(registry.entries).filter(e=>e.job.externalId?.startsWith('pandape-'+board.token+':')).map(e=>[e.job.externalId!.split(':')[1],e.job])),checks={...(state?.detailVersion===1?state.detailChecks||{}:{})},attempts={...(state?.evidenceAttempts||{})},jobs=new Map<string,JobPost>(),attempted=new Set<string>();let lookedUp=0,retryAt:string|undefined;
 for(const row of rows){const previous=old.get(row.id);if(previous?.status==='published'&&normal(previous.title)===normal(row.title)&&Date.parse(at)-Date.parse(checks[row.id]||'')<24*3600000)jobs.set(row.id,{...previous,fetchedAt:at});}
 const waiting=rows.filter(r=>!jobs.has(r.id)&&(!attempts[r.id]||Date.parse(at)-Date.parse(attempts[r.id])>=3600000));
 for(let offset=0;offset<waiting.length&&lookedUp<20;offset+=4){if(Date.now()+8000>deadline)break;const batch=waiting.slice(offset,offset+Math.min(4,20-lookedUp));lookedUp+=batch.length;
  await Promise.all(batch.map(async row=>{attempted.add(row.id);attempts[row.id]=at;try{const html=await sourceText(await request(pandapeUrl(board,row.id),{redirect:'error',signal:AbortSignal.timeout(6000)})),job=normalizePandape(html,row,board,at);if(job){jobs.set(row.id,job);checks[row.id]=at;delete attempts[row.id];}else delete checks[row.id];}
   catch(error){const failure=error as {retryAt?:string;status?:number};if(failure.retryAt)retryAt=failure.retryAt;if([404,410].includes(failure.status||0))observedIds.delete(row.id);else if(old.has(row.id))jobs.set(row.id,old.get(row.id)!);}}));if(retryAt)break;
 }
 for(const row of rows){const previous=old.get(row.id);if(!jobs.has(row.id)&&!attempted.has(row.id)&&previous?.status==='published'&&normal(previous.title)===normal(row.title))jobs.set(row.id,previous);}
 for(const id of Object.keys(checks))if(!observedIds.has(id))delete checks[id];for(const id of Object.keys(attempts))if(!observedIds.has(id))delete attempts[id];
 return {jobs:[...jobs.values()],observedIds,received:all.length,excluded:all.length-rows.length,pending:rows.filter(r=>!jobs.has(r.id)||Date.parse(at)-Date.parse(checks[r.id]||'1970-01-01')>=24*3600000).length,detailChecks:checks,detailVersion:1,evidenceAttempts:attempts,lookedUp,...(retryAt?{retryAt}:{})};
}
