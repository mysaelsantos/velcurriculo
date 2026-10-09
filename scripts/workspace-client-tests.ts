import assert from 'node:assert/strict';
import {shareWorkspaceResume} from '../services/workspaceTools.js';
const origin='http://127.0.0.1:3005',code='c'.repeat(32);
(globalThis as any).window={location:{origin}};
let response:any;
globalThis.fetch=(async(url:any,init:any)=>{
 assert.equal(url,'/api/profile?route=workspace-share');assert.equal(init.credentials,'same-origin');
 return new Response(JSON.stringify(response),{status:200,headers:{'Content-Type':'application/json'}});
}) as typeof fetch;
const resume:any={personalInfo:{name:'Controlled test'},style:{template:'template-modern',color:'#002e9e'}};
const until=new Date(Date.now()+7*86400000).toISOString();
for(const base of [origin,'https://velcurriculo.com.br']){
 response={url:base+'/?ui=vel#continuar='+code,expiresAt:until};assert.deepEqual(await shareWorkspaceResume(resume),response);
}
for(const invalid of ['https://external.invalid/?ui=vel#continuar='+code,'https://user:password@velcurriculo.com.br/?ui=vel#continuar='+code,origin+'/unexpected?ui=vel#continuar='+code,origin+'/?ui=vel&secret=unexpected#continuar='+code,'http://localhost:9999/?ui=vel#continuar='+code,'javascript:alert(1)',origin+'/?ui=vel#continuar=short']){
 response={url:invalid,expiresAt:until};await assert.rejects(()=>shareWorkspaceResume(resume),/Link indisponível/);
}
for(const invalid of [null,{},[],{url:origin+'/?ui=vel#continuar='+code,expiresAt:'invalid'}]){
 response=invalid;await assert.rejects(()=>shareWorkspaceResume(resume));
}
console.log('PASS canonical production and current local origins; reject foreign origins, credentials, wrong paths, query data, ports, malformed links and malformed response metadata');
