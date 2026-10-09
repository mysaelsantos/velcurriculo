import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import {createSecurityTestDatabase} from './security-test-database';
import { hashPin, verifyPin } from '../server/security/pins.js';
import { sealPaymentSecret, openPaymentSecret } from '../server/security/pixRequests.js';
import { sameDownloadSnapshot } from '../server/security/downloadAuthorization.js';
import { isValidResumePayload } from '../server/http/guards.js';
import { secureDatabaseConnection } from '../server/security/databaseConnection.js';
import { safeRequestError, checkAuthServiceError } from '../server/http/requestSecurity.js';
import { safeWebLink } from '../shared/webLinks.js';
import { isPublicPortalSetting } from '../shared/publicPortalSettings.js';
import publicSettingKeys from '../shared/publicPortalSettingKeys.json';

const require = createRequire(import.meta.url);
let checks = 0;
async function test(name: string, fn: () => unknown | Promise<unknown>) {
  await fn(); checks++; console.log('PASS', name);
}
process.env.PAYMENT_REQUEST_ENCRYPTION_KEY = 'controlled-test-key-never-a-live-secret';
await test('database URLs cannot disable remote TLS verification and errors never leak provider messages', () => {
  const remote=secureDatabaseConnection('postgresql://controlled:controlled@db.example.invalid/postgres?sslmode=disable&ssl=false');
  assert.deepEqual(remote.ssl,{rejectUnauthorized:true});
  assert(!remote.connectionString.includes('sslmode'));assert(!remote.connectionString.includes('ssl='));
  assert.equal(secureDatabaseConnection('postgresql://controlled:controlled@127.0.0.1/postgres').ssl,false);
  assert.equal(safeRequestError(Object.assign(new Error('private-token-controlled'),{status:503})).status,503);
  assert(!safeRequestError(Object.assign(new Error('private-token-controlled'),{status:503})).message.includes('private-token'));
  assert.throws(()=>checkAuthServiceError({status:503,name:'AuthRetryableFetchError'}),(e:any)=>e.status===503);
  assert.doesNotThrow(()=>checkAuthServiceError({status:401}));
});
await test('public links reject executable schemes while preserving normal web links', () => {
  for(const value of ['javascript:alert(1)','data:text/html,private','java\nscript:alert(1)','https://user:password@example.invalid'])assert.equal(safeWebLink(value),'');
  assert.equal(safeWebLink('linkedin.com/in/controlled'),'https://linkedin.com/in/controlled');
  assert.equal(safeWebLink('https://example.invalid/portfolio?q=ok'),'https://example.invalid/portfolio?q=ok');
});
await test('PIN has random salt, rejects plaintext and incorrect credentials', async () => {
  const a = await hashPin('654321'), b = await hashPin('654321');
  assert.notEqual(a, b); assert(await verifyPin('654321', a));
  assert.equal(await verifyPin('654320', a), false); assert.equal(await verifyPin('654321', '654321'), false);
});
await test('payment responses encrypted and tampering rejected', () => {
  const sealed = sealPaymentSecret('secret-test'); assert(!sealed.includes('secret-test'));
  assert.equal(openPaymentSecret(sealed), 'secret-test');
  const bytes = Buffer.from(sealed.slice(3), 'base64'); bytes[15] ^= 1;
  assert.throws(() => openPaymentSecret('v1:' + bytes.toString('base64')));
});
const resume: any = { personalInfo: { name: 'Controlled User', email: 'test@example.invalid' },
  style: { template: 'template-modern', color: '#002e9e' }, skills: ['Excel'] };
