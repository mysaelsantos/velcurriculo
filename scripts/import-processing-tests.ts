import assert from 'node:assert/strict';
import {orderedPdfText,type ImportPdfDocument} from '../shared/importPdfPages';
import {clearProcessingMetrics,getProcessingMetrics,startProcessing} from '../services/processingMetrics';
import {VOICE_PROVIDER_TIMEOUT_MS,VOICE_REQUEST_TIMEOUT_MS,VOICE_SETTLE_TIMEOUT_MS} from '../shared/voiceRequestPolicy';

const item=(str:string)=>({str,width:str.length*6,transform:[1,0,0,1,0,0]});
function documentFixture(lines:string[],delay=0,fail=0){
  let inFlight=0,max=0;const cleaned:number[]=[],visited:number[]=[];
  const pdf:ImportPdfDocument={numPages:lines.length,async getPage(page){
    visited.push(page);inFlight++;max=Math.max(max,inFlight);
    return {async getTextContent(){await new Promise(resolve=>setTimeout(resolve,delay+(page%2?3:0)));if(page===fail)throw new Error('page failed');return {items:[item(lines[page-1])]};},cleanup(){cleaned.push(page);inFlight--;}};
  }};
  return {pdf,cleaned,visited,get max(){return max;}};
}
let checked=0;
for(const width of [1,2,1.5,10,NaN]){
  const fixture=documentFixture(['Primeira página','Segunda página','Última página']);
  assert.equal(await orderedPdfText(fixture.pdf,undefined,width),'Primeira página\n\nSegunda página\n\nÚltima página\n\n');
  assert.equal(fixture.cleaned.length,3);assert.ok(fixture.max<=2);checked++;
}
const capped=documentFixture(Array.from({length:20},(_,i)=>`Página ${i+1}`));
const cappedText=await orderedPdfText(capped.pdf);assert.ok(cappedText.includes('Página 12'));assert.ok(!cappedText.includes('Página 13'));assert.equal(capped.cleaned.length,12);checked++;
const longLines=['a'.repeat(40000),'b'.repeat(40000),'c'.repeat(40000)];
const serial=await orderedPdfText(documentFixture(longLines).pdf,undefined,1),parallel=await orderedPdfText(documentFixture(longLines).pdf);
assert.equal(parallel,serial);assert.equal(parallel.length,60000);checked++;
const unusedFailure=documentFixture(['a'.repeat(60000),'ignored'],0,2);assert.equal((await orderedPdfText(unusedFailure.pdf)).length,60000);assert.equal(unusedFailure.cleaned.length,2);checked++;
const failed=documentFixture(['A','B'],0,1);await assert.rejects(orderedPdfText(failed.pdf),/page failed/);assert.deepEqual(failed.cleaned.sort(),[1,2]);checked++;
const cancelled=documentFixture(['A','B','C'],10),controller=new AbortController();
const pending=orderedPdfText(cancelled.pdf,controller.signal);controller.abort();await assert.rejects(pending);assert.equal(cancelled.cleaned.length,2);assert.equal(cancelled.visited.length,2);checked++;
const preCancelled=new AbortController();preCancelled.abort();const untouched=documentFixture(['A']);await assert.rejects(orderedPdfText(untouched.pdf,preCancelled.signal));assert.equal(untouched.visited.length,0);checked++;

clearProcessingMetrics();const first=startProcessing('import','pdf',1024),second=startProcessing('voice','audio',256);
await first.phase('prepare',async()=>42);first.attempt();first.server(new Response(null,{headers:{'Server-Timing':'guard;dur=2.1, extract;dur=20, secret;dur=123, ocr;dur=NaN'}}));first.finish('ok');first.finish('error');second.finish('aborted');
const metrics=getProcessingMetrics();assert.equal(metrics.length,2);assert.notEqual(metrics[0].id,metrics[1].id);assert.equal(metrics[0].outcome,'ok');assert.equal(metrics[0].phases.server_extract,20);assert.equal(metrics[0].phases.server_secret,undefined);assert.equal(metrics[0].phases.server_ocr,undefined);checked++;
metrics[0].phases.prepare=999;assert.notEqual(getProcessingMetrics()[0].phases.prepare,999);checked++;
const obsolete=startProcessing('import','docx',10);clearProcessingMetrics();obsolete.finish('ok');assert.equal(getProcessingMetrics().length,0);checked++;
for(let i=0;i<55;i++)startProcessing('voice','audio',100).finish('ok');assert.equal(getProcessingMetrics().length,50);assert.deepEqual(Object.keys(getProcessingMetrics()[0]).sort(),['attempts','id','inputBytes','kind','outcome','phases','startedAt','task','totalMs'].sort());checked++;
assert.ok(VOICE_REQUEST_TIMEOUT_MS>VOICE_PROVIDER_TIMEOUT_MS&&VOICE_SETTLE_TIMEOUT_MS>VOICE_REQUEST_TIMEOUT_MS);checked++;
clearProcessingMetrics();console.log(`PASS ${checked} import/metrics contracts: ordering, limits, cleanup, cancellation, bounded privacy, timeout policy`);
