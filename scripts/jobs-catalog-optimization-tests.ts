import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {RevalidatedCatalogCache} from '../server/jobs/catalogStorage.js';
import {uploadCatalog,prepareCatalogCopy,compressedCatalogPath,decodeCatalog,encodeCatalog,COMPRESSED_CATALOG_ROOT} from '../server/jobs/catalogCompression.js';
import {CatalogJsonCache,freezeCatalog} from '../server/jobs/catalogJson.js';
import {collectCatalogCopies} from '../server/jobs/catalogGc.js';
const path='jobs/publications/registry-empregando-a-v1.json';
const body=(value:string)=>Buffer.from(JSON.stringify({version:1,status:value,entries:Array.from({length:80},(_,id)=>({id,description:'Synthetic public job '.repeat(50)}))}));
const missing=()=>({statusCode:'404',message:'Object not found'});
test('deep freezing traverses shallow-frozen parents and tolerates shared or cyclic objects',()=>{
  const child={tags:['original']},parent=Object.freeze({child});
  freezeCatalog(parent);assert(Object.isFrozen(child.tags));assert.throws(()=>child.tags.push('poison'));
  const cyclic:any={child};cyclic.self=cyclic;assert.equal(freezeCatalog(cyclic),cyclic);assert(Object.isFrozen(cyclic));
});
function controlled(){
  const files=new Map<string,{body:Buffer;metadata:Record<string,unknown>;version:string}>();
  const reads:string[]=[],writes:string[]=[];let version=0;
  const bucket={
    info:async(key:string)=>{const file=files.get(key);return file?{data:{id:key,version:file.version,metadata:file.metadata},error:null}:{data:null,error:missing()};},
    download:async(key:string)=>{reads.push(key);const file=files.get(key);return file?{data:new Blob([new Uint8Array(file.body)]),error:null}:{data:null,error:missing()};},
    upload:async(key:string,bytes:Buffer,options:{upsert:boolean;metadata?:Record<string,unknown>})=>{
      writes.push(key);if(files.has(key)&&!options.upsert)return{error:{statusCode:'409',message:'already exists'}};
      files.set(key,{body:Buffer.from(bytes),metadata:structuredClone(options.metadata||{}),version:String(++version)});return{error:null};
    },
  };
  return{files,reads,writes,bucket};
}

test('cold instances download compressed bytes, warm readers revalidate, and JSON parsing is reused without mutation',async()=>{
  const {files,reads,bucket}=controlled(),source=body('open');await uploadCatalog(bucket,path,source);
  assert(files.has(path));const stored=files.get(path)!;assert(stored.metadata.jobsCatalogDigest);
  const cache=new RevalidatedCatalogCache(),first=await cache.read('project/bucket',path,bucket),second=await cache.read('project/bucket',path,bucket);
  assert.equal(first.error,null);assert.equal(await first.data!.text(),source.toString());assert.equal(first.data,second.data);
  assert.equal(reads.length,1);assert(reads[0]!.startsWith(COMPRESSED_CATALOG_ROOT));assert(!reads.includes(path));
  const json=new CatalogJsonCache(),[a,b]=await Promise.all([json.read<any>(first.data!),json.read<any>(second.data!)]);
  assert.equal(a,b);assert(Object.isFrozen(a.entries[0]));assert.throws(()=>{a.entries[0].description='poison';});
  const fresh=JSON.parse(await first.data!.text());fresh.status='mutable writer';assert.equal(a.status,'open');
  const cold=await new RevalidatedCatalogCache().read('project/bucket',path,bucket);assert.equal(await cold.data!.text(),source.toString());
});

