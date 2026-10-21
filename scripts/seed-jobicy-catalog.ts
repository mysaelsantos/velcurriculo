/** Private operator utility. --probe reuses the read-only sample instead of making another feed request. */
import fs from 'node:fs';
import {fetchJobicyCatalog,saveJobicyCatalog,refreshJobicyStatuses} from '../server/jobs/jobicy.js';
import {getPublicJobs,readJobsObject,saveSourceChecks,type SourceCheck} from '../server/jobs/registry.js';
import {indexingIssues,jobUrl} from '../server/jobs/publication.js';
try{
  const probe=process.argv.includes('--probe')?'artifacts/jobicy-probe.json':null;
  const catalog=probe?await fetchJobicyCatalog((async()=>new Response(fs.readFileSync(probe,'utf8'))) as typeof fetch,new Date(fs.statSync(probe).mtimeMs)):await fetchJobicyCatalog();
  await saveJobicyCatalog(catalog);
  const entries=await getPublicJobs(),checks=await readJobsObject<Record<string,SourceCheck>>('jobs/publications/checks-v1.json')||{};
  const statuses=await refreshJobicyStatuses(entries.map(entry=>entry.job),checks,Date.now()+30_000);await saveSourceChecks(checks);
  const current=(await getPublicJobs()).filter(entry=>entry.job.sourceName==='Jobicy');
  const report={imported:catalog.jobs.length,complete:catalog.complete,pages:catalog.pages,statuses,open:current.filter(entry=>entry.state==='open').length,
    eligible:current.filter(entry=>!indexingIssues(entry.job,entry.state).length).length,
    examples:current.filter(entry=>!indexingIssues(entry.job,entry.state).length).slice(0,3).map(entry=>({title:entry.job.title,company:entry.job.company,url:jobUrl(entry.job)}))};
  fs.writeFileSync('artifacts/jobicy-initial-sync.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}catch{console.error('Não foi possível importar e conferir a fonte Jobicy. Nenhuma notificação foi enviada ao Google.');process.exitCode=1;}
