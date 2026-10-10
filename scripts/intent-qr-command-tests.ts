import assert from 'node:assert/strict';
import { interpret, interpretVelSegment, VEL_CATALOG_VERSION } from '../packages/intent-engine/src/vel.js';
import { executeVelGroups, executionReply } from '../packages/intent-engine/src/execution.js';
import { resolveVelChatIntent } from '../shared/velChatIntents.js';
import { getResumeQrEntries } from '../shared/qrContract.js';
import { emptyResume } from '../features/vel/velModel.js';
import { undoExecutionResume } from '../features/vel/velEditExecution.js';
import type { ResumeData } from '../types.js';
const base=():ResumeData=>({...emptyResume(),personalInfo:{...emptyResume().personalInfo,name:'Ana Silva',phone:'11988887777',whatsappPhone:'11977776666',linkedin:'https://linkedin.com/in/ana'},qrLinks:[{id:'github-1',platform:'github',url:'https://github.com/ana'}]});
let checks=0;
for(const platform of ['WhatsApp','LinkedIn'])for(const verb of ['Desativa','Desative','Desativar','Desliga','Desligue','Oculta','Oculte','Esconda','Desabilita','Desabilite','Remova','Apaga','Tira']){
 const r=base(),field=platform==='WhatsApp'?'showQRCode':'showLinkedinQr',message=`${verb} o QR Code do ${platform}.`;
 const s=interpretVelSegment(message,r);assert.equal(s.kind,'edit',message);assert.equal(s.subfield,'style.'+field);assert.deepEqual(JSON.parse(JSON.stringify(s.operations)),[{op:'style',[field]:false}],message);
 const sync=resolveVelChatIntent(message,r);assert.equal(sync?.kind,'edits',message);if(sync?.kind==='edits')assert.deepEqual(sync.edits,s.operations);
 const result=executeVelGroups(r,[s.operations]),expected=structuredClone(r);expected.style[field]=false;
 assert.deepEqual(result.resume,expected,message);assert.equal(result.rejected.length,0);assert(!getResumeQrEntries(result.resume).some(entry=>entry.id===platform.toLowerCase()));
 assert.equal(executionReply(result),`Desativei o QR Code do ${platform}.`);
 const manual=structuredClone(result.resume);manual.personalInfo.phone='11966665555';const undone=undoExecutionResume(manual,r,result.resume).resume;
 assert.equal(undone.style[field],true);assert.equal(undone.personalInfo.phone,'11966665555');assert.deepEqual(undone.qrLinks,r.qrLinks);
 checks++;
}
for(const platform of ['WhatsApp','LinkedIn'])for(const verb of ['Ativa','Ative','Ativar','Liga','Ligue','Mostra','Mostre','Exiba','Habilita','Habilite']){
 const r=base(),field=platform==='WhatsApp'?'showQRCode':'showLinkedinQr';r.style[field]=false;
 const s=interpretVelSegment(`${verb} o QR Code do ${platform}.`,r);assert.equal(s.kind,'edit');assert.deepEqual(JSON.parse(JSON.stringify(s.operations)),[{op:'style',[field]:true}]);
 const result=executeVelGroups(r,[s.operations]);assert.equal(result.resume.style[field],true);assert.equal(result.rejected.length,0);assert.equal(executionReply(result),`Ativei o QR Code do ${platform}.`);checks++;
}
for(const message of ['Não desativa o QR Code do WhatsApp.','Não quero que você desative o QR Code do WhatsApp.','Não ligue o QR Code do LinkedIn.','Como desativar o QR Code do WhatsApp?','Desative o QR Code do WhatsApp se você achar melhor.','Meu irmão desativou o QR Code do WhatsApp.']){
 const r=base(),s=interpretVelSegment(message,r);assert.notEqual(s.kind,'edit',message);assert.deepEqual(executeVelGroups(r,[s.operations]).resume,r);assert.notEqual(resolveVelChatIntent(message,r)?.kind,'edits',message);checks++;
}
for(const message of ['Meu nome é Ana, mas não desativa o QR Code do WhatsApp.','Meu nome é Ana e não quero que você desative o QR Code do WhatsApp.']){
 const r=base(),result=await interpret({message,context:r,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});const executed=executeVelGroups(r,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations));assert.equal(executed.resume.personalInfo.name,'Ana');assert.equal(executed.resume.style.showQRCode,true);checks++;
}
for(const message of ['Coloque idade 23 e desativa o QR Code do WhatsApp.','Desativa o QR Code do WhatsApp e coloque idade 23.','Desativa o QR Code do WhatsApp e desliga o QR Code do LinkedIn.']){
 const r=base(),result=await interpret({message,context:r,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});assert.equal(result.segments.length,2,message);assert(result.segments.every(s=>s.kind==='edit'),message);const executed=executeVelGroups(r,result.segments.map(s=>s.operations));assert.equal(executed.resume.style.showQRCode,false);assert.equal(executed.resume.style.showLinkedinQr,!message.includes('desliga'));assert.equal(executed.resume.personalInfo.age,message.includes('idade')?'23':'');assert.deepEqual(executed.resume.personalInfo.phone,r.personalInfo.phone);checks++;
}
for(const [message,field] of [['Ative o QR Code do WhatsApp','whatsappPhone'],['Ative o QR Code do LinkedIn','linkedin']] as const){
 const r=base();r.personalInfo.phone='';r.personalInfo.whatsappPhone='';r.personalInfo.linkedin='';const s=interpretVelSegment(message,r);assert.equal(s.kind,'open');assert.equal(s.target,field);assert.deepEqual(executeVelGroups(r,[s.operations]).resume,r);assert.equal(resolveVelChatIntent(message,r)?.kind,'open');checks++;
}
const disabled=base();disabled.style.showQRCode=false;const unchanged=executeVelGroups(disabled,[interpretVelSegment('Desativa o QR Code do WhatsApp.',disabled).operations]);assert.equal(unchanged.changed.length,0);assert.equal(executionReply(unchanged),'O currículo já está assim.');checks++;
const mixed=base();const mixedResult=executeVelGroups(mixed,[[{op:'style',showQRCode:false,template:'classic'}]]);assert.equal(executionReply(mixedResult),'Desativei o QR Code do WhatsApp. Atualizei o visual do seu currículo.');checks++;
const full=base();full.style.showQRCode=false;full.style.showLinkedinQr=false;full.qrLinks=Array.from({length:4},(_,i)=>({id:'q'+i,platform:'github',url:'https://github.com/test'+i}));const fullResult=executeVelGroups(full,[interpretVelSegment('Ativa o QR Code do WhatsApp.',full).operations]);assert.equal(fullResult.rejected.length,1);assert.deepEqual(fullResult.resume,full);checks++;
for(const emptyLinks of [undefined,[]]){const r=base();if(emptyLinks===undefined)delete r.qrLinks;else r.qrLinks=[];const result=executeVelGroups(r,[interpretVelSegment('Desativa o QR Code do WhatsApp.',r).operations]);assert.equal(Object.hasOwn(result.resume,'qrLinks'),emptyLinks!==undefined);assert.deepEqual(result.resume.qrLinks,emptyLinks);checks++;}
console.log(`PASS ${checks} QR command cases: exact screenshot, verb forms, sync/async parity, no contact deletion, negations, mixed edits, capacity, truthful replies and undo`);
