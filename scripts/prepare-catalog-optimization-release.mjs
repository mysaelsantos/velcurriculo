import fs from 'node:fs/promises';import path from 'node:path';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const root=process.cwd(),baseline=path.join(root,'artifacts/egress-catalog-hotfix-20261024');
const old=JSON.parse(await fs.readFile(path.join(root,'artifacts/egress-catalog-hotfix-snapshot-20261024.json'),'utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
for(const [file,expected] of Object.entries(old.files))assert.equal(sha(await fs.readFile(path.join(baseline,file))),expected,'baseline_changed:'+file);
const prior=JSON.parse(await fs.readFile(path.join(baseline,'public/intent-release.json'),'utf8'));
assert.equal(prior.sourceFingerprint,'0b6ca1b72dcf2e0222f88b7c97e6d3d9abdf238dafa60663d52596b0d4a94670');
const stage=path.join(root,'artifacts','catalog-optimization-release-'+Date.now());await fs.mkdir(stage);
const files={...old.files};
async function copy(from,file){const target=path.resolve(stage,file);assert(target.startsWith(stage+path.sep));await fs.mkdir(path.dirname(target),{recursive:true});const bytes=await fs.readFile(path.join(from,file));await fs.writeFile(target,bytes);files[file]=sha(bytes);}
for(const file of Object.keys(files))await copy(baseline,file);
for(const file of ['.vercel/project.json','.vercelignore','public/intent-release.json'])await copy(baseline,file);
const changed=['catalogPolicy','catalogCompression','catalogGc','catalogJson','catalogStorage','registry','employers','empregando','jobicy','wwr','jooble','freeRemote','maintenance','http','catalog','search'].map(name=>`server/jobs/${name}.ts`);
for(const file of [...changed,'scripts/jobs-catalog-optimization-tests.ts','scripts/jobs-registry-tests.ts'])await copy(root,file);
// Apply only the catalog call sites to the published API router. Preserve
// unrelated local routing work outside this release.
let profile=await fs.readFile(path.join(baseline,'api/profile.ts'),'utf8');
for(const [before,after]of [
 ['import {getPublicJobs,hydratePublicJob}', 'import {readPublicJobSnapshot,hydratePublicJob}'],
 ['searchJobs(await getPublicJobs(catalog),parseJobSearch', 'searchJobs(await readPublicJobSnapshot(catalog),parseJobSearch'],
 ['entry=(await getPublicJobs(catalog)).find', 'entry=(await readPublicJobSnapshot(catalog)).find'],
]){assert(profile.includes(before)&&profile.indexOf(before)===profile.lastIndexOf(before),'profile_patch_context');profile=profile.replace(before,after);}
await fs.writeFile(path.join(stage,'api/profile.ts'),profile);files['api/profile.ts']=sha(profile);changed.push('api/profile.ts');
delete files['public/intent-release.json'];
const sourceFingerprint=sha(JSON.stringify(Object.entries(files).sort(([a],[b])=>a.localeCompare(b))));
const release={...prior,sourceFingerprint,runtimeHotfix:{id:'jobs-catalog-compression-and-parsing-20261101',baselineSourceFingerprint:prior.sourceFingerprint,createdAt:new Date().toISOString(),files:Object.fromEntries(changed.map(file=>[file,files[file]]))}};
await fs.writeFile(path.join(stage,'public/intent-release.json'),JSON.stringify(release));files['public/intent-release.json']=sha(JSON.stringify(release));
const manifest={stage,baseline,baselineDeployment:'dpl_2YNKARGiKQnUV17oEcfjNHhKE5oH',changed,files,sourceFingerprint,createdAt:new Date().toISOString()};
await fs.writeFile(path.join(root,'artifacts/catalog-optimization-release-20261101.json'),JSON.stringify(manifest,null,2));
await fs.symlink(path.join(root,'node_modules'),path.join(stage,'node_modules'),'junction');
console.log(JSON.stringify({stage,changedRuntimeFiles:changed.length,files:Object.keys(files).length,sourceFingerprint,baselineFilesVerified:Object.keys(old.files).length}));
