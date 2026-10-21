/** Uma consulta real, sem publicação e sem imprimir credenciais.
 * node --env-file=.secrets/jobs-apis.env --import tsx scripts/jooble-api-probe.ts
 */
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

const key=process.env.JOOBLE_API_KEY?.trim();
if(!key)throw new Error('Configure JOOBLE_API_KEY no ambiente privado do servidor.');
const request={keywords:'auxiliar administrativo',location:'Brasil',page:1,ResultOnPage:3,companysearch:false};
try{
  const response=await fetch('https://br.jooble.org/api/'+encodeURIComponent(key),{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),
    redirect:'error',signal:AbortSignal.timeout(20_000),
  });
  if(!response.ok)throw new Error(`HTTP ${response.status}`);
  const data=await response.json();
  if(!data||!Array.isArray(data.jobs))throw new Error('Resposta sem lista de vagas');
  const examples=data.jobs.slice(0,3).map((job:any)=>({
    // IDs numéricos de 64 bits podem perder precisão no JSON.parse; o link mantém o ID textual.
    id:typeof job.link==='string'?job.link.match(/\/away\/(\d+)/)?.[1]??null:null,
    title:job.title,company:job.company,location:job.location,source:job.source,
    link:typeof job.link==='string'&&job.link.startsWith('https://')?job.link:null,
  }));
  const report={observedAt:new Date().toISOString(),provider:'jooble-br',mode:'local-read-only',
    requestsMade:1,request,totalCount:data.totalCount,returned:data.jobs.length,examples};
  const folder=path.resolve('artifacts/jobs-api-access');
  await mkdir(folder,{recursive:true});
  await writeFile(path.join(folder,'jooble-probe.json'),JSON.stringify(report,null,2)+'\n','utf8');
  console.log(JSON.stringify(report,null,2));
}catch(error){
  const message=error instanceof Error?error.message:'';
  console.error(/^HTTP \d{3}$/.test(message)?`Jooble indisponível: ${message}`:'Não foi possível validar a consulta ao Jooble.');
  process.exitCode=1;
}
