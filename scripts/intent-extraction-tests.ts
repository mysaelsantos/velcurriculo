import assert from 'node:assert/strict';
import { emptyResume } from '../features/vel/velModel.js';
import { interpret, VEL_CATALOG_VERSION, compileExtractedValue } from '../packages/intent-engine/src/vel.js';
import { validateExtractionPlan, extractLocalValues, canUseLiteralAnswer, type ExtractedValue } from '../packages/intent-engine/src/extraction.js';
import { executeVelGroups } from '../packages/intent-engine/src/execution.js';
import type { ResumeData } from '../types.js';
import type { DialogueContext, InterpretRequest } from '../packages/intent-engine/src/index.js';
import type { VelEdit } from '../shared/velChatEdits.js';
import {alignSlotTokens,planFromSlotSpans,planFromSlots,validateSlotModel} from '../packages/intent-engine/src/slotModel.js';

const now=1000000;
const base=():ResumeData=>({...emptyResume(),personalInfo:{...emptyResume().personalInfo,name:'Ana Silva',address:'Rua Antiga, 10',profilePicture:'data:image/png;base64,PRIVATE_IMAGE'},summary:'Texto privado que não precisa ir à extração.',
  experiences:[{id:'e1',company:'Loja Sol',jobTitle:'Caixa',location:'',startDate:'Jan 2020',endDate:'Dez 2022',description:'Descrição privada'},{id:'e2',company:'Loja Lua',jobTitle:'Vendedor',location:'',startDate:'Jan 2023',endDate:'Atual',description:''}],courses:[{id:'c1',name:'Excel',institution:'Escola Alfa',completionDate:'2020'},{id:'c2',name:'Word',institution:'Escola Beta',completionDate:'2021'}]});
