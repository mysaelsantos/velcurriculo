import assert from 'node:assert/strict';
import {emptyResume} from '../features/vel/velModel.js';
import {interpret, VEL_CATALOG_VERSION} from '../packages/intent-engine/src/vel.js';
import {executeVelGroups} from '../packages/intent-engine/src/execution.js';
import {ResumeJournal} from '../packages/intent-engine/src/journal.js';
import {resolveVelDiscountReply, splitVelDiscountMessage} from '../shared/velServiceInfo.js';
import type {ResumeData} from '../types.js';
import type {DialogueContext} from '../packages/intent-engine/src/index.js';
import type {VelEdit} from '../shared/velChatEdits.js';

const base=()=>{const r=emptyResume();r.personalInfo.name='Ana Silva';r.personalInfo.jobTitle='Assistente';r.personalInfo.phone='37999745723';r.skills=['Word'];return r;};
const now=1000;
let count=0;
for(const pending of [undefined,'name','jobTitle'] as const){
  const dialogue:DialogueContext<VelEdit>={session:'service-review',revision:0,touchedAt:now,...(pending?{pending:{message:'Editar',target:pending,slot:'value',operations:[]}}:{})};
  const run=async(message:string,change:(r:ResumeData)=>void,service=true)=>{
    const before=base(),expected=structuredClone(before);change(expected);
    const result=await interpret({message,context:before,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,dialogue,requestedAt:now});
    const execution=executeVelGroups(before,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations));
    assert.deepEqual(execution.rejected,[],message);
    assert.deepEqual(execution.resume,expected,`${pending}/${message}`);
    if(service){assert(result.segments.some(s=>s.kind==='conversation'&&resolveVelDiscountReply(s.text)),message);assert(!result.segments.some(s=>s.kind==='clarify'),message);}
    const journal=new ResumeJournal('service-review');journal.record('request',execution.receipts,{},{});
    assert.deepEqual(journal.undo(execution.resume).resume,before,`Desfazer: ${message}`);
    count++;return result;
  };
  for(const message of ['Dá um desconto aí, filho.','Quero cupom de desconto','Tenho um cupom']){
    const result=await run(message,()=>{});
    assert.deepEqual(result.dialogue?.pending,dialogue.pending,'Conversa substituiu pedido pendente');
    assert(!result.segments.some(s=>s.requiresExtraction),'Conversa pediu extração');
  }
  for(const message of [
    'Troque meu cargo para analista e quero cupom de desconto',
    'Quero cupom de desconto e troque meu cargo para analista',
    'Dá um desconto aí, filho. Troque meu cargo para analista.',
    'Troque meu cargo para analista; me dá desconto aí, filho.',
    'Quero cupom de desconto. E troque meu cargo para analista.',
    'Dá um desconto aí, filho, e troque meu cargo para analista',
    'Quero cupom e troque meu cargo para analista e me dá desconto',
  ]) await run(message,r=>{r.personalInfo.jobTitle='analista';});
  await run('Quero cupom de desconto e adicione Excel nas habilidades',r=>{r.skills.push('Excel');});
  await run('Me dá desconto e remova meu telefone',r=>{r.personalInfo.phone='';});
  await run('Como uso o cupom? E altere meu email para ana@ex.com',r=>{r.personalInfo.email='ana@ex.com';});
  for(const field of ['name','jobTitle','address','summary'] as const){
    const label={name:'nome',jobTitle:'cargo',address:'endereço',summary:'resumo'}[field];
    const literal='Analista e quero cupom de desconto';
    const message=`Mude meu ${label} para "${literal}"`;
    assert.deepEqual(splitVelDiscountMessage(message),[message]);
    await run(message,r=>{if(field==='summary')r.summary=literal;else r.personalInfo[field]=literal;},false);
  }
  for(const [open,close] of [['“','”'],['‘','’'],["'","'"],[String.fromCharCode(34),String.fromCharCode(34)]]){
    const literal='Analista e quero cupom de desconto';
    await run(`Mude meu cargo para ${open}${literal}${close} e quero um cupom`,r=>{r.personalInfo.jobTitle=literal;});
  }
}
console.log(`PASS ${count} service routing cases: mixed edits, order, pending fields, quoted literals and actual undo`);
