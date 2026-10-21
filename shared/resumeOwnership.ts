import type { ResumeData } from '../types.js';

export type ResumeOwnership = { decision: 'same_person' | 'different_person' | 'uncertain'; reasons: string[]; policyVersion: 1 };
const words = (value: unknown) => String(value || '').slice(0,256).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const nameParts = (value: unknown) => words(String(value||'').slice(0,180)).split(' ').filter(word => word && !['de', 'da', 'do', 'das', 'dos', 'e'].includes(word)).slice(0,12).map(word=>word.slice(0,40));

function similarity(a: string, b: string) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  if(Math.abs(a.length-b.length)/Math.max(a.length,b.length)>.25)return 0;
  const row = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return 1 - row[b.length] / Math.max(a.length, b.length);
}
const closeWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && similarity(a, b) >= .75);
const surnameMatches = (a: string, b: string) => closeWord(a, b) || (Math.min(a.length, b.length) === 1 && a[0] === b[0]);
const contact = (resume: ResumeData) => {
  const p = resume.personalInfo;
  const digits = String(p.phone || p.whatsappPhone || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return { email: String(p.email || '').toLowerCase().trim(), phone: digits, linkedin: String(p.linkedin || '').toLowerCase().replace(/https?:\/\/(www\.)?/, '').replace(/\/$/, '') };
};
function historyOverlap(a: ResumeData, b: ResumeData) {
  // IDs, descriptions, dates and job titles are editable; institutions/employers provide continuity.
  const prior = [...(a.experiences || []).map(x => words(x.company)), ...(a.education || []).map(x => words(x.institution))].filter(Boolean);
  const next = [...(b.experiences || []).map(x => words(x.company)), ...(b.education || []).map(x => words(x.institution))].filter(Boolean);
  const generic=new Set(['ltda','sa','empresa','escola','universidade','colegio','de','da','do','das','dos']);
  const tokens=(value:string)=>new Set(value.split(' ').filter(word=>word.length>2&&!generic.has(word)));
  const nextTokens=next.map(tokens);
  const same=prior.some(x=>next.includes(x)||nextTokens.some(y=>{const xs=tokens(x);return xs.size>0&&y.size>0&&[...xs].filter(word=>y.has(word)).length/Math.max(xs.size,y.size)>=.6;}));
  return { present: prior.length > 0 && next.length > 0, same };
}

/** Heuristic against the immutable purchased résumé, never against a chain of accepted edits.
 * Shared contacts alone cannot license an unrelated name. Professional/style changes alone
 * never indicate a different person. The result is a billing policy, not identity verification.
 */
export function assessResumeOwnership(paid: ResumeData, requested: ResumeData): ResumeOwnership {
  const answer = (decision: ResumeOwnership['decision'], reasons: string[] = []): ResumeOwnership => ({decision, reasons, policyVersion: 1});
  const a = nameParts(paid.personalInfo?.name), b = nameParts(requested.personalInfo?.name);
  if (!a.length || !b.length) return answer('uncertain', ['Confira o nome completo para identificar de quem é o currículo.']);
  if (a.join(' ') === b.join(' ') || [...a].sort().join(' ') === [...b].sort().join(' ')) return answer('same_person');
  const stableFirst = closeWord(a[0], b[0]);
  const sharedSurname = a.slice(1).some(x => b.slice(1).some(y => surnameMatches(x, y)));
  const firstAbbreviation = (a[0].length === 1 || b[0].length === 1) && a[0][0] === b[0][0];
  const oldContact = contact(paid), newContact = contact(requested);
  const fields = ['email', 'phone', 'linkedin'] as const;
  const stableContacts = fields.filter(k => oldContact[k] && newContact[k] && oldContact[k] === newContact[k]).length;
  const changedContacts = fields.filter(k => oldContact[k] && newContact[k] && oldContact[k] !== newContact[k]).length;
  const career = historyOverlap(paid, requested);
  if(a[0]!==b[0]&&changedContacts>=2&&career.present&&!career.same)return answer('different_person',['O nome e os dados de contato foram alterados junto com o histórico profissional e de formação.']);
  if ((stableFirst || firstAbbreviation) && sharedSurname) return answer('same_person');
  // Adding/removing middle names, marriage surnames and spelling fixes remain ordinary edits.
  if (stableFirst && (stableContacts > 0 || career.same)) return answer('same_person');
  // A social/legal first-name change can preserve independently matching contact and career data.
  if (sharedSurname && stableContacts > 0 && career.same) return answer('same_person');
  const reasons = ['O nome está diferente do nome no currículo pago.'];
  if (changedContacts) reasons.push('Os dados de contato também foram substituídos.');
  if (career.present && !career.same) reasons.push('O histórico profissional e de formação não mantém referências em comum.');
  if (!stableFirst && !firstAbbreviation && !sharedSurname) return answer('different_person', reasons);
  if (changedContacts >= 1 && career.present && !career.same) return answer('different_person', reasons);
  return answer('uncertain', ['Não conseguimos confirmar que esta versão é da mesma pessoa do currículo pago.', ...reasons]);
}
