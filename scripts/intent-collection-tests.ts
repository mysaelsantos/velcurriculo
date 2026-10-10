import assert from 'node:assert/strict';
import {interpret,interpretVelSegment,splitVelMessage,VEL_CATALOG_VERSION} from '../packages/intent-engine/src/vel';
import {executeVelGroups} from '../packages/intent-engine/src/execution';
import {emptyResume,periodFromExperience} from '../features/vel/velModel';
import {executionFlow,undoExecutionResume} from '../features/vel/velEditExecution';
import {resolveVelChatIntent,velReplyAfterExecution} from '../shared/velChatIntents';
import {sanitizeVelEdits} from '../shared/velChatEdits';
const base=()=>({...emptyResume(),personalInfo:{...emptyResume().personalInfo,name:'Ana Silva',age:'30'},courses:Array.from({length:20},(_,i)=>({id:`c${i}`,name:i===0?'Excel':`Curso ${i}`,institution:'Escola São José',completionDate:'2024'})),languages:[{id:'l1',language:'Inglês',proficiency:'Fluente' as const}],skills:['Excel','Atendimento'],education:[{id:'d1',degree:'Ensino médio',institution:'Escola São José',startDate:'2020',endDate:'2022'}],experiences:[{id:'e1',company:'Mercado Sol',jobTitle:'Caixa',description:'Vendas',location:'',startDate:'Jan 2022',endDate:'Atual'}]});
const cases:Record<string,string[]>={
 courses:['Apague todos os cursos complementares','Apague todos os meus cursos complementares.','Por favor, exclua todos os cursos do meu currículo.','Remova os cursos complementares','Limpe a lista de cursos','Quero apagar todos os cursos','Tire todas as certificações','Apaga meus cursos'],
 languages:['Remova todos os idiomas','Apague minhas línguas estrangeiras','Limpe a lista de idiomas'],
 skills:['Exclua todas as habilidades','Apague minhas competências','Limpe todas as minhas aptidões'],
 education:['Apague todas as formações acadêmicas','Remova toda a formação acadêmica','Limpe a lista de formações'],
 experiences:['Remova todas as experiências profissionais','Limpe o histórico profissional','Apague minhas experiências'],
};
let assertions=0;
for(const [collection,messages]of Object.entries(cases))for(const message of messages){
 const before=base(),intent=interpretVelSegment(message,before);
 assert.equal(intent.kind,'edit',message);assert.deepEqual(intent.operations,[{op:'collection_clear',collection}],message);
 const result=executeVelGroups(before,[intent.operations]);assert.deepEqual(result.rejected,[]);assert.equal((result.resume as any)[collection].length,0);
 for(const key of ['courses','languages','skills','education','experiences','personalInfo','style','summary'])if(key!==collection)assert.deepEqual((result.resume as any)[key],(before as any)[key],`${message}: ${key}`);
 assert.deepEqual(undoExecutionResume(result.resume,before,result.resume).resume,before);
 assert.equal(resolveVelChatIntent(message,before)?.kind,'edits',message);assert.equal(before.courses.length,20);
 const noop=executeVelGroups(result.resume,[intent.operations]);assert.deepEqual(noop.changed,[]);assert.deepEqual(noop.rejected,[]);
 assertions++;
}
for(const message of ['Não apague todos os cursos complementares','Não limpe meus idiomas','Não tire minhas habilidades','Nunca apague meus cursos','Como apagar todos os cursos?','Devo excluir todas as formações?','Se eu apagar todos os cursos, fica melhor?','Apague apenas os cursos antigos','Apague todos os cursos de Excel','Remova todas as experiências da empresa Mercado Sol','Apague todos os cursos e mantenha Excel','Apague todos','Meu irmão quer apagar todos os cursos']){
 assert.equal(interpretVelSegment(message,base()).operations.length,0,message);assertions++;
}
for(const message of ['Apague todos os cursos exceto Excel','Apague todos os cursos menos Excel']){const result=executeVelGroups(base(),[interpretVelSegment(message,base()).operations]);assert.deepEqual(result.resume.courses.map(x=>x.id),['c0']);assert.deepEqual(result.resume.personalInfo,base().personalInfo);assertions++;}
const before=base();
assert.deepEqual(interpretVelSegment('Apague o curso Excel',before).operations,[{op:'remove',collection:'courses',id:'c0'}]);
assert.equal(executeVelGroups(before,[interpretVelSegment('Apague o curso Excel',before).operations]).resume.courses.length,19);
before.courses.push({...before.courses[0],id:'duplicate'});assert.equal(interpretVelSegment('Apague o curso Excel',before).operations.length,0);
const bulk=interpretVelSegment('Apague todos os cursos, idiomas e habilidades',base());assert.equal(bulk.operations.length,3);
const cleared=executeVelGroups(base(),[bulk.operations]);assert.equal(cleared.resume.courses.length+cleared.resume.languages.length+cleared.resume.skills.length,0);assert.deepEqual(cleared.resume.education,base().education);
assert.equal(splitVelMessage('Remova todos os idiomas e apague todos os cursos complementares').length,2);
const multi=await interpret({domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,message:'Remova todos os idiomas e apague todos os cursos complementares',context:base()});
assert(multi.segments.every(s=>s.kind==='edit'));assert.equal(executeVelGroups(base(),multi.segments.map(s=>s.operations)).resume.courses.length,0);
const negated=await interpret({domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,message:'Remova todos os idiomas e não apague meus cursos',context:base()});
const partial=executeVelGroups(base(),negated.segments.filter(s=>s.kind==='edit').map(s=>s.operations));assert.equal(partial.resume.languages.length,0);assert.equal(partial.resume.courses.length,20);
assert.deepEqual(sanitizeVelEdits([{op:'collection_clear',collection:'personalInfo'},{op:'collection_clear',collection:'__proto__'},{op:'collection_clear',collection:'qrLinks'}]),[]);
const r=base(),after=executeVelGroups(r,[[{op:'collection_clear',collection:'courses'}]]).resume;
const manual={...after,courses:[{id:'manual',name:'Novo curso',institution:'',completionDate:''}],personalInfo:{...after.personalInfo,age:'31'}};
const undo=undoExecutionResume(manual,r,after);assert.equal(undo.resume.courses.length,21);assert(undo.resume.courses.some(c=>c.id==='manual'));assert.equal(undo.resume.personalInfo.age,'31');assert(undo.resume.courses.some(c=>c.id==='c19'));
const skillsAfter=executeVelGroups(r,[[{op:'collection_clear',collection:'skills'}]]).resume;
const skillsUndo=undoExecutionResume({...skillsAfter,skills:['Organização']},r,skillsAfter).resume;assert(skillsUndo.skills.includes('Excel'));assert(skillsUndo.skills.includes('Organização'));
const flow={done:['name','role','bin','exp','period','courses','edu','langs','skills'] as any,expIdx:0,eduIdx:0,bin:'yes' as const,period:periodFromExperience(r.experiences[0])};
const noExperience=executeVelGroups(r,[[{op:'collection_clear',collection:'experiences'}]]);
const next=executionFlow(flow,r,noExperience.resume,noExperience.changed);assert.equal(next.bin,'no');assert.equal(next.expIdx,0);assert(next.done.includes('courses'));assert(!next.done.includes('exp'));
assert.match(velReplyAfterExecution('','Apague todos os cursos complementares',[{op:'collection_clear',collection:'courses'}],['cursos'],null),/Removi todos os cursos/);
console.log(`PASS collections: ${assertions} positive/negative phrases; 20-item atomic deletion; single/duplicate targets; multi-target and negated segments; no-op; IDs and unrelated data preserved; three-way undo; flow; honest reply`);
