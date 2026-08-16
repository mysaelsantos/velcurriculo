import {
  buildCanvasDocument,
  measureCanvasText,
  type CanvasDocument,
  type CanvasNode,
  type CanvasTextNode,
} from '../services/canvaDocument';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../shared/a4';
import type { ResumeData, Style } from '../types';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

type ResumeOverrides = Omit<Partial<ResumeData>, 'personalInfo'> & {
  personalInfo?: Partial<ResumeData['personalInfo']>;
};

const baseResume = (template: Style['template'], overrides: ResumeOverrides = {}): ResumeData => ({
  personalInfo: {
    name: 'Marcos Mj Santos',
    jobTitle: 'Desenvolvedor Full Stack & Criador de Soluções',
    email: 'marcos@velsites.com.br',
    phone: '(37) 9 8411-6034',
    whatsappPhone: '',
    address: 'Nova Serrana, Romeu Duarte',
    age: '22',
    maritalStatus: 'Casado(a)',
    cnh: 'A+B',
    linkedin: 'https://linkedin.com/in/marcosmj',
    profilePicture: '/perfil.png',
    ...(overrides.personalInfo || {}),
  },
  summary: overrides.summary ?? 'Desenvolvedor Full Stack com foco em criar experiências claras, sistemas escaláveis e soluções que geram valor real para o usuário final.',
  experiences: overrides.experiences ?? [{
    id: 'exp-1',
    jobTitle: 'Fundador & Desenvolvedor Lead',
    company: 'Vel Sites',
    location: 'Nova Serrana, MG',
    startDate: 'Jan 2023',
    endDate: 'Atual',
    description: 'Atuo na criação de plataformas digitais, integrações externas, experiência do usuário e manutenção de produtos web.',
  }],
  education: overrides.education ?? [{
    id: 'edu-1',
    degree: 'Análise e Desenvolvimento de Sistemas',
    institution: 'Faculdade Tecnológica',
    startDate: '2020',
    endDate: '2024',
  }],
  courses: overrides.courses ?? [],
  languages: overrides.languages ?? [],
  skills: overrides.skills ?? ['Comunicação Efetiva', 'Atendimento Ao Cliente', 'Gestão De Tempo', 'Proatividade', 'Organização', 'Liderança', 'Pacote Office', 'Excel Avançado'],
  style: {
    template,
    color: '#002e9e',
    showQRCode: true,
    showLinkedinQr: true,
    ...(overrides.style || {}),
  },
});

type AbsoluteNode = CanvasNode & { ax: number; ay: number };

const deepNodes = (nodes: CanvasNode[]): CanvasNode[] => (
  nodes.flatMap(node => node.type === 'group' ? [node, ...deepNodes(node.children)] : [node])
);

function box(node: CanvasNode | AbsoluteNode) {
  const x = 'ax' in node ? node.ax : node.x;
  const y = 'ay' in node ? node.ay : node.y;
  if (node.type === 'line') {
    const stroke = Math.max(1, node.strokeWidth || 1);
    return { left: x, top: y - stroke / 2, right: x + node.width, bottom: y + stroke / 2 };
  }
  return { left: x, top: y, right: x + node.width, bottom: y + node.height };
}

function walkAbsolute(node: CanvasNode, offsetX = 0, offsetY = 0, output: AbsoluteNode[] = []) {
  const ax = offsetX + node.x;
  const ay = offsetY + node.y;
  if (node.type === 'group') {
    output.push({ ...node, ax, ay } as AbsoluteNode);
    node.children.forEach(child => walkAbsolute(child, ax, ay, output));
    return output;
  }
  output.push({ ...node, ax, ay } as AbsoluteNode);
  return output;
}

function assertNoDeepBoundsOverflow(documentModel: CanvasDocument, label: string) {
  documentModel.pages.forEach((page, pageIndex) => {
    const nodes = page.nodes.flatMap(node => walkAbsolute(node));
    nodes.forEach(node => {
      const nodeBox = box(node);
      assert(nodeBox.left >= -1 && nodeBox.top >= -1 && nodeBox.right <= A4_WIDTH_PX + 1 && nodeBox.bottom <= A4_HEIGHT_PX + 1, `${label} p${pageIndex + 1}: node fora do A4 ${node.id}`);
    });
  });
}

