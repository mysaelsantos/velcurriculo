import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:5173';
const browser=await chromium.launch({channel:'chrome',headless:true});
const reports=[];
try{
  const page=await browser.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route(origin+'/__lifecycle',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Extraction recovery</title>'}));
  await page.goto(origin+'/__lifecycle');
  await page.evaluate(async()=>{
    window.workers=[];window.rejectPost=false;window.rejectConstructor=false;
    window.Worker=class {
      constructor(url){if(window.rejectConstructor){window.rejectConstructor=false;throw Error('constructor');}this.url=String(url);this.jobs=[];window.workers.push(this);}
      postMessage(job){if(window.rejectPost){window.rejectPost=false;throw Error('post');}this.jobs.push(job);if(window.autoInfer&&job.message)setTimeout(()=>{
        const value='31987654321',start=job.message.indexOf(value);
        this.onmessage?.({data:{id:job.id,extraction:{version:1,candidates:[{field:'phone',value,start,end:start+value.length,subject:'self',assertion:'affirmed'}]}}});
      },0);}
      finish(job=this.jobs.find(j=>j.type!=='cancel')){
        const start=job.message.indexOf('Ana Silva');
        this.onmessage?.({data:{id:job.id,extraction:{version:1,candidates:[{field:'name',value:'Ana Silva',start,end:start+9,subject:'self',assertion:'affirmed'}]}}});
      }
      terminate(){this.terminated=true;}
    };
    // Deterministic watchdog expiry without waiting a minute in the test.
    const set=window.setTimeout.bind(window);window.watchdogs=[];
    window.setTimeout=(callback,ms,...args)=>{if(ms===60000){window.watchdogs.push(callback);return set(()=>{},60000);}return set(callback,ms,...args);};
    window.service=await import('/services/velLocalExtraction.ts');
    window.text='Meu nome é Ana Silva.';
  });
  async function test(name,fn){await page.evaluate(()=>window.service.disposeLocalExtraction());await fn();reports.push({name,passed:true});console.log('PASS',name);}
  await test('abort frees hung worker; stale reply cannot settle new request',async()=>{
    await page.evaluate(()=>{window.controller=new AbortController();window.oldRequest=window.service.extractOnDevice(window.text,window.controller.signal);window.oldWorker=window.workers.at(-1);window.controller.abort();});
    assert.equal(await page.evaluate(()=>window.oldRequest),null);
    assert.equal(await page.evaluate(()=>window.oldWorker.terminated),true);
    await page.evaluate(()=>{window.newRequest=window.service.extractOnDevice(window.text);window.oldWorker.finish();});
    const answer=await page.evaluate(async()=>{window.workers.at(-1).finish();return window.newRequest;});assert.equal(answer.candidates[0].value,'Ana Silva');
  });
  await test('watchdog settles all queued work and allows healthy retry',async()=>{
    const values=await page.evaluate(async()=>{
      const a=window.service.extractOnDevice(window.text),b=window.service.extractOnDevice(window.text);
      const hung=window.workers.at(-1);window.watchdogs.at(-1)();
      return {answers:await Promise.all([a,b]),terminated:hung.terminated};
    });assert.deepEqual(values,{answers:[null,null],terminated:true});
    assert.equal(await page.evaluate(async()=>{const p=window.service.extractOnDevice(window.text);window.workers.at(-1).finish();return (await p).candidates[0].value;}),'Ana Silva');
  });
  await test('cancelling one queued job preserves other live jobs',async()=>{
    const value=await page.evaluate(async()=>{
      const controller=new AbortController();const a=window.service.extractOnDevice(window.text,controller.signal),b=window.service.extractOnDevice(window.text);
      const w=window.workers.at(-1);controller.abort();const cancellation=w.jobs.find(j=>j.type==='cancel');w.finish(w.jobs[1]);
      return {first:await a,second:(await b).candidates[0].value,cancelled:cancellation?.id===w.jobs[0].id,terminated:!!w.terminated};
    });assert.deepEqual(value,{first:null,second:'Ana Silva',cancelled:true,terminated:false});
  });
  await test('constructor, post and deserialization failures stay retryable',async()=>{
    for(const kind of ['constructor','post','decode']){
      const v=await page.evaluate(async kind=>{
        window.service.disposeLocalExtraction();if(kind==='constructor')window.rejectConstructor=true;if(kind==='post')window.rejectPost=true;
        const p=window.service.extractOnDevice(window.text);if(kind==='decode')window.workers.at(-1).onmessageerror();return p;
      },kind);assert.equal(v,null);
      assert.equal(await page.evaluate(async()=>{const p=window.service.extractOnDevice(window.text);window.workers.at(-1).finish();return (await p).candidates[0].value;}),'Ana Silva');
    }
  });
  await test('service infers unresolved clauses and preserves edits and generation',async()=>{
    const output=await page.evaluate(async()=>{
      window.autoInfer=true;const engine=await import('/services/velIntentEngine.ts');
      const {emptyResume}=await import('/features/vel/velModel.ts');
      const {executeVelGroups}=await import('/packages/intent-engine/src/execution.ts');
      const reports=[];
      for(const first of ['Meu nome é Carla Souza','Gere um resumo profissional']){
        const count=window.workers.length;
        const result=await engine.interpretLocally({message:first+'; Meu telefone continua sendo 31987654321.',context:emptyResume(),domain:'vel.resume',catalogVersion:'vel-resume-2'});
        const jobs=window.workers.slice(count).flatMap(w=>w.jobs).filter(j=>j.message);
        const resume=executeVelGroups(emptyResume(),result.groups.map(g=>g.operations)).resume;
        reports.push({phone:resume.personalInfo.phone,name:resume.personalInfo.name,generate:result.segments.some(s=>s.kind==='generate'),messages:jobs.map(j=>j.message)});
        engine.disposeIntentEngine();
      }
      window.autoInfer=false;return reports;
    });
    assert.equal(output[0].name,'Carla Souza');assert(output[1].generate);
    for(const row of output){assert.equal(row.phone,'31987654321');assert.deepEqual(row.messages,['Meu telefone continua sendo 31987654321.']);}
  });
  await page.evaluate(()=>window.service.disposeLocalExtraction());assert.deepEqual(errors,[]);
  fs.mkdirSync('artifacts/intent-engine/extraction/review',{recursive:true});
  fs.writeFileSync('artifacts/intent-engine/extraction/review/lifecycle-browser.json',JSON.stringify(reports,null,2));
}finally{await browser.close();}
