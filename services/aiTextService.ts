import type { Experience, ResumeData } from '../types';
import {runWithAiSession,isAiSessionBlockedError} from './velAiSession';

export type EnhanceTextRequest =
  | {
      task: 'summary';
      text: string;
      context: {
        jobTitle?: string;
        experiences?: Array<Pick<Experience, 'jobTitle' | 'company' | 'startDate' | 'endDate' | 'description'>>;
      };
    }
  | {
      task: 'experience_description';
      text: string;
      context: Pick<Experience, 'jobTitle' | 'company' | 'startDate' | 'endDate'>;
    }
  | {
      task: 'generate_experience_description';
      text: '';
      context: Pick<Experience, 'jobTitle' | 'company' | 'startDate' | 'endDate'>;
    }
  | {
      task: 'full_review';
      text: '';
      context: Partial<ResumeData>;
    };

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

  return response.json();
}

export const enhanceText = async (request: EnhanceTextRequest | string): Promise<string> => {
  return runWithAiSession(async signal=>{
  const response = await fetch('/api/enhance-text', {
    signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(typeof request === 'string' ? { prompt: request } : request),
  });
  const data = await handleResponse(response, 'enhanceText');
  return data.text;
  });
};

export type ExperienceBatchItem = Pick<Experience, 'id' | 'jobTitle' | 'company' | 'startDate' | 'endDate' | 'description'>;

export const enhanceExperiencesBatch = async (
  experiences: ExperienceBatchItem[],
  mode: 'enhance' | 'generate',
  onProgress?: (completedIndex: number, total: number) => void,
): Promise<Array<{ id: string; description: string }>> => {
  const results: Array<{ id: string; description: string }> = [];

  for (let i = 0; i < experiences.length; i += 1) {
    const exp = experiences[i];
    const context = {
      jobTitle: exp.jobTitle,
      company: exp.company,
      startDate: exp.startDate,
      endDate: exp.endDate,
    };

    try {
      const enhanced = await enhanceText(
        mode === 'generate'
          ? { task: 'generate_experience_description', text: '' as '', context }
          : { task: 'experience_description', text: exp.description, context },
      );
      results.push({ id: exp.id, description: enhanced });
    } catch (error) {
      if(isAiSessionBlockedError(error))throw error;
      // On individual failure, keep original description (enhance) or leave empty (generate)
      results.push({ id: exp.id, description: mode === 'enhance' ? exp.description : '' });
    }

    onProgress?.(i + 1, experiences.length);
  }

  return results;
};

export const suggestSkills = async (
  jobTitle: string,
  experience: string,
  existingSkills: string[] = [],
): Promise<string[]> => {
  if (!jobTitle.trim()) return [];
  return runWithAiSession(async signal=>{
  const response = await fetch('/api/suggest-skills', {
    signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobTitle, experience, existingSkills }),
  });
  const data = await handleResponse(response, 'suggestSkills');
  return Array.isArray(data.skills) ? data.skills : [];
  });
};

// --- Full resume review types and function ---

export interface AiProfile {
  type: string;
  summary: string;
}

export type AiSuggestionStatus = 'pending' | 'applied' | 'dismissed' | 'obsolete';

export interface AiSuggestion {
  id: string;
  field: string;
  label: string;
  current: string;
  suggested: string;
  reason: string;
  source: 'import' | 'step7';
  status: AiSuggestionStatus;
  baseSnapshotKey?: string;
  contextFingerprint?: string;
}

export interface FullReviewResult {
  profile: AiProfile;
  suggestions: AiSuggestion[];
}

