import { readFileSync } from 'node:fs';
import {
  buildCanvasDocument,
  getCanvasLayoutDiagnostics,
  hydrateCanvasDocumentAssets,
  measureCanvasText,
  resumeToCanvasDocumentSync,
  type CanvasDocument,
  type CanvasNode,
  type CanvasQrGroupNode,
} from '../services/canvaDocument';
import { MODERN_CANVAS_SPEC } from '../services/canvaModernSpec';
import { CANVAS_TEMPLATE_SPECS, type CanvasTemplateName } from '../services/canvaTemplateSpecs';
import { getCanvaQrExportMissingAssetId } from '../services/canvaExportAssetIds';
import { createMissingQrAssetsFixture } from '../services/canvaQrFixtures';
import { normalizeLinkedinUrl, normalizeWhatsappUrl } from '../services/canvaQrContract';
import { canAccessCanvaLab, resolveMainRenderEngine } from '../services/renderEngine';
import { getReadableAccentColor } from '../services/themeContrast';
import type { ResumeData } from '../types';

const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

const appSource = readFileSync('App.tsx', 'utf8');
const renderEngineSource = readFileSync('services/renderEngine.ts', 'utf8');
const canvaPdfDownloadSource = readFileSync('services/canvaPdfDownload.ts', 'utf8');
const profilePageSource = readFileSync('components/ProfilePage.tsx', 'utf8');
const profileModalSource = readFileSync('components/ProfileModal.tsx', 'utf8');
const publicSiteSource = readFileSync('components/PublicResumeSite.tsx', 'utf8');
assert(appSource.includes('const getCurrentRoutePath = (route: string)'), 'App deve centralizar separacao de query string do hash.');
assert(appSource.includes('const currentRoutePath = getCurrentRoutePath(currentRoute)'), 'Router deve separar query string do hash antes de decidir a rota.');
assert(appSource.includes("currentRoutePath === '#/canva-lab'"), 'Canva Lab deve aceitar hash com query string via currentRoutePath.');
assert(!appSource.includes("currentRoute === '#/canva-lab'"), 'Canva Lab nao deve depender de comparacao exata de hash sem query.');
assert(appSource.includes('__velCanvaMainExportForTest'), 'Fluxo principal precisa expor hook de export Canva para validacao.');
assert(appSource.includes('isCanvaMainEngineEnabled'), 'Fluxo principal precisa ter flag runtime do motor Canva principal.');
assert(appSource.includes('const CanvaEnginePreview = React.lazy'), 'Preview principal Canva deve ser carregado sob demanda.');
assert(appSource.includes('resolveMainRenderEngine'), 'App deve usar a resolucao central do motor principal.');
assert(renderEngineSource.includes('CANVA_PRODUCTION_HOSTS'), 'Resolucao do motor deve registrar hosts de producao.');
assert(renderEngineSource.includes("'template-classic'") && renderEngineSource.includes("'template-minimalist'"), 'Resolucao do motor deve aceitar os tres templates.');
assert(canvaPdfDownloadSource.includes('buildCanvasDocument(resume)'), 'Helper de download deve usar o builder generico do Canva Engine.');
assert(resolveMainRenderEngine({ hostname: 'velcurriculo.com.br', isDev: false, template: 'template-modern', routePath: '', isProfileRoute: false }) === 'canva', 'Producao deve resolver Canva Engine.');
assert(resolveMainRenderEngine({ hostname: 'velcurriculo.com.br', isDev: false, routePath: '', isProfileRoute: false }) === 'canva', 'Producao deve resolver Canva Engine mesmo para curriculos antigos sem template salvo.');
assert(resolveMainRenderEngine({ hostname: 'velcurriculo.com.br', isDev: false, template: 'modern' as any, routePath: '', isProfileRoute: false }) === 'canva', 'Producao deve resolver Canva Engine para alias antigo de template modern.');
assert(resolveMainRenderEngine({ hostname: 'velcurriculo.com.br', isDev: false, template: 'modern-card' as any, routePath: '', isProfileRoute: false }) === 'canva', 'Producao deve resolver Canva Engine para valores antigos/corrompidos que o builder normaliza.');
assert(resolveMainRenderEngine({ hostname: 'www.velcurriculo.com.br', isDev: false, template: 'template-classic', routePath: '', isProfileRoute: false }) === 'canva', 'WWW em producao deve resolver Canva Engine.');
assert(resolveMainRenderEngine({ hostname: 'teste.velcurriculo.com.br', isDev: false, template: 'template-minimalist', routePath: '', isProfileRoute: false }) === 'canva', 'Host de teste deve resolver Canva Engine.');
assert(resolveMainRenderEngine({ hostname: 'admin.velcurriculo.com.br', isDev: false, template: 'template-modern', routePath: '', isProfileRoute: false }) === 'legacy', 'Admin deve ficar fora do preview principal Canva.');
assert(resolveMainRenderEngine({ hostname: 'joao.velcurriculo.com.br', isDev: false, template: 'template-modern', routePath: '', isProfileRoute: false }) === 'legacy', 'Sites publicos devem ficar fora do preview principal Canva.');
assert(resolveMainRenderEngine({ hostname: 'velcurriculo.com.br', isDev: false, template: 'template-modern', routePath: '#/canva-lab', isProfileRoute: false, canAccessLab: false }) === 'canva', 'Hash do Canva Lab em producao deve cair na pagina principal ainda com Canva Engine.');
assert(resolveMainRenderEngine({ hostname: 'teste.velcurriculo.com.br', isDev: false, template: 'template-modern', routePath: '#/canva-lab', isProfileRoute: false, canAccessLab: true }) === 'legacy', 'Canva Lab real deve ficar fora do preview principal.');
assert(!canAccessCanvaLab('velcurriculo.com.br', false), 'Canva Lab deve ficar oculto em producao.');
assert(canAccessCanvaLab('teste.velcurriculo.com.br', false), 'Canva Lab deve continuar acessivel no host teste.');
assert(canAccessCanvaLab('localhost', true), 'Canva Lab deve continuar acessivel em dev local.');
assert(!appSource.includes('Sincronizando motor Canva'), 'Fluxo principal Canva deve trocar template com fade, sem mensagem de sincronizacao visivel.');
assert(appSource.includes('isCanvaTemplateTransitioning'), 'Troca de template no Canva principal deve ter estado visual dedicado para fade.');
assert(appSource.includes('showCanvaFillHints') && appSource.includes('currentStep < 7'), 'Preview Canva deve mostrar indicadores de preenchimento antes da etapa final.');
assert(appSource.includes('const showCanvaLabShortcut = hasCanvaLabAccess') && appSource.includes('showCanvaLabShortcut && <TestLabShortcut avoidDevButton={isDevModeActive} />'), 'Atalho Canva Lab deve aparecer somente em teste/dev e desviar do botao dev de baixar PDF.');
assert(appSource.includes('forceCanva?: boolean'), 'Export deve aceitar override explicito para validar o motor Canva pelo botao dev.');
assert(appSource.includes("const isDevToolsAllowed = !currentHostname.startsWith('admin.')"), 'Ferramentas dev devem poder ser ativadas pelo gesto oculto fora do admin.');
assert(appSource.includes('setDevClickCount(previousCount =>') && appSource.includes('nextCount >= 5'), 'Entrada de desenvolvimento deve preservar o gesto de 5 cliques na logo.');
assert(appSource.includes('await tryWorkspaceEntry(devPassword.trim())') && appSource.includes('if(!access)') && appSource.includes('setWorkspaceAccess(access)'), 'Entrada de desenvolvimento deve validar o acesso no servidor antes de abrir o workspace.');
const pdfDownloadSource = appSource.slice(appSource.indexOf('const exportToPdf ='), appSource.indexOf('const exportToDocx ='));
assert(pdfDownloadSource.includes("downloadPaidResume(dataToExport, 'pdf', proof)") && !pdfDownloadSource.includes('downloadCanvaResumePdf('), 'PDF deve passar pela autorizacao do servidor, inclusive nas ferramentas de desenvolvimento.');
assert(appSource.includes('exportToPdf(resumeData, null, null, { forceCanva: true })'), 'Botao dev de baixar PDF deve forcar o motor Canva experimental.');
assert(appSource.includes('handleDevDownloadDocx') && appSource.includes('exportToDocx(resumeData)'), 'Modo dev deve expor download DOCX pelo Canva.');
assert(appSource.includes('handleDevDownloadPng') && appSource.includes('exportToPng(resumeData)'), 'Modo dev deve expor download PNG pelo Canva.');
assert(appSource.includes('devActionLoading ===') && appSource.includes('DevButton label="PNG"'), 'Botoes dev devem ter feedback visual de loading por acao.');
assert(!appSource.includes('exportToPdf(resumeData, null, null, { forceLegacy: true })'), 'Botao dev nao deve forcar motor legado.');
assert(appSource.includes("downloadPaidResume(dataToExport, 'docx', proof)") && appSource.includes("downloadPaidResume(dataToExport, 'png', proof)"), 'Word e PNG do editor devem usar o mesmo renderer autorizado do PDF.');
assert(appSource.includes('!hasCanvaLabAccess') && appSource.includes('delete window.__velCanvaMainExportForTest'), 'Hook de export Canva nao pode ficar exposto na producao.');
assert(profilePageSource.includes('downloadPaidResume(resume.resumeSnapshot, format, { bearer: sessionToken })') && !profilePageSource.includes('renderCleanServerPdf'), 'ProfilePage deve baixar o snapshot pelo renderer autorizado.');
assert(profileModalSource.includes('downloadPaidResume(resume.resumeSnapshot, format, { bearer: sessionToken })') && !profileModalSource.includes('renderCleanServerPdf'), 'ProfileModal deve baixar o snapshot pelo renderer autorizado.');
assert(publicSiteSource.includes("downloadPaidResume(sourceResume, 'pdf', { publicSlug: slug })") && publicSiteSource.includes('presentResume(sourceResume)') && !publicSiteSource.includes('captureLegacyResumePages'), 'Site publico deve baixar o snapshot original pelo renderer autorizado e formatar somente a apresentação.');
const canvaLabSource = readFileSync('components/CanvaLabPage.tsx', 'utf8');
assert(canvaLabSource.includes('function useHashValue()'), 'Canva Lab deve acompanhar mudancas de hash/query enquanto esta montado.');
assert(canvaLabSource.includes('getCanvaLabFixture(hashValue)'), 'Fixture QR deve ser recalculada quando o hash mudar.');
const canvaMainPreviewSource = readFileSync('components/CanvaDocumentPreview.tsx', 'utf8');
assert(canvaMainPreviewSource.includes('listening={false}'), 'Preview principal Canva nao deve expor edicao/interacao.');
assert(canvaMainPreviewSource.includes('transform: `scale(${scale})`'), 'Zoom do preview Canva principal deve ser visual, nao escala do Stage.');
assert(canvaMainPreviewSource.includes('wrap="none"'), 'Preview Canva deve usar quebras pre-calculadas pelo documento, nao auto-wrap do Konva.');
assert(canvaMainPreviewSource.includes('FillHintsOverlay'), 'Indicadores sutis de campos vazios devem existir apenas na camada de preview.');
assert(canvaMainPreviewSource.includes('const showNameHint = !hasHeaderContent && !hasBodyContent'), 'Preview vazio deve mostrar apenas o placeholder de nome quando nao ha dados reais.');
assert(canvaMainPreviewSource.includes('label="Seu nome"'), 'Placeholder vazio do Canva deve ser somente "Seu nome".');
assert(canvaMainPreviewSource.includes('getHeaderContrastColors(themeColor).primary'), 'Placeholder do nome no header deve usar contraste automatico quando a cor do tema for clara.');
assert(!canvaMainPreviewSource.includes("color={isModern ? '#ffffff'"), 'Placeholder do nome nao deve ficar branco fixo no header moderno.');
assert(!canvaMainPreviewSource.includes('Campos ainda vazios:'), 'Preview Canva nao deve mostrar lista de pendencias dentro da folha.');
assert(!canvaMainPreviewSource.includes('Resumo Profissional'), 'Preview Canva nao deve desenhar estrutura fantasma completa de secoes.');
assert(canvaMainPreviewSource.includes("pointerEvents: 'none'"), 'Indicadores de preenchimento nao devem capturar interacao do preview.');
assert(canvaMainPreviewSource.includes("transition: 'opacity 700ms ease'"), 'Indicadores de preenchimento devem sumir com fade na etapa final.');
const canvaEnginePreviewSource = readFileSync('components/CanvaEnginePreview.tsx', 'utf8');
assert(canvaEnginePreviewSource.includes('CanvaDocumentPreview'), 'CanvaEnginePreview deve ser wrapper dedicado do fluxo principal, separado do Lab.');
assert(canvaEnginePreviewSource.includes('showFillHints'), 'Wrapper do fluxo principal deve propagar indicadores de preenchimento.');
const canvaDocumentSource = readFileSync('services/canvaDocument.ts', 'utf8');
const canvaExportSource = readFileSync('services/canvaExport.ts', 'utf8');
assert(!canvaDocumentSource.includes('measureText('), 'Layout do Canva Engine nao deve depender de canvas.measureText, que varia por dispositivo/browser.');
assert(!canvaDocumentSource.includes("createElement('canvas')"), 'Layout do Canva Engine nao deve criar canvas de medicao dependente do browser.');
assert(canvaExportSource.includes("wrap: 'none'"), 'Export Canva deve respeitar as quebras pre-calculadas pelo documento.');
assert(!canvaExportSource.includes('FillHintsOverlay'), 'Export Canva nao pode renderizar indicadores de preenchimento.');

