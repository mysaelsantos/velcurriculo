import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {PAID_ENGINE_VERSION} from '../server/supabase/paidFileCache.js';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-key-never-used-remotely';
process.env.NODE_ENV='test';delete process.env.VERCEL;
const entry='314159',codeHash=createHash('sha256').update(entry).digest('hex'),sessionSecret='a'.repeat(64);
process.env.INTERNAL_WORKSPACE_CODE_HASH=codeHash;process.env.INTERNAL_WORKSPACE_SESSION_SECRET=sessionSecret;
let limited=false,rotateDuringRender=false,cacheCalls=0,limiterUnavailable=false,loginLimited=false,recordedFailures=0;
let shareUnavailable=false;
const sharedRows=new Map<string,any>();
const resume={personalInfo:{name:'Controlled Operator',email:'owner@example.invalid'},style:{template:'template-modern',color:'#002e9e'},skills:['Excel']};
const resumeHash=createHash('sha256').update(JSON.stringify({personalInfo:{email:'owner@example.invalid',name:'Controlled Operator'},skills:['Excel'],style:{color:'#002e9e',template:'template-modern'}})).digest('hex');
const cacheFormats=Object.fromEntries(['pdf','png','docx'].map(format=>[createHash('sha256').update(PAID_ENGINE_VERSION+':'+resumeHash+':'+format).digest('hex'),format]));
globalThis.fetch=(async(input:any,init:RequestInit={})=>{
 const url=new URL(String(input));assert.equal(url.hostname,'controlled.supabase.invalid','No live services may be called');
 const json=(value:any,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
 if(url.pathname.endsWith('/rpc/api_rate_limit_check'))return limiterUnavailable?json({message:'Controlled outage'},503):json(!limited);
 if(url.pathname.endsWith('/rpc/check_auth_failures'))return json(!loginLimited);
 if(url.pathname.endsWith('/rpc/record_auth_failure')){recordedFailures++;return json(null);}
 if(url.pathname.endsWith('/wa_links_site')){
  if(shareUnavailable)return json({message:'Controlled storage outage'},503);
  const body=typeof init.body==='string'?JSON.parse(init.body):null;
  if(init.method==='POST'){assert.equal(body.conversation_id,null);assert.equal(body.etapas.origem,'comercial');assert.equal(body.etapas.noticeVersion,1);assert.match(String(new Headers(init.headers).get('prefer')||''),/resolution=ignore-duplicates/);if(!sharedRows.has(body.token_hash))sharedRows.set(body.token_hash,body);return json(null,201);}
  const key=url.searchParams.get('token_hash')?.replace(/^eq\./,''),row=sharedRows.get(key||'');
  if(init.method==='PATCH'){if(row)Object.assign(row,body);return json(null);}
  const after=url.searchParams.get('expires_at')?.replace(/^gt\./,'');
  return json(row&&(!after||Date.parse(row.expires_at)>Date.parse(after))?[row]:[]);
 }
 if(url.pathname.endsWith('/rpc/claim_paid_file_cache')){cacheCalls++;return json(false);}
 if(url.pathname.endsWith('/paid_file_cache')){
  const format=cacheFormats[url.searchParams.get('cache_key')!.replace(/^eq\./,'')];assert(format);
  return json([{files:[{format,fileName:'controlled.'+format,storagePath:'controlled/'+format}],page_count:1}]);
 }
 if(url.pathname.includes('/storage/v1/object/sign/')){
  if(rotateDuringRender)process.env.INTERNAL_WORKSPACE_SESSION_SECRET='b'.repeat(64);
  return json({signedURL:'/object/sign/pdf-renders/controlled/file?token=controlled'});
 }
 throw new Error('Unexpected identity, payment, entitlement or database operation: '+url.pathname);
}) as typeof fetch;
const {default:handler}=await import('../api/profile.js');
async function call(route:string,patch:any={},cookie='',method='POST',headers:any={}){
 const response:any={statusCode:200,body:null,headers:{} as Record<string,any>,setHeader(key:string,value:any){this.headers[key]=value;},status(status:number){this.statusCode=status;return this;},json(body:any){this.body=body;return this;}};
 await handler({method,headers:{...headers,...(cookie?{cookie}:{})},query:{route},body:{entry,resume,format:'json',...patch}} as any,response);return response;
}
assert.equal((await call('workspace-entry',{entry:'000000'})).statusCode,404);
assert.equal((await call('workspace-entry',{},'', 'GET')).statusCode,405);
const started=await call('workspace-entry');assert.equal(started.statusCode,200);assert.deepEqual(Object.keys(started.body),['expiresAt']);
const cookie=started.headers['Set-Cookie'].split(';')[0];assert.match(started.headers['Set-Cookie'],/HttpOnly; SameSite=Strict; Max-Age=900/);
assert(!started.headers['Set-Cookie'].includes(codeHash));assert(!JSON.stringify(started.body).includes(cookie));
for(const value of ['',cookie.slice(0,-2)+'zz','vel_workspace=forged']){
 const denied=await call('workspace-export',{role:'owner',isDevModeActive:true,paid:true,entry},value);assert.equal(denied.statusCode,403);assert(!denied.body.files&&!denied.body.json);
}
assert.equal(cacheCalls,0,'No session or forged state cannot prepare files');
for(const format of ['pdf','png','docx']){const result=await call('workspace-export',{format},cookie);assert.equal(result.statusCode,200);assert.equal(result.body.files[0].format,format);}
assert.deepEqual(JSON.parse((await call('workspace-export',{},cookie)).body.json),resume);
assert.equal((await call('workspace-export',{resume:{...resume,experiences:[null]}},cookie)).statusCode,400);
assert.equal((await call('workspace-export',{format:'exe'},cookie)).statusCode,400);
// A workspace grant cannot become a customer payment or an administrative login.
assert.notEqual((await call('download-authorize',{},cookie)).statusCode,200);
assert.equal((await call('workspace-share')).statusCode,403);
assert.equal((await call('workspace-share',{resume:{...resume,personalInfo:{name:''}}},cookie)).statusCode,400);
assert.equal((await call('workspace-share',{resume:{...resume,personalInfo:{...resume.personalInfo,profilePicture:'https://external.invalid/photo.png'}}},cookie)).statusCode,400);
const shared=await call('workspace-share',{},cookie,'POST',{host:'127.0.0.1:3005'});assert.equal(shared.statusCode,200);
const link=new URL(shared.body.url),code=link.hash.slice('#continuar='.length);assert.equal(link.origin,'http://127.0.0.1:3005');assert.equal(link.search,'?ui=vel');assert.match(code,/^[A-Za-z0-9_-]{32}$/);
assert(!shared.body.url.includes(resume.personalInfo.email));assert.equal(sharedRows.size,1);assert.equal([...sharedRows.values()][0].token_hash,createHash('sha256').update(code).digest('hex'));assert(!JSON.stringify([...sharedRows.values()]).includes(code));
const actualNow=Date.now;let retry:any;
try{Date.now=()=>actualNow()+5000;retry=await call('workspace-share',{},cookie,'POST',{host:'127.0.0.1:3005'});}finally{Date.now=actualNow;}
assert.equal(retry.body.url,shared.body.url);assert.equal(sharedRows.size,1,'Retries do not create duplicate links');
assert.equal(retry.body.expiresAt,shared.body.expiresAt,'Copying again must preserve the original link deadline');
const changed=await call('workspace-share',{resume:{...resume,summary:'Updated proposal'}},cookie);assert.notEqual(changed.body.url,shared.body.url);assert.equal(sharedRows.size,2);
const customer=await call('whatsapp-continuar',{codigo:code});assert.equal(customer.statusCode,200);assert.deepEqual(customer.body.resume,resume);assert.equal(customer.body.commercial.noticeVersion,1);assert.equal(customer.body.situacao,'aberto');assert.equal(customer.body.downloadAuthorized,false);assert(!JSON.stringify(customer.body).includes(sessionSecret));
assert.equal((await call('download-authorize',{whatsappCode:code})).statusCode,403,'A commercial proposal never grants a paid download');
assert.equal((await call('workspace-export',{},'')).statusCode,403,'A recipient never receives the developer session');
assert.equal((await call('whatsapp-continuar',{codigo:code.slice(0,-1)+(code.endsWith('A')?'B':'A')})).statusCode,404);
const sharedRow=sharedRows.get(createHash('sha256').update(code).digest('hex'));sharedRow.expires_at='2000-01-01T00:00:00.000Z';assert.equal((await call('whatsapp-continuar',{codigo:code})).statusCode,404);
assert.equal((await call('workspace-share',{},cookie)).statusCode,409,'Copying cannot reactivate an expired or revoked link');
shareUnavailable=true;assert.equal((await call('workspace-share',{},cookie)).statusCode,503);shareUnavailable=false;
function signedCookie(claims:unknown){const payload=Buffer.from(JSON.stringify(claims)).toString('base64url');return 'vel_workspace='+payload+'.'+createHmac('sha256',Buffer.from(sessionSecret,'hex')).update('workspace/v1:'+codeHash+':'+payload).digest('base64url');}
const now=Math.floor(Date.now()/1000),id='c'.repeat(32);
for(const claims of [{v:1,exp:now-1,id},{v:2,exp:now+60,id},{v:1,exp:now+3600,id},{v:1,exp:now+60,id:'invalid'},null])assert.equal((await call('workspace-export',{},signedCookie(claims))).statusCode,403);
process.env.INTERNAL_WORKSPACE_CODE_HASH='0'.repeat(64);assert.equal((await call('workspace-export',{},cookie)).statusCode,403);process.env.INTERNAL_WORKSPACE_CODE_HASH=codeHash;
rotateDuringRender=true;assert.equal((await call('workspace-export',{format:'pdf'},cookie)).statusCode,403);rotateDuringRender=false;process.env.INTERNAL_WORKSPACE_SESSION_SECRET=sessionSecret;
limited=true;assert.equal((await call('workspace-export',{},cookie)).statusCode,429);limited=false;
limiterUnavailable=true;assert.equal((await call('workspace-export',{},cookie)).statusCode,503);limiterUnavailable=false;
// Exercise trusted proxy production limits, not only the local-development branch.
process.env.NODE_ENV='production';const ip={'x-forwarded-for':'203.0.113.44'};
assert.equal((await call('workspace-entry')).statusCode,503);
const production=await call('workspace-entry',{},'','POST',ip);assert.equal(production.statusCode,200);assert.match(production.headers['Set-Cookie'],/^__Host-vel_workspace=.*; Secure$/);
assert.equal((await call('workspace-export',{},production.headers['Set-Cookie'].split(';')[0],'POST',ip)).statusCode,200);
const prodShare=await call('workspace-share',{},production.headers['Set-Cookie'].split(';')[0],'POST',{...ip,host:'localhost:3005'});assert.equal(new URL(prodShare.body.url).origin,'https://velcurriculo.com.br','Production does not trust a spoofed Host for customer links');
loginLimited=true;assert.equal((await call('workspace-entry',{},'','POST',ip)).statusCode,429);loginLimited=false;
assert.equal((await call('workspace-entry',{entry:'000000'},'','POST',ip)).statusCode,404);assert.equal(recordedFailures,2);
process.env.NODE_ENV='test';delete process.env.INTERNAL_WORKSPACE_SESSION_SECRET;assert.equal((await call('workspace-entry')).statusCode,503);
console.log('PASS code-only entry; HttpOnly signed session; PDF/PNG/DOCX/JSON; forged/expired/wrong-scope sessions; code/key rotation and mid-render revocation; invalid payload; shared limits and outage; production Secure cookie and trusted IP; failed-attempt counters; no identity, payment or entitlement mutation');
