import type { Course, Education, Experience, Language, ResumeData } from '../types';
import {runWithAiSession,isAiSessionBlockedError} from './velAiSession';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
// @ts-ignore
import mammoth from 'mammoth';
import { enhanceText, suggestSkills, type EnhanceTextRequest } from './aiTextService';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../shared/resumeLimits';
import { ANALYZE_CLIENT_MAX_PAYLOAD_BYTES } from '../shared/analyzeLimits';
import { stripInvalidXmlChars } from '../shared/xmlText';
import {
  DOCX_MIME_TYPE,
  MAX_IMPORT_FILE_BYTES,
  PDF_MIME_TYPE,
  getImportFileKind,
  getImportFileValidationError,
  getSupportedImageMimeType,
} from './importFileValidation';
import { formatPdfTextItems } from './pdfTextLayout';
import { extrairAvisosDeMeta, type ImportWarnings } from '../shared/importWarnings';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerSrc;

export type AnalyzeResumeMode = 'full_resume' | 'work_experience_only';
export type AnalyzePayload = {
  payload: string | string[];
  mimeType: string;
};

type WorkExperienceImport = Omit<Experience, 'id' | 'description'> & { description?: string };
const MAX_VERCEL_FUNCTION_PAYLOAD_BYTES = 4.5 * 1024 * 1024;
// Mesmo teto que o servidor aceita: ver `shared/analyzeLimits.ts`.
const SAFE_FUNCTION_PAYLOAD_BYTES = ANALYZE_CLIENT_MAX_PAYLOAD_BYTES;
const SAFE_IMAGE_BASE64_BYTES = Math.floor(SAFE_FUNCTION_PAYLOAD_BYTES * 0.88);
const MAX_TEXT_PDF_PAGES = 12;
const MAX_EXTRACTED_TEXT_CHARS = 60000;

async function handleResponse(response: Response, context: string) {
  if (!response.ok) {
    let errorMessage = 'Erro desconhecido';
    try {
      const errorBody = await response.json();
      errorMessage = errorBody.message || errorBody.error?.message || response.statusText;
    } catch {
      errorMessage = response.statusText;
    }
    console.error(`[${context}] Falha na requisicao: ${errorMessage}`);
    throw new Error(errorMessage || 'Falha na comunicacao com o servidor.');
  }

  try {
    return await response.json();
  } catch {
    throw new Error('Resposta invalida do servidor de analise. Verifique se as funcoes de API estao rodando.');
  }
}

const createClientId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

// A importacao le PDF (pdfjs) e DOCX (mammoth) sem nenhum saneamento. Um caractere de controle
// no arquivo de origem chegaria intacto ao `word/document.xml` do export e o Word recusaria o
// pacote — por isso a limpeza comeca aqui, na entrada.
const normalizeText = (value: unknown) => stripInvalidXmlChars(String(value ?? '')).trim();

const readFileAsArrayBuffer = async (file: File): Promise<ArrayBuffer> => {
  const reader = new FileReader();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error('Nao foi possivel ler o arquivo no navegador. Tente selecionar o arquivo novamente.'));
    reader.readAsArrayBuffer(file);
  });
};

const readFileAsBase64 = async (file: File): Promise<string> => {
  const reader = new FileReader();
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const [, base64 = ''] = dataUrl.split(',');
      if (!base64) {
        reject(new Error('Nao foi possivel preparar o arquivo para analise.'));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Nao foi possivel ler o arquivo no navegador. Tente selecionar o arquivo novamente.'));
    reader.readAsDataURL(file);
  });
};

const withClientIds = (data: Partial<ResumeData>): Partial<ResumeData> => ({
  ...data,
  experiences: Array.isArray(data.experiences)
    ? data.experiences.map((experience) => ({
        id: experience.id || createClientId('exp'),
        jobTitle: normalizeText(experience.jobTitle),
        company: normalizeText(experience.company),
        location: normalizeText(experience.location),
        startDate: normalizeText(experience.startDate),
        endDate: normalizeText(experience.endDate),
        description: normalizeText(experience.description),
      })).slice(0, MAX_PROFESSIONAL_EXPERIENCES)
    : [],
  education: Array.isArray(data.education)
    ? data.education.map((education: Education) => ({
        id: education.id || createClientId('edu'),
        degree: normalizeText(education.degree),
        institution: normalizeText(education.institution),
        startDate: normalizeText(education.startDate),
        endDate: normalizeText(education.endDate),
      }))
    : [],
  courses: Array.isArray(data.courses)
    ? data.courses.map((course: Course) => ({
        id: course.id || createClientId('course'),
        name: normalizeText(course.name),
        institution: normalizeText(course.institution),
        completionDate: normalizeText(course.completionDate),
      }))
    : [],
  languages: Array.isArray(data.languages)
    ? data.languages.map((language: Language) => ({
        id: language.id || createClientId('lang'),
        language: normalizeText(language.language),
        proficiency: normalizeText(language.proficiency) as Language['proficiency'],
      }))
    : [],
  skills: Array.isArray(data.skills) ? data.skills.map(normalizeText).filter(Boolean) : [],
});