const cloneStructured = <T>(value: T): T => JSON.parse(JSON.stringify(value));

type ResumeOverrides = Partial<Omit<ResumeData, 'personalInfo' | 'style'>> & {
  personalInfo?: Partial<ResumeData['personalInfo']>;
  style?: Partial<ResumeData['style']>;
};

const baseResume = (overrides: ResumeOverrides = {}): ResumeData => {
  const personalInfo: ResumeData['personalInfo'] = {
    name: 'Marcos Mj Santos',
    jobTitle: 'Desenvolvedor Full Stack',
    email: 'marcos@velsites.com.br',
    phone: '(37) 9 8411-6034',
    whatsappPhone: '',
    address: 'Nova Serrana, MG',
    age: '22',
    maritalStatus: 'Casado(a)',
    cnh: 'A+B',
    linkedin: 'linkedin.com/in/marcos',
    profilePicture: '/perfil.png',
    ...overrides.personalInfo,
  };
  const style: ResumeData['style'] = {
    template: 'template-modern',
    color: '#002e9e',
    showQRCode: true,
    showLinkedinQr: true,
    ...overrides.style,
  };
  return {
  summary: 'Desenvolvedor Full Stack com foco em produtos digitais, interfaces claras e sistemas escalaveis.',
  experiences: Array.from({ length: 3 }).map((_, index) => ({
    id: `exp-${index}`,
    jobTitle: `Desenvolvedor ${index + 1}`,
    company: 'Vel Sites',
    location: 'Minas Gerais',
    startDate: 'Jan 2020',
    endDate: 'Atual',
    description: 'Atuacao em desenvolvimento de interfaces, integracoes, arquitetura de produto e melhoria continua de experiencia do usuario.',
  })),
  education: [{ id: 'edu-1', degree: 'Analise e Desenvolvimento de Sistemas', institution: 'Faculdade Tecnologica', startDate: '2020', endDate: '2024' }],
  courses: Array.from({ length: 8 }).map((_, index) => ({
    id: `course-${index}`,
    name: index === 1 ? 'Curso com titulo muito longo que precisa quebrar ao lado do QR sem invadir a area protegida' : `Curso complementar ${index + 1}`,
    institution: 'Instituicao de teste',
    completionDate: '2024',
  })),
  languages: [{ id: 'lang-1', language: 'Ingles', proficiency: 'Intermediário' }],
  skills: ['React', 'TypeScript', 'Serverless', 'UX'],
  ...overrides,
  personalInfo,
  style,
  };
};

const appDemoResume = (): ResumeData => {
  const marker = 'export const DEMO_DATA: ResumeData = ';
  const start = appSource.indexOf(marker);
  assert(start >= 0, 'App precisa expor DEMO_DATA para validacao de densidade do preview principal.');
  const afterMarker = appSource.slice(start + marker.length);
  const end = afterMarker.indexOf('const INITIAL_DATA');
  assert(end >= 0, 'Nao foi possivel localizar o fim de DEMO_DATA no App.');
  const demoSource = afterMarker.slice(0, end).trim().replace(/;$/, '');
  return Function(`return (${demoSource})`)() as ResumeData;
};

const qrNodeFrom = (documentModel: CanvasDocument) => (
  documentModel.pages[0].nodes.find((node): node is CanvasQrGroupNode => node.type === 'qrGroup')
);

