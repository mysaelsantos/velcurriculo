import {getJobicyCatalog,refreshJobicyStatuses} from './jobicy.js';
import {getWwrCatalog} from './wwr.js';
import {getPublicJobs,readJobsObject,writeJobsObject,jobsBucket,saveSourceChecks,type SourceCheck,type PublicJob} from './registry.js';
import {indexingIssues,webIndexingIssues} from './publication.js';
import {processIndexingQueue,GOOGLE_DAILY_LIMIT,googleQuotaDay} from './googleIndexing.js';
import {acquireJobsWorker} from './workerLease.js';
import {syncEmployerJobs} from './employers.js';
import {qualificationReport} from './qualification.js';
import {inspectionCoverage,type SearchConsoleState} from './searchConsole.js';
import {synchronizeOrigins,originResolutionReport} from './originResolver.js';
import {priorityLocations,placeKey} from './priorityLocations.js';
const STATUS='jobs/publications/automation-status-v1.json',LOCK='jobs/publications/automation-worker.json';
export function publicationSummary(entries:PublicJob[],now=new Date()){
  const sources:Record<string,{open:number;closed:number;unverified:number;webIndexable:number;googleJobsEligible:number;oldestConfirmation:string|null}>={};
  for(const entry of entries){const row=sources[entry.job.sourceName||'VelCurrículo']??={open:0,closed:0,unverified:0,webIndexable:0,googleJobsEligible:0,oldestConfirmation:null};row[entry.state]++;
    if(!webIndexingIssues(entry.job,entry.state,now).length)row.webIndexable++;
    if(!indexingIssues(entry.job,entry.state,now).length)row.googleJobsEligible++;
    if(entry.state==='open'&&(!row.oldestConfirmation||entry.lastSeenAt<row.oldestConfirmation))row.oldestConfirmation=entry.lastSeenAt;
  }
  return {known:entries.length,open:entries.filter(e=>e.state==='open').length,webIndexable:Object.values(sources).reduce((sum,row)=>sum+row.webIndexable,0),googleJobsEligible:Object.values(sources).reduce((sum,row)=>sum+row.googleJobsEligible,0),indexedPages:null as number|null,googleJobsAppearances:null as number|null,sources};
}
export async function publicationAutomationStatus(){
  const [entries,lastRun,ledger,inspections]=await Promise.all([getPublicJobs(),readJobsObject(STATUS),readJobsObject<{published:Record<string,{url:string}>;pending:Record<string,{url:string;type:string}>;daily?:unknown}>('jobs/publications/google-indexing-v1.json'),readJobsObject<SearchConsoleState>('jobs/publications/search-console-v1.json')]);
  const {jobs:_,...qualification}=qualificationReport(entries);
  const origins=await originResolutionReport(entries);
  const {jobUrl}=await import('./publication.js');
  const priorityMunicipalities=priorityLocations().map(place=>{const jobs=entries.filter(e=>e.state==='open'&&(e.job.locationDetails?placeKey(e.job.locationDetails.addressLocality)===placeKey(place.city)&&e.job.locationDetails.addressRegion===place.region:placeKey(e.job.location||'')===placeKey(place.city+' '+place.region)));
    const qualified=jobs.filter(e=>!indexingIssues(e.job,e.state).length),urls=new Set(qualified.map(e=>jobUrl(e.job))),measured=jobs.filter(e=>!!inspections?.results[jobUrl(e.job)]);
    return {...place,advertisements:jobs.length,googleJobsEligible:qualified.length,acceptedNotifications:qualified.filter(e=>ledger?.published[e.job.id]?.url===jobUrl(e.job)).length,pendingUpdates:Object.values(ledger?.pending||{}).filter(task=>task.type==='URL_UPDATED'&&urls.has(task.url)).length,inspected:measured.length,confirmedIndexed:measured.filter(e=>inspections?.results[jobUrl(e.job)].indexed===true).length,googleJobsAppearances:null};});
  return {checkedAt:new Date().toISOString(),...publicationSummary(entries),qualification,origins,priorityMunicipalities,lastRun,google:{acceptedUniqueNotifications:Object.keys(ledger?.published||{}).length,pending:Object.keys(ledger?.pending||{}).length,daily:ledger?.daily||null,indexedPages:null},inspections:inspectionCoverage(entries,inspections)};
}
/** Refresh eligible sources, check authoritative status and deliver a deduplicated Google queue. */
export async function synchronizePublications(deadline=Date.now()+53_000){
  const startedAt=new Date().toISOString(),lease=await acquireJobsWorker(LOCK);
  if(!lease)return {skipped:true,reason:'worker-active'};
  try{
    const ledger=await readJobsObject<{daily?:{date:string;attempted:number}}>('jobs/publications/google-indexing-v1.json').catch(()=>null);
    const notificationsExhausted=ledger?.daily?.date===googleQuotaDay()&&ledger.daily.attempted>=GOOGLE_DAILY_LIMIT;
    // When today's notification budget is spent, use the otherwise idle time to
    // finish source imports. Still reserve status checking and queue persistence.
    const employerDeadline=Math.min(deadline-(notificationsExhausted?17000:22000),Date.now()+(notificationsExhausted?32000:20000));
    const [employers,...results]=await Promise.allSettled([syncEmployerJobs(employerDeadline),getJobicyCatalog(),getWwrCatalog()]);
    const catalogs=results.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
    const entries=await getPublicJobs({fetchedAt:startedAt,jobs:catalogs.flatMap(catalog=>catalog.jobs)});
    const checks=await readJobsObject<Record<string,SourceCheck>>('jobs/publications/checks-v1.json')||{};
    const statuses=await refreshJobicyStatuses(entries.map(e=>e.job).filter(job=>job.status!=='archived'),checks,Math.min(deadline-(notificationsExhausted?5000:23000),Date.now()+10_000));
    if(statuses.checked||statuses.unknown)await saveSourceChecks(checks);
    const origins=await synchronizeOrigins(entries,Math.min(deadline-(notificationsExhausted?4000:18000),Date.now()+9000)).catch(()=>({error:'origin-resolution-unavailable'}));
    const current=await getPublicJobs();
    const google=await processIndexingQueue(current,GOOGLE_DAILY_LIMIT,deadline-1_000);
    const report={startedAt,finishedAt:new Date().toISOString(),...publicationSummary(current),employers:employers.status==='fulfilled'?employers.value:{error:'synchronization-unavailable'},origins,statuses,unavailableSources:results.flatMap((result,index)=>result.status==='rejected'?[['Jobicy','We Work Remotely'][index]]:[]),google};
    await writeJobsObject(STATUS,report);return report;
  }finally{await lease.release();}
}
