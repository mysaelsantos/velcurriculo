import assert from 'node:assert/strict';
import {emptyResume} from '../features/vel/velModel.js';
import {interpret,VEL_CATALOG_VERSION,velColors} from '../packages/intent-engine/src/vel.js';
import {executeVelGroups} from '../packages/intent-engine/src/execution.js';
import {resolveVelChatIntent} from '../shared/velChatIntents.js';
import type {ResumeData} from '../types.js';
import type {DialogueContext,SemanticBank} from '../packages/intent-engine/src/index.js';
import type {VelEdit} from '../shared/velChatEdits.js';
const base=():ResumeData=>{const r=emptyResume();r.personalInfo.name='Ana Silva';r.personalInfo.age='30';r.personalInfo.maritalStatus='Casado(a)';r.personalInfo.phone='11987654321';r.style.template='template-minimalist';r.style.color='#065f46';return r;};
let count=0;
const request=(message:string,dialogue?:DialogueContext<VelEdit>,intake?:'name'|'jobTitle')=>({message,context:base(),dialogue,intake,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,requestedAt:1000});
async function changed(message:string,change:(r:ResumeData)=>void,dialogue?:DialogueContext<VelEdit>,shortcut=true){
 const context=base(),expected=structuredClone(context);change(expected);
 const result=await interpret(request(message,dialogue));
 assert(result.segments.some(s=>s.kind==='edit'),JSON.stringify({message,result}));
 assert(!result.segments.some(s=>s.kind==='open'||s.kind==='clarify'),JSON.stringify({message,result}));
 const applied=executeVelGroups(context,(result.groups||[]).map(g=>g.operations));
 assert.deepEqual(applied.rejected,[],message);assert.deepEqual(applied.resume,expected,message);
 if(shortcut){const local=resolveVelChatIntent(message,context);assert.equal(local?.kind,'edits',message);}
 count++;return result;
}
await changed('Troca o template para a Moderna.',r=>{r.style.template='template-modern';});
await changed('Adicione idade, 23 anos.',r=>{r.personalInfo.age='23';});
for(const verb of ['Troca','Troque','Muda','Mude','Altere','Coloque','Use','Deixe'])
 for(const field of ['template','modelo','layout','visual'])
  for(const [value,template]of [['moderna','template-modern'],['clássica','template-classic']] as const)
   for(const delimiter of [' para a ', ', ', ': ', ' — '])
    await changed(`${verb} o ${field}${delimiter}${value}.`,r=>{r.style.template=template;});
for(const verb of ['Adicione','Adiciona','Inclua','Coloque','Preencha','Mude'])
 for(const field of ['idade','a idade','minha idade','idade do currículo'])
  for(const delimiter of [', ', ',', ': ', ' = ', ' - '])
   for(const value of ['23 anos','vinte e três anos','23 anos de idade'])
    await changed(`${verb} ${field}${delimiter}${value}.`,r=>{r.personalInfo.age='23';});
for(const message of ['Minha idade, vinte e três anos','Idade: 23 anos de idade','Tenho 23 anos de idade','Eu tenho vinte e três anos de idade','Adicione a idade de 23 anos','Coloque minha idade com vinte e três anos','Minha idade é de 23 anos','Coloque 23 anos na idade','Preencha vinte e três anos no campo idade','Por favor, adicione idade, 23 anos.'])
 await changed(message,r=>{r.personalInfo.age='23';});
