/** Private operator diagnostics and bounded recovery. Never creates credentials or calls paid endpoints. */
import {readJobsObject,jobsBucket} from '../server/jobs/registry.js';
import {getFreeRemoteCatalog,syncFreeRemoteBatch} from '../server/jobs/freeRemote.js';
const command=process.argv[2]||'status';
if(command==='status'){
  const progress=await readJobsObject('jobs/free-remote/progress-v1.json'),worker=await readJobsObject('jobs/free-remote/worker.json'),catalog=await getFreeRemoteCatalog().catch(()=>null);
  console.log(JSON.stringify({progress,worker,known:catalog?.jobs.length||0},null,2));
}else if(command==='sync')console.log(JSON.stringify(await syncFreeRemoteBatch(),null,2));
else if(command==='recover-worker'){
  const worker=await readJobsObject<{startedAt:string}>('jobs/free-remote/worker.json');
  if(!worker||!Number.isFinite(Date.parse(worker.startedAt))||Date.now()-Date.parse(worker.startedAt)<600000)throw Error('Only a worker older than ten minutes can be recovered.');
  const result=await jobsBucket().remove(['jobs/free-remote/worker.json']);if(result.error)throw Error('Recovery failed');console.log('Recovered stale import worker.');
}else throw Error('Use status, sync or recover-worker');
