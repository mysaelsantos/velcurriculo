/** Full-resume evaluation of predictions; expected edits never use the extractor/compiler. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {emptyResume} from '../features/vel/velModel.js';
import {interpret,VEL_CATALOG_VERSION} from '../packages/intent-engine/src/vel.js';
import {planFromSlots} from '../packages/intent-engine/src/slotModel.js';
import {requiresLocalExtraction} from '../packages/intent-engine/src/extraction.js';
import {executeVelGroups} from '../packages/intent-engine/src/execution.js';
import type {ResumeData} from '../types.js';
import type {VelEdit} from '../shared/velChatEdits.js';
import type {DialogueContext} from '../packages/intent-engine/src/index.js';
import {extractionEvidence,assertEvidenceUnchanged,sha256} from './intent-extraction-evidence.mjs';

const dir=process.argv[2]||'artifacts/intent-engine/extraction/v2';
const input=process.argv.includes('--predictions')?process.argv[process.argv.indexOf('--predictions')+1]:`${dir}/predictions.json`;
const source=JSON.parse(fs.readFileSync(input,'utf8'));
const evidence={...extractionEvidence(),predictionsSha256:sha256(input)};
const base=():ResumeData=>({...emptyResume(),personalInfo:{...emptyResume().personalInfo,name:'Marcos Silva',jobTitle:'Assistente',address:'Rua Antiga, 10',age:'30',cnh:'B',email:'marcos@example.com',phone:'11911112222',whatsappPhone:'11933334444',maritalStatus:'Solteiro(a)',linkedin:'https://linkedin.com/in/marcos'},
  summary:'Texto anterior.',skills:['Atendimento'],languages:[{id:'l1',language:'Inglês',proficiency:'Básico'}],
  experiences:['e1','e2'].map(id=>({id,company:'Empresa '+id,jobTitle:'Caixa',location:'São Paulo',description:'Atendimento.',startDate:'Jan 1900',endDate:'Atual'})),
  education:['d1','d2'].map(id=>({id,degree:'Ensino médio',institution:'Escola '+id,startDate:'1900',endDate:'2090'})),
  courses:['c1','c2'].map(id=>({id,name:'Curso '+id,institution:'Instituição '+id,completionDate:'2000'}))});
const norm=(v:string)=>v.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
function gold(field:string,literal:string):VelEdit{
  const n=norm(literal);
  if(field.includes('.')&&!field.startsWith('style.')){
    const [parent,key]=field.split('.');
    // References in the frozen schema, independent of model output.
    const id=parent==='experiences'?['jobTitle','description'].includes(key)?'e2':'e1':parent==='education'?['degree','startDate'].includes(key)?'d2':'d1':key==='institution'?'c2':'c1';
    return {op:parent==='experiences'?'experience_update':parent==='education'?'education_update':'course_update',id,changes:{[key]:literal}} as VelEdit;
  }
  if(field==='style.color')return {op:'style',color:({azul:'#0078e8',verde:'#065f46',roxo:'#7c3aed',cinza:'#374151',vermelho:'#dc2626',laranja:'#f97316',preto:'#0f1729',rosa:'#db2777'} as Record<string,string>)[n]};
  if(field==='style.template')return {op:'style',template:n.startsWith('classic')?'classic':n.startsWith('modern')?'modern':'minimalist'};
  if(field==='skills')return {op:'skills',add:[literal],remove:[]};
  if(field==='languages')return {op:'language',language:'Inglês',level:({basico:'Básico',intermediario:'Intermediário',avancado:'Avançado',fluente:'Fluente'} as const)[n as 'basico']};
  const value=field==='age'?({'vinte e seis anos':'26','vinte e quatro anos':'24','trinta anos':'30','quarenta anos':'40'}[n]||literal.replace(/ anos?$/,''))
    :field==='maritalStatus'?n.startsWith('solteir')?'Solteiro(a)':n.startsWith('casad')?'Casado(a)':n.startsWith('divorciad')?'Divorciado(a)':'Viúvo(a)'
    :field==='cnh'?n==='a e b'?'A+B':n==='nao possuo'?'Não possuo':literal:literal;
  return {op:'set',field,value} as VelEdit;
}
function groups(ops:VelEdit[]):VelEdit[][]{
  const result:VelEdit[][]=[];
  for(const op of ops){
    if('changes'in op){
      const match=result.find(g=>g.length===1&&g[0].op===op.op&&'id'in g[0]&&g[0].id===op.id);
      if(match){const previous=match[0] as typeof op;previous.changes={...previous.changes,...op.changes};continue;}
    }result.push([op]);
  }return result;
}
const now=Date.parse('2026-10-19T15:00:00-03:00');
const observations:any[]=[];let invalidFixtures=0;
const baselineObservations:any[]=[];
const hybridObservations:any[]=[];
for(const row of source.cases){
  const ops=row.spans.map(([a,b,field]:[number,number,string])=>gold(field,[...row.text].slice(a,b).join('')));
  const before=base(),expected=executeVelGroups(before,groups(ops));
  if(expected.rejected.length){invalidFixtures++;continue;}
  const offsets=(index:number)=>[...row.text].slice(0,index).join('').length;
  const slots=row.predicted.map(([a,b,field]:[number,number,string])=>({start:offsets(a),end:offsets(b),field}));
  const plan=planFromSlots(row.text,slots);
  for(const state of ['none','pending_address','pending_summary']as const){
    const dialogue:DialogueContext<VelEdit>={session:'evaluation',revision:0,touchedAt:now,selected:{experiences:'e2',education:'d2',courses:'c2'},lastTargets:['address'],...(state==='none'?{}:{pending:{target:state==='pending_address'?'address':'summary',message:'Preencher',slot:'value' as const,operations:[]}})};
    const response=plan?await interpret({message:row.text,context:before,dialogue,requestedAt:now,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION},{extraction:plan}):null;
    const actual=response?executeVelGroups(before,(response.groups||[]).map(g=>g.operations)).resume:before;
    const changed=!isDeepStrictEqual(actual,before),exact=isDeepStrictEqual(actual,expected.resume);
    const outcome=exact?'exact':changed?'incorrect_write':'missed';
    const expectedChange=!isDeepStrictEqual(expected.resume,before);
    observations.push({text:row.text,family:row.family,state,positive:!!row.spans.length,expectedChange,proposed:!!plan,changed,outcome,rawPredicted:row.predicted,...(outcome==='incorrect_write'?{gold:ops,actual:response?.groups,segments:response?.segments}:{} )});
    if(process.argv.includes('--compare-rules')){
      const rules=await interpret({message:row.text,context:before,dialogue,requestedAt:now,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});
      const value=executeVelGroups(before,(rules.groups||[]).map(g=>g.operations)).resume;
      const same=isDeepStrictEqual(value,expected.resume),edited=!isDeepStrictEqual(value,before);
      baselineObservations.push({text:row.text,state,expectedChange,positive:!!row.spans.length,changed:edited,outcome:same?'exact':edited?'incorrect_write':'missed',...(edited&&!same?{segments:rules.segments}:{} )});
      const useModel=!!response&&requiresLocalExtraction(rules.segments);
      const combined=useModel?await interpret({message:row.text,context:before,dialogue,requestedAt:now,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION},{extraction:plan,extractionFallback:true}):rules;
      const hybrid=executeVelGroups(before,(combined.groups||[]).map(g=>g.operations)).resume,hybridSame=isDeepStrictEqual(hybrid,expected.resume),hybridEdited=!isDeepStrictEqual(hybrid,before);
      hybridObservations.push({text:row.text,state,expectedChange,positive:!!row.spans.length,changed:hybridEdited,proposed:useModel,outcome:hybridSame?'exact':hybridEdited?'incorrect_write':'missed',...(hybridEdited&&!hybridSame?{segments:useModel?response?.segments:rules.segments}:{} )});
    }
  }
}
const counts=(rows:any[])=>({total:rows.length,positive:rows.filter(r=>r.positive).length,requiringChange:rows.filter(r=>r.expectedChange).length,exact:rows.filter(r=>r.outcome==='exact').length,exactChanges:rows.filter(r=>r.expectedChange&&r.outcome==='exact').length,proposed:rows.filter(r=>r.proposed).length,applied:rows.filter(r=>r.changed).length,incorrect_write:rows.filter(r=>r.outcome==='incorrect_write').length,missed:rows.filter(r=>r.outcome==='missed').length});
const {predictionsSha256,...runtimeEvidence}=evidence;assertEvidenceUnchanged(runtimeEvidence);
const report={evidence,scope:'Stored full-message predictions and shared fallback compiler; clause-by-clause neural integration is verified by browser tests.',encoder:source.encoder,threshold:source.threshold,split:source.split||'test',syntheticOnly:true,cases:source.cases.length,invalidFixtures,counts:counts(observations),positive:counts(observations.filter(r=>r.positive)),negative:counts(observations.filter(r=>!r.positive)),errors:observations.filter(r=>r.outcome==='incorrect_write').slice(0,20),observations};
fs.writeFileSync(`${dir}/execution-report.json`,JSON.stringify(report,null,2));
if(baselineObservations.length)fs.writeFileSync(`${dir}/rules-comparison.json`,JSON.stringify({counts:counts(baselineObservations),errors:baselineObservations.filter(r=>r.outcome==='incorrect_write'),observations:baselineObservations},null,2));
if(hybridObservations.length){
  const summary={evidence,counts:counts(hybridObservations),errors:hybridObservations.filter(r=>r.outcome==='incorrect_write'),observations:hybridObservations};
  fs.writeFileSync(`${dir}/hybrid-report.json`,JSON.stringify(summary,null,2));
  console.log(JSON.stringify({hybrid:summary.counts,errors:summary.errors.slice(0,3)},null,2));
  if(process.argv.includes('--strict'))assert.equal(summary.counts.incorrect_write,0,'Combined local rules and neural extraction must not write an incorrect resume.');
}
console.log(JSON.stringify({...report,observations:undefined},null,2));
if(process.argv.includes('--strict'))assert.equal(report.counts.incorrect_write,0,'Neural proposals must not write an incorrect resume in this evaluation');
