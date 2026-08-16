import type { PdfRenderRequest, PdfRenderResult, ResumeData } from '../types';
import { describePdfWarningCodes } from '../shared/pdfWarnings';

export const NEW_PDF_ENGINE_ENABLED = import.meta.env.VITE_PDF_ENGINE === 'new';
export const REAL_PDF_PREVIEW_ENABLED = import.meta.env.VITE_PDF_PREVIEW_ENGINE === 'new';

export function pdfBase64ToBlob(base64: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'application/pdf' });
}

export function describePdfWarnings(result: PdfRenderResult): string | null {
  return describePdfWarningCodes((result.diagnostics?.warnings || []).map(warning => warning.code));
}

export function downloadPdfResult(result: PdfRenderResult) {
  const blob = pdfBase64ToBlob(result.pdfBase64);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = result.fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Revogar no mesmo tick do clique cancela o download em Safari/Firefox.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function renderServerPdf(
  resume: ResumeData,
  options: PdfRenderRequest['options'] = {}
): Promise<PdfRenderResult> {
  if (options.source && options.source !== 'preview') {
    throw new Error('Download limpo deve usar renderCleanServerPdf com renderToken.');
  }

  const response = await fetch('/api/pdf/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      resume,
      options: {
        engine: 'new',
        includeDiagnostics: true,
        ...options
      }
    } satisfies PdfRenderRequest)
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || 'Erro ao gerar PDF no servidor.');
  }

  return response.json();
}

export async function renderServerPdfPreview(resume: ResumeData): Promise<PdfRenderResult> {
  return renderServerPdf(resume, { source: 'preview', persist: false, watermark: true });
}

export async function renderCleanServerPdf(_resume: ResumeData, renderToken: string): Promise<PdfRenderResult> {
  const response = await fetch('/api/pdf/render', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      options: {
        engine: 'new',
        includeDiagnostics: true,
        source: 'download',
        persist: true,
        watermark: false,
        renderToken
      }
    })
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || 'Erro ao gerar PDF no servidor.');
  }

  return response.json();
}
