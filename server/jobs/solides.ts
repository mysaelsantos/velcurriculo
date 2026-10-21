import {createHash} from 'node:crypto';
import {Parser} from 'htmlparser2';
import type {JobPost} from '../../types.js';
import type {EmployerBoard,EmployerRegistry} from './employers.js';
import {plainJobHtml} from './jobicy.js';
import {jobCategory} from '../../shared/jobCategories.js';
import {sourceAddressDetails} from './sourceAddress.js';
const text=(v:unknown)=>typeof v==='string'?plainJobHtml(v):'';
const normal=(v:unknown)=>text(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const validDay=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const UF=new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));
export function solidesEmployment(raw:any){
 const contracts=(raw.recruitmentContractType||[]).map((v:any)=>normal(v?.name)),shifts=(raw.shift||[]).map((v:any)=>normal(v?.name));
 const explicit=[contracts.includes('estagio')?'INTERN':null,contracts.includes('temporario')?'TEMPORARY':null,contracts.includes('voluntario')?'VOLUNTEER':null,contracts.some((s:string)=>['pj','pessoa juridica','autonomo'].includes(s))?'CONTRACTOR':null].filter(Boolean);
 if(explicit.length)return explicit.length===1?explicit[0]:undefined;
 if(shifts.includes('integral')&&!shifts.some((s:string)=>['parcial','meio periodo'].includes(s)))return 'FULL_TIME';
 if(shifts.some((s:string)=>['parcial','meio periodo'].includes(s))&&!shifts.includes('integral'))return 'PART_TIME';
 return undefined;
}
export function solidesSalary(raw:any){
 const salary=raw.salary;
 // The source discloses an amount but not its time unit. Show its exact
 // upper bound without manufacturing a monthly baseSalary declaration.
 if(salary?.type!=='simple'||salary.showRangeToApplicant!==true||salary.negotiable===true||typeof salary.finalRange!=='number'||!Number.isFinite(salary.finalRange)||salary.finalRange<=0||salary.initialRange!==0)return null;
 return 'Até '+new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(salary.finalRange);
}
export const solidesJobUrl=(b:EmployerBoard,id:number)=>`https://${b.token}.vagas.solides.com.br/vaga/${id}`;
export function solidesExpiry(raw:any){return validDay(raw?.date?.due)?raw.date.due+'T23:59:59-03:00':undefined;}
export function solidesCandidate(raw:any,b:EmployerBoard,at:string){
 const a=raw?.address,expiry=solidesExpiry(raw);
 return !!raw&&Number.isSafeInteger(raw.id)&&raw.id>0&&raw.slug===b.token&&raw.referenceId===b.referenceId&&normal(raw.companyName)===normal(b.company)
  &&raw.type==='externa'&&raw.currentState==='em_andamento'&&raw.isHiddenJob===false&&raw.isDisabled===false&&raw.receivingResume===true&&Number(raw.availablePositions)>0
  &&typeof raw.title==='string'&&raw.title.length>0&&raw.title.length<=500&&!/banco de talentos|talent pool|general (?:interest|application)|future opportunities/i.test(raw.title)
  &&a?.country?.code==='BR'&&typeof a?.city?.name==='string'&&a.city.name.trim().length>1&&a.city.name.length<=200&&UF.has(a?.state?.code)
  &&validDay(raw.createdAt)&&Date.parse(raw.createdAt)<=Date.parse(at)&&(!raw.date?.due||!!expiry)&&(!expiry||Date.parse(expiry)>Date.parse(at));
}
/** Exact company and vacancy IDs on the original page bind the date evidence. */
export function solidesDateEvidence(html:string,raw:any,b:EmployerBoard,at:string){
 if(!solidesCandidate(raw,b,at)||Buffer.byteLength(html)>1500000)return null;
 let inside=false,script='',id='',type='',next:any;const postings:any[]=[];
 new Parser({onopentag(n,a){if(n==='script'){inside=true;script='';id=a.id||'';type=a.type||'';}},ontext(v){if(inside)script+=v;},onclosetag(n){if(n==='script'&&inside){inside=false;try{const v=JSON.parse(script);if(id==='__NEXT_DATA__')next=v;if(type==='application/ld+json')postings.push(...(Array.isArray(v)?v:Array.isArray(v['@graph'])?v['@graph']:[v]));}catch{}}}}).end(html);
 const p=next?.props?.pageProps,page=p?.vacancy;
 if(p?.company?.slug!==b.token||p.company.referenceId!==b.referenceId||!solidesCandidate(page,b,at)||page.id!==raw.id||normal(page.title)!==normal(raw.title)||page.isGoogleForJobsEnabled!==true)return null;
 const posting=postings.find(p=>p?.['@type']==='JobPosting'&&normal(p.title)===normal(raw.title)&&normal(p.hiringOrganization?.name)===normal(b.company));
 return validDay(posting?.datePosted)&&posting.datePosted===raw.createdAt&&Date.parse(posting.datePosted)<=Date.parse(at)?posting.datePosted:null;
}
export function normalizeSolidesJob(raw:any,b:EmployerBoard,at:string,verifiedDate?:string):JobPost|null{
 if(!solidesCandidate(raw,b,at)||typeof raw.description!=='string'||raw.description.length>200000)return null;
 const sections=[raw.description];
 for(const [key,label] of [['education','Escolaridade'],['hardSkills','Habilidades'],['language','Idiomas'],['benefits','Benefícios'],['shift','Jornada'],['recruitmentContractType','Contratação']] as const){
  if(raw[key]!==undefined&&!Array.isArray(raw[key]))return null;
  const values=(raw[key]||[]).map((item:any)=>text(item?.name)).filter(Boolean);if(values.length)sections.push(label+'\n'+values.join('\n'));
 }
 const description=sections.map(text).join('\n\n');if(description.length<100||description.length>200000)return null;
 const a=raw.address,workMode=raw.jobType==='presencial'?'Presencial':raw.jobType==='hibrido'?'Híbrido':raw.jobType==='remoto'&&raw.homeOffice===true?'Remoto':null,employmentType=solidesEmployment(raw);
 const hash=createHash('sha256').update('solides:'+b.token+':'+raw.id).digest('hex'),title=text(raw.title),category=jobCategory({title}),expiry=solidesExpiry(raw);
 const original=raw.isGoogleForJobsEnabled===true&&validDay(verifiedDate)&&verifiedDate===raw.createdAt;
 return {id:`${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`,externalId:'solides-'+b.token+':'+raw.id,title,company:b.company,
  description,descriptionIsSnippet:false,descriptionNeedsLoading:false,descriptionHash:createHash('sha256').update(description).digest('hex'),
  location:a.city.name+', '+a.state.code,locationDetails:{addressLocality:a.city.name,addressRegion:a.state.code,addressCountry:'BR',...sourceAddressDetails({streetAddress:a.streetAddress,postalCode:a.zipCode})},workMode,...(workMode==='Remoto'?{applicantCountries:['BR']}:{}),...(employmentType?{employmentType}:{}),salary:solidesSalary(raw),
  publishedAt:original?verifiedDate:raw.createdAt,publicationDateIsOriginal:original,googleJobsAllowed:raw.isGoogleForJobsEnabled===true,...(expiry?{validThrough:expiry}:{}),
  applyUrl:solidesJobUrl(b,raw.id),sourceUrl:solidesJobUrl(b,raw.id),sourceName:'Sólides',originName:b.company,createdAt:at,updatedAt:raw.createdAt,fetchedAt:at,status:'published',featured:false,category,tags:category==='Outras áreas'?[]:[category]};
}
async function read(r:Response,max:number){
 if(!r.ok){const header=r.headers.get('retry-after')||'',seconds=Number(header),until=header&&Number.isFinite(seconds)?Date.now()+seconds*1000:Date.parse(header);throw Object.assign(Error('solides-http-'+r.status),{retryAt:[401,403,429].includes(r.status)?new Date(Math.max(Date.now()+60000,Number.isFinite(until)?until:Date.now()+3600000)).toISOString():undefined});}
 if(!r.body||Number(r.headers.get('content-length'))>max)throw Error('solides-size');
 const reader=r.body.getReader(),chunks:Uint8Array[]=[];let size=0;for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error('solides-size');}chunks.push(value);}return Buffer.concat(chunks).toString('utf8');
}
export async function fetchSolidesBoard(b:EmployerBoard,registry:EmployerRegistry,at:string,deadline:number,request:typeof fetch=fetch){
 if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(b.token)||!Number.isSafeInteger(b.referenceId))throw Error('solides-board');
 const all:any[]=[];let count=-1,pages=1,bytes=0;
 for(let page=1;page<=pages;page++){
  if(Date.now()+10000>deadline)throw Error('solides-deadline');
  const body=await read(await request(`https://apigw.solides.com.br/jobs/v3/companies/${b.token}/vacancies?take=12&page=${page}`,{redirect:'error',signal:AbortSignal.timeout(8000)}),5000000);bytes+=Buffer.byteLength(body);if(bytes>12000000)throw Error('solides-size');const d=JSON.parse(body);
  if(!Array.isArray(d.data)||!Number.isSafeInteger(d.count)||d.count<0||d.count>1500||!Number.isSafeInteger(d.totalPages)||d.totalPages!==Math.ceil(d.count/12)||d.currentPage!==page||count>=0&&d.count!==count||d.data.length!==Math.min(12,d.count-(page-1)*12))throw Error('solides-feed-incomplete');
  count=d.count;pages=d.totalPages;all.push(...d.data);
 }
 if(all.length!==count||all.some(raw=>!Number.isSafeInteger(raw.id))||new Set(all.map(raw=>raw.id)).size!==count)throw Error('solides-feed-incomplete');
 const candidates=all.filter(raw=>solidesCandidate(raw,b,at)),old=new Map(Object.values(registry.entries).filter(e=>e.job.externalId?.startsWith('solides-'+b.token+':')).map(e=>[e.job.externalId!.split(':')[1],e.job]));
 const dates=new Map<number,string>(),attempts={...(registry.boards[b.token]?.evidenceAttempts||{})};let lookedUp=0,retryAt:string|undefined;
 const waiting=candidates.filter(raw=>{const previous=old.get(String(raw.id));if(raw.isGoogleForJobsEnabled&&previous?.publicationDateIsOriginal&&previous.company===b.company&&previous.sourceUrl===solidesJobUrl(b,raw.id)&&typeof previous.publishedAt==='string'&&previous.publishedAt===raw.createdAt){dates.set(raw.id,previous.publishedAt);return false;}return raw.isGoogleForJobsEnabled===true;}).sort((a,b)=>Date.parse(attempts[a.id]||'1970-01-01')-Date.parse(attempts[b.id]||'1970-01-01'));
 for(let offset=0;offset<waiting.length&&lookedUp<8;offset+=4){
  if(Date.now()+8000>deadline)break;
  const batch=waiting.slice(offset,offset+Math.min(4,8-lookedUp)).filter(raw=>!attempts[raw.id]||Date.parse(at)-Date.parse(attempts[raw.id])>=3600000);lookedUp+=batch.length;
  await Promise.all(batch.map(async raw=>{attempts[raw.id]=at;try{const date=solidesDateEvidence(await read(await request(solidesJobUrl(b,raw.id),{redirect:'error',signal:AbortSignal.timeout(6000)}),1500000),raw,b,at);if(date){dates.set(raw.id,date);delete attempts[raw.id];}}catch(error){const pause=(error as {retryAt?:string})?.retryAt;if(pause&&(!retryAt||pause>retryAt))retryAt=pause;}}));if(retryAt)break;
 }
 const ids=new Set(all.map(raw=>String(raw.id)));for(const id of Object.keys(attempts))if(!ids.has(id))delete attempts[id];
 const jobs=candidates.map(raw=>normalizeSolidesJob(raw,b,at,dates.get(raw.id))).filter((job):job is JobPost=>!!job);
 const expiredDates=new Map<string,string>();for(const raw of all){const expiry=solidesExpiry(raw);if(expiry&&Date.parse(expiry)<=Date.parse(at))expiredDates.set(String(raw.id),expiry);}
 return {jobs,received:count,observedIds:ids,expiredDates,excluded:count-jobs.length,pending:jobs.filter(job=>job.googleJobsAllowed&&!job.publicationDateIsOriginal).length,evidenceAttempts:attempts,lookedUp,retryAt};
}
