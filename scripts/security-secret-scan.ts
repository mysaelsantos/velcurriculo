import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { loadEnv } from 'vite';
const env=loadEnv('development',process.cwd(),'');
const secrets=Object.entries({...env,...process.env}).filter(([key,value])=>/SECRET|TOKEN|SERVICE_ROLE|DATABASE_URL|ENCRYPTION_KEY/.test(key)&&value&&value.length>=20&&!key.startsWith('VITE_')) as Array<[string,string]>;
const hits:Array<{file:string;kind:string}>=[];
function scan(bytes:Buffer,label:string){
 const value=bytes.toString('utf8');
 for(const[key,secret]of secrets)if(value.includes(secret))hits.push({file:label,kind:'configured:'+key});
 if(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(value))hits.push({file:label,kind:'private_key'});
 if(/\b(?:sk-proj-[A-Za-z0-9_-]{40,}|APP_USR-\d{8,}-\d{6,}-[A-Za-z0-9]{20,})/.test(value))hits.push({file:label,kind:'provider_key_pattern'});
 for(const jwt of value.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)||[]){
  try{if(JSON.parse(Buffer.from(jwt.split('.')[1],'base64url').toString()).role==='service_role'){hits.push({file:label,kind:'service_role_jwt'});break;}}catch{}
 }
}
function git(args:string[]){const result=spawnSync('git',args,{maxBuffer:200_000_000});if(result.status!==0)throw new Error('Não foi possível concluir a leitura do Git.');return result.stdout;}
const tracked=git(['ls-files','-z']).toString().split('\0').filter(Boolean);
const untracked=git(['ls-files','--others','--exclude-standard','-z']).toString().split('\0').filter(Boolean);
for(const file of new Set([...tracked,...untracked]))if(fs.existsSync(file)&&fs.statSync(file).isFile())scan(fs.readFileSync(file),file);
function tree(dir:string){if(!fs.existsSync(dir))return;for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=dir+'/'+e.name;if(e.isDirectory())tree(p);else scan(fs.readFileSync(p),p);}}
for(const dir of ['api','server','services','portal-ui','dist'])tree(dir);
scan(git(['log','--all','-p','--format=','--','.',' :(exclude)package-lock.json'.trim()]),'git-history');
const report={trackedFiles:tracked.length,untrackedFiles:untracked.length,historyChecked:true,publishedBuildChecked:fs.existsSync('dist'),findings:[...new Map(hits.map(hit=>[hit.file+hit.kind,hit])).values()]};
fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/secret-scan.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
if(report.findings.length)process.exitCode=1;
