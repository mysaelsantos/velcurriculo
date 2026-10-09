import fs from 'node:fs';
import {loadEnv} from 'vite';
const env={...loadEnv('development',process.cwd(),''),...process.env};
const secrets=Object.entries(env).filter(([key,value])=>/SECRET|TOKEN|SERVICE_ROLE|DATABASE_URL|ENCRYPTION_KEY|API_KEY/.test(key)&&!key.startsWith('VITE_')&&value&&value.length>=20);
const findings:Array<{url:string;kind:string}>=[],checked:Array<{url:string;status:number}>=[];
const origin='https://velcurriculo.com.br',queue=[origin+'/'],seen=new Set<string>();
function scan(value:string,url:string){
 for(const [key,secret]of secrets)if(value.includes(secret!))findings.push({url,kind:'configured:'+key});
 if(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bsbp_[a-f0-9]{40}\b|\bsk-proj-[A-Za-z0-9_-]{40,}|\bAPP_USR-\d{8,}-\d{6,}-[A-Za-z0-9]{20,}/.test(value))findings.push({url,kind:'private-key-or-provider-token'});
 for(const jwt of value.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)||[]){try{if(JSON.parse(Buffer.from(jwt.split('.')[1],'base64url').toString()).role==='service_role')findings.push({url,kind:'service-role-jwt'});}catch{}}
}
while(queue.length&&seen.size<150){
 const url=queue.shift()!;if(seen.has(url))continue;seen.add(url);
 const response=await fetch(url,{signal:AbortSignal.timeout(20_000)});checked.push({url,status:response.status});
 if(response.status!==200)continue;
 const value=await response.text();scan(value,url);
 for(const match of value.matchAll(/["']([^"'\s<>]+\.(?:js|css))["']/g)){
  const candidate=new URL(match[1].startsWith('assets/')?'/'+match[1]:match[1],url);
  if(candidate.origin===origin&&!seen.has(candidate.href))queue.push(candidate.href);
 }
 for(const match of value.matchAll(/sourceMappingURL=([^\s*]+)/g)){
  const candidate=new URL(match[1],url);if(candidate.origin===origin&&!seen.has(candidate.href))queue.push(candidate.href);
 }
}
for(const resource of ['/.env','/.env.local','/.git/config','/server/supabase/serverClient.ts','/supabase/.temp/pooler-url','/api/create-pix-payment.ts']){
 const url=origin+resource,response=await fetch(url,{signal:AbortSignal.timeout(15_000)}),value=await response.text();scan(value,url);
 checked.push({url,status:response.status});
 if(response.status===200&&!response.headers.get('content-type')?.includes('text/html'))findings.push({url,kind:'unexpected-private-path-content'});
}
const report={checkedAt:new Date().toISOString(),origin,checked,findings,limits:['Only reachable public JS/CSS and selected private paths; cannot prove absence of every possible leak.','Public Supabase publishable/anon keys and Firebase client identifiers are not treated as server secrets.']};
fs.mkdirSync('../artifacts/security-validation',{recursive:true});fs.writeFileSync('../artifacts/security-validation/public-bundle-audit.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({checked:checked.length,findings}));if(findings.length)process.exitCode=1;
