import type { ResumeData } from '../types.js';
import { noDashes } from './velText.js';
import { MAX_PROFESSIONAL_EXPERIENCES } from './resumeLimits.js';
import { buildWhatsappQrUrl, getResumeQrEntries } from './qrContract.js';
import { buildQrLinkUrl, getQrPlatform, MAX_QR_TOTAL } from './qrPlatforms.js';
import { parseVelAge } from './velAge.js';

/**
 * Edições que o assistente da Vel (DeepSeek) pode pedir no currículo.
 *
 * A IA devolve uma lista de operações; tudo o que não estiver nesta lista fechada é
 * descartado. A mesma limpeza roda no servidor (antes de responder) e no navegador (antes
 * de aplicar), então nem uma resposta adulterada no caminho grava campo fora do contrato.
 */

export const VEL_TEXT_FIELDS = ['name', 'jobTitle', 'email', 'phone', 'whatsappPhone', 'address', 'age', 'maritalStatus', 'cnh', 'linkedin', 'summary'] as const;
export type VelTextField = typeof VEL_TEXT_FIELDS[number];

/** Same four levels as ResumeData and both selectors. Existing snapshots are not migrated. */
const LEVELS = ['Básico', 'Intermediário', 'Avançado', 'Fluente'] as const;
const TEMPLATES = { classic: 'template-classic', modern: 'template-modern', minimalist: 'template-minimalist' } as const;
const MARITAL = ['Solteiro(a)', 'Casado(a)', 'Divorciado(a)', 'Viúvo(a)'];
const CNH = ['Não possuo', 'A', 'B', 'A+B', 'C', 'D', 'E'];
export const VEL_CLEAR_COLLECTIONS = ['experiences', 'education', 'courses', 'languages', 'skills'] as const;
export type VelClearCollection = typeof VEL_CLEAR_COLLECTIONS[number];

