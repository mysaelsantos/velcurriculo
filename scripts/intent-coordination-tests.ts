import assert from 'node:assert/strict';
import {emptyResume} from '../features/vel/velModel.js';
import {interpret,VEL_CATALOG_VERSION} from '../packages/intent-engine/src/vel.js';
import {executeVelGroups} from '../packages/intent-engine/src/execution.js';
import {ResumeJournal} from '../packages/intent-engine/src/journal.js';
import type {ResumeData} from '../types.js';
import type {DialogueContext,SemanticBank} from '../packages/intent-engine/src/index.js';
import type {VelEdit} from '../shared/velChatEdits.js';
const now=1000;
const base=():ResumeData=>{const r=emptyResume();r.personalInfo.name='Ana Silva';r.personalInfo.age='30';r.personalInfo.phone='11911112222';r.personalInfo.whatsappPhone='21911112222';r.skills=['Excel','Word','Organização e planejamento','Power BI'];r.courses=[{id:'c1',name:'Excel',institution:'Escola A',completionDate:'2023'},{id:'c2',name:'Word',institution:'Escola B',completionDate:'2024'},{id:'c3',name:'Gestão e liderança',institution:'Escola C',completionDate:'2024'}];r.languages=[{id:'l1',language:'Inglês',proficiency:'Básico'},{id:'l2',language:'Espanhol',proficiency:'Fluente'}];return r;};
const dialogue=(pending=false):DialogueContext<VelEdit>=>({session:'test',revision:0,touchedAt:now,lastTargets:['name'],...(pending?{pending:{target:'name',message:'Mude o nome',slot:'value',operations:[],fingerprint:JSON.stringify('Ana Silva')}}:{})});
const bank:SemanticBank={version:VEL_CATALOG_VERSION,model:'adversarial',dimension:1,entries:[{id:'name',vectors:[[1]],negatives:[],threshold:0,margin:0}]};
const run=async(message:string,context=base(),memory?:DialogueContext<VelEdit>)=>{
 const result=await interpret({message,context,dialogue:memory,requestedAt:now,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION},{bank,embed:async()=>[[1]]});
 const execution=executeVelGroups(context,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations));
 return {result,execution};
};
let count=0;
async function check(message:string,change:(r:ResumeData)=>void,context=base(),memory?:DialogueContext<VelEdit>){
 const expected=structuredClone(context);change(expected);const out=await run(message,context,memory);
 assert.deepEqual(out.execution.rejected,[],message);assert.deepEqual(out.execution.resume,expected,message);count++;return out;
}
for(const pending of [false,true]){
 for(const prefix of ['Não,','Não, é']){
  await check(`${prefix} mude minha idade para 24`,r=>{r.personalInfo.age='24';},base(),dialogue(pending));
  await check(`${prefix} meu telefone é 31987654321`,r=>{r.personalInfo.phone='31987654321';},base(),dialogue(pending));
  await check(`${prefix} sou solteiro`,r=>{r.personalInfo.maritalStatus='Solteiro(a)';},base(),dialogue(pending));
 }
 for(const message of ['Não, não altere meu nome','Não, não é Ana','Não, é 24?','Não, mude meu nome se você achar melhor','Não, meu irmão tem 24 anos','Não, trabalhei na Farma como Caixa'])await check(message,()=>{},base(),dialogue(pending));
 const cancel=await check('Não, pode cancelar',()=>{},base(),dialogue(pending));assert.equal(cancel.result.control,'cancel');assert.equal(cancel.result.dialogue?.pending,undefined);
 const leave=await check('Não, deixe como estava',()=>{},base(),dialogue(pending));assert.equal(leave.result.control,pending?'cancel':'undo');
 for(const message of ['Não, sou solteiro?','Não, tenho 24 anos?','Não, estou com 24 anos?'])await check(message,()=>{},base(),dialogue(pending));
 await check('Não, é "Marcos Santos"',r=>{r.personalInfo.name='Marcos Santos';},base(),dialogue(pending));
}
for(const pending of [false,true]){
 const memory:DialogueContext<VelEdit>={session:'test',revision:0,touchedAt:now,lastTargets:['jobTitle'],...(pending?{pending:{target:'jobTitle',message:'Mude o cargo',slot:'value',operations:[]}}:{})};
 for(const message of ['Não, Gerente se necessário','Não, Recepcionista se você achar melhor'])await check(message,()=>{},base(),memory);
 await check('Não, é "Gerente se necessário"',r=>{r.personalInfo.jobTitle='Gerente se necessário';},base(),memory);
}
for(const verb of ['Mude','Troque','Altere','Atualize'])for(const joining of [' e ','; ',', e '])for(const copy of ['copie o telefone para o WhatsApp','use o mesmo telefone no WhatsApp','coloque o mesmo telefone no WhatsApp']){
 const out=await check(`${verb} meu telefone para 31987654321${joining}${copy}`,r=>{r.personalInfo.phone='31987654321';r.personalInfo.whatsappPhone='31987654321';});
 assert.equal(out.execution.receipts.length,1,'Source and copy must be one atomic group');assert.deepEqual(out.result.dialogue?.lastTargets,['phone','whatsappPhone']);
}
await check('Mude meu WhatsApp para 31987654321 e copie o WhatsApp para o telefone',r=>{r.personalInfo.phone='31987654321';r.personalInfo.whatsappPhone='31987654321';});
await check('Copie o telefone para o WhatsApp e mude meu telefone para 31987654321',r=>{r.personalInfo.whatsappPhone='11911112222';r.personalInfo.phone='31987654321';});
await check('Mude meu telefone para 31987654321 e copie o telefone para o WhatsApp e copie o WhatsApp para o telefone',r=>{r.personalInfo.phone='31987654321';r.personalInfo.whatsappPhone='31987654321';});
const empty=base();empty.personalInfo.phone='';await check('Meu telefone é 31987654321 e use o mesmo telefone no WhatsApp',r=>{r.personalInfo.phone='31987654321';r.personalInfo.whatsappPhone='31987654321';},empty);
for(const value of ['123','inválido','','31987654321 e 21987654321'])await check(`Mude meu telefone para ${value} e copie o telefone para o WhatsApp`,()=>{});
await check('Não mude meu telefone para 31987654321 e não copie o telefone para o WhatsApp',()=>{});
for(const first of ['telefone','celular','fone'])for(const second of ['WhatsApp','zap','número do meu WhatsApp'])for(const verb of ['Mude','Troque','Atualize'])await check(`${verb} o ${first} e o ${second} para 31987654321`,r=>{r.personalInfo.phone='31987654321';r.personalInfo.whatsappPhone='31987654321';});
await check('Mude o telefone e o WhatsApp para inválido',()=>{});
await check('Mude o telefone e o WhatsApp para 31987654321 e copie o WhatsApp para o telefone',r=>{r.personalInfo.phone='31987654321';r.personalInfo.whatsappPhone='31987654321';});
await check('Mude meu telefone para 31987654321 e meu WhatsApp é 31999998888',r=>{r.personalInfo.phone='31987654321';r.personalInfo.whatsappPhone='31999998888';});
const before=base(),out=await run('Mude meu telefone para 31987654321 e copie o telefone para o WhatsApp',before),journal=new ResumeJournal('test');journal.record('copy',out.execution.receipts,{},{});
const unclearCorrection=await run('Não, não é Ana',base(),dialogue());await check('Beatriz',r=>{r.personalInfo.name='Beatriz';},base(),unclearCorrection.result.dialogue);
assert.deepEqual(journal.undo(out.execution.resume,'copy').resume,before);count++;
const updated=await run('Mude meu telefone para 31987654321 e copie o telefone para o WhatsApp',before),j=new ResumeJournal('test');j.record('copy',updated.execution.receipts,{},{});const manual=structuredClone(updated.execution.resume);manual.personalInfo.whatsappPhone='31999998888';j.track(updated.execution.resume,manual,'manual');const conflicted=j.undo(manual,'copy');assert.deepEqual(conflicted.resume,manual);assert.equal(conflicted.restored.length,0);assert(conflicted.conflicts.length);count++;
for(const verb of ['Remova','Retire','Tire','Apague','Exclua'])for(const separator of [' e ', ', ', '; ']){
 await check(`${verb} as habilidades Excel${separator}Word`,r=>{r.skills=r.skills.filter(s=>s!=='Excel'&&s!=='Word');});
 await check(`${verb} os cursos Excel${separator}Word`,r=>{r.courses=[r.courses[2]];});
 await check(`${verb} os idiomas inglês${separator}espanhol`,r=>{r.languages=[];});
}
await check('Tire Excel e Word das minhas competências',r=>{r.skills=r.skills.filter(s=>s!=='Excel'&&s!=='Word');});
await check('Remova a habilidade Organização e planejamento',r=>{r.skills=r.skills.filter(s=>s!=='Organização e planejamento');});
await check('Remova as habilidades "Organização e planejamento" e Excel',r=>{r.skills=['Word','Power BI'];});
await check('Remova os cursos "Gestão e liderança" e Excel',r=>{r.courses=[r.courses[1]];});
await check('Mantenha apenas os cursos "Gestão e liderança" e Excel',r=>{r.courses=[r.courses[0],r.courses[2]];});
await check('Remova minhas habilidades menos Excel e Word',r=>{r.skills=['Excel','Word'];});
for(const message of ['Remova os cursos Excel e inexistente','Remova as habilidades Excel e inexistente','Remova os idiomas inglês e inexistente','Remova as habilidades "Organização e planejamento e Excel','Apague todos os cursos menos "Gestão e liderança e Excel','Remova as habilidades "Excel','Apague todos os cursos menos "Excel'])await check(message,()=>{});
for(const collection of ['courses','languages'] as const){const repeated=base();repeated[collection].push({...repeated[collection][0],id:'duplicate'} as any);await check(collection==='courses'?'Remova os cursos Excel e Word':'Remova os idiomas inglês e espanhol',()=>{},repeated);}
const many=base();many.skills=Array.from({length:30},(_,i)=>`Habilidade ${i+1}`);await check(`Remova as habilidades ${many.skills.slice(0,20).join(', ')}`,r=>{r.skills=r.skills.slice(20);},many);
for(const message of ['Meu nome é Ana Silva e estou com 24 anos','Estou com 24 anos e sou solteiro','Coloque a idade 24 e sou solteiro'])await check(message,r=>{r.personalInfo.age='24';if(!message.startsWith('Meu nome'))r.personalInfo.maritalStatus='Solteiro(a)';});
for(const value of ['Mude','Troque','Use','Salve','Deixe'])await check(`Meu endereço é Avenida ${value} e Troque, 10`,r=>{r.personalInfo.address=`Avenida ${value} e Troque, 10`;});
await check('Mude a cor para azul e o modelo para clássico',r=>{r.style.color='#0078e8';r.style.template='template-classic';});
await check('Troque meu nome de Ana Silva para Marcos Santos',r=>{r.personalInfo.name='Marcos Santos';});
await check('Troque meu nome de Joana para Marcos Santos',()=>{});
for(const prefix of ['Obrigado,','Oi tudo bem,','Sim,','Muito obrigada,','Bom dia, Vel!'])await check(`${prefix} mude minha idade para 24`,r=>{r.personalInfo.age='24';});
for(const message of ['Tenho 24 anos?','Estou com 24 anos e sou solteiro?','Sou casado e tenho 24 anos?','Não remova os cursos Excel e Word','Não mude inglês e espanhol para intermediário'])await check(message,()=>{});
for(const verb of ['Mude','Troque','Altere','Atualize'])for(const [level,expected]of [['básico','Básico'],['intermediário','Intermediário'],['avançado','Avançado'],['fluente','Fluente']] as const)await check(`${verb} inglês e espanhol para ${level}`,r=>{for(const language of r.languages)language.proficiency=expected;});
const missing=base();missing.languages=[missing.languages[0]];await check('Mude inglês e espanhol para intermediário',()=>{},missing);
console.log(`PASS ${count} coordination cases: exact resumes, scoped corrections, atomic contact copies/removals, quoted references, questions, levels and undo conflicts`);
