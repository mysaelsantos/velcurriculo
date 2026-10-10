/// <reference lib="dom" />

import { strFromU8, unzipSync } from 'fflate';
import {
  buildCanvasDocument,
  getCanvasLayoutDiagnostics,
  type CanvasDocument,
  type CanvasNode,
  type CanvasTextNode,
} from '../services/canvaDocument';
import { createCanvaDocxBlob, resolveDocxTextRunFont } from '../services/canvaDocxExport';
import { DOCX_FONT_SOURCES } from '../services/canvaDocxFonts';
import {
  DEFAULT_DOCX_RENDER_PROFILE,
  fontPxToHalfPoints,
  getDocxRenderProfile,
  letterSpacingPxToTwips,
  lineHeightToTwips,
  pxHeightToPt,
  pxToPtX,
  pxToPtY,
  pxWidthToPt,
  textboxHeightPx,
  textboxNodeYOffsetPx,
} from '../services/canvaDocxRenderProfile';
import {
  assertDocxFontAssets,
  assertDocxPackageGraph,
  deobfuscateDocxFontBytes,
  isTrueTypeSignature,
  loadDocxTestFontAssets,
} from './canva-docx-test-fonts';
import type { ResumeData, Style } from '../types';

const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;
const A4_WIDTH_PT = DEFAULT_DOCX_RENDER_PROFILE.pageWidthPt;
const A4_HEIGHT_PT = DEFAULT_DOCX_RENDER_PROFILE.pageHeightPt;

const DOCS_TO_TEST = 1200;
const MAX_DOCX_BYTES = 30 * 1024 * 1024;
const onePixelPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
const fontAssets = loadDocxTestFontAssets();

const templates: Style['template'][] = ['template-modern', 'template-classic', 'template-minimalist'];
const colors = ['#002E9E', '#36BB49', '#F1EFA8', '#111827', '#E5E7EB', '#7C3AED'];

const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

const escapeXml = (value: unknown) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

// Copia proposital de `hexWithoutHash` (shared/hexColor.ts). Importar o helper da producao
// faria este teste concordar consigo mesmo — foi assim que o `expectedAlign` passou anos
// sem testar intencao nenhuma. Aqui a duplicacao e independencia, nao descuido.
const stripHash = (value: string) => value.replace(/^#/, '').toUpperCase();
const sanitizeId = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, '_');
type PositionedTextNode = CanvasTextNode & {
  absoluteX: number;
  absoluteY: number;
  pageIndex: number;
  pageWidth: number;
  pageHeight: number;
};

type ShapeInfo = {
  id: string;
  style: Record<string, string>;
  body: string;
};

let seed = 0x5eed_2026;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 0x100000000;
};
const pick = <T>(values: T[]) => values[Math.floor(rand() * values.length) % values.length];
const maybe = (rate: number) => rand() < rate;

const words = [
  'produto', 'cliente', 'processos', 'dados', 'operacao', 'estrategia',
  'interfaces', 'sistemas', 'qualidade', 'crescimento', 'resultado', 'equipe',
  'entregas', 'automacao', 'analise', 'experiencia', 'performance', 'clareza',
  'comunicacao', 'lideranca', 'planejamento', 'melhoria', 'tecnologia',
];

const sentence = (count: number, extra = '') => (
  Array.from({ length: count }, (_, index) => words[(index + Math.floor(rand() * words.length)) % words.length]).join(' ') + extra
);

const collectTextNodes = (nodes: CanvasNode[], pageIndex: number, pageWidth: number, pageHeight: number, offsetX = 0, offsetY = 0): PositionedTextNode[] => (
  nodes.flatMap(node => {
    if (node.visible === false) return [];
    const absoluteX = offsetX + node.x;
    const absoluteY = offsetY + node.y;
    if (node.type === 'text') return [{ ...node, absoluteX, absoluteY, pageIndex, pageWidth, pageHeight }];
    if (node.type === 'group') return collectTextNodes(node.children, pageIndex, pageWidth, pageHeight, absoluteX, absoluteY);
    return [];
  })
);