export type VelEdit =
  | { op: 'set'; field: VelTextField; value: string }
  | { op: 'style'; template?: keyof typeof TEMPLATES; color?: string; showQRCode?: boolean; showLinkedinQr?: boolean }
  | { op: 'skills'; add: string[]; remove: string[] }
  | { op: 'language'; language: string; level?: typeof LEVELS[number]; remove?: boolean }
  | { op: 'course_add'; name: string; institution: string; year: string }
  | { op: 'course_update'; id: string; changes: Partial<Record<'name' | 'institution' | 'completionDate', string>> }
  | { op: 'remove'; collection: 'experiences' | 'education' | 'courses'; id: string }
  | { op: 'collection_clear'; collection: VelClearCollection }
  | { op: 'collection_filter'; collection: VelClearCollection; keep: string[] }
  | { op: 'photo_remove' }
  | { op: 'qr_link'; platform: string; url?: string; id?: string; remove?: boolean; enabled?: boolean }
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
  name: 70, jobTitle: 70, email: 100, phone: 20, whatsappPhone: 20, address: 100, age: 2, maritalStatus: 20, cnh: 12, linkedin: 200, summary: 1000,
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
        if (field === 'age') {
          const age = parseVelAge(e.value);
          if (age === null) break;
          value = age;
        }
        if (field === 'maritalStatus' && value && !MARITAL.includes(value)) break;
        if (field === 'cnh' && value && !CNH.includes(value)) break;
        if (field === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) break;
        if (field === 'name' && !value) break;
        out.push({ op: 'set', field, value });
        break;
      }
      case 'style': {
        const template = typeof e.template === 'string' && Object.prototype.hasOwnProperty.call(TEMPLATES, e.template) ? e.template as keyof typeof TEMPLATES : undefined;
        const color = typeof e.color === 'string' && isHex(e.color.trim()) ? e.color.trim().toLowerCase() : undefined;
        const flags = {
          ...(typeof e.showQRCode === 'boolean' ? { showQRCode: e.showQRCode } : {}),
          ...(typeof e.showLinkedinQr === 'boolean' ? { showLinkedinQr: e.showLinkedinQr } : {}),
        };
        if (template || color || Object.keys(flags).length) out.push({ op: 'style', template, color, ...flags });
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
        if (e.level != null && !level && e.remove !== true) break;
        out.push({ op: 'language', language, level, remove: e.remove === true });
        break;
      }
      case 'course_add': {
        const name = text(e.name, LIMITS.course);
        if (name) out.push({ op: 'course_add', name, institution: text(e.institution, LIMITS.institution), year: text(e.year, 4).replace(/\D/g, '') });
        break;
      }
      case 'course_update': {
        const id = text(e.id, 80);
        const changes = pickFields(e.changes, ['name', 'institution', 'completionDate'] as const, k => k === 'name' ? 'course' : k === 'completionDate' ? 'endDate' : k);
        if (id && Object.keys(changes).length) out.push({ op: 'course_update', id, changes });
        break;
      }
      case 'remove': {
        const id = text(e.id, 80);
        if (id && (e.collection === 'experiences' || e.collection === 'education' || e.collection === 'courses')) out.push({ op: 'remove', collection: e.collection, id });
        break;
      }
      case 'collection_clear': {
        if (VEL_CLEAR_COLLECTIONS.includes(e.collection as VelClearCollection)) out.push({ op: 'collection_clear', collection: e.collection as VelClearCollection });
        break;
      }
      case 'collection_filter': {
        if (VEL_CLEAR_COLLECTIONS.includes(e.collection as VelClearCollection) && Array.isArray(e.keep) && e.keep.length <= 100 && e.keep.every(v => typeof v === 'string' && v.length > 0 && v.length <= 80)) out.push({op:'collection_filter',collection:e.collection as VelClearCollection,keep:[...new Set(e.keep as string[])]});
        break;
      }
      case 'photo_remove': out.push({ op: 'photo_remove' }); break;
      case 'qr_link': {
        const platform = getQrPlatform(text(e.platform, 40));
        const id = text(e.id, 80) || undefined;
        if (!platform) break;
        if (e.remove === true) { if (id) out.push({ op: 'qr_link', platform: platform.id, id, remove: true }); break; }
        if(typeof e.enabled==='boolean'&&id&&e.url===undefined){out.push({op:'qr_link',platform:platform.id,id,enabled:e.enabled});break;}
        const built = buildQrLinkUrl(platform.id, text(e.url, 2000));
        if (built.url) out.push({ op: 'qr_link', platform: platform.id, url: built.url, ...(id ? { id } : {}),...(typeof e.enabled==='boolean'?{enabled:e.enabled}:{}) });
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
    name: 'nome', jobTitle: 'cargo', email: 'e-mail', phone: 'telefone', whatsappPhone: 'WhatsApp', address: 'endereço', age: 'idade',
    maritalStatus: 'estado civil', cnh: 'CNH', linkedin: 'LinkedIn', summary: 'resumo',
  };

  for (const e of sanitizeVelEdits(edits)) {
    const before = JSON.stringify(r);
    const labelsBefore = changed.length;
    switch (e.op) {
      case 'set':
        if (e.field === 'summary') r = { ...r, summary: e.value };
        else {
          const personalInfo = { ...r.personalInfo, [e.field]: e.value };
          const whatsapp = buildWhatsappQrUrl(personalInfo.whatsappPhone || personalInfo.phone);
          const previous = buildWhatsappQrUrl(r.personalInfo.whatsappPhone || r.personalInfo.phone);
          r = { ...r, personalInfo, ...((e.field === 'phone' || e.field === 'whatsappPhone') && whatsapp && whatsapp !== previous ? { style: { ...r.style, showQRCode: true } } : {}) };
        }
        changed.push(label[e.field]);
        break;
      case 'style':
        r = { ...r, style: { ...r.style, ...(e.template ? { template: TEMPLATES[e.template] } : {}), ...(e.color ? { color: e.color } : {}), ...(e.showQRCode !== undefined && (!e.showQRCode || buildWhatsappQrUrl(r.personalInfo.whatsappPhone || r.personalInfo.phone)) ? { showQRCode: e.showQRCode } : {}), ...(e.showLinkedinQr !== undefined && (!e.showLinkedinQr || r.personalInfo.linkedin?.trim()) ? { showLinkedinQr: e.showLinkedinQr } : {}) } };
        changed.push(e.template || e.color ? 'visual' : 'QR Codes');
        break;
      case 'skills': {
        const lower = (s: string) => s.toLocaleLowerCase('pt-BR');
        const removed = new Set(e.remove.map(lower));
        const kept = r.skills.filter(s => !removed.has(lower(s)));
        const seen = new Set(kept.map(lower));
        const added = e.add.filter(s => { const key = lower(s); if (seen.has(key)) return false; seen.add(key); return true; });
        r = { ...r, skills: [...kept, ...added].slice(0, MAX_SKILLS) };
        changed.push('habilidades');
        break;
      }
      case 'language': {
        const same = (l: { language: string }) => l.language.toLocaleLowerCase('pt-BR') === e.language.toLocaleLowerCase('pt-BR');
        if (e.remove) r = { ...r, languages: r.languages.filter(l => !same(l)) };
        else if (r.languages.some(same)) r = { ...r, languages: r.languages.map(l => (same(l) && e.level ? { ...l, proficiency: e.level } : l)) };
        else if(e.level) r = { ...r, languages: [...r.languages, { id: newId('lang'), language: e.language, proficiency: e.level }] };
        changed.push('idiomas');
        break;
      }
      case 'course_add':
        if (!r.courses.some(c => c.name.toLocaleLowerCase('pt-BR') === e.name.toLocaleLowerCase('pt-BR'))) {
          r = { ...r, courses: [...r.courses, { id: newId('course'), name: e.name, institution: e.institution, completionDate: e.year }] };
          changed.push('cursos');
        }
        break;
      case 'course_update':
        r = { ...r, courses: r.courses.map(c => c.id === e.id ? { ...c, ...e.changes } : c) };
        changed.push('cursos');
        break;
      case 'remove':
        r = { ...r, [e.collection]: r[e.collection].filter(item => item.id !== e.id) };
        changed.push({ experiences: 'experiência', education: 'formação', courses: 'cursos' }[e.collection]);
        break;
      case 'collection_clear':
        r = { ...r, [e.collection]: [] };
        changed.push({ experiences: 'experiência', education: 'formação', courses: 'cursos', languages: 'idiomas', skills: 'habilidades' }[e.collection]);
        break;
      case 'collection_filter': {
        const keys=new Set(e.keep);
        r = e.collection==='skills' ? {...r,skills:r.skills.filter(s=>keys.has(s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/\s+/g,' ').trim()))} : {...r,[e.collection]:r[e.collection].filter(item=>keys.has(item.id))};
        changed.push({experiences:'experiência',education:'formação',courses:'cursos',languages:'idiomas',skills:'habilidades'}[e.collection]);
        break;
      }
      case 'photo_remove':
        r = { ...r, personalInfo: { ...r.personalInfo, profilePicture: '' } };
        changed.push('foto');
        break;
      case 'qr_link': {
        const links = r.qrLinks || [];
        if (e.id && !links.some(link => link.id === e.id && link.platform === e.platform)) break;
        const next = e.remove ? links.filter(link => link.id !== e.id)
          : e.id&&e.enabled!==undefined ? links.map(link=>link.id===e.id&&((link.enabled!==false)!==e.enabled||e.url!==undefined&&link.url!==e.url)?{...link,enabled:e.enabled,...(e.url!==undefined?{url:e.url}:{})}:link)
          : e.id ? links.map(link => link.id === e.id ? { ...link, url: e.url! } : link)
          : getResumeQrEntries(r).length < MAX_QR_TOTAL && !links.some(link => link.platform === e.platform && link.url === e.url)
            ? [...links, { id: newId('qr'), platform: e.platform, url: e.url!,...(e.enabled!==undefined?{enabled:e.enabled}:{}) }] : links;
        if (next.length) r = { ...r, qrLinks: next };
        else if (r.qrLinks) { const { qrLinks: _removed, ...rest } = r; r = rest; }
        changed.push('QR Codes');
        break;
      }
      case 'experience_update':
        if (r.experiences.some(x => x.id === e.id)) {
          r = { ...r, experiences: r.experiences.map(x => (x.id === e.id ? { ...x, ...e.changes } : x)) };
          changed.push('experiência');
        }
        break;
      case 'experience_add':
        if (r.experiences.length < MAX_PROFESSIONAL_EXPERIENCES) {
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
    // Nenhuma confirmação de alteração para valores iguais, IDs ausentes ou listas sem mudança.
    if (JSON.stringify(r) === before) changed.splice(labelsBefore);
  }
  return { resume: r, changed: JSON.stringify(r) === JSON.stringify(resume) ? [] : [...new Set(changed)] };
}

/**
 * Card que a Vel pode abrir. `card` abre na hora (a pessoa pediu para preencher algo agora);
 * `button` vira um botão pílula na resposta (a Vel só sugeriu). `new` cria um item em branco
 * (só experiência e formação).
 */
export const VEL_OPEN_STEPS = ['start', 'ai', 'ctps', 'name', 'role', 'bin', 'exp', 'period', 'edu', 'courses', 'contact', 'address', 'age', 'marital', 'cnh', 'style', 'photo', 'langs', 'skills', 'summary', 'qr', 'pay', 'download'] as const;
export type VelOpenStep = typeof VEL_OPEN_STEPS[number];
export type VelOpen = { step: VelOpenStep; mode: 'card' | 'button'; label: string; new?: boolean };

const OPEN_LABEL: Record<VelOpenStep, string> = {
  start: 'Como começar', ai: 'Importar currículo', ctps: 'Enviar carteira', name: 'Preencher nome', role: 'Escolher cargo', bin: 'Já trabalhou?', period: 'Preencher período', qr: 'Redes e QR Codes', download: 'Baixar arquivos',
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
