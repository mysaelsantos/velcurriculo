import type { ResumeData } from '../../../types.js';
import { applyVelEdits, sanitizeVelEdits, type VelEdit } from '../../../shared/velChatEdits.js';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../../../shared/resumeLimits.js';
import { getResumeQrEntries } from '../../../shared/qrContract.js';
import { MAX_QR_TOTAL } from '../../../shared/qrPlatforms.js';

const limits: Record<string, number> = { name:70,jobTitle:70,email:100,phone:20,whatsappPhone:20,address:100,age:2,maritalStatus:20,cnh:12,linkedin:200,summary:1000,company:50,location:50,description:1500,institution:70,degree:100,startDate:20,endDate:20,completionDate:20 };
/** Validate original values before the legacy sanitizer can shorten them. */
export function validateOperationValues(e: VelEdit): string | null {
  const fields = e.op === 'set' ? { [e.field]: e.value } : 'changes' in e ? e.changes : 'fields' in e ? e.fields : {};
  for (const [key,value] of Object.entries(fields)) {
    const max = e.op === 'course_update' && key === 'name' ? 100 : limits[key] ?? 0;
    if (typeof value !== 'string' || value.length > max) return 'Um valor excede o limite do campo ou tem formato inválido.';
  }
  if (e.op === 'skills' && (e.add.length > 15 || e.remove.length > 15 || [...e.add,...e.remove].some(s => !s.trim() || s.length > 60))) return 'Limite de habilidades excedido.';
  if (e.op === 'language' && (!e.language.trim() || e.language.length > 30)) return 'Idioma inválido.';
  if (e.op === 'course_add' && (!e.name.trim() || e.name.length > 100 || e.institution.length > 70 || (e.year && !/^\d{4}$/.test(e.year)))) return 'Dados do curso inválidos.';
  if (e.op === 'qr_link' && e.url && e.url.length > 2000) return 'URL acima do limite permitido.';
  return null;
}
function validDates(fields: Record<string, unknown>) {
  const parse = (v: unknown): number | null => {
    if (v == null || v === '' || /^(?:atual|presente)$/i.test(String(v))) return null;
    const s = String(v), m = s.match(/^(Jan|Fev|Mar|Abr|Mai|Jun|Jul|Ago|Set|Out|Nov|Dez) (\d{4})$/i);
    if (m) return Number(m[2]) * 12 + ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'].indexOf(m[1].toLowerCase());
    if (/^\d{4}$/.test(s)) return Number(s) * 12;
    if (/^\d{4}-\d{2}$/.test(s) && Number(s.slice(-2)) >= 1 && Number(s.slice(-2)) <= 12) return Number(s.slice(0,4))*12+Number(s.slice(-2))-1;
    return NaN;
  };
  const start = parse(fields.startDate), end = parse(fields.endDate ?? fields.completionDate);
  return !(Number.isNaN(start) || Number.isNaN(end) || (start !== null && end !== null && start > end));
}
export function validateEditGroup(resume: ResumeData, operations: VelEdit[]): string | null {
  if (!operations.length || operations.length > 12 || sanitizeVelEdits(operations).length !== operations.length) return 'Operações inválidas ou limite de 12 operações excedido.';
  let projected = resume;
  for (const e of operations) {
    const valueError = validateOperationValues(e);
    if (valueError) return valueError;
    if (e.op === 'set' && (e.field === 'phone' || e.field === 'whatsappPhone') && e.value && (!/^[\d\s()+.-]+$/.test(e.value) || !/^(?:\d{10,11}|55\d{10,11})$/.test(e.value.replace(/\D/g,'')))) return 'Informe o telefone completo com DDD.';
    if (e.op === 'remove' && !projected[e.collection].some(x => x.id === e.id)) return 'O item indicado não foi encontrado.';
    if (e.op === 'experience_update' || e.op === 'education_update' || e.op === 'course_update') {
      const list = e.op === 'experience_update' ? projected.experiences : e.op === 'education_update' ? projected.education : projected.courses;
      const item = list.find(x => x.id === e.id);
      if (!item) return 'O item indicado não foi encontrado.';
      if (!validDates({ ...item, ...e.changes })) return 'As datas informadas são inválidas ou estão invertidas.';
    }
    if (e.op === 'experience_add' && (!e.fields.jobTitle?.trim() || !e.fields.company?.trim() || projected.experiences.length >= MAX_PROFESSIONAL_EXPERIENCES)) return 'Informe cargo e empresa; confira o limite de experiências.';
    if ('fields' in e && !validDates(e.fields)) return 'As datas informadas são inválidas ou estão invertidas.';
    if (e.op === 'course_add' && (e.name.length > 100 || e.institution.length > 70 || (e.year && !/^\d{4}$/.test(e.year)))) return 'Dados do curso inválidos.';
    if (e.op === 'skills') {
      const remaining = projected.skills.filter(s => !e.remove.some(v => v.toLowerCase() === s.toLowerCase()));
      if (e.add.length > 15 || e.remove.length > 15 || [...e.add,...e.remove].some(s => !s.trim() || s.length > 60) || new Set([...remaining,...e.add].map(s => s.toLowerCase())).size > 30) return 'Limite de habilidades excedido.';
    }
    if (e.op === 'language' && (!e.language.trim() || e.language.length > 30 || (e.remove && !projected.languages.some(l => l.language.toLowerCase() === e.language.toLowerCase())))) return 'Idioma inválido ou não encontrado.';
    if (e.op === 'qr_link') {
      const links = projected.qrLinks || [];
      if (e.id && !links.some(l => l.id === e.id && l.platform === e.platform)) return 'QR não encontrado.';
      if (!e.id && !e.remove && getResumeQrEntries(projected).length >= MAX_QR_TOTAL && !links.some(l => l.url === e.url && l.platform === e.platform)) return 'Limite de QR Codes excedido.';
    }
    projected = applyVelEdits(projected, [e]).resume;
  }
  return null;
}
/** Each group is atomic; independent groups can succeed without hiding rejections. */
export function executeVelGroups(resume: ResumeData, groups: VelEdit[][]) {
  let next = resume, count = 0; const changed: string[] = [], rejected: Array<{ group: number; reason: string }> = [];
  groups.forEach((operations, group) => {
    const reason = count + operations.length > 12 ? 'Limite de 12 operações por pedido excedido.' : validateEditGroup(next, operations);
    if (reason) { rejected.push({group,reason}); return; }
    const result = applyVelEdits(next, operations); next = result.resume; changed.push(...result.changed); count += operations.length;
  });
  return { resume: next, changed: [...new Set(changed)], rejected };
}
