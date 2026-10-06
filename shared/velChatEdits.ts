import type { ResumeData } from '../types.js';
import { noDashes } from './velText.js';

/**
 * Edições que o assistente da Vel (DeepSeek) pode pedir no currículo.
 *
 * A IA devolve uma lista de operações; tudo o que não estiver nesta lista fechada é
 * descartado. A mesma limpeza roda no servidor (antes de responder) e no navegador (antes
 * de aplicar), então nem uma resposta adulterada no caminho grava campo fora do contrato.
 */

export const VEL_TEXT_FIELDS = ['name', 'jobTitle', 'email', 'phone', 'address', 'age', 'maritalStatus', 'cnh', 'linkedin', 'summary'] as const;
export type VelTextField = typeof VEL_TEXT_FIELDS[number];

/** Os três níveis de idioma da Vel (mesmos do seletor, LANG_LEVELS). Qualquer outro, como "intermediário", é descartado. */
const LEVELS = ['Básico', 'Avançado', 'Fluente'] as const;
const TEMPLATES = { classic: 'template-classic', modern: 'template-modern', minimalist: 'template-minimalist' } as const;
const MARITAL = ['Solteiro(a)', 'Casado(a)', 'Divorciado(a)', 'Viúvo(a)'];
const CNH = ['Não possuo', 'A', 'B', 'A+B', 'C', 'D', 'E'];

export type VelEdit =
  | { op: 'set'; field: VelTextField; value: string }
  | { op: 'style'; template?: keyof typeof TEMPLATES; color?: string }
  | { op: 'skills'; add: string[]; remove: string[] }
  | { op: 'language'; language: string; level?: typeof LEVELS[number]; remove?: boolean }
  | { op: 'course_add'; name: string; institution: string; year: string }
  | { op: 'experience_update'; id: string; changes: Partial<Record<ExperienceField, string>> }
  | { op: 'experience_add'; fields: Partial<Record<ExperienceField, string>> }
  | { op: 'education_update'; id: string; changes: Partial<Record<EducationField, string>> }
  | { op: 'education_add'; fields: Partial<Record<EducationField, string>> };

const EXPERIENCE_FIELDS = ['jobTitle', 'company', 'location', 'startDate', 'endDate', 'description'] as const;
const EDUCATION_FIELDS = ['degree', 'institution', 'startDate', 'endDate'] as const;
type ExperienceField = typeof EXPERIENCE_FIELDS[number];
type EducationField = typeof EDUCATION_FIELDS[number];

/** Limites de produção (CHAR_LIMITS do formulário), para a IA não estourar o layout. */
const LIMITS: Record<string, number> = {
  name: 70, jobTitle: 70, email: 100, phone: 20, address: 100, age: 2, maritalStatus: 20, cnh: 12, linkedin: 200, summary: 1000,
  company: 50, location: 50, startDate: 20, endDate: 20, description: 1500,
  degree: 100, institution: 70, course: 100, skill: 60, language: 30,
};

const MAX_EDITS = 12;
const MAX_SKILLS = 30;

const text = (value: unknown, max: number) => String(value ?? '')
  .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
  .replace(/\s+\n/g, '\n')
  .trim()
  .slice(0, max);

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

const pickFields = <K extends string>(raw: unknown, fields: readonly K[], limitKey: (k: K) => string) => {
  const src = record(raw);
  const out: Partial<Record<K, string>> = {};
  for (const k of fields) if (k in src) out[k] = text(k === 'description' ? noDashes(String(src[k] ?? '')) : src[k], LIMITS[limitKey(k)] ?? 100);
  return out;
};

const isHex = (v: string) => /^#[0-9a-f]{6}$/i.test(v);

