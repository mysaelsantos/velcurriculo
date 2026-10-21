import {googleToken,googleMetadata} from './helpers/googleAuthFixture';
import assert from 'node:assert/strict';
import { hashPin } from '../server/security/pins.js';
import { hashResumeSnapshot,hashStatusSecret } from '../server/security/resumeAuthorization.js';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-token';process.env.NODE_ENV='test';
const profile:any={id:'profile-same-email',email:'same@example.invalid',name:'Private name from another purchase',pin_hash:await hashPin('654321'),pin_payment_id:'101'};
const own:any={id:'resume-own',profile_id:profile.id,payment_id:'101',product:'pdf_plus_site',resume_snapshot:{personalInfo:{name:'Owned purchase'},style:{template:'template-modern',color:'#002e9e'}},created_at:'2026-10-08'};
const other:any={...own,id:'resume-other',payment_id:'202',resume_snapshot:{...own.resume_snapshot,personalInfo:{name:'Other purchase'}}};
own.resume_hash=hashResumeSnapshot(own.resume_snapshot);other.resume_hash=hashResumeSnapshot(other.resume_snapshot);
const rows=[own,other], transactions=rows.map(row=>({...row,customer_email:profile.email,external_reference:'reference-'+row.payment_id,
  status_secret_hash:hashStatusSecret('secret-'+row.payment_id),status:'succeeded'}));
let session:any,tokens=0,confirmedAuth=false;
globalThis.fetch=(async(input:any,init:RequestInit={})=>{
 const url=new URL(String(input)),method=init.method||'GET',body=typeof init.body==='string'?JSON.parse(init.body):null;
 const json=(value:any,status=200)=>new Response(value===null?null:JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
 if(url.pathname.endsWith('/auth/v1/user'))return confirmedAuth ? json({id:'controlled-auth',email:profile.email,email_confirmed_at:'2026-10-08',app_metadata:googleMetadata}) : json({message:'Controlled unauthenticated'},401);
 if(url.pathname.endsWith('/rpc/resolve_verified_profile'))return json(profile);
 if(url.pathname.endsWith('/rpc/save_auth_resume_site')||url.pathname.endsWith('/rpc/get_paid_public_resume_site'))return json(null);
 if(url.pathname.endsWith('/user_profiles'))return json([profile]);
 if(url.pathname.endsWith('/profile_sessions')){
  if(method==='POST'){session={...body,user_profiles:profile};return json(null,201);}
  return json([session]);
 }
 if(url.pathname.endsWith('/transactions'))return json(transactions.filter(t=>{
  const ids=url.searchParams.get('payment_id');
  return (!ids||(ids.startsWith('in.')?ids.slice(4,-1).split(',').includes(t.payment_id):ids==='eq.'+t.payment_id))&&(!url.searchParams.has('external_reference')||url.searchParams.get('external_reference')==='eq.'+t.external_reference)&&(!url.searchParams.has('status')||url.searchParams.get('status')==='eq.'+t.status)&&(!url.searchParams.has('resume_hash')||url.searchParams.get('resume_hash')==='eq.'+t.resume_hash);
 }));
 if(url.pathname.endsWith('/user_resumes')){
  const ids=url.searchParams.get('payment_id');
  return json(rows.filter(row=>(!ids||ids.slice(4,-1).split(',').includes(row.payment_id))&&(!url.searchParams.has('id')||url.searchParams.get('id')==='eq.'+row.id)));
 }
 if(url.pathname.endsWith('/public_resume_sites'))return json([{profile_id:profile.id,published_resume_id:other.id,title:'Private site'}]);
 if(url.pathname.endsWith('/render_tokens')){tokens++;return json(null,201);}
 throw new Error('Unexpected controlled request '+url.pathname);
}) as typeof fetch;
const {loginProfile,getProfileDashboard,getProfileBySession,savePublicResumeSite,saveAuthPublicResumeSite,getPublicResumeSite,getUserPortalDashboard}=await import('../server/supabase/profiles.js');
const {authorizeDownload}=await import('../server/security/downloadAuthorization.js');
const login=await loginProfile(profile.email,'654321',[{paymentId:'202',externalReference:'reference-202',statusSecret:'forged'}]);
assert(login);assert.deepEqual(session.authorized_payment_ids,['101']);assert.equal(login.profile.name,null);
const dashboard=await getProfileDashboard(login.token);assert(dashboard);
assert.deepEqual(dashboard.resumes.map(row=>row.paymentId),['101']);assert.equal(dashboard.profile.name,'Owned purchase');assert.equal(dashboard.site,null);
const before=tokens;
await assert.rejects(()=>authorizeDownload({resume:other.resume_snapshot},login.token),(error:any)=>error.status===409);
assert.equal(tokens,before);
await assert.rejects(()=>savePublicResumeSite(login.token,{resumeId:other.id,slug:'controlled-slug'}));
assert.equal(await getUserPortalDashboard(login.token),null,'Purchase PIN cannot authenticate a Google account');
const expanded=await loginProfile(profile.email,'654321',[{paymentId:'202',externalReference:'reference-202',statusSecret:'secret-202'}]);
assert(expanded);assert.deepEqual(session.authorized_payment_ids,['101','202']);
const restored=await getProfileDashboard(expanded.token);assert.equal(restored?.resumes.length,2);assert.equal(restored?.site?.title,'Private site');
await authorizeDownload({resume:other.resume_snapshot},expanded.token);
profile.pin_payment_id=null;
await assert.rejects(()=>loginProfile(profile.email,'654321'),(error:any)=>error.status===403,'An old PIN without any purchase proof cannot recreate broad email-based access');
delete session.authorized_payment_ids;assert.equal(await getProfileBySession(expanded.token),null,'Old unscoped sessions fail closed');
confirmedAuth=true;profile.auth_user_id='controlled-auth';transactions[1].status='failed';
await authorizeDownload({resume:own.resume_snapshot},googleToken());
await assert.rejects(()=>authorizeDownload({resume:other.resume_snapshot},googleToken()),(error:any)=>[403,409].includes(error.status),'Google identity does not authorize refunded downloads');
await assert.rejects(()=>saveAuthPublicResumeSite(googleToken('confirmed-auth-token'),{resumeId:other.id,slug:'controlled-slug'}),(error:any)=>error.status===403,'Verified identity does not authorize publication after refund');
assert.equal(await getPublicResumeSite('controlled-slug'),null,'Refunded purchases cannot remain publicly served');
console.log('profile-capabilities: same-email isolation, scoped PIN sessions, forged/valid proofs, dashboard privacy, site ownership and old sessions PASS');
