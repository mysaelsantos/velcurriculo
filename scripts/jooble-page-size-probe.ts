/** One read-only request to measure the provider's actual page-size behavior. */
import fs from 'node:fs';
const size=Number(process.argv[2]||1000),page=Number(process.argv[3]||1);
if(![100,200,500,1000].includes(size)||![1,2].includes(page))throw new Error('Use tamanho 100/200/500/1000 e página 1/2.');
const request={keywords:'administrativo',location:'Brasil',page,ResultOnPage:size,companysearch:false};
try{
  const key=process.env.JOOBLE_API_KEY?.trim();if(!key)throw new Error('Private configuration missing');
  const response=await fetch('https://br.jooble.org/api/'+encodeURIComponent(key),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),redirect:'error',signal:AbortSignal.timeout(20000)});
  let text='',bytes=0;const reader=response.body?.getReader(),decoder=new TextDecoder();
  if(!reader)throw new Error('Empty response');
  for(;;){const result=await reader.read();if(result.done)break;bytes+=result.value.byteLength;if(bytes>12_000_000){await reader.cancel();throw new Error('Response above probe budget');}text+=decoder.decode(result.value,{stream:true});}
  text+=decoder.decode();
  const data=JSON.parse(text),report={checkedAt:new Date().toISOString(),readOnly:true,requests:1,http:response.status,request,bytes,totalCount:data.totalCount??null,returned:Array.isArray(data.jobs)?data.jobs.length:null};
  fs.writeFileSync(`artifacts/jobs-api-access/jooble-page-size-${size}-page-${page}-probe.json`,JSON.stringify(report,null,2));
  if(response.ok&&Array.isArray(data.jobs))fs.writeFileSync(`artifacts/jobs-api-access/jooble-page-size-${size}-page-${page}-response.json`,text);
  console.log(JSON.stringify(report,null,2));
}catch{console.error('Não foi possível medir o tamanho de página. Nenhum catálogo foi alterado.');process.exitCode=1;}
