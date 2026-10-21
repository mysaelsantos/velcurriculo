import {googleToken,googleMetadata} from './helpers/googleAuthFixture';
import assert from 'node:assert/strict';
import { hashResumeSnapshot, hashStatusSecret } from '../server/security/resumeAuthorization.js';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-key';
process.env.NODE_ENV='test';
const resume:any={personalInfo:{name:'Controlled User',email:'test@example.invalid'},style:{template:'template-modern',color:'#002e9e'},experiences:[],education:[],skills:[]};
const secret='controlled-secret';
const transaction:any={payment_id:'123',external_reference:'controlled-reference',customer_email:resume.personalInfo.email,
  status_secret_hash:hashStatusSecret(secret),resume_hash:hashResumeSnapshot(resume),resume_snapshot:resume,status:'succeeded'};
let tokens=0,failDB=false;
let currentRole='viewer';
let writes=0;
const tokenRows:any[]=[];
globalThis.fetch=(async(input:any,init:RequestInit={})=>{
 const url=new URL(String(input)), method=init.method||'GET';
 const json=(value:any,status=200)=>new Response(value===null?null:JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
 if(failDB)return json({message:'controlled outage'},503);
 if(url.pathname==='/auth/v1/user')return json({id:'controlled-admin',email:'admin@example.invalid',email_confirmed_at:new Date().toISOString(),app_metadata:googleMetadata,user_metadata:{role:'owner'}});
 if(url.pathname.endsWith('/admin_users'))return json([{role:currentRole,is_active:true}]);
 if(url.pathname.endsWith('/transactions')){
  const id=url.searchParams.get('payment_id')?.replace(/^eq\./,'');
  const ref=url.searchParams.get('external_reference')?.replace(/^eq\./,'');
  return json(id===transaction.payment_id&&(!ref||ref===transaction.external_reference)?[transaction]:[]);
 }
 if(url.pathname.endsWith('/render_tokens')){tokens++;tokenRows.push(JSON.parse(String(init.body)));return json(null,201);}
 if(url.pathname.endsWith('/wa_links_site'))return json([{conversation_id:'controlled-conversation'}]);
 if(url.pathname.endsWith('/wa_curriculos'))return json([{dados:resume,status:'pago',pix:{paymentId:'123',externalReference:transaction.external_reference,statusSecret:secret}}]);
 if(url.pathname.endsWith('/reviews')){if(method==='PATCH')writes++;return json([{id:'controlled-review'}]);}
 if(url.pathname.endsWith('/store_settings'))return json({code:'PGRST205',message:'controlled missing relation'},404);
 throw new Error('Unexpected mock request: '+url.pathname);
})as typeof fetch;
const {authorizeDownload}=await import('../server/security/downloadAuthorization.js');
const {default:profileHandler}=await import('../api/profile.js');
const proof={paymentId:'123',externalReference:transaction.external_reference,statusSecret:secret};
async function reject(body:any,status:number){await assert.rejects(()=>authorizeDownload(body,''),(e:any)=>e.status===status);}
await reject({resume,isPaid:true},403);
await reject({resume,...proof,statusSecret:'forged'},403);
await reject({resume,...proof,paymentId:'other-user'},403);
await reject({resume:{...resume,personalInfo:{...resume.personalInfo,name:'Another Person'}},...proof},409);
transaction.status='pending';await reject({resume,...proof},403);transaction.status='succeeded';
assert.equal(tokens,0,'Rejected access must not create grants');
const valid=await authorizeDownload({resume,...proof},'');assert.match(String(valid.renderToken),/^[a-f0-9]{64}$/);
const revision={...resume,style:{...resume.style,color:'#ff0000'},skills:['Nova habilidade']};
await authorizeDownload({resume:revision,...proof},'');
assert.equal(tokenRows.at(-1).source_resume_hash,transaction.resume_hash);
assert.equal(tokenRows.at(-1).authorized_snapshot.style.color,'#ff0000');
assert.equal(tokenRows.at(-1).resume_hash,hashResumeSnapshot(tokenRows.at(-1).authorized_snapshot));
assert.equal(transaction.resume_snapshot.style.color,'#002e9e','Accepted revisions never replace the purchased identity anchor');
const beforeCheck=tokens;await authorizeDownload({resume:revision,...proof},'',false);assert.equal(tokens,beforeCheck,'Checking ownership does not issue a render token');
const code='a'.repeat(32);
await authorizeDownload({resume,whatsappCode:code},'');
await authorizeDownload({resume,whatsappCode:code},'');
assert.equal(tokens,4,'WhatsApp link is reusable, grants are separate');
transaction.status='failed';await reject({resume,whatsappCode:code},403);transaction.status='succeeded';
await reject({resume,whatsappCode:'invalid'},403);
failDB=true;await assert.rejects(()=>authorizeDownload({resume,...proof},''));failDB=false;
async function admin(role:string,route='admin-v2-reviews',body:any={id:'controlled-review',approved:true},method='PATCH'){
 currentRole=role;
 const res:any={statusCode:200,body:null,setHeader(){},status(code:number){this.statusCode=code;return this;},json(body:any){this.body=body;return this;}};
 await profileHandler({method,headers:{authorization:'Bearer '+googleToken()},query:{route},body} as any,res);
 return res.statusCode;
}
assert.equal(await admin('viewer'),403);assert.equal(writes,0,'Viewer cannot write even with owner in user_metadata');
assert.equal(await admin('unrecognized'),403);assert.equal(writes,0,'An unknown database role cannot become an administrator');
assert.equal(await admin('admin'),200);assert.equal(await admin('owner'),200);assert.equal(writes,2);
assert.equal(await admin('viewer','admin-portal-settings',{settings:[]},'POST'),403);
assert.equal(await admin('owner','admin-portal-settings',{settings:'invalid'},'POST'),400);
assert.equal(await admin('owner','admin-portal-settings',{},'POST'),400);
assert.equal(await admin('owner','admin-portal-settings',{settings:[{key:'hero.title',value:'Cannot persist'}]},'POST'),503);
assert.equal(await admin('viewer','portal-upload',{image:'untrusted'},'POST'),403);
assert.equal(await admin('owner','portal-upload',{image:'untrusted'},'POST'),400);
console.log('download-authorization: forged local state, credentials, ownership, modified snapshot, unpaid/refunded transactions, reusable WhatsApp links, outages and administrative roles PASS.');
