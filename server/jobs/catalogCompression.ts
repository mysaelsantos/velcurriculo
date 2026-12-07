import {createHash,randomUUID} from 'node:crypto';
import {gzip,gunzip} from 'node:zlib';
import {promisify} from 'node:util';
import {isRevalidatedJobCatalog} from './catalogPolicy.js';

const zip=promisify(gzip),unzip=promisify(gunzip);
const MAGIC=Buffer.from('VJCG2'),HEADER=MAGIC.length+32+32+4;
export const CATALOG_MAX_BYTES=16_000_000;
export const COMPRESSED_CATALOG_ROOT='jobs/catalog-compressed/v1';
export type CatalogMetadata={id?:string;version?:string;metadata?:Record<string,unknown>};
export type CatalogDownload={data:Blob|null;error:unknown};
export type CatalogReadBucket={
  info(path:string):PromiseLike<{data:CatalogMetadata|null;error:unknown}>;
  download(path:string,options:{cacheNonce:string},parameters:{cache:'no-store'}):PromiseLike<CatalogDownload>;
};
export type CatalogWriteBucket={upload(path:string,body:Buffer,options:{contentType:string;cacheControl:string;upsert:boolean;metadata?:Record<string,unknown>}):PromiseLike<{error:unknown}>};
const hash=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
const download=(bucket:CatalogReadBucket,path:string)=>bucket.download(path,{cacheNonce:randomUUID()},{cache:'no-store'});
export function compressedCatalogPath(path:string,metadata:CatalogMetadata){
  if(!isRevalidatedJobCatalog(path)||path.endsWith('.gz')||!metadata.id||!metadata.version)return null;
  const digest=metadata.metadata?.jobsCatalogDigest;
  const identity=typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest)?'sha256:'+digest:'version:'+JSON.stringify([metadata.id,metadata.version]);
  // Codec identity also changes the immutable key. Existing V1 derivatives
  // remain untouched and can age out through the bounded collector.
  return `${COMPRESSED_CATALOG_ROOT}/${hash(path)}-${hash('VJCG2:'+identity)}.bin`;
}
export async function encodeCatalog(body:Buffer,binding=''){
  if(!body.length||body.length>CATALOG_MAX_BYTES)throw Error('catalog_compression_size');
  const digest=createHash('sha256').update(body).digest(),header=Buffer.alloc(HEADER);
  MAGIC.copy(header);digest.copy(header,MAGIC.length);
  createHash('sha256').update(binding).digest().copy(header,MAGIC.length+32);
  header.writeUInt32BE(body.length,MAGIC.length+64);
  return Buffer.concat([header,await zip(body,{level:6})]);
}
export async function decodeCatalog(blob:Blob,expectedDigest?:unknown,expectedBinding?:string){
  if(blob.size>CATALOG_MAX_BYTES+HEADER||blob.size<=HEADER)throw Error('catalog_compression_size');
  const bytes=Buffer.from(await blob.arrayBuffer());
  if(!bytes.subarray(0,MAGIC.length).equals(MAGIC))throw Error('catalog_compression_header');
  if(expectedBinding!==undefined&&bytes.subarray(MAGIC.length+32,MAGIC.length+64).toString('hex')!==hash(expectedBinding))throw Error('catalog_compression_binding');
  const length=bytes.readUInt32BE(MAGIC.length+64);
  if(!length||length>CATALOG_MAX_BYTES)throw Error('catalog_compression_size');
  const digest=bytes.subarray(MAGIC.length,MAGIC.length+32).toString('hex');
  if(expectedDigest!==undefined&&expectedDigest!==digest)throw Error('catalog_compression_digest');
  const body=await unzip(bytes.subarray(HEADER),{maxOutputLength:length});
  if(body.length!==length||hash(body)!==digest)throw Error('catalog_compression_integrity');
  return new Blob([new Uint8Array(body)],{type:'application/json'});
}
export async function downloadCatalog(bucket:CatalogReadBucket,path:string,metadata:CatalogMetadata|null):Promise<CatalogDownload>{
  const packedPath=metadata&&compressedCatalogPath(path,metadata);
  if(packedPath)try{
    const packed=await download(bucket,packedPath);
    if(!packed.error&&packed.data)return{data:await decodeCatalog(packed.data,metadata!.metadata?.jobsCatalogDigest,packedPath),error:null};
  }catch{/* Derived copy missing/corrupt: retain the authoritative read contract. */}
  return download(bucket,path);
}
/** Publish the immutable derivative first, then atomically bind its digest to
 * the original bytes through Storage custom metadata. Concurrent writers can
 * never bind one writer's compressed body to another writer's source version. */
export async function uploadCatalog(bucket:CatalogWriteBucket,path:string,body:Buffer){
  let metadata:Record<string,unknown>|undefined;
  if(isRevalidatedJobCatalog(path)&&!path.endsWith('.gz')&&body.length>=4096&&body.length<=CATALOG_MAX_BYTES)try{
    const digest=hash(body),packedPath=compressedCatalogPath(path,{id:'content-addressed',version:'v1',metadata:{jobsCatalogDigest:digest}})!;
    const packed=await encodeCatalog(body,packedPath);
    if(packed.length<body.length*.9){
      const result=await bucket.upload(packedPath,packed,{contentType:'application/octet-stream',cacheControl:'31536000',upsert:false});
      const error=result.error as {statusCode?:string;message?:string}|null;
      if(!error||String(error.statusCode)==='409'||String(error.statusCode)==='400'&&/exist|duplicate/i.test(error.message||''))metadata={jobsCatalogDigest:digest};
    }
  }catch{/* Compression cannot prevent a business update from being committed. */}
  return bucket.upload(path,body,{contentType:'application/json',cacheControl:'0',upsert:true,...(metadata?{metadata}:{})});
}

/** Backfill derivatives without rewriting a source or changing its version.
 * A second metadata read rejects a concurrent update or deletion. */
export async function prepareCatalogCopy(bucket:CatalogReadBucket&CatalogWriteBucket,path:string){
  if(!isRevalidatedJobCatalog(path)||path.endsWith('.gz'))throw Error('catalog_compression_path');
  const before=await bucket.info(path);if(before.error||!before.data)return{status:'unavailable'};
  const packedPath=compressedCatalogPath(path,before.data);if(!packedPath)return{status:'unversioned'};
  const original=await download(bucket,path);if(original.error||!original.data)return{status:'unavailable'};
  if(original.data.size<4096||original.data.size>CATALOG_MAX_BYTES)return{status:'size'};
  const body=Buffer.from(await original.data.arrayBuffer()),after=await bucket.info(path);
  if(after.error||!after.data||before.data.id!==after.data.id||before.data.version!==after.data.version)return{status:'changed'};
  const expected=before.data.metadata?.jobsCatalogDigest;
  if(expected!==undefined&&expected!==hash(body))return{status:'changed'};
  const packed=await encodeCatalog(body,packedPath);if(packed.length>=body.length*.9)return{status:'incompressible'};
  const stored=await bucket.upload(packedPath,packed,{contentType:'application/octet-stream',cacheControl:'31536000',upsert:false});
  const error=stored.error as {statusCode?:string;message?:string}|null;
  if(error&&!(String(error.statusCode)==='409'||String(error.statusCode)==='400'&&/exist|duplicate/i.test(error.message||'')))return{status:'failed'};
  return{status:error?'existing':'prepared',sourceBytes:body.length,packedBytes:packed.length};
}