const allTextNodes = (documentModel: CanvasDocument) => (
  documentModel.pages.flatMap((page, pageIndex) => collectTextNodes(page.nodes, pageIndex, page.width, page.height))
);

const parseStyle = (style: string) => Object.fromEntries(
  style.split(';')
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const [key, ...rest] = part.split(':');
      return [key, rest.join(':')];
    })
);

const parsePt = (value: string | undefined) => {
  if (!value || !value.endsWith('pt')) throw new Error(`Valor em pt invalido: ${value}`);
  const numberValue = Number.parseFloat(value);
  assert(Number.isFinite(numberValue), `Valor numerico invalido: ${value}`);
  return numberValue;
};

const parseShapes = (documentXml: string) => {
  const shapes = new Map<string, ShapeInfo>();
  const regex = /<v:shape id="([^"]+)"[^>]*style="([^"]*)"[^>]*>([\s\S]*?)<\/v:shape>/g;
  for (const match of documentXml.matchAll(regex)) {
    const [, id, style, body] = match;
    if (!id.startsWith('textbox-p')) continue;
    assert(!shapes.has(id), `Shape duplicado no DOCX: ${id}`);
    shapes.set(id, { id, style: parseStyle(style), body });
  }
  return shapes;
};

const isAlmost = (actual: number, expected: number, tolerance = 0.02) => (
  Math.abs(actual - expected) <= tolerance
);

const qrModeFor = (index: number) => {
  switch (index % 4) {
    case 0: return { phone: '', whatsappPhone: '', linkedin: '', showQRCode: false, showLinkedinQr: false };
    case 1: return { phone: '(37) 99999-0000', whatsappPhone: '', linkedin: '', showQRCode: true, showLinkedinQr: false };
    case 2: return { phone: '', whatsappPhone: '', linkedin: 'linkedin.com/in/teste-docx', showQRCode: false, showLinkedinQr: true };
    default: return { phone: '(37) 99999-0000', whatsappPhone: '(37) 99999-0000', linkedin: 'https://linkedin.com/in/teste-docx', showQRCode: true, showLinkedinQr: true };
  }
};

const resumeFor = (index: number): ResumeData => {
  const qr = qrModeFor(index);
  const longFactor = index % 11 === 0 ? 5 : index % 7 === 0 ? 3 : 1;
  const emptyHeader = index % 37 === 0;
  const specialSuffix = index % 17 === 0 ? ' & <lideranca> "cliente" \'produto\'' : '';
  const template = templates[index % templates.length];
  const courseCount = 3 + (index % 18);
  const experienceCount = index % 9;
  const skillCount = 2 + (index % 34);

  return {
    personalInfo: {
      name: emptyHeader ? '' : `${pick(['Marcos', 'Ana', 'Lucas', 'Bianca'])} ${pick(['Santos', 'Costa', 'Oliveira'])}${specialSuffix}`,
      jobTitle: emptyHeader ? '' : `${pick(['Analista', 'Desenvolvedor', 'Coordenador', 'Designer'])} ${sentence(2)}`,
      email: emptyHeader ? '' : `teste${index}@example.com`,
      phone: qr.phone || (emptyHeader ? '' : '(37) 98888-0000'),
      whatsappPhone: qr.whatsappPhone,
      address: emptyHeader ? '' : `${pick(['Nova Serrana', 'Divinopolis', 'Belo Horizonte'])}, ${sentence(index % 5)}`,
      age: emptyHeader ? '' : `${18 + (index % 43)}`,
      maritalStatus: emptyHeader ? '' : pick(['Solteiro(a)', 'Casado(a)', 'Divorciado(a)']),
      cnh: emptyHeader ? '' : pick(['A', 'B', 'A+B', 'C']),
      linkedin: qr.linkedin,
      profilePicture: index % 5 === 0 ? '/perfil.png' : '',
    },
    summary: sentence(24 * longFactor, specialSuffix),
    experiences: Array.from({ length: experienceCount }, (_, expIndex) => ({
      id: `exp-${index}-${expIndex}`,
      jobTitle: `${pick(['Analista', 'Desenvolvedor', 'Especialista'])} ${sentence(2)}`,
      company: `${pick(['Vel', 'Tech', 'Norte'])} ${pick(['Sites', 'Solutions', 'Labs'])}`,
      location: pick(['Remoto', 'Minas Gerais', 'Sao Paulo']),
      startDate: `${pick(['Jan', 'Mar', 'Ago'])} ${2018 + (expIndex % 6)}`,
      endDate: expIndex === 0 ? 'Atual' : `${pick(['Fev', 'Dez'])} ${2020 + (expIndex % 5)}`,
      description: sentence((16 + (index % 28)) * longFactor, expIndex % 2 ? specialSuffix : ''),
    })),
    education: index % 13 === 0 ? [] : [{
      id: `edu-${index}`,
      degree: `Curso ${sentence(3)}${specialSuffix}`,
      institution: `Instituicao ${sentence(2)}`,
      startDate: '2020',
      endDate: '2024',
    }],
    courses: Array.from({ length: courseCount }, (_, courseIndex) => ({
      id: `course-${index}-${courseIndex}`,
      name: courseIndex % 6 === 0
        ? `CursoComPalavraExtremamenteLongaSemEspacos${index}${courseIndex}ParaTestarCaixasDoWord`
        : `Curso ${courseIndex + 1} ${sentence(4)}${courseIndex % 5 === 0 ? specialSuffix : ''}`,
      institution: `Instituicao ${sentence(2)}`,
      completionDate: `${2026 - (courseIndex % 9)}`,
    })),
    languages: Array.from({ length: index % 7 }, (_, langIndex) => ({
      id: `lang-${index}-${langIndex}`,
      language: pick(['Ingles', 'Espanhol', 'Frances', 'AlemaoSuperLongoSemEspaco']),
      proficiency: pick(['Básico', 'Intermediário', 'Avançado', 'Fluente']),
    })),
    skills: Array.from({ length: skillCount }, (_, skillIndex) => (
      skillIndex % 8 === 0
        ? `CompetenciaTecnicaLongaSemEspacos${index}${skillIndex}`
        : `${pick(['Comunicacao', 'Gestao', 'Produto', 'Excel', 'Atendimento'])} ${sentence(1)}`
    )),
    style: {
      template,
      color: colors[index % colors.length],
      showQRCode: qr.showQRCode,
      showLinkedinQr: qr.showLinkedinQr,
    },
  };
};

const validateDocxPackage = async (documentModel: CanvasDocument, blob: Blob, label: string) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert(bytes.length > 3000, `${label}: DOCX pequeno demais (${bytes.length} bytes).`);
  assert(bytes.length < MAX_DOCX_BYTES, `${label}: DOCX grande demais (${bytes.length} bytes).`);

  const zip = unzipSync(bytes);
  const documentXml = strFromU8(zip['word/document.xml']);
  const relationshipsXml = strFromU8(zip['word/_rels/document.xml.rels']);
  const contentTypesXml = strFromU8(zip['[Content_Types].xml']);
  const appXml = strFromU8(zip['docProps/app.xml']);
  const fontTableXml = strFromU8(zip['word/fontTable.xml']);
  const fontRelationshipsXml = strFromU8(zip['word/_rels/fontTable.xml.rels']);
  const settingsXml = strFromU8(zip['word/settings.xml']);
  const profile = getDocxRenderProfile(documentModel.theme.template);
  const textNodes = allTextNodes(documentModel);
  const shapes = parseShapes(documentXml);

  assertDocxPackageGraph(zip, label, assert);
  assert(contentTypesXml.includes('wordprocessingml.document.main+xml'), `${label}: content type principal ausente.`);
  assert(contentTypesXml.includes('application/vnd.openxmlformats-officedocument.obfuscatedFont'), `${label}: content type .odttf ausente.`);
  assert(relationshipsXml.includes('relationships/fontTable" Target="fontTable.xml"'), `${label}: relationship fontTable ausente.`);
  assert(relationshipsXml.includes('relationships/settings" Target="settings.xml"'), `${label}: relationship settings ausente.`);
  assert(settingsXml.includes('<w:embedTrueTypeFonts/>'), `${label}: settings sem embedTrueTypeFonts.`);
  assert(documentXml.includes(`<w:pgSz w:w="11906" w:h="16838"/>`), `${label}: pagina precisa ser A4 fixo.`);
  assert(documentXml.includes('<w:pgMar w:top="0"'), `${label}: margens precisam ser zero.`);
  assert((documentXml.match(/id="background-\d+"/g) || []).length === documentModel.pages.length, `${label}: fundo por pagina divergente.`);
  assert((documentXml.match(/w:type="page"/g) || []).length === documentModel.pages.length - 1, `${label}: page breaks divergentes.`);
  assert((relationshipsXml.match(/officeDocument\/2006\/relationships\/image/g) || []).length === documentModel.pages.length, `${label}: relationships de imagem divergentes.`);
  assert(appXml.includes(`<Pages>${documentModel.pages.length}</Pages>`), `${label}: contador de paginas do app.xml divergente.`);
  assert(shapes.size === textNodes.length, `${label}: quantidade de textboxes divergente (${shapes.size}/${textNodes.length}).`);
  assert(!/NaN|Infinity|undefined|nullpt/.test(documentXml), `${label}: XML contem valor numerico invalido.`);
  // O texto chega pre-quebrado e cada linha vira um <w:r> com <w:br/> dentro de um unico
  // <w:p>: com w:jc="both" o Word estica toda linha terminada em quebra manual. Nenhum
  // textbox do pacote pode pedir justificado, em nenhum no.
  assert(!documentXml.includes('w:jc w:val="both"'), `${label}: DOCX pede justificado (w:jc="both"), o que faz o Word abrir buracos entre as palavras.`);

  for (const source of DOCX_FONT_SOURCES) {
    const fontPath = `word/fonts/${source.targetFileName}`;
    assert(Boolean(zip[fontPath]), `${label}: fonte embutida ausente: ${fontPath}.`);
    assert(fontTableXml.includes(`w:name="${source.familyName}"`), `${label}: fonte ausente no fontTable: ${source.familyName}.`);
    assert(fontTableXml.includes(`r:id="${source.relationshipId}"`), `${label}: r:id de fonte ausente: ${source.relationshipId}.`);
    assert(fontRelationshipsXml.includes(`Target="fonts/${source.targetFileName}"`), `${label}: alvo de fonte ausente: ${source.targetFileName}.`);
    assert(isTrueTypeSignature(deobfuscateDocxFontBytes(zip[fontPath], source.fontKey)), `${label}: .odttf nao deobfusca para TTF valido: ${source.fileName}.`);
  }

  const usedFamilies = new Set(textNodes.map(node => node.fontFamily));
  for (const familyName of usedFamilies) {
    assert(fontTableXml.includes(`w:name="${familyName}"`), `${label}: familia usada sem embedding: ${familyName}.`);
  }

  documentModel.pages.forEach((_, pageIndex) => {
    const mediaPath = `word/media/background-${pageIndex + 1}.png`;
    assert(Boolean(zip[mediaPath]), `${label}: falta ${mediaPath}.`);
    assert(documentXml.includes(`o:title="background-${pageIndex + 1}.png"`), `${label}: VML background deve usar o nome real do PNG da pagina ${pageIndex + 1}.`);
    assert(relationshipsXml.includes(`media/background-${pageIndex + 1}.png`), `${label}: relationship da pagina ${pageIndex + 1} aponta para midia errada.`);
  });

  for (const node of textNodes) {
    const shapeId = `textbox-p${node.pageIndex + 1}-${sanitizeId(node.id)}`;
    const shape = shapes.get(shapeId);
    assert(shape, `${label}: falta textbox para ${shapeId}.`);
    if (!shape) continue;

    const x = parsePt(shape.style['margin-left']);
    const y = parsePt(shape.style['margin-top']);
    const width = parsePt(shape.style.width);
    const height = parsePt(shape.style.height);
    const expectedX = pxToPtX(node.absoluteX, node.pageWidth, profile);
    const lineCount = (node.layout?.lines?.length ? node.layout.lines : node.text.split('\n')).length;
    const lineBlockHeight = lineCount * node.fontSize * node.lineHeight;
    const padding = textboxHeightPx(node, profile) - lineBlockHeight;
    const alignmentOffset = node.verticalAlign === 'middle' ? padding / 2 : node.verticalAlign === 'bottom' ? padding : 0;
    const expectedY = pxToPtY(node.absoluteY + textboxNodeYOffsetPx(node, profile) + alignmentOffset, node.pageHeight, profile);
    const expectedWidth = pxWidthToPt(node.width, node.pageWidth, profile);
    const expectedHeight = pxHeightToPt(textboxHeightPx(node, profile) - alignmentOffset, node.pageHeight, profile);
    // Intencao, nao espelho da producao: um no `justify` tem de sair `left` no DOCX, igual
    // ao PDF/PNG que o usuario baixa. Repetir aqui a expressao de canvaDocxExport faria o
    // teste concordar com qualquer coisa que a producao decidisse emitir.
    const expectedAlign = node.align === 'justify' ? 'left' : node.align;
    const expectedLetterSpacing = letterSpacingPxToTwips(node.letterSpacing || 0, profile);

    assert(isAlmost(x, expectedX), `${label}: x divergente em ${shapeId} (${x}/${expectedX}).`);
    assert(isAlmost(y, expectedY), `${label}: y divergente em ${shapeId} (${y}/${expectedY}).`);
    assert(isAlmost(width, expectedWidth), `${label}: width divergente em ${shapeId} (${width}/${expectedWidth}).`);
    assert(isAlmost(height, expectedHeight), `${label}: height divergente em ${shapeId} (${height}/${expectedHeight}).`);
    assert(x >= -0.05 && y >= -0.05, `${label}: textbox fora da pagina em ${shapeId}.`);
    assert(width > 0 && height > 0, `${label}: textbox sem area em ${shapeId}.`);
    assert(x + width <= A4_WIDTH_PT + 0.1, `${label}: textbox passa da largura A4 em ${shapeId}.`);
    assert(y + height <= A4_HEIGHT_PT + 2, `${label}: textbox passa da altura A4 em ${shapeId}.`);
    assert(shape.style['v-text-anchor'] === 'top', `${label}: text placement must not depend on reader-specific VML vertical anchoring in ${shapeId}.`);
    assert(shape.body.includes(`w:jc w:val="${expectedAlign}"`), `${label}: alinhamento divergente em ${shapeId}.`);
    const resolvedFont = resolveDocxTextRunFont(node);
    assert(fontTableXml.includes(`w:name="${resolvedFont.familyName}"`), `${label}: familia DOCX resolvida sem embedding: ${resolvedFont.familyName}.`);
    assert(shape.body.includes(`w:ascii="${resolvedFont.familyName}"`), `${label}: fonte ausente em ${shapeId}.`);
    assert(shape.body.includes(`w:eastAsia="${resolvedFont.familyName}"`), `${label}: fonte eastAsia ausente em ${shapeId}.`);
    assert(shape.body.includes(`w:color w:val="${stripHash(node.fill)}"`), `${label}: cor ausente em ${shapeId}.`);
    assert(shape.body.includes(`w:sz w:val="${fontPxToHalfPoints(node.fontSize, profile)}"`), `${label}: tamanho de fonte ausente em ${shapeId}.`);
    assert(shape.body.includes(`w:line="${lineHeightToTwips(node, profile)}"`), `${label}: line-height ausente em ${shapeId}.`);
    assert(expectedLetterSpacing === 0 || shape.body.includes(`w:spacing w:val="${expectedLetterSpacing}"`), `${label}: letter spacing ausente em ${shapeId}.`);

    const lines = node.layout?.lines?.length ? node.layout.lines : node.text.split('\n');
    for (const line of lines) {
      assert(shape.body.includes(`<w:t xml:space="preserve">${escapeXml(line)}</w:t>`), `${label}: linha de texto ausente/nao escapada em ${shapeId}: ${line.slice(0, 80)}`);
    }
  }
};

