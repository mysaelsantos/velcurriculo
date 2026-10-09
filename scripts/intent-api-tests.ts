import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {emptyResume} from '../features/vel/velModel.js';
const key=randomBytes(32).toString('hex'),port=43191;
const semantic=process.env.INTENT_TEST_SEMANTIC==='1';
const child=spawn(process.execPath,['--import','tsx','packages/intent-engine/server.ts'],{env:{...process.env,INTENT_API_KEY:key,INTENT_API_PORT:String(port),INTENT_SEMANTIC:semantic?'1':'0',INTENT_EXPERIMENTAL:semantic?'1':'0'},stdio:['ignore','pipe','pipe']});
try {
 await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('API startup timeout')),semantic?60000:10000);child.stdout.on('data',chunk=>{if(String(chunk).includes('Intent API:')){clearTimeout(timer);resolve();}});child.on('error',reject);child.on('exit',code=>{if(code)reject(new Error('API exited '+code));});child.stderr.on('data',chunk=>console.error(String(chunk)));});
 const request={message:'Coloque a idade como 23 anos',domain:'vel.resume',catalogVersion:'vel-resume-1',context:emptyResume()};
 const post=(body:unknown,auth=true)=>fetch(`http://127.0.0.1:${port}/v1/interpret`,{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(body)});
 assert.equal((await post(request,false)).status,401);
 const response=await post(request);assert.equal(response.status,200);assert.deepEqual((await response.json()).segments[0].operations,[{op:'set',field:'age',value:'23'}]);
 assert.equal((await post({...request,domain:'client-code'})).status,400);
 assert.equal((await post({...request,catalogVersion:'old'})).status,400);
 assert.equal((await post({...request,context:{}})).status,400);
 assert.equal((await post({...request,message:'x'.repeat(65000)})).status,413);
 assert.equal((await fetch(`http://127.0.0.1:${port}/v1/interpret`)).status,404);
 if(semantic){
  const result=await(await post({...request,message:'Atualize como a pessoa se chama para João da Silva'})).json();assert.equal(result.segments[0].evidence,'semantic');assert.deepEqual(result.segments[0].operations,[{op:'set',field:'name',value:'João da Silva'}]);
  for(const message of ['Não altere minha idade','Meu irmão tem 23 anos','Trabalhei 23 anos']){const result=await(await post({...request,message})).json();assert(result.segments.every((s:any)=>s.operations.length===0),message);}
 }
 console.log('PASS API local: authenticated interpretation, closed domain/catalog, payload limits;',semantic?'real CPU semantic edit and critical negatives; no provider calls':'rules only; no model/provider calls');
} finally {child.kill();}
