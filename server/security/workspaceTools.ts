import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {VercelRequest,VercelResponse} from '../http/vercelTypes.js';
import {RequestSecurityError,protectRequest,protectLogin,recordLoginFailure,consumeLimit} from '../http/requestSecurity.js';
import {isValidResumePayload} from '../http/guards.js';
import {normalizeResumeSnapshot,hashResumeSnapshot} from './resumeAuthorization.js';
import {getSupabaseServerClient} from '../supabase/serverClient.js';
import {etapasDasFlags,hashDoCodigo} from '../supabase/whatsappLinks.js';
import {COMMERCIAL_LINK_DAYS,COMMERCIAL_NOTICE_VERSION} from '../../shared/commercialResume.js';

const unavailable='Acesso indisponível.';
const lifetime=15*60;
function configuration(){
 const hash=process.env.INTERNAL_WORKSPACE_CODE_HASH,secret=process.env.INTERNAL_WORKSPACE_SESSION_SECRET;
 if(!hash||!/^[a-f0-9]{64}$/i.test(hash)||!secret||!/^[a-f0-9]{64}$/i.test(secret))throw new RequestSecurityError(503,unavailable);
 return {hash:hash.toLowerCase(),secret:Buffer.from(secret,'hex')};
}
function signature(payload:string){
 const {hash,secret}=configuration();
 // Rotating either server setting revokes all existing sessions. Neither goes to the browser.
 return createHmac('sha256',secret).update('workspace/v1:'+hash+':'+payload).digest();
}
function secureCookie(){return process.env.NODE_ENV==='production'||!!process.env.VERCEL;}
function cookieName(){return secureCookie()?'__Host-vel_workspace':'vel_workspace';}
export function requireWorkspaceSession(req:VercelRequest){
 const cookie=String(req.headers.cookie||'').split(';').map(value=>value.trim()).find(value=>value.startsWith(cookieName()+'='));
 const value=cookie?.slice(cookieName().length+1)||'';
 if(value.length>512||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(value))throw new RequestSecurityError(403,unavailable);
 const [payload,signed]=value.split('.'),expected=signature(payload),actual=Buffer.from(signed,'base64url');
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw new RequestSecurityError(403,unavailable);
 let claims:any;try{claims=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));}catch{throw new RequestSecurityError(403,unavailable);}
 const now=Math.floor(Date.now()/1000);
 if(claims?.v!==1||!Number.isInteger(claims.exp)||claims.exp<=now||claims.exp>now+lifetime+30||typeof claims.id!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(claims.id))throw new RequestSecurityError(403,unavailable);
 return claims as {v:number;exp:number;id:string};
}
export async function enterWorkspace(req:VercelRequest,res:VercelResponse){
 await protectRequest(req,'workspace-entry',20,600);
 await protectLogin(req,'workspace');
 const {hash}=configuration(),entry=req.body?.entry;
 if(typeof entry!=='string'||!/^\d{6}$/.test(entry)||!timingSafeEqual(createHash('sha256').update(entry).digest(),Buffer.from(hash,'hex'))){
  await recordLoginFailure(req,'workspace');throw new RequestSecurityError(404,unavailable);
 }
 const exp=Math.floor(Date.now()/1000)+lifetime;
 const payload=Buffer.from(JSON.stringify({v:1,exp,id:randomBytes(24).toString('base64url')})).toString('base64url');
 res.setHeader('Set-Cookie',cookieName()+'='+payload+'.'+signature(payload).toString('base64url')+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+lifetime+(secureCookie()?'; Secure':''));
 return {expiresAt:exp*1000};
}
export async function exportWorkspace(req:VercelRequest){
 const session=requireWorkspaceSession(req);
 await protectRequest(req,'workspace-export',120);
 await consumeLimit('workspace-export-session:'+createHash('sha256').update(session.id).digest('hex'),120,3600);
 const {resume,format}=req.body||{};
 if(!isValidResumePayload(resume)||!['pdf','docx','png','json'].includes(format))throw new RequestSecurityError(400,'Pedido inválido.');
 const snapshot=normalizeResumeSnapshot(resume);
 if(format==='json')return {json:JSON.stringify(snapshot,null,2)};
 const {cachedPaidFiles}=await import('../supabase/paidFileCache.js');
 const result=await cachedPaidFiles(snapshot,hashResumeSnapshot(snapshot),[format]);
 // Expiry or rotation during a long render prevents delivery as well.
 requireWorkspaceSession(req);
 return result;
}

export async function shareWorkspaceResume(req:VercelRequest){
 const session=requireWorkspaceSession(req);
 await protectRequest(req,'workspace-share',20);
 await consumeLimit('workspace-share-session:'+createHash('sha256').update(session.id).digest('hex'),20,3600);
 const resume=req.body?.resume;
 if(!isValidResumePayload(resume))throw new RequestSecurityError(400,'Currículo inválido.');
 if(!resume.personalInfo.name?.trim())throw new RequestSecurityError(400,'Preencha o nome antes de criar o link.');
 const photo=resume.personalInfo.profilePicture;
 if(photo&&!/^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i.test(photo))throw new RequestSecurityError(400,'Envie a foto pelo campo de imagem antes de criar o link.');
 const snapshot=normalizeResumeSnapshot(resume),{secret}=configuration();
 // Retries within this session and snapshot create the same link, including a lost response.
 // This independent HMAC context cannot be used to forge a developer session.
 const codigo=createHmac('sha256',secret).update('commercial-link/v1:'+session.id+':'+hashResumeSnapshot(snapshot)).digest('base64url').slice(0,32);
 const expiresAt=new Date(Date.now()+COMMERCIAL_LINK_DAYS*86400000).toISOString();
 requireWorkspaceSession(req);
 const {error}=await getSupabaseServerClient().from('wa_links_site').upsert({
  token_hash:hashDoCodigo(codigo),conversation_id:null,resume:snapshot,
  etapas:{...etapasDasFlags(snapshot,{templateEscolhido:true}),origem:'comercial',noticeVersion:COMMERCIAL_NOTICE_VERSION},expires_at:expiresAt,
 },{onConflict:'token_hash',ignoreDuplicates:true});
 if(error)throw new RequestSecurityError(503,'Não foi possível criar o link agora. Tente novamente.');
 // Retrying must not extend retention or reactivate a link revoked by expiring it.
 const {data:stored,error:readError}=await getSupabaseServerClient().from('wa_links_site').select('expires_at').eq('token_hash',hashDoCodigo(codigo)).maybeSingle();
 if(readError||!stored||!Number.isFinite(Date.parse(stored.expires_at)))throw new RequestSecurityError(503,'Não foi possível criar o link agora. Tente novamente.');
 if(Date.parse(stored.expires_at)<=Date.now())throw new RequestSecurityError(409,'Esse link já não está disponível. Feche o card e envie o código novamente para criar outro.');
 requireWorkspaceSession(req);
 const host=String(req.headers.host||'');
 const local=process.env.NODE_ENV!=='production'&&!process.env.VERCEL&&/^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(host);
 const base=local?'http://'+host:'https://velcurriculo.com.br';
 return {url:base+'/?ui=vel#continuar='+codigo,expiresAt:stored.expires_at};
}
