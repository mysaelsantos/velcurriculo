import type { Course, Education, Experience, Language, PersonalInfo, ResumeData } from '../../types.js';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../../shared/resumeLimits.js';

type AnyRecord = Record<string, unknown>;
export type SanitizedExperience = Omit<Experience, 'id'>;
export type SanitizedEducation = Omit<Education, 'id'>;
export type SanitizedCourse = Omit<Course, 'id'>;
export type SanitizedLanguage = Omit<Language, 'id'>;
export type SanitizedResumeData = Omit<ResumeData, 'style' | 'experiences' | 'education' | 'courses' | 'languages'> & {
  experiences: SanitizedExperience[];
  education: SanitizedEducation[];
  courses: SanitizedCourse[];
  languages: SanitizedLanguage[];
};

const PERSONAL_INFO_KEYS: Array<keyof PersonalInfo> = [
  'name',
  'jobTitle',
  'email',
  'phone',
  'whatsappPhone',
  'address',
  'age',
  'maritalStatus',
  'cnh',
  'linkedin',
  'profilePicture',
];

const ISOLATED_CLICHE_SKILLS = new Set([
  'boa comunicacao',
  'comunicacao',
  'dinamismo',
  'dinamico',
  'pontualidade',
  'proatividade',
  'proativo',
  'trabalho em equipe',
]);

const STRONG_CLICHE_PATTERNS = [
  /\bboa comunicacao\b/i,
  /\bcomunicacao efetiva\b/i,
  /\bdinamic[ao]\b/i,
  /\bdinamismo\b/i,
  /\bpontualidade\b/i,
  /\bproativ[ao]\b/i,
  /\bproatividade\b/i,
  /\btrabalho em equipe\b/i,
  /\bvestir a camisa\b/i,
  /\bdisposto a aprender\b/i,
  /\bfacilidade de aprendizado\b/i,
];

const WEAK_EXPERIENCE_LEAD_PATTERNS = [
  /^(responsavel por|responsavel pela|responsavel pelo)\b/i,
  /^(ajudei|auxiliei|participei|trabalhei com|fui responsavel)\b/i,
  /^(eu\s+)/i,
];

const stripAccents = (value: string) => (
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
);

const normalizeForCompare = (value: string) => (
  stripAccents(value)
    .toLowerCase()
    .replace(/[^\w\s/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
);

const asRecord = (value: unknown): AnyRecord => (
  value && typeof value === 'object' && !Array.isArray(value) ? value as AnyRecord : {}
);

const asArray = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  return [];
};

const asList = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') return [value];
  return [];
};

const firstArray = (record: AnyRecord, keys: string[]): unknown[] => {
  for (const key of keys) {
    const value = asList(record[key]);
    if (value.length) return value;
  }
  return [];
};