test('new content, legacy writes and deletion never reuse a previous version',async()=>{
  const {bucket,files,reads}=controlled(),cache=new RevalidatedCatalogCache();
  await uploadCatalog(bucket,path,body('old'));await cache.read('scope',path,bucket);
  await uploadCatalog(bucket,path,body('new'));assert.equal(JSON.parse(await (await cache.read('scope',path,bucket)).data!.text()).status,'new');
  await bucket.upload(path,body('legacy'),{upsert:true});assert.deepEqual(files.get(path)!.metadata,{});
  assert.equal(JSON.parse(await (await cache.read('scope',path,bucket)).data!.text()).status,'legacy');assert(reads.includes(path));
  files.delete(path);assert((await cache.read('scope',path,bucket)).error);
});

test('corrupt, swapped, truncated and oversized derivatives fall back to the authoritative source',async()=>{
  for(const mode of ['corrupt','swapped','truncated','oversized']){
    const {bucket,files,reads}=controlled();await uploadCatalog(bucket,path,body('correct'));
    const metadata=(await bucket.info(path)).data!,key=compressedCatalogPath(path,metadata)!,file=files.get(key)!;
    if(mode==='corrupt')file.body[file.body.length-3]^=255;
    if(mode==='swapped')file.body=await encodeCatalog(body('wrong'));
    if(mode==='truncated')file.body=file.body.subarray(0,20);
    if(mode==='oversized')file.body.writeUInt32BE(100000000,69);
    const value=await new RevalidatedCatalogCache().read('scope',path,bucket);
    assert.equal(JSON.parse(await value.data!.text()).status,'correct');assert(reads.includes(path));
  }
});

test('failed derivative publication cannot block original writes, and failed source writes are not reported as success',async()=>{
  const {bucket,files}=controlled(),original=bucket.upload;
  bucket.upload=async(key,bytes,options)=>key.startsWith(COMPRESSED_CATALOG_ROOT)?{error:{statusCode:'503',message:'unavailable'}}:original(key,bytes,options);
  assert.equal((await uploadCatalog(bucket,path,body('fallback'))).error,null);assert(files.has(path));assert.deepEqual(files.get(path)!.metadata,{});
  bucket.upload=async()=>({error:{statusCode:'503',message:'unavailable'}});
  assert((await uploadCatalog(bucket,path,body('failed'))).error);
});

test('concurrent writers bind their own digest and immutable copy to the committed body',async()=>{
  const {bucket,files}=controlled();await Promise.all([uploadCatalog(bucket,path,body('writer-a')),uploadCatalog(bucket,path,body('writer-b'))]);
  const source=files.get(path)!,metadata=(await bucket.info(path)).data!,key=compressedCatalogPath(path,metadata)!;
  const decoded=await decodeCatalog(new Blob([new Uint8Array(files.get(key)!.body)]),source.metadata.jobsCatalogDigest);
  assert.equal(await decoded.text(),source.body.toString());
});

test('backfill never changes a source and rejects a concurrent update',async()=>{
  const {bucket,files}=controlled();await bucket.upload(path,body('legacy'),{upsert:true});
  const before=structuredClone(files.get(path)!);const result=await prepareCatalogCopy(bucket,path);assert.equal(result.status,'prepared');
  assert.equal(files.get(path)!.version,before.version);assert(files.get(path)!.body.equals(Buffer.from(before.body)));
  const value=await new RevalidatedCatalogCache().read('scope',path,bucket);assert.equal(JSON.parse(await value.data!.text()).status,'legacy');
  const info=bucket.info;let calls=0;bucket.info=async key=>{if(++calls===2)await bucket.upload(path,body('changed'),{upsert:true});return info(key);};
  assert.equal((await prepareCatalogCopy(bucket,path)).status,'changed');
  await assert.rejects(prepareCatalogCopy(bucket,'customer/resume.pdf'),/compression_path/);
});

