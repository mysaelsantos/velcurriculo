import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const root=process.cwd(),snapshot=JSON.parse(fs.readFileSync('artifacts/intent-deploy-snapshot.json','utf8'));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const revision=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'});if(revision.status||revision.stdout.trim()!==snapshot.sourceCommit)throw Error('Source revision changed; rebuild the snapshot');
const listed=spawnSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{encoding:'utf8',maxBuffer:100_000_000});
if(listed.status||JSON.stringify([...new Set(listed.stdout.split('\0').filter(Boolean))].sort())!==JSON.stringify(snapshot.sourceFiles))throw Error('Source file set changed; rebuild the snapshot');
const safeFile=(base,relative)=>{const target=path.resolve(base,relative);if(!target.startsWith(path.resolve(base)+path.sep)||!fs.realpathSync(target).startsWith(fs.realpathSync(base)+path.sep))throw Error('Snapshot path escapes directory');return target;};
for(const [relative,hash]of Object.entries(snapshot.files)){if(digest(fs.readFileSync(safeFile(root,relative)))!==hash||digest(fs.readFileSync(safeFile(snapshot.stage,relative)))!==hash)throw Error('Snapshot/source mismatch: '+relative);}
for(const [relative,hash]of Object.entries(snapshot.generatedFiles||{}))if(digest(fs.readFileSync(safeFile(snapshot.stage,relative)))!==hash)throw Error('Generated snapshot asset mismatch: '+relative);
if(digest(JSON.stringify({files:Object.entries(snapshot.files).sort(([a],[b])=>a.localeCompare(b)),generatedFiles:Object.entries(snapshot.generatedFiles||{}).sort(([a],[b])=>a.localeCompare(b))}))!==snapshot.snapshotHash)throw Error('Snapshot manifest integrity failed');
console.log(JSON.stringify({valid:true,stage:snapshot.stage,sourceCommit:snapshot.sourceCommit,snapshotHash:snapshot.snapshotHash,files:Object.keys(snapshot.files).length}));
