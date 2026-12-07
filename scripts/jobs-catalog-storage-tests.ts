import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RevalidatedCatalogCache,isRevalidatedJobCatalog} from '../server/jobs/catalogStorage.js';

function controlled(){
  const state={version:'v1',body:'{"status":"open"}',exists:true,metadata:true,infoError:false,downloadError:false,infoCalls:0,downloads:0};
  const bucket={
    info:async(_path:string)=>{state.infoCalls++;return {data:state.metadata&&!state.infoError&&state.exists?{id:'object',version:state.version}:null,error:state.infoError?new Error('controlled metadata outage'):null};},
    download:async(_path:string,options:{cacheNonce:string},parameters:{cache:'no-store'})=>{
      state.downloads++;assert(options.cacheNonce);assert.equal(parameters.cache,'no-store');
      return state.downloadError||!state.exists?{data:null,error:new Error('controlled storage failure')}:{data:new Blob([state.body]),error:null};
    },
  };
  const cache=new RevalidatedCatalogCache(),read=()=>cache.read('project/bucket','catalog',bucket);
  return {state,bucket,cache,read};
}
test('unchanged catalog revalidates every read without transferring its body again',async()=>{
  const {state,read}=controlled();const first=await read(),second=await read();
  assert.equal(await first.data!.text(),state.body);assert.equal(await second.data!.text(),state.body);
  assert.equal(state.infoCalls,2);assert.equal(state.downloads,1);
  const parsed=JSON.parse(await first.data!.text());parsed.status='closed';
  assert.equal(JSON.parse(await (await read()).data!.text()).status,'open','Mutating a parsed catalog cannot poison the cached bytes');
});
test('external changes and same-instance writes invalidate without extending freshness',async()=>{
  const {state,read,cache}=controlled();await read();state.version='v2';state.body='{"status":"closed"}';
  assert.equal(JSON.parse(await (await read()).data!.text()).status,'closed');assert.equal(state.downloads,2);
  cache.invalidate('project/bucket','catalog');await read();assert.equal(state.downloads,3);
});
test('deleted catalogs and failed downloads never return an older cached body',async()=>{
  const {state,read}=controlled();await read();state.exists=false;
  assert((await read()).error);state.exists=true;state.version='v2';state.downloadError=true;
  assert((await read()).error);state.downloadError=false;state.body='{"status":"new"}';
  assert.equal(JSON.parse(await (await read()).data!.text()).status,'new');
});
test('unavailable or incomplete metadata falls back to fresh downloads, never stale cache',async()=>{
  for(const mode of ['infoError','metadata'] as const){
    const {state,read}=controlled();await read();state[mode]=mode==='infoError';state.body='{"status":"changed"}';
    assert.equal(JSON.parse(await (await read()).data!.text()).status,'changed');await read();assert.equal(state.downloads,3);
  }
  const {bucket,cache,state}=controlled();bucket.info=async()=>{throw Error('controlled unavailable metadata API');};
  await cache.read('scope','catalog',bucket);assert.equal(state.downloads,1);
});
test('concurrent requests share metadata and body reads',async()=>{
  const {state,read}=controlled();const results=await Promise.all(Array.from({length:30},read));
  assert(results.every(result=>result.data));assert.equal(state.infoCalls,1);assert.equal(state.downloads,1);
});
test('an in-flight read cannot repopulate cache or shadow a new read after invalidation',async()=>{
  const {state,bucket,cache}=controlled();let release!:()=>void,entered!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;}),started=new Promise<void>(resolve=>{entered=resolve;});
  const download=bucket.download;let first=true;
  bucket.download=async(...args)=>{if(first){first=false;const old=await download(...args);entered();await gate;return old;}return download(...args);};
  const old=cache.read('scope','catalog',bucket);await started;
  cache.invalidate('scope','catalog');state.version='v2';state.body='{"status":"new"}';
  const fresh=await cache.read('scope','catalog',bucket);release();await old;
  const next=await cache.read('scope','catalog',bucket);
  assert.equal(await fresh.data!.text(),state.body);assert.equal(await next.data!.text(),state.body);assert.equal(state.downloads,2);
});
test('storage scopes remain isolated, with bounded bytes and LRU entries',async()=>{
  const {state,bucket}=controlled();const cache=new RevalidatedCatalogCache(1000,1);
  await cache.read('project-a','same-path',bucket);await cache.read('project-b','same-path',bucket);
  state.body='{"status":"other-project"}';await cache.read('project-a','same-path',bucket);
  assert.equal(state.downloads,3,'Project A cannot reuse project B bytes; LRU eviction also forces a fresh body');
  const tiny=new RevalidatedCatalogCache(2,10);await tiny.read('scope','path',bucket);await tiny.read('scope','path',bucket);assert.equal(state.downloads,5,'Oversized bodies are not retained');
});
test('byte budget evicts older files even when the entry budget is not reached',async()=>{
  const {state,bucket}=controlled();const cache=new RevalidatedCatalogCache(state.body.length,10);
  await cache.read('scope','a',bucket);await cache.read('scope','b',bucket);await cache.read('scope','a',bucket);assert.equal(state.downloads,3);
});
test('only publication catalogs qualify; operational and customer files keep uncached behavior',()=>{
  for(const path of ['jobs/publications/registry-v1.json','jobs/publications/registry-jobicy-v1.json','jobs/publications/registry-wwr-v1.json','jobs/publications/registry-empregando-a-v1.json','jobs/publications/checks-v1.json','jobs/employers/registry-v1.json','jobs/free-remote/catalog-v1.json.gz'])assert(isRevalidatedJobCatalog(path),path);
  for(const path of ['jobs/publications/notifications-v1.json','jobs/publications/search-console-v1.json','jobs/free-remote/worker.json','jobs/jooble-br/locks/2026-10-24.json','jobs/publications/overrides/id.json','customer/file.pdf','../jobs/publications/registry-v1.json'])assert.equal(isRevalidatedJobCatalog(path),false,path);
});