/** Limpa a lista que a IA devolveu: descarta o que não for operação conhecida e válida. */
export function sanitizeVelEdits(raw: unknown): VelEdit[] {
  const list = Array.isArray(raw) ? raw.slice(0, MAX_EDITS) : [];
  const out: VelEdit[] = [];
  for (const item of list) {
    const e = record(item);
    switch (e.op) {
      case 'set': {
        const field = e.field as VelTextField;
        if (!VEL_TEXT_FIELDS.includes(field)) break;
        let value = text(field === 'summary' ? noDashes(String(e.value ?? '')) : e.value, LIMITS[field]);
        if (field === 'age') value = value.replace(/\D/g, '').slice(0, 2);
        if (field === 'maritalStatus' && value && !MARITAL.includes(value)) break;
        if (field === 'cnh' && value && !CNH.includes(value)) break;
        if (field === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) break;
        if (field === 'name' && !value) break;
        out.push({ op: 'set', field, value });
        break;
      }
      case 'style': {
        const template = typeof e.template === 'string' && e.template in TEMPLATES ? e.template as keyof typeof TEMPLATES : undefined;
        const color = typeof e.color === 'string' && isHex(e.color.trim()) ? e.color.trim().toLowerCase() : undefined;
        if (template || color) out.push({ op: 'style', template, color });
        break;
      }
      case 'skills': {
        const norm = (v: unknown) => (Array.isArray(v) ? v : []).map(s => text(s, LIMITS.skill)).filter(Boolean).slice(0, 15);
        const add = norm(e.add), remove = norm(e.remove);
        if (add.length || remove.length) out.push({ op: 'skills', add, remove });
        break;
      }
      case 'language': {
        const language = text(e.language, LIMITS.language);
        if (!language) break;
        const level = LEVELS.find(l => l.toLowerCase() === String(e.level ?? '').toLowerCase());
        out.push({ op: 'language', language, level, remove: e.remove === true });
        break;
      }
      case 'course_add': {
        const name = text(e.name, LIMITS.course);
        if (name) out.push({ op: 'course_add', name, institution: text(e.institution, LIMITS.institution), year: text(e.year, 4).replace(/\D/g, '') });
        break;
      }
      case 'experience_update': {
        const id = text(e.id, 80);
        const changes = pickFields(e.changes, EXPERIENCE_FIELDS, k => (k === 'jobTitle' ? 'jobTitle' : k));
        if (id && Object.keys(changes).length) out.push({ op: 'experience_update', id, changes });
        break;
      }
      case 'experience_add': {
        const fields = pickFields(e.fields, EXPERIENCE_FIELDS, k => (k === 'jobTitle' ? 'jobTitle' : k));
        if (fields.jobTitle || fields.company) out.push({ op: 'experience_add', fields });
        break;
      }
      case 'education_update': {
        const id = text(e.id, 80);
        const changes = pickFields(e.changes, EDUCATION_FIELDS, k => k);
        if (id && Object.keys(changes).length) out.push({ op: 'education_update', id, changes });
        break;
      }
      case 'education_add': {
        const fields = pickFields(e.fields, EDUCATION_FIELDS, k => k);
        if (fields.degree) out.push({ op: 'education_add', fields });
        break;
      }
      default:
        break;
    }
  }
  return out;
}

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/**
 * Aplica as edições (já limpas) e devolve o currículo novo e um resumo legível do que mudou,
 * para a resposta da Vel. Operação que não acha o alvo (id inexistente) é ignorada.
 */
