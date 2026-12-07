import assert from 'node:assert/strict';
import {emptyResume} from '../features/vel/velModel.js';
import {interpret,VEL_CATALOG_VERSION} from '../packages/intent-engine/src/vel.js';
import {executeVelGroups,executionReply} from '../packages/intent-engine/src/execution.js';
import {getResumeQrEntries} from '../shared/qrContract.js';
import {resolveVelChatIntent} from '../shared/velChatIntents.js';
import {undoExecutionResume} from '../features/vel/velEditExecution.js';
import {isValidResumePayload} from '../server/http/guards.js';
import {ResumeJournal} from '../packages/intent-engine/src/journal.js';
import type {ResumeData} from '../types.js';
import type {DialogueContext} from '../packages/intent-engine/src/index.js';
import type {VelEdit} from '../shared/velChatEdits.js';
const base=()=>{const r=emptyResume();Object.assign(r.personalInfo,{name:'Ana Silva',jobTitle:'Atendente',age:'30',maritalStatus:'Casado(a)',address:'Rua Central, 10',phone:'11987654321',email:'ana@example.invalid',linkedin:'https://linkedin.com/in/ana',profilePicture:'data:image/png;base64,aGVsbG8='});r.style.showQRCode=true;r.style.showLinkedinQr=true;r.skills=['Excel','Word'];r.summary='Atendimento ao público.';r.languages=[{id:'l1',language:'Inglês',proficiency:'Básico'}];r.qrLinks=[{id:'q1',platform:'github',url:'https://github.com/ana'}];r.experiences=[{id:'e1',company:'Loja Central',jobTitle:'Caixa',location:'São Paulo',startDate:'2020',endDate:'2022',description:'Vendas'}];r.education=[{id:'d1',degree:'Administração',institution:'Escola Central',startDate:'2016',endDate:'2019'}];r.courses=[{id:'c1',name:'Excel',institution:'Alfa',completionDate:'2020'}];return r;};
let count=0;
const prefixes=['','Pode ','Você poderia ','Quero ','Oi, '];
const contexts=[undefined,{session:'audit',revision:0,touchedAt:900,pending:{message:'Altere o nome',target:'name',slot:'value',operations:[]}} as DialogueContext<VelEdit>];
async function check(message:string,change:(r:ResumeData)=>void,context=base(),dialogue?:DialogueContext<VelEdit>){
 const expected=structuredClone(context);change(expected);
 const result=await interpret({message,context,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,dialogue,requestedAt:1000});
 assert(result.segments.every(s=>s.kind==='edit'),`${message}: ${JSON.stringify(result.segments)}`);
 const applied=executeVelGroups(context,result.segments.map(s=>s.operations));
 assert.deepEqual(applied.rejected,[],message);assert.deepEqual(applied.resume,expected,message);
 assert(!executionReply(applied).includes('Não apliquei'),message);
 count++;return {result,applied};
}
const allOff=(r:ResumeData)=>{r.style.showQRCode=false;r.style.showLinkedinQr=false;r.qrLinks=r.qrLinks?.map(link=>({...link,enabled:false}));};
for(const verb of ['Desativar','Desative','Desliga','Desligue','Ocultar','Oculte','Esconda','Desabilitar','Desabilite','Tirar','Tire','Remover','Remova'])for(const noun of ['o QR Code','QRcode','QR-Code','os QR Codes','todos os QR Codes','o código QR'])for(const prefix of prefixes)for(const dialogue of contexts){
 const message=`${prefix}${verb.toLowerCase()} ${noun}`;
 const {applied}=await check(message,allOff,base(),dialogue);
 assert.equal(getResumeQrEntries(applied.resume).length,0,message);
 assert.equal(resolveVelChatIntent(message,base())?.kind,'edits',message);
 assert.deepEqual(undoExecutionResume(applied.resume,base(),applied.resume).resume,base(),message);
}
for(const message of ['Não quero QR Code no currículo','Não quero mais QR Code','Deixe o currículo sem QR Code','Quero ficar sem QR Code','Sem QR Code','Pode desativar o QR Code?','Desativar o QR Code do currículo'])await check(message,allOff);
for(const verb of ['Ativar','Ative','Ligar','Ligue','Mostrar','Mostre','Exibir','Exiba','Habilitar','Habilite']){
 const before=base();allOff(before);
 await check(`${verb} o QR Code`,r=>{r.style.showQRCode=true;r.style.showLinkedinQr=true;r.qrLinks![0].enabled=true;},before);
 await check(`${verb} o QR Code do GitHub`,r=>{r.qrLinks![0].enabled=true;},before);
}
for(const message of ['Desativar o QR Code do GitHub','Oculte o QR do GitHub'])await check(message,r=>{r.qrLinks![0].enabled=false;});
for(const noun of ['foto','foto de perfil','imagem de perfil','fotografia'])for(const verb of ['Remover','Remova','Excluir','Exclua','Tirar','Tire'])for(const prefix of prefixes)await check(`${prefix}${verb.toLowerCase()} a ${noun}`,r=>{r.personalInfo.profilePicture='';});
for(const message of ['Quero ficar sem foto','Deixe sem foto','Não quero foto no currículo','Sem foto','Deixe o currículo sem foto'])await check(message,r=>{r.personalInfo.profilePicture='';});
for(const verb of ['Adicione','Adicionar','Inclua','Incluir','Coloque','Colocar','Insira'])for(const prefix of prefixes)await check(`${prefix}${verb.toLowerCase()} habilidade Comunicação`,r=>{r.skills.push('Comunicação');});
for(const verb of ['Alterar','Mudar','Trocar','Atualizar','Colocar','Corrigir'])for(const [field,ref,update]of [['empresa','primeira experiência',(r:ResumeData)=>{r.experiences[0].company='Loja Nova';}],['instituição','primeira formação',(r:ResumeData)=>{r.education[0].institution='Loja Nova';}]] as const)await check(`${verb} ${field} da ${ref} para Loja Nova`,update);
for(const [message,change]of [
 ['Mudar meu nome para João Silva',(r:ResumeData)=>{r.personalInfo.name='João Silva';}],
 ['Alterar minha idade para 24',(r:ResumeData)=>{r.personalInfo.age='24';}],
 ['Remover estado civil',(r:ResumeData)=>{r.personalInfo.maritalStatus='';}],
 ['Excluir meu endereço',(r:ResumeData)=>{r.personalInfo.address='';}],
 ['Excluir meu telefone',(r:ResumeData)=>{r.personalInfo.phone='';}],
 ['Limpar meu resumo',(r:ResumeData)=>{r.summary='';}],
 ['Remover habilidade Word',(r:ResumeData)=>{r.skills=['Excel'];}],
 ['Remover inglês',(r:ResumeData)=>{r.languages=[];}],
 ['Excluir o curso Excel',(r:ResumeData)=>{r.courses=[];}],
 ['Mudar o modelo para minimalista',(r:ResumeData)=>{r.style.template='template-minimalist';}],
 ['Trocar a cor para verde',(r:ResumeData)=>{r.style.color='#065f46';}],
 ['Desative o QR Code e mude a cor para verde',(r:ResumeData)=>{allOff(r);r.style.color='#065f46';}],
 ['Deixe sem foto e desative o QR Code e coloque idade 24',(r:ResumeData)=>{r.personalInfo.profilePicture='';allOff(r);r.personalInfo.age='24';}],
] as const)await check(message,change);
for(const message of ['Não desative o QR Code','Não quero que você remova a foto','Nunca desative os QR Codes','Como desativar o QR Code?','Devo remover a foto?','Desative o QR Code se você achar melhor','Minha irmã quer desativar o QR Code','Desative o QR Code do LinkedIn da minha irmã','Não adicione habilidade Comunicação','Como adicionar habilidade Comunicação?','Meu nome é "Desativar QR Code"']){
 const context=base(),result=await interpret({message,context,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION}),applied=executeVelGroups(context,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations));
 const expected=structuredClone(context);if(message.startsWith('Meu nome é'))expected.personalInfo.name='Desativar QR Code';
 assert.deepEqual(applied.resume,expected,message);count++;
}
{
 const original=base(),{applied}=await check('Desativar o QR Code',allOff,original);
 assert(isValidResumePayload(applied.resume),'Hidden QR flags must be accepted by save and download endpoints');
 const invalid=structuredClone(applied.resume);(invalid.qrLinks![0] as any).enabled='false';assert.equal(isValidResumePayload(invalid),false);
 const journal=new ResumeJournal('audit');journal.record('hide-qr',applied.receipts,{},{});
 assert.deepEqual(journal.undo(applied.resume,undefined,'qr').resume,original,'Targeted undo restores both native QR flags and extra links');count++;
 const empty=emptyResume(),result=await interpret({message:'Ativar o QR Code',context:empty,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});assert(result.segments.some(s=>s.kind==='open'));assert.deepEqual(executeVelGroups(empty,result.segments.map(s=>s.operations)).resume,empty);count++;
 const before=base();allOff(before);before.qrLinks=Array.from({length:4},(_,i)=>({id:'q'+i,platform:'github',url:'https://github.com/ana'+i,enabled:false}));
 const attempt=await interpret({message:'Ativar os QR Codes',context:before,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});assert.deepEqual(executeVelGroups(before,attempt.segments.map(s=>s.operations)).resume,before,'Capacity failure must be atomic');count++;
 for(const message of ['Adicione habilidades para o cargo de vendedor','Adicionar habilidades que combinem comigo']){const context=base(),result=await interpret({message,context,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});assert.deepEqual(executeVelGroups(context,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume,context,'A suggestion request must not become a literal skill');count++;}
}
console.log(`PASS ${count} direct command audit cases: generic/specific QR visibility, preserved contacts/links, reactivation, undo, photo, infinitives, skills, compound requests, pending contexts and refusal guards`);