for(const [field,value,change]of [
 ['nome','Marcos Santos',(r:ResumeData)=>{r.personalInfo.name='Marcos Santos';}],
 ['nome completo','Ana, Maria e Silva',(r:ResumeData)=>{r.personalInfo.name='Ana, Maria e Silva';}],
 ['cargo','Assistente, setor de vendas',(r:ResumeData)=>{r.personalInfo.jobTitle='Assistente, setor de vendas';}],
 ['endereço','Rua João e Maria, 10',(r:ResumeData)=>{r.personalInfo.address='Rua João e Maria, 10';}],
 ['resumo','Organização, atendimento e vendas',(r:ResumeData)=>{r.summary='Organização, atendimento e vendas';}],
 ['estado civil','solteira',(r:ResumeData)=>{r.personalInfo.maritalStatus='Solteiro(a)';}],
 ['CNH','AB',(r:ResumeData)=>{r.personalInfo.cnh='A+B';}],
 ['telefone','(31) 98765-4321',(r:ResumeData)=>{r.personalInfo.phone='(31) 98765-4321';}],
 ['WhatsApp','31987654321',(r:ResumeData)=>{r.personalInfo.whatsappPhone='31987654321';}],
 ['email','ana@example.com',(r:ResumeData)=>{r.personalInfo.email='ana@example.com';}],
 ['LinkedIn','https://linkedin.com/in/ana',(r:ResumeData)=>{r.personalInfo.linkedin='https://linkedin.com/in/ana';}],
] as const)
 for(const delimiter of [', ', ': ', ' — '])await changed(`Atualize ${field}${delimiter}${value}`,change);
await changed('Mude a cor, azul',r=>{r.style.color=velColors.azul;});
await changed('Adicione endereço, Rua do meu irmão, 10',r=>{r.personalInfo.address='Rua do meu irmão, 10';});
await changed('Atualize o nome, "Ana, Mude e Troque"',r=>{r.personalInfo.name='Ana, Mude e Troque';});
await changed('Troque o modelo de clássica para moderna',r=>{r.style.template='template-modern';});
for(const message of ['Adicione idade, 23 anos e estado civil, solteira','Idade: 23 anos; estado civil: solteira','Adicione idade, 23 anos, e mude o estado civil, solteira'])
 await changed(message,r=>{r.personalInfo.age='23';r.personalInfo.maritalStatus='Solteiro(a)';},undefined,false);
await changed('Mude o template, moderna e a cor, azul',r=>{r.style.template='template-modern';r.style.color=velColors.azul;},undefined,false);
const pending:DialogueContext<VelEdit>={session:'test',revision:0,touchedAt:900,pending:{message:'Preencha idade',target:'age',slot:'value',operations:[]}};
await changed('Adicione idade, 23 anos.',r=>{r.personalInfo.age='23';},pending);
await changed('Troca o template para a Moderna.',r=>{r.style.template='template-modern';},pending);
const styleDialogue:DialogueContext<VelEdit>={session:'test',revision:0,touchedAt:900,lastTargets:['style.template']};
await changed('Não, é a clássica.',r=>{r.style.template='template-classic';},styleDialogue,false);
const bank:SemanticBank={version:VEL_CATALOG_VERSION,model:'fixture',queryVersion:4,dimension:1,entries:[{id:'name',vectors:[[1]],negatives:[],threshold:0,margin:0}]};
for(const message of [
 ...['100','1990','13','-23','23,5','23.5','vinte e cem','23 ou 24','23 anos de experiência','23 anos de trabalho',''].map(value=>`Adicione idade, ${value}`),
 'Não adicione idade, 23 anos','Adicione idade, 23 anos se você achar melhor','Minha irmã tem 23 anos de idade','23 anos de idade é bom?',
 'Não troque o template para a moderna','Troque o template para moderna se necessário','Troque a cor para moderna','Troque o modelo para azul','Troque o modelo para moderna ou clássica','Troque o modelo para moderníssima',
 'Adicione nome do meu irmão, Marcos Santos','Adicione nome, Gleice com Y e S','Adicione idade do meu irmão, 23 anos',
]){
 const result=await interpret(request(message,undefined,'name'),{bank,embed:async()=>[[1]]});
 assert(!result.segments.some(s=>s.operations.length),JSON.stringify({message,result}));
 assert.deepEqual(executeVelGroups(base(),(result.groups||[]).map(g=>g.operations)).resume,base(),message);count++;
}
console.log(`PASS ${count} spoken value cases: exact resumes, feminine templates, field punctuation, age grammar, literal preservation and critical negatives`);
