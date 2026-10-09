import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createSecurityTestDatabase} from './security-test-database';
const db=await createSecurityTestDatabase();
try{
 const schema=fs.readFileSync('supabase/schema.sql','utf8');
 await db.exec('create role anon; create role authenticated; create role service_role;');
 await db.exec(schema.slice(schema.indexOf('create table if not exists stats_daily'),schema.indexOf('create or replace function redeem_coupon_usage')));
 await db.exec("alter table user_profiles add column auth_user_id uuid; create unique index public_resume_sites_profile_unique on public_resume_sites(profile_id); create table analytics_events(id uuid default gen_random_uuid(),event_name text,entity text,entity_id text,amount numeric);");
 for(const name of ['202610050001_api_rate_limits.sql','202610080001_security_hardening.sql','202610080002_payment_reconciliation.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+name,'utf8'));
 const findings=[];
 for(const scenario of ['global-limit','email-limit']){
  const code=scenario==='global-limit'?'GLOBAL':'EMAIL';
  await db.query("insert into coupons(code,type,value,max_uses,max_uses_per_user) values($1,'fixed',1,$2,1)",[code,scenario==='global-limit'?1:100]);
  // Both intents are validated before either payment settles. All provider data is controlled.
  const payments=[];
  for(let i=0;i<2;i++){
   const id=randomUUID(),reference=randomUUID(),email=scenario==='email-limit'?'same@example.invalid':`controlled${i}@example.invalid`;
   await db.query("insert into transactions(id,external_reference,amount,customer_email,coupon_code,resume_hash,resume_snapshot,product) values($1,$2,4,$3,$4,'controlled-hash',$5,'pdf_only')",[id,reference,email,code,JSON.stringify({personalInfo:{name:'Controlled',email}})]);
   payments.push({id:String(500+i),external_reference:reference,status:'approved',transaction_amount:4,currency_id:'BRL',metadata:{product:'pdf_only',resume_hash:'controlled-hash'}});
  }
  const results=[];
  for(const payment of payments)results.push((await db.query<any>('select reconcile_resume_payment($1::jsonb) as result',[JSON.stringify(payment)])).rows[0].result);
  const approved=results.filter(row=>row.status==='succeeded').length,failedRedemption=results.filter(row=>row.raw_payment?.coupon_redemption?.status==='failed').length;
  assert.equal(approved,2);assert.equal(failedRedemption,1);
  findings.push({scenario,approvedDiscountedPayments:approved,failedCouponRedemptions:failedRedemption,scope:'controlled disposable database only'});
 }
 fs.mkdirSync('../artifacts/security-validation',{recursive:true});fs.writeFileSync('../artifacts/security-validation/coupon-settlement-audit.json',JSON.stringify({checkedAt:new Date().toISOString(),findings},null,2));
 console.log('CONFIRMED coupon discount limits can be exceeded by multiple intents opened before settlement; all payments simulated.');
}finally{await db.close();}
