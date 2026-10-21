import {googleToken,tokenLabel,googleMetadata} from './helpers/googleAuthFixture';
import assert from 'node:assert/strict';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-token';process.env.NODE_ENV='test';process.env.ADMIN_EMAILS='';
const profileId='00000000-0000-4000-8000-000000000001',userId='00000000-0000-4000-8000-000000000002',jobId='00000000-0000-4000-8000-000000000003';
const profile={id:profileId,email:'controlled@example.invalid',auth_user_id:userId,pin_hash:'private-control',name:'Controlled'};
const calls:Array<{path:string;method:string;body:any;query:URLSearchParams}>=[];
let rpcFailure:string|null=null,wrongOwner=false,missingJobs=false;
globalThis.fetch=(async(input:any,init:RequestInit={})=>{
 const url=new URL(String(input));assert.equal(url.hostname,'controlled.supabase.invalid','Only controlled provider requests');
 const headers=new Headers(init.headers),token=tokenLabel(headers.get('authorization')?.replace(/^Bearer\s+/i,''));
 const body=typeof init.body==='string'?JSON.parse(init.body):null;calls.push({path:url.pathname,method:init.method||'GET',body,query:url.searchParams});
 const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
 if(url.pathname==='/auth/v1/user')return ['account','viewer','owner','unconfirmed'].includes(token||'')?json({id:token==='viewer'?'controlled-viewer':userId,email:profile.email,email_confirmed_at:token==='unconfirmed'?null:'2026-10-08',app_metadata:googleMetadata,user_metadata:{role:'owner'}}):json({message:'invalid'},401);
 if(url.pathname.endsWith('/admin_users'))return json([{user_id:url.searchParams.get('user_id')?.slice(3),email:profile.email,role:url.searchParams.get('user_id')==='eq.controlled-viewer'?'viewer':'owner',is_active:true}]);
 if(url.pathname.endsWith('/profile_sessions'))return json([]);
 if(url.pathname.endsWith('/resolve_verified_profile'))return json(profile);
 if(url.pathname.endsWith('/set_portal_saved_job')){
  if(rpcFailure)return json({code:rpcFailure,message:'Sensitive provider details'},400);
  return json({saved:body.saved_value,jobId:body.job_value,item:body.saved_value?{id:'saved',profile_id:wrongOwner?'foreign':profileId,job_id:jobId,created_at:'2026-10-08'}:null});
 }
 if(url.pathname.endsWith('/submit_portal_job_application'))return json({id:'application',profile_id:profileId,job_id:jobId,status:body.status_value,created_at:'2026-10-08'});
 if(url.pathname.endsWith('/job_posts'))return missingJobs?json({code:'PGRST205',message:'Sensitive missing relation'},404):json([{id:jobId,title:'Public opportunity',status:'published',apply_url:'javascript:alert(1)',created_at:'2026-10-08'}]);
 if(url.pathname.endsWith('/user_notifications')&&init.method==='PATCH')return json(url.searchParams.get('id')==='eq.foreign'?[]:[{id:'notification',profile_id:profileId,title:'Notice',read:true,created_at:'2026-10-08'}]);
 if(url.pathname.endsWith('/store_settings'))return json([]);
 if(['/user_resumes','/public_resume_sites','/user_notifications','/saved_jobs','/job_applications'].some(table=>url.pathname.endsWith(table)))return json([]);
 throw new Error('Unexpected controlled request '+url.pathname);
}) as typeof fetch;
const {default:handler}=await import('../api/profile.js');
async function invoke(route:string,token?:string,method='POST',body:any={}){
 let status=0,payload:any;const response={setHeader(){},status(value:number){status=value;return this;},json(value:any){payload=value;return this;}};
 await handler({query:{route},method,body,headers:token?{authorization:'Bearer '+googleToken(token)}:{}} as any,response as any);
 return {status,payload};
}
assert.equal((await invoke('portal-me','account','GET')).payload.access,'account');
for(const token of ['purchase-opaque','unconfirmed','invalid']){
 const before=calls.filter(call=>call.path.endsWith('/set_portal_saved_job')).length;
 assert.equal((await invoke('portal-saved-job',token,'POST',{jobId,saved:true})).status,401);
 assert.equal(calls.filter(call=>call.path.endsWith('/set_portal_saved_job')).length,before,'Invalid or purchase token cannot reach account action');
}
for(const body of [{jobId,saved:'true'},{jobId:'invalid',saved:true}])assert.equal((await invoke('portal-saved-job','account','POST',body)).status,400);
const saved=await invoke('portal-saved-job','account','POST',{jobId,saved:true,profileId:'forged',authUserId:'forged'});
assert.equal(saved.status,200);assert.equal(saved.payload.item.profileId,profileId);
const rpc=[...calls].reverse().find(call=>call.path.endsWith('/set_portal_saved_job'))!;
assert.equal(rpc.body.profile_value,profileId);assert.equal(rpc.body.auth_user_value,userId,'Identity is obtained from verified server auth');
wrongOwner=true;assert.equal((await invoke('portal-saved-job','account','POST',{jobId,saved:true})).status,503);wrongOwner=false;
for(const [code,status] of [['42501',403],['P0002',404],['22023',400],['PGRST202',503]] as const){rpcFailure=code;const result=await invoke('portal-saved-job','account','POST',{jobId,saved:true});assert.equal(result.status,status);assert(!JSON.stringify(result.payload).includes('Sensitive'));}rpcFailure=null;
for(const body of [{jobId,status:'hired'},{jobId,coverNote:'x'.repeat(2001)},{jobId,resumeId:'bad'}])assert.equal((await invoke('portal-job-application','account','POST',body)).status,400);
assert.equal((await invoke('portal-job-application','account','POST',{jobId})).payload.application.status,'started');
assert.equal((await invoke('portal-job-application','account','POST',{jobId,status:'applied'})).payload.application.status,'applied');
assert.equal((await invoke('portal-jobs',undefined,'GET')).payload.jobs[0].applyUrl,null,'Public links cannot execute script');
assert([...calls].reverse().find(call=>call.path.endsWith('/job_posts'))!.query.get('status')==='eq.published');
missingJobs=true;assert.equal((await invoke('portal-jobs',undefined,'GET')).status,503);missingJobs=false;
assert.equal((await invoke('portal-notification-read','account','PATCH',{id:'notification'})).status,200);
const notification=[...calls].reverse().find(call=>call.path.endsWith('/user_notifications')&&call.method==='PATCH')!;assert.equal(notification.query.get('profile_id'),'eq.'+profileId);
assert.equal((await invoke('portal-notification-read','account','PATCH',{id:'foreign'})).status,404);
assert.equal((await invoke('admin-portal-settings','viewer','GET')).status,200);
assert.equal((await invoke('admin-portal-settings','viewer','POST',{settings:[]})).status,403);
assert.equal((await invoke('portal-upload','viewer','POST',{video:'invalid'})).status,403,'Viewer cannot reach the upload processor');
assert.equal((await invoke('portal-upload','owner','POST',{video:'invalid'})).status,400);
for(const route of ['affiliate-login','affiliate-withdraw'])assert.equal((await invoke(route,undefined,'POST',{code:'TEST',pin:'123456'})).status,401);
for(const route of ['login','setup-pin'])assert.equal((await invoke(route,undefined,'POST',{email:profile.email,pin:'123456'})).status,410);
console.log('PASS actual portal API: verified account/PIN separation, server identity, malformed actions, unavailable RPCs, published projection, owner-scoped notices and viewer denial; no live provider requests');