const nodeOverlaps = (node: CanvasNode, zone: { left: number; top: number; right: number; bottom: number }) => {
  const nodeRight = node.x + node.width;
  const nodeBottom = node.y + Math.max(node.height, node.type === 'line' ? node.strokeWidth : 1);
  return node.x < zone.right && nodeRight > zone.left && node.y < zone.bottom && nodeBottom > zone.top;
};

const assertNoQrCollision = (documentModel: CanvasDocument) => {
  const qrNode = qrNodeFrom(documentModel);
  if (!qrNode) return;
  const collidingNode = documentModel.pages[0].nodes.find(node => {
    if (node.id === qrNode.id || node.visible === false) return false;
    return nodeOverlaps(node, qrNode.metrics.safeZone);
  });
  assert(!collidingNode, `Nenhum node deve colidir com a safe zone do QR: ${collidingNode?.id || ''}`);
};

const assertContentBesideQr = (documentModel: CanvasDocument) => {
  const qrNode = qrNodeFrom(documentModel);
  if (!qrNode) throw new Error('Cenario precisa ter QR.');
  const beside = documentModel.pages[0].nodes.find(node => {
    if (node.id === qrNode.id || node.type === 'rect') return false;
    const nodeBottom = node.y + Math.max(node.height, node.type === 'line' ? node.strokeWidth : 1);
    const overlapsY = node.y < qrNode.metrics.safeZone.bottom && nodeBottom > qrNode.metrics.safeZone.top;
    return overlapsY && node.x < qrNode.metrics.safeZone.left && node.x + node.width <= qrNode.metrics.safeZone.left;
  });
  assert(beside, 'Conteudo deve ocupar a coluna livre ao lado esquerdo do QR.');
};

const assertSeparatorsStopBeforeQr = (documentModel: CanvasDocument) => {
  const qrNode = qrNodeFrom(documentModel);
  if (!qrNode) return;
  for (const node of documentModel.pages[0].nodes) {
    if (node.type !== 'line') continue;
    const nodeBottom = node.y + Math.max(node.height, node.strokeWidth);
    const overlapsY = node.y < qrNode.metrics.safeZone.bottom && nodeBottom > qrNode.metrics.safeZone.top;
    if (!overlapsY) continue;
    assert(node.x + node.width <= qrNode.metrics.safeZone.left, `Separador nao deve atravessar safe zone do QR: ${node.id}`);
  }
};

const assertNoOrphanSectionTitle = (documentModel: CanvasDocument) => {
  const contentPrefixes: Record<string, string[]> = {
    summary: ['summary-text'],
    experience: ['exp-title-', 'exp-desc-'],
    education: ['edu-title-'],
    courses: ['course-title-'],
    languages: ['languages-text'],
    skills: ['skills-pill-text-', 'skills-text'],
  };
  for (const page of documentModel.pages) {
    for (const [section, prefixes] of Object.entries(contentPrefixes)) {
      const hasTitle = page.nodes.some(node => node.id === `${section}-title`);
      if (!hasTitle) continue;
      const hasContent = page.nodes.some(node => prefixes.some(prefix => node.id.startsWith(prefix)));
      assert(hasContent, `Titulo de secao nao pode ficar orfao: ${section}`);
    }
  }
};

const sectionTitleIds = new Set(['summary-title', 'experience-title', 'education-title', 'courses-title', 'languages-title', 'skills-title']);

const horizontalOverlap = (a: CanvasNode, b: CanvasNode) => (
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
);

const assertSectionTitlesHaveBreathingRoom = (documentModel: CanvasDocument, name: string) => {
  for (const page of documentModel.pages) {
    const textNodes = page.nodes.filter((node): node is Extract<CanvasNode, { type: 'text' }> => node.type === 'text' && node.visible !== false);
    for (const title of textNodes.filter(node => sectionTitleIds.has(node.id))) {
      const previous = textNodes
        .filter(node => node.y < title.y && horizontalOverlap(node, title) > 8)
        .sort((a, b) => (b.y + b.height) - (a.y + a.height))[0];
      if (!previous) continue;
      const gap = title.y - (previous.y + previous.height);
      assert(gap >= 7.5, `${name}: titulo de secao ${title.id} colide/cola no texto anterior ${previous.id} (gap ${gap.toFixed(1)}px).`);
    }
  }
};

const assertSectionRulesHaveContentGap = (documentModel: CanvasDocument, minGap: number, name: string) => {
  for (const page of documentModel.pages) {
    const textNodes = page.nodes.filter((node): node is Extract<CanvasNode, { type: 'text' }> => node.type === 'text' && node.visible !== false);
    for (const rule of page.nodes.filter(node => node.type === 'line' && node.id !== 'header-rule' && node.id.endsWith('-rule'))) {
      const nextText = textNodes
        .filter(node => node.y >= rule.y - 0.1 && horizontalOverlap(node, rule) > 8)
        .sort((a, b) => a.y - b.y)[0];
      if (!nextText) continue;
      const gap = nextText.y - rule.y;
      assert(gap >= minGap, `${name}: divisor ${rule.id} precisa ter respiro antes de ${nextText.id} (${gap.toFixed(1)}px/${minGap}px).`);
    }
  }
};

const assertContinuationSectionRulesHaveMaxContentGap = (documentModel: CanvasDocument, maxGap: number, name: string) => {
  for (const page of documentModel.pages.slice(1)) {
    const textNodes = page.nodes.filter((node): node is Extract<CanvasNode, { type: 'text' }> => node.type === 'text' && node.visible !== false);
    for (const rule of page.nodes.filter(node => node.type === 'line' && node.id !== 'header-rule' && node.id.endsWith('-rule'))) {
      const nextText = textNodes
        .filter(node => node.y >= rule.y - 0.1 && horizontalOverlap(node, rule) > 8)
        .sort((a, b) => a.y - b.y)[0];
      if (!nextText) continue;
      const gap = nextText.y - rule.y;
      assert(gap <= maxGap, `${name}: divisor ${rule.id} em pagina de continuacao ficou longe demais de ${nextText.id} (${gap.toFixed(1)}px/${maxGap}px).`);
    }
  }
};

const assertFirstPageCourseDensity = (documentModel: CanvasDocument, minCount: number, name: string) => {
  const courseTitleCount = documentModel.pages[0].nodes.filter(node => node.id.startsWith('course-title-')).length;
  assert(courseTitleCount >= minCount, `${name}: primeira pagina deve manter densidade minima de cursos (${courseTitleCount}/${minCount}).`);
};

const assertDatesStayOnOneLine = (documentModel: CanvasDocument, name: string) => {
  const dateNodes = documentModel.pages
    .flatMap(page => deepNodes(page.nodes))
    .filter((node): node is Extract<CanvasNode, { type: 'text' }> => node.type === 'text' && /-date-\d+/.test(node.id));
  for (const node of dateNodes) {
    assert(!node.text.includes('\n'), `${name}: data ${node.id} nao pode quebrar linha (${JSON.stringify(node.text)}).`);
    assert(node.preserveLineBreaks === true, `${name}: data ${node.id} precisa preservar linha unica.`);
  }
};

const assertModernSkillPillsAreCompact = (documentModel: CanvasDocument, name: string) => {
  if (documentModel.theme.template !== 'template-modern') return;
  const nodes = documentModel.pages.flatMap(page => deepNodes(page.nodes));
  const backgrounds = nodes.filter(node => node.type === 'rect' && node.id.startsWith('skills-pill-bg-'));
  const texts = nodes.filter((node): node is Extract<CanvasNode, { type: 'text' }> => node.type === 'text' && node.id.startsWith('skills-pill-text-'));
  for (const text of texts) {
    if (text.layout.lines.length > 1) continue;
    const index = /^skills-pill-text-(\d+)/.exec(text.id)?.[1];
    const background = backgrounds.find(node => node.id === `skills-pill-bg-${index}`);
    if (!background) continue;
    const measured = Math.ceil(measureCanvasText(text.rawText, text.fontSize, text.fontWeight, text.fontFamily, text.letterSpacing || 0));
    const extraWidth = background.width - measured;
    assert(extraWidth <= 34, `${name}: pilula ${text.id} larga demais (${extraWidth.toFixed(1)}px de folga).`);
    assert(text.y === background.y && text.height === background.height, `${name}: texto da pilula ${text.id} precisa ocupar a altura total para centralizacao vertical.`);
  }
};

