import {
  buildCanvasDocument,
  getCanvasLayoutDiagnostics,
  hydrateCanvasDocumentAssets,
  measureCanvasText,
} from '../services/canvaDocument';
import { createCanvasQrContract } from '../services/canvaQrContract';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../shared/a4';
import { resumeText } from '../shared/resumePresentation';
import type { ResumeData, Style } from '../types';

type QrMode = 'none' | 'linkedin' | 'whatsapp' | 'both' | 'invalid';
type Archetype =
  | 'blank'
  | 'contact-only'
  | 'junior'
  | 'senior'
  | 'academic'
  | 'freelancer'
  | 'career-change'
  | 'operations'
  | 'multilingual'
  | 'dense-short'
  | 'long-words'
  | 'sparse-mixed';

const TARGET_DOCUMENTS = 5000;
const templates: Style['template'][] = ['template-modern', 'template-classic', 'template-minimalist'];
const qrModes: QrMode[] = ['none', 'linkedin', 'whatsapp', 'both', 'invalid'];
const archetypes: Archetype[] = [
  'blank',
  'contact-only',
  'junior',
  'senior',
  'academic',
  'freelancer',
  'career-change',
  'operations',
  'multilingual',
  'dense-short',
  'long-words',
  'sparse-mixed',
];

const words = [
  'atendimento', 'produto', 'operações', 'financeiro', 'qualidade', 'desenvolvimento',
  'integração', 'liderança', 'processos', 'dados', 'vendas', 'marketing', 'suporte',
  'estratégia', 'treinamento', 'sistemas', 'relatórios', 'planejamento', 'agilidade',
  'negociação', 'logística', 'comunicação', 'governança', 'segurança', 'experiência',
  'cliente', 'performance', 'usabilidade', 'automação', 'documentação', 'React',
  'TypeScript', 'Python', 'SQL', 'Power BI', 'Excel', 'AWS', 'ERP', 'CRM',
];

const longWords = [
  'ImplementacaoDeArquiteturaServerlessMulticanalSemEspacosParaTeste',
  'GestaoDeProcessosOperacionaisComplexosComIndicadoresESLAsExtensos',
  'DesenvolvimentoDePlataformasDigitaisEscalaveisComObservabilidade',
  'ComunicacaoInterdepartamentalEstrategicaParaAmbientesCorporativos',
  'SupercalifragilisticoTecnicoProfissionalSemEspacosParaQuebraDeterministica',
];

const locations = [
  'São Paulo, SP',
  'Belo Horizonte, MG',
  'Nova Serrana, MG',
  'Divinópolis, MG',
  'Rio de Janeiro, RJ',
  'Remoto',
  'Cidade muito longa com bairro e complemento operacional',
];

