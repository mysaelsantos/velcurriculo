import assert from 'node:assert/strict';
import { emptyResume, periodFromExperience } from '../features/vel/velModel.js';
import { executionFlow, undoExecutionFlow, type JournalExecutionFlow } from '../features/vel/velEditExecution.js';
import { executeVelGroups, executionReply } from '../packages/intent-engine/src/execution.js';
import { ResumeJournal } from '../packages/intent-engine/src/journal.js';
import type { DialogueContext } from '../packages/intent-engine/src/index.js';
import type { VelEdit } from '../shared/velChatEdits.js';
import { interpret, VEL_CATALOG_VERSION, splitVelMessage, markManualIntentTouches } from '../packages/intent-engine/src/vel.js';
import type { ResumeData } from '../types.js';

const base = (): ResumeData => ({...emptyResume(),personalInfo:{...emptyResume().personalInfo,name:'Ana Silva',age:'30'},
  experiences:['e1','e2'].map((id,i)=>({id,company:`Empresa ${i+1}`,jobTitle:'Caixa',description:'',location:'',startDate:'Jan 2022',endDate:'Dez 2023'})),
  education:['d1','d2'].map((id,i)=>({id,degree:'Ensino médio completo',institution:`Escola ${i+1}`,startDate:'2020',endDate:'2021'})),
});
const flow = (r:ResumeData,expIdx=0,eduIdx=0):JournalExecutionFlow => ({done:['exp','period','edu','photo'],expIdx,eduIdx,bin:'yes',period:periodFromExperience(r.experiences[expIdx]),selectedExpId:r.experiences[expIdx]?.id,selectedEduId:r.education[eduIdx]?.id});
const checks:Array<[string,()=>void|Promise<void>]>=[];
checks.push(['desfazer idade preserva seleção manual com o mesmo índice após reordenação',()=>{
  const before=base(),f=flow(before),journal=new ResumeJournal<JournalExecutionFlow>('s');
  const result=executeVelGroups(before,[[{op:'set',field:'age',value:'23'}]]);
  const afterFlow={...executionFlow(f,before,result.resume,result.changed),selectedExpId:'e1',selectedEduId:'d1'};
  journal.record('age',result.receipts,f,afterFlow);
  const manual=structuredClone(result.resume);manual.experiences.reverse();manual.education.reverse();journal.track(result.resume,manual,'manual');
  const restored=journal.undo(manual),state=undoExecutionFlow(flow(manual),manual,restored.resume,restored.changed,restored.entry!);
  assert.equal(restored.resume.personalInfo.age,'30');
  assert.equal(restored.resume.experiences[state.expIdx].id,'e2');
  assert.equal(restored.resume.education[state.eduIdx].id,'d2');
}]);
checks.push(['desfazer experiência preserva outra seleção manual no mesmo índice',()=>{
  const before=base(),f=flow(before),journal=new ResumeJournal<JournalExecutionFlow>('s');
  const result=executeVelGroups(before,[[{op:'experience_update',id:'e1',changes:{company:'Empresa nova'}}]]);
  journal.record('company',result.receipts,f,{...executionFlow(f,before,result.resume,result.changed),selectedExpId:'e1',selectedEduId:'d1'});
  const manual=structuredClone(result.resume);manual.experiences.reverse();journal.track(result.resume,manual,'manual');
  const restored=journal.undo(manual),state=undoExecutionFlow(flow(manual),manual,restored.resume,restored.changed,restored.entry!);
  assert.equal(restored.resume.experiences.find(x=>x.id==='e1')?.company,'Empresa 1');
  assert.equal(restored.resume.experiences[state.expIdx].id,'e2');
}]);
checks.push(['desfazer experiência preserva rascunho manual do período de outra experiência',()=>{
  const before=base(),f=flow(before),journal=new ResumeJournal<JournalExecutionFlow>('s');
  const result=executeVelGroups(before,[[{op:'experience_update',id:'e1',changes:{company:'Empresa nova'}}]]);
  journal.record('company',result.receipts,f,{...executionFlow(f,before,result.resume,result.changed),selectedExpId:'e1',selectedEduId:'d1'});
  const currentFlow=flow(result.resume,1);currentFlow.period.start={m:3,y:2024};
  const restored=journal.undo(result.resume),state=undoExecutionFlow(currentFlow,result.resume,restored.resume,restored.changed,restored.entry!);
  assert.equal(state.expIdx,1);assert.deepEqual(state.period,currentFlow.period);
}]);
checks.push(['instrução negativa coordenada não é gravada como parte do nome',async()=>{
  for(const message of ['Meu nome é Ana, mas não quero alterar o telefone','Meu nome é Ana e não quero alterar o telefone','Coloque nome Ana mas não altere meu telefone','Coloque nome Templete Silva e não quero que você apague os cursos']){
    const before=base(),result=await interpret({message,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before});
    const applied=executeVelGroups(before,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations));
    const expected=structuredClone(before);expected.personalInfo.name=message.includes('Templete')?'Templete Silva':'Ana';
    assert.deepEqual(applied.resume,expected,message);
    assert(!result.segments.some(s=>s.kind==='conversation'),message+' must not forward the denied instruction to a provider');
  }
}]);
checks.push(['aliases de comandos não mudam referências literais a itens',async()=>{
  const before=base();before.courses=[{id:'c1',name:'Templete',institution:'Idadde',completionDate:'2022'}];
  const result=await interpret({message:'Substitua o curso Templete por Power BI',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before});
  const applied=executeVelGroups(before,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations));
  assert.equal(applied.resume.courses.length,1);assert.equal(applied.resume.courses[0].name,'Power BI');
  assert.equal(applied.resume.courses[0].institution,'');assert.notEqual(applied.resume.courses[0].id,'c1');
}]);
checks.push(['valores entre aspas e comandos negativos isolados ficam protegidos',async()=>{
  for(const message of ['Não quero alterar minha idade para 23','Não quero que você apague os cursos','Não desejo mudar meu nome para Joana','Não exclua os cursos']){
    const before=base(),result=await interpret({message,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before});
    assert.deepEqual(executeVelGroups(before,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume,before,message);
    assert(result.segments.every(s=>s.kind==='ignore'),message);
  }
  for(const [message,value] of [['Meu nome é "Ana e não quero alterar o telefone"','Ana e não quero alterar o telefone'],['Coloque nome "Templete e Idadde"','Templete e Idadde']]){
    const before=base(),result=await interpret({message,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before});
    const expected=structuredClone(before);expected.personalInfo.name=value;
    assert.deepEqual(executeVelGroups(before,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume,expected,message);
    assert.equal(splitVelMessage(message).length,1);
  }
}]);
checks.push(['desfazer remoção restaura o item selecionado por ID',()=>{
  for(const collection of ['experiences','education'] as const){
    const before=base(),f=flow(before,1,1),journal=new ResumeJournal<JournalExecutionFlow>('s');
    const result=executeVelGroups(before,[[{op:'remove',collection,id:collection==='experiences'?'e2':'d2'}]]);
    const next=executionFlow(f,before,result.resume,result.changed),afterFlow={...next,selectedExpId:result.resume.experiences[next.expIdx]?.id,selectedEduId:result.resume.education[next.eduIdx]?.id};
    journal.record('remove',result.receipts,f,afterFlow);
    const restored=journal.undo(result.resume),state=undoExecutionFlow(afterFlow,result.resume,restored.resume,restored.changed,restored.entry!);
    assert.equal(state.expIdx,1);assert.equal(state.eduIdx,1);assert.deepEqual(restored.resume,before);
  }
}]);
checks.push(['campo muito longo gera rejeição e nenhuma gravação',async()=>{
  const before=base(),message='altere '+'x'.repeat(3900)+' para 23';
  const result=await interpret({message,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before});
  assert(result.segments.every(s=>s.kind==='clarify'));
  assert.deepEqual(executeVelGroups(before,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume,before);
}]);
checks.push(['idioma preenchido manualmente invalida inclusão pendente, idioma independente não',async()=>{
  const before=base(),now=Date.now(),pending=await interpret({message:'Adicione espanhol',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before,requestedAt:now});
  for(const language of ['Espanhol','Francês']){
    const manual=structuredClone(before);manual.languages=[{id:'manual',language,proficiency:'Fluente'}];
    const answer=await interpret({message:'Intermediário',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:manual,dialogue:pending.dialogue,requestedAt:now+1000});
    const applied=executeVelGroups(manual,answer.segments.filter(s=>s.kind==='edit').map(s=>s.operations));
    assert.equal(applied.resume.languages.find(l=>l.id==='manual')?.proficiency,'Fluente',language);
    if(language==='Espanhol')assert(answer.segments.some(s=>s.issue==='stale_context'));
    else assert(applied.resume.languages.some(l=>l.language==='Espanhol'&&l.proficiency==='Intermediário'));
  }
}]);
checks.push(['reafirmação manual do mesmo valor invalida somente sua pendência',async()=>{
  for(const path of [['personalInfo','name'],['personalInfo','phone']]){
    const before=base(),pending=await interpret({message:'Meu nome não é Ana',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before});
    markManualIntentTouches(pending.dialogue!,before,[path]);
    const answer=await interpret({message:'Beatriz',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before,dialogue:pending.dialogue});
    const applied=executeVelGroups(before,answer.segments.filter(s=>s.kind==='edit').map(s=>s.operations));
    assert.equal(applied.resume.personalInfo.name,path[1]==='name'?'Ana Silva':'Beatriz');
    if(path[1]==='name')assert(answer.segments.some(s=>s.issue==='stale_context'));
  }
}]);
checks.push(['idiomas coordenados perguntam cada nível sem presumir nem perder o próximo',async()=>{
  const before=base(),first=await interpret({message:'Adicione espanhol e inglês',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before});
  assert.equal(first.dialogue?.pending?.slot,'level');assert.equal(first.dialogue?.queued?.length,1);
  assert.deepEqual(executeVelGroups(before,first.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume,before);
  const second=await interpret({message:'Intermediário',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before,dialogue:first.dialogue});
  const r=executeVelGroups(before,second.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume;
  assert.deepEqual(r.languages.map(l=>[l.language,l.proficiency]),[['Espanhol','Intermediário']]);
  const third=await interpret({message:'Fluente',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:r,dialogue:second.dialogue});
  const complete=executeVelGroups(r,third.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume;
  assert.deepEqual(complete.languages.map(l=>[l.language,l.proficiency]),[['Espanhol','Intermediário'],['Inglês','Fluente']]);assert(!third.dialogue?.pending);
}]);
checks.push(['empresa fornecida em inclusão natural é preservada enquanto se pede só o cargo',async()=>{
  const before=base(),first=await interpret({message:'Adicione uma experiência na Templete e Filhos',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before});
  assert.equal(first.dialogue?.pending?.slot,'jobTitle');assert.equal(first.segments[0].kind,'clarify');
  const second=await interpret({message:'Atendente',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before,dialogue:first.dialogue});
  const r=executeVelGroups(before,second.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume;
  assert.equal(r.experiences.at(-1)?.company,'Templete e Filhos');assert.equal(r.experiences.at(-1)?.jobTitle,'Atendente');
  assert.deepEqual(r.experiences.slice(0,-1),before.experiences);
}]);
checks.push(['cumprimentos não completam cargo ou empresa pendentes',async()=>{
  for(const message of ['Adicione experiência: empresa=Farma','Adicione experiência: cargo=Atendente']){
    const before=base(),pending=await interpret({message,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before});
    for(const answer of ['Olá','Bom dia','Obrigado','sim','ok']){
      const result=await interpret({message:answer,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before,dialogue:pending.dialogue});
      assert.deepEqual(executeVelGroups(before,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume,before,message+' / '+answer);
      assert(result.dialogue?.pending,'Greeting must preserve the actual pending data');
    }
  }
}]);
checks.push(['resposta identifica o item anterior e relata somente subcampos alterados',()=>{
  const before=base();before.courses=[{id:'c1',name:'Excel',institution:'Escola',completionDate:'2022'}];
  let result=executeVelGroups(before,[[{op:'course_update',id:'c1',changes:{name:'Excel avançado',institution:'Escola'}}]]);
  assert.equal(executionReply(result),'Atualizei nome de Excel para Excel avançado.');
  result=executeVelGroups(before,[[{op:'experience_update',id:'e1',changes:{company:'Empresa nova',jobTitle:'Caixa'}}]]);
  assert.equal(executionReply(result),'Atualizei empresa de Empresa 1 para Empresa nova.');
}]);
checks.push(['três idiomas não perdem pendências; níveis contraditórios não são gravados',async()=>{
  const before=base(),first=await interpret({message:'Adicione espanhol, inglês e francês',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before});
  assert.equal(first.dialogue?.queued?.length,2);
  let current=before;let dialogue:DialogueContext<VelEdit>|undefined=first.dialogue;
  for(const level of ['Básico','Intermediário','Fluente']){
    const answer=await interpret({message:level,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:current,dialogue});
    current=executeVelGroups(current,answer.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume;dialogue=answer.dialogue;
  }
  assert.deepEqual(current.languages.map(l=>[l.language,l.proficiency]),[['Espanhol','Básico'],['Inglês','Intermediário'],['Francês','Fluente']]);assert(!dialogue?.pending);
  const conflicting=await interpret({message:'Adicione inglês básico e inglês fluente',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:before});
  assert.deepEqual(executeVelGroups(before,conflicting.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume,before);
}]);
checks.push(['reseleção manual do item automático depois de remoção sobrevive ao desfazer',()=>{
  for(const collection of ['experiences','education'] as const){
    const before=base(),f=flow(before),journal=new ResumeJournal<JournalExecutionFlow>('s');
    const result=executeVelGroups(before,[[{op:'remove',collection,id:collection==='experiences'?'e1':'d1'}]]);
    const next=executionFlow(f,before,result.resume,result.changed),afterFlow={...next,selectedExpId:result.resume.experiences[next.expIdx]?.id,selectedEduId:result.resume.education[next.eduIdx]?.id};
    journal.record('remove',result.receipts,f,afterFlow);
    const restored=journal.undo(result.resume),state=undoExecutionFlow(afterFlow,result.resume,restored.resume,restored.changed,restored.entry!,{[collection]:true});
    assert.equal(collection==='experiences'?restored.resume.experiences[state.expIdx].id:restored.resume.education[state.eduIdx].id,collection==='experiences'?'e2':'d2');
    assert.deepEqual(restored.resume,before);
  }
}]);
let failures=0;
for(const [name,run] of checks){try{await run();console.log('PASS',name);}catch(error){failures++;console.error('FAIL',name,(error as Error).message);}}
assert.equal(failures,0,`${failures} cenários de auditoria falharam`);
