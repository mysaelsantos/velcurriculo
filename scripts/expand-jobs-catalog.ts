/** Authorized one-time expansion: five Jooble requests, reuse the recent WWR probe. No Google sends. */
import fs from 'node:fs';
import {fetchJoobleCatalog,saveJoobleCatalog} from '../server/jobs/jooble.js';
import {wwrCatalog,saveWwrCatalog} from '../server/jobs/wwr.js';
import {getPublicJobs} from '../server/jobs/registry.js';
import {indexingIssues} from '../server/jobs/publication.js';
try{
  const path='artifacts/wwr-probe.xml',mtime=fs.statSync(path).mtimeMs;
  if(Date.now()-mtime>3_600_000)throw new Error('Probe too old');
  const wwr=wwrCatalog(fs.readFileSync(path,'utf8').replace(/^\uFEFF/,''),new Date(mtime));
  const jooble=await fetchJoobleCatalog(process.env.JOOBLE_API_KEY!);
  await saveJoobleCatalog(jooble);await saveWwrCatalog(wwr);
  const entries=await getPublicJobs(),report={checkedAt:new Date().toISOString(),jooble:{requests:5,imported:jooble.jobs.length,queries:jooble.queries},wwr:{received:wwr.received,imported:wwr.jobs.length,excluded:wwr.excluded},
    known:entries.length,open:entries.filter(entry=>entry.state==='open').length,eligible:entries.filter(entry=>!indexingIssues(entry.job,entry.state).length).length};
  fs.writeFileSync('artifacts/jobs-expansion-audit.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}catch{console.error('Não foi possível ampliar os catálogos. Nenhum envio ao Google foi feito.');process.exitCode=1;}
