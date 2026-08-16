import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { cleanPrompt, generateTextWithAI, generateVisionWithGemini } from '../server/ai/client.js';
import { buildExtractionMessages, OCR_VISUAL_PROMPT, type AnalyzeResumeMode } from '../server/ai/prompts.js';
import {
  analyzeResumeEvidence,
  getSafeErrorMessage,
  hasStrongCliche,
  parseJsonResponse,
  sanitizeResumeData,
  sanitizeWorkExperiences,
  type ResumeEvidence,
  type SanitizedExperience,
  type SanitizedResumeData,
} from '../server/ai/validation.js';

const TEXT_MIME_TYPE = 'text/plain';
const SUPPORTED_VISION_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const getAnalyzeMode = (value: unknown): AnalyzeResumeMode => {
  if (value == null || value === '') return 'full_resume';
  if (value === 'full_resume' || value === 'work_experience_only') return value;
  throw new Error('INVALID_ANALYZE_MODE');
};

const getSupportedMimeType = (value: unknown) => {
  const mimeType = cleanPrompt(value || TEXT_MIME_TYPE, 120).toLowerCase();
  if (mimeType === TEXT_MIME_TYPE || SUPPORTED_VISION_MIME_TYPES.has(mimeType)) return mimeType;
  throw new Error('UNSUPPORTED_MIME_TYPE');
};

const normalizePayloadList = (payload: unknown) => (
  (Array.isArray(payload) ? payload : [payload])
    .map((item) => cleanPrompt(item, 25_000_000))
    .filter(Boolean)
);

const hasAnyPersonalInfo = (data: SanitizedResumeData) => (
  Object.entries(data.personalInfo)
    .filter(([key]) => key !== 'profilePicture')
    .some(([, value]) => Boolean(String(value || '').trim()))
);

const removeUnsupportedDescriptions = <T extends { experiences: SanitizedExperience[] }>(
  result: T,
  evidence: ResumeEvidence,
): T => {
  // Preserve descriptions whenever the source has an experience section,
  // activity evidence, or visible description paragraphs.
  if (evidence.hasExperienceSection || evidence.hasActivityEvidence || evidence.hasExperienceDescriptions) return result;

  // Only strip descriptions when the document is clearly a contract/CTPS
  // with no activity text at all (e.g. only employer, role, and dates).
  if (!evidence.hasEmploymentEvidence) return result;

  return {
    ...result,
    experiences: result.experiences.map((experience) => ({
      ...experience,
      description: '',
    })),
  };
};

const buildExtractionMeta = (
  result: SanitizedResumeData | { experiences: SanitizedExperience[] },
  mode: AnalyzeResumeMode,
) => {
  const expWithDesc = result.experiences.filter((e) => e.description.trim().length > 0);
  const expWithoutDesc = result.experiences.filter((e) => !e.description.trim());
  const fullResult = mode === 'full_resume' ? (result as SanitizedResumeData) : null;

  return {
    experiencesWithDescription: expWithDesc.length,
    experiencesWithoutDescription: expWithoutDesc.length,
    hasSummary: fullResult ? Boolean(fullResult.summary.trim()) : false,
    summaryLength: fullResult ? fullResult.summary.trim().length : 0,
  };
};