const extractTextFromPDF = async (file: File): Promise<string> => {
  const arrayBuffer = await readFileAsArrayBuffer(file);
  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await pdfjsLib.getDocument(arrayBuffer).promise;
  } catch {
    throw new Error('Nao foi possivel ler o PDF. Verifique se o arquivo nao esta corrompido, protegido por senha ou exporte novamente.');
  }
  let fullText = '';
  const maxPages = MAX_TEXT_PDF_PAGES;
  const pagesToProcess = Math.min(pdf.numPages, maxPages);

  for (let pageNumber = 1; pageNumber <= pagesToProcess; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const textContent = await page.getTextContent();
    const pageText = formatPdfTextItems(textContent.items as any[]);
    fullText += `${pageText}\n\n`;
    if (fullText.length >= MAX_EXTRACTED_TEXT_CHARS) break;
  }

  return fullText.slice(0, MAX_EXTRACTED_TEXT_CHARS);
};

const extractTextFromDocx = async (file: File): Promise<string> => {
  const arrayBuffer = await readFileAsArrayBuffer(file);
  try {
    const result = await mammoth.extractRawText({ arrayBuffer });
    return result.value;
  } catch {
    throw new Error('Nao foi possivel ler o arquivo Word. Tente salvar como PDF.');
  }
};

const compressImage = async (file: File): Promise<string> => (
  new Promise((resolve, reject) => {
    const sourceMimeType = getSupportedImageMimeType(file);
    if (!sourceMimeType) {
      reject(new Error('Formato de imagem nao suportado. Use JPG, PNG ou WEBP.'));
      return;
    }

    const imageBlob = file.type === sourceMimeType ? file : file.slice(0, file.size, sourceMimeType);
    const imageUrl = URL.createObjectURL(imageBlob);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(imageUrl);
      const sourceWidth = img.naturalWidth || img.width;
      const sourceHeight = img.naturalHeight || img.height;

      if (!sourceWidth || !sourceHeight) {
        reject(new Error('Imagem invalida ou vazia. Tente outra imagem em JPG, PNG ou WEBP.'));
        return;
      }

      const attempts = [
        { maxSide: 2400, quality: 0.92 },
        { maxSide: 2200, quality: 0.9 },
        { maxSide: 1900, quality: 0.88 },
        { maxSide: 1600, quality: 0.84 },
      ];
      let fallbackBase64 = '';

      for (const attempt of attempts) {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, attempt.maxSide / Math.max(sourceWidth, sourceHeight));
        canvas.width = Math.max(1, Math.round(sourceWidth * scale));
        canvas.height = Math.max(1, Math.round(sourceHeight * scale));

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Falha ao processar imagem no navegador.'));
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const dataUrl = canvas.toDataURL('image/jpeg', attempt.quality);
        const [, base64 = ''] = dataUrl.split(',');
        if (!base64 || dataUrl === 'data:,') continue;
        fallbackBase64 = base64;
        if (base64.length <= SAFE_IMAGE_BASE64_BYTES) {
          resolve(base64);
          return;
        }
      }

      if (!fallbackBase64) {
        reject(new Error('Nao foi possivel preparar a imagem para analise.'));
        return;
      }

      resolve(fallbackBase64);
    };

    img.onerror = () => {
      URL.revokeObjectURL(imageUrl);
      reject(new Error('Nao foi possivel abrir a imagem. Use JPG, PNG ou WEBP.'));
    };

    img.src = imageUrl;
  })
);

const formatBrazilianPhone = (phone: string): string => {
  if (!phone) return '';

  const digits = phone.replace(/\D/g, '');
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;

  return phone;
};

