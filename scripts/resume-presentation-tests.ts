import assert from 'node:assert/strict';
import {strFromU8,unzipSync} from 'fflate';
import {emptyResume} from '../features/vel/velModel.js';
import {resumeText,presentResume} from '../shared/resumePresentation.js';
import {brazilPhone,displayPhone} from '../shared/brazilPhone.js';
import {buildWhatsappQrUrl} from '../shared/qrContract.js';
import {buildCanvasDocument,type CanvasNode} from '../services/canvaDocument.js';
import {createCanvaDocxBlob} from '../services/canvaDocxExport.js';
import {loadDocxTestFontAssets} from './canva-docx-test-fonts.js';
import {interpret,VEL_CATALOG_VERSION} from '../packages/intent-engine/src/vel.js';
import {executeVelGroups,executionReply} from '../packages/intent-engine/src/execution.js';
import {ResumeJournal} from '../packages/intent-engine/src/journal.js';
import {renderResumePdf} from '../server/pdf/resumePdf.js';
import {extractPdfTextItems} from '../server/pdf/pdfTextPositions.js';
let count=0;
for(const [input,expected]of [['analista','Analista'],['analista de TI','Analista de TI'],['área administrativa','Área administrativa'],['• atendimento\n• organização','• Atendimento\n• Organização'],['iFood','iFood'],['eSocial','eSocial'],['iOS','iOS'],['McDonald’s','McDonald’s'],['SQL e Power BI','SQL e Power BI'],['sql avançado','SQL avançado'],['   é organizado','   É organizado'],['  "analista"','  "Analista"'],['+55 37 9 9974-5723','+55 37 9 9974-5723'],['Pessoa@Example.COM','Pessoa@Example.COM'],['https://example.com/Case','https://example.com/Case'],['www.example.com/path','www.example.com/path'],['','']]as const){assert.equal(resumeText(input),expected,input);assert.equal(resumeText(expected),expected,'Idempotence');count++;}
for(const [input,shown,link,added]of [
  ['37 999 74 57 23','37 9 9974-5723','5537999745723',false],
  ['37999745723','37 9 9974-5723','5537999745723',false],
  ['(37) 99974-5723','37 9 9974-5723','5537999745723',false],
  ['37 9974-5723','37 9 9974-5723','5537999745723',true],
  ['37 8974-5723','37 9 8974-5723','5537989745723',true],
  ['37 3333-4444','37 3333-4444','553733334444',false],
  ['37 7777-4444','37 7777-4444','553777774444',false],
  ['+55 (37) 99974-5723','+55 37 9 9974-5723','5537999745723',false],
  ['5537999745723','+55 37 9 9974-5723','5537999745723',false],
  ['55 99999-8888','55 9 9999-8888','5555999998888',false],
]as const){assert.equal(displayPhone(input),shown,input);assert.equal(buildWhatsappQrUrl(input),'https://wa.me/'+link,input);assert.equal(brazilPhone(input)?.addedNinth,added,input);count++;}
for(const input of ['9974-5723','+44 20 7946 0958','37 12345','37 99 974 5723 8','me ligue 37999745723','(37)+999745723']){assert.equal(displayPhone(input),input);assert.equal(brazilPhone(input),null);count++;}
const source=emptyResume();source.personalInfo={...source.personalInfo,name:'bi silva',jobTitle:'analista',address:'rua das Flores, 23',phone:'37 999 74 57 23',whatsappPhone:'37 9974-5723',email:'Pessoa@Example.COM',linkedin:'https://linkedin.com/in/Case'};
source.summary='sou organizado. domino SQL.\n• trabalho com iFood';source.skills=['atendimento','SQL','iOS'];source.languages=[{id:'l1',language:'inglês',proficiency:'Básico'}];
source.experiences=[{id:'e1',jobTitle:'analista de TI',company:'iFood',location:'divinópolis',description:'atendimento. uso SQL.',startDate:'jan 2020',endDate:'Atual'}];
source.education=[{id:'d1',degree:'ensino médio',institution:'escola Alfa',startDate:'2020',endDate:'2022'}];source.courses=[{id:'c1',name:'sql avançado',institution:'eSocial',completionDate:'2023'}];
const original=structuredClone(source),shown=presentResume(source);
assert.equal(shown.personalInfo.name,'Bi silva');assert.equal(shown.personalInfo.jobTitle,'Analista');assert.equal(shown.personalInfo.phone,'37 9 9974-5723');assert.equal(shown.personalInfo.whatsappPhone,'37 9 9974-5723');assert.equal(shown.personalInfo.email,original.personalInfo.email);assert.equal(shown.personalInfo.linkedin,original.personalInfo.linkedin);
assert.equal(shown.experiences[0].company,'iFood');assert.equal(shown.experiences[0].location,'Divinópolis');assert.equal(shown.experiences[0].startDate,'jan 2020');assert.equal(shown.education[0].degree,'Ensino médio');assert.equal(shown.courses[0].name,'SQL avançado');assert.equal(shown.courses[0].id,'c1');assert.equal(shown.languages[0].language,'Inglês');assert.deepEqual(presentResume(shown),shown);assert.deepEqual(source,original);count++;
const collect=(nodes:CanvasNode[]):string[]=>nodes.flatMap(n=>n.type==='text'?[n.text]:n.type==='group'?collect(n.children):[]);
for(const template of ['template-modern','template-classic','template-minimalist']as const){
  const model=buildCanvasDocument({...source,style:{...source.style,template}});const text=model.pages.flatMap(p=>collect(p.nodes)).join('\n');
  assert(text.includes('Analista'),template);assert(text.includes('37 9 9974-5723'),template);assert(text.includes('Pessoa@Example.COM'),template);assert(!text.includes('37 999 74 57 23'),template);
  const blob=createCanvaDocxBlob(model,model.pages.map(()=> 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII='),{fontAssets:loadDocxTestFontAssets()});
  const xml=strFromU8(unzipSync(new Uint8Array(await blob.arrayBuffer()))['word/document.xml']);assert(xml.includes('Analista'));assert(xml.includes('9974-5723'));count++;
  const pdf=await renderResumePdf({resume:{...source,style:{...source.style,template}},options:{source:'fixture'}});
  const pdfText=extractPdfTextItems(Buffer.from(pdf.pdfBase64,'base64'),{decodeText:true}).map(item=>item.text).join(' ');
  assert(pdfText.includes('Analista'));assert(pdfText.includes('9974-5723'));count++;
}
const before=emptyResume();before.personalInfo.jobTitle='vendedor';before.personalInfo.phone='37 3333-4444';
const journal=new ResumeJournal('presentation');let current=before;
for(const [id,message,reply]of [['role','Troque o cargo para analista.','Atualizei cargo para Analista.'],['phone','Meu número de telefone é 37 999 74 57 23.','Atualizei telefone para 37 9 9974-5723.']]as const){
  const result=await interpret({message,context:current,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION});const executed=executeVelGroups(current,(result.groups||[]).map(g=>g.operations));assert.equal(executionReply(executed),reply);
  journal.record(id,executed.receipts,{},{});current=executed.resume;count++;
}
assert.equal(current.personalInfo.jobTitle,'analista','The literal extracted value stays intact');assert.equal(presentResume(current).personalInfo.jobTitle,'Analista');
current=journal.undo(current).resume;current=journal.undo(current).resume;assert.deepEqual(current,before);assert.deepEqual(source,original);count++;
console.log(`PASS ${count} presentation/phone cases: original evidence and undo, all sections, technical casing, masks, ninth digit, 3 templates and DOCX text`);