const assertFirstPageBottomBreathingRoom = (documentModel: CanvasDocument, minGap: number, name: string) => {
  const firstPage = documentModel.pages[0];
  const contentNodes = firstPage.nodes.filter(node => (
    node.visible !== false
    && node.id !== 'qr-card'
    && node.id !== 'header-bg'
    && node.id !== 'header-rule'
    && !node.id.startsWith('profile-')
    && !node.id.startsWith('contact-')
  ));
  const bottom = Math.max(...contentNodes.map(node => node.y + Math.max(node.height, node.type === 'line' ? node.strokeWidth : 0)));
  const gap = 1123 - bottom;
  assert(gap >= minGap, `${name}: primeira pagina precisa manter respiro inferior (${gap.toFixed(1)}px/${minGap}px).`);
};

const normalizeText = (value: string) => value.replace(/\s+/g, ' ').trim();

const assertNoOverflow = (documentModel: CanvasDocument, name: string) => {
  const overflowNodeIds = documentModel.pages.flatMap(page => page.diagnostics.overflowNodeIds);
  assert(overflowNodeIds.length === 0, `${name}: nao deve ter overflow (${overflowNodeIds.join(', ')}).`);
};

const assertContinuationPagesDoNotRepeatHeader = (documentModel: CanvasDocument, name: string) => {
  for (const page of documentModel.pages.slice(1)) {
    const repeatedHeader = page.nodes.find(node => (
      node.id === 'header-bg'
      || node.id === 'profile-image'
      || node.id === 'profile-placeholder'
      || node.id === 'qr-card'
      || node.id.startsWith('contact-')
    ));
    assert(!repeatedHeader, `${name}: paginas de continuacao nao devem repetir header/QR (${repeatedHeader?.id || ''}).`);
  }
};

const assertTextPreserved = (documentModel: CanvasDocument, prefix: string, expected: string, name: string) => {
  const actual = documentModel.pages
    .flatMap(page => page.nodes)
    .filter(node => node.type === 'text' && node.id.startsWith(prefix))
    .map(node => node.type === 'text' ? node.rawText : '')
    .join(' ');
  assert(normalizeText(actual) === normalizeText(expected), `${name}: texto precisa ser preservado para ${prefix}.`);
};

const assertNodeIsBelow = (documentModel: CanvasDocument, topId: string, bottomId: string, gap: number, name: string) => {
  const nodes = documentModel.pages.flatMap(page => page.nodes);
  const top = nodes.find(node => node.id === topId);
  const bottom = nodes.find(node => node.id === bottomId);
  assert(top && bottom, `${name}: nodes esperados nao encontrados (${topId}, ${bottomId}).`);
  if (!top || !bottom) return;
  assert(bottom.y >= top.y + top.height + gap, `${name}: ${bottomId} deve ficar abaixo de ${topId}.`);
};

const deepNodes = (nodes: CanvasNode[]): CanvasNode[] => (
  nodes.flatMap(node => node.type === 'group' ? [node, ...deepNodes(node.children)] : [node])
);

const assertContactTextHasRenderBuffer = (documentModel: CanvasDocument, template: string) => {
  const contactGroups = documentModel.pages[0].nodes.filter(node => node.type === 'group' && node.id.startsWith('contact-'));
  for (const group of contactGroups) {
    if (group.type !== 'group') continue;
    const text = group.children.find(child => child.type === 'text');
    if (!text || text.type !== 'text') continue;
    for (const line of text.text.split('\n')) {
      const measured = Math.ceil(measureCanvasText(line, text.fontSize, text.fontWeight, text.fontFamily, text.letterSpacing || 0));
      assert(text.width >= measured + 8, `${template}: contato "${line}" precisa ter folga para nao cortar caracteres finais.`);
    }
  }
};

const assertMeasuredInlineTextHasRenderBuffer = (documentModel: CanvasDocument, template: string) => {
  const textNodes = documentModel.pages.flatMap(page => deepNodes(page.nodes)).filter(node => node.type === 'text');
  for (const node of textNodes) {
    if (node.type !== 'text') continue;
    const isLanguage = node.id.startsWith('languages-text-');
    const isSkillPill = node.id.startsWith('skills-pill-text-');
    const isInlineSkills = node.id === 'skills-text';
    if (!isLanguage && !isSkillPill && !isInlineSkills) continue;
    const minBuffer = isSkillPill ? 6 : isInlineSkills ? 20 : node.id.endsWith('-label') ? 8 : 18;
    for (const line of node.text.split('\n')) {
      if (!line.trim()) continue;
      const measured = Math.ceil(measureCanvasText(line, node.fontSize, node.fontWeight, node.fontFamily, node.letterSpacing || 0));
      assert(node.width >= measured + minBuffer, `${template}: "${line}" precisa ter folga de render para nao cortar.`);
    }
  }
};

const assertNoTextLineOverflow = (documentModel: CanvasDocument, name: string) => {
  const requiredBufferFor = (node: Extract<CanvasNode, { type: 'text' }>) => {
    if (node.id.startsWith('contact-')) return 8;
    if (node.id.startsWith('skills-pill-text-')) return 6;
    if (node.id.startsWith('skills-text')) return 16;
    if (node.id.startsWith('languages-text-')) return node.id.endsWith('-label') ? 8 : 6;
    if (node.align === 'right' || node.id.includes('-date-')) return 6;
    if (node.align === 'justify') return 4;
    return 8;
  };

  for (const page of documentModel.pages) {
    for (const node of deepNodes(page.nodes)) {
      if (node.type !== 'text') continue;
      const requiredBuffer = requiredBufferFor(node);
      for (const line of node.text.split('\n')) {
        if (!line.trim()) continue;
        const measured = measureCanvasText(line, node.fontSize, node.fontWeight, node.fontFamily, node.letterSpacing || 0);
        assert(measured + requiredBuffer <= node.width + 0.5, `${name}: linha sem folga de render em ${node.id}: "${line}" (${Math.round(measured + requiredBuffer)}>${Math.round(node.width)})`);
      }
    }
  }
};

const assertNoDeepBoundsOverflow = (documentModel: CanvasDocument, name: string) => {
  const walk = (nodes: CanvasNode[], pageWidth: number, pageHeight: number, offsetX = 0, offsetY = 0) => {
    for (const node of nodes) {
      if (node.visible === false) continue;
      const x = offsetX + node.x;
      const y = offsetY + node.y;
      assert(x >= -1 && y >= -1 && x + node.width <= pageWidth + 1 && y + node.height <= pageHeight + 1, `${name}: node fora da pagina (${node.id}).`);
      if (node.type === 'group') walk(node.children, pageWidth, pageHeight, x, y);
    }
  };
  for (const page of documentModel.pages) walk(page.nodes, page.width, page.height);
};

const assertGridContactTextStaysInsideColumn = (documentModel: CanvasDocument, template: CanvasTemplateName) => {
  if (CANVAS_TEMPLATE_SPECS[template].contact.layout !== 'grid') return;
  const contactGroups = documentModel.pages[0].nodes.filter((node): node is Extract<CanvasNode, { type: 'group' }> => node.type === 'group' && node.id.startsWith('contact-'));
  for (const group of contactGroups) {
    const text = group.children.find(child => child.type === 'text');
    if (!text || text.type !== 'text') continue;
    assert(text.x + text.width <= group.width + 1, `${template}: contato ${group.id} nao pode atravessar a coluna vizinha.`);
  }
};

/**
 * Altura do cartao de QR, cravada de proposito e NAO derivada do spec: derivar faria a
 * assercao concordar consigo mesma. Ela existe para acusar mudanca nao intencional de
 * tamanho — e foi o que fez quando o qrSize subiu de 65 para 72 (109 -> 116).
 */
const QR_CARD_ALTURA = 116;

const assertQrContract = async (name: string, resume: ResumeData, expectedCount: number, expectedWidth: number) => {
  const documentModel = resumeToCanvasDocumentSync(resume);
  const hydrated = await hydrateCanvasDocumentAssets(documentModel);
  const qrNode = qrNodeFrom(hydrated);
  if (expectedCount === 0) {
    assert(!qrNode, `${name}: QR nao deveria existir.`);
    return;
  }
  if (!qrNode) throw new Error(`${name}: QR deveria existir.`);
  assert(qrNode.items.length === expectedCount, `${name}: quantidade de QR incorreta.`);
  assert(qrNode.width === expectedWidth && qrNode.height === QR_CARD_ALTURA, `${name}: card QR com proporcao incorreta.`);
  assert(qrNode.metrics.cardWidth === expectedWidth && qrNode.metrics.cardHeight === QR_CARD_ALTURA, `${name}: metricas do node devem refletir o card.`);
  assert(qrNode.metrics.safePaddingX === 18 && qrNode.metrics.safePaddingY === 14, `${name}: safe padding deve manter margem horizontal extra sem alterar o respiro vertical.`);
  assert(qrNode.items.every(item => item.qrDataUrl?.startsWith('data:image/')), `${name}: QRs precisam ser hidratados como data URL.`);
  assertNoQrCollision(hydrated);
};

