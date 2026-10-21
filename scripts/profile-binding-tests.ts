import {googleToken,googleMetadata} from './helpers/googleAuthFixture';
import assert from 'node:assert/strict';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-token';process.env.NODE_ENV='test';
const identity={id:'00000000-0000-4000-8000-000000000001',email:'controlled@example.invalid',email_confirmed_at:'2026-10-08',app_metadata:googleMetadata,user_metadata:{role:'owner',full_name:'Nome Google',picture:'https://lh3.googleusercontent.com/example'}};
const otherId='00000000-0000-4000-8000-000000000002';
const profile:any={id:'controlled-profile',email:identity.email,auth_user_id:null};
let race=true,bindings=0;
globalThis.fetch=(async(input:any,init:RequestInit={})=>{
 const url=new URL(String(input)),method=init.method||'GET',body=typeof init.body==='string'?JSON.parse(init.body):null;
 const json=(value:any)=>new Response(JSON.stringify(value),{status:200,headers:{'content-type':'application/json'}});
 if(url.pathname.endsWith('/auth/v1/user'))return json(identity);
 if(url.pathname.endsWith('/rpc/resolve_verified_profile')){
  bindings++;assert.equal(body.auth_user_id_value,identity.id);assert.equal(body.email_value,identity.email);
  if(race)profile.auth_user_id=otherId;
  if(profile.auth_user_id && profile.auth_user_id!==identity.id)return json(null);
  profile.auth_user_id=identity.id;return json(profile);
 }
 if(url.pathname.endsWith('/user_profiles')){
  if(method==='GET')return json(url.searchParams.has('auth_user_id') ? [] : [profile]);
  if(race)profile.auth_user_id=otherId;
  Object.assign(profile,body);return json([profile]);
 }
 throw new Error('Unexpected controlled request '+url.pathname);
}) as typeof fetch;
const {getOrCreateAuthProfile}=await import('../server/supabase/profiles.js');
assert.equal(await getOrCreateAuthProfile(googleToken('confirmed-token')),null,'A concurrently bound profile cannot be reassigned');
assert.equal(profile.auth_user_id,otherId);
race=false;profile.auth_user_id=null;
assert.equal((await getOrCreateAuthProfile(googleToken('confirmed-token')))?.authUserId,identity.id);
const googleProfile=await getOrCreateAuthProfile(googleToken());assert.equal(googleProfile?.name,'Nome Google');assert.equal(googleProfile?.avatarUrl,'https://lh3.googleusercontent.com/example');
const before=bindings;identity.email_confirmed_at='';
assert.equal(await getOrCreateAuthProfile(googleToken('unconfirmed-token')),null);
assert.equal(bindings,before,'Unconfirmed identity never reaches the private binding RPC');
console.log('profile-binding: concurrent identity conflict, confirmed identity, metadata isolation and unconfirmed denial PASS');
