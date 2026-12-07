import {writeFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {getPublicJobs,readPublicJobSnapshot} from '../server/jobs/registry.js';
import {searchJobs} from '../server/jobs/search.js';
import {jobsSitemap,publicJobPage} from '../server/jobs/pages.js';
import {webIndexingIssues} from '../server/jobs/publication.js';
const native=globalThis.fetch,requests:{category:string;status:number;declaredBytes:number}[]=[];
globalThis.fetch=(async(...args:Parameters<typeof fetch>)=>{
 const response=await native(...args),url=new URL(typeof args[0]==='string'||args[0] instanceof URL?args[0]:args[0].url);
 if(url.hostname.endsWith('.supabase.co'))requests.push({category:url.pathname.includes('/object/info/')?'metadata':url.pathname.includes('/catalog-compressed/')?'compressed-catalog':url.pathname.includes('/object/list/')?'listing':url.pathname.includes('/jobs/')?'other-job-storage':'other',status:response.status,declaredBytes:Number(response.headers.get('content-length')||0)});
 return response;
}) as typeof fetch;
try{
 const now=new Date(),cpu=process.cpuUsage(),start=performance.now(),entries=await getPublicJobs(undefined,now);
 const coldMs=performance.now()-start,coldCpu=process.cpuUsage(cpu),coldRequests=requests.length;
 const warmCpu=process.cpuUsage(),warmStart=performance.now();
 for(let i=0;i<20;i++)assert.equal((await getPublicJobs(undefined,now)).length,entries.length);
 const warmMs=performance.now()-warmStart,warmUsage=process.cpuUsage(warmCpu);
 const snapshot=await readPublicJobSnapshot(undefined,now);assert.deepEqual(snapshot,entries);
 const snapshotCpu=process.cpuUsage(),snapshotStart=performance.now();
 for(let i=0;i<20;i++)assert.equal(await readPublicJobSnapshot(undefined,now),snapshot);
 const snapshot20Ms=performance.now()-snapshotStart,snapshotUsage=process.cpuUsage(snapshotCpu);
 // A copia publicada antes da otimizacao so existe na maquina local (artifacts/ nao vai para a
 // Vercel). O caminho fica numa variavel para o TypeScript nao tentar resolve-lo no build.
 const legacyPath='../artifacts/egress-catalog-hotfix-20261024/server/jobs/search.js';
 const legacySearch=(await import(legacyPath)).searchJobs as typeof searchJobs;
 for(const query of [{pageSize:24},{q:'analista',pageSize:24},{q:'auxiliar',location:'São Paulo'},{mode:'Remoto'},{page:2,pageSize:24}])
   assert.deepEqual(searchJobs(snapshot,query),legacySearch([...entries],query),'Search optimization must match the published implementation');
 const searchCpu=process.cpuUsage(),searchStart=performance.now();
 for(let i=0;i<20;i++)searchJobs(snapshot,{page:i%2+1,pageSize:24});
 const search20Ms=performance.now()-searchStart,searchUsage=process.cpuUsage(searchCpu);
 assert.equal(requests.length,coldRequests,'Warm registry reads must not transfer more data');
 const search=searchJobs(entries,{pageSize:24});assert(search.jobs.length<=24);assert(search.total<=entries.length);
 const sitemap=jobsSitemap(entries,now);assert(sitemap.includes('<?xml'));
 const entry=entries.find(item=>!webIndexingIssues(item.job,item.state,now).length&&item.job.description&&!item.job.descriptionNeedsLoading);
 if(entry)assert.equal(publicJobPage(entry,now).status,200);
 const categories:Record<string,{requests:number;declaredBytes:number;errors:number}>={};
 for(const request of requests){const totals=categories[request.category]??={requests:0,declaredBytes:0,errors:0};totals.requests++;totals.declaredBytes+=request.declaredBytes;totals.errors+=Number(request.status>=400);}
 const report={at:new Date().toISOString(),mode:'read-only; public job data; no providers, messages, payments or index submissions',jobCount:entries.length,open:entries.filter(item=>item.state==='open').length,
 coldMs,coldCpuUs:coldCpu.user+coldCpu.system,warm20Ms:warmMs,warm20CpuUs:warmUsage.user+warmUsage.system,
 snapshot20Ms,snapshot20CpuUs:snapshotUsage.user+snapshotUsage.system,search20Ms,search20CpuUs:searchUsage.user+searchUsage.system,
 categories,searchMatchesPublishedImplementation:true,searchAndSitemapPassed:true,eligiblePagePassed:!!entry,
 limitations:'Local Node process using production Storage. Response header lengths are not the monthly billed egress or Vercel CPU. No customer data exported.'};
 await mkdir('artifacts',{recursive:true});await writeFile(process.env.JOBS_CATALOG_AUDIT_OUTPUT||'artifacts/jobs-catalog-live-read-final-20261101.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{globalThis.fetch=native;}
