import assert from 'node:assert/strict';
import { interpret, interpretVelSegment, splitVelMessage, resolveDescriptionTarget, VEL_CATALOG_VERSION, velCatalog, velEditableFields } from '../packages/intent-engine/src/vel.js';
import { executeVelGroups } from '../packages/intent-engine/src/execution.js';
import { rank } from '../packages/intent-engine/src/index.js';
import { readAssignment, semanticQuery, blockedSemanticMessage } from '../packages/intent-engine/src/semantic.js';
import { canUseSemanticModel } from '../packages/intent-engine/src/modelPolicy.js';
import { sanitizeVelEdits } from '../shared/velChatEdits.js';
import { executionFlow, restoreExecutionFlow, undoExecutionResume } from '../features/vel/velEditExecution.js';
import { emptyResume, periodFromExperience } from '../features/vel/velModel.js';
import type { ResumeData } from '../types.js';
const base=():ResumeData=>({...emptyResume(),personalInfo:{...emptyResume().personalInfo,name:'Ana Silva',age:'30'},languages:[{id:'l1',language:'Inglês',proficiency:'Fluente'}],experiences:[{id:'e1',company:'Empresa A',jobTitle:'Vendedora',description:'',location:'',startDate:'Jan 2020',endDate:'Dez 2021'},{id:'e2',company:'Empresa B',jobTitle:'Caixa',description:'',location:'',startDate:'Jan 2022',endDate:'Atual'}]});
let checks=0;
const check=(name:string,run:()=>void)=>{run();checks++;console.log('PASS',name);};
check('idade completa e extenso, sem truncamento',()=>{
 for(const text of ['Coloque a idade como 23 anos.','tenho vinte e três anos','Atualize minha idade para vinte e três','Minha idade é 23']) {
  assert.deepEqual(interpretVelSegment(text,base()).operations,[{op:'set',field:'age',value:'23'}]);
 }
 for(let n=14;n<=99;n++) assert.equal(interpretVelSegment(`Tenho ${n} anos`,base()).operations[0]?.op,'set');
 for(const value of ['100','1990','abc','idade 23','-23','23.5','13','0',null,{},'anos']) assert.deepEqual(sanitizeVelEdits([{op:'set',field:'age',value}]),[],String(value));
 assert.deepEqual(sanitizeVelEdits([{op:'set',field:'age',value:'32 anos'}]),[{op:'set',field:'age',value:'32'}]);
});
check('negação, terceiros, duração e perguntas não editam',()=>{
 for(const text of ['Meu irmão tem 23 anos','Trabalhei 23 anos','23 é uma boa idade?','Não altere minha idade','Não mude a cor para verde','Se eu adicionar espanhol, fica melhor?','Tenho 23 anos de experiência','Qual cor combina comigo?']) assert.equal(interpretVelSegment(text,base()).operations.length,0,text);
 assert.deepEqual(interpretVelSegment('Não tenho CNH',base()).operations,[{op:'set',field:'cnh',value:'Não possuo'}]);
 for(const value of ['A','B','C','D','E','A e B']) assert.equal(interpretVelSegment(`Tenho CNH categoria ${value}`,base()).operations.length,1,value);
});
check('valores originais e conjunções preservados',()=>{
 assert.equal((interpretVelSegment('Meu nome é João e Maria Santos',base()).operations[0] as any).value,'João e Maria Santos');
 assert.equal((interpretVelSegment('Meu endereço é Rua São José e João, 25',base()).operations[0] as any).value,'Rua São José e João, 25');
 assert.equal(splitVelMessage('Meu endereço é Rua São José e João, 25').length,1);
 assert.equal(splitVelMessage('Coloque a idade como 23 anos e altere meu email para ana@example.com').length,2);
 assert.equal(splitVelMessage('Meu resumo é "Sou organizado e altere apenas quando solicitado"').length,1);
 const literal='"Sou organizado, mas não altere minha idade" e tenho iniciativa';
 assert.equal((interpretVelSegment('Meu resumo é '+literal,base()).operations[0] as any).value,literal,'A quoted negation remains literal even with unquoted text after it');
 assert.equal(splitVelMessage('Meu nome é João D\'Ávila e altere meu email para joao@example.com').length,2);
});
check('valores inválidos não apagam nem cortam campos',()=>{
 for(const text of ['Coloque idade como 100 anos','Meu email é inválido','Meu nome é '+ 'A'.repeat(71),'Meu telefone é 123','Meu LinkedIn é https://evil.example/in/ana']) assert.equal(interpretVelSegment(text,base()).operations.length,0,text);
 assert.deepEqual(interpretVelSegment('Remova minha idade',base()).operations,[{op:'set',field:'age',value:''}]);
 assert.equal(interpretVelSegment('Remova meu nome',base()).kind,'clarify');
 assert.equal(interpretVelSegment('Adicione experiência: cargo=Vendedor; empresa='+ 'A'.repeat(51),base()).kind,'clarify');
 assert.equal(interpretVelSegment('Altere a descrição da primeira experiência para '+ 'A'.repeat(1501),base()).kind,'clarify');
 const r=base();r.courses=[{id:'c1',name:'Excel',institution:'',completionDate:''}];
 const course=interpretVelSegment('Mude o curso do primeiro curso para '+ 'A'.repeat(90),r);
 assert.equal(executeVelGroups(r,[course.operations]).rejected.length,0);
 assert.equal(executeVelGroups(r,[course.operations]).resume.courses[0].name.length,90);
});
check('substituição de idiomas atômica',()=>{
 assert.equal(interpretVelSegment('Substitua inglês por espanhol',base()).kind,'clarify');
 const operations=interpretVelSegment('Substitua inglês por espanhol avançado',base()).operations;
 const result=executeVelGroups(base(),[operations]);assert.equal(result.rejected.length,0);assert.deepEqual(result.resume.languages.map(l=>l.language),['Espanhol']);
 const invalid=executeVelGroups(base(),[[{op:'language',language:'Inglês',remove:true},{op:'language',language:'Espanhol',level:'Especialista'} as any]]);
 assert.equal(invalid.rejected.length,1);assert.deepEqual(invalid.resume,base());
});
check('ativação explícita e automática de QR valida o grupo inteiro',()=>{
 const r=base();r.style.showQRCode=false;r.personalInfo.phone='11999998888';r.qrLinks=Array.from({length:4},(_,i)=>({id:'q'+i,platform:'github' as const,url:'https://github.com/test'+i}));
 for(const operations of [[{op:'style',showQRCode:true}],[{op:'set',field:'whatsappPhone',value:'11999997777'}]] as any[]){const result=executeVelGroups(r,[operations]);assert.equal(result.rejected.length,1);assert.deepEqual(result.resume,r);}
 const replacement=executeVelGroups(r,[[{op:'style',showQRCode:true},{op:'qr_link',id:'q0',platform:'github',remove:true}]]);
 assert.equal(replacement.rejected.length,0);assert.equal(replacement.resume.style.showQRCode,true);assert.equal(replacement.resume.qrLinks?.length,3);
 const unrelated=executeVelGroups({...r,style:{...r.style,showQRCode:true}},[[{op:'set',field:'age',value:'24'}]]);assert.equal(unrelated.rejected.length,0,'Do not normalize legacy overflow during an unrelated edit');
});
check('referências por posição e duplicatas',()=>{
 assert.deepEqual(interpretVelSegment('Remova a primeira experiência',base()).operations,[{op:'remove',collection:'experiences',id:'e1'}]);
 assert.equal((interpretVelSegment('Mude a empresa da última experiência para Clínica São José',base()).operations[0] as any).id,'e2');
 const duplicate=base();duplicate.experiences[1].company='Empresa A';
 assert.equal(interpretVelSegment('Remova experiência Empresa A',duplicate).kind,'clarify');
 assert.equal(resolveDescriptionTarget('Melhore a descrição da primeira experiência',base(),1),'e1');
 assert.equal(resolveDescriptionTarget('Melhore a descrição da última experiência',base(),0),'e2');
 assert.equal(resolveDescriptionTarget('Melhore a descrição da empresa Empresa A',duplicate,0),undefined);
});
check('criação estruturada de experiência e formação',()=>{
 const r=base();
 const exp=interpretVelSegment('Adicione experiência: cargo=Recepcionista; empresa=Clínica São José; local=São Paulo; início=Jan 2023; fim=Atual; descrição=Atendimento ao público',r);
 assert.equal(exp.kind,'edit');const next=executeVelGroups(r,[exp.operations]);assert.equal(next.rejected.length,0);assert.equal(next.resume.experiences.at(-1)?.company,'Clínica São José');
 const edu=interpretVelSegment('Adicione formação: grau=Ensino Médio completo; instituição=Escola São José; fim=2020',r);assert.equal(edu.kind,'edit');assert.equal(executeVelGroups(r,[edu.operations]).resume.education[0].institution,'Escola São José');
 assert.equal(interpretVelSegment('Adicione experiência: empresa=Empresa X',r).kind,'clarify');
});
check('grupos independentes e limites explícitos',()=>{
 const result=executeVelGroups(base(),[[{op:'set',field:'age',value:'23'}],[{op:'remove',collection:'experiences',id:'missing'}]]);
 assert.equal(result.resume.personalInfo.age,'23');assert.equal(result.rejected.length,1);
 const overflow=executeVelGroups(base(),[Array.from({length:13},()=>({op:'set' as const,field:'age' as const,value:'23'}))]);
 assert.equal(overflow.rejected.length,1);assert.equal(overflow.resume.personalInfo.age,'30');
});
check('datas invertidas e IDs inexistentes não produzem alteração parcial',()=>{
 const result=executeVelGroups(base(),[[{op:'set',field:'age',value:'23'},{op:'experience_update',id:'e1',changes:{startDate:'Jan 2025',endDate:'Jan 2020'}}]]);
 assert.equal(result.rejected.length,1);assert.deepEqual(result.resume,base());
});
check('índice por ID, etapas e desfazer preservam etapas resolvidas',()=>{
 const before=base(),after=executeVelGroups(before,[[{op:'remove',collection:'experiences',id:'e1'}]]).resume;
 const flow={done:['exp','period','photo'] as any,expIdx:1,eduIdx:0,bin:'yes' as const,period:periodFromExperience(before.experiences[1])};
 const next=executionFlow(flow,before,after,['experiência']);assert.equal(next.expIdx,0);assert(next.done.includes('photo'));
 const restored=restoreExecutionFlow({...next,done:[...next.done,'skills']},flow,['experiência']);assert.equal(restored.expIdx,1);assert(restored.done.includes('skills'));assert(restored.done.includes('photo'));
 assert(!('msgs' in next));
});
check('QR ausente continua ausente; último removido apaga a chave',()=>{
 assert(!Object.hasOwn(executeVelGroups(base(),[[{op:'set',field:'age',value:'23'}]]).resume,'qrLinks'));
 const r=base();r.qrLinks=[{id:'q1',platform:'github',url:'https://github.com/ana'}];
 assert(!Object.hasOwn(executeVelGroups(r,[[{op:'qr_link',platform:'github',id:'q1',remove:true}]]).resume,'qrLinks'));
});
check('desfazer restaura valores sem perder edições manuais posteriores',()=>{
 const before=base(),after=executeVelGroups(before,[[{op:'set',field:'age',value:'23'},{op:'experience_update',id:'e1',changes:{company:'Empresa Nova'}}]]).resume;
 const manual=structuredClone(after);manual.personalInfo.email='manual@example.com';manual.experiences[0].description='Descrição manual';
 const undone=undoExecutionResume(manual,before,after).resume;
 assert.equal(undone.personalInfo.age,'30');assert.equal(undone.personalInfo.email,'manual@example.com');
 assert.equal(undone.experiences[0].company,'Empresa A');assert.equal(undone.experiences[0].description,'Descrição manual');
 manual.personalInfo.age='24';assert.equal(undoExecutionResume(manual,before,after).resume.personalInfo.age,'24');
 const removed=executeVelGroups(before,[[{op:'remove',collection:'experiences',id:'e1'}]]).resume;
 const edited=structuredClone(removed);edited.experiences[0].description='Manual depois da remoção';
 const restored=undoExecutionResume(edited,before,removed).resume;
 assert.equal(restored.experiences.length,2);assert.equal(restored.experiences[0].id,'e1');assert.equal(restored.experiences[1].description,'Manual depois da remoção');
});
check('ranking não soma sinônimos e recusa dimensões erradas',()=>{
 const entry={id:'age',vectors:[[1,0],[1,0]],negatives:[[0,1]],threshold:0.8,margin:0.1};
 assert.equal(rank([1,0],{version:'v1',model:'m',dimension:2,entries:[entry]})[0].score,1);
 assert.equal(rank([1],{version:'v1',model:'m',dimension:2,entries:[entry]}).length,0);
});
check('catálogo cobre campos pessoais e coleções',()=>{for(const id of ['name','age','phone','whatsappPhone','email','address','cnh','maritalStatus','linkedin','summary','jobTitle','experiences','education','courses','languages','skills','style','photo','qr']) {const d=velCatalog.find(d=>d.id===id);assert(d?.aliases.length && d.examples.length && d.negatives.length && d.validator && d.extractor);}});
check('tags dos subcampos resolvem o campo pai e mantêm o card correto',()=>{
 for(const field of velEditableFields.filter(field=>field.id.includes('.')))for(const alias of field.aliases){
  const result=interpretVelSegment(`Meu ${alias} precisa mudar`,base());
  assert.equal(result.target,field.id.split('.')[0],alias);assert.equal(result.kind,'open',alias);
 }
});
check('template clássico, moderno e minimalista mudam somente o visual',()=>{
 const cases=[['troque o template para classico','classic'],['Troque o template para clássico.','classic'],['Meu template é clássico','classic'],['Altere o layout para moderno','modern'],['Quero mudar o template para minimalista','minimalist'],['Use o modelo clássico','classic']];
 for(const [message,template]of cases){
  const resume=base();resume.skills=['Atendimento','Design gráfico'];
  resume.style.template=template==='modern'?'template-classic':'template-modern';
  const result=interpretVelSegment(message,resume);assert.equal(result.target,'style',message);assert.equal(result.kind,'edit',message);
  assert.deepEqual(JSON.parse(JSON.stringify(result.operations)),[{op:'style',template}],message);
  const applied=executeVelGroups(resume,[result.operations]);assert.equal(applied.resume.style.template,`template-${template}`);assert.deepEqual(applied.resume.skills,resume.skills);assert.deepEqual(applied.changed,['visual']);
 }
 assert.deepEqual(JSON.parse(JSON.stringify(interpretVelSegment('Atualize a tonalidade para azul escuro',base()).operations)),[{op:'style',color:'#002e9e'}]);
 for(const message of ['Não altere o template para clássico','Qual template clássico devo usar?','Meu irmão tem um template clássico'])assert.equal(interpretVelSegment(message,base()).operations.length,0,message);
 assert.deepEqual(interpretVelSegment('Adicione template de apresentação às habilidades',base()).operations,[{op:'skills',add:['template de apresentação'],remove:[]}]);
 const same=base();same.style.template='template-classic';const unchanged=executeVelGroups(same,[interpretVelSegment('Troque o template para clássico',same).operations]);assert.deepEqual(unchanged.resume,same);assert.deepEqual(unchanged.changed,[]);
});
check('intenção não depende do valor, e acentos ficam preservados',()=>{
 assert.equal(semanticQuery('Atualize minha ocupação para Eletricista'),semanticQuery('No campo ocupação, use Técnico de enfermagem'));
 assert.equal(readAssignment('Minha ocupação agora é Técnico São José')?.value,'Técnico São José');
 for(const text of ['No campo idade, use 28','Minha idade agora é vinte e oito anos'])assert.equal((interpretVelSegment(text,base()).operations[0] as any).value,'28');
 for(const text of ['Meu filho tem 32 anos','Altere a idade do meu pai para 32','Não registre minha idade'])assert(blockedSemanticMessage(text));
});
check('modelo experimental executa em ambiente local sem alegar aprovação',()=>{
 const manifest={approved:false,experimental:true};
 assert(canUseSemanticModel(manifest,true,true,'127.0.0.1'));
 assert(canUseSemanticModel(manifest,true,true,'192.168.0.20'));
 assert(!canUseSemanticModel(manifest,true,false,'localhost'));
 assert(!canUseSemanticModel(manifest,true,true,'velcurriculo.com.br'));
 assert(canUseSemanticModel(manifest,true,true,'velcurriculo.com.br',true));
 assert(!canUseSemanticModel(manifest,false,true,'velcurriculo.com.br',true));
 assert(!canUseSemanticModel(manifest,true,false,'velcurriculo.com.br',true));
});
check('declarações brasileiras preservam valores e alcançam as operações do domínio',()=>{
 const cases=[['Minha identificação é Carolina Almeida; corrija o nome','name'],['No visual, use a cor laranja','style'],['Na lista de cursos, registre Excel intermediário','courses'],['Minha aptidão em vendas precisa entrar nas habilidades','skills'],['Minha certificação em primeiros socorros precisa entrar','courses'],['Minha língua estrangeira agora é espanhol avançado','languages'],['No lugar da fotografia, deixe sem imagem','photo']];
 for(const [message,target] of cases){const result=interpretVelSegment(message,base());assert.equal(result.target,target,message);assert.equal(result.kind,'edit',message);}
 assert.equal((interpretVelSegment(cases[0][0],base()).operations[0] as any).value,'Carolina Almeida');
 assert.equal(interpretVelSegment('Minha imagem de perfil precisa ser trocada',base()).target,'photo');
});
check('qualificadores do currículo e aliases completos não entram no valor',()=>{
 const examples=[['nome','name','Marcos Santos'],['nome completo','name','João e Maria Santos'],['cargo desejado','jobTitle','Técnico de enfermagem'],['objetivo profissional','jobTitle','Auxiliar administrativo'],['endereço','address','Rua da Paz e João, 25'],['correio eletrônico','email','marcos@example.com'],['número de telefone','phone','11987654321'],['telefone do whatsapp','whatsappPhone','21987654321'],['idade','age','24'],['estado civil','maritalStatus','Solteiro(a)'],['perfil do linkedin','linkedin','https://linkedin.com/in/marcos'],['resumo profissional','summary','Profissional com experiência em vendas.']] as const;
 for(const verb of ['Mude','Altere','Atualize'])for(const qualifier of ['', ' do currículo',' do meu currículo',' no currículo',' no meu currículo',' dos dados pessoais',' neste currículo',' nesse currículo',' que aparece no currículo',' que está no meu currículo'])for(const [alias,field,value]of examples){
  const message=`${verb} o ${alias}${qualifier} para ${field==='summary'?`"${value}"`:value}`;
  assert.deepEqual(interpretVelSegment(message,base()).operations,[{op:'set',field,value}],message);
 }
 for(const message of ['Mude o nome do arquivo para Marcos Santos','Mude o nome do documento para Marcos Santos','Mude o nome do meu irmão para Marcos Santos','Mude o nome da minha mãe para Marcos Santos'])assert.equal(interpretVelSegment(message,base()).operations.length,0,message);
 for(const value of ['Do Nascimento','Ana Para Santos','João e Maria','Do Currículo Para Santos'])assert.equal((interpretVelSegment(`Mude o nome completo para "${value}"`,base()).operations[0] as any).value,value);
 assert.equal((interpretVelSegment('Mude o nome "João Para Santos"',base()).operations[0] as any).value,'João Para Santos');
 for(const message of ['Mude o nome João Para Santos','Mude o nome de algum lugar para Marcos Santos','Mude o nome que eu mencionei para Marcos Santos'])assert.equal(interpretVelSegment(message,base()).operations.length,0,message);
 assert.deepEqual(interpretVelSegment('Mude o nome completo Marcos Santos',base()).operations,[{op:'set',field:'name',value:'Marcos Santos'}]);
 for(const name of ['Ana Silva','do currículo para Marcos Santos']){
  const before=base(),expected=base();before.personalInfo.name=name;expected.personalInfo.name='Marcos Santos';
  assert.deepEqual(executeVelGroups(before,[interpretVelSegment('Mude o nome do currículo para Marcos Santos',before).operations]).resume,expected);
 }
});
check('instruções de grafia pedem o nome literal sem gravar metadados',()=>{
 const hints=['Gleice Kelly com Gleice com Y e S','Gleice Kelly com Y e S','Gleice Kelly com as letras Y e S','Gleice Kelly com "Y" e "S"','"Gleice Kelly" com Y e S','Luiz com Z no final','Ana com dois N','Ana com 2 N','Ana com NN','José sem acento','José com acento','Gleice Kelly, se escreve com ípsilon e esse','Gleice Kelly escrito com Y e S','Gleice Kelly soletrado com Y e S'];
 for(const prefix of ['Troque o nome para ','Meu nome é ','Mude o nome '])for(const hint of hints){
  const message=prefix+hint,before=base(),result=interpretVelSegment(message,before);
  assert.equal(result.kind,'clarify',message);assert.equal(result.target,'name',message);assert.equal(result.issue,'invalid_value',message);
  assert.deepEqual(result.operations,[],message);assert.deepEqual(executeVelGroups(before,[result.operations]).resume,before,message);
 }
 for(const name of ['Ana e Maria Santos','Ana Com Carvalho','José de Sá','Yasmin Santos','Luiz Silva','Ana Y Santos'])assert.deepEqual(interpretVelSegment(`Mude o nome para ${name}`,base()).operations,[{op:'set',field:'name',value:name}],name);
 // Quotes authorize a literal value; quotes around individual letters do not.
 for(const [start,end]of [['"','"'],['“','”'],["'","'"],['‘','’']])assert.deepEqual(interpretVelSegment(`Mude o nome para ${start}Gleice Kelly com Y e S${end}`,base()).operations,[{op:'set',field:'name',value:'Gleice Kelly com Y e S'}]);
 assert.equal(interpretVelSegment('Não mude o nome para Gleice Kelly com Y e S',base()).kind,'ignore');
});
check('revisão de texto preserva instruções e escopo de geração',()=>{
 for(const article of ['', 'o ', 'meu ', 'o meu ']) for(const instruction of ['corrija erros','corrija erros de português','corrija a pontuação']) {
  const message=`Revise ${article}resumo profissional e ${instruction}.`;
  assert.deepEqual(splitVelMessage(message),[message]);
  const result=interpretVelSegment(message,base());
  assert.equal(result.kind,'generate',message);assert.equal(result.target,'summary',message);assert.deepEqual(result.operations,[]);
 }
 const mixed='Revise o meu resumo e corrija erros e coloque minha idade como 24 anos';
 assert.deepEqual(splitVelMessage(mixed),['Revise o meu resumo e corrija erros','coloque minha idade como 24 anos']);
 assert.deepEqual(splitVelMessage('Revise meu resumo e corrija minha idade para 24 anos'),['Revise meu resumo','corrija minha idade para 24 anos']);
 assert.deepEqual(splitVelMessage('Revise meu resumo e corrija erros no telefone'),['Revise meu resumo','corrija erros no telefone']);
 assert.equal(interpretVelSegment('Melhore a minha descrição da primeira experiência',base()).target,'experiences');
 for(const message of ['Não revise meu resumo','Não melhore o meu resumo','Não reescreva a minha descrição','Não quero que você revise meu resumo'])assert.equal(interpretVelSegment(message,base()).kind,'ignore',message);
 const literal='Revise o meu resumo e corrija erros';
 assert.equal((interpretVelSegment(`Meu resumo é "${literal}"`,base()).operations[0] as any).value,literal);
 assert.notEqual(interpretVelSegment('Revise meu resumo se você achar melhor',base()).kind,'generate');
 assert.equal((interpretVelSegment('Meu nome é Ana Silva, mas não revise meu resumo',base()).operations[0] as any).value,'Ana Silva');
});
const result=await interpret({message:'Coloque a idade como 23 anos e melhore meu resumo',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:base()});
assert.deepEqual(result.segments.map(s=>s.kind),['edit','generate']);checks++;
const request={message:'Ajuste minha identificação para João da Silva',domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:base()};
const bank={version:VEL_CATALOG_VERSION,model:'test-only',dimension:2,entries:[{id:'name',vectors:[[1,0]],negatives:[[0,1]],threshold:.8,margin:.1}]};
const spellingMessage='Troque o nome para Gleice Kelly com Gleice com Y e S.';
let spellingEmbeds=0;
const spelling=await interpret({...request,message:spellingMessage},{bank,embed:async()=>{spellingEmbeds++;return [[1,0]];}});
assert.equal(spellingEmbeds,0,'Semantic similarity cannot resolve unspecified spelling');
assert.deepEqual(spelling.segments[0].operations,[]);assert.equal(spelling.dialogue?.pending?.slot,'value');
for(const message of ['Gleysy Kelly','"Gleysy Kelly"']){
 const answer=await interpret({...request,message,dialogue:spelling.dialogue});
 assert.deepEqual(answer.segments[0].operations,[{op:'set',field:'name',value:'Gleysy Kelly'}]);assert.equal(answer.continued,true);assert.equal(answer.dialogue?.pending,undefined);
}
for(const message of ['com Y e S','Gleice Kelly com Y e S']){
 const answer=await interpret({...request,message,dialogue:spelling.dialogue});assert.deepEqual(answer.segments[0].operations,[]);assert.equal(answer.dialogue?.pending?.target,'name');
}
const independent=base();independent.personalInfo.age='24';
assert.deepEqual((await interpret({...request,context:independent,message:'Gleysy Kelly',dialogue:spelling.dialogue})).segments[0].operations,[{op:'set',field:'name',value:'Gleysy Kelly'}]);
const manual=base();manual.personalInfo.name='Nome manual';
assert.equal((await interpret({...request,context:manual,message:'Gleysy Kelly',dialogue:spelling.dialogue})).segments[0].issue,'stale_context');
const mixedSpelling=await interpret({...request,message:spellingMessage+' e coloque idade como 24 anos'});
assert.deepEqual(executeVelGroups(base(),mixedSpelling.segments.map(s=>s.operations)).resume,{...base(),personalInfo:{...base().personalInfo,age:'24'}});
assert.equal((await interpret({...request,message:'Gleice Kelly com Y e S',intake:'name'})).segments[0].kind,'clarify');
const cancelledSpelling=await interpret({...request,message:'Esquece',dialogue:spelling.dialogue});assert.equal(cancelledSpelling.dialogue?.pending,undefined);
assert.equal((await interpret({...request,message:'Gleysy Kelly',dialogue:cancelledSpelling.dialogue})).segments.some(s=>s.kind==='edit'),false);
assert.equal((await interpret({...request,message:'Gleysy Kelly',dialogue:spelling.dialogue,requestedAt:spelling.dialogue!.touchedAt+300001})).segments.some(s=>s.kind==='edit'),false);checks++;
assert.equal((await interpret({...request,message:'Mude o nome do arquivo para Marcos Santos'},{bank,embed:async()=>[[1,0]]})).segments[0].operations.length,0,'Ranking cannot turn a document reference into a personal name');checks++;
const ambiguousName=await interpret({...request,message:'Mude o nome do arquivo para Marcos Santos'});
assert.equal(ambiguousName.dialogue?.pending,undefined,'An unresolved reference is not a missing personal-name value');
assert.equal((await interpret({...request,message:'Sim',dialogue:ambiguousName.dialogue})).segments.some(s=>s.kind==='edit'),false);checks++;
assert.equal((await interpret(request,{bank,embed:async()=>[[1,0]]})).segments[0].operations.length,1);
assert.equal((await interpret(request,{bank,embed:async()=>{throw new Error('Simulated interrupted download / unavailable memory');}})).segments[0].operations.length,0);
const wrongFieldBank={version:VEL_CATALOG_VERSION,model:'test-only',dimension:2,entries:[{id:'skills',vectors:[[1,0]],negatives:[[0,1]],threshold:.8,margin:.1}]};
for(const message of ['Troque o template para vintage','Atualize a tonalidade para invisível']){
 const guarded=await interpret({...request,message},{bank:wrongFieldBank,embed:async()=>[[1,0]]});
 assert.equal(guarded.segments[0].target,'style',message);assert.equal(guarded.segments[0].kind,'clarify',message);assert.equal(guarded.segments[0].issue,'invalid_value',message);assert.equal(guarded.segments[0].operations.length,0,message);
}checks++;console.log('PASS subcampo explícito não vira habilidades, mesmo com ranking favorável ao campo errado');
const controller=new AbortController();controller.abort();let calls=0;
assert.equal((await interpret(request,{bank,signal:controller.signal,embed:async()=>{calls++;return [[1,0]];}})).segments[0].operations.length,0);assert.equal(calls,0);checks++;
const invalidDates=await interpret({...request,message:'Mude o início da primeira experiência para Jan 2025'});
assert.equal(invalidDates.segments[0].kind,'clarify');checks++;
await assert.rejects(()=>interpret({message:'oi',domain:'arbitrary',catalogVersion:VEL_CATALOG_VERSION,context:base()}));checks++;
console.log(`intent-engine: ${checks} cenários PASS (inclui 86 idades válidas)`);