assert(normalizeLinkedinUrl('linkedin.com/in/teste') === 'https://linkedin.com/in/teste', 'LinkedIn sem protocolo deve ser normalizado.');
assert(normalizeLinkedinUrl('https://linkedin.com/in/teste') === 'https://linkedin.com/in/teste', 'LinkedIn com protocolo deve ser preservado.');
// A mensagem pre-preenchida saiu da URL de proposito: ela levava o QR a 0,382 mm/modulo,
// abaixo do que a camera de um celular le. Ver `shared/qrContract.ts`.
assert(normalizeWhatsappUrl('(37) 9 8411-6034') === 'https://wa.me/5537984116034', 'WhatsApp deve gerar a URL enxuta, sem ?text=.');
assert(!normalizeWhatsappUrl('(37) 9 8411-6034').includes('text='), 'A URL do WhatsApp nao pode carregar mensagem: infla o QR.');
assert(normalizeWhatsappUrl('123') === '', 'Telefone invalido nao deve gerar QR.');

await assertQrContract('dois QR', baseResume(), 2, 179);
await assertQrContract('whatsapp only', baseResume({ personalInfo: { linkedin: '' } }), 1, 92);
await assertQrContract('linkedin only', baseResume({ style: { showQRCode: false } }), 1, 92);
await assertQrContract('sem QR', baseResume({ personalInfo: { phone: '', whatsappPhone: '', linkedin: '' } }), 0, 0);
await assertQrContract('telefone invalido com linkedin', baseResume({ personalInfo: { phone: '123' } }), 1, 92);
await assertQrContract('whatsappPhone prioritario', baseResume({ personalInfo: { whatsappPhone: '(31) 98888-7777' } }), 2, 179);

const documentModel = resumeToCanvasDocumentSync(baseResume());
assert(documentModel.version === 2, 'CanvasDocument precisa estar na versao 2.');
assert(documentModel.pages.every(page => page.width === 794 && page.height === 1123), 'Todas as paginas precisam ser A4 96DPI.');
assert(documentModel.pages[0].nodes.some(node => node.type === 'text' && node.id === 'summary-text'), 'Resumo precisa virar node de texto.');
const hasMojibakeMarker = (value: string) => {
  const chars = [...value];
  return chars.some((char, index) => {
    const code = char.charCodeAt(0);
    const nextCode = chars[index + 1]?.charCodeAt(0) || 0;
    return code === 194 || (code === 195 && nextCode >= 128 && nextCode <= 191);
  });
};
const mojibakeNode = documentModel.pages.flatMap(page => page.nodes).find(node => node.type === 'text' && hasMojibakeMarker(node.text));
assert(!mojibakeNode, `Texto do Canva Engine nao pode sair com mojibake (${mojibakeNode?.id}).`);
assertNoTextLineOverflow(documentModel, 'demo');
assertNoDeepBoundsOverflow(documentModel, 'demo');
assertContentBesideQr(documentModel);
assertSeparatorsStopBeforeQr(documentModel);
assertNoOrphanSectionTitle(documentModel);
assertSectionTitlesHaveBreathingRoom(documentModel, 'demo');
assertSectionRulesHaveContentGap(documentModel, 12, 'demo');
assertContinuationSectionRulesHaveMaxContentGap(documentModel, 18, 'demo');
assertFirstPageBottomBreathingRoom(documentModel, 50, 'demo');
assertFirstPageCourseDensity(documentModel, 2, 'demo');
assertDatesStayOnOneLine(documentModel, 'demo');
assertModernSkillPillsAreCompact(documentModel, 'demo');

for (const template of ['template-modern', 'template-classic', 'template-minimalist'] as const) {
  const templateDocument = buildCanvasDocument(baseResume({ style: { template } }));
  assert(templateDocument.theme.template === template, `CanvasDocument precisa preservar o template selecionado: ${template}.`);
  assert(templateDocument.pages.length >= 1, `CanvasDocument precisa renderizar ao menos uma pagina: ${template}.`);
  if (template === 'template-classic') {
    assert(!templateDocument.pages[0].nodes.some(node => node.id === 'header-rule'), 'Template classico nao deve renderizar linha divisoria entre cabecalho e primeira secao.');
  }
  if (template === 'template-minimalist') {
    const minimalistRule = templateDocument.pages[0].nodes.find(node => node.id === 'header-rule');
    const minimalistSummary = templateDocument.pages[0].nodes.find(node => node.id === 'summary-title');
    const contactBottom = Math.max(0, ...templateDocument.pages[0].nodes
      .filter(node => node.id.startsWith('contact-'))
      .map(node => node.y + node.height));
    assert(minimalistRule && minimalistRule.y >= contactBottom + 19, 'Linha do header minimalista deve respeitar o respiro visual do legado.');
    assert(minimalistSummary?.y === CANVAS_TEMPLATE_SPECS[template].body.startY, 'Ajuste visual da linha minimalista nao deve empurrar o corpo.');
  }
  assertNoOverflow(templateDocument, template);
  assertNoTextLineOverflow(templateDocument, template);
  assertNoDeepBoundsOverflow(templateDocument, template);
  assertNoQrCollision(templateDocument);
  assertNoOrphanSectionTitle(templateDocument);
  assertContentBesideQr(templateDocument);
  assertContactTextHasRenderBuffer(templateDocument, template);
  assertMeasuredInlineTextHasRenderBuffer(templateDocument, template);
  assertSectionRulesHaveContentGap(templateDocument, 12, template);
  assertContinuationSectionRulesHaveMaxContentGap(templateDocument, 18, template);
  assertFirstPageBottomBreathingRoom(templateDocument, 50, template);
  assertDatesStayOnOneLine(templateDocument, template);
  assertModernSkillPillsAreCompact(templateDocument, template);
}

for (const template of ['template-modern', 'template-classic'] as const) {
  const lightThemeDocument = buildCanvasDocument(baseResume({ style: { template, color: '#F1EFA8' } }));
  const readableAccent = getReadableAccentColor('#F1EFA8');
  const titleNodes = lightThemeDocument.pages
    .flatMap(page => deepNodes(page.nodes))
    .filter((node): node is Extract<CanvasNode, { type: 'text' }> => node.type === 'text' && sectionTitleIds.has(node.id));
  assert(readableAccent === '#111827', `${template}: tema claro precisa gerar accent legivel escuro.`);
  assert(titleNodes.length > 0, `${template}: precisa renderizar titulos de secao para validar contraste.`);
  assert(titleNodes.every(node => node.fill === readableAccent), `${template}: titulos de secao devem ficar escuros quando a cor do tema for clara.`);
}

for (const template of ['template-classic', 'template-minimalist'] as const) {
  const longHeaderDocument = buildCanvasDocument(baseResume({
    personalInfo: {
      address: 'Nova Serrana, Romeu Duarte, bairro residencial com complemento longo',
      email: 'marcos.profissional.com.email.longo@velsites.com.br',
    },
    skills: [
      'Comunicação Efetiva',
      'Atendimento Ao Cliente',
      'Gestão De Tempo',
      'Proatividade',
      'Organização',
      'Liderança',
      'Pacote Office',
      'Excel Avançado',
    ],
    style: { template },
  }));
  const skillsText = longHeaderDocument.pages.flatMap(page => deepNodes(page.nodes)).find(node => node.id === 'skills-text');
  assert(skillsText?.type === 'text', `${template}: skills inline precisam renderizar como texto.`);
  if (skillsText?.type === 'text') {
    assert(skillsText.text.includes('  •  '), `${template}: skills inline precisam ter respiro visual entre itens.`);
    assert(!skillsText.text.includes('Pacot\n'), `${template}: palavra de skill nao deve ser cortada no wrap.`);
  }
  assertContactTextHasRenderBuffer(longHeaderDocument, `${template}-header-longo`);
  assertMeasuredInlineTextHasRenderBuffer(longHeaderDocument, `${template}-skills-longo`);
  assertNoTextLineOverflow(longHeaderDocument, `${template}-header-skills-longo`);
  assertNoDeepBoundsOverflow(longHeaderDocument, `${template}-header-skills-longo`);
}