test('legacy version-bound copies reject an internally valid body copied from another derivative',async()=>{
  const {bucket,files,reads}=controlled();await bucket.upload(path,body('authoritative legacy'),{upsert:true});
  await prepareCatalogCopy(bucket,path);
  const key=compressedCatalogPath(path,(await bucket.info(path)).data!)!;
  files.get(key)!.body=await encodeCatalog(body('wrong legacy'));
  const value=await new RevalidatedCatalogCache().read('scope',path,bucket);
  assert.equal(JSON.parse(await value.data!.text()).status,'authoritative legacy');
  assert(reads.includes(path),'Unbound or misbound legacy copies must fall back to their authoritative original');
});

test('legacy derivatives are bound to both the original path and its exact version',async()=>{
  const {bucket,files}=controlled();await bucket.upload(path,body('first revision'),{upsert:true});await prepareCatalogCopy(bucket,path);
  const first=compressedCatalogPath(path,(await bucket.info(path)).data!)!,old=files.get(first)!.body;
  await bucket.upload(path,body('current revision'),{upsert:true});await prepareCatalogCopy(bucket,path);
  const current=compressedCatalogPath(path,(await bucket.info(path)).data!)!;assert.notEqual(first,current);
  files.get(current)!.body=old;
  assert.equal(JSON.parse(await (await new RevalidatedCatalogCache().read('scope',path,bucket)).data!.text()).status,'current revision');
  const other='jobs/publications/registry-empregando-b-v1.json';await bucket.upload(other,body('other path'),{upsert:true});await prepareCatalogCopy(bucket,other);
  const otherKey=compressedCatalogPath(other,(await bucket.info(other)).data!)!;files.get(otherKey)!.body=old;
  assert.equal(JSON.parse(await (await new RevalidatedCatalogCache().read('scope',other,bucket)).data!.text()).status,'other path');
});

test('native gzip catalogs parse once, reject invalid input and keep independent Blob revisions',async()=>{
  const json=new CatalogJsonCache(),blob=new Blob([new Uint8Array(gzipSync(body('first')))]);
  const first=await json.read<any>(blob,'gzip');assert.equal(first,await json.read(blob,'gzip'));assert(Object.isFrozen(first));
  assert.equal((await json.read<any>(new Blob([new Uint8Array(gzipSync(body('second')))]),'gzip')).status,'second');
  await assert.rejects(json.read(new Blob(['invalid']),'gzip'));
  assert.throws(()=>json.read(blob,'json'),/encoding_mismatch/);
});

test('the compression cache budget does not reject larger valid legacy JSON catalogs',async()=>{
  const cache=new CatalogJsonCache(),text='a'.repeat(16_000_001);
  const value=await cache.read<{payload:string}>(new Blob(['{"payload":"',text,'"}']));assert.equal(value.payload.length,text.length);
});

test('garbage collection keeps current copies, recent copies and unrelated names; metadata failures prevent deletion',async()=>{
  const {bucket}=controlled();await uploadCatalog(bucket,path,body('current'));
  const key=compressedCatalogPath(path,(await bucket.info(path)).data!)!.split('/').at(-1)!;
  const old='a'.repeat(64)+'-'+'b'.repeat(64)+'.bin',recent='c'.repeat(64)+'-'+'d'.repeat(64)+'.bin';
  let removed:string[]=[];const now=Date.parse('2026-11-02T00:00:00Z');
  const gc={...bucket,list:async(prefix:string)=>{assert.equal(prefix,COMPRESSED_CATALOG_ROOT);return{data:[{name:key,created_at:'2026-10-01'},{name:old,created_at:'2026-10-01'},{name:recent,created_at:'2026-11-01'},{name:'customer.pdf',created_at:'2026-10-01'}],error:null};},remove:async(paths:string[])=>{removed=paths;return{error:null};}};
  assert.equal((await collectCatalogCopies(gc,now)).removed,1);assert.deepEqual(removed,[COMPRESSED_CATALOG_ROOT+'/'+old]);
  removed=[];gc.info=async()=>({data:null,error:{statusCode:'503',message:'unavailable'}});
  await assert.rejects(collectCatalogCopies(gc,now),/metadata_unavailable/);assert.deepEqual(removed,[]);
});