const validateVisualDocxPackage = async (documentModel: CanvasDocument, blob: Blob, label: string) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert(bytes.length > 1500, `${label}: DOCX visual pequeno demais (${bytes.length} bytes).`);
  assert(bytes.length < MAX_DOCX_BYTES, `${label}: DOCX visual grande demais (${bytes.length} bytes).`);

  const zip = unzipSync(bytes);
  const documentXml = strFromU8(zip['word/document.xml']);
  const relationshipsXml = strFromU8(zip['word/_rels/document.xml.rels']);
  const contentTypesXml = strFromU8(zip['[Content_Types].xml']);
  const appXml = strFromU8(zip['docProps/app.xml']);

  assertDocxPackageGraph(zip, label, assert);
  assert(contentTypesXml.includes('wordprocessingml.document.main+xml'), `${label}: content type principal ausente.`);
  assert(!contentTypesXml.includes('obfuscatedFont'), `${label}: DOCX visual nao deve declarar fontes .odttf.`);
  assert(!zip['word/fontTable.xml'], `${label}: DOCX visual nao deve conter fontTable.`);
  assert(!zip['word/_rels/fontTable.xml.rels'], `${label}: DOCX visual nao deve conter rels de fontTable.`);
  assert(!zip['word/settings.xml'], `${label}: DOCX visual nao deve conter settings de fonte.`);
  assert(!Object.keys(zip).some(path => path.startsWith('word/fonts/')), `${label}: DOCX visual nao deve conter arquivos de fonte.`);
  assert(!documentXml.includes('<v:textbox'), `${label}: DOCX visual nao deve conter camada de texto editavel.`);
  assert(documentXml.includes('<w:pgSz w:w="11906" w:h="16838"/>'), `${label}: pagina visual precisa ser A4 fixo.`);
  assert(documentXml.includes('<w:pgMar w:top="0"'), `${label}: margens visuais precisam ser zero.`);
  assert((documentXml.match(/id="background-\d+"/g) || []).length === documentModel.pages.length, `${label}: fundo visual por pagina divergente.`);
  assert((documentXml.match(/w:type="page"/g) || []).length === documentModel.pages.length - 1, `${label}: page breaks visuais divergentes.`);
  assert((relationshipsXml.match(/officeDocument\/2006\/relationships\/image/g) || []).length === documentModel.pages.length, `${label}: relationships visuais de imagem divergentes.`);
  assert(!relationshipsXml.includes('relationships/fontTable'), `${label}: DOCX visual nao deve relacionar fontTable.`);
  assert(!relationshipsXml.includes('relationships/settings'), `${label}: DOCX visual nao deve relacionar settings.`);
  assert(appXml.includes(`<Pages>${documentModel.pages.length}</Pages>`), `${label}: contador visual de paginas divergente.`);
  assert(!/NaN|Infinity|undefined|nullpt/.test(documentXml), `${label}: XML visual contem valor numerico invalido.`);

  documentModel.pages.forEach((_, pageIndex) => {
    const mediaPath = `word/media/background-${pageIndex + 1}.png`;
    assert(Boolean(zip[mediaPath]), `${label}: falta ${mediaPath}.`);
    assert(documentXml.includes(`o:title="background-${pageIndex + 1}.png"`), `${label}: VML visual deve usar o nome real do PNG da pagina ${pageIndex + 1}.`);
    assert(relationshipsXml.includes(`media/background-${pageIndex + 1}.png`), `${label}: relationship visual da pagina ${pageIndex + 1} aponta para midia errada.`);
  });
};

