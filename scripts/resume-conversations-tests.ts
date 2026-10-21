import assert from 'node:assert/strict';
import { emptyResume } from '../features/vel/velModel.js';
import { googleToken,googleMetadata } from './helpers/googleAuthFixture.js';
import { hashResumeSnapshot } from '../server/security/resumeAuthorization.js';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled';process.env.NODE_ENV='test';
const original=emptyResume();original.personalInfo.name='Ana Silva';original.personalInfo.email='ana@example.invalid';
const profile={id:'profile-ana',email:original.personalInfo.email,auth_user_id:'controlled-auth'};
const purchase={id:'paid-row',payment_id:'paid-ana',profile_id:profile.id,resume_hash:hashResumeSnapshot(original),resume_snapshot:original,created_at:'2026-10-01T00:00:00Z'};
let status='succeeded',authenticated=true;
const stored:any[]=[];
globalThis.fetch=(async(input:any,init:RequestInit={})=>{
  const url=new URL(String(input)),method=init.method||'GET';
  const json=(value:any,code=200)=>new Response(JSON.stringify(value),{status:code,headers:{'content-type':'application/json'}});
  if(url.pathname.endsWith('/auth/v1/user'))return authenticated?json({id:'controlled-auth',email:profile.email,email_confirmed_at:'2026-10-01',app_metadata:googleMetadata}):json({},401);
  if(url.pathname.endsWith('/rpc/resolve_verified_profile'))return json(profile);
  if(url.pathname.endsWith('/user_resumes'))return json(url.searchParams.get('profile_id')==='eq.'+profile.id?[purchase]:[]);
  if(url.pathname.endsWith('/transactions'))return json(status==='succeeded'?[{...purchase,status,customer_email:profile.email}]:[]);
  if(url.pathname.endsWith('/resume_conversations')){
    if(method==='POST'){const row=JSON.parse(String(init.body));const old=stored.findIndex(r=>r.profile_id===row.profile_id&&r.id===row.id);if(old>=0)stored.splice(old,1);stored.push({...row,created_at:'2026-10-21T00:00:00Z'});return json(null,201);}
    return json(stored.filter(r=>'eq.'+r.profile_id===url.searchParams.get('profile_id')));
  }
  throw new Error('Unexpected route '+url.pathname);
})as typeof fetch;
const {listResumeConversations,saveResumeConversation}=await import('../server/supabase/resumeConversations.js');
const token=googleToken();
let result=await listResumeConversations(token);
assert.equal(result.conversations.length,1);assert.equal(result.conversations[0].paymentId,'paid-ana');assert.equal(result.conversations[0].flow,null,'An old purchase is recovered without inventing lost chat messages');
const changed={...original,personalInfo:{...original.personalInfo,name:'Bruno Costa'}};
const thread={id:'thread-ana',paymentId:'paid-ana',resume:changed,paidResume:changed,profile_id:'forged-other',flow:{phase:2,view:'chat',step:'name',done:['name'],msgs:[{role:'user',text:'Mude o nome'},{role:'asst',text:'Nome atualizado',action:{label:'Desfazer',undo:true,undoId:'stale'}},{role:'system',text:'Untrusted role'}]}};
await saveResumeConversation(token,thread);
assert.equal(stored[0].profile_id,profile.id,'Profile ownership is derived from the verified session');
assert.equal(stored[0].flow_state.msgs.length,2);assert.equal(stored[0].flow_state.msgs[1].action,undefined,'Stale mutation controls are not restored');
result=await listResumeConversations(token);
assert.equal(result.conversations.length,1);assert.equal(result.conversations[0].resume.personalInfo.name,'Bruno Costa','Draft edits remain editable even when they need a different purchase');
assert.equal(result.conversations[0].paidResume.personalInfo.name,'Ana Silva','A submitted baseline cannot replace the original purchased person');
await assert.rejects(()=>saveResumeConversation(token,{...thread,paymentId:'someone-elses-purchase'}),(e:any)=>e.status===403);
status='refunded';assert.equal((await listResumeConversations(token)).conversations.length,0,'Refunded purchases do not grant cloud entitlements');
await assert.rejects(()=>saveResumeConversation(token,thread),(e:any)=>e.status===403);
authenticated=false;await assert.rejects(()=>listResumeConversations(token),(e:any)=>e.status===401);
console.log('PASS résumé conversations: purchase recovery, chat persistence, verified ownership, original identity anchor, refunds and account isolation');
