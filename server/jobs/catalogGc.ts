import {JOB_CATALOG_PATHS} from './catalogPolicy.js';
import {COMPRESSED_CATALOG_ROOT,compressedCatalogPath,type CatalogReadBucket} from './catalogCompression.js';
type GcBucket=CatalogReadBucket&{
  list(prefix:string,options:{limit:number;sortBy:{column:string;order:string}}):PromiseLike<{data:{name:string;created_at?:string|null;updated_at?:string|null}[]|null;error:unknown}>;
  remove(paths:string[]):PromiseLike<{error:unknown}>;
};
/** Collect only old derived copies. Preserve every current version and fail
 * closed if an authoritative version cannot be checked. Never list user files. */
export async function collectCatalogCopies(bucket:GcBucket,now=Date.now()){
  const current=await Promise.all(JOB_CATALOG_PATHS.filter(path=>!path.endsWith('.gz')).map(async path=>{
    const info=await bucket.info(path);
    if(info.error){const e=info.error as {statusCode?:string;message?:string};
      if(['400','404'].includes(String(e.statusCode))&&/not.found|does.not.exist/i.test(e.message||''))return null;
      throw Error('catalog_gc_metadata_unavailable');
    }
    if(!info.data?.id||!info.data.version)throw Error('catalog_gc_metadata_unavailable');
    return compressedCatalogPath(path,info.data);
  }));
  const keep=new Set(current.filter((path):path is string=>!!path));
  const listed=await bucket.list(COMPRESSED_CATALOG_ROOT,{limit:500,sortBy:{column:'created_at',order:'asc'}});
  if(listed.error)throw Error('catalog_gc_list_unavailable');
  const remove=(listed.data||[]).filter(file=>{
    const created=Date.parse(file.created_at||'');
    return /^[a-f0-9]{64}-[a-f0-9]{64}\.bin$/.test(file.name)&&Number.isFinite(created)
      &&created<now-7*86400000&&!keep.has(COMPRESSED_CATALOG_ROOT+'/'+file.name);
  }).slice(0,100).map(file=>COMPRESSED_CATALOG_ROOT+'/'+file.name);
  if(remove.length){const result=await bucket.remove(remove);if(result.error)throw Error('catalog_gc_remove_unavailable');}
  return{checked:(listed.data||[]).length,removed:remove.length};
}
