/** Corrupt only the disposable deployment copy, then restore its exact bytes. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const root=fs.realpathSync(process.cwd()),snapshot=JSON.parse(fs.readFileSync('artifacts/intent-deploy-snapshot.json','utf8'));
const stage=fs.realpathSync(snapshot.stage);
assert(stage.startsWith(path.join(root,'artifacts')+path.sep),'Only a disposable snapshot may be changed');
const validate=()=>spawnSync(process.execPath,['scripts/validate-intent-snapshot.mjs'],{encoding:'utf8'});
assert.equal(validate().status,0);
for(const relative of ['public/intent-release.json','packages/intent-engine/src/vel.ts']){
 const filename=path.resolve(stage,relative);assert(filename.startsWith(stage+path.sep));
 const original=fs.readFileSync(filename);
 try{fs.appendFileSync(filename,'\ncorrupt-snapshot-test');const result=validate();assert.notEqual(result.status,0);assert((result.stderr+result.stdout).includes(relative),'Reject the changed file explicitly');}
 finally{fs.writeFileSync(filename,original);}
 assert.equal(validate().status,0,'Exact restoration makes the snapshot valid again');
}
console.log('PASS deployment snapshot rejects changed source files and generated release metadata; exact bytes restored');
