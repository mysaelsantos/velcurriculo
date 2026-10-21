/** Run with node --env-file=.env.local --import tsx scripts/jobs-admin.ts status|maintain|review <file>. */
import fs from 'node:fs';
import {getJobsCatalog} from '../server/jobs/catalog.js';
import {getPublicJobs,readJobsObject} from '../server/jobs/registry.js';
import {indexingIssues} from '../server/jobs/publication.js';
import {googleIndexingConfigured,processIndexingQueue} from '../server/jobs/googleIndexing.js';
import {maintainJobs} from '../server/jobs/maintenance.js';
import {reviewJob} from '../server/jobs/review.js';
import {publicationAutomationStatus,synchronizePublications} from '../server/jobs/automation.js';
import {auditGoogleIndex} from '../server/jobs/searchConsole.js';
import {syncEmployerJobs} from '../server/jobs/employers.js';
import {qualificationReport} from '../server/jobs/qualification.js';
import {originResolutionReport,synchronizeOrigins} from '../server/jobs/originResolver.js';
try{
  const command=process.argv[2]||'status';
  if(command==='resolve-origins')console.log(JSON.stringify(await synchronizeOrigins(await getPublicJobs(),Date.now()+30000),null,2));
  else if(command==='origins')console.log(JSON.stringify(await originResolutionReport(await getPublicJobs()),null,2));
  else if(command==='sync-employers')console.log(JSON.stringify(await syncEmployerJobs(Date.now()+45000,fetch,process.argv.includes('--refresh-now')),null,2));
  else if(command==='qualification')console.log(JSON.stringify(qualificationReport(await getPublicJobs(),Number(process.argv[3])||1,process.argv[4]||''),null,2));
  else if(command==='automation-status')console.log(JSON.stringify(await publicationAutomationStatus(),null,2));
  else if(command==='synchronize')console.log(JSON.stringify(await synchronizePublications(),null,2));
  else if(command==='inspect')console.log(JSON.stringify(await auditGoogleIndex(Number(process.argv[3])||30,Date.now()+45000,process.argv.includes('--activation-confirmed')),null,2));
  else if(command==='review'){
    if(!process.argv[3])throw new Error('Informe o caminho do JSON da revisão.');
    console.log(JSON.stringify(await reviewJob(JSON.parse(fs.readFileSync(process.argv[3],'utf8')),'local-server-owner'),null,2));
  }else if(command==='maintain')console.log(JSON.stringify(await maintainJobs(),null,2));
  else if(command==='notify'){
    const max=Math.max(1,Math.min(200,Number(process.argv[3])||200));
    console.log(JSON.stringify(await processIndexingQueue(await getPublicJobs(),max),null,2));
  }
  else if(command==='status'){
    const catalog=await getJobsCatalog();
    const entries=await getPublicJobs(catalog),reasons:Record<string,number>={};
    const ledger=await readJobsObject<{published:Record<string,unknown>;pending:Record<string,unknown>;daily?:unknown}>('jobs/publications/google-indexing-v1.json');
    for(const entry of entries)for(const reason of indexingIssues(entry.job,entry.state))reasons[reason]=(reasons[reason]||0)+1;
    console.log(JSON.stringify({updatedAt:catalog.fetchedAt,selection:catalog.jobs.length,known:entries.length,open:entries.filter(entry=>entry.state==='open').length,
      eligibleForGoogle:entries.filter(entry=>!indexingIssues(entry.job,entry.state).length).length,googleCredentialConfigured:googleIndexingConfigured(),
      coverage:'Seleção das fontes integradas; não representa o total nacional.',sources:catalog.sources,unavailableSources:catalog.unavailableSources,
      google:{acceptedUniquePages:Object.keys(ledger?.published||{}).length,pending:Object.keys(ledger?.pending||{}).length,indexedPages:null,daily:ledger?.daily||null},reasons},null,2));
  }else throw new Error('Use status, automation-status, synchronize, inspect [limite] [--activation-confirmed], maintain, notify [limite] ou review <arquivo>.');
}catch{console.error('Não foi possível concluir. Verifique o comando, os dados e a configuração privada do servidor.');process.exitCode=1;}
