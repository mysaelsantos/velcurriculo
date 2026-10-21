import assert from 'node:assert/strict';
import {googleToken,googleMetadata} from './helpers/googleAuthFixture';
import {isGoogleSession,googleProfile} from '../shared/googleIdentity';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-token';
const user={id:'controlled-auth',email:'person@example.invalid',email_confirmed_at:'2026-10-21',app_metadata:{...googleMetadata},user_metadata:{name:'Nome',full_name:'Nome Google',picture:'https://lh3.googleusercontent.com/example',provider:'google'}};
let bindings=0,adminReads=0,invalid=false;
globalThis.fetch=(async(input:any,init:RequestInit={})=>{
  const url=new URL(String(input));assert.equal(url.hostname,'controlled.supabase.invalid');
  const json=(value:unknown,status=200)=>Response.json(value,{status});
  if(url.pathname==='/auth/v1/user')return invalid?json({message:'invalid'},401):json(user);
  if(url.pathname.endsWith('/resolve_verified_profile')){
    bindings++;const body=JSON.parse(String(init.body));assert.equal(body.email_value,user.email);assert.equal(body.name_value,'Nome Google');
    return json({id:'profile',email:user.email,auth_user_id:user.id});
  }
  if(url.pathname.endsWith('/admin_users')){adminReads++;return json([{role:'owner',is_active:true,user_id:user.id}]);}
  throw new Error('Unexpected controlled request '+url.pathname);
}) as typeof fetch;
const {getOrCreateAuthProfile}=await import('../server/supabase/profiles.js');
const {verifySupabaseAdmin}=await import('../server/supabase/admin.js');
assert.equal((await getOrCreateAuthProfile(googleToken()))?.avatarUrl,user.user_metadata.picture);
assert.equal((await verifySupabaseAdmin(googleToken()))?.role,'owner');
const beforeBindings=bindings,beforeAdmin=adminReads;
for(const method of ['password','otp','recovery']){
  assert.equal(await getOrCreateAuthProfile(googleToken('controlled',method)),null,'Linked Google identity does not authorize a non-OAuth session');
  assert.equal(await verifySupabaseAdmin(googleToken('controlled',method)),null);
}
user.app_metadata={provider:'email',providers:['email']};
assert.equal(await getOrCreateAuthProfile(googleToken()),null,'Editable user metadata cannot grant Google identity');
assert.equal(await verifySupabaseAdmin(googleToken()),null);
assert.equal(bindings,beforeBindings);assert.equal(adminReads,beforeAdmin);
user.app_metadata={provider:'email',providers:['email','google']};
assert.equal((await getOrCreateAuthProfile(googleToken()))?.authUserId,user.id,'Existing linked account can sign in through Google');
invalid=true;assert.equal(await getOrCreateAuthProfile(googleToken()),null,'Provider verification is required before trusting JWT claims');
assert.equal(isGoogleSession(user,'malformed'),false);
for(const picture of ['javascript:alert(1)','data:image/svg+xml,test','http://example.invalid/photo'])assert.equal(googleProfile({user_metadata:{picture}}).avatarUrl,null);
console.log('PASS Google identity: verified provider, OAuth method, linked accounts, metadata isolation, safe name/photo and invalid-session denial');