function mulberry32(seed: number) {
  return function rand() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const pick = <T>(rand: () => number, list: T[]) => list[Math.floor(rand() * list.length)];
const chance = (rand: () => number, probability: number) => rand() < probability;

const requiredTextRenderBuffer = (node: { id: string; align?: string }) => {
  if (node.id.startsWith('contact-')) return 8;
  if (node.id.startsWith('skills-pill-text-')) return 6;
  if (node.id.startsWith('skills-text')) return 16;
  if (node.id.startsWith('languages-text-')) return node.id.endsWith('-label') ? 8 : 6;
  if (node.align === 'right' || node.id.includes('-date-')) return 6;
  return 8;
};

function phrase(rand: () => number, min: number, max: number, options: { long?: number; period?: boolean } = {}) {
  const count = min + Math.floor(rand() * (max - min + 1));
  const parts = Array.from({ length: count }, () => (
    options.long && chance(rand, options.long) ? pick(rand, longWords) : pick(rand, words)
  ));
  return parts.join(' ') + (options.period === false ? '' : '.');
}

function paragraph(rand: () => number, minSentences: number, maxSentences: number, longProbability = 0.04) {
  const count = minSentences + Math.floor(rand() * (maxSentences - minSentences + 1));
  return Array.from({ length: count }, () => phrase(rand, 8, 22, { long: longProbability })).join(' ');
}

function personalInfo(rand: () => number, archetype: Archetype, qrMode: QrMode, seed: number): ResumeData['personalInfo'] {
  const phone = seed % 4 === 0 ? '(37) 9 8411-6034' : seed % 4 === 1 ? '11988887777' : seed % 4 === 2 ? '+55 (31) 97777-1111' : '37984116034';
  const invalidPhone = seed % 2 === 0 ? '1234' : 'telefone inválido';
  const hasPhoto = !['blank', 'contact-only'].includes(archetype) && chance(rand, 0.62);

  return {
    name: archetype === 'blank' ? '' : chance(rand, 0.05) ? '' : `${pick(rand, ['Marcos', 'Ana', 'João', 'Carla', 'Rafael', 'Letícia', 'Bruno', 'Camila'])} ${pick(rand, ['Santos', 'Oliveira', 'Pereira', 'Souza', 'Almeida', 'Costa'])}${archetype === 'long-words' ? ` ${pick(rand, longWords).slice(0, 34)}` : ''}`,
    jobTitle: ['blank', 'contact-only'].includes(archetype) ? '' : chance(rand, 0.08) ? '' : phrase(rand, archetype === 'senior' ? 5 : 2, archetype === 'long-words' ? 12 : 7, { long: archetype === 'long-words' ? 0.35 : 0.06, period: false }),
    email: archetype === 'blank' ? '' : chance(rand, 0.12) ? '' : chance(rand, 0.18) ? 'profissional.com.email.extraordinariamente.longo.para.auditoria@subdominio.velcurriculo.com.br' : 'marcos@velsites.com.br',
    phone: qrMode === 'invalid' ? invalidPhone : chance(rand, archetype === 'blank' ? 1 : 0.12) ? '' : phone,
    whatsappPhone: qrMode === 'invalid' ? invalidPhone : chance(rand, 0.72) ? '' : phone,
    address: archetype === 'blank' ? '' : chance(rand, 0.18) ? '' : pick(rand, locations),
    age: archetype === 'blank' ? '' : chance(rand, 0.22) ? '' : String(18 + Math.floor(rand() * 45)),
    maritalStatus: archetype === 'blank' ? '' : chance(rand, 0.28) ? '' : pick(rand, ['Solteiro(a)', 'Casado(a)', 'Divorciado(a)', 'União estável']),
    cnh: archetype === 'blank' ? '' : chance(rand, 0.30) ? '' : pick(rand, ['A', 'B', 'A+B', 'C', 'D', 'Não possuo']),
    linkedin: qrMode === 'linkedin' || qrMode === 'both'
      ? chance(rand, 0.5)
        ? 'linkedin.com/in/auditoria-canvas-engine'
        : 'https://www.linkedin.com/in/auditoria-canvas-engine'
      : '',
    profilePicture: hasPhoto ? (chance(rand, 0.08) ? '/imagem-inexistente.png' : '/perfil.png') : '',
  };
}

function makeExperiences(rand: () => number, archetype: Archetype) {
  const countByArchetype: Record<Archetype, number> = {
    blank: 0,
    'contact-only': 0,
    junior: 1 + Math.floor(rand() * 2),
    senior: 5 + Math.floor(rand() * 7),
    academic: Math.floor(rand() * 3),
    freelancer: 8 + Math.floor(rand() * 16),
    'career-change': 2 + Math.floor(rand() * 4),
    operations: 3 + Math.floor(rand() * 7),
    multilingual: 2 + Math.floor(rand() * 5),
    'dense-short': 10 + Math.floor(rand() * 22),
    'long-words': 3 + Math.floor(rand() * 8),
    'sparse-mixed': 1 + Math.floor(rand() * 8),
  };
  return Array.from({ length: countByArchetype[archetype] }, (_, index) => ({
    id: `exp-${index}`,
    jobTitle: chance(rand, archetype === 'sparse-mixed' ? 0.28 : 0.06) ? '' : phrase(rand, 2, archetype === 'long-words' ? 11 : 7, { long: archetype === 'long-words' ? 0.28 : 0.05, period: false }),
    company: chance(rand, archetype === 'sparse-mixed' ? 0.24 : 0.08) ? '' : `${pick(rand, ['Vel Sites', 'Tech Solutions', 'Grupo Nacional', 'Autônomo', 'Instituto Operacional'])}${chance(rand, 0.10) ? ` ${pick(rand, longWords).slice(0, 24)}` : ''}`,
    location: chance(rand, 0.25) ? '' : pick(rand, locations),
    startDate: chance(rand, 0.16) ? '' : pick(rand, ['Jan 2020', 'Mar 2021', '2019', 'Abr 2022', 'Mai 2024']),
    endDate: chance(rand, 0.16) ? '' : pick(rand, ['Atual', 'Dez 2022', '2024', 'Fev 2021']),
    description: chance(rand, archetype === 'sparse-mixed' ? 0.25 : 0.06)
      ? ''
      : paragraph(rand, archetype === 'senior' || archetype === 'long-words' ? 4 : 1, archetype === 'long-words' ? 12 : 5, archetype === 'long-words' ? 0.18 : 0.04),
  }));
}

function makeEducation(rand: () => number, archetype: Archetype) {
  const count = archetype === 'academic' ? 4 + Math.floor(rand() * 6)
    : archetype === 'junior' ? 2 + Math.floor(rand() * 3)
      : archetype === 'blank' || archetype === 'contact-only' ? 0
        : Math.floor(rand() * 4);
  return Array.from({ length: count }, (_, index) => ({
    id: `edu-${index}`,
    degree: chance(rand, archetype === 'sparse-mixed' ? 0.20 : 0.06) ? '' : phrase(rand, 2, archetype === 'long-words' ? 9 : 6, { long: archetype === 'long-words' ? 0.22 : 0.05, period: false }),
    institution: chance(rand, 0.12) ? '' : phrase(rand, 1, 5, { long: archetype === 'long-words' ? 0.18 : 0.04, period: false }),
    startDate: chance(rand, 0.35) ? '' : String(2010 + Math.floor(rand() * 13)),
    endDate: chance(rand, 0.35) ? '' : String(2015 + Math.floor(rand() * 12)),
  }));
}

function makeCourses(rand: () => number, archetype: Archetype) {
  const count = archetype === 'junior' || archetype === 'career-change' ? 8 + Math.floor(rand() * 18)
    : archetype === 'academic' ? 12 + Math.floor(rand() * 24)
      : archetype === 'dense-short' ? 20 + Math.floor(rand() * 36)
        : archetype === 'blank' || archetype === 'contact-only' ? 0
          : Math.floor(rand() * 18);
  return Array.from({ length: count }, (_, index) => ({
    id: `course-${index}`,
    name: chance(rand, archetype === 'sparse-mixed' ? 0.18 : 0.05) ? '' : phrase(rand, 2, archetype === 'long-words' ? 10 : 7, { long: archetype === 'long-words' ? 0.28 : 0.08, period: false }),
    institution: chance(rand, 0.20) ? '' : phrase(rand, 1, 5, { long: archetype === 'long-words' ? 0.18 : 0.04, period: false }),
    completionDate: chance(rand, 0.30) ? '' : String(2017 + Math.floor(rand() * 10)),
  }));
}

function makeLanguages(rand: () => number, archetype: Archetype) {
  const count = archetype === 'multilingual' ? 10 + Math.floor(rand() * 18)
    : archetype === 'long-words' ? 6 + Math.floor(rand() * 12)
      : archetype === 'blank' || archetype === 'contact-only' ? 0
        : Math.floor(rand() * 8);
  return Array.from({ length: count }, (_, index) => ({
    id: `lang-${index}`,
    language: chance(rand, archetype === 'sparse-mixed' ? 0.18 : 0.04)
      ? ''
      : archetype === 'long-words' && index % 3 === 0
        ? pick(rand, longWords).repeat(2)
        : pick(rand, ['Português', 'Inglês', 'Espanhol', 'Francês', 'Alemão', 'Italiano', 'Mandarim']),
    proficiency: chance(rand, archetype === 'sparse-mixed' ? 0.18 : 0.04)
      ? ''
      : archetype === 'long-words' && index % 4 === 0
        ? pick(rand, longWords).repeat(2)
        : pick(rand, ['Básico', 'Intermediário', 'Avançado', 'Fluente']),
  })) as any;
}

function makeSkills(rand: () => number, archetype: Archetype) {
  const count = archetype === 'operations' ? 18 + Math.floor(rand() * 28)
    : archetype === 'dense-short' ? 40 + Math.floor(rand() * 70)
      : archetype === 'long-words' ? 10 + Math.floor(rand() * 24)
        : archetype === 'blank' || archetype === 'contact-only' ? 0
          : Math.floor(rand() * 28);
  return Array.from({ length: count }, (_, index) => (
    chance(rand, archetype === 'sparse-mixed' ? 0.12 : 0.02)
      ? ''
      : archetype === 'long-words' && index % 4 === 0
        ? pick(rand, longWords).repeat(2)
        : phrase(rand, 1, 4, { long: 0.05, period: false })
  ));
}

function resumeFor(index: number): ResumeData {
  const rand = mulberry32(index * 2654435761);
  const template = templates[index % templates.length];
  const archetype = archetypes[Math.floor(index / templates.length) % archetypes.length];
  const qrMode = qrModes[Math.floor(index / (templates.length * archetypes.length)) % qrModes.length];
  const info = personalInfo(rand, archetype, qrMode, index);
  return {
    personalInfo: info,
    summary: ['blank', 'contact-only'].includes(archetype)
      ? ''
      : archetype === 'long-words'
        ? paragraph(rand, 5, 16, 0.24)
        : chance(rand, 0.14)
          ? ''
          : paragraph(rand, archetype === 'senior' ? 3 : 1, archetype === 'senior' ? 8 : 4, 0.05),
    experiences: makeExperiences(rand, archetype),
    education: makeEducation(rand, archetype),
    courses: makeCourses(rand, archetype),
    languages: makeLanguages(rand, archetype),
    skills: makeSkills(rand, archetype),
    style: {
      template,
      color: pick(rand, ['#002e9e', '#0f766e', '#334155', '#0875d1', '#111827']),
      showQRCode: qrMode === 'whatsapp' || qrMode === 'both' || qrMode === 'invalid',
      showLinkedinQr: qrMode === 'linkedin' || qrMode === 'both',
    },
  };
}

type AbsoluteNode = any & { ax: number; ay: number };

function walkLeaves(node: any, offsetX = 0, offsetY = 0, output: AbsoluteNode[] = []) {
  const ax = offsetX + node.x;
  const ay = offsetY + node.y;
  if (node.type === 'group') {
    node.children.forEach((child: any) => walkLeaves(child, ax, ay, output));
    return output;
  }
  output.push({ ...node, ax, ay });
  return output;
}

function box(node: AbsoluteNode) {
  if (node.type === 'line') {
    const stroke = Math.max(1, node.strokeWidth || 1);
    return { left: node.ax, top: node.ay - stroke / 2, right: node.ax + node.width, bottom: node.ay + stroke / 2 };
  }
  return { left: node.ax, top: node.ay, right: node.ax + node.width, bottom: node.ay + node.height };
}

const intersects = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => (
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
);

const overlapArea = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => (
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
  * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
);

function sectionPrefix(id: string) {
  if (id === 'summary-title') return 'summary';
  if (id === 'experience-title') return 'exp-';
  if (id === 'education-title') return 'edu-';
  if (id === 'courses-title') return 'course-';
  if (id === 'languages-title') return 'languages-text-';
  if (id === 'skills-title') return 'skills-';
  return '';
}

function contactIndex(id: string) {
  return /^contact-(\d+)-/.exec(id)?.[1] || null;
}

function skillIndex(id: string) {
  return /^skills-pill-(?:bg|text)-(\d+)/.exec(id)?.[1] || null;
}

const almostEqual = (a: number, b: number, tolerance = 0.5) => Math.abs(a - b) <= tolerance;

const stats = {
  docs: 0,
  pages: 0,
  maxPages: 0,
  qrItems: 0,
  pagesWithQr: 0,
  qrBandLeftContent: 0,
  maxOverflowFreeNodes: 0,
  maxTextLines: 0,
  minRuleGap: Number.POSITIVE_INFINITY,
};

const failures: string[] = [];

function assertDocument(
  documentModel: Awaited<ReturnType<typeof hydrateCanvasDocumentAssets>>,
  resume: ResumeData,
  label: string,
  expectedQrItems: number,
) {
  const diagnostics = getCanvasLayoutDiagnostics(documentModel);
  stats.docs += 1;
  stats.pages += diagnostics.pageCount;
  stats.maxPages = Math.max(stats.maxPages, diagnostics.pageCount);
  stats.qrItems += diagnostics.assets.qrCount;

  if (diagnostics.assets.qrCount !== expectedQrItems) {
    failures.push(`${label}: QR esperado ${expectedQrItems}, renderizado ${diagnostics.assets.qrCount}`);
  }
  if (diagnostics.overflowNodeIds.length) failures.push(`${label}: diagnostics overflow ${diagnostics.overflowNodeIds.join(',')}`);
  if (diagnostics.assets.qrMissingAssetIds.length) failures.push(`${label}: QR/assets faltando ${diagnostics.assets.qrMissingAssetIds.join(',')}`);

  documentModel.pages.forEach((page, pageIndex) => {
    const leaves = page.nodes
      .flatMap(node => walkLeaves(node))
      .filter(node => node.visible !== false && node.width >= 0 && node.height >= 0);
    stats.maxOverflowFreeNodes = Math.max(stats.maxOverflowFreeNodes, leaves.length);
    const qr = leaves.find(node => node.type === 'qrGroup');
    const template = documentModel.theme.template;

    if (pageIndex === 0 && template === 'template-classic' && leaves.some(node => node.id === 'header-rule')) {
      failures.push(`${label} p1: Classic nao deve renderizar linha divisoria do header`);
    }

    if (qr) {
      stats.pagesWithQr += 1;
      const safe = {
        left: qr.metrics.safeZone.left,
        top: qr.metrics.safeZone.top,
        right: qr.metrics.safeZone.right,
        bottom: qr.metrics.safeZone.bottom,
      };
      let leftContentInQrBand = 0;
      leaves.forEach(node => {
        if (node.type === 'qrGroup') return;
        const nodeBox = box(node);
        if (intersects(nodeBox, safe)) {
          failures.push(`${label} p${pageIndex + 1}: colisao safe-zone QR com ${node.id} ${JSON.stringify(nodeBox)} safe=${JSON.stringify(safe)}`);
        }
        if (nodeBox.top < safe.bottom && nodeBox.bottom > safe.top && nodeBox.right <= safe.left + 1) {
          leftContentInQrBand += 1;
        }
      });
      if (leftContentInQrBand > 0) stats.qrBandLeftContent += 1;
    }

    leaves.forEach(node => {
      const nodeBox = box(node);
      if (![nodeBox.left, nodeBox.top, nodeBox.right, nodeBox.bottom, node.width, node.height].every(Number.isFinite)) {
        failures.push(`${label} p${pageIndex + 1}: NaN/infinito em ${node.id}`);
      }
      if (nodeBox.left < -1 || nodeBox.top < -1 || nodeBox.right > A4_WIDTH_PX + 1 || nodeBox.bottom > A4_HEIGHT_PX + 1) {
        const lineCount = node.type === 'text' ? String(node.text || '').split('\n').length : null;
        failures.push(`${label} p${pageIndex + 1}: fora do A4 ${node.id} ${JSON.stringify(nodeBox)} height=${node.height} lines=${lineCount}`);
      }
      if (node.type === 'text') {
        const lines = String(node.text || '').split('\n');
        stats.maxTextLines = Math.max(stats.maxTextLines, lines.length);
        lines.forEach(line => {
          if (!line.trim()) return;
          const measured = measureCanvasText(line, node.fontSize, node.fontWeight, node.fontFamily, node.letterSpacing || 0);
          const requiredWidth = measured + requiredTextRenderBuffer(node);
          if (requiredWidth > node.width + 0.5) {
            failures.push(`${label} p${pageIndex + 1}: linha sem folga de render ${node.id}: ${Math.round(requiredWidth)}>${Math.round(node.width)} "${line.slice(0, 80)}"`);
          }
          if (node.id.startsWith('skills-text') && measured + 16 > node.width) {
            failures.push(`${label} p${pageIndex + 1}: skill inline sem folga de render ${node.id}: ${Math.round(measured + 16)}>${Math.round(node.width)} "${line.slice(0, 80)}"`);
          }
          if (node.id.startsWith('skills-text') && /•\s*$/.test(line)) {
            failures.push(`${label} p${pageIndex + 1}: skill inline terminou com bullet solto ${node.id}`);
          }
          if (node.id.startsWith('skills-text') && line.includes('•') && !line.includes('  •  ')) {
            failures.push(`${label} p${pageIndex + 1}: skill inline sem respiro no separador ${node.id}`);
          }
        });
      }
    });

    const photo = leaves.find(node => node.id === 'profile-image');
    const photoBox = photo ? box(photo) : null;
    const photoSafeBox = photoBox
      ? { left: photoBox.left - 8, top: photoBox.top - 8, right: photoBox.right + 8, bottom: photoBox.bottom + 8 }
      : null;

    leaves.filter(node => node.type === 'text' && /^contact-\d+-text$/.test(node.id)).forEach(node => {
      const maxMeasuredLine = Math.max(
        ...String(node.text || '').split('\n').map(line => measureCanvasText(line, node.fontSize, node.fontWeight, node.fontFamily, node.letterSpacing || 0)),
        0,
      );
      if (maxMeasuredLine + 6 > node.width) {
        failures.push(`${label} p${pageIndex + 1}: contato sem folga de render ${node.id}: ${Math.round(maxMeasuredLine + 6)}>${Math.round(node.width)}`);
      }
      const renderedBox = {
        left: node.ax,
        top: node.ay,
        right: node.ax + Math.min(node.width, maxMeasuredLine + 6),
        bottom: node.ay + node.height,
      };
      if (photoSafeBox && intersects(renderedBox, photoSafeBox)) {
        failures.push(`${label} p${pageIndex + 1}: contato colide visualmente com foto ${node.id}`);
      }
    });

    if (template === 'template-modern') {
      const backgrounds = leaves.filter(node => node.type === 'rect' && node.id.startsWith('skills-pill-bg-'));
      const pillTexts = leaves.filter(node => node.type === 'text' && node.id.startsWith('skills-pill-text-'));
      pillTexts.forEach(text => {
        const index = skillIndex(text.id);
        const background = backgrounds.find(node => skillIndex(node.id) === index);
        if (!background) {
          failures.push(`${label} p${pageIndex + 1}: pilula modern sem fundo ${text.id}`);
          return;
        }
        if (text.align !== 'center' || text.verticalAlign !== 'middle') {
          failures.push(`${label} p${pageIndex + 1}: texto da pilula nao esta centralizado ${text.id}`);
        }
        if (!almostEqual(text.ax, background.ax) || !almostEqual(text.ay, background.ay) || !almostEqual(text.width, background.width) || !almostEqual(text.height, background.height)) {
          failures.push(`${label} p${pageIndex + 1}: texto da pilula nao ocupa a caixa do fundo ${text.id}`);
        }
      });
    }

    const textLeaves = leaves.filter(node => node.type === 'text');
    for (let first = 0; first < textLeaves.length; first += 1) {
      for (let second = first + 1; second < textLeaves.length; second += 1) {
        const a = textLeaves[first];
        const b = textLeaves[second];
        if (contactIndex(a.id) && contactIndex(a.id) === contactIndex(b.id)) continue;
        const area = overlapArea(box(a), box(b));
        if (area > 6) failures.push(`${label} p${pageIndex + 1}: textos sobrepostos ${a.id} ${JSON.stringify(box(a))} x ${b.id} ${JSON.stringify(box(b))} area=${Math.round(area)}`);
      }
    }

    const rectLeaves = leaves.filter(node => node.type === 'rect');
    for (const rect of rectLeaves) {
      const rectSkill = skillIndex(rect.id);
      if (!rectSkill) continue;
      const text = textLeaves.find(node => skillIndex(node.id) === rectSkill);
      if (text && !intersects(box(rect), box(text))) failures.push(`${label} p${pageIndex + 1}: chip sem texto alinhado ${rect.id}`);
    }

    textLeaves.filter(node => node.id.endsWith('-title')).forEach(title => {
      const prefix = sectionPrefix(title.id);
      if (!prefix) return;
      const titleBox = box(title);
      const hasSectionContentAfter = leaves.some(node => (
        node.id !== title.id
        && node.id.startsWith(prefix)
        && box(node).top > titleBox.top + 1
        && !node.id.endsWith('-rule')
      ));
      if (!hasSectionContentAfter) failures.push(`${label} p${pageIndex + 1}: titulo orfao ${title.id}`);
    });

    leaves.filter(node => node.type === 'line' && node.id.endsWith('-rule')).forEach(rule => {
      const nextContent = leaves
        .filter(node => (
          node.type !== 'line'
          && node.type !== 'qrGroup'
          && !node.id.endsWith('-title')
          && box(node).top >= rule.ay
        ))
        .sort((a, b) => box(a).top - box(b).top)[0];
      if (!nextContent) return;
      const gap = box(nextContent).top - rule.ay;
      if (gap < 8) failures.push(`${label} p${pageIndex + 1}: pouco respiro apos divisor ${rule.id}: ${Math.round(gap)}px antes de ${nextContent.id}`);
      stats.minRuleGap = Math.min(stats.minRuleGap, gap);
    });
  });

  const inlineSkillNodes = documentModel.pages
    .flatMap(page => page.nodes.flatMap(node => walkLeaves(node)))
    .filter(node => node.type === 'text' && node.id.startsWith('skills-text'));
  if ((resume.skills || []).some(skill => String(skill || '').trim()) && documentModel.theme.template !== 'template-modern' && inlineSkillNodes.length === 0) {
    failures.push(`${label}: skills inline nao renderizaram`);
  }
  if (inlineSkillNodes.length > 0) {
    const renderedSkills = inlineSkillNodes.map(node => String(node.text || '')).join('\n');
    const normalizedRenderedSkills = renderedSkills.replace(/\s+/g, ' ');
    const renderedCharacters = renderedSkills.replace(/\s/g, '');
    (resume.skills || []).forEach(skill => {
      const value = resumeText(String(skill || '').trim());
      if (!value) return;
      const family = documentModel.theme.template === 'template-minimalist' ? 'Lato' : 'Poppins';
      const normalizedValue = value.replace(/\s+/g, ' ');
      if (!renderedCharacters.includes(value.replace(/\s/g, ''))) {
        failures.push(`${label}: skill perdeu caracteres: ${value.slice(0, 80)}`);
      }
      // A QR column may be narrower than the full page. Long words may wrap,
      // but short skills that fit every available line must stay whole.
      const fitsAvailableLines = inlineSkillNodes.every(node => measureCanvasText(value, node.fontSize, node.fontWeight, node.fontFamily || family, node.letterSpacing || 0) + 16 < node.width);
      if (fitsAvailableLines && !normalizedRenderedSkills.includes(normalizedValue)) {
        failures.push(`${label}: skill curta foi quebrada/cortada: ${value.slice(0, 80)}`);
      }
    });
  }
}

for (let index = 0; index < TARGET_DOCUMENTS; index += 1) {
  const template = templates[index % templates.length];
  const archetype = archetypes[Math.floor(index / templates.length) % archetypes.length];
  const qrMode = qrModes[Math.floor(index / (templates.length * archetypes.length)) % qrModes.length];
  const label = `${index + 1}/${template}/${archetype}/${qrMode}`;
  const resume = resumeFor(index);
  const expectedQrItems = createCanvasQrContract(resume)?.items.length || 0;
  const documentModel = await hydrateCanvasDocumentAssets(buildCanvasDocument(resume));
  assertDocument(documentModel, resume, label, expectedQrItems);
  if (failures.length > 0) break;
}

const result = {
  docsTestados: stats.docs,
  paginasGeradas: stats.pages,
  maxPaginasEmUmCurriculo: stats.maxPages,
  qrItemsRenderizados: stats.qrItems,
  paginasComQr: stats.pagesWithQr,
  paginasComConteudoAoLadoEsquerdoDoQr: stats.qrBandLeftContent,
  maiorNumeroDeNodesVisiveisEmUmaPagina: stats.maxOverflowFreeNodes,
  maiorNumeroDeLinhasEmUmTexto: stats.maxTextLines,
  menorRespiroAposLinhaDivisoriaPx: Number.isFinite(stats.minRuleGap) ? Math.round(stats.minRuleGap * 100) / 100 : null,
  falhas: failures.length,
};

console.log(JSON.stringify(result, null, 2));

if (failures.length) {
  console.error('FALHAS ENCONTRADAS:');
  failures.slice(0, 80).forEach((failure, index) => console.error(`${index + 1}. ${failure}`));
  process.exit(1);
}
