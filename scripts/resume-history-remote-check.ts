import {loadEnv} from 'vite';
import {mkdirSync,writeFileSync} from 'node:fs';
const env={...loadEnv('development',process.cwd(),''),...process.env};
const base=env.SUPABASE_URL||env.VITE_SUPABASE_URL;
const service=env.SUPABASE_SERVICE_ROLE_KEY,pub=env.VITE_SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_ANON_KEY;
if(!base||!service||!pub)throw Error('Supabase configuration missing.');
const checks=[];
for(const [resource,key,expected]of[
 ['resume_conversations?select=id,profile_id,payment_id,flow_state&limit=0',service,200],
 ['render_tokens?select=authorized_snapshot,source_resume_hash&limit=0',service,200],
 ['resume_conversations?select=id&limit=0',pub,403],
 ['render_tokens?select=authorized_snapshot&limit=0',pub,403],
]as const){
 const response=await fetch(new URL('/rest/v1/'+resource,base),{headers:{apikey:key,Authorization:'Bearer '+key}});
 const data=await response.json().catch(()=>null);
 const passed=expected===403?[401,403].includes(response.status)&&data?.code==='42501':response.status===expected;
 checks.push({resource,status:response.status,expected,passed,code:data?.code||null});
}
mkdirSync('artifacts/resume-history',{recursive:true});
writeFileSync('artifacts/resume-history/database-checks.json',JSON.stringify({checkedAt:new Date().toISOString(),checks},null,2));
console.log(JSON.stringify(checks));
if(checks.some(c=>!c.passed))process.exit(1);