const createSuggestionId = () => `sug-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const MAX_FULL_REVIEW_SUGGESTIONS = 10;
const PERSONAL_INFO_REVIEW_FIELDS = new Set([
  'personalInfo.name',
  'personalInfo.jobTitle',
  'personalInfo.address',
  'personalInfo.age',
  'personalInfo.maritalStatus',
  'personalInfo.cnh',
]);

const buildReviewContext = (resumeData: Partial<ResumeData>) => ({
  personalInfo: {
    name: resumeData.personalInfo?.name || '',
    jobTitle: resumeData.personalInfo?.jobTitle || '',
    address: resumeData.personalInfo?.address || '',
    age: resumeData.personalInfo?.age || '',
    maritalStatus: resumeData.personalInfo?.maritalStatus || '',
    cnh: resumeData.personalInfo?.cnh || '',
  },
  summary: resumeData.summary || '',
  experiences: (resumeData.experiences || []).map((experience) => ({
    id: experience.id,
    jobTitle: experience.jobTitle,
    company: experience.company,
    location: experience.location,
    startDate: experience.startDate,
    endDate: experience.endDate,
    description: experience.description,
  })),
  education: resumeData.education || [],
  courses: resumeData.courses || [],
  languages: resumeData.languages || [],
  skills: resumeData.skills || [],
});

const PORTUGUESE_ACCENT_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\baceitacao\b/gi, 'aceitação'],
  [/\bacao\b/gi, 'ação'],
  [/\bacoes\b/gi, 'ações'],
  [/\badicao\b/gi, 'adição'],
  [/\badicoes\b/gi, 'adições'],
  [/\banalise\b/gi, 'análise'],
  [/\barea\b/gi, 'área'],
  [/\bareas\b/gi, 'áreas'],
  [/\batencao\b/gi, 'atenção'],
  [/\batuacao\b/gi, 'atuação'],
  [/\bautomacao\b/gi, 'automação'],
  [/\bautonomo\b/gi, 'autônomo'],
  [/\bavaliacao\b/gi, 'avaliação'],
  [/\bcomunicacao\b/gi, 'comunicação'],
  [/\bconclusao\b/gi, 'conclusão'],
  [/\bconfiguracao\b/gi, 'configuração'],
  [/\bcoordenacao\b/gi, 'coordenação'],
  [/\bcriacao\b/gi, 'criação'],
  [/\bcurriculo\b/gi, 'currículo'],
  [/\bcurriculos\b/gi, 'currículos'],
  [/\bdescricao\b/gi, 'descrição'],
  [/\bdescricoes\b/gi, 'descrições'],
  [/\bedicao\b/gi, 'edição'],
  [/\bedicoes\b/gi, 'edições'],
  [/\beducacao\b/gi, 'educação'],
  [/\bexperiencia\b/gi, 'experiência'],
  [/\bexperiencias\b/gi, 'experiências'],
  [/\bformacao\b/gi, 'formação'],
  [/\bfuncao\b/gi, 'função'],
  [/\binformacao\b/gi, 'informação'],
  [/\binformacoes\b/gi, 'informações'],
  [/\bintegracao\b/gi, 'integração'],
  [/\bmanutencao\b/gi, 'manutenção'],
  [/\bmetricas\b/gi, 'métricas'],
  [/\bnao\b/gi, 'não'],
  [/\bnivel\b/gi, 'nível'],
  [/\bniveis\b/gi, 'níveis'],
  [/\boperacao\b/gi, 'operação'],
  [/\borganizacao\b/gi, 'organização'],
  [/\bpadronizacao\b/gi, 'padronização'],
  [/\bpossivel\b/gi, 'possível'],
  [/\bproducao\b/gi, 'produção'],
  [/\bpublico\b/gi, 'público'],
  [/\bremocao\b/gi, 'remoção'],
  [/\brevisao\b/gi, 'revisão'],
  [/\bselecao\b/gi, 'seleção'],
  [/\bsenior\b/gi, 'sênior'],
  [/\bsolucao\b/gi, 'solução'],
  [/\bsolucoes\b/gi, 'soluções'],
  [/\bsugestao\b/gi, 'sugestão'],
  [/\bsugestoes\b/gi, 'sugestões'],
  [/\btecnico\b/gi, 'técnico'],
  [/\btecnicos\b/gi, 'técnicos'],
  [/\busuario\b/gi, 'usuário'],
  [/\busuarios\b/gi, 'usuários'],
  [/\bvalidacao\b/gi, 'validação'],
  [/\bversao\b/gi, 'versão'],
  [/\bversoes\b/gi, 'versões'],
];

const matchCase = (source: string, replacement: string) => {
  if (source === source.toUpperCase()) return replacement.toUpperCase();
  if (source[0] === source[0]?.toUpperCase()) {
    return `${replacement[0].toUpperCase()}${replacement.slice(1)}`;
  }
  return replacement;
};

export const restorePortugueseAccents = (value: string) => (
  PORTUGUESE_ACCENT_REPLACEMENTS.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, (match) => matchCase(match, replacement)),
    value,
  )
);

const normalizeSuggestionField = (field: unknown, reviewContext: ReturnType<typeof buildReviewContext>) => {
  const value = String(field || '').trim();
  if (!value) return '';

  const legacyExperienceMatch = /^experiences\[(\d+)\]\.(jobTitle|description)$/.exec(value);
  if (legacyExperienceMatch) {
    const experience = reviewContext.experiences[Number(legacyExperienceMatch[1])];
    if (!experience?.id) return value;
    return legacyExperienceMatch[2] === 'jobTitle'
      ? `experience_jobTitle:${experience.id}`
      : `experience_description:${experience.id}`;
  }

  return value;
};

const getSuggestionValueLimit = (field: string) => {
  if (field === 'summary') return 1000;
  if (field === 'skills') return 800;
  if (field === 'personalInfo.age') return 2;
  if (field === 'personalInfo.name' || field === 'personalInfo.jobTitle') return 70;
  if (field === 'personalInfo.address') return 100;
  if (field === 'personalInfo.maritalStatus') return 40;
  if (field === 'personalInfo.cnh') return 20;
  if (field.startsWith('experience_jobTitle:')) return 70;
  if (field.startsWith('experience_description:')) return 1500;
  return 500;
};

const normalizeSuggestionText = (
  value: unknown,
  maxLength = 1500,
  options: { restoreAccents?: boolean } = {},
) => {
  let text = '';
  if (Array.isArray(value)) text = value.map(String).join(', ');
  else if (value && typeof value === 'object') {
    try {
      text = JSON.stringify(value);
    } catch {
      text = '';
    }
  } else {
    text = String(value || '');
  }

  const normalized = text.trim().slice(0, maxLength);
  return options.restoreAccents ? restorePortugueseAccents(normalized) : normalized;
};

const getExperienceDisplayLabel = (
  experience: ReturnType<typeof buildReviewContext>['experiences'][number] | undefined,
) => {
  if (!experience) return '';
  const jobTitle = restorePortugueseAccents(String(experience.jobTitle || '').trim());
  const company = restorePortugueseAccents(String(experience.company || '').trim());
  if (jobTitle && company) return `${jobTitle} na ${company}`;
  return jobTitle || company;
};

const getDeterministicSuggestionLabel = (
  field: string,
  reviewContext: ReturnType<typeof buildReviewContext>,
  fallbackLabel: unknown,
) => {
  if (field === 'summary') return 'Resumo profissional';
  if (field === 'skills') return 'Habilidades';
  if (field === 'personalInfo.name') return 'Nome';
  if (field === 'personalInfo.jobTitle') return 'Cargo desejado';
  if (field === 'personalInfo.address') return 'Endereço';
  if (field === 'personalInfo.age') return 'Idade';
  if (field === 'personalInfo.maritalStatus') return 'Estado civil';
  if (field === 'personalInfo.cnh') return 'CNH';

  const descriptionExperienceId = /^experience_description:(.+)$/.exec(field)?.[1];
  if (descriptionExperienceId) {
    const experience = reviewContext.experiences.find((item) => item.id === descriptionExperienceId);
    const label = getExperienceDisplayLabel(experience);
    return label ? `Descrição da experiência: ${label}` : 'Descrição da experiência';
  }

  const titleExperienceId = /^experience_jobTitle:(.+)$/.exec(field)?.[1];
  if (titleExperienceId) {
    const experience = reviewContext.experiences.find((item) => item.id === titleExperienceId);
    const label = getExperienceDisplayLabel(experience);
    return label ? `Cargo da experiência: ${label}` : 'Cargo da experiência';
  }

  return normalizeSuggestionText(fallbackLabel, 90, { restoreAccents: true });
};

const isAllowedSuggestionField = (field: string, reviewContext: ReturnType<typeof buildReviewContext>) => {
  if (field === 'summary' || field === 'skills' || PERSONAL_INFO_REVIEW_FIELDS.has(field)) return true;

  const experienceMatch = /^experience_(jobTitle|description):(.+)$/.exec(field);
  if (!experienceMatch) return false;

  const experienceId = experienceMatch[2];
  return reviewContext.experiences.some((experience) => experience.id === experienceId);
};

const normalizeReviewSuggestion = (
  suggestion: {
    field?: unknown;
    label?: unknown;
    current?: unknown;
    suggested?: unknown;
    reason?: unknown;
  },
  reviewContext: ReturnType<typeof buildReviewContext>,
): AiSuggestion | null => {
  const field = normalizeSuggestionField(suggestion.field, reviewContext);
  if (!field || !isAllowedSuggestionField(field, reviewContext)) return null;

  const valueLimit = getSuggestionValueLimit(field);
  const normalized: AiSuggestion = {
    id: createSuggestionId(),
    field,
    label: getDeterministicSuggestionLabel(field, reviewContext, suggestion.label),
    current: normalizeSuggestionText(suggestion.current, valueLimit),
    suggested: normalizeSuggestionText(suggestion.suggested, valueLimit, { restoreAccents: true }),
    reason: normalizeSuggestionText(suggestion.reason, 260, { restoreAccents: true }),
    source: 'step7',
    status: 'pending',
  };

  if (!normalized.suggested) return null;
  return normalized;
};

export const reviewFullResume = async (
  resumeData: Partial<ResumeData>,
): Promise<FullReviewResult> => {
  const reviewContext = buildReviewContext(resumeData);
  const data=await runWithAiSession(async signal=>{
  const response = await fetch('/api/enhance-text', {
    signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      task: 'full_review',
      text: '',
      context: reviewContext,
    }),
  });
  return handleResponse(response, 'reviewFullResume');
  });

  // Parse the JSON response from the AI
  let parsed: {
    profile?: Partial<AiProfile>;
    suggestions?: Array<{
      field?: unknown;
      label?: unknown;
      current?: unknown;
      suggested?: unknown;
      reason?: unknown;
    }>;
  };
  try {
    parsed = typeof data.text === 'string' ? JSON.parse(data.text) : data.text;
  } catch {
    throw new Error('Resposta da IA não é JSON válido.');
  }

  const profile: AiProfile = {
    type: String(parsed.profile?.type || 'indefinido'),
    summary: restorePortugueseAccents(String(parsed.profile?.summary || 'Perfil não identificado')),
  };
  const suggestions: AiSuggestion[] = (parsed.suggestions || [])
    .map((suggestion) => normalizeReviewSuggestion(suggestion, reviewContext))
    .filter((suggestion): suggestion is AiSuggestion => Boolean(suggestion))
    .slice(0, MAX_FULL_REVIEW_SUGGESTIONS);

  return { profile, suggestions };
};
