import assert from 'node:assert/strict';
import {emptyResume} from '../features/vel/velModel.js';
import {renderResumePdf} from '../server/pdf/resumePdf.js';
import {resumeToCanvasDocumentSync} from '../services/canvaDocument.js';
import {resumeSnapshotKey} from '../services/resumeSnapshot.js';
const levels=['Básico','Intermediário','Avançado','Fluente'] as const;
const resume=emptyResume();resume.personalInfo.name='Ana Silva';resume.languages=levels.map((proficiency,i)=>({id:`l${i}`,language:['Inglês','Espanhol','Francês','Alemão'][i],proficiency}));
const before=resumeSnapshotKey(resume);
const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
for(const template of ['template-modern','template-classic','template-minimalist'] as const){
 const selected={...resume,style:{...resume.style,template}};
 const canvas=JSON.stringify(resumeToCanvasDocumentSync(selected));for(const level of levels)assert(canvas.includes(level),`${template} preview includes ${level}`);
 const rendered=await renderResumePdf({resume:selected});
 const buffer=Buffer.from(rendered.pdfBase64,'base64');const document=await pdfjs.getDocument({data:new Uint8Array(buffer),useSystemFonts:true}).promise;let text='';
 for(let i=1;i<=document.numPages;i++)text+=(await(await document.getPage(i)).getTextContent()).items.map((x:any)=>x.str||'').join(' ');
 for(const level of levels)assert(text.includes(level),`${template} PDF includes ${level}`);await document.destroy();
}
assert.equal(resumeSnapshotKey(resume),before,'Rendering never normalizes a paid snapshot');assert.notEqual(resumeSnapshotKey({...resume,qrLinks:[]}),before,'Absent and empty QR arrays stay distinct');
console.log('PASS four language levels in all three previews/PDFs; unchanged snapshot and optional QR identity');
