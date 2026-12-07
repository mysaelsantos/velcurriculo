import {getSupabaseServerClient} from '../supabase/serverClient.js';
import {downloadCatalog,type CatalogReadBucket} from './catalogCompression.js';
import {isRevalidatedJobCatalog} from './catalogPolicy.js';
export {isRevalidatedJobCatalog} from './catalogPolicy.js';

type DownloadResult={data:Blob|null;error:unknown};
type CatalogBucket=CatalogReadBucket;
// Only public job catalogs. Locks, delivery receipts, worker state, user files
// and credentials must keep their existing uncached read/write contracts.

/** Revalidate against Storage's private, no-cache metadata endpoint on every
 * read. Retain immutable Blobs, never caller-owned parsed/mutable objects. */
export class RevalidatedCatalogCache{
  private entries=new Map<string,{version:string;blob:Blob}>();
  private pending=new Map<string,{token:object;task:Promise<DownloadResult>}>();
  private bytes=0;
  constructor(private maxBytes=64_000_000,private maxEntries=32){}
  private remove(key:string){const previous=this.entries.get(key);if(previous)this.bytes-=previous.blob.size;this.entries.delete(key);}
  invalidate(scope:string,path:string){const key=scope+'\0'+path;this.remove(key);this.pending.delete(key);}
  read(scope:string,path:string,bucket:CatalogBucket):Promise<DownloadResult>{
    const key=scope+'\0'+path,existing=this.pending.get(key);if(existing)return existing.task;
    const token={},current=()=>this.pending.get(key)?.token===token;
    const task=this.load(key,path,bucket,current).finally(()=>{if(current())this.pending.delete(key);});
    this.pending.set(key,{token,task});return task;
  }
  private async load(key:string,path:string,bucket:CatalogBucket,current:()=>boolean):Promise<DownloadResult>{
    // Metadata outages/older Storage versions fall back to the original read;
    // they never authorize serving an unchecked cached copy.
    const info=await Promise.resolve(bucket.info(path)).catch(()=>null),metadata=info&&!info.error?info.data:null;
    const version=typeof metadata?.id==='string'&&metadata.id&&typeof metadata.version==='string'&&metadata.version
      ?JSON.stringify([metadata.id,metadata.version]):null;
    const cached=current()?this.entries.get(key):undefined;
    if(version&&cached?.version===version){this.entries.delete(key);this.entries.set(key,cached);return {data:cached.blob,error:null};}
    if(current())this.remove(key);
    // A fresh nonce still bypasses stale CDN bodies after a successful write.
    const result=await downloadCatalog(bucket,path,metadata);
    if(current()&&version&&!result.error&&result.data&&result.data.size<=Math.min(this.maxBytes,16_000_000)){
      this.entries.set(key,{version,blob:result.data});this.bytes+=result.data.size;
      while(this.bytes>this.maxBytes||this.entries.size>this.maxEntries)this.remove(this.entries.keys().next().value!);
    }
    return result;
  }
}
const catalogs=new RevalidatedCatalogCache();
const bucketName=()=>process.env.SUPABASE_PDF_BUCKET||'pdf-renders';
const scope=()=>`${process.env.SUPABASE_URL}|${bucketName()}`;
export function invalidateRevalidatedJobCatalog(path:string){catalogs.invalidate(scope(),path);}
export function readRevalidatedJobCatalog(path:string){
  if(!isRevalidatedJobCatalog(path))throw new Error('Objeto fora do catálogo público de vagas.');
  return catalogs.read(scope(),path,getSupabaseServerClient().storage.from(bucketName()));
}