const getExtractionIssues = (
  mode: AnalyzeResumeMode,
  result: SanitizedResumeData | { experiences: SanitizedExperience[] },
  evidence: ResumeEvidence,
) => {
  const issues: string[] = [];
  const experienceDescriptionCount = result.experiences.filter((experience) => Boolean(experience.description.trim())).length;
  const hasAnyExperienceDescription = experienceDescriptionCount > 0;

  if (mode === 'work_experience_only') {
    if (evidence.hasEmploymentEvidence && result.experiences.length === 0) {
      issues.push('O documento contem sinais de experiencia/contrato, mas nenhuma experiencia foi extraida.');
    }

    if (evidence.hasExperienceDescriptions && result.experiences.length > 0 && !hasAnyExperienceDescription) {
      issues.push('O documento contem descricoes/atividades visiveis em experiencias, mas as descricoes vieram vazias.');
    }

    if (evidence.experienceDescriptionCount > 1 && experienceDescriptionCount < Math.min(evidence.experienceDescriptionCount, result.experiences.length)) {
      issues.push('O documento contem multiplas descricoes de experiencias, mas parte delas nao foi extraida.');
    }

    return issues;
  }

  const fullResult = result as SanitizedResumeData;
  const hasStructuredData = hasAnyPersonalInfo(fullResult)
    || Boolean(fullResult.summary)
    || fullResult.experiences.length > 0
    || fullResult.education.length > 0
    || fullResult.courses.length > 0
    || fullResult.languages.length > 0
    || fullResult.skills.length > 0;

  if (evidence.hasResumeEvidence && !hasStructuredData) {
    issues.push('O documento contem dados de curriculo, mas a resposta estruturada veio vazia.');
  }

  if (evidence.hasEmploymentEvidence && fullResult.experiences.length === 0) {
    issues.push('O documento contem sinais de experiencia/contrato, mas nenhuma experiencia foi extraida.');
  }

  if (evidence.hasSummaryEvidence && !fullResult.summary.trim()) {
    issues.push('O documento contem resumo profissional visivel, mas summary veio vazio.');
  }

  if (evidence.hasExperienceDescriptions && fullResult.experiences.length > 0 && !hasAnyExperienceDescription) {
    issues.push('O documento contem descricoes/atividades visiveis em experiencias, mas as descricoes vieram vazias.');
  }

  if (evidence.experienceDescriptionCount > 1 && experienceDescriptionCount < Math.min(evidence.experienceDescriptionCount, fullResult.experiences.length)) {
    issues.push('O documento contem multiplas descricoes de experiencias, mas parte delas nao foi extraida.');
  }

  if (evidence.hasEducationEvidence && fullResult.education.length === 0) {
    issues.push('O documento contem formacao academica, mas nenhuma formacao foi extraida.');
  }

  if (evidence.hasEducationDegreeEvidence && fullResult.education.length > 0 && !fullResult.education.some((education) => education.degree.trim())) {
    issues.push('O documento contem nome de curso/formacao, mas education.degree veio vazio.');
  }

  if (evidence.hasCoursesEvidence && fullResult.courses.length === 0) {
    issues.push('O documento contem cursos complementares/certificacoes, mas courses veio vazio.');
  }

  if (evidence.coursesItemCount > 1 && fullResult.courses.length < evidence.coursesItemCount) {
    issues.push('O documento contem multiplos cursos complementares/certificacoes, mas nem todos foram extraidos.');
  }

  if (evidence.hasPersonalContactEvidence && !hasAnyPersonalInfo(fullResult)) {
    issues.push('O documento contem contatos/dados pessoais, mas personalInfo veio vazio.');
  }

  if (hasStrongCliche(fullResult.summary)) {
    issues.push('O resumo contem cliches fortes; substitua por fatos observaveis sustentados pelo documento.');
  }

  if (fullResult.experiences.some((experience) => hasStrongCliche(experience.description))) {
    issues.push('Uma descricao de experiencia contem cliches fortes; substitua por atividade, contexto e processo real.');
  }

  return issues;
};

const callDeepSeekExtraction = async (
  sourceText: string,
  mode: AnalyzeResumeMode,
  feedback?: string,
) => (
  generateTextWithAI({
    messages: buildExtractionMessages(mode, sourceText, feedback),
    temperature: 0.1,
    maxTokens: mode === 'work_experience_only' ? 3000 : 8000,
    responseFormat: 'json_object',
    thinking: 'disabled',
  })
);

const extractStructuredDataWithDeepSeek = async (sourceText: string, mode: AnalyzeResumeMode) => {
  const cleanedSource = cleanPrompt(sourceText, 60000);
  const evidence = analyzeResumeEvidence(cleanedSource);
  let feedback: string | undefined;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const jsonString = await callDeepSeekExtraction(cleanedSource, mode, feedback);
      const parsed = parseJsonResponse(jsonString);
      const result = removeUnsupportedDescriptions(
        mode === 'work_experience_only'
          ? { experiences: sanitizeWorkExperiences(parsed) }
          : sanitizeResumeData(parsed),
        evidence,
      );
      const issues = getExtractionIssues(mode, result, evidence);

      if (issues.length === 0) return result;

      feedback = [
        `A resposta anterior falhou na validacao: ${issues.join(' ')}`,
        'Retorne novamente somente JSON valido no formato esperado.',
        'Nao invente informacoes para preencher campos ausentes.',
      ].join(' ');
    } catch (error) {
      feedback = [
        `A resposta anterior nao foi JSON valido ou nao pode ser lida: ${getSafeErrorMessage(error)}.`,
        'Retorne novamente somente JSON valido no formato esperado.',
        'Nao inclua markdown, comentario ou texto fora do JSON.',
      ].join(' ');
    }
  }

  throw new Error('AI_JSON_VALIDATION_FAILED');
};