for (const template of ['template-modern', 'template-classic', 'template-minimalist'] as const) {
  const longHeaderDocument = buildCanvasDocument(baseResume({
    style: { template },
    personalInfo: {
      email: 'marcos.super.long.email.profissional@velsites.com.br',
      address: 'Nova Serrana, Romeu Duarte, Avenida Principal 1234, Centro, Minas Gerais',
      maritalStatus: 'Casado(a) em uniao estavel',
      cnh: 'A+B+D',
    },
  }));
  assertNoOverflow(longHeaderDocument, `${template} contatos longos`);
  assertNoTextLineOverflow(longHeaderDocument, `${template} contatos longos`);
  assertNoDeepBoundsOverflow(longHeaderDocument, `${template} contatos longos`);
  assertGridContactTextStaysInsideColumn(longHeaderDocument, template);
  assertNoQrCollision(longHeaderDocument);
}

const appDemoDocument = resumeToCanvasDocumentSync(appDemoResume());
assertNoOverflow(appDemoDocument, 'demo real do app');
assertNoTextLineOverflow(appDemoDocument, 'demo real do app');
assertNoDeepBoundsOverflow(appDemoDocument, 'demo real do app');
assertNoQrCollision(appDemoDocument);
assertNoOrphanSectionTitle(appDemoDocument);
assertSectionTitlesHaveBreathingRoom(appDemoDocument, 'demo real do app');
assertSectionRulesHaveContentGap(appDemoDocument, 12, 'demo real do app');
assertContinuationSectionRulesHaveMaxContentGap(appDemoDocument, 18, 'demo real do app');
assertFirstPageBottomBreathingRoom(appDemoDocument, 50, 'demo real do app');
assertFirstPageCourseDensity(appDemoDocument, 2, 'demo real do app');
assertDatesStayOnOneLine(appDemoDocument, 'demo real do app');
assertMeasuredInlineTextHasRenderBuffer(appDemoDocument, appDemoDocument.theme.template);
assertModernSkillPillsAreCompact(appDemoDocument, 'demo real do app');

const firstPageNodes = documentModel.pages[0].nodes;
const contactGroups = firstPageNodes.filter(node => node.type === 'group' && node.id.startsWith('contact-'));
assert(contactGroups.length >= 6, 'Contatos precisam ser renderizados como grupos visuais.');
assert(contactGroups.every(node => node.type === 'group' && node.children.some(child => child.type === 'icon') && node.children.some(child => child.type === 'text')), 'Cada contato precisa conter icone e texto.');

const profileNode = firstPageNodes.find(node => node.id === 'profile-image');
assert(profileNode?.type === 'image', 'Foto precisa ser renderizada como node de imagem.');
if (profileNode?.type === 'image') {
  assert(profileNode.width === MODERN_CANVAS_SPEC.photo.size && profileNode.height === MODERN_CANVAS_SPEC.photo.size, 'Foto precisa usar tamanho fixo da spec modern.');
  assert(profileNode.cornerRadius === MODERN_CANVAS_SPEC.photo.size / 2, 'Foto precisa manter crop circular.');
}

const skillPillBackgrounds = documentModel.pages.flatMap(page => page.nodes).filter(node => node.id.startsWith('skills-pill-bg-'));
const skillPillTexts = documentModel.pages.flatMap(page => page.nodes).filter(node => node.id.startsWith('skills-pill-text-'));
assert(skillPillBackgrounds.length === baseResume().skills.length, 'Habilidades do modern devem renderizar como pilulas visuais.');
assert(skillPillTexts.length === baseResume().skills.length, 'Cada pilula de habilidade precisa ter texto proprio.');
skillPillTexts.forEach(textNode => {
  const index = /^skills-pill-text-(\d+)/.exec(textNode.id)?.[1];
  const background = skillPillBackgrounds.find(node => node.id === `skills-pill-bg-${index}`);
  assert(background, `Pilula de habilidade ${index} precisa ter fundo correspondente.`);
  assert(textNode.type === 'text' && textNode.align === 'center' && textNode.verticalAlign === 'middle', `Texto da pilula ${index} precisa ficar centralizado.`);
  if (background && textNode.type === 'text') {
    assert(textNode.x === background.x && textNode.y === background.y, `Texto da pilula ${index} deve ocupar a mesma origem do fundo.`);
    assert(textNode.width === background.width && textNode.height === background.height, `Texto da pilula ${index} deve ocupar a caixa inteira do fundo.`);
  }
});

const longSummary = Array.from({ length: 140 }, (_, index) => `${index===0?'Linha':'linha'} ${index + 1} com conteudo suficiente para testar split deterministico`).join(' ');
const longDocument = resumeToCanvasDocumentSync(baseResume({
  summary: longSummary,
  experiences: [],
  education: [],
  courses: [],
  languages: [],
  skills: [],
}));
assert(longDocument.pages.length > 1, 'Resumo grande deve gerar mais de uma pagina.');
assert(longDocument.pages.some(page => page.nodes.some(node => node.id.includes('-cont-'))), 'Bloco textual grande precisa gerar continuacao.');
assertNoOverflow(longDocument, 'resumo longo');
assertNoTextLineOverflow(longDocument, 'resumo longo');
assertNoDeepBoundsOverflow(longDocument, 'resumo longo');
assertNoOrphanSectionTitle(longDocument);
assertSectionTitlesHaveBreathingRoom(longDocument, 'resumo longo');
assertSectionRulesHaveContentGap(longDocument, 12, 'resumo longo');
assertContinuationSectionRulesHaveMaxContentGap(longDocument, 18, 'resumo longo');
assertContinuationPagesDoNotRepeatHeader(longDocument, 'resumo longo');
assertTextPreserved(longDocument, 'summary-text', longSummary, 'resumo longo');

const longExperienceDescription = Array.from({ length: 110 }, (_, index) => `${index===0?'Experiencia':'experiencia'} ${index + 1} descreve entrega tecnica com produto e usuario`).join(' ');
const longExperienceDocument = resumeToCanvasDocumentSync(baseResume({
  summary: '',
  experiences: [{
    id: 'exp-long',
    jobTitle: 'Desenvolvedor Full Stack Senior',
    company: 'Vel Sites',
    location: 'Minas Gerais',
    startDate: 'Jan 2020',
    endDate: 'Atual',
    description: longExperienceDescription,
  }],
  education: [],
  courses: [],
  languages: [],
  skills: [],
}));
assert(longExperienceDocument.pages.length > 1, 'Experiencia longa deve paginar.');
assertNoOverflow(longExperienceDocument, 'experiencia longa');
assertNoTextLineOverflow(longExperienceDocument, 'experiencia longa');
assertNoDeepBoundsOverflow(longExperienceDocument, 'experiencia longa');
assertNoOrphanSectionTitle(longExperienceDocument);
assertSectionTitlesHaveBreathingRoom(longExperienceDocument, 'experiencia longa');
assertSectionRulesHaveContentGap(longExperienceDocument, 12, 'experiencia longa');
assertContinuationSectionRulesHaveMaxContentGap(longExperienceDocument, 18, 'experiencia longa');
assertContinuationPagesDoNotRepeatHeader(longExperienceDocument, 'experiencia longa');
assertTextPreserved(longExperienceDocument, 'exp-desc-0', longExperienceDescription, 'experiencia longa');

const longCoursesDocument = resumeToCanvasDocumentSync(baseResume({
  summary: '',
  experiences: [],
  education: [],
  courses: Array.from({ length: 14 }, (_, index) => ({
    id: `long-course-${index}`,
    name: `Curso complementar ${index + 1} com titulo extenso para testar coluna esquerda do QR e quebra de linha segura`,
    institution: `Instituicao ${index + 1}`,
    completionDate: `${2024 - (index % 4)}`,
  })),
  languages: [],
  skills: [],
}));
assertNoOverflow(longCoursesDocument, 'cursos longos');
assertNoTextLineOverflow(longCoursesDocument, 'cursos longos');
assertNoDeepBoundsOverflow(longCoursesDocument, 'cursos longos');
assertNoQrCollision(longCoursesDocument);
assertContentBesideQr(longCoursesDocument);
assertSeparatorsStopBeforeQr(longCoursesDocument);
assertNoOrphanSectionTitle(longCoursesDocument);
assertSectionTitlesHaveBreathingRoom(longCoursesDocument, 'cursos longos');
assertSectionRulesHaveContentGap(longCoursesDocument, 12, 'cursos longos');
assertContinuationSectionRulesHaveMaxContentGap(longCoursesDocument, 18, 'cursos longos');
assertNodeIsBelow(longCoursesDocument, 'course-title-0', 'course-school-0', 4, 'curso longo');

