import {createHash,randomUUID} from 'node:crypto';
import {jobsBucket,readJobsObject} from './registry.js';
type Worker={startedAt:string;runId?:string};
const duplicate=(error:any)=>['400','409'].includes(String(error?.statusCode))&&/exist|duplicate/i.test(error?.message||'');
/** Functions have a 60s hard limit; recover abandoned workers after ten minutes.
 * A unique recovery marker prevents two recoverers from deleting a fresh lease.
 */
export async function acquireJobsWorker(path:string,now=Date.now()){
  if(!/^jobs\/[a-z0-9/-]+\.json$/.test(path))throw Error('Caminho de trava inválido.');
  const bucket=jobsBucket(),worker:Worker={startedAt:new Date(now).toISOString(),runId:randomUUID()};
  const claim=()=>bucket.upload(path,Buffer.from(JSON.stringify(worker)),{contentType:'application/json',upsert:false});
  let result=await claim();
  if(result.error){
    if(!duplicate(result.error))throw Error('Não foi possível proteger a rotina.');
    const previous=await readJobsObject<Worker>(path),age=previous?now-Date.parse(previous.startedAt):NaN;
    if(!previous||!Number.isFinite(age)||age<600_000)return null;
    const generation=createHash('sha256').update(JSON.stringify(previous)).digest('hex');
    const marker=await bucket.upload(path+'.recovery-'+generation,Buffer.from('{}'),{contentType:'application/json',upsert:false});
    if(marker.error){if(duplicate(marker.error))return null;throw Error('Não foi possível recuperar a rotina.');}
    const current=await readJobsObject<Worker>(path);
    if(JSON.stringify(current)!==JSON.stringify(previous))return null;
    const removed=await bucket.remove([path]);if(removed.error)throw Error('Não foi possível recuperar a rotina.');
    result=await claim();if(result.error){if(duplicate(result.error))return null;throw Error('Não foi possível reiniciar a rotina.');}
  }
  return {runId:worker.runId,release:async()=>{const current=await readJobsObject<Worker>(path);if(current?.runId!==worker.runId)return;const released=await bucket.remove([path]);if(released.error)throw Error('Não foi possível liberar a rotina.');}};
}
