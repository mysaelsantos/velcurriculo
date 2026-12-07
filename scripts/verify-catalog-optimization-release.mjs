import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const root=process.cwd(),manifest=JSON.parse(await fs.readFile(path.join(root,'artifacts/catalog-optimization-release-20261101.json'),'utf8'));
try{process.loadEnvFile(path.join(root,'.env.local'));}catch{}
const secrets=Object.entries(process.env).filter(([key,value])=>/SERVICE_ROLE|SECRET|TOKEN|PASSWORD|API_KEY|ENCRYPTION/.test(key)&&typeof value==='string'&&value.length>=16).map(([,value])=>Buffer.from(value));
for(const [file,expected] of Object.entries(manifest.files)){
 const bytes=await fs.readFile(path.join(manifest.stage,file));assert.equal(createHash('sha256').update(bytes).digest('hex'),expected,'release_changed:'+file);
 assert(!secrets.some(secret=>bytes.includes(secret)),'secret_in_release:'+file);
}
console.log(JSON.stringify({stage:manifest.stage,verifiedFiles:Object.keys(manifest.files).length,knownSecretsFound:0,sourceFingerprint:manifest.sourceFingerprint}));
