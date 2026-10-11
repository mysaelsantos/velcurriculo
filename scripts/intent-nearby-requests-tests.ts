import assert from 'node:assert/strict';
import {emptyResume} from '../features/vel/velModel.js';
import {interpret,VEL_CATALOG_VERSION,velColors} from '../packages/intent-engine/src/vel.js';
import {executeVelGroups} from '../packages/intent-engine/src/execution.js';
import {resolveVelChatIntent} from '../shared/velChatIntents.js';
import {resolveVelServiceReply} from '../shared/velServiceInfo.js';
import type {ResumeData} from '../types.js';
import type {DialogueContext,SemanticBank} from '../packages/intent-engine/src/index.js';
import type {VelEdit} from '../shared/velChatEdits.js';
const base=():ResumeData=>{const r=emptyResume();r.personalInfo.name='Ana Silva';r.personalInfo.age='30';r.personalInfo.maritalStatus='Casado(a)';r.personalInfo.phone='11912345678';r.style.color='#065f46';r.skills=['Excel','Word'];r.languages=[{id:'l1',language:'Inglês',proficiency:'Básico'}];return r;};
let count=0;
const request=(message:string,context=base(),dialogue?:DialogueContext<VelEdit>,intake?:'name'|'jobTitle')=>({message,context,dialogue,intake,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,requestedAt:1000});
async function changed(message:string,change:(r:ResumeData)=>void,dialogue?:DialogueContext<VelEdit>,intake?:'name'|'jobTitle'){
 const context=base(),expected=structuredClone(context);change(expected);
 const result=await interpret(request(message,context,dialogue,intake));
 assert(result.segments.some(s=>s.kind==='edit'),JSON.stringify({message,result}));
 const applied=executeVelGroups(context,(result.groups||[]).map(g=>g.operations));
 assert.deepEqual(applied.rejected,[],message);assert.deepEqual(applied.resume,expected,message);count++;return result;
}
for(const verb of ['Mude','Troque','Altere','Atualize','Use','Coloque','Deixe'])
 for(const field of ['modelo','template','layout','modelo do currículo'])
  for(const connector of ['para','como',''])
   for(const article of ['','o '])
    for(const [value,template] of [['clássico','template-classic'],['moderno','template-modern'],['minimalista','template-minimalist']] as const){
     const message=`${verb} o ${field} ${connector} ${article}${value}.`.replace(/\s+/g,' ');
     await changed(message,r=>{r.style.template=template;});assert.equal(resolveVelChatIntent(message,base())?.kind,'edits',message);
    }
for(const message of ['Deixe o currículo na cor azul','Mude a cor para a cor azul','Atualize a tonalidade para o azul','Cor azul','Mude o currículo para a azul'])await changed(message,r=>{r.style.color=velColors.azul;});
for(const verb of ['Mude','Troque','Altere','Atualize']){
 for(const field of ['cor','cor do currículo','tonalidade'])await changed(`${verb} a ${field} de verde para azul`,r=>{r.style.color=velColors.azul;});
 for(const field of ['modelo','modelo do currículo','template','layout'])await changed(`${verb} o ${field} de moderno para clássico`,r=>{r.style.template='template-classic';});
}
const wrongStyle=['Mude o modelo para azul','Mude a cor para clássico','Mude o template para #0078e8','Mude a tonalidade para moderno','Mude a cor da foto para azul','Troque o modelo da experiência para clássico','Mude a cor e o modelo para azul','Troque o layout para vintage','Mude a cor de clássico para azul','Mude o visual de verde para clássico'];
const bank:SemanticBank={version:VEL_CATALOG_VERSION,model:'fake',dimension:1,entries:[{id:'style',vectors:[[1]],negatives:[],threshold:0,margin:0}]};
for(const message of wrongStyle){
 const context=base(),result=await interpret(request(message,context),{bank,embed:async()=>[[1]]});
 assert(!result.segments.some(s=>s.operations.length),JSON.stringify({message,result}));assert.deepEqual(executeVelGroups(context,[]).resume,context);
 assert.notEqual(resolveVelChatIntent(message,context)?.kind,'edits',message);count++;
}
for(const message of ['Minha idade é de 24 anos','Estou com 24 anos','Eu estou com vinte e quatro anos de idade','Troque minha idade de 30 para 24','Altere a idade de vinte e três para vinte e quatro','E aí, mude minha idade para 24'])await changed(message,r=>{r.personalInfo.age='24';});
for(const [value,expected] of [['solteiro','Solteiro(a)'],['casada','Casado(a)'],['divorciada','Divorciado(a)'],['viúva','Viúvo(a)']])
 for(const prefix of ['Sou','Estou','Eu sou','Eu estou'])await changed(`${prefix} ${value}.`,r=>{r.personalInfo.maritalStatus=expected;});
