import type { CanvasBinding } from '../../services/canvaDocument.js';
import type { ResumeData } from '../../types.js';
import { FORM_STEPS, type FormStep } from './velModel.js';

/**
 * Para onde vai o toque numa parte do curriculo: o card (etapa) que edita aquele campo e, nas
 * listas, o item. O `binding` do no do documento e o mesmo nos tres templates, entao esta tabela
 * vale para todos — a posicao do campo na folha nao entra aqui.
 */
export type EditTarget = {
  /** `qr` e o card opcional "Redes e QR Codes": existe sempre, fora da lista de etapas obrigatorias. */
  step: FormStep | 'qr';
  /** `id` da experiencia, formacao ou curso tocado (nunca o indice: ele muda ao reordenar e excluir). */
  itemId?: string;
};

const PERSONAL_STEP: Record<string, FormStep> = {
  name: 'name',
  jobTitle: 'role',
  profilePicture: 'photo',
  email: 'contact',
  phone: 'contact',
  whatsappPhone: 'contact',
  linkedin: 'contact',
  address: 'address',
  age: 'age',
  maritalStatus: 'marital',
  cnh: 'cnh',
};

/** Titulo de secao -> card da secao (os ids sao os de `sectionHeader` em canvaDocument.ts). */
const SECTION_STEP: Record<string, FormStep> = {
  summary: 'summary',
  experience: 'exp',
  education: 'edu',
  courses: 'courses',
  languages: 'langs',
  skills: 'skills',
};

const COLLECTION = /^(experiences|education|courses|languages)\.\d+\.(\w+)$/;

/**
 * `order` e a lista de etapas que existem agora (`v.order`): sem experiencia ("primeiro emprego")
 * nao ha card de experiencia nem de periodo, e um toque assim nao abre nada.
 */
export function resolveEditTarget(
  binding: CanvasBinding,
  resume: ResumeData,
  order: readonly FormStep[] = FORM_STEPS,
): EditTarget | null {
  const target = resolve(binding, resume);
  if (!target) return null;
  return target.step === 'qr' || order.includes(target.step) ? target : null;
}

function resolve(binding: CanvasBinding, resume: ResumeData): EditTarget | null {
  const { source, path } = binding;

  // A faixa colorida do cabecalho (Moderno) e a cor do tema.
  if (source === 'theme') return path === 'color' ? { step: 'style' } : null;

  if (source === 'generated') {
    // O cartao de QR mostra todos (WhatsApp, LinkedIn e os extras): abre o card que lista todos.
    if (path === 'qr') return { step: 'qr' };
    const section = /^sections\.(\w+)\.title$/.exec(path);
    const step = section && SECTION_STEP[section[1]];
    return step ? { step } : null;
  }

  if (source !== 'resume') return null;

  if (path === 'summary') return { step: 'summary' };
  if (path === 'skills' || path.startsWith('skills.')) return { step: 'skills' };

  if (path.startsWith('personalInfo.')) {
    const step = PERSONAL_STEP[path.slice('personalInfo.'.length)];
    return step ? { step } : null;
  }

  const item = COLLECTION.exec(path);
  if (!item) return null;
  const [, collection, field] = item;
  const id = binding.sourceId;

  if (collection === 'experiences') {
    const known = Boolean(id && resume.experiences.some(experience => experience.id === id));
    // A data abre o periodo da experiencia; sem saber qual e, abre a lista (o periodo seria de outra).
    if (field === 'dates') return known ? { step: 'period', itemId: id } : { step: 'exp' };
    return known ? { step: 'exp', itemId: id } : { step: 'exp' };
  }
  if (collection === 'education') {
    return id && resume.education.some(education => education.id === id) ? { step: 'edu', itemId: id } : { step: 'edu' };
  }
  if (collection === 'courses') {
    return id && resume.courses.some(course => course.id === id) ? { step: 'courses', itemId: id } : { step: 'courses' };
  }
  // Idiomas: o card mostra todos de uma vez, nao ha item a abrir.
  return { step: 'langs' };
}
