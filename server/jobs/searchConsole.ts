import {getPublicJobs,readJobsObject,writeJobsObject,type PublicJob} from './registry.js';
import {indexingIssues,webIndexingIssues,jobUrl} from './publication.js';
import {serviceAccountAccessToken,validIndexingUrl,googleQuotaDay} from './googleIndexing.js';
import {acquireJobsWorker} from './workerLease.js';
import {priorityJob} from './priorityLocations.js';
const PATH='jobs/publications/search-console-v1.json',LOCK='jobs/publications/search-console-worker.json';
export type RichResults={verdict:string;jobPosting:{items:number;validItems:number;errors:number;warnings:number};types:{type:string;items:number;validItems:number;errors:number;warnings:number;examples:{name:string;issues:{severity:string;message:string}[]}[]}[];truncated:boolean};
export type Inspection={url:string;inspectedAt:string;indexed:boolean|null;verdict:string;coverage:string;googleCanonical:string|null;lastCrawlTime:string|null;indexingState?:string;robotsTxtState?:string;pageFetchState?:string;source?:string;googleJobsEligible?:boolean;richResults?:RichResults|null};
type SearchPerformance={checkedAt:string;startDate:string;endDate:string;dataState:'all'|'final';provisional?:boolean;hasReportedData?:boolean;reportingDelayDays:number|null;appearances:{type:string;impressions:number;clicks:number}[];jobListings:{impressions:number;clicks:number};jobDetails:{impressions:number;clicks:number}};
type InspectionFailure={attemptedAt:string;retryAfter:string;status:number};
export type SearchConsoleState={version:1;results:Record<string,Inspection>;daily?:{date:string;attempted:number};lastError?:string;requiresActivation?:boolean;retryAfter?:string;sitemapRegisteredAt?:string;googleJobsSitemapRegisteredAt?:string;sitemapError?:string;performance?:SearchPerformance;performanceAttemptedAt?:string;performanceError?:string;performancePolicyVersion?:2;failurePolicyVersion?:2;failures?:Record<string,InspectionFailure>;lastInspectionError?:InspectionFailure&{url:string}};
/** A failed URL must not halt all other sources. Only permission/quota errors
 * stop the worker globally; transient URL errors rotate behind healthy work. */
export function recordInspectionFailure(state:SearchConsoleState,url:string,error:unknown,now=new Date()){
  const issue=error as {status?:number;disabled?:boolean}|null,status=Number(issue?.status)||0,disabled=issue?.disabled===true,global=disabled||[401,403,429].includes(status);
  const failure={attemptedAt:now.toISOString(),retryAfter:new Date(now.getTime()+(global?60:15)*60000).toISOString(),status};
  (state.failures??={})[url]=failure;state.lastInspectionError={url,...failure};
  if(global){state.requiresActivation=disabled;state.lastError=disabled?'search-console-api-disabled':status===429?'search-console-quota-exceeded':'search-console-permission-denied';state.retryAfter=failure.retryAfter;}
  return global;
}
/** Search appearance impressions prove display, unlike accepted notifications.
 * Fresh data is provisional; an empty response does not prove zero live display. */