for(const message of ['Meu telefone é o 11987654321','Mude o telefone para o número 11987654321'])await changed(message,r=>{r.personalInfo.phone='11987654321';});
for(const field of ['telefone do whatsapp','telefone do meu whatsapp','número do whatsapp','número do meu whatsapp','número de whatsapp'])await changed(`Mude o ${field} para 11987654321`,r=>{r.personalInfo.whatsappPhone='11987654321';});
for(const verb of ['Mude','Troque','Altere','Atualize','Ajuste','Defina'])
 for(const field of ['inglês','idioma inglês','nível do inglês','nível de meu inglês'])
  for(const [level,expected] of [['básico','Básico'],['intermediário','Intermediário'],['avançado','Avançado'],['fluente','Fluente']] as const)
   await changed(`${verb} o ${field} para ${level}`,r=>{r.languages[0].proficiency=expected;});
for(const context of [{...base(),languages:[]},{...base(),languages:[...base().languages,{id:'l2',language:'Inglês',proficiency:'Avançado' as const}]}]){
 const result=await interpret(request('Mude o idioma inglês para intermediário',context));assert(!result.segments.some(s=>s.operations.length));count++;
}
for(const message of ['Minha proficiência de inglês é intermediário','Meu nível de inglês é intermediário','Altere a proficiência do inglês para intermediário'])await changed(message,r=>{r.languages[0].proficiency='Intermediário';});
for(const pending of [undefined,{message:'Altere o nome',target:'name',slot:'value' as const,operations:[]},{message:'Altere o cargo',target:'jobTitle',slot:'value' as const,operations:[]}])
 for(const intake of [undefined,'name','jobTitle'] as const){
  const dialogue:DialogueContext<VelEdit>={session:'test',revision:0,touchedAt:900,pending};
  await changed('Estou com 24 anos',r=>{r.personalInfo.age='24';},dialogue,intake);
  await changed('Sou solteiro',r=>{r.personalInfo.maritalStatus='Solteiro(a)';},dialogue,intake);
 }
for(const message of ['Oi, Vel!','Oii, tudo bem?','Oiii','Olá, tudo bem contigo?','Boa tarde, Vel.','Tudo ótimo!','Obrigado!','Obrigada, ajudou muito.','Muito obrigado pela ajuda','Valeu, Vel']){
 assert(resolveVelServiceReply(message),message);
 const dialogue:DialogueContext<VelEdit>={session:'greet',revision:0,touchedAt:900,pending:{message:'Altere o nome',target:'name',slot:'value',operations:[]}};
 const result=await interpret(request(message,base(),dialogue,'name'));assert.deepEqual(result.segments.map(s=>s.kind),['conversation']);assert.deepEqual(result.dialogue?.pending,dialogue.pending);count++;
}
for(const message of ['Olá. Troque meu estado civil para solteiro','Oi, Vel! Sou solteiro'])await changed(message,r=>{r.personalInfo.maritalStatus='Solteiro(a)';});
for(const message of ['Bom dia, meu nome é Marcos Santos','Olá! Mude o nome para Marcos Santos'])await changed(message,r=>{r.personalInfo.name='Marcos Santos';});
for(const message of ['Sou solteiro?','Estou com 24 anos?','Minha irmã está casada','Troque o nome do meu irmão para Marcos Santos','Estou com 100 anos','Estou com -24 anos','Estou com 24,5 anos','Troque a idade de 1990 para 24','Não mude o idioma inglês para intermediário','Mude a cor para azul se você achar melhor','Não use o layout minimalista']){
 const result=await interpret(request(message));assert(!result.segments.some(s=>s.operations.length),JSON.stringify({message,result}));
 if(message.includes('irmão'))assert.equal(result.dialogue?.pending,undefined);count++;
}
for(const [message,field,value] of [['Mude meu nome para Bom Dia','name','Bom Dia'],['Atualize meu endereço para Rua João e Maria, 10','address','Rua João e Maria, 10'],['Meu resumo é Trabalho na empresa do meu irmão','summary','Trabalho na empresa do meu irmão']])await changed(message,r=>{if(field==='summary')r.summary=value;else r.personalInfo[field as 'name'|'address']=value;});
await changed('Adicione template de apresentação às habilidades',r=>{r.skills.push('template de apresentação');});
for(const [target,value]of [['style.color','azul'],['style.template','clássico']]){
 const dialogue:DialogueContext<VelEdit>={session:'correction',revision:0,touchedAt:900,lastTargets:[target]};
 await changed(`Não, é ${value}`,r=>{if(target==='style.color')r.style.color=velColors.azul;else r.style.template='template-classic';},dialogue);
 const invalid=await interpret(request(`Não, é ${target==='style.color'?'clássico':'azul'}`,base(),dialogue));assert(!invalid.segments.some(s=>s.operations.length));count++;
}
console.log(`PASS ${count} nearby request cases: exact final resumes, scoped visual values, grammar, declarations, levels, social replies and critical negatives`);
