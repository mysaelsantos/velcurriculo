/** Import an authorized public feed. --probe reuses the recent read-only sample. No Google notifications. */
import fs from 'node:fs';
import {empregandoCatalog,fetchEmpregandoCatalog,saveEmpregandoCatalog} from '../server/jobs/empregando.js';
import {getPublicJobs,hydratePublicJob} from '../server/jobs/registry.js';
import {indexingIssues} from '../server/jobs/publication.js';
try{
  const file=process.argv.includes('--probe')?'artifacts/empregando-brasil-feed-probe.txt':null;
  if(file&&Date.now()-fs.statSync(file).mtimeMs>12*3_600_000)throw new Error('Probe is stale');
  const full=file?empregandoCatalog(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''),new Date(fs.statSync(file).mtimeMs)):await fetchEmpregandoCatalog();
  const index=await saveEmpregandoCatalog(full),entries=(await getPublicJobs()).filter(entry=>entry.job.sourceName==='Empregando Brasil');
  let matching=0;
  for(const prefix of '0123456789abcdef'){
    const entry=entries.find(entry=>entry.job.id[0]===prefix);if(!entry)continue;
    const hydrated=await hydratePublicJob(entry),original=full.jobs.find(job=>job.id===entry.job.id)!;
    if(hydrated.job.description!==original.description||hydrated.job.applyUrl!==original.applyUrl)throw new Error('Description round trip differs');matching++;
  }
  const report={checkedAt:new Date().toISOString(),received:full.received,imported:index.jobs.length,excluded:full.excluded,
    open:entries.filter(entry=>entry.state==='open').length,googleEligible:entries.filter(entry=>!indexingIssues(entry.job,entry.state).length).length,
    indexBytes:Buffer.byteLength(JSON.stringify(index)),sourceDescriptionBytes:Buffer.byteLength(JSON.stringify(full)),descriptionShardsVerified:matching,
    categories:Object.fromEntries([...new Set(full.jobs.map(job=>job.category||'Outras áreas'))].map(category=>[category,full.jobs.filter(job=>job.category===category).length])),
    modes:Object.fromEntries([...new Set(full.jobs.map(job=>job.workMode||'Não informada'))].map(mode=>[mode,full.jobs.filter(job=>(job.workMode||'Não informada')===mode).length]))};
  fs.writeFileSync('artifacts/empregando-initial-sync.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}catch{console.error('A importação Empregando Brasil não concluiu. Não foi enviada nenhuma notificação ao Google.');process.exitCode=1;}