export async function googleJobsPerformance(request:typeof fetch=fetch,now=new Date(),dataState:'all'|'final'='all'):Promise<SearchPerformance>{
  const token=await serviceAccountAccessToken('searchConsole',request),end=new Date(googleQuotaDay(now)+'T12:00:00Z');if(dataState==='final')end.setUTCDate(end.getUTCDate()-3);
  const start=new Date(end);start.setUTCDate(start.getUTCDate()-27);const startDate=start.toISOString().slice(0,10),endDate=end.toISOString().slice(0,10);
  const response=await request('https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent('sc-domain:velcurriculo.com.br')+'/searchAnalytics/query',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({startDate,endDate,type:'web',dataState,dimensions:['searchAppearance'],dimensionFilterGroups:[{groupType:'and',filters:[{dimension:'page',operator:'contains',expression:'https://velcurriculo.com.br/vagas/'}]}],rowLimit:2500})});
  if(!response.ok)throw Error('search-analytics-unavailable');const body=await response.json();
  if(body.rows!==undefined&&!Array.isArray(body.rows))throw Error('search-analytics-invalid-response');
  const appearances=(body.rows||[]).map((row:any)=>{if(!Array.isArray(row.keys)||typeof row.keys[0]!=='string'||!Number.isFinite(row.impressions)||row.impressions<0||!Number.isFinite(row.clicks)||row.clicks<0)throw Error('search-analytics-invalid-response');return {type:row.keys[0].slice(0,100),impressions:row.impressions,clicks:row.clicks};});
  const count=(type:string)=>{const row=appearances.find((row:{type:string})=>row.type===type);return {impressions:row?.impressions||0,clicks:row?.clicks||0};};
  return {checkedAt:now.toISOString(),startDate,endDate,dataState,provisional:dataState==='all',hasReportedData:appearances.length>0,reportingDelayDays:dataState==='final'?3:null,appearances,jobListings:count('JOB_LISTING'),jobDetails:count('JOB_DETAILS')};
}
// The documented property quota is 2,000/day and 600/minute. Leave capacity for
// manual inspection; these read-only checks never submit a page for indexing.
export const INSPECTION_DAILY_LIMIT=1600,INSPECTION_BATCH_SIZE=20,INSPECTION_RUN_LIMIT=60;
type Target={url:string;source:string;googleJobsEligible:boolean};
export function selectInspectionTargets(entries:PublicJob[],results:Record<string,Inspection>,max=INSPECTION_RUN_LIMIT,now=new Date(),failures:Record<string,InspectionFailure>={}):Target[]{
  const groups=new Map<string,Target[]>(),priority=new Set<string>();
  for(const entry of entries){
    if(webIndexingIssues(entry.job,entry.state,now).length)continue;
    const url=jobUrl(entry.job),googleJobsEligible=!indexingIssues(entry.job,entry.state,now).length,previous=results[url];
    if(failures[url]&&Date.parse(failures[url].retryAfter)>now.getTime())continue;
    const needsRichResults=googleJobsEligible&&previous?.indexed===true&&previous.richResults===undefined;
    if(previous&&!needsRichResults&&now.getTime()-Date.parse(previous.inspectedAt)<(googleJobsEligible?1:7)*86400000)continue;
    const source=entry.job.sourceName||'VelCurrículo',key=(googleJobsEligible?'jobs:':'web:')+source;
    if(googleJobsEligible&&priorityJob(entry.job))priority.add(url);
    const group=groups.get(key)||[];group.push({url,source,googleJobsEligible});groups.set(key,group);
  }
  for(const group of groups.values())group.sort((a,b)=>Number(priority.has(b.url))-Number(priority.has(a.url))||Date.parse(results[a.url]?.inspectedAt||'1970-01-01')-Date.parse(results[b.url]?.inspectedAt||'1970-01-01')||a.url.localeCompare(b.url));
  const jobs=[...groups].filter(([key])=>key.startsWith('jobs:')).map(([,group])=>group);
  const web=[...groups].filter(([key])=>key.startsWith('web:')).map(([,group])=>group);
  const take=(queues:Target[][])=>{const group=queues.shift();if(!group)return undefined;const target=group.shift();if(group.length)queues.push(group);return target;};
  const targets:Target[]=[],limit=Math.min(INSPECTION_RUN_LIMIT,Math.max(0,Math.floor(max)||0));
  // One-third prioritizes Jobs; the remainder rotates every other source.
  // Inside each source, unmeasured URLs precede repeat checks.
  while(targets.length<limit&&(jobs.length||web.length)){const primary=targets.length%3===0?jobs:web;const target=take(primary)||take(primary===jobs?web:jobs);if(target)targets.push(target);}
  return targets;
}
export function inspectionCoverage(entries:PublicJob[],state:SearchConsoleState|null,now=new Date()){
  const rows=entries.filter(entry=>!webIndexingIssues(entry.job,entry.state,now).length),sources:Record<string,{total:number;measured:number;indexed:number;notIndexed:number;unknown:number;notMeasured:number}>={},coverage:Record<string,number>={};
  let measured=0,indexed=0,notIndexed=0,unknown=0;
  const googleJobPosting={scope:'Google URL inspection of indexed versions; not proof of the Apply button',eligible:0,inspected:0,withValidItems:0,withInvalidItems:0,notDetected:0,notInspected:0,awaitingRecrawl:0};
  for(const entry of rows){const source=entry.job.sourceName||'VelCurrículo',row=sources[source]??={total:0,measured:0,indexed:0,notIndexed:0,unknown:0,notMeasured:0};row.total++;
    const result=state?.results[jobUrl(entry.job)];
    if(!indexingIssues(entry.job,entry.state,now).length){googleJobPosting.eligible++;
      if(result?.richResults===undefined)googleJobPosting.notInspected++;
      else{googleJobPosting.inspected++;const jobs=result.richResults?.jobPosting;if(!jobs?.items)googleJobPosting.notDetected++;else{if(jobs.validItems)googleJobPosting.withValidItems++;if(jobs.validItems<jobs.items)googleJobPosting.withInvalidItems++;}}
      const changed=Date.parse(entry.contentUpdatedAt||entry.job.updatedAt||entry.firstSeenAt),crawled=Date.parse(result?.lastCrawlTime||'');if(Number.isFinite(crawled)&&crawled<changed)googleJobPosting.awaitingRecrawl++;
    }
    if(!result){row.notMeasured++;continue;}
    measured++;row.measured++;if(result.indexed===true){indexed++;row.indexed++;}else if(result.indexed===false||result.verdict==='NEUTRAL'){notIndexed++;row.notIndexed++;}else{unknown++;row.unknown++;}
    const reason=result.coverage||result.verdict;coverage[reason]=(coverage[reason]||0)+1;
  }
  return {scope:'All indexable job pages',total:rows.length,measured,confirmedIndexed:indexed,confirmedNotIndexed:notIndexed,unknown,notMeasured:rows.length-measured,googleJobsAppearances:null,googleJobPosting,sources,coverage,daily:state?.daily?{...state.daily,limit:INSPECTION_DAILY_LIMIT}:null,lastError:state?.lastError||null,requiresActivation:!!state?.requiresActivation,sitemapRegisteredAt:state?.sitemapRegisteredAt||null,sitemapError:state?.sitemapError||null,
    // Keep the private status response bounded as the audit covers the catalog.
    googleJobsSitemapRegisteredAt:state?.googleJobsSitemapRegisteredAt||null,performance:state?.performance||null,performanceError:state?.performanceError||null,urlsAwaitingRetry:Object.keys(state?.failures||{}).length,lastInspectionError:state?.lastInspectionError||null,recent:Object.values(state?.results||{}).sort((a,b)=>Date.parse(b.inspectedAt)-Date.parse(a.inspectedAt)).slice(0,12)};
}
export async function submitJobsSitemap(request:typeof fetch=fetch,sitemap='https://velcurriculo.com.br/sitemap.xml'){
  if(!['https://velcurriculo.com.br/sitemap.xml','https://velcurriculo.com.br/sitemap-vagas-google.xml'].includes(sitemap))throw Error('Sitemap inválido.');
  const token=await serviceAccountAccessToken('searchConsoleManage',request);
  const endpoint='https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent('sc-domain:velcurriculo.com.br')+'/sitemaps/'+encodeURIComponent(sitemap);
  const response=await request(endpoint,{method:'PUT',redirect:'error',signal:AbortSignal.timeout(6000),headers:{Authorization:'Bearer '+token}});
  if(!response.ok)throw Error('Google recusou o sitemap (HTTP '+response.status+').');
  return {sitemap,registeredAt:new Date().toISOString()};
}
/** Keep Google's actual structured-data verdict instead of dropping it.
 * Counts include every returned item; examples are bounded for the private API. */
export function parseRichResults(raw:any):RichResults|null{
  if(!raw||!['PASS','FAIL'].includes(raw.verdict)||!Array.isArray(raw.detectedItems))return null;
  const types=raw.detectedItems.filter((group:any)=>typeof group?.richResultType==='string'&&Array.isArray(group.items)).map((group:any)=>{
    const items=group.items.filter((item:any)=>item&&typeof item==='object');let errors=0,warnings=0,validItems=0;
    for(const item of items){const issues=Array.isArray(item.issues)?item.issues:[],errorCount=issues.filter((issue:any)=>issue?.severity==='ERROR').length;errors+=errorCount;warnings+=issues.filter((issue:any)=>issue?.severity==='WARNING').length;if(!errorCount)validItems++;}
    return {type:group.richResultType.slice(0,120),items:items.length,validItems,errors,warnings,examples:items.slice(0,3).map((item:any)=>({name:typeof item.name==='string'?item.name.slice(0,300):'',issues:(Array.isArray(item.issues)?item.issues:[]).slice(0,12).map((issue:any)=>({severity:typeof issue?.severity==='string'?issue.severity.slice(0,40):'SEVERITY_UNSPECIFIED',message:typeof issue?.issueMessage==='string'?issue.issueMessage.slice(0,500):''}))}))};
  });
  const jobTypes=types.filter((group:RichResults['types'][number])=>/^(?:job postings?|jobposting|ofertas? de empregos?|anuncios? de empregos?|vagas? de empregos?)$/.test(group.type.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()));
  const jobPosting=jobTypes.reduce((sum:RichResults['jobPosting'],group:RichResults['types'][number])=>({items:sum.items+group.items,validItems:sum.validItems+group.validItems,errors:sum.errors+group.errors,warnings:sum.warnings+group.warnings}),{items:0,validItems:0,errors:0,warnings:0});
  return {verdict:raw.verdict.slice(0,40),jobPosting,types:types.slice(0,10),truncated:types.length>10||raw.detectedItems.some((group:any)=>Array.isArray(group?.items)&&(group.items.length>3||group.items.some((item:any)=>Array.isArray(item?.issues)&&item.issues.length>12)))};
}
export function parseIndexInspection(url:string,body:any,now=new Date()):Inspection{
  const status=body?.inspectionResult?.indexStatusResult;
  if(!status||typeof status.verdict!=='string')throw Error('Resposta de inspeção inválida.');
  const canonical=typeof status.googleCanonical==='string'?status.googleCanonical:null;
  const indexed=status.verdict==='PASS'&&canonical===url?true:['FAIL','NEUTRAL'].includes(status.verdict)||(canonical!==null&&canonical!==url)?false:null;
  const field=(value:unknown)=>typeof value==='string'?value.slice(0,100):undefined;
  return {url,inspectedAt:now.toISOString(),indexed,verdict:status.verdict.slice(0,40),coverage:typeof status.coverageState==='string'?status.coverageState.slice(0,300):'',googleCanonical:canonical,lastCrawlTime:typeof status.lastCrawlTime==='string'?status.lastCrawlTime:null,indexingState:field(status.indexingState),robotsTxtState:field(status.robotsTxtState),pageFetchState:field(status.pageFetchState),richResults:parseRichResults(body?.inspectionResult?.richResultsResult)};
}
export async function inspectGoogleIndex(url:string,request:typeof fetch=fetch){
  if(!validIndexingUrl(url))throw Error('URL de inspeção inválida.');
  const token=await serviceAccountAccessToken('searchConsole',request);
  const response=await request('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({inspectionUrl:url,siteUrl:'sc-domain:velcurriculo.com.br',languageCode:'pt-BR'})});
  const body=await response.json();
  if(!response.ok){const error=new Error('Search Console indisponível') as Error&{status:number;disabled:boolean};error.status=response.status;error.disabled=body?.error?.details?.some((item:any)=>item.reason==='SERVICE_DISABLED')===true;throw error;}
  return parseIndexInspection(url,body);
}
/** Measures indexed canonical pages; this is not proof of appearance in Google Jobs. */
export async function auditGoogleIndex(max=INSPECTION_RUN_LIMIT,deadline=Date.now()+53_000,activationConfirmed=false){
  const lease=await acquireJobsWorker(LOCK);
  if(!lease)return {skipped:true,reason:'worker-active'};
  try{
    const state=await readJobsObject<SearchConsoleState>(PATH)||{version:1,results:{}};
    if(state.failurePolicyVersion!==2){
      // The previous policy blocked the entire catalog for a single transient
      // URL error. Migrate once; permission and quota cooldowns remain intact.
      if(state.lastError==='search-console-temporarily-unavailable'){delete state.lastError;delete state.retryAfter;}
      state.failurePolicyVersion=2;
    }
    // Earlier measurements treated Google's excluded verdict as unknown.
    for(const result of Object.values(state.results))if(result.indexed===null&&result.verdict==='NEUTRAL')result.indexed=false;
    if(state.retryAfter&&Date.parse(state.retryAfter)>Date.now()&&!(activationConfirmed&&state.requiresActivation))return {skipped:true,reason:state.lastError,requiresActivation:!!state.requiresActivation,retryAfter:state.retryAfter};
    const date=googleQuotaDay();if(state.daily?.date!==date)state.daily={date,attempted:0};
    // Sitemap registration must not depend on a URL inspection completing.
    if((!state.sitemapRegisteredAt||Date.now()-Date.parse(state.sitemapRegisteredAt)>7*24*3600000)&&Date.now()+16000<deadline){
      try{state.sitemapRegisteredAt=(await submitJobsSitemap()).registeredAt;delete state.sitemapError;}catch{state.sitemapError='sitemap-registration-unavailable';}
      await writeJobsObject(PATH,state);
    }
    if((!state.googleJobsSitemapRegisteredAt||Date.now()-Date.parse(state.googleJobsSitemapRegisteredAt)>7*24*3600000)&&Date.now()+16000<deadline){
      try{state.googleJobsSitemapRegisteredAt=(await submitJobsSitemap(fetch,'https://velcurriculo.com.br/sitemap-vagas-google.xml')).registeredAt;if(state.sitemapError==='google-jobs-sitemap-registration-unavailable')delete state.sitemapError;}catch{state.sitemapError='google-jobs-sitemap-registration-unavailable';}
      await writeJobsObject(PATH,state);
    }
    if((state.performancePolicyVersion!==2||!state.performanceAttemptedAt||Date.now()-Date.parse(state.performanceAttemptedAt)>6*3600000)&&Date.now()+40000<deadline){
      state.performancePolicyVersion=2;state.performanceAttemptedAt=new Date().toISOString();await writeJobsObject(PATH,state);
      try{state.performance=await googleJobsPerformance();delete state.performanceError;}catch{state.performanceError='search-analytics-unavailable';}
      await writeJobsObject(PATH,state);
    }
    const entries=await getPublicJobs(),targets=selectInspectionTargets(entries,state.results,max,new Date(),state.failures);
    let checked=0;
    const activeUrls=new Set(entries.map(entry=>jobUrl(entry.job))),inactive=Object.values(state.results).filter(result=>!activeUrls.has(result.url)).sort((a,b)=>Date.parse(b.inspectedAt)-Date.parse(a.inspectedAt));
    for(const result of inactive.slice(1000))delete state.results[result.url];
    for(const [url] of Object.entries(state.failures||{}))if(!activeUrls.has(url))delete state.failures![url];
    // Prewarm once instead of obtaining a separate token in every cold request.
    if(targets.length&&Date.now()+31_000>=deadline)return {checked:0,...inspectionCoverage(entries,state)};
    if(targets.length&&state.daily!.attempted<INSPECTION_DAILY_LIMIT&&Date.now()+31_000<deadline){
      try{await serviceAccountAccessToken('searchConsole');}catch{state.lastError='search-console-authentication-unavailable';state.retryAfter=new Date(Date.now()+3600000).toISOString();await writeJobsObject(PATH,state);return {checked:0,...inspectionCoverage(entries,state)};}
    }
    for(let offset=0;offset<targets.length;offset+=INSPECTION_BATCH_SIZE){
      // Reserve OAuth (first batch), the complete request timeout and storage/release time.
      if(Date.now()+23_000>deadline||state.daily!.attempted>=INSPECTION_DAILY_LIMIT)break;
      const batch=targets.slice(offset,offset+Math.min(INSPECTION_BATCH_SIZE,INSPECTION_DAILY_LIMIT-state.daily!.attempted));state.daily!.attempted+=batch.length;await writeJobsObject(PATH,state);
      const results=await Promise.allSettled(batch.map(target=>inspectGoogleIndex(target.url)));
      let failed=0,blocked=false;for(let i=0;i<results.length;i++){const result=results[i];if(result.status==='fulfilled'){state.results[batch[i].url]={...result.value,source:batch[i].source,googleJobsEligible:batch[i].googleJobsEligible};delete state.failures?.[batch[i].url];checked++;}else{failed++;blocked=recordInspectionFailure(state,batch[i].url,result.reason)||blocked;}}
      if(!blocked&&failed>=Math.ceil(batch.length/2)){blocked=true;state.lastError='search-console-temporarily-unavailable';state.retryAfter=new Date(Date.now()+15*60000).toISOString();}
      if(!blocked){delete state.lastError;delete state.retryAfter;delete state.requiresActivation;}
      await writeJobsObject(PATH,state);if(blocked)break;
    }
    return {checked,...inspectionCoverage(entries,state)};
  }finally{await lease.release();}
}
