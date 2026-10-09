import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { interpret, VEL_CATALOG_VERSION } from './src/vel.js';
import type { Embed, SemanticBank } from './src/index.js';
import { canUseSemanticModel } from './src/modelPolicy.js';
const key = process.env.INTENT_API_KEY;
if (!key || key.length < 24) throw new Error('Defina INTENT_API_KEY com pelo menos 24 caracteres, somente no servidor.');
function validContext(context:any) {
  if(!context || typeof context.summary!=='string' || !context.style || !['template-modern','template-classic','template-minimalist'].includes(context.style.template) || typeof context.style.color!=='string' || typeof context.style.showQRCode!=='boolean') return false;
  if(!context.personalInfo || !['name','jobTitle','email','phone','address','age','maritalStatus','cnh','profilePicture'].every(k=>typeof context.personalInfo[k]==='string')) return false;
  const fields:Record<string,string[]>={experiences:['id','jobTitle','company','location','startDate','endDate','description'],education:['id','degree','institution','startDate','endDate'],courses:['id','name','institution','completionDate'],languages:['id','language','proficiency']};
  return Object.entries(fields).every(([key,names])=>Array.isArray(context[key]) && context[key].every((item:any)=>item && names.every(name=>typeof item[name]==='string'))) && Array.isArray(context.skills) && context.skills.every((v:any)=>typeof v==='string');
}
let bank: SemanticBank | undefined, embed: Embed | undefined;
if (process.env.INTENT_SEMANTIC === '1') {
  const root = new URL('../../public/models/vel-intent/',import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));
  if (!canUseSemanticModel(manifest,true,process.env.INTENT_EXPERIMENTAL==='1','127.0.0.1') || !/^[a-z0-9-]+$/.test(manifest.model) || manifest.catalogVersion !== VEL_CATALOG_VERSION) throw new Error('Habilite o modo experimental local ou use um modelo aprovado.');
  const bankRaw=await readFile(new URL(`${manifest.model}/bank.json`,root),'utf8');
  if(createHash('sha256').update(bankRaw).digest('hex')!==manifest.files?.['bank.json']) throw new Error('Banco semântico incompatível.');
  bank = JSON.parse(bankRaw);
  if(bank?.version!==VEL_CATALOG_VERSION || bank?.model!==manifest.model || bank?.dimension!==384 || (bank?.queryVersion??1)!==(manifest.queryVersion??1) || ![1,2,3].includes(bank?.queryVersion??1)) throw new Error('Banco semântico incompatível.');
  const {pipeline,env} = await import('@huggingface/transformers');
  env.allowRemoteModels=false; env.allowLocalModels=true; env.localModelPath=fileURLToPath(root);
  const extractor:any = await pipeline('feature-extraction',manifest.model,{device:'cpu',dtype:'q8'});
  embed = async texts => { const vectors=[]; for (const text of texts) { if (extractor.tokenizer(text,{truncation:false}).input_ids.dims[1]>128) throw new Error('Limite de tokens.'); const output=await extractor(text,{pooling:'mean',normalize:true,max_length:128,truncation:true}); vectors.push(Array.from(output.data) as number[]); } return vectors; };
}
const clients = new Map<string,{start:number;count:number}>();
const server = createServer(async (req,res) => {
  const send=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
  if (req.method!=='POST' || req.url!=='/v1/interpret') {send(404,{error:'not_found'});return;}
  const supplied = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer /,'')), expected=Buffer.from(key);
  if (supplied.length!==expected.length || !timingSafeEqual(supplied,expected)) {send(401,{error:'unauthorized'});return;}
  const ip=req.socket.remoteAddress || 'local', now=Date.now(), prior=clients.get(ip);
  const window=prior && now-prior.start<60000 ? prior : {start:now,count:0}; clients.set(ip,window);
  if (++window.count>120) {send(429,{error:'rate_limit'});return;}
  try {
    const chunks:Buffer[]=[];let bytes=0;
    for await (const chunk of req) { bytes+=chunk.length; if(bytes>64000){send(413,{error:'payload_too_large'});return;} chunks.push(chunk); }
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    // This adapter requires a complete ResumeData snapshot, never executable catalogs.
    if (typeof body.message!=='string' || body.domain!=='vel.resume' || body.catalogVersion!==VEL_CATALOG_VERSION || !validContext(body.context)) {send(400,{error:'invalid_request'});return;}
    send(200,await interpret(body,{bank,embed}));
  } catch {send(400,{error:'invalid_request'});}
});
server.requestTimeout=15000;server.headersTimeout=10000;
server.listen(Number(process.env.INTENT_API_PORT || 4319),'127.0.0.1',()=>console.log('Intent API: http://127.0.0.1:'+ (process.env.INTENT_API_PORT || 4319)));
