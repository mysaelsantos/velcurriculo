import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import sharp from 'sharp';

const out='artifacts/vel-panel-performance';
const beforeLabel=process.env.PANEL_PERF_BEFORE||'production-before',afterLabel=process.env.PANEL_PERF_AFTER||'production-after';
const read=async name=>JSON.parse(await readFile(`${out}/${name}.json`,'utf8'));
const before=await read(beforeLabel),after=await read(afterLabel);
const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)];
const comparison={};
for(const scenario of ['drag','resize']){
 const b=median(before.filter(item=>item.label===scenario).map(item=>item.scriptMs)),a=median(after.filter(item=>item.label===scenario).map(item=>item.scriptMs));
 comparison[scenario]={beforeScriptMs:b,afterScriptMs:a,reductionPercent:(1-a/b)*100};
}
for(const state of ['open','held']){
 assert.deepEqual(await read(`${afterLabel}-${state}`),await read(`${beforeLabel}-${state}`),`${state}: geometry, masks, layers, opacity, shadows and timings must remain identical`);
 const a=await sharp(`${out}/${beforeLabel}-${state}.png`).raw().toBuffer(),b=await sharp(`${out}/${afterLabel}-${state}.png`).raw().toBuffer();
 assert.equal(a.length,b.length);
 let different=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])different++;
 comparison[state]={sameGeometryAndStyles:true,differentChannels:different,totalChannels:a.length};
 // Allow small rasterization differences, while retaining a strict computed-style check.
 assert(different/a.length<.001,`${state}: the captured appearance must remain the same`);
}
assert(comparison.drag.reductionPercent>20,'The drag optimization must materially reduce scripting');
await writeFile(`${out}/comparison.json`,JSON.stringify(comparison,null,2));
console.log(JSON.stringify(comparison,null,2));
