/** Snapshot this workspace for deployment with only the selected model; no deletion of lab assets. */
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=process.cwd(),manifest=JSON.parse(fs.readFileSync('public/models/vel-intent/manifest.json','utf8'));
if(!/^[a-z0-9-]+$/.test(manifest.model))throw Error('Invalid model name');
const stage=path.join(root,'artifacts',`intent-deploy-${Date.now()}`);fs.mkdirSync(stage,{recursive:true});
const listed=spawnSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{encoding:'utf8',maxBuffer:100_000_000});if(listed.status!==0)throw Error('Cannot list workspace files');
const revision=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'});if(revision.status!==0)throw Error('Cannot identify source commit');
const hashes={};
function copy(relative){
 const source=path.resolve(root,relative),target=path.resolve(stage,relative);
 if(!source.startsWith(root+path.sep)||!target.startsWith(stage+path.sep))throw Error('Path escapes workspace');
 if(!fs.existsSync(source)||!fs.statSync(source).isFile())return;
 fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(source,target);hashes[relative]=createHash('sha256').update(fs.readFileSync(target)).digest('hex');
}
for(const relative of new Set(listed.stdout.split('\0').filter(Boolean))){
 if(/^(?:\.env(?:\.|$)|\.secrets\/|artifacts\/|node_modules\/|dist\/|\.git\/|\.vercel\/|whisper-lab\/|pip-[^/]+\/)|(?:^|\/)__pycache__\/|\.log$/.test(relative))continue;
 copy(relative);
}
copy('.vercel/project.json');copy('public/models/vel-intent/manifest.json');
for(const [relative,expected]of Object.entries(manifest.files)){
 if(relative.includes('..')||path.isAbsolute(relative))throw Error('Invalid asset path');
 const asset=`public/models/vel-intent/${manifest.model}/${relative}`;copy(asset);if(hashes[asset]!==expected)throw Error('Asset hash mismatch: '+relative);
}
fs.writeFileSync(path.join(stage,'public','intent-release.json'),JSON.stringify({sourceCommit:revision.stdout.trim(),model:manifest.model,experimental:true,createdAt:new Date().toISOString(),measurementVersion:2,workspaceDiagnostics:true,publicDiagnostics:false,voiceModes:['dictation','conversation'],usagePanel:true,aiSessionToggle:true,collectionRemovalVersion:1,automaticPreparation:true,preparationRecoveryVersion:1}));
for(const [relative,expected]of Object.entries(hashes))if(createHash('sha256').update(fs.readFileSync(path.join(root,relative))).digest('hex')!==expected)throw Error('Workspace changed while preparing deployment: '+relative);
fs.writeFileSync(path.join(root,'artifacts','intent-deploy-snapshot.json'),JSON.stringify({stage,model:manifest.model,files:hashes},null,2));
console.log(JSON.stringify({stage,model:manifest.model,files:Object.keys(hashes).length,modelBytes:manifest.assetBytes}));
