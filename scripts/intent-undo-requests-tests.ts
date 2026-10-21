import assert from 'node:assert/strict';
import {emptyResume} from '../features/vel/velModel.js';
import {interpret,VEL_CATALOG_VERSION} from '../packages/intent-engine/src/vel.js';
import {executeVelGroups} from '../packages/intent-engine/src/execution.js';
import {ResumeJournal} from '../packages/intent-engine/src/journal.js';
import type {DialogueContext} from '../packages/intent-engine/src/index.js';
import type {VelEdit} from '../shared/velChatEdits.js';
const now=1000;
const base=()=>{const r=emptyResume();r.personalInfo.name='Ana Silva';r.personalInfo.phone='11911112222';r.summary='Texto anterior.';r.courses=[{id:'c1',name:'Excel',institution:'Alfa',completionDate:'2020'},{id:'c2',name:'Word',institution:'Beta',completionDate:'2021'}];return r;};
const memory=(target?:string):DialogueContext<VelEdit>=>({session:'undo',revision:0,touchedAt:now,...(target?{pending:{target,message:'Editar',slot:'value' as const,operations:[]}}:{})});
const run=(message:string,target?:string,context=base())=>interpret({message,context,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,dialogue:memory(target),requestedAt:now});
let count=0;
for(const pending of [undefined,'name','summary','phone']){
  for(const message of ['Desfazer','Desfaça','Desfaz','Desfaça a última alteração','Reverta a última alteração','Reverte a última mudança','Reverter a última edição','Reverta isso','Desfaça o último pedido','Volte atrás','Pode reverter a última alteração?','Por favor, reverta a última alteração.','Não, reverta a última alteração','Oi, reverta a última alteração','Pode voltar atrás?']){
    const r=await run(message,pending);assert.equal(r.control,'undo',message);assert.equal(r.controlTarget,undefined,message);assert(!r.segments.some(s=>s.operations.length),message);count++;
  }
  for(const message of ['Volte como estava','Volta como estava antes','Voltar como estava','Pode voltar como estava?','Retorne ao que estava antes','Deixe como estava','Não, volte como estava']){
    const r=await run(message,pending);assert.equal(r.control,pending?'cancel':'undo',message);if(pending)assert.equal(r.dialogue?.pending,undefined,message);count++;
  }
  for(const message of ['Reverta a alteração do telefone','Reverter só o telefone','Reverte o telefone','Reverta a última alteração do telefone','Volte o telefone para como estava','Pode reverter meu telefone?','Não, reverta meu telefone','Oi, reverta meu telefone']){
    const r=await run(message,pending);assert.equal(r.control,'undo',message);assert.equal(r.controlTarget,'phone',message);count++;
  }
  for(const message of ['Não reverta a última alteração','Não volte como estava','Nunca reverta meu telefone','Por favor, não reverta a última alteração','Não quero que você reverta meu telefone','Pode não voltar como estava?','Como reverter a última alteração?','Talvez reverta a última alteração','Reverta a última alteração se você achar melhor','Reverta nome e telefone','Reverta tudo','Reverta duas alterações','Reverta o nome Beatriz','Reverta o curso desconhecido']){
    const r=await run(message,pending);assert.equal(r.control,undefined,message);assert.deepEqual(executeVelGroups(base(),(r.groups||[]).map(g=>g.operations)).resume,base(),message);count++;
  }
}
for(const message of ['Reverta o nome do curso c1','Reverta o nome do curso primeiro','Reverta a alteração do nome do curso Excel']){
  const r=await run(message);assert.equal(r.control,'undo',message);assert.equal(r.controlTarget,'courses.name');assert.equal(r.controlItemId,'c1');count++;
}
for(const [field,value] of [['summary','Reverta a última alteração'],['name','Volte Como Estava']]as const){
  const message=`${field==='summary'?'Meu resumo':'Meu nome'} é "${value}"`;
  const r=await run(message);assert.equal(r.control,undefined);
  const resume=executeVelGroups(base(),(r.groups||[]).map(g=>g.operations)).resume;
  assert.equal(field==='summary'?resume.summary:resume.personalInfo.name,value);count++;
}
// Real history: scoped undo keeps an independent newer edit; repeated global
// undo walks the remaining requests and respects later manual ownership.
const journal=new ResumeJournal('undo');let resume=base();
for(const [id,message]of [['phone','Meu telefone é 31987654321'],['name','Meu nome é Carla Souza']]as const){
  const r=await run(message,undefined,resume),applied=executeVelGroups(resume,(r.groups||[]).map(g=>g.operations));
  journal.record(id,applied.receipts,{},{});resume=applied.resume;
}
let command=await run('Reverta a alteração do telefone',undefined,resume);
let undone=journal.undo(resume,undefined,command.controlTarget,command.controlItemId);resume=undone.resume;
assert.equal(resume.personalInfo.phone,base().personalInfo.phone);assert.equal(resume.personalInfo.name,'Carla Souza');count++;
command=await run('Volte como estava',undefined,resume);assert.equal(command.control,'undo');
resume=journal.undo(resume).resume;assert.deepEqual(resume,base());assert(!journal.undo(resume).restored.length);count++;
const updated=await run('Meu telefone é 31987654321');const applied=executeVelGroups(base(),(updated.groups||[]).map(g=>g.operations));
journal.record('protected',applied.receipts,{},{});const manual=structuredClone(applied.resume);manual.personalInfo.phone='21999998888';journal.track(applied.resume,manual,'manual');
undone=journal.undo(manual);assert.deepEqual(undone.resume,manual);assert(undone.conflicts.length);count++;
console.log(`PASS ${count} undo requests: aliases, scopes, pending cancellation, literal quotes, negatives, real history and manual-edit protection`);
