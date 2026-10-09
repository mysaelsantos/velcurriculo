import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import {createSecurityTestDatabase} from './security-test-database';
import { hashPin, verifyPin } from '../server/security/pins.js';

const db = await createSecurityTestDatabase();
let checks = 0;
async function test(name: string, fn: () => Promise<unknown>) { await fn(); checks++; console.log('PASS', name); }
const schema = fs.readFileSync('supabase/schema.sql', 'utf8');
await db.exec(`create role anon; create role authenticated; create role service_role;`);
await db.exec(schema.slice(schema.indexOf('create table if not exists stats_daily'), schema.indexOf('create or replace function redeem_coupon_usage')));
await db.exec(`alter table user_profiles add column auth_user_id uuid;
create unique index public_resume_sites_profile_unique on public_resume_sites(profile_id);
create table analytics_events(id uuid default gen_random_uuid(),event_name text,entity text,entity_id text,amount numeric);
insert into coupons(code,type,value,max_uses) values('CONTROLLED','fixed',1,100);`);
for (const name of ['202610050001_api_rate_limits.sql','202610080001_security_hardening.sql','202610080002_payment_reconciliation.sql','202610080004_profile_capabilities.sql','202610080005_site_entitlements.sql','202610080006_verified_profile_binding.sql']) {
  await db.exec(fs.readFileSync('supabase/migrations/'+name,'utf8'));
}
const snapshot = { personalInfo: {name:'Controlled',email:'controlled@example.invalid',jobTitle:'Original',phone:'11912345678'},summary:'Original bio',style:{color:'#002e9e'} };
async function transaction(id = randomUUID(), paymentId = '123') {
  const reference = randomUUID();
  await db.query(`insert into transactions(id,external_reference,payment_id,amount,customer_email,customer_name,coupon_code,resume_hash,resume_snapshot,product)
    values($1,$2,$3,4,'controlled@example.invalid','Controlled','CONTROLLED','snapshot-hash',$4,'pdf_plus_site')`,[id,reference,paymentId,JSON.stringify(snapshot)]);
  return {id,reference,paymentId};
}
function payment(t: Awaited<ReturnType<typeof transaction>>, patch: Record<string,unknown> = {}) {
  return {id:t.paymentId,external_reference:t.reference,status:'approved',transaction_amount:4,currency_id:'BRL',
    metadata:{product:'pdf_plus_site',resume_hash:'snapshot-hash'},date_last_updated:'2026-10-08T12:00:00Z',...patch};
}
async function reconcile(value: unknown, concurrent=false) {return (await db[concurrent?'concurrentQuery':'query']<any>('select reconcile_resume_payment($1::jsonb) as result',[JSON.stringify(value)])).rows[0].result;}
async function provision(id: string, concurrent=false) {return (await db[concurrent?'concurrentQuery':'query']<any>('select provision_paid_resume($1) as result',[id])).rows[0].result;}
await test('approval, coupon and analytics all roll back on interrupted settlement', async () => {
  const t = await transaction();
  await db.exec(`create function controlled_failure() returns trigger language plpgsql as $$ begin raise exception 'Controlled outage'; end $$;
    create trigger controlled_outage before insert on analytics_events for each row execute function controlled_failure();`);
  await assert.rejects(()=>reconcile(payment(t)));
  assert.equal((await db.query<any>('select status from transactions where id=$1',[t.id])).rows[0].status,'pending');
  assert.equal((await db.query<any>("select usage_count from coupons where code='CONTROLLED'")).rows[0].usage_count,0);
  assert.equal((await db.query('select * from stats_daily')).rows.length,0);
  await db.exec('drop trigger controlled_outage on analytics_events');
  const outcomes = await Promise.all(Array.from({length:20},()=>reconcile(payment(t),true)));
  assert(outcomes.every(row=>row.status==='succeeded'));
  assert.equal((await db.query<any>("select usage_count from coupons where code='CONTROLLED'")).rows[0].usage_count,1);
  assert.equal(Number((await db.query<any>('select sum(sales_count) as count from stats_daily')).rows[0].count),1);
  assert.equal(Number((await db.query<any>('select sum(revenue) as amount from stats_daily')).rows[0].amount),4);
  assert.equal((await db.query('select * from analytics_events')).rows.length,1);
  // Re-running a versioned migration must not duplicate accounting.
  await db.exec(fs.readFileSync('supabase/migrations/202610080002_payment_reconciliation.sql','utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/202610080004_profile_capabilities.sql','utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/202610080005_site_entitlements.sql','utf8'));
  await reconcile(payment(t));
  assert.equal((await db.query('select * from analytics_events')).rows.length,1);
});
await test('concurrent provisioning creates one resume and preserves profile/site edits on retry', async () => {
  const t = (await db.query<any>('select id from transactions limit 1')).rows[0];
  const results = await Promise.all(Array.from({length:20},()=>provision(t.id,true)));
  assert(results.every(value=>value.resume.id===results[0].resume.id));
  assert.equal((await db.query('select * from user_resumes')).rows.length,1);
  await db.exec("update user_profiles set name='Edited name'; update public_resume_sites set title='Edited title',theme_color='#ff0000',bio='Edited bio',is_published=true");
  await provision(t.id);
  assert.equal((await db.query<any>('select name from user_profiles')).rows[0].name,'Edited name');
  const site = (await db.query<any>('select * from public_resume_sites')).rows[0];
  assert.equal(site.title,'Edited title'); assert.equal(site.theme_color,'#ff0000'); assert.equal(site.bio,'Edited bio'); assert(site.is_published);
});
await test('provisioning failure rolls back and can be repaired without another charge or count', async () => {
  const t = await transaction(randomUUID(),'124');
  await reconcile(payment(t));
  await db.exec('create trigger controlled_outage before insert on user_resumes for each row execute function controlled_failure()');
  await assert.rejects(()=>provision(t.id));
  assert.equal((await db.query<any>('select user_resume_id from transactions where id=$1',[t.id])).rows[0].user_resume_id,null);
  await db.exec('drop trigger controlled_outage on user_resumes');
  await reconcile(payment(t)); await provision(t.id);
  assert.equal((await db.query('select * from user_resumes')).rows.length,2);
  assert.equal(Number((await db.query<any>('select sum(sales_count) as count from stats_daily')).rows[0].count),2);
  assert.equal((await db.query<any>('select title from public_resume_sites')).rows[0].title,'Edited title');
});
await test('amount, product, snapshot, currency and payment binding cannot be changed', async () => {
  const t = await transaction(randomUUID(),'125');
  for (const patch of [{transaction_amount:5},{transaction_amount:null},{currency_id:'USD'},
    {metadata:{product:'other'}},{metadata:{resume_hash:'other'}},{id:'999'}]) await assert.rejects(()=>reconcile(payment(t,patch)));
  assert.equal((await db.query<any>('select status from transactions where id=$1',[t.id])).rows[0].status,'pending');
  await assert.rejects(()=>reconcile(payment(t,{id:'999',status:'rejected'})));
  assert.equal(await reconcile(payment(t,{external_reference:'unrelated'})),null);
});
await test('refund revokes access and delayed approval cannot resurrect it', async () => {
  const t = await transaction(randomUUID(),'126');
  await reconcile(payment(t));
  assert.equal((await reconcile(payment(t,{status:'refunded',date_last_updated:'2026-10-08T13:00:00Z'}))).status,'failed');
  assert.equal((await reconcile(payment(t))).status,'failed');
  assert.equal((await reconcile(payment(t,{date_last_updated:undefined}))).status,'failed');
  assert.equal(await provision(t.id),null);
});
await test('PIN setup rollback preserves the link; competing links cannot overwrite the configured credential', async () => {
  const profile=(await db.query<any>('select id from user_profiles limit 1')).rows[0];
  await db.query("insert into profile_setup_tokens(profile_id,payment_id,token_hash,expires_at) values($1,'123','first-setup',now()+interval '1 hour'),($1,'123','other-setup',now()+interval '1 hour')",[profile.id]);
  const firstHash=await hashPin('654321'),otherHash=await hashPin('987654');
  const configure=(token:string,hash:string,concurrent=false)=>db[concurrent?'concurrentQuery':'query']<any>("select configure_profile_pin($1,'controlled@example.invalid',$2) as result",[token,hash]);
  await db.exec('create trigger controlled_profile_outage before update on user_profiles for each row execute function controlled_failure()');
  await assert.rejects(()=>configure('first-setup',firstHash));
  assert.equal((await db.query<any>("select used_at from profile_setup_tokens where token_hash='first-setup'")).rows[0].used_at,null);
  await db.exec('drop trigger controlled_profile_outage on user_profiles');
  const results=await Promise.all(Array.from({length:20},()=>configure('first-setup',firstHash,true)));
  assert.equal(results.filter(row=>row.rows[0].result!==null).length,1);
  assert.equal((await configure('other-setup',otherHash)).rows[0].result,null);
  const saved=(await db.query<any>('select pin_hash from user_profiles limit 1')).rows[0].pin_hash;
  assert(await verifyPin('654321',saved));assert(!await verifyPin('987654',saved));
});
await test('PIN sessions cannot replace a site from another purchase sharing the typed email', async () => {
  const resumes=(await db.query<any>('select * from user_resumes order by created_at,id')).rows;
  const profileId=resumes[0].profile_id;
  await db.query("insert into profile_sessions(profile_id,token_hash,expires_at,authorized_payment_ids) values($1,'scoped-session',now()+interval '1 hour',array['124'])",[profileId]);
  const payload={published_resume_id:resumes.find(row=>row.payment_id==='124').id,slug:'controlled-site',is_published:true,title:'Scoped title'};
  const save=()=>db.query<any>("select save_pin_resume_site('scoped-session',$1::jsonb) as result",[JSON.stringify(payload)]);
  assert.equal((await save()).rows[0].result,null,'The existing site belongs to purchase 123');
  assert.equal((await db.query<any>('select title from public_resume_sites')).rows[0].title,'Edited title');
  await db.exec("update profile_sessions set authorized_payment_ids=array['123','124'] where token_hash='scoped-session'");
  assert.equal((await save()).rows[0].result.title,'Scoped title');
  await db.query("insert into profile_sessions(profile_id,token_hash,expires_at) values($1,'old-unscoped',now()+interval '1 hour')",[profileId]);
  await db.exec(fs.readFileSync('supabase/migrations/202610080004_profile_capabilities.sql','utf8'));
  assert((await db.query<any>("select revoked_at from profile_sessions where token_hash='old-unscoped'")).rows[0].revoked_at);
  assert.equal((await db.query<any>("select revoked_at from profile_sessions where token_hash='scoped-session'")).rows[0].revoked_at,null);
});
await test('anonymous/authenticated callers cannot reconcile payments or provision profiles', async () => {
  for(const role of ['anon','authenticated']) {
    await db.exec('set role '+role);
    await assert.rejects(()=>reconcile({id:'123'})); await assert.rejects(()=>provision(randomUUID()));
    await assert.rejects(()=>db.query("select configure_profile_pin('forged','forged','forged')"));
    await assert.rejects(()=>db.query("select get_paid_public_resume_site('controlled-site')"));
    await assert.rejects(()=>db.query("select save_authorized_resume_site(null,'{}'::jsonb,null)"));
    await assert.rejects(()=>db.query('select resolve_verified_profile($1,$2,$3)',[randomUUID(),'controlled@example.invalid','Forged']));
    await db.exec('reset role');
  }
});
await db.exec(fs.readFileSync('supabase/migrations/202610080005_site_entitlements.sql','utf8'));
await test('public sites require the paid product, snapshot and identity; refunds revoke both entry points', async () => {
  const resume=(await db.query<any>("select * from user_resumes where payment_id='124'")).rows[0];
  const authId=randomUUID();
  await db.query('update user_profiles set auth_user_id=$1 where id=$2',[authId,resume.profile_id]);
  const payload={published_resume_id:resume.id,slug:'controlled-site',is_published:true,title:'Authorized title',resume_snapshot:{forged:true}};
  const save=(id=authId)=>db.query<any>('select save_auth_resume_site($1,$2,$3::jsonb) as result',[resume.profile_id,id,JSON.stringify(payload)]);
  const read=()=>db.query<any>("select get_paid_public_resume_site('controlled-site') as result");
  assert.equal((await save(randomUUID())).rows[0].result,null);
  const site=(await save()).rows[0].result;
  assert.equal(site.title,'Authorized title');assert.deepEqual(site.resume_snapshot,snapshot,'Browser payload cannot replace the paid snapshot');
  assert.equal((await read()).rows[0].result.title,'Authorized title');
  await db.query("update transactions set product='pdf_only' where id=$1",[resume.transaction_id]);
  assert.equal((await save()).rows[0].result,null);assert.equal((await read()).rows[0].result,null);
  await db.query("update transactions set product='pdf_plus_site' where id=$1",[resume.transaction_id]);
  await db.query("update user_resumes set resume_snapshot='{}' where id=$1",[resume.id]);
  assert.equal((await save()).rows[0].result,null);assert.equal((await read()).rows[0].result,null);
  await db.query('update user_resumes set resume_snapshot=$1 where id=$2',[JSON.stringify(snapshot),resume.id]);
  await db.query("update transactions set status='failed' where id=$1",[resume.transaction_id]);
  assert.equal((await save()).rows[0].result,null);assert.equal((await read()).rows[0].result,null);
  assert.equal((await db.query<any>("select save_pin_resume_site('scoped-session',$1::jsonb) as result",[JSON.stringify(payload)])).rows[0].result,null);
  assert.equal((await db.query<any>('select title from public_resume_sites')).rows[0].title,'Authorized title','A rejected publication leaves previous edits intact');
});
await test('verified profile binding is idempotent and a second identity cannot overwrite ownership', async () => {
  const first=randomUUID(), second=randomUUID(), email='identity@example.invalid';
  const bind=(id:string)=>db.concurrentQuery<any>('select resolve_verified_profile($1,$2,$3) as result',[id,email,'Controlled identity']);
  const results=await Promise.all(Array.from({length:20},()=>bind(first)));
  assert(results.every(row=>row.rows[0].result.auth_user_id===first));
  assert.equal((await db.query('select id from user_profiles where email=$1',[email])).rows.length,1);
  assert.equal((await bind(second)).rows[0].result,null);
  assert.equal((await bind(first)).rows[0].result.auth_user_id,first);
});
await db.close();
console.log(`payment-reconciliation: ${checks} scenarios passed`);
