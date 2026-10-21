import { createHash, randomUUID } from 'node:crypto';
import type { CanvaFileFormat, PdfRenderResult, ResumeData } from '../../types.js';
import { getSupabaseServerClient } from './serverClient.js';
import { persistCanvaFiles, persistPdfRender, type StoredCanvaFile } from './pdfStorage.js';
import { RequestSecurityError } from '../http/requestSecurity.js';
import { validatePdfResponseSize } from '../http/guards.js';
// Renderer changes need a new cache namespace so previously paid drafts get fixed files
// on their next download, without changing their resume hash or payment authorization.
export const PAID_ENGINE_VERSION = 'canva-2026-10-presentation-phone-v4';
type Claim = { format: CanvaFileFormat; key: string; owned: boolean };
async function discardIncomplete(claims: Claim[], owner: string) {
 await Promise.allSettled(claims.filter(claim => claim.owned).map(claim => getSupabaseServerClient()
  .from('paid_file_cache').delete().eq('cache_key', claim.key).eq('owner', owner).is('files', null)));
}
async function claimFormats(version: string, resumeHash: string, formats: CanvaFileFormat[], owner: string) {
 const db = getSupabaseServerClient();
 const attempts = await Promise.allSettled(formats.map(async format => {
  const key = createHash('sha256').update(version + ':' + resumeHash + ':' + format).digest('hex');
  const { data: owned, error } = await db.rpc('claim_paid_file_cache', { cache_key_value: key, owner_value: owner });
  if (error || typeof owned !== 'boolean') throw new RequestSecurityError(503, 'Armazenamento temporariamente indisponível.');
  return { format, key, owned: owned === true };
 }));
 const claims = attempts.flatMap(attempt => attempt.status === 'fulfilled' ? [attempt.value] : []);
 if (attempts.some(attempt => attempt.status === 'rejected')) {
  await discardIncomplete(claims, owner);
  throw new RequestSecurityError(503, 'Armazenamento temporariamente indisponível.');
 }
 return claims;
}
async function cacheRow(claim: Claim) {
 for (let i=0; i<48; i++) {
  const { data, error } = await getSupabaseServerClient().from('paid_file_cache').select('files,page_count').eq('cache_key', claim.key).maybeSingle();
  if (error) throw new RequestSecurityError(503, 'Armazenamento temporariamente indisponível.');
  if (data?.files) return data as { files: StoredCanvaFile[]; page_count: number };
  await new Promise(resolve => setTimeout(resolve, 250));
 }
 throw new RequestSecurityError(409, 'O arquivo está sendo preparado. Tente novamente em instantes.');
}
export async function cachedPaidFiles(resume: ResumeData, resumeHash: string, formats: CanvaFileFormat[]) {
 const db = getSupabaseServerClient(), owner = randomUUID();
 const claims = await claimFormats(PAID_ENGINE_VERSION, resumeHash, formats, owner);
 const owned = claims.filter(claim => claim.owned);
 try {
  if (owned.length) {
   // A single layout/rasterization pass for all missing formats, including bot delivery.
   const { renderCanvaFiles } = await import('../canva/canvaFiles.js');
   const rendered = await renderCanvaFiles(resume, { formats: owned.map(claim => claim.format) });
   for (const claim of owned) {
    const files = await persistCanvaFiles(rendered.files.filter(file => file.format === claim.format), resume,
     { template: rendered.template, pageCount: rendered.pageCount, cacheKey: claim.key });
    const { data, error } = await db.from('paid_file_cache').update({ files, page_count: rendered.pageCount, lease_until: null })
     .eq('cache_key', claim.key).eq('owner', owner).select('cache_key');
    if (error || !data?.length) throw new RequestSecurityError(503, 'Não foi possível finalizar o arquivo. Tente novamente.');
   }
  }
  const rows = await Promise.all(claims.map(cacheRow));
  const bucket = process.env.SUPABASE_PDF_BUCKET || 'pdf-renders';
  const files = await Promise.all(rows.flatMap(row => row.files).map(async file => {
   const { data, error } = await db.storage.from(bucket).createSignedUrl(file.storagePath, 300);
   if (error || !data?.signedUrl) throw new RequestSecurityError(503, 'Entrega temporariamente indisponível.');
   return { ...file, downloadUrl: data.signedUrl };
  }));
  return { engine: 'canva', pageCount: Math.max(...rows.map(row => row.page_count)), files };
 } catch (error) {
  await discardIncomplete(claims, owner);
  throw error;
 }
}

// Preserve the legacy PDF response while caching the private file and its small metadata.
// PDF bytes stay in storage rather than in PostgreSQL.
export async function cachedPaidLegacyPdf(resume: ResumeData, resumeHash: string): Promise<PdfRenderResult> {
 const db=getSupabaseServerClient(),owner=randomUUID();
 const [claim]=await claimFormats('pdfmake-2026-10-presentation-phone-v2',resumeHash,['pdf'],owner);
 try {
  if(claim.owned) {
   const {renderResumePdf}=await import('../pdf/resumePdf.js');
   const rendered=await renderResumePdf({resume,options:{persist:false,source:'download',watermark:false}});
   if(!validatePdfResponseSize(rendered.byteLength)) throw new RequestSecurityError(413,'PDF muito grande para resposta direta.');
   const stored=await persistPdfRender(rendered,resume,{requireStorage:true,cacheKey:claim.key});
   const {pdfBase64:_bytes,signedUrl:_url,...metadata}=stored;
   const file={format:'pdf',fileName:stored.fileName,contentType:'application/pdf',byteLength:stored.byteLength,
    storagePath:stored.storagePath!,legacyResult:metadata};
   const {data,error}=await db.from('paid_file_cache').update({files:[file],page_count:stored.pageCount,lease_until:null})
    .eq('cache_key',claim.key).eq('owner',owner).select('cache_key');
   if(error||!data?.length) throw new RequestSecurityError(503,'Não foi possível finalizar o arquivo. Tente novamente.');
   return stored;
  }
  const row=await cacheRow(claim),file=row.files[0] as StoredCanvaFile & {legacyResult:Omit<PdfRenderResult,'pdfBase64'|'signedUrl'>};
  const bucket=db.storage.from(process.env.SUPABASE_PDF_BUCKET||'pdf-renders');
  const [download,signed]=await Promise.all([bucket.download(file.storagePath),bucket.createSignedUrl(file.storagePath,300)]);
  if(download.error||!download.data||signed.error||!signed.data?.signedUrl) throw new RequestSecurityError(503,'Entrega temporariamente indisponível.');
  return {...file.legacyResult,pdfBase64:Buffer.from(await download.data.arrayBuffer()).toString('base64'),signedUrl:signed.data.signedUrl};
 } catch(error) {await discardIncomplete([claim],owner);throw error;}
}