assertDocxFontAssets(fontAssets, 'font-assets', assert);

let totalPages = 0;
let totalTextboxes = 0;
let maxPages = 0;
let maxDocxBytes = 0;
let maxVisualDocxBytes = 0;
let qrDocs = 0;
let middleAlignedTexts = 0;
let letterSpacedTexts = 0;
let justifiedTexts = 0;

for (let index = 0; index < DOCS_TO_TEST; index++) {
  const resume = resumeFor(index);
  const documentModel = buildCanvasDocument(resume);
  const diagnostics = getCanvasLayoutDiagnostics(documentModel);
  assert(diagnostics.overflowNodeIds.length === 0, `stress-${index}: documento Canva com overflow antes do DOCX.`);
  const blob = createCanvaDocxBlob(documentModel, documentModel.pages.map(() => onePixelPng), { fontAssets });
  await validateDocxPackage(documentModel, blob, `stress-${index}/${documentModel.theme.template}`);
  const visualBlob = createCanvaDocxBlob(documentModel, documentModel.pages.map(() => onePixelPng), { textLayer: false, fontAssets });
  await validateVisualDocxPackage(documentModel, visualBlob, `visual-stress-${index}/${documentModel.theme.template}`);

  const textNodes = allTextNodes(documentModel);
  totalPages += documentModel.pages.length;
  totalTextboxes += textNodes.length;
  maxPages = Math.max(maxPages, documentModel.pages.length);
  maxDocxBytes = Math.max(maxDocxBytes, (await blob.arrayBuffer()).byteLength);
  maxVisualDocxBytes = Math.max(maxVisualDocxBytes, (await visualBlob.arrayBuffer()).byteLength);
  if (diagnostics.assets.qrCount > 0) qrDocs++;
  middleAlignedTexts += textNodes.filter(node => node.verticalAlign === 'middle').length;
  letterSpacedTexts += textNodes.filter(node => (node.letterSpacing || 0) !== 0).length;
  justifiedTexts += textNodes.filter(node => node.align === 'justify').length;
}

