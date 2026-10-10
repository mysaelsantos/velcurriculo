import {formatPdfTextItems} from '../services/pdfTextLayout.js';
export interface ImportPdfPage {
  getTextContent():Promise<{items:unknown[]}>;
  cleanup():unknown;
}
export interface ImportPdfDocument {numPages:number;getPage(page:number):Promise<ImportPdfPage>}
/** At most two pages in flight. Results and truncation always follow document order. */
export async function orderedPdfText(pdf:ImportPdfDocument,signal?:AbortSignal,concurrency=2):Promise<string> {
  let text='';const count=Math.min(pdf.numPages,12),width=Number.isFinite(concurrency)?Math.min(2,Math.max(1,Math.floor(concurrency))):2;
  for(let start=1;start<=count&&text.length<60000;start+=width){
    signal?.throwIfAborted();
    const batch=await Promise.allSettled(Array.from({length:Math.min(width,count-start+1)},async(_,i)=>{
      signal?.throwIfAborted();const page=await pdf.getPage(start+i);
      try{const content=await page.getTextContent();signal?.throwIfAborted();return formatPdfTextItems(content.items as any[]);}
      finally{page.cleanup();}
    }));
    signal?.throwIfAborted();
    for(const item of batch){if(text.length>=60000)break;if(item.status==='rejected')throw item.reason;text+=`${item.value}\n\n`;}
  }
  return text.slice(0,60000);
}
