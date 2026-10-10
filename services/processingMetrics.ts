export type ProcessingMetric={id:number;task:'import'|'voice';kind:'pdf'|'docx'|'image'|'audio';inputBytes:number;startedAt:number;totalMs:number;phases:Record<string,number>;attempts:number;outcome:'ok'|'error'|'aborted'};
let sequence=0,epoch=0;const metrics:ProcessingMetric[]=[];
export const getProcessingMetrics=()=>structuredClone(metrics);
export function clearProcessingMetrics(){epoch++;metrics.length=0;emit();}
function emit(){if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('vel:processing-metrics'));}
export function startProcessing(task:ProcessingMetric['task'],kind:ProcessingMetric['kind'],inputBytes:number){
  const start=performance.now(),entry:ProcessingMetric={id:++sequence,task,kind,inputBytes,startedAt:Date.now(),totalMs:0,phases:{},attempts:0,outcome:'error'};
  let done=false;const generation=epoch;
  return {
    attempt(){entry.attempts++;},
    async phase<T>(name:string,work:()=>Promise<T>):Promise<T>{const at=performance.now();try{return await work();}finally{entry.phases[name]=(entry.phases[name]||0)+performance.now()-at;}},
    server(response:Response){for(const part of (response.headers.get('server-timing')||'').split(',')){const match=part.trim().match(/^(guard|ocr|extract|provider);dur=([\d.]+)$/);if(match&&Number.isFinite(Number(match[2])))entry.phases['server_'+match[1]]=(entry.phases['server_'+match[1]]||0)+Number(match[2]);}},
    finish(outcome:ProcessingMetric['outcome']){if(done)return;done=true;if(generation!==epoch)return;entry.totalMs=performance.now()-start;entry.outcome=outcome;metrics.push(entry);if(metrics.length>50)metrics.shift();emit();},
  };
}
