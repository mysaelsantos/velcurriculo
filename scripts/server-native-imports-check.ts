import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

// tsx/Vite can accept modules that fail in the production Node ESM runtime.
// Compile and import the API graph natively without calling any providers.
const root=process.cwd(),output=path.join(root,'artifacts','security-native-esm');
// Vercel type-checks individual function graphs rather than loading every ambient
// declaration from tsconfig.api.json. Catch missing graph-local declarations too.
const isolated=spawnSync(process.execPath,[path.join(root,'node_modules','typescript','bin','tsc'),
 '--noEmit','--strict','--skipLibCheck','--target','ES2022','--module','ESNext','--moduleResolution','bundler','api/pdf/render.ts'],{cwd:root,encoding:'utf8'});
if(isolated.status!==0){console.error(isolated.stdout);console.error(isolated.stderr);process.exit(1);}
console.log('PASS isolated paid-render API types');
const compilation=spawnSync(process.execPath,[path.join(root,'node_modules','typescript','bin','tsc'),'-p','tsconfig.api.json','--noEmit','false','--outDir',output],{cwd:root,encoding:'utf8'});
if(compilation.status!==0){console.error(compilation.stdout);process.exit(1);}
const entries=(directory:string):string[]=>fs.readdirSync(directory).flatMap(name=>{const file=path.join(directory,name);return fs.statSync(file).isDirectory()?entries(file):file.endsWith('.js')?[file]:[];});
const urls=entries(path.join(output,'api')).map(file=>pathToFileURL(file).href);
const code=`globalThis.fetch=()=>{throw new Error('Network calls are forbidden during the native import check');};
let failures=0;for(const url of ${JSON.stringify(urls)}){try{await import(url);}catch(error){failures++;console.error(JSON.stringify({module:new URL(url).pathname.split('/api/')[1],code:error.code||error.name}));}}
if(failures)process.exitCode=1;else console.log('PASS native Node ESM imports: '+${urls.length}+' API entries; no provider calls');`;
const imported=spawnSync(process.execPath,['--input-type=module','--eval',code],{cwd:root,encoding:'utf8'});
process.stdout.write(imported.stdout);process.stderr.write(imported.stderr);
if(imported.status!==0)process.exitCode=1;