function assertNoOrphanTitles(documentModel: CanvasDocument, label: string) {
  const prefixes: Record<string, string> = {
    'summary-title': 'summary',
    'experience-title': 'exp-',
    'education-title': 'edu-',
    'courses-title': 'course-',
    'languages-title': 'languages-text-',
    'skills-title': 'skills-',
  };
  documentModel.pages.forEach((page, pageIndex) => {
    const nodes = page.nodes.flatMap(node => walkAbsolute(node));
    nodes.filter(node => node.type === 'text' && node.id.endsWith('-title')).forEach(title => {
      const prefix = prefixes[title.id];
      if (!prefix) return;
      const titleBox = box(title);
      const hasContent = nodes.some(node => (
        node.id !== title.id
        && node.id.startsWith(prefix)
        && !node.id.endsWith('-rule')
        && box(node).top > titleBox.top + 1
      ));
      assert(hasContent, `${label} p${pageIndex + 1}: titulo orfao ${title.id}`);
    });
  });
}

function assertHeaderContactsDoNotClip(documentModel: CanvasDocument, label: string) {
  const firstPage = documentModel.pages[0];
  const absoluteNodes = firstPage.nodes.flatMap(node => walkAbsolute(node));
  const photo = absoluteNodes.find(node => node.id === 'profile-image');
  const photoBox = photo ? box(photo) : null;
  const photoSafeBox = photoBox
    ? { left: photoBox.left - 8, top: photoBox.top - 8, right: photoBox.right + 8, bottom: photoBox.bottom + 8 }
    : null;
  const groups = firstPage.nodes.filter(node => node.type === 'group' && node.id.startsWith('contact-'));

  groups.forEach(group => {
    if (group.type !== 'group') return;
    const text = group.children.find((child): child is CanvasTextNode => child.type === 'text');
    assert(text, `${label}: contato ${group.id} sem texto.`);
    assert(text.x + text.width <= group.width + 1, `${label}: texto de ${group.id} excede caixa do grupo.`);
    const maxMeasuredLine = Math.max(
      ...text.text.split('\n').map(line => measureCanvasText(line, text.fontSize, text.fontWeight, text.fontFamily, text.letterSpacing || 0)),
      0,
    );
    const renderedContactBox = {
      left: group.x,
      top: group.y,
      right: group.x + text.x + Math.min(text.width, maxMeasuredLine + 12),
      bottom: group.y + group.height,
    };
    if (photoSafeBox) {
      const overlapsPhoto = renderedContactBox.left < photoSafeBox.right && renderedContactBox.right > photoSafeBox.left && renderedContactBox.top < photoSafeBox.bottom && renderedContactBox.bottom > photoSafeBox.top;
      assert(!overlapsPhoto, `${label}: contato ${group.id} colide com a foto.`);
    }
    text.text.split('\n').forEach(line => {
      if (!line.trim()) return;
      const measured = measureCanvasText(line, text.fontSize, text.fontWeight, text.fontFamily, text.letterSpacing || 0);
      assert(measured + 12 <= text.width, `${label}: contato "${line}" sem folga de render.`);
    });
  });
}

function assertInlineSkillsQuality(documentModel: CanvasDocument, originalSkills: string[], label: string) {
  const skillsNodes = documentModel.pages.flatMap(page => deepNodes(page.nodes)).filter((node): node is CanvasTextNode => node.type === 'text' && node.id.startsWith('skills-text'));
  assert(skillsNodes.length > 0, `${label}: skills inline nao renderizaram.`);

  const rendered = skillsNodes.map(node => node.text).join('\n');
  const normalizedRendered = rendered.replace(/\s+/g, ' ');
  const firstSkillsNode = skillsNodes[0];
  if (originalSkills.length > 1) {
    assert(rendered.includes('  •  '), `${label}: separador de skills precisa ter respiro visual.`);
  }

  originalSkills.forEach(skill => {
    const value = String(skill || '').trim();
    if (!value) return;
    const normalizedValue = value.replace(/\s+/g, ' ');
    if (measureCanvasText(value, firstSkillsNode.fontSize, firstSkillsNode.fontWeight, firstSkillsNode.fontFamily, firstSkillsNode.letterSpacing || 0) < 520) {
      assert(normalizedRendered.includes(normalizedValue), `${label}: skill curta foi quebrada/cortada: ${value}`);
    }
  });

  skillsNodes.forEach(node => {
    node.text.split('\n').forEach(line => {
      if (!line.trim()) return;
      assert(!/[•]\s*$/.test(line), `${label}: linha de skill terminou com bullet solto.`);
      const measured = measureCanvasText(line, node.fontSize, node.fontWeight, node.fontFamily, node.letterSpacing || 0);
      assert(
        measured + 16 <= node.width,
        `${label}: linha de skill sem folga de render em ${node.id} (${node.fontFamily} ${node.fontSize}/${node.fontWeight}, width=${Math.round(node.width * 100) / 100}, measured+16=${Math.round((measured + 16) * 100) / 100}): ${line}`,
      );
    });
  });
}

