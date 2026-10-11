import assert from 'node:assert/strict';
import { emptyResume } from '../features/vel/velModel.js';
import { interpret, interpretVelSegment, touchIntentDialogue, VEL_CATALOG_VERSION, velColors } from '../packages/intent-engine/src/vel.js';
import { executeVelGroups } from '../packages/intent-engine/src/execution.js';
import { resolveVelChatIntent } from '../shared/velChatIntents.js';
import { resolveVelServiceReply } from '../shared/velServiceInfo.js';
import { isFreeIntakeAnswer } from '../packages/intent-engine/src/analysis.js';
import type { DialogueContext, SemanticBank } from '../packages/intent-engine/src/index.js';
import type { VelEdit } from '../shared/velChatEdits.js';

const resume = emptyResume();
resume.personalInfo.name = 'Ana Silva';
resume.style.color = '#065f46';
let count = 0;
const request = (message: string, dialogue?: DialogueContext<VelEdit>, intake?: 'name'|'jobTitle') => ({message,domain:'vel.resume',context:resume,catalogVersion:VEL_CATALOG_VERSION,dialogue,intake,requestedAt:1000});
for(const verb of ['Mude','Troque','Altere','Coloque','Atualize','Deixe'])
 for(const connector of ['para','pra','em'])
  for(const article of ['','a ','o '])
   for(const color of ['Azul','Verde','azul escuro','verde claro','#123abc']) {
    const message=`${verb} a cor do currículo ${connector} ${article}${color}.`;
    const result=await interpret(request(message));
    assert.equal(result.segments[0].kind,'edit',JSON.stringify({message,result}));
    const expected=velColors[color.toLowerCase()]||color;
    const execution=executeVelGroups(resume,result.groups!.map(g=>g.operations));
    assert.deepEqual(execution.rejected,[]);assert.equal(execution.resume.style.color,expected);
    assert.equal(resolveVelChatIntent(message,resume)?.kind,'edits');count++;
   }
for(const field of ['estado civil','status de relacionamento','situação de relacionamento','situação conjugal','status civil'])
 for(const verb of ['Troque','Mude','Altere','Atualize'])
  for(const [value,expected] of [['solteiro','Solteiro(a)'],['casada','Casado(a)'],['divorciada','Divorciado(a)'],['viúva','Viúvo(a)']]) {
   for(const from of ['','de casada ']) {
    const message=`${verb} ${field} ${from}para ${value}.`;
    const result=await interpret(request(message));
    assert.equal(result.segments[0].kind,'edit',JSON.stringify({message,result}));
    assert.equal(executeVelGroups(resume,result.groups!.map(g=>g.operations)).resume.personalInfo.maritalStatus,expected);count++;
   }
  }
const bank:SemanticBank={version:VEL_CATALOG_VERSION,model:'test',dimension:1,entries:[{id:'experiences',vectors:[[1]],negatives:[],threshold:0,margin:0}]};
const oldDialogue:DialogueContext<VelEdit>={session:'expiry',revision:2,touchedAt:0,pending:{message:'Altere idade',target:'age',slot:'value',operations:[]},lastTargets:['name'],selected:{courses:'c1'},focus:'courses'};
assert.deepEqual(touchIntentDialogue(oldDialogue,300000).pending,oldDialogue.pending);
assert.equal(touchIntentDialogue(oldDialogue,300001).pending,undefined);
assert.equal(touchIntentDialogue(oldDialogue,300001).selected,undefined);
assert.equal(oldDialogue.touchedAt,0);assert(oldDialogue.pending);count+=3;
for(const message of ['Oi, tudo bem?','Olá!','Opa, tudo bom?','Bom dia!','Boa tarde','Boa noite, tudo bem com você?','Tudo bem?','E aí?','Olá, como você está?','Oi tudo bem']) {
 assert(resolveVelServiceReply(message));assert.equal(isFreeIntakeAnswer(message),false);
 assert.equal(interpretVelSegment(message,resume).kind,'conversation');
 for(const intake of [undefined,'name','jobTitle'] as const)
  for(const pending of [undefined,{message:'Altere o nome',target:'name',slot:'value' as const,operations:[]},{message:'Adicione uma experiência na Empresa X',target:'experiences',slot:'jobTitle' as const,operations:[{op:'experience_add' as const,fields:{company:'Empresa X'}}]}]) {
   const dialogue:DialogueContext<VelEdit>={session:'test',revision:0,touchedAt:900,pending,lastTargets:['age']};
   let embeddings=0;
   const result=await interpret(request(message,dialogue,intake),{bank,embed:async()=>{embeddings++;return [[1]];}});
   assert.deepEqual(result.segments.map(s=>s.kind),['conversation']);assert.deepEqual(result.groups,[]);assert.equal(embeddings,0);
   assert.deepEqual(result.dialogue?.pending,pending);assert.deepEqual(result.dialogue?.lastTargets,['age']);count++;
  }
}
for(const message of ['Oi, mude a cor para azul','Bom dia, troque o estado civil para casado','Tudo bem, coloque idade 24','Meu nome é Bom Dia','Meu resumo é Oi, tudo bem?','Oi, qual o preço?']) {
 // Greeting recognition cannot consume an edit, a literal value or a service question.
 if(message!=='Oi, qual o preço?')assert.equal(resolveVelServiceReply(message),null,message);
 count++;
}
for(const message of ['Não mude a cor do currículo para a Azul.','Mude a cor para a azul se você achar melhor','Troque o status de relacionamento para solteiro se você achar melhor','Não troque o status de relacionamento para solteiro','Minha irmã quer mudar o status de relacionamento para casada','Mude a cor do endereço para azul','Troque o status de relacionamento para enrolado','Mude a cor para azul e verde']) {
 const result=await interpret(request(message));assert(!result.segments.some(s=>s.operations.length),JSON.stringify({message,result}));count++;
}
const mixed=await interpret(request('Coloque idade 23 e troque o status de relacionamento para solteira e mude a cor para a azul'));
const final=executeVelGroups(resume,mixed.groups!.map(g=>g.operations));
assert.equal(final.resume.personalInfo.age,'23');assert.equal(final.resume.personalInfo.maritalStatus,'Solteiro(a)');assert.equal(final.resume.style.color,velColors.azul);count++;
for(const message of ['Oi, mude a cor para a azul','Bom dia, por favor troque meu status de relacionamento para solteiro']){
 const result=await interpret(request(message));assert.equal(result.segments[0].kind,'edit',JSON.stringify({message,result}));count++;
}
for(const message of ['Oi, não mude a cor para a azul','Bom dia, mude a cor para a azul se você achar melhor']){
 const result=await interpret(request(message));assert(!result.segments.some(s=>s.operations.length));count++;
}
console.log(`PASS ${count} simple request variants: applied values, shortcuts, greetings, pending/intake protection and negative cases`);
