import assert from 'node:assert/strict';
import { assessResumeOwnership } from '../shared/resumeOwnership.js';
import type { ResumeData } from '../types.js';
import { emptyResume } from '../features/vel/velModel.js';
const empty=emptyResume();
const base:ResumeData = { ...empty,personalInfo: {...empty.personalInfo,name:'João Pedro da Silva',email:'joao@example.invalid',phone:'(37) 99999-1234'}, experiences:[{id:'1',company:'Loja Central',jobTitle:'Atendente',location:'',startDate:'',endDate:'',description:''}], education:[{id:'2',institution:'Escola Municipal',degree:'Ensino médio',startDate:'',endDate:''}] };
const change = (p: object, extra: object = {}) => ({...base,...extra,personalInfo:{...base.personalInfo,...p}} as ResumeData);
for (const [label, resume] of [
  ['accents and spacing',change({name:'  JOAO   PEDRO SILVA '})],
  ['minor typo',change({name:'Joao Pedro Silve'})],
  ['middle name omitted',change({name:'João Silva'})],
  ['marriage surname',change({name:'João Pedro Oliveira'})],
  ['abbreviation',change({name:'J. Pedro Silva'})],
  ['reordered name',change({name:'Silva João Pedro'})],
  ['contact changes',change({email:'novo@example.invalid',phone:'11912345678'})],
  ['entirely new career',change({}, {experiences:[{company:'Outra empresa',role:'Engenheiro'}],education:[],summary:'Novo resumo',skills:['Excel'],style:{template:'template-classic'}})],
  ['social name continuity',change({name:'Júlia Silva'})],
] as const) assert.equal(assessResumeOwnership(base,resume).decision,'same_person',label);
for (const [label, resume] of [
  ['other name, reused buyer email',change({name:'Maria Costa'})],
  ['other first name and surname',change({name:'Carlos Souza',email:'carlos@example.invalid'})],
  ['same first name, different contact and career',change({name:'João Oliveira',email:'outro@example.invalid',phone:'11912345678'}, {experiences:[{company:'Construtora Sul'}],education:[]})],
] as const) assert.equal(assessResumeOwnership(base,resume).decision,'different_person',label);
assert.equal(assessResumeOwnership(base,change({name:''})).decision,'uncertain');
// Gradual substitutions cannot move the anchor to a different person.
const intermediate = change({name:'João Oliveira'});
assert.equal(assessResumeOwnership(base,intermediate).decision,'same_person');
assert.equal(assessResumeOwnership(base,change({name:'Carlos Oliveira'})).decision,'different_person');
console.log('PASS résumé ownership: ordinary edits, name corrections, surname changes, career changes, unrelated people and immutable baseline');