export const buildAnalyzePayload = async (file: File): Promise<AnalyzePayload> => {
  let payload: string | string[] = '';
  let mimeType = 'text/plain';
  const validationError = getImportFileValidationError(file, { maxBytes: MAX_IMPORT_FILE_BYTES });
  if (validationError) throw new Error(validationError);
  const fileKind = getImportFileKind(file);

  if (fileKind === 'pdf') {
    const extractedText = await extractTextFromPDF(file);
    const isImagePdf = extractedText.trim().length < 100;

    if (isImagePdf) {
      payload = await readFileAsBase64(file);
      mimeType = PDF_MIME_TYPE;
    } else {
      payload = extractedText;
      mimeType = 'text/plain';
    }
  } else if (fileKind === 'docx') {
    payload = await extractTextFromDocx(file);
    mimeType = 'text/plain';
  } else if (fileKind === 'image') {
    payload = await compressImage(file);
    mimeType = 'image/jpeg';
  } else {
    throw new Error(fileKind === 'legacy_doc'
      ? 'Arquivos .doc antigos nao sao suportados. Salve ou exporte como .docx ou PDF.'
      : 'Formato de arquivo nao suportado. Use PDF, DOCX, JPG, PNG ou WEBP.');
  }

  return { payload, mimeType };
};

const sendAnalyzeRequest = async (file: File, mode: AnalyzeResumeMode) => {
  return runWithAiSession(async signal=>{
  const { payload, mimeType } = await buildAnalyzePayload(file);
  signal.throwIfAborted();
  const requestBody = JSON.stringify({ payload, mimeType, mode });
  const requestBytes = new TextEncoder().encode(requestBody).length;

  if (requestBytes > SAFE_FUNCTION_PAYLOAD_BYTES) {
    const limitMb = Math.floor(MAX_VERCEL_FUNCTION_PAYLOAD_BYTES / (1024 * 1024));
    throw new Error(`Arquivo muito grande para analise direta. Use um PDF menor que ${limitMb} MB ou exporte uma versao mais leve.`);
  }

  let response: Response;
  try {
    response = await fetch('/api/analyze-resume-pdf', {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: requestBody,
    });
  } catch (error) {
    if(isAiSessionBlockedError(error)||signal.aborted)throw error;
    throw new Error('Nao foi possivel conectar ao servidor de analise. Verifique se o localhost esta rodando com as funcoes de API.');
  }

  return handleResponse(response, 'analyzeResumePDF');
  });
};

export type ImportedResume = {
  resume: Partial<ResumeData>;
  /** Experiencias descartadas por exceder `MAX_PROFESSIONAL_EXPERIENCES`. */
  droppedExperiences: number;
} & ImportWarnings;

export const analyzeResumePDF = async (
  file: File,
  mode: AnalyzeResumeMode = 'full_resume',
): Promise<ImportedResume> => {
  const data = await sendAnalyzeRequest(file, mode);
  const { _meta, ...cleanData } = data as Partial<ResumeData> & { _meta?: unknown };
  const normalized = withClientIds(cleanData);

  if (normalized.personalInfo?.phone) {
    normalized.personalInfo.phone = formatBrazilianPhone(normalized.personalInfo.phone);
  }

  // O corte acontecia em silencio: quem importava um curriculo com 12 empregos perdia 2 sem
  // saber. No formulario manual ja existe aviso (`ResumeForm.tsx`).
  const recebidas = Array.isArray(cleanData.experiences) ? cleanData.experiences.length : 0;
  return {
    resume: normalized,
    droppedExperiences: Math.max(0, recebidas - MAX_PROFESSIONAL_EXPERIENCES),
    ...extrairAvisosDeMeta(_meta),
  };
};

export const analyzeWorkExperiencePDF = async (file: File): Promise<WorkExperienceImport[]> => {
  const data = await sendAnalyzeRequest(file, 'work_experience_only');
  const experiences = Array.isArray(data) ? data : data.experiences;

  if (!Array.isArray(experiences)) return [];

  return experiences
    .map((experience: Partial<Experience>) => ({
      company: normalizeText(experience.company),
      jobTitle: normalizeText(experience.jobTitle),
      location: normalizeText(experience.location),
      startDate: normalizeText(experience.startDate),
      endDate: normalizeText(experience.endDate),
      description: normalizeText(experience.description),
    }))
    .filter((experience: WorkExperienceImport) => experience.company || experience.jobTitle)
    .slice(0, MAX_PROFESSIONAL_EXPERIENCES);
};

export {
  enhanceText,
  suggestSkills,
};

export type {
  EnhanceTextRequest,
};
