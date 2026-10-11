import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {emptyResume} from '../features/vel/velModel.js';
const key=randomBytes(32).toString('hex'),port=43191;
const semantic=process.env.INTENT_TEST_SEMANTIC==='1';
const semanticFailure=process.env.INTENT_TEST_SEMANTIC_FAILURE==='1';
let unavailable:()=>void;const semanticUnavailable=new Promise<void>(resolve=>{unavailable=resolve;});
let semanticReady:Promise<void>;let ready:()=>void;semanticReady=new Promise(resolve=>{ready=resolve;});
const child=spawn(process.execPath,['--import','tsx','packages/intent-engine/server.ts'],{env:{...process.env,INTENT_API_KEY:key,INTENT_API_PORT:String(port),INTENT_SEMANTIC:semantic||semanticFailure?'1':'0',INTENT_EXPERIMENTAL:semantic?'1':'0'},stdio:['ignore','pipe','pipe']});
try {
 await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('API startup timeout')),semantic?60000:10000);child.stdout.on('data',chunk=>{if(String(chunk).includes('Intent semantic: ready'))ready();if(String(chunk).includes('Intent API:')){clearTimeout(timer);resolve();}});child.on('error',reject);child.on('exit',code=>{if(code)reject(new Error('API exited '+code));});child.stderr.on('data',chunk=>{if(String(chunk).includes('unavailable; rules remain active'))unavailable();console.error(String(chunk));});});
 const request={message:'Coloque a idade como 23 anos',domain:'vel.resume',catalogVersion:'vel-resume-1',context:emptyResume()};
 const post=(body:unknown,auth=true)=>fetch(`http://127.0.0.1:${port}/v1/interpret`,{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(body)});
 assert.equal((await post(request,false)).status,401);
 const response=await post(request);assert.equal(response.status,200);assert.deepEqual((await response.json()).segments[0].operations,[{op:'set',field:'age',value:'23'}]);
 assert.equal((await post({...request,domain:'client-code'})).status,400);
 assert.equal((await post({...request,catalogVersion:'old'})).status,400);
 assert.equal((await post({...request,context:{}})).status,400);
 assert.equal((await post({...request,message:'x'.repeat(65000)})).status,413);
 assert.equal((await fetch(`http://127.0.0.1:${port}/v1/interpret`)).status,404);
 const v2={...request,catalogVersion:'vel-resume-2'};
 const postV2=(body:unknown)=>fetch(`http://127.0.0.1:${port}/v2/interpret`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(body)});
 for(const [message,operations]of [
  ['Troca o template para a Moderna.',[{op:'style',template:'modern'}]],
  ['Adicione idade, 23 anos.',[{op:'set',field:'age',value:'23'}]],
 ]){
  const current=await postV2({...v2,message});assert.equal(current.status,200);assert.deepEqual((await current.json()).segments[0].operations,operations);
  const legacy=await post({...request,message});assert.equal(legacy.status,200);assert.deepEqual((await legacy.json()).segments[0].operations,operations);
 }
 const spellingMessage='Troque o nome para Gleice Kelly com Gleice com Y e S.';
 const spelling=await(await postV2({...v2,message:spellingMessage})).json();
 assert.equal(spelling.segments[0].kind,'clarify');assert.deepEqual(spelling.segments[0].operations,[]);assert.equal(spelling.dialogue.pending.slot,'value');
 const spellingAnswer=await(await postV2({...v2,message:'Gleysy Kelly',dialogue:spelling.dialogue})).json();assert.deepEqual(spellingAnswer.segments[0].operations,[{op:'set',field:'name',value:'Gleysy Kelly'}]);
 const legacySpelling=await(await post({...request,message:spellingMessage})).json();assert.equal(legacySpelling.segments[0].kind,'clarify');assert.deepEqual(legacySpelling.segments[0].operations,[]);assert.equal(legacySpelling.dialogue,undefined);
 assert.equal((await postV2({...v2,message:'x'.repeat(4001)})).status,400);
 assert.equal((await postV2({...v2,dialogue:{session:'test',revision:-1,touchedAt:Date.now()}})).status,400);
 const pending=await(await postV2({...v2,message:'Adicione espanhol'})).json();assert.equal(pending.dialogue.pending.slot,'level');assert.equal(pending.segments[0].operations.length,0);
 const answered=await(await postV2({...v2,message:'Intermediário',dialogue:pending.dialogue})).json();assert.equal(answered.segments[0].operations[0].level,'Intermediário');assert.equal(answered.groups[0].atomic,true);
 const legacy=await(await post({...request,message:'Adicione espanhol intermediário'})).json();assert.equal(legacy.version,'vel-resume-1');assert.equal(legacy.segments[0].operations.length,0);assert.equal(legacy.dialogue,undefined);
 const repeat=await(await postV2({...v2,message:'Intermediário'})).json();assert(repeat.segments.every((s:any)=>!s.operations.length),'API stores no sessions');
 const ambiguousContext={...v2.context,courses:[{id:'c1',name:'Excel',institution:'',completionDate:''}],skills:['Excel','Word']};
 const namedUndo=await(await postV2({...v2,context:ambiguousContext,message:'Desfaça o nome do curso Excel'})).json();assert.equal(namedUndo.controlTarget,'courses.name');assert.equal(namedUndo.controlItemId,'c1');
 const legacyUndo=await(await post({...request,context:ambiguousContext,message:'Desfaça o nome do curso Excel'})).json();assert.equal(legacyUndo.control,undefined);assert.equal(legacyUndo.controlItemId,undefined);assert.equal(legacyUndo.segments[0].kind,'clarify');assert.equal(legacyUndo.segments[0].target,'courses');assert.equal(legacyUndo.segments[0].operations.length,0);
 const section=await(await postV2({...v2,context:ambiguousContext,message:'substitua Excel por Power BI'})).json();assert.equal(section.dialogue.pending.slot,'collection');
 const legacySection=await(await post({...request,context:ambiguousContext,message:'substitua Excel por Power BI'})).json();assert.equal(legacySection.segments[0].target,undefined);assert.equal(legacySection.segments[0].operations.length,0);assert.equal(legacySection.segments[0].choices,undefined);
 const sectionAnswer=await postV2({...v2,context:ambiguousContext,message:'habilidades',dialogue:section.dialogue});assert.equal(sectionAnswer.status,200);assert.deepEqual((await sectionAnswer.json()).segments[0].operations,[{op:'skills',add:['Power BI'],remove:['Excel']}]);
 assert.equal((await postV2({...v2,dialogue:{...section.dialogue,focus:'server-code'}})).status,400);
 assert.equal((await postV2({...v2,dialogue:{...section.dialogue,pending:{...section.dialogue.pending,targetIds:['constructor']}}})).status,400);
 assert.equal((await postV2({...v2,dialogue:{...section.dialogue,pending:{...section.dialogue.pending,taskId:0}}})).status,400);
 if(semanticFailure){
  await Promise.race([semanticUnavailable,new Promise((_,reject)=>setTimeout(()=>reject(Error('Expected semantic preparation failure')),10000).unref())]);
  const result=await(await postV2({...v2,message:'Tenho 24 anos'})).json();assert.deepEqual(result.segments[0].operations,[{op:'set',field:'age',value:'24'}]);assert.equal(result.segments[0].evidence,'rule');
 }
 if(semantic){
  await Promise.race([semanticReady,new Promise((_,reject)=>setTimeout(()=>reject(Error('Semantic startup timeout')),60000).unref())]);
  const result=await(await post({...request,message:'Atualize como a pessoa se chama para João da Silva'})).json();assert.equal(result.segments[0].evidence,'semantic');assert.deepEqual(result.segments[0].operations,[{op:'set',field:'name',value:'João da Silva'}]);
  for(const message of ['Não altere minha idade','Meu irmão tem 23 anos','Trabalhei 23 anos']){const result=await(await post({...request,message})).json();assert(result.segments.every((s:any)=>s.operations.length===0),message);}
 }
 console.log('PASS API local: authenticated interpretation, closed domain/catalog, payload limits;',semantic?'real CPU semantic edit and critical negatives; no provider calls':semanticFailure?'semantic preparation failure preserves rules; no provider calls':'rules only; no model/provider calls');
} finally {child.kill();}
