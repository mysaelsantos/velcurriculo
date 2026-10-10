import assert from 'node:assert/strict';
import { emptyResume } from '../features/vel/velModel.js';
import { interpret, VEL_CATALOG_VERSION } from '../packages/intent-engine/src/vel.js';
import { executeVelGroups, validateResumeImport, validateResumeRestoration, resumeImportDateWarnings } from '../packages/intent-engine/src/execution.js';
import { ResumeJournal } from '../packages/intent-engine/src/journal.js';
import { inferVelOpen } from '../server/ai/velChat.js';

let count = 0;
for (const message of [
  'Eu quis dizer para remover a habilidade Photoshop.',
  'Remova a habilidade Photoshop', 'Remover a competência Photoshop',
  'Tire Photoshop das competências', 'Apague Photoshop do campo habilidades e competências',
  'Exclua a aptidão Photoshop', 'Por favor, retire a habilidade Photoshop',
]) {
  const before = { ...emptyResume(), skills: ['Photoshop', 'Comunicação e liderança'] };
  const result = await interpret({ message, context: before, domain: 'vel.resume', catalogVersion: VEL_CATALOG_VERSION });
  const execution = executeVelGroups(before, result.segments.filter(s => s.kind === 'edit').map(s => s.operations));
  assert.deepEqual(execution.resume, { ...before, skills: ['Comunicação e liderança'] }, message);
  count++;
}
for (const message of [
  'Troque o status de solteira para casada.', 'Altere meu estado civil de solteiro para casado',
  'Mude de solteira para casada', 'Atualize meu status civil para casada',
]) {
  const before = emptyResume(); before.personalInfo.maritalStatus = 'Solteiro(a)';
  const result = await interpret({ message, context: before, domain: 'vel.resume', catalogVersion: VEL_CATALOG_VERSION });
  const execution = executeVelGroups(before, result.segments.filter(s => s.kind === 'edit').map(s => s.operations));
  assert.deepEqual(execution.resume, { ...before, personalInfo: { ...before.personalInfo, maritalStatus: 'Casado(a)' } }, message);
  count++;
}
assert.equal(inferVelOpen({reply:'Quer remover essa habilidade?',edits:[],suggestions:[],open:null}).open?.step,'skills');
for(const reply of ['Quer remover essa competência?','Qual habilidade deseja usar?','Você quer incluir essa aptidão?'])assert.equal(inferVelOpen({reply,edits:[],suggestions:[],open:null}).open?.step,'skills');
for(const reply of ['Precisa de mais informação?','O que acha desses recursos?','Gostou da qualidade?','Quer saber mais sobre felicidade?'])assert.equal(inferVelOpen({reply,edits:[],suggestions:[],open:null}).open,null,reply);
for(const intro of ['', 'Eu quis dizer para ', 'Na verdade, ', 'Por favor, eu quis dizer para ', 'Você poderia '])for(const verb of ['Remova','Remover','Retire','Retirar','Tire','Tirar','Apague','Apagar','Exclua','Excluir'])for(const label of ['habilidade','competência','aptidão']){
  const before={...emptyResume(),skills:['Photoshop','Comunicação e liderança']},message=`${intro}${verb} a ${label} Photoshop`;
  const result=await interpret({message,context:before,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});
  const execution=executeVelGroups(before,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations));
  assert.deepEqual(execution.resume,{...before,skills:['Comunicação e liderança']},message);count++;
}
for(const [value,expected] of [['casada','Casado(a)'],['solteiro','Solteiro(a)'],['divorciada','Divorciado(a)'],['viúva','Viúvo(a)']])for(const verb of ['Mude','Troque','Altere','Atualize'])for(const intro of ['', 'Por favor, ', 'Eu quis dizer para ']){
  const before=emptyResume(),message=`${intro}${verb} o status de solteira para ${value}`;
  const result=await interpret({message,context:before,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});
  const execution=executeVelGroups(before,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations));
  assert.deepEqual(execution.resume,{...before,personalInfo:{...before.personalInfo,maritalStatus:expected}},message);count++;
}
for(const message of ['Não remova a habilidade Photoshop','Eu quis dizer para não remover a habilidade Photoshop','Troque o status de solteira para casada se você achar melhor','Minha irmã mudou de solteira para casada','Remova a habilidade Excel','Remova a habilidade Photoshop, Excel','Emovabilidade Photoshop.']){
  const before={...emptyResume(),skills:['Photoshop','Comunicação e liderança']};
  const result=await interpret({message,context:before,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});
  assert.deepEqual(executeVelGroups(before,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume,before,message);count++;
  if(message.startsWith('Emovabilidade')){assert.equal(result.segments[0].target,'skills');assert.equal(result.segments[0].choices?.[0].message,'Remova a habilidade Photoshop');}
}
{
  const before={...emptyResume(),skills:['Photoshop','Comunicação e liderança']};
  const message='Eu quis dizer para remover a habilidade Photoshop e troque o status de solteira para casada';
  const result=await interpret({message,context:before,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});
  assert.deepEqual(executeVelGroups(before,result.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume,{...before,skills:['Comunicação e liderança'],personalInfo:{...before.personalInfo,maritalStatus:'Casado(a)'}});count++;
  const literal='Remova a habilidade Comunicação e liderança';
  const interpreted=await interpret({message:literal,context:before,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});
  assert.deepEqual(executeVelGroups(before,interpreted.segments.filter(s=>s.kind==='edit').map(s=>s.operations)).resume,{...before,skills:['Photoshop']});count++;
}
for(const endDate of ['2022','Segundo semestre de 2024','13/2024']){
  const imported={...emptyResume(),experiences:[{id:'e1',company:'Empresa',jobTitle:'Caixa',location:'',description:'Atendimento',startDate:'2024',endDate}]};
  assert.equal(validateResumeImport(imported),null);assert.equal(resumeImportDateWarnings(imported).length,1);assert(validateResumeRestoration(imported));
  const result=executeVelGroups(imported,[[{op:'experience_update',id:'e1',changes:{company:'Nova empresa'}}]]);
  assert.equal(result.rejected.length,0);assert.deepEqual(result.resume.experiences[0],{...imported.experiences[0],company:'Nova empresa'});
  const journal=new ResumeJournal('import-session');journal.record('rename',result.receipts,null,null);
  const undone=journal.undo(result.resume,'rename');assert.deepEqual(undone.resume,imported);assert.deepEqual(undone.conflicts,[]);
  const changedDates=executeVelGroups(imported,[[{op:'experience_update',id:'e1',changes:{startDate:'2020'}}]]);
  if(endDate==='2022'){
    assert.equal(changedDates.rejected.length,0);const datesJournal=new ResumeJournal('dates');datesJournal.record('fix',changedDates.receipts,null,null);
    assert(datesJournal.undo(changedDates.resume,'fix').conflicts.length,'Undo must not reintroduce inverted dates');
  } else assert(changedDates.rejected.length,'Editing a date still requires valid dates');
  count++;
}
console.log(`PASS ${count} reported variants, negation, exact names, mixed edits, preserved import dates and safe undo`);
