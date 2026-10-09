import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-token';process.env.NODE_ENV='test';
const token='a'.repeat(64), email='controlled@example.invalid';
const profile:any={id:'controlled-profile',email,pin_hash:null,pin_payment_id:null};
let configured=false, failSession=true, usedAt:string|null=null, expiresAt=new Date(Date.now()+3600000).toISOString();
let writes=0,paid=true;
globalThis.fetch=(async(input:any,init:RequestInit={})=>{
 const url=new URL(String(input)),body=typeof init.body==='string'?JSON.parse(init.body):null;
 const json=(value:any,status=200)=>new Response(value===null?null:JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
 if(url.pathname.endsWith('/rpc/configure_profile_pin')){
  if(configured)return json(null);
  configured=true;writes++;usedAt=new Date().toISOString();profile.pin_hash=body.pin_hash_value;profile.pin_payment_id='101';return json(profile);
 }
 if(url.pathname.endsWith('/profile_sessions'))return failSession ? json({message:'Controlled session outage'},503) : json(null,201);
 if(url.pathname.endsWith('/profile_setup_tokens')){
  const matches=url.searchParams.get('token_hash')==='eq.'+createHash('sha256').update(token).digest('hex');
  return json(matches ? [{profile_id:profile.id,payment_id:'101',used_at:usedAt,expires_at:expiresAt,user_profiles:profile}] : []);
 }
 if(url.pathname.endsWith('/transactions'))return json(paid ? [{payment_id:'101',customer_email:email,status:'succeeded'}] : []);
 throw new Error('Unexpected controlled request '+url.pathname);
}) as typeof fetch;
const {setupProfilePin}=await import('../server/supabase/profiles.js');
await assert.rejects(()=>setupProfilePin({email,setupToken:token,pin:'654321'}));
failSession=false;
const recovered=await setupProfilePin({email,setupToken:token,pin:'654321'});
assert(recovered?.token,'An interrupted session must be recoverable with the consumed setup token and the same PIN');
assert.equal(writes,1,'Recovery cannot change the PIN');
assert.equal(await setupProfilePin({email,setupToken:token,pin:'123456'}),null);
assert.equal(await setupProfilePin({email:'other@example.invalid',setupToken:token,pin:'654321'}),null);
assert.equal(await setupProfilePin({email,setupToken:'b'.repeat(64),pin:'654321'}),null);
paid=false;
assert.equal(await setupProfilePin({email,setupToken:token,pin:'654321'}),null,'Refunded payment cannot recover the setup session');
paid=true;
expiresAt=new Date(Date.now()-1000).toISOString();
assert.equal(await setupProfilePin({email,setupToken:token,pin:'654321'}),null);
console.log('profile-setup-retry: interrupted session recovery, immutable PIN, invalid identity/token/PIN and expiration PASS');