const cleanString = (value: unknown, maxLength = 1500): string => (
  String(value ?? '')
    .replace(/[\x00-\x1F\x7F-\x9F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
);

const compactText = (value: unknown, maxLength = 1500): string => (
  String(value ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLength)
);

const firstString = (record: AnyRecord, keys: string[], maxLength = 1500): string => {
  for (const key of keys) {
    const value = record[key];
    const cleaned = key.toLowerCase().includes('description') || key.toLowerCase().includes('summary')
      ? compactText(value, maxLength)
      : cleanString(value, maxLength);
    if (cleaned) return cleaned;
  }
  return '';
};

const splitPeriod = (value: string): [string, string] => {
  const period = cleanString(value, 80);
  if (!period) return ['', ''];
  const parts = period
    .split(/\s+(?:a|ate|até|[-–—])\s+|\s*[-–—]\s*/i)
    .map(part => cleanString(part, 40))
    .filter(Boolean);
  return parts.length >= 2 ? [parts[0], parts.slice(1).join(' - ')] : [period, ''];
};

export type ResumeEvidence = {
  hasResumeEvidence: boolean;
  hasEmploymentEvidence: boolean;
  hasExperienceSection: boolean;
  hasExperienceDescriptions: boolean;
  experienceDescriptionCount: number;
  hasActivityEvidence: boolean;
  hasSummaryEvidence: boolean;
  hasEducationEvidence: boolean;
  hasEducationDegreeEvidence: boolean;
  hasCoursesEvidence: boolean;
  coursesItemCount: number;
  hasPersonalContactEvidence: boolean;
};

const sectionText = (sourceText: string, startPattern: RegExp, endPattern: RegExp) => {
  const normalized = sourceText.replace(/\r\n?/g, '\n');
  const start = normalized.search(startPattern);
  if (start < 0) return '';
  const rest = normalized.slice(start);
  const end = rest.slice(1).search(endPattern);
  return end >= 0 ? rest.slice(0, end + 1) : rest;
};

export function analyzeResumeEvidence(sourceText: string): ResumeEvidence {
  const normalized = normalizeForCompare(sourceText);
  const raw = sourceText.replace(/\r\n?/g, '\n');
  const experienceSection = sectionText(raw, /experi[eê]ncia profissional|experiencias profissionais|hist[oó]rico profissional/i, /forma[cç][aã]o|educa[cç][aã]o|cursos|idiomas|habilidades|compet[eê]ncias/i);
  const summarySection = sectionText(raw, /resumo profissional|perfil profissional|objetivo profissional|sobre mim/i, /experi[eê]ncia|forma[cç][aã]o|educa[cç][aã]o|cursos|idiomas|habilidades|compet[eê]ncias/i);
  const educationSection = sectionText(raw, /forma[cç][aã]o acad[eê]mica|forma[cç][aã]o|educa[cç][aã]o/i, /cursos|idiomas|habilidades|compet[eê]ncias|experi[eê]ncia/i);
  const coursesSection = sectionText(raw, /cursos complementares|cursos|certifica[cç][oõ]es/i, /idiomas|habilidades|compet[eê]ncias|experi[eê]ncia|forma[cç][aã]o/i);
  const experienceLines = experienceSection
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  const longExperienceLines = experienceLines.filter(line => (
    line.length >= 70
    && !/^(experi[eê]ncia|cargo|empresa|local|per[ií]odo|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez|\d{1,2}\/\d{4}|\d{4})/i.test(line)
  ));
  const activityPattern = /\b(responsavel|responsavel|atuo|atua|atuei|atuava|criando|cria|criacao|desenvolvimento|desenvolvia|desenvolve|manutencao|participava|participei|participo|cuidando|cuido|atendimento|atendia|atende|operacao|operava|opera|organizacao|organizava|organiza|controle|controlava|controla|preparava|prepara|apoiava|apoia|elaborava|elabora|registrava|registra|conferia|confere|emitia|emite|fazia|faz|vendia|vende|recebia|recebe|projetos|sistemas|interfaces|rotinas|processos|clientes|usuarios|lojas|documentos|planilhas|relatorios)\b/i;
  const experienceDescriptionCount = longExperienceLines.filter(line => activityPattern.test(normalizeForCompare(line))).length;
  const courseYearCount = (coursesSection.match(/\b(?:19|20)\d{2}\b/g) || []).length;

  return {
    hasResumeEvidence: /\b(nome|email|e mail|telefone|celular|linkedin|endereco|cargo|empresa|formacao|curso|habilidade|experiencia|resumo)\b/.test(normalized),
    hasEmploymentEvidence: /\b(empresa|empregador|cargo|funcao|contrato|experiencia|admissao|desligamento|ctps|cnpj|freelancer|autonomo)\b/.test(normalized),
    hasExperienceSection: Boolean(experienceSection),
    hasExperienceDescriptions: experienceDescriptionCount > 0,
    experienceDescriptionCount,
    hasActivityEvidence: activityPattern.test(normalized),
    hasSummaryEvidence: Boolean(summarySection && normalizeForCompare(summarySection).split(/\s+/).filter(Boolean).length >= 10),
    hasEducationEvidence: /\b(formacao academica|formacao|educacao|faculdade|universidade|escola|instituto|ensino medio|graduacao|tecnico|tecnologo)\b/.test(normalized),
    hasEducationDegreeEvidence: Boolean(educationSection && /\b(analise|desenvolvimento|sistemas|administracao|engenharia|direito|pedagogia|ensino medio|tecnico|tecnologo|bacharel|licenciatura|graduacao|curso)\b/i.test(educationSection)),
    hasCoursesEvidence: Boolean(coursesSection && /\b(curso|treinamento|certificacao|academy|code|aws|cloud|react|redux|next|software|excel|office)\b/i.test(coursesSection)),
    coursesItemCount: courseYearCount,
    hasPersonalContactEvidence: /@|\b(e-?mail|telefone|celular|whatsapp|linkedin|cnh|casad[oa]|solteir[oa]|\d{2}\s?\)?\s?9?\d{4}[-\s]?\d{4})\b/i.test(sourceText),
  };
}

export function normalizeJsonText(value: string): string {
  const withoutFences = value
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  const arrayMatch = withoutFences.match(/\[[\s\S]*\]/);
  const objectMatch = withoutFences.match(/\{[\s\S]*\}/);

  if (arrayMatch && (!objectMatch || arrayMatch.index! < objectMatch.index!)) return arrayMatch[0];
  if (objectMatch) return objectMatch[0];

  return withoutFences;
}

export function parseJsonResponse(value: string): unknown {
  const normalized = normalizeJsonText(value);
  if (!normalized) throw new Error('AI_JSON_EMPTY');
  return JSON.parse(normalized);
}

export function cleanModelText(value: string, maxLength = 1500): string {
  return compactText(value, maxLength)
    .replace(/^texto final:\s*/i, '')
    .replace(/^texto polido:\s*/i, '')
    .replace(/^revisao:\s*/i, '')
    .replace(/^revisão:\s*/i, '')
    .replace(/^["']|["']$/g, '')
    .replace(/^\*\*/, '')
    .replace(/\*\*$/, '')
    .trim();
}

export function hasStrongCliche(value: string): boolean {
  const normalized = normalizeForCompare(value);
  return STRONG_CLICHE_PATTERNS.some(pattern => pattern.test(normalized));
}

export function hasWeakExperienceLead(value: string): boolean {
  const normalized = normalizeForCompare(value)
    .replace(/^[•*-]\s*/, '')
    .trim();
  return WEAK_EXPERIENCE_LEAD_PATTERNS.some(pattern => pattern.test(normalized));
}

export function sanitizeSkills(
  value: unknown,
  options: {
    existingSkills?: string[];
    max?: number;
    maxWords?: number;
  } = {},
): string[] {
  const source = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/,|\n/)
      : [];

  const existing = new Set((options.existingSkills || []).map(normalizeForCompare));
  const seen = new Set<string>();
  const max = options.max ?? 16;
  const maxWords = options.maxWords ?? 6;
  const skills: string[] = [];

  for (const item of source) {
    const skill = cleanString(item, 80).replace(/[.;:]+$/g, '').trim();
    const normalized = normalizeForCompare(skill);
    if (!skill || skill.length < 3) continue;
    if (existing.has(normalized) || seen.has(normalized)) continue;
    if (ISOLATED_CLICHE_SKILLS.has(normalized)) continue;
    if (skill.split(/\s+/).length > maxWords) continue;

    seen.add(normalized);
    skills.push(skill);
    if (skills.length >= max) break;
  }

  return skills;
}

const sanitizeExperience = (value: unknown): SanitizedExperience | null => {
  const record = asRecord(value);
  const jobTitle = firstString(record, ['jobTitle', 'title', 'role', 'position', 'cargo', 'funcao'], 70);
  const company = firstString(record, ['company', 'employer', 'empresa', 'empregador', 'organization'], 80);
  const period = firstString(record, ['period', 'periodo', 'dates', 'date'], 80);
  const [periodStart, periodEnd] = splitPeriod(period);
  const experience = {
    jobTitle,
    company,
    location: firstString(record, ['location', 'local', 'city', 'cidade'], 80),
    startDate: firstString(record, ['startDate', 'start', 'inicio', 'admissionDate', 'admissao'], 30) || periodStart,
    endDate: firstString(record, ['endDate', 'end', 'fim', 'terminationDate', 'desligamento', 'periodEnd'], 30) || periodEnd,
    description: firstString(record, ['description', 'activities', 'activity', 'descricao', 'atividades', 'responsibilities', 'responsabilidades'], 1500),
  };

  if (!experience.jobTitle && !experience.company) return null;
  return experience;
};

const sanitizeEducation = (value: unknown): SanitizedEducation | null => {
  const record = asRecord(value);
  const period = firstString(record, ['period', 'periodo', 'dates', 'date'], 80);
  const [periodStart, periodEnd] = splitPeriod(period);
  const education = {
    degree: firstString(record, ['degree', 'course', 'courseName', 'name', 'title', 'formacao', 'curso'], 120),
    institution: firstString(record, ['institution', 'school', 'university', 'college', 'faculdade', 'instituicao', 'instituicaoEnsino'], 120),
    startDate: firstString(record, ['startDate', 'start', 'inicio'], 30) || periodStart,
    endDate: firstString(record, ['endDate', 'end', 'fim', 'completionDate'], 30) || periodEnd,
  };

  if (!education.degree && !education.institution) return null;
  return education;
};

const sanitizeCourse = (value: unknown): SanitizedCourse | null => {
  const record = asRecord(value);
  const course = {
    name: firstString(record, ['name', 'course', 'courseName', 'title', 'curso'], 120),
    institution: firstString(record, ['institution', 'school', 'provider', 'issuer', 'instituicao', 'escola'], 120),
    completionDate: firstString(record, ['completionDate', 'date', 'year', 'ano', 'period', 'periodo', 'conclusao'], 30),
  };

  if (!course.name && !course.institution) return null;
  return course;
};

const sanitizeLanguage = (value: unknown): SanitizedLanguage | null => {
  const record = asRecord(value);
  const language = {
    language: firstString(record, ['language', 'idioma', 'name'], 80),
    proficiency: firstString(record, ['proficiency', 'level', 'nivel'], 40) as Language['proficiency'],
  };

  if (!language.language) return null;
  return language;
};

export function sanitizeWorkExperiences(value: unknown): SanitizedExperience[] {
  const record = asRecord(value);
  const rawExperiences = Array.isArray(value)
    ? value
    : firstArray(record, ['experiences', 'workExperiences', 'professionalExperiences', 'experience', 'experiencia', 'experiencias', 'historicoProfissional']);

  return rawExperiences
    .map(sanitizeExperience)
    .filter((experience): experience is SanitizedExperience => Boolean(experience))
    .slice(0, MAX_PROFESSIONAL_EXPERIENCES);
}

export function sanitizeResumeData(value: unknown): SanitizedResumeData {
  const record = asRecord(value);
  const personalInfoRecord = asRecord(record.personalInfo);
  const skillsArray = asArray(record.skills).length
    ? asArray(record.skills)
    : asArray(record.habilidades).length
      ? asArray(record.habilidades)
      : asArray(record.competencias);
  const skillsSource = skillsArray.length
    ? skillsArray
    : (record.skills ?? record.habilidades ?? record.competencias);

  const personalInfo = PERSONAL_INFO_KEYS.reduce((acc, key) => {
    const aliases: Partial<Record<keyof PersonalInfo, string[]>> = {
      name: ['name', 'nome', 'fullName'],
      jobTitle: ['jobTitle', 'title', 'cargo', 'role', 'profession'],
      email: ['email', 'e-mail', 'mail'],
      phone: ['phone', 'telefone', 'celular', 'mobile'],
      whatsappPhone: ['whatsappPhone', 'whatsapp', 'secondPhone', 'secondaryPhone'],
      address: ['address', 'endereco', 'location', 'cidade'],
      age: ['age', 'idade'],
      maritalStatus: ['maritalStatus', 'estadoCivil'],
      cnh: ['cnh', 'driverLicense', 'habilitacao'],
      linkedin: ['linkedin', 'linkedIn', 'linkedinUrl'],
      profilePicture: ['profilePicture'],
    };
    acc[key] = firstString(personalInfoRecord, aliases[key] || [key], key === 'profilePicture' ? 12000 : 160)
      || firstString(record, aliases[key] || [key], key === 'profilePicture' ? 12000 : 160);
    return acc;
  }, {} as PersonalInfo);

  return {
    personalInfo,
    summary: firstString(record, ['summary', 'resumo', 'professionalSummary', 'profile', 'perfil'], 1000),
    experiences: sanitizeWorkExperiences(record),
    education: firstArray(record, ['education', 'educations', 'formacao', 'formacoes', 'formacaoAcademica', 'academicEducation'])
      .map(sanitizeEducation)
      .filter((education): education is SanitizedEducation => Boolean(education)),
    courses: firstArray(record, ['courses', 'cursos', 'certifications', 'certificacoes', 'training', 'treinamentos'])
      .map(sanitizeCourse)
      .filter((course): course is SanitizedCourse => Boolean(course)),
    languages: firstArray(record, ['languages', 'idiomas'])
      .map(sanitizeLanguage)
      .filter((language): language is SanitizedLanguage => Boolean(language)),
    skills: sanitizeSkills(skillsSource, { max: 16, maxWords: 6 }),
  };
}

export function getSafeErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || 'UNKNOWN_ERROR';
  return 'UNKNOWN_ERROR';
}
