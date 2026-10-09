import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {readSecurityMigrations} from './security-migration-plan';

const directory=path.resolve('..','artifacts','security-validation');
fs.mkdirSync(directory,{recursive:true});
const fixture=fs.mkdtempSync(path.join(directory,'migration-git-eol-'));
const relative='supabase/migrations/controlled.sql',content='begin;\nselect 1;\ncommit;\n';
function git(args:string[]){
 const result=spawnSync('git',['-c','core.autocrlf=true',...args],{cwd:fixture,encoding:'utf8'});
 assert.equal(result.status,0,'Isolated Git command failed: '+result.stderr);
}
git(['init','--quiet']);
fs.mkdirSync(path.join(fixture,'supabase','migrations'),{recursive:true});
fs.writeFileSync(path.join(fixture,relative),content);
git(['add',relative]);
const before=path.join(fixture,'before');fs.mkdirSync(before);
git(['checkout-index','--force','--prefix='+before.replace(/\\/g,'/')+'/','--',relative]);
assert(fs.readFileSync(path.join(before,relative),'utf8').includes('\r\n'),'Reproduce automatic Windows newline conversion without the guard');
fs.copyFileSync('.gitattributes',path.join(fixture,'.gitattributes'));git(['add','.gitattributes']);
const after=path.join(fixture,'after');fs.mkdirSync(after);
git(['checkout-index','--force','--prefix='+after.replace(/\\/g,'/')+'/','--',relative]);
assert.equal(fs.readFileSync(path.join(after,relative),'utf8'),content,'Migration bytes must stay unchanged under core.autocrlf=true');
for(const migration of readSecurityMigrations())assert(!migration.sql.includes('\r'),'Existing applied migration must retain LF: '+migration.version);
console.log('PASS reproduced Windows checkout checksum drift; migration Git attributes preserve exact LF bytes; existing migration files unchanged');