for (const template of ['template-modern', 'template-classic', 'template-minimalist'] as const) {
  const unbreakableDocument = resumeToCanvasDocumentSync(baseResume({
    style: { template },
    summary: '',
    experiences: [],
    education: [],
    courses: [{
      id: 'course-unbreakable',
      name: 'CursoComUmaPalavraExtremamenteLongaSemEspacosParaTestarCorteNoCanvasEExportacaoPDF',
      institution: 'Instituicao',
      completionDate: '2026',
    }],
    languages: [{ id: 'lang-unbreakable', language: 'AlemãoSuperLongoSemEspaco', proficiency: 'Avançado' }],
    skills: ['CompetenciaTecnicaExtremamenteLongaSemEspacosQuePodeCortarNoCanvas'],
  }));
  assertNoOverflow(unbreakableDocument, `${template} palavras longas`);
  assertNoTextLineOverflow(unbreakableDocument, `${template} palavras longas`);
  assertNoDeepBoundsOverflow(unbreakableDocument, `${template} palavras longas`);
  assertNoQrCollision(unbreakableDocument);
  assertNoOrphanSectionTitle(unbreakableDocument);
}

const tallFirstCourseDocument = resumeToCanvasDocumentSync(baseResume({
  summary: Array.from({ length: 45 }, (_, index) => `prefacio ${index + 1} para empurrar cursos ao rodape`).join(' '),
  experiences: [],
  education: [],
  courses: [{
    id: 'tall-course-1',
    name: 'Primeiro curso com titulo muito alto que precisa viajar junto com o titulo da secao e manter a instituicao abaixo da caixa de texto sem colidir',
    institution: 'Instituicao Alta',
    completionDate: '2024',
  }],
  languages: [],
  skills: [],
}));
assertNoOverflow(tallFirstCourseDocument, 'primeiro item alto');
assertNoTextLineOverflow(tallFirstCourseDocument, 'primeiro item alto');
assertNoDeepBoundsOverflow(tallFirstCourseDocument, 'primeiro item alto');
assertNoOrphanSectionTitle(tallFirstCourseDocument);
assertNodeIsBelow(tallFirstCourseDocument, 'course-title-0', 'course-school-0', 4, 'primeiro item alto');

const longSkillsLanguagesDocument = resumeToCanvasDocumentSync(baseResume({
  summary: '',
  experiences: [],
  education: [],
  courses: [],
  languages: Array.from({ length: 8 }, (_, index) => ({
    id: `lang-long-${index}`,
    language: `Idioma ${index + 1}`,
    proficiency: 'Fluente',
  })),
  skills: Array.from({ length: 36 }, (_, index) => `Competencia tecnica ${index + 1}`),
}));
assertNoOverflow(longSkillsLanguagesDocument, 'skills e idiomas longos');
assertNoTextLineOverflow(longSkillsLanguagesDocument, 'skills e idiomas longos');
assertNoDeepBoundsOverflow(longSkillsLanguagesDocument, 'skills e idiomas longos');
assertNoQrCollision(longSkillsLanguagesDocument);
assertNoOrphanSectionTitle(longSkillsLanguagesDocument);
assertModernSkillPillsAreCompact(longSkillsLanguagesDocument, 'skills e idiomas longos');

const noPhotoDocument = resumeToCanvasDocumentSync(baseResume({
  personalInfo: { profilePicture: '' },
}));
assert(!noPhotoDocument.pages[0].nodes.some(node => node.id === 'profile-placeholder'), 'Sem foto nao deve renderizar placeholder circular no fluxo principal.');
assert(!noPhotoDocument.pages[0].nodes.some(node => node.id === 'profile-image'), 'Sem foto nao deve renderizar image node.');
assertNoOverflow(noPhotoDocument, 'sem foto');
assertNoQrCollision(noPhotoDocument);

const noContactsNoPhotoDocument = resumeToCanvasDocumentSync(baseResume({
  personalInfo: {
    email: '',
    phone: '',
    whatsappPhone: '',
    address: '',
    age: '',
    maritalStatus: '',
    cnh: '',
    profilePicture: '',
  },
}));
const dynamicHeaderBg = noContactsNoPhotoDocument.pages[0].nodes.find(node => node.id === 'header-bg');
const dynamicSummaryTitle = noContactsNoPhotoDocument.pages[0].nodes.find(node => node.id === 'summary-title');
assert(!noContactsNoPhotoDocument.pages[0].nodes.some(node => node.id.startsWith('contact-')), 'Sem contatos nao deve renderizar nem reservar grupos de contato.');
assert(dynamicHeaderBg?.type === 'rect' && dynamicHeaderBg.height < MODERN_CANVAS_SPEC.header.height, 'Header modern deve encolher quando nao ha contatos nem foto.');
assert(dynamicSummaryTitle && dynamicSummaryTitle.y < MODERN_CANVAS_SPEC.body.startY, 'Corpo deve subir quando o header modern encolhe.');
assertNoOverflow(noContactsNoPhotoDocument, 'sem contatos/foto');
assertNoQrCollision(noContactsNoPhotoDocument);

/**
 * Nada do corpo pode comecar dentro da faixa do header.
 *
 * No modern, nome + cargo + contatos forcam a faixa a `visualHeight` (206px). O corpo era
 * posicionado pela altura MEDIDA do conteudo (~152px): com uma linha de contatos, o caso mais
 * comum, "RESUMO PROFISSIONAL" ficava escondido sob a faixa (azul sobre azul), a regua dele
 * aparecia como um traco solto dentro do azul e o resumo colava na borda. So 3 linhas de
 * contato (o fixture de demonstracao) escapavam.
 */
const headerVariants: Array<[string, ResumeOverrides]> = [
  ['uma linha de contatos, sem foto', { personalInfo: { address: '', age: '', maritalStatus: '', cnh: '', whatsappPhone: '', profilePicture: '' } }],
  ['uma linha de contatos, com foto', { personalInfo: { address: '', age: '', maritalStatus: '', cnh: '', whatsappPhone: '' } }],
  ['so email, sem foto', { personalInfo: { phone: '', whatsappPhone: '', address: '', age: '', maritalStatus: '', cnh: '', profilePicture: '' } }],
  ['contatos completos', {}],
];
for (const template of ['template-modern', 'template-classic', 'template-minimalist'] as const) {
  for (const [label, overrides] of headerVariants) {
    const doc = resumeToCanvasDocumentSync(baseResume({ ...overrides, style: { template } }));
    const band = doc.pages[0].nodes.find(node => node.id === 'header-bg');
    if (!band || band.type !== 'rect' || band.visible === false || !band.height) continue;
    const bodyNodes = doc.pages[0].nodes.filter(node => /^(summary|experience|exp|education|edu|course|languages|skills)-/.test(node.id));
    const firstBodyTop = Math.min(...bodyNodes.map(node => node.y));
    assert(firstBodyTop >= band.height, `${template} (${label}): corpo comeca em ${Math.round(firstBodyTop)}px, dentro da faixa do header (${Math.round(band.height)}px).`);
  }
}

