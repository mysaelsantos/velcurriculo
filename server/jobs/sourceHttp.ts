/** Bounded public source reads. Never follow redirects outside an adapter's allowlist. */
export async function sourceText(response:Response,max=1_500_000){
  if(!response.ok){
    const value=response.headers.get('retry-after')||'',seconds=Number(value),time=value&&Number.isFinite(seconds)?Date.now()+seconds*1000:Date.parse(value);
    throw Object.assign(Error('source-http-'+response.status),{status:response.status,retryAt:[401,403,429].includes(response.status)?new Date(Math.max(Date.now()+60_000,Number.isFinite(time)?time:Date.now()+3600_000)).toISOString():undefined});
  }
  if(!response.body||Number(response.headers.get('content-length'))>max)throw Error('source-size');
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error('source-size');}chunks.push(value);}
  return Buffer.concat(chunks).toString('utf8');
}
