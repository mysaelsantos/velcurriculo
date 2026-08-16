import type { PdfRenderRequest, ResumeData } from '../../types.js';

export const MAX_JSON_BODY_BYTES = 1_500_000;
export const MAX_PDF_RESPONSE_BYTES = 3_200_000;

export function jsonSize(value: unknown) {
  return Buffer.byteLength(JSON.stringify(value ?? {}), 'utf8');
}

export function validateRequestBodySize(value: unknown) {
  return jsonSize(value) <= MAX_JSON_BODY_BYTES;
}

export function validatePdfResponseSize(byteLength: number) {
  return byteLength <= MAX_PDF_RESPONSE_BYTES;
}

export function isValidResumePayload(resume: unknown): resume is ResumeData {
  const candidate = resume as Partial<ResumeData> | undefined;
  return Boolean(candidate?.personalInfo && candidate?.style);
}

export function isValidPdfRenderRequest(body: unknown): body is PdfRenderRequest {
  return isValidResumePayload((body as PdfRenderRequest | undefined)?.resume);
}
