import type { PdfRenderRequest, ResumeData } from '../../types.js';
import { MIN_RESUME_FONT_SCALE, MIN_RESUME_SPACING_SCALE } from '../../shared/resumeLayoutSettings.js';

export const MAX_JSON_BODY_BYTES = 1_500_000;
export const MAX_PDF_RESPONSE_BYTES = 3_200_000;

export function jsonSize(value: unknown) {
  return Buffer.byteLength(JSON.stringify(value ?? {}), 'utf8');
}

export function validateRequestBodySize(value: unknown) {
  try { return jsonSize(value) <= MAX_JSON_BODY_BYTES; } catch { return false; }
}

export function validatePdfResponseSize(byteLength: number) {
  return byteLength <= MAX_PDF_RESPONSE_BYTES;
}

export function isValidResumePayload(resume: unknown): resume is ResumeData {
  if (!resume || typeof resume !== 'object' || Array.isArray(resume)) return false;
  const candidate = resume as Partial<ResumeData>;
  if (!candidate.personalInfo || typeof candidate.personalInfo !== 'object' || Array.isArray(candidate.personalInfo) ||
      !candidate.style || typeof candidate.style !== 'object' || Array.isArray(candidate.style)) return false;
  for (const [key, value] of Object.entries(candidate.personalInfo)) {
    if (value !== undefined && typeof value !== 'string') return false;
    if (typeof value === 'string' && value.length > (key === 'profilePicture' ? MAX_JSON_BODY_BYTES : 2000)) return false;
  }
  if (candidate.summary !== undefined && (typeof candidate.summary !== 'string' || candidate.summary.length > 20000)) return false;
  if (typeof candidate.style.template !== 'string' || typeof candidate.style.color !== 'string') return false;
  if (!/^#[a-f0-9]{3,8}$/i.test(candidate.style.color) || candidate.style.template.length > 80) return false;
  for (const key of ['showQRCode', 'showLinkedinQr', 'fitToOnePage']) {
    const value = (candidate.style as any)[key];
    if (value !== undefined && typeof value !== 'boolean') return false;
  }
  const arrays = ['experiences', 'education', 'courses', 'languages', 'skills', 'qrLinks'];
  for (const [key, minimum] of [['fontScale', MIN_RESUME_FONT_SCALE], ['spacingScale', MIN_RESUME_SPACING_SCALE]] as const) {
    const value = candidate.style[key];
    if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > 1)) return false;
  }
  for (const key of arrays) {
    const value = (candidate as any)[key];
    if (value !== undefined && (!Array.isArray(value) || value.length > 100)) return false;
  }
  if (candidate.skills?.some(skill => typeof skill !== 'string' || skill.length > 2000)) return false;
  for (const key of ['experiences', 'education', 'courses', 'languages', 'qrLinks']) {
    const rows = (candidate as any)[key] as unknown[] | undefined;
    if (rows?.some(row => !row || typeof row !== 'object' || Array.isArray(row) ||
        Object.entries(row).some(([field,value]) => key==='qrLinks'&&field==='enabled'
          ? value!==undefined&&typeof value!=='boolean'
          : value !== undefined && (typeof value !== 'string' || value.length > 20000)))) return false;
  }
  const scan = (value: unknown, depth = 0): boolean => {
    if (depth > 12) return false;
    if (typeof value === 'string') return value.length <= MAX_JSON_BODY_BYTES;
    if (typeof value === 'number') return Number.isFinite(value);
    if (!value || typeof value !== 'object') return true;
    return Object.values(value).every(item => scan(item, depth + 1));
  };
  return scan(candidate);
}

export function isValidPdfRenderRequest(body: unknown): body is PdfRenderRequest {
  return isValidResumePayload((body as PdfRenderRequest | undefined)?.resume);
}
