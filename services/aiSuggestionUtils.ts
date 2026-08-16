import type { AiSuggestion } from './aiTextService';
import type { ResumeData } from '../types';

const AI_SUMMARY_LIMIT = 1000;
const AI_EXPERIENCE_DESCRIPTION_LIMIT = 1500;
const AI_EXPERIENCE_TITLE_LIMIT = 70;
const AI_PERSONAL_INFO_LIMITS: Partial<Record<keyof ResumeData['personalInfo'], number>> = {
  name: 70,
  jobTitle: 70,
  address: 100,
  age: 2,
  maritalStatus: 40,
  cnh: 20,
};
const AI_PERSONAL_INFO_FIELDS = new Set<keyof ResumeData['personalInfo']>([
  'name',
  'jobTitle',
  'address',
  'age',
  'maritalStatus',
  'cnh',
]);

export const isAiSuggestionPending = (suggestion: AiSuggestion) => suggestion.status === 'pending';

const getAiSuggestionPriority = (suggestion: AiSuggestion) => (
  (suggestion.suggested.trim() ? 10 : 0)
  + (suggestion.source === 'step7' ? 5 : 0)
);

export const mergeAiSuggestions = (current: AiSuggestion[], incoming: AiSuggestion[]) => {
  const inactiveSuggestions = current.filter((suggestion) => !isAiSuggestionPending(suggestion));
  const activeByField = new Map<string, AiSuggestion>();

  current.filter(isAiSuggestionPending).forEach((suggestion) => {
    activeByField.set(suggestion.field, suggestion);
  });

  incoming.filter(isAiSuggestionPending).forEach((suggestion) => {
    const existing = activeByField.get(suggestion.field);
    if (!existing || getAiSuggestionPriority(suggestion) >= getAiSuggestionPriority(existing)) {
      activeByField.set(suggestion.field, suggestion);
    }
  });

  return [...inactiveSuggestions, ...Array.from(activeByField.values())];
};

export const getExperienceIdFromSuggestionField = (field: string, kind: 'jobTitle' | 'description') => {
  const match = new RegExp(`^experience_${kind}:(.+)$`).exec(field);
  return match?.[1] || '';
};

export const parseSuggestedSkills = (value: string): string[] => {
  const trimmed = value.trim();
  if (!trimmed) return [];

  const looksLikeJson = trimmed.startsWith('{') || trimmed.startsWith('[');

  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed.map(String);
    if (Array.isArray(parsed?.skills)) return parsed.skills.map(String);
    if (typeof parsed?.skills === 'string') return parseSuggestedSkills(parsed.skills);
    return [];
  } catch {
    if (looksLikeJson) return [];
    // Fall back to a forgiving text split below.
  }

  return trimmed.split(/[,;\n]+/g).map((item) => item.trim());
};

const normalizeSkillList = (skills: string[]) => {
  const seen = new Set<string>();
  return skills
    .map((skill) => skill.trim())
    .filter(Boolean)
    .filter((skill) => {
      const key = skill.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 20);
};

const fingerprintValue = (value: unknown) => JSON.stringify(value);

export const getAiSuggestionContextFingerprint = (
  resume: ResumeData,
  suggestion: Pick<AiSuggestion, 'field'>,
) => {
  if (suggestion.field === 'summary') {
    return fingerprintValue({
      field: suggestion.field,
      summary: resume.summary,
      jobTitle: resume.personalInfo.jobTitle,
      experiences: resume.experiences.map((experience) => ({
        id: experience.id,
        jobTitle: experience.jobTitle,
        company: experience.company,
        startDate: experience.startDate,
        endDate: experience.endDate,
        description: experience.description,
      })),
    });
  }

  if (suggestion.field === 'skills') {
    return fingerprintValue({
      field: suggestion.field,
      skills: resume.skills,
      jobTitle: resume.personalInfo.jobTitle,
      summary: resume.summary,
      experiences: resume.experiences.map((experience) => ({
        id: experience.id,
        jobTitle: experience.jobTitle,
        company: experience.company,
        description: experience.description,
      })),
    });
  }

  if (suggestion.field.startsWith('personalInfo.')) {
    const key = suggestion.field.replace('personalInfo.', '') as keyof ResumeData['personalInfo'];
    if (!AI_PERSONAL_INFO_FIELDS.has(key)) return '';
    return fingerprintValue({ field: suggestion.field, value: resume.personalInfo[key] || '' });
  }

  const descriptionExperienceId = getExperienceIdFromSuggestionField(suggestion.field, 'description');
  if (descriptionExperienceId) {
    const experience = resume.experiences.find((item) => item.id === descriptionExperienceId);
    if (!experience) return '';
    return fingerprintValue({
      field: suggestion.field,
      jobTitle: experience.jobTitle,
      company: experience.company,
      startDate: experience.startDate,
      endDate: experience.endDate,
      description: experience.description,
    });
  }

  const titleExperienceId = getExperienceIdFromSuggestionField(suggestion.field, 'jobTitle');
  if (titleExperienceId) {
    const experience = resume.experiences.find((item) => item.id === titleExperienceId);
    if (!experience) return '';
    return fingerprintValue({
      field: suggestion.field,
      jobTitle: experience.jobTitle,
      company: experience.company,
    });
  }

  return '';
};

export const applyAiSuggestionToResume = (
  resume: ResumeData,
  suggestion: AiSuggestion,
  suggestedValue: string,
) => {
  const value = suggestedValue.trim();
  if (!value) return resume;

  if (suggestion.field === 'summary') {
    return { ...resume, summary: value.slice(0, AI_SUMMARY_LIMIT) };
  }

  if (suggestion.field === 'skills') {
    const skills = normalizeSkillList(parseSuggestedSkills(value));
    return skills.length ? { ...resume, skills } : resume;
  }

  if (suggestion.field.startsWith('personalInfo.')) {
    const key = suggestion.field.replace('personalInfo.', '') as keyof ResumeData['personalInfo'];
    if (!AI_PERSONAL_INFO_FIELDS.has(key)) return resume;
    const limit = AI_PERSONAL_INFO_LIMITS[key] || 100;
    const normalizedValue = key === 'age'
      ? value.replace(/\D/g, '').slice(0, limit)
      : value.slice(0, limit);
    if (!normalizedValue) return resume;
    return {
      ...resume,
      personalInfo: {
        ...resume.personalInfo,
        [key]: normalizedValue,
      },
    };
  }

  const descriptionExperienceId = getExperienceIdFromSuggestionField(suggestion.field, 'description');
  if (descriptionExperienceId) {
    const hasExperience = resume.experiences.some((experience) => experience.id === descriptionExperienceId);
    if (!hasExperience) return resume;
    return {
      ...resume,
      experiences: resume.experiences.map((experience) => (
        experience.id === descriptionExperienceId
          ? { ...experience, description: value.slice(0, AI_EXPERIENCE_DESCRIPTION_LIMIT) }
          : experience
      )),
    };
  }

  const titleExperienceId = getExperienceIdFromSuggestionField(suggestion.field, 'jobTitle');
  if (titleExperienceId) {
    const hasExperience = resume.experiences.some((experience) => experience.id === titleExperienceId);
    if (!hasExperience) return resume;
    return {
      ...resume,
      experiences: resume.experiences.map((experience) => (
        experience.id === titleExperienceId
          ? { ...experience, jobTitle: value.slice(0, AI_EXPERIENCE_TITLE_LIMIT) }
          : experience
      )),
    };
  }

  return resume;
};
