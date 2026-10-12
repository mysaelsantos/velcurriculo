import type { Course, Education, Experience, Language, ResumeData } from '../types';
import {runWithAiSession,isAiSessionBlockedError} from './velAiSession';
import {startProcessing} from './processingMetrics';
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
import { extrairAvisosDeMeta, type ImportWarnings } from '../shared/importWarnings';
import {readImportedSocials,type ImportedSocial} from '../shared/importSocials';
import {normalizeImportedAge} from '../shared/velAge';


export type AnalyzeResumeMode = 'full_resume' | 'work_experience_only';
export type AnalyzePayload = {
  payload: string | string[];
  mimeType: string;
  documentLinks?:string[];
};

type WorkExperienceImport = Omit<Experience, 'id' | 'description'> & { description?: string };
const MAX_VERCEL_FUNCTION_PAYLOAD_BYTES = 4.5 * 1024 * 1024;
// Mesmo teto que o servidor aceita: ver `shared/analyzeLimits.ts`.
const SAFE_FUNCTION_PAYLOAD_BYTES = ANALYZE_CLIENT_MAX_PAYLOAD_BYTES;
const SAFE_IMAGE_BASE64_BYTES = Math.floor(SAFE_FUNCTION_PAYLOAD_BYTES * 0.88);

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

const readFileAsArrayBuffer = async (file: File,signal?:AbortSignal): Promise<ArrayBuffer> => {
  signal?.throwIfAborted();
  const reader = new FileReader();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const abort=()=>reader.abort();
    reader.onloadend=()=>signal?.removeEventListener('abort',abort);
    reader.onabort=()=>reject(signal?.reason||new DOMException('Leitura cancelada.','AbortError'));
    signal?.addEventListener('abort',abort,{once:true});
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error('Nao foi possivel ler o arquivo no navegador. Tente selecionar o arquivo novamente.'));
    reader.readAsArrayBuffer(file);
  });
};

