import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {loadEnv} from 'vite';
const env={...loadEnv('development',process.cwd(),''),...process.env},origin=env.PROFILE_TEST_ORIGIN||'http://127.0.0.1:3005';
if(!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(origin)||!env.WORKSPACE_TEST_ENTRY)throw new Error('Explicit local origin and internal test entry required.');
if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)throw new Error('Server database configuration required.');
const resume={personalInfo:{name:'Controlled Commercial Review',email:'controlled-commercial@example.invalid',jobTitle:'Controlled test'},summary:'Controlled non-personal integration fixture.',experiences:[],education:[],courses:[],languages:[],skills:['Controlled fixture'],style:{template:'template-modern',color:'#002e9e'}};
let tokenHash='';
async function post(path:string,body:unknown,cookie=''){
 const response=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 const data=await response.json();return {response,data};
}
async function row(method:string,body?:unknown){
 assert.match(tokenHash,/^[a-f0-9]{64}$/);
 return fetch(env.SUPABASE_URL+'/rest/v1/wa_links_site?token_hash=eq.'+tokenHash,{method,headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY!,Authorization:'Bearer '+env.SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
}
try{
 const entry=await post('/api/profile?route=workspace-entry',{entry:env.WORKSPACE_TEST_ENTRY});assert.equal(entry.response.status,200);
 const cookie=entry.response.headers.get('set-cookie')?.split(';')[0];assert(cookie);
 const created=await post('/api/profile?route=workspace-share',{resume},cookie);assert.equal(created.response.status,200);
 const url=new URL(created.data.url),codigo=url.hash.slice('#continuar='.length);assert.equal(url.origin,origin);assert.match(codigo,/^[A-Za-z0-9_-]{32}$/);assert.equal(url.search,'?ui=vel');
 tokenHash=createHash('sha256').update(codigo).digest('hex');
 const again=await post('/api/profile?route=workspace-share',{resume},cookie);assert.equal(again.response.status,200);assert.equal(again.data.url,created.data.url);assert.equal(again.data.expiresAt,created.data.expiresAt);
 const simultaneous=await Promise.all([post('/api/profile?route=workspace-share',{resume},cookie),post('/api/profile?route=workspace-share',{resume},cookie)]);
 for(const attempt of simultaneous){assert.equal(attempt.response.status,200);assert.equal(attempt.data.url,created.data.url);assert.equal(attempt.data.expiresAt,created.data.expiresAt);}
 const read=await post('/api/continuar',{codigo});assert.equal(read.response.status,200);assert.deepEqual(read.data.resume,resume);assert.deepEqual(read.data.commercial,{id:tokenHash,noticeVersion:1});assert.equal(read.data.downloadAuthorized,false);assert.equal(read.data.situacao,'aberto');
 const unpaid=await post('/api/profile?route=download-authorize',{resume,whatsappCode:codigo});assert.equal(unpaid.response.status,403);
 const privileged=await post('/api/profile?route=workspace-share',{resume});assert.equal(privileged.response.status,403);
 const publicKey=env.VITE_SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_ANON_KEY;assert(publicKey);
 const anonymous=await fetch(env.SUPABASE_URL+'/rest/v1/wa_links_site?select=token_hash&limit=0',{headers:{apikey:publicKey!,Authorization:'Bearer '+publicKey},signal:AbortSignal.timeout(15000)});assert([401,403].includes(anonymous.status));
 assert.equal((await row('PATCH',{expires_at:'2000-01-01T00:00:00.000Z'})).status,204);
 assert.equal((await post('/api/continuar',{codigo})).response.status,404);
 assert.equal((await post('/api/profile?route=workspace-share',{resume},cookie)).response.status,409);
 assert.equal((await post('/api/continuar',{codigo})).response.status,404,'Copying again cannot reactivate an expired link');
 console.log('PASS real private link storage and retrieval; idempotent copy; source metadata; local review URL; public database denied; no developer or paid grant to recipient; expiry; controlled fixture cleanup pending');
}finally{
 if(tokenHash){const deleted=await row('DELETE');assert.equal(deleted.status,204,'Only this controlled fixture must be removed');console.log('PASS controlled commercial fixture removed');}
}
