import type { PdfRenderResult, ResumeData } from '../../types.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from './serverClient.js';

const PDF_BUCKET = process.env.SUPABASE_PDF_BUCKET || 'pdf-renders';

function storagePathFor(result: PdfRenderResult, resume: ResumeData) {
  const day = new Date().toISOString().slice(0, 10);
  const email = resume.personalInfo?.email?.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'anonymous';
  const id = crypto.randomUUID();
  return `${day}/${email}/${id}-${result.fileName}`;
}

export type StoredCanvaFile = {
  format: 'pdf' | 'png' | 'docx';
  fileName: string;
  contentType: string;
  byteLength: number;
  storagePath: string;
  page?: number;
};

/**
 * Guarda os arquivos do motor Canva (PDF, PNG e Word do bot do WhatsApp) no bucket privado.
 * So o PDF entra em `pdf_renders` (a aba "PDFs gerados" do admin), com source 'canva'.
 * Sempre exige o storage: e o caminho do arquivo que o bot manda ao cliente.
 */
export async function persistCanvaFiles(
  files: Array<{ format: 'pdf' | 'png' | 'docx'; fileName: string; contentType: string; bytes: Buffer; page?: number }>,
  resume: ResumeData,
  meta: { template: string; pageCount: number; cacheKey?: string },
): Promise<StoredCanvaFile[]> {
  if (!hasSupabaseServerConfig()) throw new Error('Supabase storage is not configured.');
  const supabase = getSupabaseServerClient();
  const day = new Date().toISOString().slice(0, 10);
  const email = resume.personalInfo?.email?.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'anonymous';
  const batch = crypto.randomUUID();
  const stored: StoredCanvaFile[] = [];

  for (const file of files) {
    const path = meta.cacheKey ? `cache/${meta.cacheKey}/${file.format}-${file.page || 1}.${file.format}` : `${day}/${email}/${batch}-${file.fileName}`;
    const upload = await supabase.storage.from(PDF_BUCKET).upload(path, file.bytes, {
      contentType: file.contentType,
      upsert: Boolean(meta.cacheKey),
    });
    if (upload.error) throw upload.error;
    stored.push({
      format: file.format,
      fileName: file.fileName,
      contentType: file.contentType,
      byteLength: file.bytes.byteLength,
      storagePath: path,
      ...(file.page ? { page: file.page } : {}),
    });

    if (file.format === 'pdf') {
      const insert = await supabase.from('pdf_renders').insert({
        storage_path: path,
        file_name: file.fileName,
        byte_length: file.bytes.byteLength,
        page_count: meta.pageCount,
        template: meta.template,
        source: 'canva',
        customer_email: resume.personalInfo?.email || null,
        customer_name: resume.personalInfo?.name || null,
        diagnostics: { engine: 'canva', formats: files.map(item => item.format) },
      });
      // O registro no admin e informativo: falhar nele nao pode impedir a entrega ao cliente.
      if (insert.error) console.warn('[persistCanvaFiles] admin record unavailable');
    }
  }

  return stored;
}

export async function persistPdfRender(
  result: PdfRenderResult,
  resume: ResumeData,
  options: { requireStorage?: boolean; cacheKey?: string } = {}
) {
  if (!hasSupabaseServerConfig()) {
    if (options.requireStorage) throw new Error('Supabase storage is not configured.');
    return result;
  }

  const supabase = getSupabaseServerClient();
  const path = options.cacheKey ? `cache/${options.cacheKey}/pdf-1.pdf` : storagePathFor(result, resume);
  const bytes = Buffer.from(result.pdfBase64, 'base64');

  const upload = await supabase.storage
    .from(PDF_BUCKET)
    .upload(path, bytes, {
      contentType: 'application/pdf',
      upsert: Boolean(options.cacheKey)
    });

  if (upload.error) {
    if (options.requireStorage) throw upload.error;
    result.diagnostics.warnings.push({ code: 'storage_upload_failed', message: upload.error.message });
    return result;
  }

  const signed = await supabase.storage.from(PDF_BUCKET).createSignedUrl(path, 300);
  if (signed.error && options.requireStorage) throw signed.error;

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
