import assert from 'node:assert/strict';
import {normalizeImportedAge,parseVelAge} from '../shared/velAge.js';
import {sanitizeResumeData} from '../server/ai/validation.js';
import {emptyResume} from '../features/vel/velModel.js';
import {buildCanvasDocument,type CanvasNode} from '../services/canvaDocument.js';
let count=0;
const valid:Array<[unknown,string]>=[['23','23'],[23,'23'],['23 anos','23'],['23 anos anos','23'],['23anos','23'],['23 anos de idade','23'],['Idade: 23 anos','23'],['023 anos','23'],['vinte e três anos','23'],['vinte  e  tres anos anos','23'],['14 anos','14'],['99 anos','99'],[' 23\u00a0anos ','23']];
for(const [raw,expected]of valid){
 assert.equal(normalizeImportedAge(raw),expected,String(raw));
 const result=sanitizeResumeData({personalInfo:{name:'Pessoa de Teste',age:raw},summary:'Resumo preservado.'});
 assert.equal(result.personalInfo.age,expected);assert.equal(result.summary,'Resumo preservado.');count++;
 for(const template of ['template-modern','template-classic','template-minimalist'] as const){
  const resume={...emptyResume(),personalInfo:result.personalInfo,summary:result.summary,style:{...emptyResume().style,template}};
  const leaves=(nodes:CanvasNode[]):CanvasNode[]=>nodes.flatMap(n=>n.type==='group'?leaves(n.children):[n]);
  const ages=buildCanvasDocument(resume).pages.flatMap(p=>leaves(p.nodes)).filter(n=>n.type==='text'&&n.binding?.path==='personalInfo.age');
  assert(ages.length,template);assert(ages.every(n=>n.type==='text'&&n.text===`${expected} anos`));count++;
 }
}
for(const raw of ['',null,undefined,{},true,100,'100 anos',1990,'1990','23.5 anos','23,5 anos','-23 anos','trabalhei 23 anos','nasci em 1990','23 e 24 anos','23 anos, telefone 31987654321','23 anos '+'x'.repeat(200),13]){
 assert.equal(normalizeImportedAge(raw),'',String(raw));assert.equal(sanitizeResumeData({personalInfo:{age:raw,name:'Nome preservado'}}).personalInfo.name,'Nome preservado');count++;
}
assert.equal(sanitizeResumeData({idade:'23 anos anos'}).personalInfo.age,'23');count++;
assert.equal(parseVelAge('100'),null);assert.equal(parseVelAge('1990'),null);assert.equal(parseVelAge('23 anos anos'),null);count++;
console.log(`PASS ${count} imported age cases: digits-only storage, complete validation, no inferred birth years and one suffix in three templates`);
