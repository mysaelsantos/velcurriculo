import assert from 'node:assert/strict';
import fs from 'node:fs';
import { emptyResume } from '../features/vel/velModel.js';
import { interpret, VEL_CATALOG_VERSION } from '../packages/intent-engine/src/vel.js';
import { executeVelGroups } from '../packages/intent-engine/src/execution.js';
import { alignSlotTokens, planFromSlots } from '../packages/intent-engine/src/slotModel.js';
import type { ExtractedValue } from '../packages/intent-engine/src/extraction.js';

const results: {name:string;error?:string}[]=[];
async function check(name:string,run:()=>unknown){try{await run();results.push({name});}catch(e){results.push({name,error:String(e)});}}
const slot=(text:string,value:string,field:string)=>({start:text.indexOf(value),end:text.indexOf(value)+value.length,field});
for(const separator of ['. ', '! ', '\n', '; ', ' e ', ', e '])await check(`Incomplete multi-field plan ${JSON.stringify(separator)}`,()=>{
  const text=`Meu nome é Ana Silva${separator}meu telefone é 31987654321.`;
  assert.equal(planFromSlots(text,[slot(text,'Ana Silva','name')]),null);
});
await check('Subfields inherit the referenced collection, not the personal role',()=>{
  const text='A empresa da primeira experiência é Loja Nova e o cargo é Analista.';
  const spans=[slot(text,'Loja Nova','experiences.company'),slot(text,'Analista','experiences.jobTitle')];
  assert.equal(planFromSlots(text,spans)?.candidates[1].reference,'primeira experiência');
  assert.equal(planFromSlots(text,spans.slice(0,1)),null);
});
for(const action of ['Remova','Exclua','Apague','Retire','Não use','Não registre','Se fosse para usar'])await check(`Assignment cannot replace ${action}`,()=>{
  const text=`${action} Ana Silva como nome.`;
  assert.equal(planFromSlots(text,[slot(text,'Ana Silva','name')]),null);
});
await check('Decomposed accents preserve original UTF-16 evidence',()=>{
  const text='👩 Jose\u0301';
  assert.deepEqual(alignSlotTokens(text,['<s>','▁','👩','▁José','</s>']),[[0,0],[0,2],[0,2],[3,8],[0,0]]);
});
await check('Compatible complete multi-field plan',()=>{
  const text='Meu nome é Ana Silva. Meu telefone é 31987654321.';
  assert.equal(planFromSlots(text,[slot(text,'Ana Silva','name'),slot(text,'31987654321','phone')])?.candidates.length,2);
});
await check('Coordinated dates keep the explicit item reference',async()=>{
  const text='Na primeira experiência, comecei em Jan 2024 e saí em Dez 2025.';
  const plan=planFromSlots(text,[slot(text,'Jan 2024','experiences.startDate'),slot(text,'Dez 2025','experiences.endDate')]);
  assert.equal(plan?.candidates[1].reference,'primeira experiência');
  const context=emptyResume();context.experiences=['e1','e2'].map(id=>({id,company:id,jobTitle:'Caixa',location:'',description:'',startDate:'Jan 2020',endDate:'Atual'}));
  const result=await interpret({message:text,context,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,dialogue:{session:'review',revision:0,touchedAt:Date.now(),selected:{experiences:'e2'}}},{extraction:plan});
  const resume=executeVelGroups(context,(result.groups||[]).map(g=>g.operations)).resume;
  assert.equal(result.groups?.length,1);assert.equal(resume.experiences[0].startDate,'Jan 2024');assert.equal(resume.experiences[0].endDate,'Dez 2025');assert.deepEqual(resume.experiences[1],context.experiences[1]);
});
await check('Generation with an indefinite article remains a generation request',async()=>{
  for(const message of ['Gere um resumo profissional','Escreva uma descrição profissional']){
    const result=await interpret({message,context:emptyResume(),domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});
    assert.equal(result.segments[0].kind,'generate');assert.deepEqual(result.groups,[]);
  }
});
await check('Fallback keeps previously recognized edit',async()=>{
  const message='Meu nome é Carla Souza; Meu telefone continua sendo 31987654321.';
  const context=emptyResume();
  const c:ExtractedValue={...slot(message,'31987654321','phone'),value:'31987654321',subject:'self',assertion:'affirmed'};
  const result=await interpret({message,context,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION}, {extraction:{version:1,candidates:[c]},extractionFallback:true});
  const resume=executeVelGroups(context,(result.groups||[]).map(g=>g.operations)).resume;
  assert.equal(resume.personalInfo.name,'Carla Souza');assert.equal(resume.personalInfo.phone,'31987654321');
});
await check('Fallback keeps explicit removal',async()=>{
  const message='Remova meu telefone; O nome pelo qual fiquei conhecida é Carla Souza.';
  const context=emptyResume();context.personalInfo.phone='11999998888';
  const c:ExtractedValue={...slot(message,'Carla Souza','name'),value:'Carla Souza',subject:'self',assertion:'affirmed'};
  const result=await interpret({message,context,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION}, {extraction:{version:1,candidates:[c]},extractionFallback:true});
  const resume=executeVelGroups(context,(result.groups||[]).map(g=>g.operations)).resume;
  assert.equal(resume.personalInfo.phone,'');assert.equal(resume.personalInfo.name,'Carla Souza');
});
await check('Fallback sees guarded course corrections before replacement',async()=>{
  const message='Corrigindo aquela informação de nome do primeiro curso: Comunicação.';
  const context=emptyResume();context.courses=[{id:'c1',name:'Excel',institution:'Alfa',completionDate:'2020'},{id:'c2',name:'Word',institution:'Beta',completionDate:'2021'}];
  const c:ExtractedValue={...slot(message,'Comunicação','courses.name'),value:'Comunicação',reference:'primeiro curso',subject:'self',assertion:'affirmed'};
  const result=await interpret({message,context,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION},{extraction:{version:1,candidates:[c]},extractionFallback:true});
  const resume=executeVelGroups(context,(result.groups||[]).map(g=>g.operations)).resume;
  assert.equal(resume.courses.length,2);assert.equal(resume.courses[0].name,'Comunicação');assert.deepEqual(resume.courses[1],context.courses[1]);
});
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>!r.error).length,failures:results.filter(r=>r.error)},null,2));
if(process.argv.includes('--baseline')){
  fs.mkdirSync('artifacts/intent-engine/extraction/review',{recursive:true});
  fs.writeFileSync('artifacts/intent-engine/extraction/review/baseline.json',JSON.stringify(results,null,2));
}else assert(results.every(r=>!r.error),'Extraction review regressions failed');