const readFileAsBase64 = async (file: Blob,signal?:AbortSignal): Promise<string> => {
  signal?.throwIfAborted();
  const reader = new FileReader();
  return new Promise<string>((resolve, reject) => {
    const abort=()=>reader.abort();
    reader.onloadend=()=>signal?.removeEventListener('abort',abort);
    reader.onabort=()=>reject(signal?.reason||new DOMException('Leitura cancelada.','AbortError'));
    signal?.addEventListener('abort',abort,{once:true});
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
  ...(data.personalInfo?{personalInfo:{...data.personalInfo,age:normalizeImportedAge(data.personalInfo.age)}}:{}),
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

const extractTextFromPDF = async (file: File,signal?:AbortSignal): Promise<string> => {
  const [arrayBuffer,reader]=await Promise.all([readFileAsArrayBuffer(file,signal),import('./importPdfText')]);
  return reader.extractPdfText(arrayBuffer,signal);
};

const extractTextFromDocx = async (file: File,signal?:AbortSignal): Promise<string> => {
  const [arrayBuffer,module]=await Promise.all([readFileAsArrayBuffer(file,signal),import('mammoth')]);
  signal?.throwIfAborted();
  try {
    const result = await module.default.extractRawText({ arrayBuffer });
    signal?.throwIfAborted();
    const {docxHyperlinks}=await import('../shared/importDocxLinks');
    const links=docxHyperlinks(arrayBuffer);signal?.throwIfAborted();
    return result.value+(links.length?'\nLinks do documento:\n'+links.join('\n'):'');
  } catch {
    signal?.throwIfAborted();
    throw new Error('Nao foi possivel ler o arquivo Word. Tente salvar como PDF.');
  }
};

const compressImage = async (file:File,signal?:AbortSignal):Promise<string> => {
  signal?.throwIfAborted();const mime=getSupportedImageMimeType(file);
  if(!mime)throw new Error('Formato de imagem nao suportado. Use JPG, PNG ou WEBP.');
  const url=URL.createObjectURL(file.type===mime?file:file.slice(0,file.size,mime)),img=new Image(),canvas=document.createElement('canvas');
  const abort=()=>{img.src='';};
  try{
    await new Promise<void>((resolve,reject)=>{
      const cancelled=()=>{abort();reject(signal?.reason||new DOMException('Leitura cancelada.','AbortError'));};
      const finish=()=>signal?.removeEventListener('abort',cancelled);
      img.onload=()=>{finish();resolve();};
      img.onerror=()=>{finish();reject(new Error('Nao foi possivel abrir a imagem. Use JPG, PNG ou WEBP.'));};
      signal?.addEventListener('abort',cancelled,{once:true});img.src=url;
    });
    signal?.throwIfAborted();const width=img.naturalWidth||img.width,height=img.naturalHeight||img.height;
    if(!width||!height)throw new Error('Imagem invalida ou vazia. Tente outra imagem em JPG, PNG ou WEBP.');
    let last:Blob|null=null;
    for(const {maxSide,quality}of [{maxSide:2400,quality:.92},{maxSide:2200,quality:.9},{maxSide:1900,quality:.88},{maxSide:1600,quality:.84}]){
      signal?.throwIfAborted();const scale=Math.min(1,maxSide/Math.max(width,height));
      canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
      const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Falha ao processar imagem no navegador.');
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
      // Native async encoding keeps the main thread responsive. Encode base64 only
      // for the selected blob, and reuse/release a single canvas.
      const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
      signal?.throwIfAborted();if(!blob)continue;last=blob;
      if(Math.ceil(blob.size/3)*4<=SAFE_IMAGE_BASE64_BYTES)break;
    }
    if(!last)throw new Error('Nao foi possivel preparar a imagem para analise.');
    return await readFileAsBase64(last,signal);
  }finally{URL.revokeObjectURL(url);img.onload=img.onerror=null;img.src='';canvas.width=canvas.height=0;}
};

const formatBrazilianPhone = (phone: string): string => {
  if (!phone) return '';

  const digits = phone.replace(/\D/g, '');
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;

  return phone;
};

export const buildAnalyzePayload = async (file: File,signal?:AbortSignal): Promise<AnalyzePayload> => {
  signal?.throwIfAborted();
  let payload: string | string[] = '';
  let mimeType = 'text/plain';
  let documentLinks:string[]|undefined;
  const validationError = getImportFileValidationError(file, { maxBytes: MAX_IMPORT_FILE_BYTES });
  if (validationError) throw new Error(validationError);
  const fileKind = getImportFileKind(file);

  if (fileKind === 'pdf') {
    const extractedText = await extractTextFromPDF(file,signal);
    const isImagePdf = extractedText.replace(/\n\[Links do documento\][\s\S]*?\[\/Links do documento\]\n/g,'').trim().length < 100;

    if (isImagePdf) {
      documentLinks=[...new Set([...extractedText.matchAll(/\n\[Links do documento\]\n([\s\S]*?)\n\[\/Links do documento\]/g)].flatMap(m=>m[1].split('\n')))].slice(0,64);
      payload = await readFileAsBase64(file,signal);
      mimeType = PDF_MIME_TYPE;
    } else {
      payload = extractedText;
      mimeType = 'text/plain';
    }
  } else if (fileKind === 'docx') {
    payload = await extractTextFromDocx(file,signal);
    mimeType = 'text/plain';
  } else if (fileKind === 'image') {
    payload = await compressImage(file,signal);
    mimeType = 'image/jpeg';
  } else {
    throw new Error(fileKind === 'legacy_doc'
      ? 'Arquivos .doc antigos nao sao suportados. Salve ou exporte como .docx ou PDF.'
      : 'Formato de arquivo nao suportado. Use PDF, DOCX, JPG, PNG ou WEBP.');
  }

  signal?.throwIfAborted();return { payload, mimeType,...(documentLinks?.length?{documentLinks}:{}) };
};

const sendAnalyzeRequest = async (file: File, mode: AnalyzeResumeMode) => {
  return runWithAiSession(async signal=>{
  const kind=getImportFileKind(file),metric=startProcessing('import',kind==='pdf'?'pdf':kind==='docx'?'docx':'image',file.size);
  let outcome:'ok'|'error'|'aborted'='error';
  try{
  const { payload, mimeType,documentLinks } = await metric.phase('prepare',()=>buildAnalyzePayload(file,signal));
  signal.throwIfAborted();
  const requestBody = JSON.stringify({ payload, mimeType, mode,...(documentLinks?.length?{documentLinks}:{}) });
  const requestBytes = new TextEncoder().encode(requestBody).length;

  if (requestBytes > SAFE_FUNCTION_PAYLOAD_BYTES) {
    const limitMb = Math.floor(MAX_VERCEL_FUNCTION_PAYLOAD_BYTES / (1024 * 1024));
    throw new Error(`Arquivo muito grande para analise direta. Use um PDF menor que ${limitMb} MB ou exporte uma versao mais leve.`);
  }

  let response: Response;
  try {
    metric.attempt();response = await metric.phase('request',()=>fetch('/api/analyze-resume-pdf', {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: requestBody,
    }));
  } catch (error) {
    if(isAiSessionBlockedError(error)||signal.aborted)throw error;
    throw new Error('Nao foi possivel conectar ao servidor de analise. Verifique sua conexao e tente novamente.');
  }

  metric.server(response);const data=await metric.phase('response',()=>handleResponse(response, 'analyzeResumePDF'));outcome='ok';return data;
  }finally{metric.finish(signal.aborted?'aborted':outcome);}
  });
};

export type ImportedResume = {
  resume: Partial<ResumeData>;
  socials: ImportedSocial[];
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
    socials: readImportedSocials(_meta),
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
