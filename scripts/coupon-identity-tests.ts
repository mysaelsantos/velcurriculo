import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createSecurityTestDatabase} from './security-test-database';
const db=await createSecurityTestDatabase();
try{
 const schema=fs.readFileSync('supabase/schema.sql','utf8');
 await db.exec('create role anon;create role authenticated;create role service_role;');
 await db.exec(schema.slice(schema.indexOf('create table if not exists stats_daily'),schema.indexOf('create or replace function redeem_coupon_usage')));
 await db.exec("alter table user_profiles add column auth_user_id uuid; create unique index public_resume_sites_profile_unique on public_resume_sites(profile_id); create table analytics_events(id uuid default gen_random_uuid(),event_name text,entity text,entity_id text,amount numeric);");
 for(const name of ['202610050001_api_rate_limits.sql','202610080001_security_hardening.sql','202610080002_payment_reconciliation.sql','202610090004_coupon_resume_identity.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+name,'utf8'));
 const original={personalInfo:{name:'Márcia Souza',age:'29',address:'Centro, São Paulo - SP',phone:'(11) 91234-5678',email:'first@example.invalid'},experiences:[{id:'original',company:'Empresa Específica',jobTitle:'Analista administrativo',description:'Gestão de contratos especiais, revisão de arquivos financeiros e acompanhamento dos fornecedores de projetos regionais.'}]};
 const make=(snapshot:any,email:string,code='IDENTITY')=>({external_reference:randomUUID(),amount:4,customer_name:snapshot.personalInfo.name,customer_email:email,coupon_code:code,resume_snapshot:snapshot,resume_hash:randomUUID(),status_secret_hash:'controlled',product:'pdf_only'});
 const claim=async(input:any,concurrent=false)=>(await db[concurrent?'concurrentQuery':'query']<any>('select create_coupon_payment_intent($1::jsonb) as result',[JSON.stringify(input)])).rows[0].result;
 const allowed=async(snapshot:any,email:string)=>(await db.query<any>("select check_coupon_resume('IDENTITY',$1,$2::jsonb) as result",[email,JSON.stringify(snapshot)])).rows[0].result;
 await db.exec("insert into coupons(code,type,value,max_uses,max_uses_per_user)values('IDENTITY','fixed',1,100,1),('LAST','fixed',1,1,1),('PARALLEL','fixed',1,100,1);");
 const first=make(original,'first@example.invalid');assert(await claim(first));assert(await claim(first),'Same reference retries remain allowed');
 const changed={...original,personalInfo:{...original.personalInfo,name:'Marcia Souza',phone:'+55 11 91234 5678',email:'changed@example.invalid',address:'Outro bairro, Sao Paulo - SP'},experiences:[{...original.experiences[0],id:'reordered-id'}]};
 assert.equal(await allowed(changed,'changed@example.invalid'),false,'Email, accents, punctuation, district and IDs cannot bypass matching');
 const other={personalInfo:{name:'Outra Pessoa',age:'29',address:'Centro, São Paulo - SP',phone:'11987654321'},experiences:[]};
 assert.equal(await allowed(other,'other@example.invalid'),true,'Same city and age alone do not identify someone');
 assert.equal(await allowed({...other,personalInfo:{...other.personalInfo,phone:original.personalInfo.phone}},'household@example.invalid'),true,'Shared household phone with different name and history is allowed');
 assert.equal(await allowed({...changed,personalInfo:{...changed.personalInfo,phone:'11999998888'},experiences:[]},'new-phone@example.invalid'),false,'Name, age and city match despite changed phone');
 assert.equal(await allowed({...changed,personalInfo:{name:'Marcia Souza',phone:'',age:'',address:''}},'history@example.invalid'),false,'Specific experience plus name match without phone/demographics');
 assert.equal(await allowed({personalInfo:{name:'Pessoa Diferente',phone:'',age:'',address:''},summary:'Profissional dedicado e organizado',experiences:[]},'generic@example.invalid'),true);
 const expired=await db.query<any>("update transactions set created_at=now()-interval '13 minutes' where external_reference=$1 returning id",[first.external_reference]);
 assert.equal(await allowed(changed,'changed@example.invalid'),true,'An abandoned unpaid intent expires');
 await db.query("update transactions set status='succeeded' where id=$1",[expired.rows[0].id]);
 assert.equal(await allowed(changed,'changed@example.invalid'),false,'Paid history remains protected after expiration');
 const lastResults=await Promise.all(Array.from({length:12},(_,i)=>claim(make({personalInfo:{name:`Different Person ${i}`,phone:'',age:'',address:''},experiences:[]},`last${i}@example.invalid`,'LAST'),true)));
 assert.equal(lastResults.filter(Boolean).length,1,'Only one priced intent can reserve the last global use');
 const identityResults=await Promise.all(Array.from({length:12},(_,i)=>claim(make(changed,`changed${i}@example.invalid`,'PARALLEL'),true)));
 assert.equal(identityResults.filter(Boolean).length,1,'Only one matching person can reserve despite different emails');
 const tokens=(await db.query<any>('select coupon_identity_tokens from transactions limit 1')).rows[0].coupon_identity_tokens;
 assert(tokens.every((token:string)=>/^[a-f0-9]{64}$/.test(token)));
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role);await assert.rejects(()=>db.query('select coupon_identity_tokens from transactions'));
  await assert.rejects(()=>db.query("select check_coupon_resume('IDENTITY','x',null)"));await db.exec('reset role');
 }
 console.log('PASS cross-email matching; accent/phone/experience normalization; household/generic safeguards; paid history; expiry; idempotency; atomic global/person reservations; private tokens/RPCs');
}finally{await db.close();}