export function applyVelEdits(resume: ResumeData, edits: VelEdit[]): { resume: ResumeData; changed: string[] } {
  let r: ResumeData = { ...resume, personalInfo: { ...resume.personalInfo }, style: { ...resume.style } };
  const changed: string[] = [];
  const label: Record<VelTextField, string> = {
    name: 'nome', jobTitle: 'cargo', email: 'e-mail', phone: 'telefone', address: 'endereço', age: 'idade',
    maritalStatus: 'estado civil', cnh: 'CNH', linkedin: 'LinkedIn', summary: 'resumo',
  };

  for (const e of sanitizeVelEdits(edits)) {
    switch (e.op) {
      case 'set':
        if (e.field === 'summary') r = { ...r, summary: e.value };
        else r = { ...r, personalInfo: { ...r.personalInfo, [e.field]: e.value } };
        changed.push(label[e.field]);
        break;
      case 'style':
        r = { ...r, style: { ...r.style, ...(e.template ? { template: TEMPLATES[e.template] } : {}), ...(e.color ? { color: e.color } : {}) } };
        changed.push('visual');
        break;
      case 'skills': {
        const lower = (s: string) => s.toLocaleLowerCase('pt-BR');
        const removed = new Set(e.remove.map(lower));
        const kept = r.skills.filter(s => !removed.has(lower(s)));
        const added = e.add.filter(s => !kept.some(k => lower(k) === lower(s)));
        r = { ...r, skills: [...kept, ...added].slice(0, MAX_SKILLS) };
        changed.push('habilidades');
        break;
      }
      case 'language': {
        const same = (l: { language: string }) => l.language.toLocaleLowerCase('pt-BR') === e.language.toLocaleLowerCase('pt-BR');
        if (e.remove) r = { ...r, languages: r.languages.filter(l => !same(l)) };
        else if (r.languages.some(same)) r = { ...r, languages: r.languages.map(l => (same(l) && e.level ? { ...l, proficiency: e.level } : l)) };
        else r = { ...r, languages: [...r.languages, { id: newId('lang'), language: e.language, proficiency: e.level || 'Básico' }] };
        changed.push('idiomas');
        break;
      }
      case 'course_add':
        if (!r.courses.some(c => c.name.toLocaleLowerCase('pt-BR') === e.name.toLocaleLowerCase('pt-BR'))) {
          r = { ...r, courses: [...r.courses, { id: newId('course'), name: e.name, institution: e.institution, completionDate: e.year }] };
          changed.push('cursos');
        }
        break;
      case 'experience_update':
        if (r.experiences.some(x => x.id === e.id)) {
          r = { ...r, experiences: r.experiences.map(x => (x.id === e.id ? { ...x, ...e.changes } : x)) };
          changed.push('experiência');
        }
        break;
      case 'experience_add':
        if (r.experiences.length < 10) {
          r = { ...r, experiences: [...r.experiences, { id: newId('exp'), jobTitle: '', company: '', location: '', startDate: '', endDate: '', description: '', ...e.fields }] };
          changed.push('experiência');
        }
        break;
      case 'education_update':
        if (r.education.some(x => x.id === e.id)) {
          r = { ...r, education: r.education.map(x => (x.id === e.id ? { ...x, ...e.changes } : x)) };
          changed.push('formação');
        }
        break;
      case 'education_add':
        r = { ...r, education: [...r.education, { id: newId('edu'), degree: '', institution: '', startDate: '', endDate: '', ...e.fields }] };
        changed.push('formação');
        break;
    }
  }
  return { resume: r, changed: [...new Set(changed)] };
}

/**
 * Card que a Vel pode abrir. `card` abre na hora (a pessoa pediu para preencher algo agora);
 * `button` vira um botão pílula na resposta (a Vel só sugeriu). `new` cria um item em branco
 * (só experiência e formação).
 */
export const VEL_OPEN_STEPS = ['exp', 'edu', 'courses', 'contact', 'address', 'age', 'marital', 'cnh', 'style', 'photo', 'langs', 'skills', 'summary', 'pay'] as const;
export type VelOpenStep = typeof VEL_OPEN_STEPS[number];
export type VelOpen = { step: VelOpenStep; mode: 'card' | 'button'; label: string; new?: boolean };

const OPEN_LABEL: Record<VelOpenStep, string> = {
  exp: 'Experiência', edu: 'Formação', courses: 'Cursos', contact: 'Contato', address: 'Endereço', age: 'Idade',
  marital: 'Estado civil', cnh: 'CNH', style: 'Mudar visual', photo: 'Foto', langs: 'Idiomas', skills: 'Habilidades',
  summary: 'Resumo', pay: 'Finalizar e baixar',
};

export function sanitizeVelOpen(raw: unknown): VelOpen | null {
  // O modelo às vezes manda só o nome da etapa ("contact") em vez do objeto.
  const o = typeof raw === 'string' ? { step: raw.trim() } : record(raw);
  const step = o.step as VelOpenStep;
  if (!VEL_OPEN_STEPS.includes(step)) return null;
  const mode = o.mode === 'card' ? 'card' : 'button';
  const label = noDashes(text(o.label, 28)) || (o.new === true && step === 'exp' ? 'Adicionar experiência' : o.new === true && step === 'edu' ? 'Adicionar formação' : OPEN_LABEL[step]);
  const isNew = o.new === true && (step === 'exp' || step === 'edu');
  return { step, mode, label, ...(isNew ? { new: true } : {}) };
}

/** Currículo enxuto para mandar à IA: sem foto (base64 pesado e inútil para texto). */
export function resumeForAssistant(resume: ResumeData) {
  const { profilePicture: _foto, ...personalInfo } = resume.personalInfo;
  return { ...resume, personalInfo: { ...personalInfo, hasPhoto: Boolean(resume.personalInfo.profilePicture) } };
}