const assertDynamicHeaderForTemplate = (template: CanvasTemplateName) => {
  const spec = CANVAS_TEMPLATE_SPECS[template];
  const partialHeaderDocument = buildCanvasDocument(baseResume({
    style: { template },
    personalInfo: {
      email: '',
      phone: '',
      whatsappPhone: '',
      address: '',
      age: '',
      maritalStatus: '',
      cnh: '',
      profilePicture: '',
    },
  }));
  const partialSummaryTitle = partialHeaderDocument.pages[0].nodes.find(node => node.id === 'summary-title');
  assert(partialSummaryTitle && partialSummaryTitle.y < spec.body.startY, `${template}: corpo deve subir quando contatos e foto estao vazios.`);
  assert(!partialHeaderDocument.pages[0].nodes.some(node => node.id.startsWith('contact-')), `${template}: sem contatos nao deve renderizar grupos de contato.`);
  assert(!partialHeaderDocument.pages[0].nodes.some(node => node.id === 'profile-image' || node.id === 'profile-placeholder'), `${template}: sem foto nao deve renderizar foto nem placeholder.`);
  assertNoOverflow(partialHeaderDocument, `${template} header parcial`);
  assertNoQrCollision(partialHeaderDocument);

  const emptyHeaderDocument = buildCanvasDocument(baseResume({
    style: { template },
    personalInfo: {
      name: '',
      jobTitle: '',
      email: '',
      phone: '',
      whatsappPhone: '',
      address: '',
      age: '',
      maritalStatus: '',
      cnh: '',
      profilePicture: '',
    },
  }));
  const emptySummaryTitle = emptyHeaderDocument.pages[0].nodes.find(node => node.id === 'summary-title');
  assert(emptySummaryTitle && emptySummaryTitle.y === spec.body.continuationTop, `${template}: header totalmente vazio deve usar o topo de continuacao.`);
  assert(!emptyHeaderDocument.pages[0].nodes.some(node => node.id === 'header-rule'), `${template}: header vazio nao deve renderizar divisor.`);

  const onlyContactsDocument = buildCanvasDocument(baseResume({
    style: { template },
    personalInfo: {
      name: '',
      jobTitle: '',
      profilePicture: '',
    },
  }));
  const onlyContactsSummaryTitle = onlyContactsDocument.pages[0].nodes.find(node => node.id === 'summary-title');
  const firstContact = onlyContactsDocument.pages[0].nodes.find(node => node.id === 'contact-0');
  assert(onlyContactsSummaryTitle && onlyContactsSummaryTitle.y < spec.body.startY, `${template}: somente contatos nao deve manter altura cheia do header.`);
  assert(firstContact && firstContact.y < spec.contact.top, `${template}: contatos devem subir quando nome/cargo estao vazios.`);
  assert(!onlyContactsDocument.pages[0].nodes.some(node => node.id === 'profile-image' || node.id === 'profile-placeholder'), `${template}: somente contatos nao deve renderizar foto nem placeholder.`);
  if (template === 'template-modern') {
    const onlyContactsBg = onlyContactsDocument.pages[0].nodes.find(node => node.id === 'header-bg');
    assert(onlyContactsBg?.type === 'rect' && onlyContactsBg.height < spec.header.ruleY + 28, `${template}: somente contatos deve compactar a faixa azul alem do piso antigo.`);
  }

  const onlyJobDocument = buildCanvasDocument(baseResume({
    style: { template },
    personalInfo: {
      name: '',
      email: '',
      phone: '',
      whatsappPhone: '',
      address: '',
      age: '',
      maritalStatus: '',
      cnh: '',
      profilePicture: '',
    },
  }));
  const onlyJobSummaryTitle = onlyJobDocument.pages[0].nodes.find(node => node.id === 'summary-title');
  assert(onlyJobSummaryTitle && onlyJobSummaryTitle.y < spec.body.startY, `${template}: somente cargo nao deve manter altura cheia do header.`);
  assert(!onlyJobDocument.pages[0].nodes.some(node => node.id.startsWith('contact-')), `${template}: somente cargo nao deve renderizar contatos.`);
  assert(!onlyJobDocument.pages[0].nodes.some(node => node.id === 'profile-image' || node.id === 'profile-placeholder'), `${template}: somente cargo nao deve renderizar foto nem placeholder.`);
  if (template === 'template-modern') {
    const onlyJobBg = onlyJobDocument.pages[0].nodes.find(node => node.id === 'header-bg');
    assert(onlyJobBg?.type === 'rect' && onlyJobBg.height < spec.header.ruleY + 28, `${template}: somente cargo deve compactar a faixa azul alem do piso antigo.`);
  }

  const photoOnlyDocument = buildCanvasDocument(baseResume({
    style: { template },
    personalInfo: {
      name: '',
      jobTitle: '',
      email: '',
      phone: '',
      whatsappPhone: '',
      address: '',
      age: '',
      maritalStatus: '',
      cnh: '',
    },
  }));
  const photoOnlySummaryTitle = photoOnlyDocument.pages[0].nodes.find(node => node.id === 'summary-title');
  assert(photoOnlySummaryTitle && photoOnlySummaryTitle.y < spec.body.startY, `${template}: somente foto nao deve manter altura cheia do header.`);
  assert(photoOnlyDocument.pages[0].nodes.some(node => node.id === 'profile-image'), `${template}: somente foto deve renderizar a foto real.`);
  assert(!photoOnlyDocument.pages[0].nodes.some(node => node.id === 'profile-placeholder'), `${template}: somente foto nao deve renderizar placeholder.`);
};

(['template-modern', 'template-classic', 'template-minimalist'] as CanvasTemplateName[]).forEach(assertDynamicHeaderForTemplate);

const noQrDocument = resumeToCanvasDocumentSync(baseResume({
  personalInfo: { phone: '', whatsappPhone: '', linkedin: '' },
  style: { showQRCode: false, showLinkedinQr: false },
}));
assert(!qrNodeFrom(noQrDocument), 'Sem telefone/linkedin e flags desligadas nao deve gerar QR.');
assertNoOverflow(noQrDocument, 'sem QR');
assertNoOrphanSectionTitle(noQrDocument);

const hydrated = await hydrateCanvasDocumentAssets(documentModel);
const diagnostics = getCanvasLayoutDiagnostics(hydrated);
assert(diagnostics.pageCount === hydrated.pages.length, 'Diagnostico deve refletir o numero real de paginas.');
assert(diagnostics.assets.qrMissingDataUrlCount === 0, 'Documento hidratado nao deve ter QR dataURL faltando.');
assert(diagnostics.assets.qrMissingIconCount === 0, 'Documento hidratado nao deve ter icone QR faltando.');
assert(JSON.parse(JSON.stringify(hydrated)).version === 2, 'Documento precisa ser serializavel.');

const brokenQrDoc = cloneStructured(hydrated);
const brokenQr = qrNodeFrom(brokenQrDoc);
if (brokenQr) {
  brokenQr.items[0].iconSrc = '';
  brokenQr.items[0].qrDataUrl = undefined;
  brokenQr.items[0].dataUrl = undefined;
  const brokenDiagnostics = getCanvasLayoutDiagnostics(brokenQrDoc);
  assert(brokenDiagnostics.assets.qrMissingIconCount === 1, 'Diagnostico deve detectar PNG de QR ausente.');
  assert(brokenDiagnostics.assets.qrMissingDataUrlCount === 1, 'Diagnostico deve detectar QR dataURL ausente.');
  assert(brokenDiagnostics.assets.qrMissingAssetIds.includes(`${brokenQr.id}.${brokenQr.items[0].id}.icon`), 'Diagnostico deve nomear o icone ausente.');
  assert(brokenDiagnostics.assets.qrMissingAssetIds.includes(`${brokenQr.id}.${brokenQr.items[0].id}.qr`), 'Diagnostico deve nomear o QR dataURL ausente.');
  assert(getCanvaQrExportMissingAssetId(brokenQr.id, brokenQr.items[0].id, 'icon') === `${brokenQr.id}.${brokenQr.items[0].id}.icon`, 'Export deve usar o mesmo id de icone ausente do diagnostico.');
  assert(getCanvaQrExportMissingAssetId(brokenQr.id, brokenQr.items[0].id, 'qr') === `${brokenQr.id}.${brokenQr.items[0].id}.qr`, 'Export deve usar o mesmo id de QR ausente do diagnostico.');
}

const fixtureDoc = createMissingQrAssetsFixture(hydrated);
const fixtureQr = qrNodeFrom(fixtureDoc);
if (fixtureQr) {
  const fixtureDiagnostics = getCanvasLayoutDiagnostics(fixtureDoc);
  assert(fixtureDiagnostics.assets.qrMissingIconCount === 1, 'Fixture visual deve quebrar exatamente um PNG de QR.');
  assert(fixtureDiagnostics.assets.qrMissingDataUrlCount === 1, 'Fixture visual deve quebrar exatamente um QR dataURL.');
  assert(fixtureDiagnostics.assets.qrMissingAssetIds.includes(getCanvaQrExportMissingAssetId(fixtureQr.id, fixtureQr.items[0].id, 'icon')), 'Fixture visual deve expor id do PNG ausente.');
  assert(fixtureDiagnostics.assets.qrMissingAssetIds.includes(getCanvaQrExportMissingAssetId(fixtureQr.id, fixtureQr.items[0].id, 'qr')), 'Fixture visual deve expor id do QR ausente.');
  const rehydratedFixture = await hydrateCanvasDocumentAssets(fixtureDoc);
  const rehydratedFixtureDiagnostics = getCanvasLayoutDiagnostics(rehydratedFixture);
  assert(rehydratedFixtureDiagnostics.assets.qrMissingIconCount === 1, 'Fixture visual deve preservar PNG ausente apos hidratacao/export.');
  assert(rehydratedFixtureDiagnostics.assets.qrMissingDataUrlCount === 1, 'Fixture visual deve preservar QR dataURL ausente apos hidratacao/export.');
}

console.log(`Canva engine smoke ok: ${diagnostics.pageCount} pagina(s), ${diagnostics.assets.qrCount} QR(s).`);
