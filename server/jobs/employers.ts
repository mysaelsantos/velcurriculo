import {createHash} from 'node:crypto';
import type {JobPost} from '../../types.js';
import {plainJobHtml} from './jobicy.js';
import {jobCategory} from '../../shared/jobCategories.js';
import {freezeCatalog} from './catalogJson.js';
import {readJobsObject,readPublicJobsObject,writeJobsObject,clearPublicationCache,type JobEntry,rememberedJob} from './registry.js';
import {acquireJobsWorker} from './workerLease.js';
import {fetchLeverBoard} from './lever.js';
import {fetchSolidesBoard} from './solides.js';
import {fetchRecrutaiBoard} from './recrutai.js';
import {confirmedEmploymentType} from './structuredMetadata.js';
import {fetchPandapeBoard} from './pandape.js';

export type EmployerBoard={token:string;company:string;url:string;sourceCompany?:string;provider?:'lever'|'solides'|'recrutai'|'pandape';referenceId?:number;companyId?:string;locationFilter?:{id:number;city:string;region:string}};
export const EMPLOYER_BOARDS:readonly EmployerBoard[]=[
  {token:'quintoandar',company:'Grupo QuintoAndar',url:'https://job-boards.greenhouse.io/quintoandar'},
  {token:'vtex',company:'VTEX',url:'https://job-boards.greenhouse.io/vtex'},
  {token:'ebanx',company:'EBANX',url:'https://job-boards.greenhouse.io/ebanx'},
  {token:'gympass',company:'Wellhub',url:'https://job-boards.greenhouse.io/gympass'},
  {token:'stone',company:'Stone',sourceCompany:'Stone - Linkedin',url:'https://job-boards.greenhouse.io/stone'},
  {token:'c6bank',company:'C6 Bank',url:'https://job-boards.greenhouse.io/c6bank'},
  {token:'wildlifestudios',company:'Wildlife Studios',url:'https://job-boards.greenhouse.io/wildlifestudios'},
  {token:'sumup',company:'SumUp',url:'https://sumup.com/careers/'},
  {token:'brex',company:'Brex',url:'https://www.brex.com/careers/'},
  {token:'ciandt',company:'CI&T',url:'https://jobs.lever.co/ciandt',provider:'lever'},
  {token:'flashapp',company:'Flash',url:'https://jobs.lever.co/flashapp',provider:'lever'},
  {token:'sicoobcredinova',company:'SICOOB CREDINOVA - COOPERATIVA DE CREDITO DE LIVRE ADMISSAO',url:'https://sicoobcredinova.vagas.solides.com.br/',provider:'solides',referenceId:56975},
  {token:'arcconsultoria',company:'CONECTAMAIS DEPARTAMENTO PESSOAL LTDA',url:'https://arcconsultoria.vagas.solides.com.br/',provider:'solides',referenceId:174682},
  {token:'franquiairmaoslocatellioboticario',company:'VD LOCATELLI PERFUMARIA LTDA',url:'https://franquiairmaoslocatellioboticario.vagas.solides.com.br/',provider:'solides',referenceId:94162},
  {token:'scaldinigarciacontabilidade',company:'OPEN CONTABILIDADE INSTRUTORIA E CONSULTORIA LTDA',url:'https://scaldinigarciacontabilidade.vagas.solides.com.br/',provider:'solides',referenceId:26756},
  {token:'economart',company:'Economart',url:'https://economart.jobs.recrut.ai/',provider:'recrutai',companyId:'7bfad6a0-ea04-11ef-933d-373179b453c6'},
  {token:'randstad-brasil',company:'Randstad - Matriz',url:'https://randstad-brasil.pandape.infojobs.com.br/',provider:'pandape',locationFilter:{id:5205612,city:'Nova Serrana',region:'MG'}},
  {token:'gnxgroup',company:'GNX GROUP',url:'https://gnxgroup.pandape.infojobs.com.br/',provider:'pandape',locationFilter:{id:5205612,city:'Nova Serrana',region:'MG'}},
  {token:'luandreservicostemporariosltdac-i',company:'LUANDRE SERVICOS TEMPORARIOS LTDA. (C-I)',url:'https://luandreservicostemporariosltdac-i.pandape.infojobs.com.br/',provider:'pandape',locationFilter:{id:5205612,city:'Nova Serrana',region:'MG'}},
];
const ROOT='jobs/employers',PATH=ROOT+'/registry-v1.json',DAY=86400000;
type BoardState={checkedAt?:string;attemptedAt?:string;retryAt?:string;error?:string;received?:number;accepted?:number;excluded?:number;pending?:number;evidenceAttempts?:Record<string,string>;detailChecks?:Record<string,string>;detailVersion?:number};
export function employerBoardPriority(state:BoardState|undefined,now=Date.now()){
  if(!state?.checkedAt||now-Date.parse(state.checkedAt)>=24*3600000)return 0;
  return state.pending?1:2;
}
export type EmployerRegistry={version:1;entries:Record<string,JobEntry>;boards:Record<string,BoardState>};
const plain=(value:unknown)=>typeof value==='string'?plainJobHtml(value):'';
const normal=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const cities:Record<string,{city:string;region:string}>={
  'sao paulo':{city:'São Paulo',region:'SP'},'curitiba':{city:'Curitiba',region:'PR'},'rio de janeiro':{city:'Rio de Janeiro',region:'RJ'},'belo horizonte':{city:'Belo Horizonte',region:'MG'},'porto alegre':{city:'Porto Alegre',region:'RS'},'brasilia':{city:'Brasília',region:'DF'},'campinas':{city:'Campinas',region:'SP'},'goiania':{city:'Goiânia',region:'GO'},'recife':{city:'Recife',region:'PE'},'florianopolis':{city:'Florianópolis',region:'SC'},'fortaleza':{city:'Fortaleza',region:'CE'},'salvador':{city:'Salvador',region:'BA'},
};
const states=Object.fromEntries(['AC:Acre','AL:Alagoas','AP:Amapá','AM:Amazonas','BA:Bahia','CE:Ceará','DF:Distrito Federal','ES:Espírito Santo','GO:Goiás','MA:Maranhão','MT:Mato Grosso','MS:Mato Grosso do Sul','MG:Minas Gerais','PA:Pará','PB:Paraíba','PR:Paraná','PE:Pernambuco','PI:Piauí','RJ:Rio de Janeiro','RN:Rio Grande do Norte','RS:Rio Grande do Sul','RO:Rondônia','RR:Roraima','SC:Santa Catarina','SP:São Paulo','SE:Sergipe','TO:Tocantins','DF:Federal District'].flatMap(value=>{const [code,name]=value.split(':');return [[normal(name),code],[normal(code),code]];}));
/** A source's explicit city/state/Brazil address does not need a city whitelist. */
export function employerLocation(location:string){
  if(location.includes(';')||location.includes('|'))return undefined; // Multi-location roles require separate addresses.
  const parts=location.split(',').map(value=>value.trim());
  if(parts.length===2&&/^(?:brazil|brasil|br)$/i.test(parts[1]))return cities[normal(parts[0])];
  if(parts.length===3&&/^(?:brazil|brasil|br)$/i.test(parts[2])&&states[normal(parts[1])]&&parts[0].length>1&&!/\b(?:remote|remoto|hybrid|hibrido|anywhere)\b/.test(normal(parts[0])))return {city:cities[normal(parts[0])]?.city||parts[0],region:states[normal(parts[1])]};
  return undefined;
}
export function employerJobUrl(value:unknown,board:EmployerBoard,id?:string){
  try{const url=new URL(String(value));if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash)return null;
    const custom=board.token==='sumup'&&url.hostname==='sumup.com'&&url.pathname===`/careers/positions/${id}`||board.token==='brex'&&url.hostname==='www.brex.com'&&url.pathname===`/careers/${id}`;
    if(custom&&id&&url.searchParams.get('gh_jid')===id&&[...url.searchParams.keys()].every(key=>key==='gh_jid'))return url.href;
    if(!['job-boards.greenhouse.io','boards.greenhouse.io'].includes(url.hostname)||url.search)return null;
    const match=url.pathname.match(/^\/([a-z0-9_-]+)\/jobs\/(\d+)\/?$/);return match&&match[1]===board.token&&(!id||match[2]===id)?url.href:null;
  }catch{return null;}
}
export function normalizeEmployerJob(raw:any,board:EmployerBoard,observedAt:string):JobPost|null{
  if(!raw||raw.internal_job_id===null||!Number.isSafeInteger(raw.id)||raw.id<=0)return null;
  const title=plain(raw.title),company=board.company,externalId=String(raw.id),applyUrl=employerJobUrl(raw.absolute_url,board,externalId);
  if(!title||title.length>500||normal(plain(raw.company_name))!==normal(board.sourceCompany||board.company)||!applyUrl||/banco de talentos|talent pool|general (?:interest|application)|prospect|future opportunities/i.test(title))return null;
  const content=typeof raw.content==='string'?raw.content:'';
  if(content.length>200000)return null;
  const description=/&lt;(?:p|div|ul|li|br|h[1-6])(?:&gt;|\s)/i.test(content)?plainJobHtml(plainJobHtml(content)):plainJobHtml(content);
  const published=Date.parse(raw.first_published||'');
  if(description.length<100||!Number.isFinite(published)||published>Date.parse(observedAt))return null;
  const deadline=raw.application_deadline?Date.parse(raw.application_deadline):null;
  if(deadline!==null&&(!Number.isFinite(deadline)||deadline<=Date.parse(observedAt)))return null;
  const location=plain(raw.location?.name);if(!location||location.length>500||/[;|]/.test(location))return null;
  const parts=location.split(/[,;|]|\s+(?:or|ou)\s+/i).map(normal),explicitCity=employerLocation(location),primaryCity=explicitCity||parts.map(part=>cities[part]).find(Boolean);
  // Country-only/remote entries need explicit Brazil. Known Brazilian cities can
  // establish a physical address; a company's headquarters never establishes it.
  const brazil=parts.some(part=>['brazil','brasil','br'].includes(part))||/^(?:brazil|brasil)\s*\(/i.test(location);
  if(!brazil&&!primaryCity)return null;
  if(!brazil&&/\b(?:argentina|mexico|portugal|singapore|shanghai|london|new york)\b/i.test(location))return null;
  const lines=description.split(/\n+/).map(line=>line.trim()).filter(Boolean);
  const remoteDeclaration=lines.some(line=>line.length<2000&&(
    /^(?:Remoto:\s*Esta é uma posição 100%\s+remota[.!]|Remote:\s*This is a 100%\s+remote (?:position|role)[.!])/i.test(line)
    ||/^(?:modelo(?: de trabalho)?|regime(?: de trabalho)?)\s*:\s*(?:100%\s+)?remoto[.!]?$/i.test(line)
    ||/remote[- ]first|\b(?:modelo|regime|trabalho)\b.{0,40}\bremoto\b/i.test(line)&&/\b(?:live|work|trabalhar|morar)\b.{0,100}(?:anywhere in Brazil|qualquer lugar do Brasil)/i.test(line)&&!/^(?:para quem|for those|benef[ií]cio)/i.test(line)
  ));
  const hybrid=/\bhybrid\b|\bh[ií]brido\b/i.test(location)||lines.some(line=>/^(?:modelo(?: de trabalho)?|regime(?: de trabalho)?)\s*:\s*h[ií]brido\b/i.test(line));
  const remote=!hybrid&&(/\bremote\b|\bremoto\b/i.test(location)||remoteDeclaration);
  const titleSuffix=normal(title.split(/\s[-–|]\s/).at(-1)||'');
  const modelLines=lines.filter(line=>line.length<1000&&/^(?:modelo(?: de trabalho)?|regime(?: de trabalho)?)\s*:/i.test(line)).map(normal);
  const declaredCity=brazil?(cities[titleSuffix]||Object.entries(cities).find(([name])=>modelLines.some(line=>line.includes('em '+name)))?.[1]):undefined;
  const parenthesizedCity=brazil?cities[normal(location.match(/^(?:brazil|brasil)\s*\((.*?)\s*-\s*(?:hybrid|remote)\)$/i)?.[1]||'')]:undefined;
  const officeCities=!remote&&brazil&&Array.isArray(raw.offices)?raw.offices.flatMap((office:any)=>[plain(office.location),plain(office.name)]).map((value:string)=>employerLocation(value)||cities[normal(value)]).filter(Boolean):[];
  // Multiple offices do not establish which physical office this particular role uses.
  const uniqueOffices=new Map<string,{city:string;region:string}>(officeCities.map((value:{city:string;region:string})=>[normal(value.city)+':'+value.region,value] as const));
  const city=primaryCity||parenthesizedCity||(!remote?declaredCity:undefined)||(uniqueOffices.size===1?[...uniqueOffices.values()][0]:undefined);
  const hash=createHash('sha256').update('greenhouse:'+board.token+':'+externalId).digest('hex'),category=jobCategory({title});
  const declared=(Array.isArray(raw.metadata)?raw.metadata:[]).filter((field:any)=>['employment type','tipo de contrato','tipo de contratacao','tipo de emprego','commitment'].includes(normal(plain(field?.name)))).flatMap((field:any)=>Array.isArray(field.value)?field.value:[field.value]);
  const employmentType=confirmedEmploymentType(declared);
  return {id:`${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`,externalId:board.token+':'+externalId,
    title,company,description,descriptionIsSnippet:false,descriptionHash:createHash('sha256').update(description).digest('hex'),descriptionNeedsLoading:false,...(employmentType?{employmentType}:{}),
    applyUrl,sourceUrl:applyUrl,sourceName:'Greenhouse',originName:company,location,workMode:hybrid?'Híbrido':remote?'Remoto':null,
    ...(remote&&!hybrid?{applicantCountries:['BR']}:{}),...(city?{locationDetails:{addressLocality:city.city,addressRegion:city.region,addressCountry:'BR'}}:{}),
    publishedAt:new Date(published).toISOString(),publicationDateIsOriginal:true,...(deadline!==null?{validThrough:new Date(deadline).toISOString()}:{}),
    createdAt:observedAt,updatedAt:Number.isFinite(Date.parse(raw.updated_at))?new Date(raw.updated_at).toISOString():new Date(published).toISOString(),fetchedAt:observedAt,
    tags:category==='Outras áreas'?[]:[category],category,status:'published',featured:false};
}
export function reconcileEmployerBoard(previous:EmployerRegistry,board:EmployerBoard,jobs:JobPost[],at:string,observedIds?:Set<string>,expiredDates=new Map<string,string>()){
  const entries={...previous.entries},seen=new Set(jobs.map(job=>job.id));
  // A complete original employer feed is authoritative: an omitted posting closes.
  const prefix=(board.provider?board.provider+'-':'')+board.token+':';
  for(const [id,entry] of Object.entries(entries))if(entry.job.status!=='archived'&&entry.job.externalId?.startsWith(prefix)&&!seen.has(id)){
    const externalId=entry.job.externalId.split(':')[1],expiredAt=expiredDates.get(externalId),stillListed=observedIds?.has(externalId)&&!expiredAt;
    entries[id]=stillListed?rememberedJob({...entry.job,status:'draft'},entry,entry.lastSeenAt):rememberedJob({...entry.job,status:'archived',fetchedAt:at,...(expiredAt?{validThrough:expiredAt}:{})},entry,at);
  }
  for(const job of jobs)entries[job.id]=rememberedJob({...job,createdAt:entries[job.id]?.firstSeenAt||at},entries[job.id],job.fetchedAt||at);
  return {...previous,entries};
}
let registryCache:{until:number;value:EmployerRegistry}|null=null;
export async function readEmployerRegistry(fresh=false){
  if(!fresh&&registryCache&&Date.now()<registryCache.until)return registryCache.value;
  const value=await (fresh?readJobsObject<EmployerRegistry>(PATH):readPublicJobsObject<EmployerRegistry>(PATH))||{version:1 as const,entries:{},boards:{}};
  // Fresh reads belong to writers and must never poison public snapshots.
  if(!fresh)registryCache={until:Date.now()+60000,value};return value;
}
async function saveRegistry(value:EmployerRegistry){await writeJobsObject(PATH,value);registryCache=null;clearPublicationCache();}
/** No provider requests on public reads. Failed refreshes never reconfirm old jobs. */
type EmployerCatalog={version:1;provider:'Empregadores (ATS)';fetchedAt:string;jobs:JobPost[];complete:boolean};
const employerCatalogs=new WeakMap<EmployerRegistry,EmployerCatalog>();
export async function getEmployerCatalog(){
  const registry=await readEmployerRegistry(),previous=employerCatalogs.get(registry);if(previous)return previous;
  const jobs=Object.values(registry.entries).map(entry=>entry.job).filter(job=>job.status==='published');
  if(!Object.values(registry.boards).some(board=>board.checkedAt))throw Error('Employer feeds not initialized');
  const catalog={version:1 as const,provider:'Empregadores (ATS)' as const,fetchedAt:Object.values(registry.boards).map(board=>board.checkedAt||'1970-01-01T00:00:00Z').sort().at(-1)||'1970-01-01T00:00:00Z',jobs,complete:EMPLOYER_BOARDS.every(board=>registry.boards[board.token]?.checkedAt&&!registry.boards[board.token]?.pending&&!registry.boards[board.token]?.error)};
  freezeCatalog(catalog);employerCatalogs.set(registry,catalog);return catalog;
}
async function limitedJson(response:Response){
  if(!response.ok)throw Error('employer-feed-http-'+response.status);
  if(Number(response.headers.get('content-length'))>12000000)throw Error('employer-feed-size');
  const reader=response.body!.getReader(),chunks:Uint8Array[]=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>12000000){await reader.cancel();throw Error('employer-feed-size');}chunks.push(value);}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function syncEmployerJobs(deadline=Date.now()+45000,request:typeof fetch=fetch,refreshNow=false,onlyBoards?:string[]){
  const lease=await acquireJobsWorker(ROOT+'/worker.json');if(!lease)return {skipped:true,reason:'worker-active'};
  try{
    let registry=await readEmployerRegistry(true);let refreshed=0,failed=0;
    // Preserve daily confirmation, then advance partial imports before sources
    // that are already fresh. Oldest attempt breaks ties without starvation.
    for(const board of [...EMPLOYER_BOARDS].filter(board=>!onlyBoards||onlyBoards.includes(board.token)).sort((a,b)=>employerBoardPriority(registry.boards[a.token])-employerBoardPriority(registry.boards[b.token])||Date.parse(registry.boards[a.token]?.attemptedAt||'1970-01-01')-Date.parse(registry.boards[b.token]?.attemptedAt||'1970-01-01'))){
      if(Date.now()+16000>deadline)break;
      const previous=registry.boards[board.token]||{};
      if(previous.retryAt&&Date.parse(previous.retryAt)>Date.now()||!refreshNow&&previous.checkedAt&&Date.now()-Date.parse(previous.checkedAt)<(previous.pending?1:6)*3600000)continue;
      const at=new Date().toISOString();registry.boards[board.token]={...previous,attemptedAt:at};await saveRegistry(registry);
      const before={...registry,boards:{...registry.boards}};
      try{
        if(board.provider==='pandape'){
          const result=await fetchPandapeBoard(board,registry,at,deadline-2500,request);
          registry=reconcileEmployerBoard(registry,board,result.jobs,at,result.observedIds);
          registry.boards[board.token]={attemptedAt:at,checkedAt:at,received:result.received,accepted:result.jobs.length,excluded:result.excluded,pending:result.pending,evidenceAttempts:result.evidenceAttempts,detailChecks:result.detailChecks,detailVersion:result.detailVersion,...(result.retryAt?{retryAt:result.retryAt,error:'source-access-or-rate-limit'}:{})};refreshed++;
        }else if(board.provider==='recrutai'){
          const result=await fetchRecrutaiBoard(board,registry,at,deadline-2500,request);
          registry=reconcileEmployerBoard(registry,board,result.jobs,at,result.observedIds);
          registry.boards[board.token]={attemptedAt:at,checkedAt:at,received:result.received,accepted:result.jobs.length,excluded:result.excluded,pending:result.pending,evidenceAttempts:result.evidenceAttempts,detailChecks:result.detailChecks,detailVersion:result.detailVersion,...(result.retryAt?{retryAt:result.retryAt,error:'source-access-or-rate-limit'}:{})};refreshed++;
        }else if(board.provider==='solides'){
          const result=await fetchSolidesBoard(board,registry,at,deadline-2500,request);
          registry=reconcileEmployerBoard(registry,board,result.jobs,at,result.observedIds,result.expiredDates);
          registry.boards[board.token]={attemptedAt:at,checkedAt:at,received:result.received,accepted:result.jobs.length,excluded:result.excluded,pending:result.pending,evidenceAttempts:result.evidenceAttempts,...(result.retryAt?{retryAt:result.retryAt,error:'source-access-or-rate-limit'}:{})};refreshed++;
        }else if(board.provider==='lever'){
          const result=await fetchLeverBoard(board,registry,at,deadline-2500,request);
          registry=reconcileEmployerBoard(registry,board,result.jobs,at,result.observedIds);
          registry.boards[board.token]={attemptedAt:at,checkedAt:at,received:result.received,accepted:result.jobs.length,excluded:result.excluded,pending:result.pending,evidenceAttempts:result.evidenceAttempts,...(result.retryAt?{retryAt:result.retryAt,error:'source-access-or-rate-limit'}:{})};refreshed++;
        }else{
        const data=await limitedJson(await request('https://boards-api.greenhouse.io/v1/boards/'+board.token+'/jobs?content=true',{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)}));
        if(!Array.isArray(data.jobs)||data.jobs.length>1500||data.meta?.total!==data.jobs.length)throw Error('employer-feed-incomplete');
        const ids=new Set(data.jobs.map((job:any)=>job.id));if(ids.size!==data.jobs.length)throw Error('employer-feed-duplicates');
        const jobs=data.jobs.map((raw:any)=>normalizeEmployerJob(raw,board,at)).filter((job:JobPost|null):job is JobPost=>!!job);
        const expiredDates=new Map<string,string>();for(const raw of data.jobs){const expiry=Date.parse(raw.application_deadline||'');if(Number.isFinite(expiry)&&expiry<=Date.parse(at))expiredDates.set(String(raw.id),new Date(expiry).toISOString());}
        registry=reconcileEmployerBoard(registry,board,jobs,at,new Set(data.jobs.map((job:any)=>String(job.id))),expiredDates);registry.boards[board.token]={attemptedAt:at,checkedAt:at,received:data.jobs.length,accepted:jobs.length,excluded:data.jobs.length-jobs.length};refreshed++;
        }
        const active=Object.entries(registry.entries).filter(([,entry])=>entry.job.status==='published');
        const history=Object.entries(registry.entries).filter(([,entry])=>entry.job.status!=='published'&&Date.now()-Date.parse(entry.lastSeenAt)<30*DAY).sort((a,b)=>Date.parse(b[1].lastSeenAt)-Date.parse(a[1].lastSeenAt));
        registry.entries=Object.fromEntries([...active,...history.slice(0,Math.max(0,6000-active.length))]);
        if(active.length>6000||Buffer.byteLength(JSON.stringify(registry))>24000000){refreshed--;throw Error('feed-capacity-exceeded');}
      }catch(error){registry=before;registry.boards[board.token]={...previous,attemptedAt:at,retryAt:(error as {retryAt?:string})?.retryAt||new Date(Date.now()+3600000).toISOString(),error:error instanceof Error&&error.message==='feed-capacity-exceeded'?'feed-capacity-exceeded':'feed-unavailable-or-incomplete'};failed++;}
      // Retain closed pages for 30 days without allowing unbounded feed history.
      registry.entries=Object.fromEntries(Object.entries(registry.entries).filter(([,entry])=>entry.job.status!=='archived'||Date.now()-Date.parse(entry.lastSeenAt)<30*DAY));
      await saveRegistry(registry);
    }
    return {refreshed,failed,boards:registry.boards,known:Object.keys(registry.entries).length};
  }finally{await lease.release();}
}
