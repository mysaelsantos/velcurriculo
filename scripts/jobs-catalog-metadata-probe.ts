import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {getSupabaseServerClient} from '../server/supabase/serverClient.js';
const bucket=getSupabaseServerClient().storage.from(process.env.SUPABASE_PDF_BUCKET||'pdf-renders');
const path='jobs/catalog-optimization-probe/'+randomUUID()+'.json';
const body=Buffer.from(JSON.stringify({synthetic:true,payload:'sample '.repeat(1000)}));
const digest=createHash('sha256').update(body).digest('hex');let created=false;
try{
 const upload=await bucket.upload(path,body,{upsert:false,contentType:'application/json',metadata:{jobsCatalogDigest:digest}});
 assert(!upload.error,'synthetic_upload_failed');created=true;
 const info=await bucket.info(path);assert(!info.error&&info.data,'synthetic_info_failed');
 const metadata=info.data.metadata as Record<string,unknown>|undefined;
 console.log(JSON.stringify({rootFields:Object.keys(info.data),metadataFields:Object.keys(metadata||{}),digestMatches:metadata?.jobsCatalogDigest===digest}));
 const overwritten=await bucket.upload(path,Buffer.from('{"synthetic":"legacy-write"}'),{upsert:true,contentType:'application/json'});
 assert(!overwritten.error,'synthetic_legacy_overwrite_failed');
 const legacy=await bucket.info(path);assert(!legacy.error&&legacy.data,'synthetic_legacy_info_failed');
 console.log(JSON.stringify({legacyWriteClearsDigest:!legacy.data.metadata?.jobsCatalogDigest,versionChanged:legacy.data.version!==info.data.version}));
}finally{
 if(created){const removed=await bucket.remove([path]);assert(!removed.error,'synthetic_cleanup_failed');console.log(JSON.stringify({syntheticProbeRemoved:true}));}
}
