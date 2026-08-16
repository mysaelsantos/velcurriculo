import type { PdfRenderResult, ResumeData } from '../../types.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from './serverClient.js';

const PDF_BUCKET = process.env.SUPABASE_PDF_BUCKET || 'pdf-renders';

function storagePathFor(result: PdfRenderResult, resume: ResumeData) {
  const day = new Date().toISOString().slice(0, 10);
  const email = resume.personalInfo?.email?.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'anonymous';
  const id = crypto.randomUUID();
  return `${day}/${email}/${id}-${result.fileName}`;
}

export async function persistPdfRender(
  result: PdfRenderResult,
  resume: ResumeData,
  options: { requireStorage?: boolean } = {}
) {
  if (!hasSupabaseServerConfig()) {
    if (options.requireStorage) throw new Error('Supabase storage is not configured.');
    return result;
  }

  const supabase = getSupabaseServerClient();
  const path = storagePathFor(result, resume);
  const bytes = Buffer.from(result.pdfBase64, 'base64');

  const upload = await supabase.storage
    .from(PDF_BUCKET)
    .upload(path, bytes, {
      contentType: 'application/pdf',
      upsert: false
    });

  if (upload.error) {
    if (options.requireStorage) throw upload.error;
    result.diagnostics.warnings.push({ code: 'storage_upload_failed', message: upload.error.message });
    return result;
  }

  const signed = await supabase.storage.from(PDF_BUCKET).createSignedUrl(path, 60 * 60);

  const insert = await supabase.from('pdf_renders').insert({
    storage_path: path,
    file_name: result.fileName,
    byte_length: result.byteLength,
    page_count: result.pageCount,
    template: result.diagnostics.template,
    source: 'pdfmake',
    customer_email: resume.personalInfo?.email || null,
    customer_name: resume.personalInfo?.name || null,
    diagnostics: result.diagnostics
  });

  if (insert.error) {
    if (options.requireStorage) throw insert.error;
    result.diagnostics.warnings.push({ code: 'pdf_render_insert_failed', message: insert.error.message });
  }

  return {
    ...result,
    storagePath: path,
    signedUrl: signed.data?.signedUrl
  };
}
