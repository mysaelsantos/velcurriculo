import {mkdir,writeFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {getSupabaseServerClient} from '../server/supabase/serverClient.js';
import {JOB_CATALOG_PATHS} from '../server/jobs/catalogPolicy.js';
import {prepareCatalogCopy,encodeCatalog,decodeCatalog} from '../server/jobs/catalogCompression.js';
import {CatalogJsonCache} from '../server/jobs/catalogJson.js';
const bucket=getSupabaseServerClient().storage.from(process.env.SUPABASE_PDF_BUCKET||'pdf-renders');
const report:Record<string,unknown>={createdAt:new Date().toISOString(),scope:'public-job-catalogs-only',customerDataExported:false};
if(process.argv.includes('--prepare')){
 const copies=[];
 for(const path of JOB_CATALOG_PATHS.filter(path=>!path.endsWith('.gz')))copies.push({path,...await prepareCatalogCopy(bucket,path)});
 report.copies=copies;
 report.preparedSourceBytes=copies.reduce((sum,item)=>sum+(item.sourceBytes||0),0);
 report.preparedCompressedBytes=copies.reduce((sum,item)=>sum+(item.packedBytes||0),0);
}
const path='jobs/publications/registry-empregando-0-v1.json';
const info=await bucket.info(path);assert(!info.error&&info.data,'catalog_metadata_unavailable');
const response=await bucket.download(path,{cacheNonce:randomUUID()},{cache:'no-store'});assert(!response.error&&response.data,'catalog_unavailable');
const source=Buffer.from(await response.data.arrayBuffer()),packed=await encodeCatalog(source),decoded=await decodeCatalog(new Blob([new Uint8Array(packed)]));
assert.equal(await decoded.text(),source.toString());
const digest=createHash('sha256').update(source).digest('hex'),text=source.toString(),rounds=50;
let start=performance.now();for(let i=0;i<rounds;i++)JSON.parse(text);const repeatedParseMs=performance.now()-start;
const cache=new CatalogJsonCache();start=performance.now();await cache.read(decoded);const initialParseAndFreezeMs=performance.now()-start;
start=performance.now();for(let i=0;i<rounds;i++)await cache.read(decoded);const reusedSnapshotMs=performance.now()-start;
const after=await bucket.info(path);assert(!after.error&&after.data?.version===info.data.version,'source_changed_during_benchmark');
report.benchmark={path,sourceSha256:digest,sourceBytes:source.length,compressedBytes:packed.length,transferReduction:1-packed.length/source.length,
 rounds,repeatedParseMs,initialParseAndFreezeMs,reusedSnapshotMs,sourceVersionUnchanged:true,
 limitations:'Single catalog and local CPU sample; not monthly billed GB, production latency or total Vercel CPU. First frozen parse includes one-time traversal.'};
await mkdir('artifacts',{recursive:true});const output=process.env.JOBS_CATALOG_AUDIT_OUTPUT||'artifacts/jobs-catalog-optimization-audit-20261101.json';
await writeFile(output,JSON.stringify(report,null,2));console.log(JSON.stringify(report));