await test('paid snapshot tolerates presentation timestamps but rejects edits', () => {
  assert(sameDownloadSnapshot(resume, { ...resume, savedAt: 'today', whatsappPagamento: 'pago' }));
  assert(!sameDownloadSnapshot(resume, { ...resume, style: { ...resume.style, color: '#ff0000' } }));
  assert(!sameDownloadSnapshot(resume, { ...resume, personalInfo: { ...resume.personalInfo, name: 'Other User' } }));
  assert(isValidResumePayload(resume));
  assert(!isValidResumePayload({ ...resume, personalInfo: { name: {} } }));
  assert(!isValidResumePayload({ ...resume, skills: Array(101).fill('x') }));
  assert(!isValidResumePayload({...resume,skills:[{}]}));
  assert(!isValidResumePayload({...resume,experiences:[null]}));
  assert(!isValidResumePayload({...resume,education:['invalid']}));
  assert(!isValidResumePayload({...resume,qrLinks:[{url:{injected:true}}]}));
});
await test('patched formatters reject resource exhaustion and preserve normal output', () => {
  const { sprintf } = require('sprintf-js'); assert.equal(sprintf('%04d %s', 3, 'ok'), '0003 ok');
  assert.throws(() => sprintf('%999999999s', 'x'));
  assert.throws(() => sprintf('%.999999999f', 1));
  const braces = require('braces'); assert.deepEqual(braces.expand('a/{b,c}'), ['a/b', 'a/c']);
  assert.throws(() => braces('{'.repeat(3000) + 'x' + '}'.repeat(3000)));
});

