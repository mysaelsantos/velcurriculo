import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {orderedPdfText} from '../shared/importPdfPages';
pdfjs.GlobalWorkerOptions.workerSrc=workerSrc;
export async function extractPdfText(buffer:ArrayBuffer,signal?:AbortSignal):Promise<string>{
  signal?.throwIfAborted();const task=pdfjs.getDocument(buffer);
  let destruction:Promise<void>|undefined;
  const destroy=()=>destruction??=task.destroy();
  const abort=()=>{void destroy().catch(()=>undefined);};
  signal?.addEventListener('abort',abort,{once:true});
  // Password-protected PDFs must fail rather than leave the import waiting forever.
  task.onPassword=abort;
  try{
    let pdf:pdfjs.PDFDocumentProxy;
    try{pdf=await task.promise;}catch{signal?.throwIfAborted();throw new Error('Nao foi possivel ler o PDF. Verifique se o arquivo nao esta corrompido, protegido por senha ou exporte novamente.');}
    return await orderedPdfText(pdf,signal);
  }finally{signal?.removeEventListener('abort',abort);await destroy().catch(()=>undefined);}
}
