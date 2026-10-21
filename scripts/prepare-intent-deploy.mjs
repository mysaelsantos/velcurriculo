/** Snapshot this workspace for deployment with the selected and immutable legacy model assets; no deletion of lab assets. */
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
const initialList=[...new Set(listed.stdout.split('\0').filter(Boolean))].sort();
function copy(relative){
 const source=path.resolve(root,relative),target=path.resolve(stage,relative);
 if(!source.startsWith(root+path.sep)||!target.startsWith(stage+path.sep))throw Error('Path escapes workspace');
 if(!fs.existsSync(source)||!fs.statSync(source).isFile())return;
 if(!fs.realpathSync(source).startsWith(fs.realpathSync(root)+path.sep))throw Error('Source symlink escapes workspace');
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
for(const entry of Object.values(manifest.catalogs||{})){
 if(!entry||typeof entry.path!=='string'||entry.path.includes('..')||entry.path.includes('\\')||!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.-]+)+$/.test(entry.path)||!/^([a-f0-9]{64})$/.test(entry.sha256))throw Error('Invalid catalog asset');
 const asset=`public/models/vel-intent/${entry.path}`;copy(asset);if(hashes[asset]!==entry.sha256)throw Error('Catalog asset hash mismatch');
}
// Retain previously published immutable model paths for already-open clients.
const extractionManifest='public/models/vel-intent/extraction/manifest.json';
if(fs.existsSync(extractionManifest)){
 const extraction=JSON.parse(fs.readFileSync(extractionManifest,'utf8'));
 if(extraction.version!==1||!/^ptbr-slots-[a-f0-9]{16}$/.test(extraction.encoder)||!/^extraction\/slots-[a-f0-9]{16}\.json$/.test(extraction.path)||!/^[a-f0-9]{64}$/.test(extraction.sha256))throw Error('Invalid extraction model manifest');
 copy(extractionManifest);const head='public/models/vel-intent/'+extraction.path;copy(head);if(hashes[head]!==extraction.sha256)throw Error('Extraction head hash mismatch');
 for(const [relative,expected]of Object.entries(extraction.encoderFiles||{})){
  if(relative.includes('..')||relative.includes('\\')||path.isAbsolute(relative)||!/^[a-f0-9]{64}$/.test(expected))throw Error('Invalid extraction asset');
  const asset=`public/models/vel-intent/${extraction.encoder}/${relative}`;copy(asset);if(hashes[asset]!==expected)throw Error('Extraction encoder hash mismatch');
 }
}
const modelRoot=path.join(root,'public','models','vel-intent');
function legacyFiles(directory){for(const item of fs.readdirSync(directory,{withFileTypes:true})){const filename=path.join(directory,item.name);if(item.isDirectory())legacyFiles(filename);else if(item.isFile()){const relative=path.relative(root,filename).split(path.sep).join('/');copy(relative);}}}
for(const item of fs.readdirSync(modelRoot,{withFileTypes:true}))if(item.isDirectory()&&(item.name==='banks'||/^ptbr-minilm-[a-z0-9-]+$/.test(item.name)))legacyFiles(path.join(modelRoot,item.name));
const runtimeRoot=path.join(root,'public','ort');
if(!fs.existsSync(runtimeRoot))throw Error('Prepare the JS/WASM runtime with npm run prebuild before snapshotting');
legacyFiles(runtimeRoot);
const extractionRelease=fs.existsSync(extractionManifest)?JSON.parse(fs.readFileSync(extractionManifest,'utf8')):null;
const sourceFingerprint=createHash('sha256').update(JSON.stringify(Object.entries(hashes).sort(([a],[b])=>a.localeCompare(b)))).digest('hex');
fs.writeFileSync(path.join(stage,'public','intent-release.json'),JSON.stringify({sourceCommit:revision.stdout.trim(),sourceFingerprint,model:manifest.model,catalogVersion:'vel-resume-2',queryVersion:4,experimental:true,createdAt:new Date().toISOString(),measurementVersion:2,workspaceDiagnostics:true,publicDiagnostics:false,voiceModes:['dictation','conversation'],voiceProvider:'groq',voiceSilenceMs:500,assistantReplyDelayMs:120,usagePanel:true,aiSessionToggle:true,collectionRemovalVersion:2,automaticPreparation:true,preparationRecoveryVersion:2,undoRequestsVersion:1,localExtraction:extractionRelease?{enabled:extractionRelease.enabled===true,encoder:extractionRelease.encoder,headSha256:extractionRelease.sha256}:null}));
const generatedFiles={'public/intent-release.json':createHash('sha256').update(fs.readFileSync(path.join(stage,'public','intent-release.json'))).digest('hex')};
for(const [relative,expected]of Object.entries(hashes))if(createHash('sha256').update(fs.readFileSync(path.join(root,relative))).digest('hex')!==expected)throw Error('Workspace changed while preparing deployment: '+relative);
const finalRevision=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}),finalList=spawnSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{encoding:'utf8',maxBuffer:100_000_000});
if(finalRevision.status!==0||finalList.status!==0||finalRevision.stdout!==revision.stdout||JSON.stringify([...new Set(finalList.stdout.split('\0').filter(Boolean))].sort())!==JSON.stringify(initialList))throw Error('Source commit or file set changed during preparation; generate a new snapshot');
const snapshotHash=createHash('sha256').update(JSON.stringify({files:Object.entries(hashes).sort(([a],[b])=>a.localeCompare(b)),generatedFiles:Object.entries(generatedFiles).sort(([a],[b])=>a.localeCompare(b))})).digest('hex');
fs.writeFileSync(path.join(root,'artifacts','intent-deploy-snapshot.json'),JSON.stringify({stage,sourceCommit:revision.stdout.trim(),model:manifest.model,snapshotHash,sourceFiles:initialList,files:hashes,generatedFiles},null,2));
console.log(JSON.stringify({stage,model:manifest.model,files:Object.keys(hashes).length,modelBytes:manifest.assetBytes}));
