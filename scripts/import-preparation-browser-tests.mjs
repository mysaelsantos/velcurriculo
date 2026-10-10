import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {jsPDF} from 'jspdf';
import {zipSync,strToU8} from 'fflate';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const origin=process.env.IMPORT_TEST_ORIGIN||'http://127.0.0.1:3031',optimized=process.env.IMPORT_TEST_OPTIMIZED==='1';
const pdf=new jsPDF();for(let page=1;page<=14;page++){if(page>1)pdf.addPage();pdf.text(`Pagina ${page}: Marcos Santos. Experiencia profissional em atendimento, Excel e administracao.`,10,20);}const pdfBytes=Buffer.from(pdf.output('arraybuffer'));
const docxBytes=zipSync({'[Content_Types].xml':strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),'_rels/.rels':strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),'word/document.xml':strToU8('<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>João e Maria Santos</w:t></w:r></w:p><w:p><w:r><w:t>Atendimento ao público e organização.</w:t></w:r></w:p></w:body></w:document>')});
const browser=await chromium.launch({channel:'chrome',headless:true}),results=[];
try{for(const kind of ['image','pdf','docx']){
  const page=await browser.newPage();const requests=[],errors=[];let workerStarted=0,workerEnded=0;
  page.on('request',req=>requests.push(req.url()));page.on('pageerror',e=>errors.push(e.message));page.on('worker',worker=>{workerStarted++;worker.on('close',()=>workerEnded++);});
  await page.route('**/import-fixture',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body>Import fixture</body></html>'}));
  await page.goto(origin+'/import-fixture');
  const load=await page.evaluate(async()=>{const at=performance.now();window.reader=await import('/services/aiResumeService.ts');return performance.now()-at;});
  const result=await page.evaluate(async({kind,pdf,docx,optimized})=>{
    let file;
    if(kind==='image'){const c=document.createElement('canvas');c.width=3600;c.height=2700;const ctx=c.getContext('2d');ctx.font='80px sans-serif';ctx.fillText('Marcos Santos',300,300);const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));file=new File([blob],'curriculo.png',{type:'image/png'});}
    else file=new File([Uint8Array.from(kind==='pdf'?pdf:docx)],kind==='pdf'?'curriculo.pdf':'curriculo.docx',{type:kind==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
    const times=[],prepared=[];
    for(let i=0;i<3;i++){const at=performance.now();prepared.push(await window.reader.buildAnalyzePayload(file));times.push(performance.now()-at);}
    let dimensions;
    if(kind==='image'){const blob=await(await fetch('data:image/jpeg;base64,'+prepared[0].payload)).blob(),bitmap=await createImageBitmap(blob);dimensions=[bitmap.width,bitmap.height];bitmap.close();}
    if(optimized){const signal=AbortSignal.abort();let aborted=false;try{await window.reader.buildAnalyzePayload(file,signal);}catch(e){aborted=e.name==='AbortError';}if(!aborted)throw new Error('Pre-aborted preparation did not stop');}
    return {kind,inputBytes:file.size,times,payload:prepared[0],dimensions};
  },{kind,pdf:[...pdfBytes],docx:[...docxBytes],optimized});
  if(kind==='image'){assert.equal(result.payload.mimeType,'image/jpeg');assert.deepEqual(result.dimensions,[2400,1800]);if(optimized)assert.equal(requests.filter(url=>/pdfjs|mammoth|pdf\.worker/.test(url)).length,0,'Image preparation fetched PDF/Word code');}
  if(kind==='pdf'){assert.equal(result.payload.mimeType,'text/plain');assert.ok(result.payload.payload.includes('Pagina 12:'));assert.ok(!result.payload.payload.includes('Pagina 13:'));const found=[...result.payload.payload.matchAll(/Pagina (\d+):/g)].map(m=>Number(m[1]));assert.deepEqual(found,Array.from({length:12},(_,i)=>i+1));if(optimized){for(let i=0;i<50&&workerEnded<workerStarted;i++)await page.waitForTimeout(20);assert.equal(workerEnded,workerStarted,'PDF workers survived completed imports');}}
  if(kind==='docx'){assert.equal(result.payload.mimeType,'text/plain');assert.equal(result.payload.payload,'João e Maria Santos\n\nAtendimento ao público e organização.\n\n');}
  assert.deepEqual(errors,[]);const {payload,...report}=result;results.push({...report,moduleLoadMs:load,payloadSha256:createHash('sha256').update(JSON.stringify(payload)).digest('hex'),readerRequests:requests.filter(url=>/pdfjs|mammoth|pdf\.worker/.test(url)).length,workerStarted,workerEnded});console.log('PASS real preparation',kind,report.times.map(ms=>Math.round(ms)+'ms').join(', '));await page.close();
}
if(optimized){const page=await browser.newPage();await page.route('**/import-fixture',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body>Import fixture</body>'}));await page.goto(origin+'/import-fixture');
const protectedPdf=new jsPDF({encryption:{userPassword:'secret',ownerPassword:'owner'}});protectedPdf.text('Protected resume',10,10);
await page.evaluate(async(bytes)=>{const reader=await import('/services/aiResumeService.ts');const file=new File([Uint8Array.from(bytes)],'protected.pdf',{type:'application/pdf'});const result=await Promise.race([reader.buildAnalyzePayload(file).then(()=>false,e=>/senha|protegido/.test(e.message)),new Promise(resolve=>setTimeout(()=>resolve(false),3000))]);if(!result)throw new Error('Protected PDF did not fail promptly');let failed=false;try{await reader.buildAnalyzePayload(new File(['broken'],'broken.png',{type:'image/png'}));}catch(e){failed=/imagem/.test(e.message);}if(!failed)throw new Error('Corrupt image accepted');},[...new Uint8Array(protectedPdf.output('arraybuffer'))]);console.log('PASS protected PDF and corrupt image fail without indefinite wait');await page.close();}
fs.mkdirSync('artifacts/intent-engine',{recursive:true});fs.writeFileSync(`artifacts/intent-engine/import-preparation-${optimized?'optimized':'baseline'}.json`,JSON.stringify({origin,optimized,results,note:'3 local desktop preparation samples per format; excludes network OCR/extraction and Android. Dynamic module load measured separately.'},null,2));
}finally{await browser.close();}
