import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { interpret, VEL_CATALOG_VERSION,velEditableFields } from './src/vel.js';
import { catalogAsset,validateBank } from './src/assets.js';
import { toLegacyResult } from './src/legacy.js';
import { sanitizeVelEdits } from '../../shared/velChatEdits.js';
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
async function prepareSemantic() {
  const root = new URL('../../public/models/vel-intent/',import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));
  if (!canUseSemanticModel(manifest,true,process.env.INTENT_EXPERIMENTAL==='1','127.0.0.1')) throw new Error('Habilite o modo experimental local ou use um modelo aprovado.');
  const asset=catalogAsset(manifest,VEL_CATALOG_VERSION),bankRaw=await readFile(new URL(asset.path,root),'utf8');
  if(createHash('sha256').update(bankRaw).digest('hex')!==asset.sha256) throw new Error('Banco semântico incompatível.');
  const preparedBank=validateBank(JSON.parse(bankRaw),manifest,VEL_CATALOG_VERSION,velEditableFields.map(d=>d.id));
  const {pipeline,env} = await import('@huggingface/transformers');
  env.allowRemoteModels=false; env.allowLocalModels=true; env.localModelPath=fileURLToPath(root);
  const extractor:any = await pipeline('feature-extraction',manifest.model,{device:'cpu',dtype:'q8'});
  embed = async texts => { const vectors=[]; for (const text of texts) { if (extractor.tokenizer(text,{truncation:false}).input_ids.dims[1]>128) throw new Error('Limite de tokens.'); const output=await extractor(text,{pooling:'mean',normalize:true,max_length:128,truncation:true}); vectors.push(Array.from(output.data) as number[]); } return vectors; };bank=preparedBank;
}
function validDialogue(d:any) {
  if(d===undefined)return true;
  if(!d||typeof d.session!=='string'||d.session.length>80||!Number.isSafeInteger(d.revision)||d.revision<0||!Number.isFinite(d.touchedAt)||d.touchedAt>Date.now()+1000)return false;
  if(d.preferredName!==undefined&&(typeof d.preferredName!=='string'||d.preferredName.length>70))return false;
  if(d.focus!==undefined&&!['experiences','education','courses','languages','skills'].includes(d.focus))return false;
  if(d.lastTargets!==undefined&&(!Array.isArray(d.lastTargets)||d.lastTargets.length>20||d.lastTargets.some((v:any)=>!velEditableFields.some(f=>f.id===v))))return false;
  if(d.selected!==undefined&&(!d.selected||typeof d.selected!=='object'||Object.entries(d.selected).some(([k,v])=>!['experiences','education','courses','languages'].includes(k)||typeof v!=='string'||v.length>80)))return false;
  if(d.queued!==undefined&&(!Array.isArray(d.queued)||d.queued.length>12||d.queued.some((p:any)=>!validDialogue({...d,queued:undefined,pending:p}))))return false;
  const p=d.pending;if(!p)return true;
  const collection=p.slot==='collection'&&p.target==='collections';
  if(p.slot==='collection'&&!collection)return false;
  if(collection&&(!Array.isArray(p.targetIds)||!p.targetIds.length||p.targetIds.length>5||p.targetIds.some((id:any)=>!['courses','experiences','education','languages','skills'].includes(id))||!Array.isArray(p.options)||p.options.length!==p.targetIds.length||p.operations?.length))return false;
  return typeof p.message==='string'&&p.message.length<=4000&&(collection||velEditableFields.some(f=>f.id===p.target))&&['level','target','collection','company','jobTitle','confirm','value'].includes(p.slot)&&Array.isArray(p.operations)&&p.operations.length<=12&&sanitizeVelEdits(p.operations).length===p.operations.length&&(p.taskId===undefined||Number.isSafeInteger(p.taskId)&&p.taskId>0)&&(p.fingerprint===undefined||typeof p.fingerprint==='string'&&p.fingerprint.length<=16000)&&(p.targetIds===undefined||Array.isArray(p.targetIds)&&p.targetIds.length<=100&&p.targetIds.every((v:any)=>typeof v==='string'&&v.length<=80))&&(p.options===undefined||Array.isArray(p.options)&&p.options.length<=100&&p.options.every((v:any)=>typeof v==='string'&&v.length<=4000));
}
const clients = new Map<string,{start:number;count:number}>();
const server = createServer(async (req,res) => {
  const send=(status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
  if (req.method!=='POST' || !['/v1/interpret','/v2/interpret'].includes(req.url||'')) {send(404,{error:'not_found'});return;}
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
    const legacy=req.url==='/v1/interpret';
    if (typeof body.message!=='string' || body.message.length>4000||!body.message.trim()||body.domain!=='vel.resume' || body.catalogVersion!==(legacy?'vel-resume-1':VEL_CATALOG_VERSION) || !validContext(body.context)||!validDialogue(legacy?undefined:body.dialogue)) {send(400,{error:'invalid_request'});return;}
    const result=await interpret({message:body.message,domain:'vel.resume',catalogVersion:VEL_CATALOG_VERSION,context:body.context,requestedAt:Date.now(),...(legacy?{}:{dialogue:body.dialogue})},{bank,embed});
    send(200,legacy?toLegacyResult(result):result);
  } catch {send(400,{error:'invalid_request'});}
});
server.requestTimeout=15000;server.headersTimeout=10000;
server.listen(Number(process.env.INTENT_API_PORT || 4319),'127.0.0.1',()=>{console.log('Intent API: http://127.0.0.1:'+ (process.env.INTENT_API_PORT || 4319));if(process.env.INTENT_SEMANTIC==='1')void prepareSemantic().then(()=>console.log('Intent semantic: ready')).catch(()=>console.warn('Intent semantic: unavailable; rules remain active'));});
