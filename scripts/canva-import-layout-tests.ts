import { buildCanvasDocument, type CanvasNode } from '../services/canvaDocument';
import type { ResumeData } from '../types';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../shared/resumeLimits.js';

const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

const flattenNodes = (nodes: CanvasNode[]): CanvasNode[] => nodes.flatMap((node) => (
  node.type === 'group' ? [node, ...flattenNodes(node.children)] : [node]
));

const allNodes = (resume: ResumeData) => buildCanvasDocument(resume)
  .pages
  .flatMap(page => flattenNodes(page.nodes));

const textNodes = (resume: ResumeData) => allNodes(resume)
  .filter((node): node is Extract<CanvasNode, { type: 'text' }> => node.type === 'text');

const importedResume: ResumeData = {
  personalInfo: {
    name: 'Marcos Mj Santos',
    jobTitle: 'Desenvolvedor Full Stack',
    email: 'marcos@velcurriculo.com.br',
    phone: '(37) 98411-6034',
    whatsappPhone: '',
    address: 'Nova Serrana, MG',
    age: '',
    maritalStatus: '',
    cnh: '',
    linkedin: '',
    profilePicture: '',
  },
  summary: '',
  experiences: [
    {
      id: 'exp-no-description',
      jobTitle: 'Fundador & Desenvolvedor Lead',
      company: 'Vel Curriculo',
      location: 'Nova Serrana, MG',
      startDate: 'Jan 2023',
      endDate: 'Atual',
      description: '',
    },
    {
      id: 'exp-empty',
      jobTitle: '',
      company: '',
      location: '',
      startDate: '',
      endDate: '',
      description: '',
    },
  ],
  education: [
    {
      id: 'edu-institution-only',
      degree: '',
      institution: 'Faculdade Tecnologica',
      startDate: '2020',
      endDate: '2024',
    },
    {
      id: 'edu-empty',
      degree: '',
      institution: '',
      startDate: '',
      endDate: '',
    },
  ],
  courses: [
    {
      id: 'course-institution-only',
      name: '',
      institution: 'AWS Training',
      completionDate: '2024',
    },
    {
      id: 'course-empty',
      name: '',
      institution: '',
      completionDate: '',
    },
  ],
  languages: [
    { id: 'lang-without-level', language: 'Ingles', proficiency: '' },
    { id: 'lang-empty', language: '', proficiency: '' },
  ],
  skills: [],
  style: {
    template: 'template-modern',
    color: '#0057d9',
    showQRCode: false,
    showLinkedinQr: false,
  },
};

const nodes = allNodes(importedResume);
const texts = textNodes(importedResume);
const nodeIds = new Set(nodes.map(node => node.id));
const visibleText = texts.map(node => node.rawText || node.text).join('\n');

assert(!nodeIds.has('exp-desc-0'), 'experiencia sem descricao nao deve criar node exp-desc vazio');
assert(!nodeIds.has('exp-title-1'), 'experiencia vazia nao deve renderizar titulo');
assert(!nodeIds.has('edu-title-1'), 'formacao vazia nao deve renderizar titulo');
assert(!nodeIds.has('course-title-1'), 'curso vazio nao deve renderizar titulo');
assert(!nodeIds.has('languages-text-1-label'), 'idioma vazio nao deve renderizar label');

assert(visibleText.includes('Faculdade Tecnologica'), 'instituicao sem degree deve virar linha principal da formacao');
assert(visibleText.includes('AWS Training'), 'instituicao sem nome do curso deve virar linha principal do curso');
assert(visibleText.includes('Ingles'), 'idioma sem nivel deve manter apenas o idioma');
assert(!visibleText.includes('Ingles:'), 'idioma sem nivel nao deve renderizar dois-pontos solto');

for (const placeholder of ['Cargo', 'Empresa', 'Curso/Formação', 'Nome do Curso', 'Idioma', 'Nível']) {
  assert(!visibleText.includes(placeholder), `curriculo importado nao deve renderizar placeholder: ${placeholder}`);
}

for (const node of texts) {
  if (/^(exp|edu|course|languages)-/.test(node.id)) {
    assert((node.rawText || node.text).trim(), `${node.id} nao deve ser text node vazio`);
  }
}

const overflowResume: ResumeData = {
  ...importedResume,
  experiences: Array.from({ length: MAX_PROFESSIONAL_EXPERIENCES + 2 }, (_, index) => ({
    id: `exp-overflow-${index}`,
    jobTitle: `Cargo ${index + 1}`,
    company: `Empresa ${index + 1}`,
    location: '',
    startDate: '',
    endDate: '',
    description: '',
  })),
};

const overflowNodeIds = new Set(allNodes(overflowResume).map(node => node.id));
assert(overflowNodeIds.has(`exp-title-${MAX_PROFESSIONAL_EXPERIENCES - 1}`), 'decima experiencia deve renderizar no Canva');
assert(!overflowNodeIds.has(`exp-title-${MAX_PROFESSIONAL_EXPERIENCES}`), 'Canva nao deve renderizar experiencia acima do limite de 10');

console.log('Canva import layout tests passed');
