import {gunzip} from 'node:zlib';
import {promisify} from 'node:util';
const unzip=promisify(gunzip);
const deeplyFrozen=new WeakSet<object>();
export function isFrozenCatalog(value:unknown):boolean{return !!value&&typeof value==='object'&&deeplyFrozen.has(value);}
export function freezeCatalog<T>(value:T):T{
  const pending:unknown[]=[value];
  while(pending.length){
    const item=pending.pop();if(!item||typeof item!=='object'||deeplyFrozen.has(item))continue;
    for(const child of Object.values(item))if(child&&typeof child==='object')pending.push(child);
    Object.freeze(item);
    deeplyFrozen.add(item);
  }
  return value;
}
/** Cache only read-only catalog snapshots. Mutable operational reads still
 * parse their own copies. Weak keys follow the bounded Blob cache's lifetime. */
export class CatalogJsonCache{
  private parsed=new WeakMap<Blob,{encoding:string;task:Promise<unknown>}>();
  read<T>(blob:Blob,encoding:'json'|'gzip'='json'):Promise<T>{
    const previous=this.parsed.get(blob);
    if(previous){if(previous.encoding!==encoding)throw Error('catalog_encoding_mismatch');return previous.task as Promise<T>;}
    const task=(async()=>{
      // The 16 MB retention/compression budget is not a new limit on existing
      // JSON catalogs (employer registries can legitimately exceed it).
      if(encoding==='gzip'&&blob.size>8_000_000)throw Error('catalog_json_size');
      const text=encoding==='gzip'?(await unzip(Buffer.from(await blob.arrayBuffer()),{maxOutputLength:25_000_000})).toString('utf8'):await blob.text();
      return freezeCatalog(JSON.parse(text));
    })();
    this.parsed.set(blob,{encoding,task});
    task.catch(()=>{if(this.parsed.get(blob)?.task===task)this.parsed.delete(blob);});
    return task as Promise<T>;
  }
}
export const publicCatalogJson=new CatalogJsonCache();