const transcribeVisibleTextWithGemini = async (payload: unknown, mimeType: string) => {
  const payloads = normalizePayloadList(payload);
  if (payloads.length === 0) throw new Error('EMPTY_VISION_PAYLOAD');
  const inlineParts = payloads
    .filter(Boolean)
    .map((data) => ({ inlineData: { mimeType, data } }));
  const parts = mimeType === 'application/pdf'
    ? [
      ...inlineParts,
      { text: OCR_VISUAL_PROMPT },
    ]
    : [
      { text: OCR_VISUAL_PROMPT },
      ...inlineParts,
    ];

  const result: any = await generateVisionWithGemini({
    contents: [
      {
        parts,
      },
    ],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 20000,
    },
  });

  const textParts = Array.isArray(result.candidates?.[0]?.content?.parts)
    ? result.candidates[0].content.parts
      .map((part: { text?: unknown }) => String(part.text || '').trim())
      .filter(Boolean)
    : [];

  return textParts.join('\n').trim();
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method Not Allowed' });

  try {
    const { payload, mimeType } = req.body || {};
    const mode = getAnalyzeMode(req.body?.mode);
    if (!payload) return res.status(400).json({ message: 'Conteudo para analise vazio.' });

    const safeMimeType = getSupportedMimeType(mimeType);
    const sourceText = safeMimeType === TEXT_MIME_TYPE
      ? String(payload || '')
      : await transcribeVisibleTextWithGemini(payload, safeMimeType);

    if (!sourceText.trim()) throw new Error('OCR_EMPTY');

    const result = await extractStructuredDataWithDeepSeek(sourceText, mode);
    const _meta = buildExtractionMeta(result, mode);
    return res.status(200).json({ ...result, _meta });
  } catch (error: any) {
    if (error?.message === 'VISION_MODEL_MISSING') {
      return res.status(501).json({
        message: 'Leitura de imagem/PDF escaneado precisa de um modelo visual configurado.',
      });
    }

    if (error?.message === 'VISION_KEY_RESTRICTION_REQUIRED') {
      return res.status(503).json({
        message: 'A leitura de imagens e PDFs escaneados está temporariamente indisponível. Envie um PDF com texto selecionável ou tente novamente após configurar o OCR.',
      });
    }

    if (error?.message === 'INVALID_ANALYZE_MODE') {
      return res.status(400).json({ message: 'Modo de análise inválido.' });
    }

    if (error?.message === 'EMPTY_VISION_PAYLOAD') {
      return res.status(400).json({ message: 'Conteúdo visual para análise vazio.' });
    }

    if (error?.message === 'UNSUPPORTED_MIME_TYPE') {
      return res.status(415).json({ message: 'Formato de arquivo não suportado para análise.' });
    }

    if (error?.message === 'AI_JSON_VALIDATION_FAILED') {
      return res.status(422).json({
        message: 'A IA não conseguiu estruturar dados confiáveis a partir deste arquivo. Tente enviar um PDF mais legível ou com mais texto.',
      });
    }

    if (error?.message === 'OCR_EMPTY') {
      return res.status(422).json({
        message: 'Não encontramos texto legível neste arquivo. Envie um PDF exportado com texto, ou uma imagem mais nítida e bem enquadrada.',
      });
    }

    console.error('[analyze-resume-pdf]', { message: getSafeErrorMessage(error) });

    return res.status(error?.message === 'RESOURCE_EXHAUSTED' ? 429 : 500).json({
      message: error?.message === 'RESOURCE_EXHAUSTED'
        ? 'Muitas solicitações no momento. Tente novamente em 1 minuto.'
        : 'Erro ao processar o currículo com a IA. Tente novamente mais tarde.',
    });
  }
}