assert(middleAlignedTexts > 0, 'Stress precisa cobrir textos com verticalAlign middle.');
assert(letterSpacedTexts > 0, 'Stress precisa cobrir textos com letterSpacing.');
// Sem isso a assercao de alinhamento acima passa de graca em qualquer fixture que nao
// tenha resumo nem descricao — exatamente o tipo de teste que so concorda consigo mesmo.
assert(justifiedTexts > 0, 'Stress precisa cobrir textos com align justify (resumo/descricao).');
// Sem estes dois, o stress podia rodar inteiro sobre curriculos de uma pagina e sem QR —
// e ai nada do que ele afirma sobre virada de pagina e cartao de QR teria sido exercitado.
assert(qrDocs > 0, 'Stress precisa cobrir curriculos com cartao de QR.');
assert(maxPages > 1, 'Stress precisa cobrir ao menos um curriculo que vira de pagina.');

console.log(JSON.stringify({
  docsTestados: DOCS_TO_TEST,
  paginasGeradas: totalPages,
  maxPaginasEmUmDocx: maxPages,
  textboxesValidadas: totalTextboxes,
  curriculosComQr: qrDocs,
  textosComAlinhamentoVertical: middleAlignedTexts,
  textosComLetterSpacing: letterSpacedTexts,
  textosJustificados: justifiedTexts,
  maiorDocxBytes: maxDocxBytes,
  maiorDocxVisualBytes: maxVisualDocxBytes,
  docxVisuaisValidados: DOCS_TO_TEST,
  falhas: 0,
}, null, 2));