const req=(message:string,dialogue?:DialogueContext<VelEdit>):InterpretRequest<ResumeData>=>({message,context:base(),dialogue,requestedAt:now,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});
function candidate(message:string,field:string,value:string,qualifier:string,reference?:string):ExtractedValue{
  const start=message.indexOf(value);
  return {field,value,start,end:start+value.length,qualifier,reference,subject:'self',assertion:'affirmed'};
}
async function applied(request:InterpretRequest<ResumeData>,extraction?:unknown){const result=await interpret(request,extraction?{extraction}:{});return {result,execution:executeVelGroups(request.context,(result.groups||[]).map(g=>g.operations))};}
let checks=0;
// Constructions outside the audit templates, crossed with misleading context.
for(const [message,field,value]of [
  ['O meu nome legal é Débora D’Ávila.','name','Débora D’Ávila'],
  ['O e-mail que utilizo no dia a dia é debora@example.net.','email','debora@example.net'],
  ['O endereço que desejo informar é Rua João e Maria, 800.','address','Rua João e Maria, 800'],
  ['O número de telefone para me ligar é 31987654321.','phone','31987654321'],
] as const){
  for(const target of ['address','summary','name']){
    const dialogue:DialogueContext<VelEdit>={session:'s',revision:0,touchedAt:now,lastTargets:[target],pending:{target,message:'Preencher',slot:'value',operations:[]}};
    const {execution}=await applied(req(message,dialogue));const expected=base();expected.personalInfo[field]=value;assert.deepEqual(execution.resume,expected,message);checks++;
  }
  for(const c of extractLocalValues(message))assert.equal(message.slice(c.start,c.end),c.value);
}
// Fallback contract supplied by hand; this does not measure neural-model accuracy.
const message='Fiquei conhecida profissionalmente como Débora D’Ávila, é assim que quero aparecer.';
const plan={version:1 as const,candidates:[candidate(message,'name','Débora D’Ávila','Fiquei conhecida profissionalmente como')]};
assert((await interpret(req(message))).segments.some(s=>s.requiresExtraction));
const output=await applied(req(message),plan);assert.equal(output.execution.resume.personalInfo.name,'Débora D’Ávila');assert.equal(output.result.segments[0].evidence,'semantic');checks++;
const emojiMessage='👩 Meu nome legal é Débora D’Ávila.';
const emojiCandidate=candidate(emojiMessage,'name','Débora D’Ávila','Meu nome legal é');
assert(validateExtractionPlan({version:1,candidates:[emojiCandidate]},emojiMessage));
assert.equal(emojiMessage.slice(emojiCandidate.start,emojiCandidate.end),'Débora D’Ávila');checks++;
for(const change of [
  {field:'__proto__'},{field:'personalInfo.name'},{value:'Nome inventado'},
  {start:-1},{end:99999},{start:1.5},{subject:'everyone'},{assertion:'probably'},
  {reference:'experiência inexistente'},{qualifier:'não está na mensagem'},
]){assert.equal(validateExtractionPlan({version:1,candidates:[{...plan.candidates[0],...change}]},message),null);checks++;}
assert.equal(validateExtractionPlan({version:1,candidates:Array(13).fill(plan.candidates[0])},message),null);
await assert.rejects(()=>interpret(req(message),{extraction:{version:1,candidates:[{...plan.candidates[0],value:'Inventado'}]}}));checks++;
for(const change of [{subject:'third_party' as const},{assertion:'denied' as const},{assertion:'conditional' as const},{assertion:'question' as const}]){
  const current=await applied(req(message),{version:1,candidates:[{...plan.candidates[0],...change}]});assert.deepEqual(current.execution.resume,base());checks++;
}
const third='O nome da minha irmã é Débora D’Ávila.';
assert.equal(compileExtractedValue(third,candidate(third,'name','Débora D’Ávila','O nome da minha irmã é'),base()).operations.length,0);checks++;
// Item references are resolved by code, with ambiguity preserved.
for(const reference of ['primeiro curso','segundo curso']){
  const text=`A escola do ${reference} é Escola Nova.`,c=candidate(text,'courses.institution','Escola Nova',`A escola do ${reference} é`,reference);
  const {execution}=await applied(req(text),{version:1,candidates:[c]});const index=reference==='primeiro curso'?0:1;
  assert.equal(execution.resume.courses[index].institution,'Escola Nova');assert.equal(execution.resume.courses[1-index].institution,base().courses[1-index].institution);checks++;
}
const ambiguous='A instituição do curso é Escola Nova.';
const amb=await applied(req(ambiguous),{version:1,candidates:[candidate(ambiguous,'courses.institution','Escola Nova','A instituição do curso é')]});
assert.deepEqual(amb.execution.resume,base());assert(amb.result.segments.some(s=>s.kind==='clarify'));checks++;
// Pending prose remains prose; a different explicit field is never consumed as summary.
const pending:DialogueContext<VelEdit>={session:'s',revision:0,touchedAt:now,pending:{target:'summary',message:'Editar resumo',slot:'value',operations:[]}};
assert.equal((await applied(req('Sou organizado e trabalho com atendimento ao público.',pending))).execution.resume.summary,'Sou organizado e trabalho com atendimento ao público.');
assert.equal((await applied(req('Me chamo João Silva',pending))).execution.resume.personalInfo.name,'João Silva');
assert.deepEqual((await applied(req('No resumo, talvez seja melhor falar de organização.',pending))).execution.resume,base());checks+=3;
assert(canUseLiteralAnswer('A Casa das Flores'));assert(canUseLiteralAnswer('Rua João e Maria, 12'));assert(!canUseLiteralAnswer('Hoje estou com 23 anos.'));checks++;
for(const text of ['Prefiro informar Ana Silva para nome.','Em relação ao nome, o dado correto seria Ana Silva.','Quero que nome apareça como Ana Silva.']){
  assert(!canUseLiteralAnswer(text),text);
  const dialogue:DialogueContext<VelEdit>={session:'s',revision:0,touchedAt:now,pending:{target:'address',message:'Endereço',slot:'value',operations:[]}};
  const result=await applied(req(text,dialogue));assert.equal(result.execution.resume.personalInfo.address,base().personalInfo.address,text);checks++;
}
const dated='Na primeira experiência, comecei em Jan 2024 e saí em Dez 2025.';
const dates={version:1,candidates:[candidate(dated,'experiences.startDate','Jan 2024','Na primeira experiência, comecei em','primeira experiência'),candidate(dated,'experiences.endDate','Dez 2025','saí em','primeira experiência')]};
const datesOutput=await applied(req(dated),dates);
assert.equal(datesOutput.execution.resume.experiences[0].startDate,'Jan 2024');assert.equal(datesOutput.execution.resume.experiences[0].endDate,'Dez 2025');assert.equal(datesOutput.result.groups?.length,1);assert.deepEqual(datesOutput.result.dialogue?.lastTargets,['experiences.startDate','experiences.endDate']);checks++;
const invalidDates=dates.candidates.map(c=>c.field.endsWith('endDate')?{...c,value:'Jan 2024',start:dated.indexOf('Jan 2024'),end:dated.indexOf('Jan 2024')+8}:c);
// A malformed span is rejected before it can cause a partial update.
assert.equal(validateExtractionPlan({version:1,candidates:invalidDates},dated),null);checks++;
assert.deepEqual(alignSlotTokens('João e Maria',['<s>','▁João','▁e','▁Maria','</s>']),[[0,0],[0,4],[5,6],[7,12],[0,0]]);
assert.deepEqual(alignSlotTokens('👩 Ana',['<s>','▁','👩','▁Ana','</s>']),[[0,0],[0,2],[0,2],[3,6],[0,0]]);
assert.equal(alignSlotTokens('Ana',['<s>','▁João','</s>']),null);assert.equal(alignSlotTokens('Ana',['<s>','<unk>','</s>']),null);checks++;
assert.throws(()=>validateSlotModel({version:1},'wrong'));
const simple='O meu nome é Ana Silva';const simpleStart=simple.indexOf('Ana');
assert.equal(planFromSlotSpans(simple,[[simpleStart,simple.length]])?.candidates[0].field,'name');
assert.equal(planFromSlotSpans('Um texto sem destino',[[3,8]]),null);checks++;
const implicit='As pessoas me conhecem por Débora D’Ávila.';
const implicitStart=implicit.indexOf('Débora');
assert.equal(planFromSlots(implicit,[{start:implicitStart,end:implicit.length-1,field:'name'}])?.candidates[0].field,'name');
assert.equal(planFromSlots(implicit,[{start:implicitStart+2,end:implicit.length-1,field:'name'}]),null);checks++;
const disagreement='Meu endereço é Ana Silva';
assert.equal(planFromSlots(disagreement,[{start:disagreement.indexOf('Ana'),end:disagreement.length,field:'name'}]),null);checks++;
for(const text of ['Eu não autorizei trocar nome para Ana Silva.','Quem usa Ana Silva como nome é meu pai.','Caso eu decida depois, talvez use Ana Silva como nome.']){
  assert.equal(planFromSlots(text,[{start:text.indexOf('Ana'),end:text.indexOf('Ana')+9,field:'name'}]),null,text);checks++;
}
const repeated='Meu nome é Ana Silva; meu cargo é Ana Silva.';
const repeatedSlots=[{field:'name',start:repeated.indexOf('Ana'),end:repeated.indexOf('Ana')+9},{field:'jobTitle',start:repeated.lastIndexOf('Ana'),end:repeated.lastIndexOf('Ana')+9}];
assert.equal(planFromSlots(repeated,repeatedSlots)?.candidates.length,2);
assert.equal(planFromSlots(repeated,repeatedSlots.slice(0,1)),null);checks++;
const fragments='Decidi deixar cargo desejado com o seguinte conteúdo: Operador de Caixa.';
const first=fragments.indexOf('Operador'),last=fragments.indexOf('Caixa');
assert.equal(planFromSlots(fragments,[{start:first,end:last-1,field:'jobTitle'},{start:last,end:fragments.length-1}])?.candidates[0].value,'Operador de Caixa');checks++;
const continued='Pode atualizar o dado de telefone; agora é 61976543210.';
assert.equal(planFromSlots(continued,[{start:continued.indexOf('619'),end:continued.length-1,field:'phone'}])?.candidates[0].value,'61976543210');checks++;
const clipped='Meu cargo é Analista Financeiro.';
assert.equal(planFromSlots(clipped,[{start:clipped.indexOf('Analista'),end:clipped.indexOf(' Financeiro'),field:'jobTitle'}]),null);checks++;
const typedMetadata={version:2,strategy:'typed-bio-v2',encoder:'test',dimension:384,hidden:1,labels:['O','B-name','I-name'],threshold:.99,weights:{w1:[Array(768).fill(0)],b1:[0],w2:[[0],[0],[0]],b2:[0,0,0]}};
assert(validateSlotModel(typedMetadata,'test'));
for(const labels of [['O','B-name','I-email'],['O','B-__proto__','I-__proto__'],['O','B-name','I-name','B-name','I-name']])assert.throws(()=>validateSlotModel({...typedMetadata,labels},'test'));checks++;
for(const text of ['Não, o meu nome legal é Débora D’Ávila.','O meu nome legal é Débora D’Ávila e o e-mail que utilizo é debora@example.net.']){
  const {result,execution}=await applied(req(text));
  const expected=base();expected.personalInfo.name='Débora D’Ávila';
  if(text.includes('e-mail'))expected.personalInfo.email='debora@example.net';
  assert.deepEqual(execution.resume,expected,text);
  assert(result.segments.some(s=>s.extraction),text);
  for(const s of result.segments)if(s.extraction){const c=s.extraction;assert.equal(text.slice(c.start,c.end),c.value,text);}
  checks++;
}
console.log(`PASS ${checks} local extraction checks: independent sentences, wrong pending slots, literal evidence, Unicode, hallucinations, subjects, item references and prose. No provider.`);
