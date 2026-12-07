import type {VercelRequest,VercelResponse} from '../http/vercelTypes.js';
import {getPublicJobs,readPublicJobSnapshot,hydratePublicJob,type PublicJob} from './registry.js';
import {parseJobSearch,searchJobs} from './search.js';
import {getEmpregandoCatalog} from './empregando.js';
import {syncFreeRemoteBatch} from './freeRemote.js';
import {jobDirectory,jobsSitemap,pagesSitemap,sitemapIndex,publicJobPage,missingJobPage,relatedJobs} from './pages.js';
import {JOB_ID,jobUrl,webIndexingIssues} from './publication.js';
import {maintainJobs,requireMaintenance} from './maintenance.js';
import {synchronizePublications,publicationAutomationStatus} from './automation.js';
import {auditGoogleIndex} from './searchConsole.js';
import {qualificationReport} from './qualification.js';

export const PUBLIC_JOB_ROUTES=['jobs-directory','job-page','sitemap-index','sitemap-pages','sitemap-jobs','sitemap-google-jobs'];
/** CDN lifetime is bounded by both the next expiry and availability confirmation.
 * No stale-while-revalidate: an expired JobPosting must never be served stale. */
export function publicJobsCacheControl(entries:PublicJob[],now=new Date(),maximum=300){
  let seconds=maximum;
  for(const entry of entries){if(entry.state!=='open')continue;
    for(const limit of [Date.parse(entry.lastSeenAt)+48*3600000,Date.parse(entry.job.validThrough||'')])if(Number.isFinite(limit))seconds=Math.min(seconds,Math.floor((limit-now.getTime())/1000)-1);
  }
  return seconds>0?`public, max-age=0, s-maxage=${seconds}, must-revalidate`:'no-store';
}
export async function handleJobRoutes(req:VercelRequest,res:VercelResponse,route:string):Promise<boolean>{
  if(route==='jobs-maintenance'||route==='jobs-indexing'||route==='jobs-empregando-sync'||route==='jobs-free-sync'||route==='jobs-automation-status'||route==='jobs-google-audit'||route==='jobs-qualification'){
    requireMaintenance(req.headers.authorization);
    if(req.method!=='GET'){res.status(405).json({message:'Método não permitido.'});return true;}
    if(route==='jobs-qualification'){const page=Math.min(1000,Math.max(1,Math.floor(Number(req.query.page)||1))),source=typeof req.query.source==='string'?req.query.source.slice(0,100):'';res.status(200).json(qualificationReport(await getPublicJobs(),page,source));return true;}
    if(route==='jobs-automation-status'){res.status(200).json(await publicationAutomationStatus());return true;}
    if(route==='jobs-google-audit'){res.status(200).json(await auditGoogleIndex());return true;}
    if(route==='jobs-free-sync'){res.status(200).json(await syncFreeRemoteBatch());return true;}
    if(route==='jobs-empregando-sync'){const catalog=await getEmpregandoCatalog();res.status(200).json({source:catalog.provider,received:catalog.received,imported:catalog.jobs.length,excluded:catalog.excluded,updatedAt:catalog.fetchedAt});return true;}
    res.status(200).json(route==='jobs-maintenance'?await maintainJobs():await synchronizePublications());return true;
  }
  if(!PUBLIC_JOB_ROUTES.includes(route))return false;
  res.setHeader('X-Robots-Tag','noindex,follow');
  if(!['GET','HEAD'].includes(req.method||'')){res.status(405).send('Método não permitido.');return true;}
  const send=(body:string,type:string,status=200,robots='noindex,follow',cache='no-store')=>{
    res.setHeader('Content-Type',type+'; charset=utf-8');
    res.setHeader('X-Robots-Tag',robots);
    res.setHeader('Cache-Control',cache);
    if(status===503)res.setHeader('Retry-After','300');
    res.status(status).send(req.method==='HEAD'?'':body);
  };
  if(route==='sitemap-index'){send(sitemapIndex(),'application/xml');return true;}
  if(route==='sitemap-pages'){send(pagesSitemap(),'application/xml');return true;}
  // Public crawling reads the synchronized registry. Feed updates belong to the
  // scheduled workers, never to every individual page a crawler opens.
  const snapshot=await readPublicJobSnapshot(),entries=[...snapshot];
  if(route==='sitemap-jobs'||route==='sitemap-google-jobs'){send(jobsSitemap(entries,new Date(),route==='sitemap-google-jobs'),'application/xml',200,'noindex,follow',publicJobsCacheControl(entries));return true;}
  if(route==='jobs-directory'){
    const q=typeof req.query.q==='string'?req.query.q.slice(0,120):'';
    const local=typeof req.query.local==='string'?req.query.local.slice(0,120):'';
    const filters=parseJobSearch({...req.query,q,local});
    const result=searchJobs(snapshot,{...filters,pageSize:24}),outOfRange=result.page>1&&!result.jobs.length,robots=outOfRange||q||local||filters.category!=='Todas as áreas'||filters.mode!=='Todas'?'noindex,follow':'index,follow';
    send(jobDirectory(entries,q,local,filters.page,filters.category,filters.mode,result),'text/html',outOfRange?404:200,robots,outOfRange?'no-store':publicJobsCacheControl(entries,new Date(),60));return true;
  }
  const id=typeof req.query.jobId==='string'?req.query.jobId:'';
  const entry=JOB_ID.test(id)?entries.find(item=>item.job.id===id):undefined;
  if(entry&&!webIndexingIssues(entry.job,entry.state).length){
    const slug=jobUrl(entry.job).split('/').at(-1);
    if(req.query.slug!==slug){res.setHeader('Location',jobUrl(entry.job));res.status(308).send('');return true;}
  }
  const hydrated=entry?await hydratePublicJob(entry):undefined,page=hydrated?publicJobPage(hydrated,new Date(),relatedJobs(hydrated,entries)):missingJobPage();
  send(page.html,'text/html',page.status,page.robots,hydrated?.state==='open'?publicJobsCacheControl([hydrated]):'no-store');return true;
}