const db = await createSecurityTestDatabase();
await db.exec(`create role anon; create role authenticated; create role service_role;
create table coupons(code text primary key, pin text, usage_count int default 0, commission_per_use numeric default 1, total_withdrawn numeric default 0, is_active boolean default true, max_uses int default 100, max_uses_per_user int default 1, used_by text[] default '{}');
create table coupon_redemptions(payment_id text primary key,coupon_code text,user_email text);
create table reviews(id uuid default gen_random_uuid(), author text, email text, rating int, text text, approved boolean default false, created_at timestamptz default now());
create table bug_reports(id uuid, description text);
create table withdraw_requests(id uuid default gen_random_uuid(), coupon_code text, amount numeric, pix_key text, status text default 'pending', requested_at timestamptz default now());
insert into coupons(code,pin,usage_count,commission_per_use,total_withdrawn) values('TEST','1234',10,1,0);
insert into reviews(author,email,rating,text,approved) values('Public','private@example.invalid',5,'Approved',true),('Pending','private@example.invalid',1,'Pending',false);
grant all on coupons,reviews,bug_reports to anon,authenticated;`);
await db.exec(`
grant select(pin) on coupons to anon;
create table users(id text,name text,avatar text,role text,password text,email text);
insert into users values('public','Published staff',null,'BARBER','private-password','private@example.invalid');
grant all on users to anon,authenticated;
create table store_settings(key text,value text); alter table store_settings enable row level security;
create policy settings_public on store_settings for select using(true); grant all on store_settings to anon,authenticated;
insert into store_settings values('theme.primary_color','#002e9e'),('asaas.access_token','private-token'),
 ('mercadopago.access_key','private-key'),('owner_email','private@example.invalid'),('pix_key','private-pix'),
 ('theme.access_key','private-theme-key');
create table feed_posts(id uuid primary key,status text); alter table feed_posts enable row level security;
create policy feed_public on feed_posts for select using(true); grant all on feed_posts to anon,authenticated;
insert into feed_posts values(gen_random_uuid(),'published'),(gen_random_uuid(),'draft');
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
grant usage on schema auth to anon,authenticated;
create table clients(id text,"authUserId" text); alter table clients enable row level security;
create policy clients_owned on clients for select to authenticated using("authUserId"='00000000-0000-4000-8000-000000000001'); grant select on clients to authenticated;
insert into clients values('own','00000000-0000-4000-8000-000000000001'),('other','other-auth');
create function lookup_legacy_client(p_phone text) returns jsonb language sql security definer as $$ select jsonb_agg(id) from clients $$;
`);
await db.exec(fs.readFileSync('supabase/migrations/202610050001_api_rate_limits.sql', 'utf8'));
await test('versioned migration executes in real PostgreSQL and is repeatable', async () => {
  const sql = fs.readFileSync('supabase/migrations/202610080001_security_hardening.sql', 'utf8');
  await db.exec(sql); await db.exec(sql);
  // Simulate old deployments with PUBLIC grants and overlapping permissive policies.
  await db.exec(`grant all on coupons,reviews,bug_reports to public;
    grant update(value) on store_settings to public;
    create policy old_reviews_all on reviews for select using(true);
    create policy old_clients_all on clients for all using(true) with check(true);`);
  const guards=fs.readFileSync('supabase/migrations/202610080003_permission_guards.sql','utf8');
  await db.exec(guards);await db.exec(guards);
  const catalog=fs.readFileSync('supabase/migrations/202610080007_public_settings_catalog.sql','utf8');
  await db.exec(catalog);await db.exec(catalog);
  assert.equal((await db.query<any>('select pin from coupons')).rows[0].pin, null);
});
await test('anonymous and authenticated roles cannot read credentials or self approve reviews', async () => {
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`);
    await assert.rejects(() => db.query('select * from coupons'));
    await assert.rejects(() => db.query('select pin from coupons'));
    await assert.rejects(() => db.query('select email from reviews'));
    await assert.rejects(() => db.query("insert into reviews(author,rating,text,approved) values('forged',5,'forged',true)"));
    await assert.rejects(() => db.query("update reviews set approved=true"));
    await assert.rejects(() => db.query('select * from paid_file_cache'));
    await assert.rejects(() => db.query("select api_rate_limit_check('forged',100,3600)"));
    assert.equal((await db.query('select author,rating,text from reviews')).rows.length, 1);
    await db.exec('reset role');
  }
});
await test('portal legacy grants cannot expose passwords, settings secrets, drafts or foreign clients', async () => {
  await db.exec('set role anon');
  await assert.rejects(()=>db.query('select password,email from users'));
  assert.equal((await db.query('select id,name,avatar,role from users')).rows.length,1);
  assert.equal((await db.query('select key,value from store_settings')).rows.length,1);
  assert.equal((await db.query('select * from feed_posts')).rows.length,1);
  await assert.rejects(()=>db.query("update store_settings set value='forged'"));
  await assert.rejects(()=>db.query("select lookup_legacy_client('arbitrary-phone')"));
  await db.exec('reset role; set role authenticated');
  assert.deepEqual((await db.query<any>("select lookup_legacy_client('controlled') as result")).rows[0].result,['own']);
  await db.exec('reset role');
});
await test('database and API public settings catalogs agree and preserve duplicate sections', async () => {
  for(const key of [...publicSettingKeys,'hero_2.title','sections.hero_2_visible','sections.booking_visible',
    'hero_2.access_key','theme.access_key','hero_0001.title','owner_email','pix_key','unknown.setting']) {
    const allowed=(await db.query<any>('select is_public_portal_setting($1) as allowed',[key])).rows[0].allowed;
    assert.equal(allowed,isPublicPortalSetting(key),key);
  }
  await db.exec("alter table store_settings add column internal_note text; grant select(internal_note) on store_settings to public;");
  await db.exec(fs.readFileSync('supabase/migrations/202610080007_public_settings_catalog.sql','utf8'));
  for (const role of ['anon','authenticated']) {
    await db.exec('set role '+role);
    assert.deepEqual((await db.query<any>('select key from store_settings')).rows.map(row=>row.key),['theme.primary_color']);
    await assert.rejects(()=>db.query('select internal_note from store_settings'));
    await db.exec('reset role');
  }
});
await test('shared rate counter admits exactly the budget under simultaneous requests', async () => {
  const results = await Promise.all(Array.from({length: 30}, () => db.concurrentQuery<{ok:boolean}>("select api_rate_limit_check('race',7,3600) as ok")));
  assert.equal(results.filter(r => r.rows[0].ok).length, 7);
  await db.exec("update api_rate_limits set janela = now()-interval '2 hours' where chave='race'");
  assert.equal((await db.query<any>("select api_rate_limit_check('race',7,3600) as ok")).rows[0].ok, true);
});
await test('failed authentication counted, normal checks do not consume allowance', async () => {
  for (let i=0;i<10;i++) assert.equal((await db.query<any>("select check_auth_failures('ip:x','pair:x',100,2) as ok")).rows[0].ok,true);
  await db.exec("select record_auth_failure('pair:x'); select record_auth_failure('pair:x');");
  assert.equal((await db.query<any>("select check_auth_failures('ip:x','pair:x',100,2) as ok")).rows[0].ok,false);
  assert.equal((await db.query<any>("select check_auth_failures('ip:x','pair:y',100,2) as ok")).rows[0].ok,true);
});
await test('coupon retries consume once and conflicting coupon cannot consume same payment', async () => {
  await db.exec("insert into coupons(code) values('FIRST'),('SECOND')");
  const results=await Promise.all(Array.from({length:20},()=>db.concurrentQuery<any>("select redeem_coupon_usage('FIRST','controlled@example.invalid','same-payment') as ok")));
  assert(results.every(result=>result.rows[0].ok));
  assert.equal((await db.query<any>("select usage_count from coupons where code='FIRST'")).rows[0].usage_count,1);
  assert.equal((await db.query<any>("select redeem_coupon_usage('SECOND','controlled@example.invalid','same-payment') as ok")).rows[0].ok,false);
  assert.equal((await db.query<any>("select usage_count from coupons where code='SECOND'")).rows[0].usage_count,0);
});
await test('render cache has a single owner and finalized files cannot be regenerated', async () => {
  const claims = await Promise.all(Array.from({length:20}, () => db.concurrentQuery<any>('select claim_paid_file_cache($1,$2) as ok',['cache',randomUUID()])));
  assert.equal(claims.filter(r=>r.rows[0].ok).length,1);
  await db.exec("update paid_file_cache set files='[]',lease_until=now()-interval '1 hour'");
  assert.equal((await db.query<any>('select claim_paid_file_cache($1,$2) as ok',['cache',randomUUID()])).rows[0].ok,false);
});
await test('Pix retries retain reference, only one owner and reject different snapshot', async () => {
  const reference = randomUUID();
  const call = (fingerprint='original') => db.concurrentQuery<any>('select claim_pix_request($1,$2,$3,$4,$5) as ok',['pix',fingerprint,randomUUID(),reference,'encrypted']);
  const results=await Promise.all(Array.from({length:20},()=>call()));
  assert.equal(results.filter(r=>r.rows[0].ok).length,1);
  await db.exec("update payment_requests set lease_until=now()-interval '1 hour'");
  assert.equal((await call('changed')).rows[0].ok,false);
  assert.equal((await call()).rows[0].ok,true);
  assert.equal((await db.query<any>('select external_reference from payment_requests')).rows[0].external_reference,reference);
});
await test('withdrawal reservation and duplicate rejection are atomic (controlled Friday clock)', async () => {
  // Only replace the weekday expression in this isolated database, never in the real migration.
  const sql=fs.readFileSync('supabase/migrations/202610080001_security_hardening.sql','utf8').replace("extract(isodow from now() at time zone 'America/Sao_Paulo')",'5');
  await db.exec(sql);
  const results=await Promise.all(Array.from({length:12},()=>db.concurrentQuery<any>("select request_affiliate_withdraw('TEST','controlled-key') as result")));
  assert.equal(results.filter(r=>r.rows[0].result.ok).length,1);
  assert.equal((await db.query<any>('select count(*)::int as count from withdraw_requests')).rows[0].count,1);
});
await db.close();
console.log(`security-hardening: ${checks} scenarios passed; no live payments or database writes.`);