function assertModernPillsCentered(documentModel: CanvasDocument, label: string) {
  const nodes = documentModel.pages.flatMap(page => page.nodes);
  const backgrounds = nodes.filter(node => node.type === 'rect' && node.id.startsWith('skills-pill-bg-'));
  const texts = nodes.filter((node): node is CanvasTextNode => node.type === 'text' && node.id.startsWith('skills-pill-text-'));
  assert(backgrounds.length > 0 && backgrounds.length === texts.length, `${label}: pilulas modern incompletas.`);
  texts.forEach(text => {
    const index = /^skills-pill-text-(\d+)/.exec(text.id)?.[1];
    const bg = backgrounds.find(node => node.id === `skills-pill-bg-${index}`);
    assert(bg, `${label}: pilula ${index} sem fundo.`);
    assert(text.align === 'center' && text.verticalAlign === 'middle', `${label}: pilula ${index} sem centralizacao.`);
    assert(text.x === bg.x && text.y === bg.y && text.width === bg.width && text.height === bg.height, `${label}: texto da pilula ${index} nao ocupa a caixa do fundo.`);
  });
}

function validateDocument(documentModel: CanvasDocument, label: string) {
  assertNoDeepBoundsOverflow(documentModel, label);
  assertNoOrphanTitles(documentModel, label);
  assertHeaderContactsDoNotClip(documentModel, label);
}

const demoSkills = ['Comunicação Efetiva', 'Atendimento Ao Cliente', 'Gestão De Tempo', 'Proatividade', 'Organização', 'Liderança', 'Pacote Office', 'Excel Avançado'];
const denseSkills = Array.from({ length: 96 }, (_, index) => `Competência Profissional ${index + 1}`);
const longHeader = {
  email: 'marcos.profissional.com.email.longo@velsites.com.br',
  address: 'Nova Serrana, Romeu Duarte, bairro residencial com complemento longo',
};

for (const template of ['template-classic', 'template-minimalist'] as const) {
  const documentModel = buildCanvasDocument(baseResume(template, {
    personalInfo: longHeader,
    skills: demoSkills,
  }));
  validateDocument(documentModel, `${template}/header-skills-demo`);
  if (template === 'template-classic') {
    assert(!documentModel.pages[0].nodes.some(node => node.id === 'header-rule'), 'Classic nao deve renderizar linha divisoria do header.');
  } else {
    assert(documentModel.pages[0].nodes.some(node => node.id === 'header-rule'), 'Minimalist deve manter linha do header.');
  }
  assertInlineSkillsQuality(documentModel, demoSkills, `${template}/skills-demo`);

  const denseDocument = buildCanvasDocument(baseResume(template, {
    skills: denseSkills,
    summary: 'Resumo curto para forcar bloco de skills grande no fim.',
    experiences: [],
    education: [],
    courses: [],
    languages: [],
  }));
  validateDocument(denseDocument, `${template}/dense-skills`);
  assertInlineSkillsQuality(denseDocument, denseSkills, `${template}/dense-skills`);
}

const modernDocument = buildCanvasDocument(baseResume('template-modern', { skills: demoSkills }));
validateDocument(modernDocument, 'modern/pills');
assertModernPillsCentered(modernDocument, 'modern/pills');

console.log('canva visual regression ok');
