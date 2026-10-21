import type { ResumeData } from '../types.js';
import { presentResume } from '../shared/resumePresentation.js';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../shared/a4.js';
import type { Style } from '../types.js';
import { CONTACT_ICON_PATHS, type ContactIconName } from './canvaModernSpec.js';
import { getCanvasTemplateSpec, type CanvasTemplateSpec } from './canvaTemplateSpecs.js';
import { createCanvasQrContract, generateCanvasQrDataUrl, type CanvasQrMetrics } from './canvaQrContract.js';
import { getHeaderContrastColors, getReadableAccentColor } from './themeContrast.js';
import { MAX_PROFESSIONAL_EXPERIENCES } from '../shared/resumeLimits.js';
import { createCompactCanvasSpec, getCanvasFitCandidates, hasSameCanvasContent, isSafeCanvasLayout, isSafeSinglePageCanvas, type CanvasFitResult, type CanvasManualAdjustment } from './canvaFitToPage.js';
import { getResumeScales, hasManualResumeScales, MIN_AUTO_FONT_SCALE, type ResumeScales } from '../shared/resumeLayoutSettings.js';

export type CanvasNodeType = 'text' | 'rect' | 'image' | 'line' | 'qrGroup' | 'group' | 'icon';
export type CanvasTextWeight = '400' | '500' | '600' | '700';

export interface CanvasBinding {
  source: 'resume' | 'theme' | 'asset' | 'generated';
  path: string;
  label?: string;
  /**
   * `id` do item de origem (experiencia, formacao, curso ou idioma). O indice em `path`
   * (`experiences.1.jobTitle`) e o da lista JA FILTRADA, sem os itens em branco que a Vel cria de
   * proposito — nao serve para voltar ao item. O `id` serve, e sobrevive a reordenar e excluir.
   */
  sourceId?: string;
}

interface BaseCanvasNode {
  id: string;
  type: CanvasNodeType;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  visible: boolean;
  locked: boolean;
  binding?: CanvasBinding;
  /**
   * Geometria natural do no, guardada antes de ele ser estreitado para desviar do cartao de
   * QR. O cartao so existe na pagina 1, mas um bloco dividido leva a largura reduzida junto
   * para a continuacao — sem isso a pagina 2 renderiza numa coluna estreita e deixa uma
   * faixa vazia a direita.
   */
  qrUnrestricted?: { x: number; width: number };
}

export interface CanvasTextLayout {
  lines: string[];
  overflow: boolean;
  measuredHeight: number;
}

export interface CanvasTextNode extends BaseCanvasNode {
  type: 'text';
  rawText: string;
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: CanvasTextWeight;
  fill: string;
  lineHeight: number;
  align: 'left' | 'center' | 'right' | 'justify';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  letterSpacing?: number;
  preserveLineBreaks?: boolean;
  layout: CanvasTextLayout;
}

export interface CanvasRectNode extends BaseCanvasNode {
  type: 'rect';
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  cornerRadius?: number;
}

export interface CanvasImageNode extends BaseCanvasNode {
  type: 'image';
  src: string;
  cornerRadius?: number;
  cropMode: 'cover' | 'contain';
  borderWidth?: number;
  borderColor?: string;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetY?: number;
  fallbackFill?: string;
}

export interface CanvasLineNode extends BaseCanvasNode {
  type: 'line';
  stroke: string;
  strokeWidth: number;
}

export interface CanvasIconNode extends BaseCanvasNode {
  type: 'icon';
  iconName: ContactIconName;
  paths: string[];
  stroke: string;
  strokeWidth: number;
  fill?: string;
  viewBox: [number, number, number, number];
}

export interface CanvasQrItem {
  id: string;
  label: 'LinkedIn' | 'WhatsApp' | string;
  value: string;
  color: string;
  iconSrc: string;
  dataUrl?: string;
  qrDataUrl?: string;
  skipQrHydration?: boolean;
}

export interface CanvasQrGroupNode extends BaseCanvasNode {
  type: 'qrGroup';
  items: CanvasQrItem[];
  labels: string[];
  metrics: CanvasQrMetrics;
}

export interface CanvasGroupNode extends BaseCanvasNode {
  type: 'group';
  children: CanvasNode[];
}

export type CanvasNode = CanvasTextNode | CanvasRectNode | CanvasImageNode | CanvasLineNode | CanvasQrGroupNode | CanvasGroupNode | CanvasIconNode;

export interface CanvasPage {
  id: string;
  name: string;
  width: number;
  height: number;
  nodes: CanvasNode[];
  diagnostics: {
    overflow: boolean;
    overflowNodeIds: string[];
  };
}

export interface CanvasDocument {
  id: string;
  version: 2;
  title: string;
  pageSize: 'A4_96DPI';
  theme: {
    template: Style['template'];
    color: string;
    fontFamily: 'Poppins' | 'Lato';
  };
  metadata: {
    fitToOnePage?: CanvasFitResult;
    adjustment?: CanvasManualAdjustment;
    source: 'resume-data';
    createdAt: string;
    updatedAt: string;
    export: {
      pixelRatio: number;
      rasterPdf: boolean;
    };
  };
  pages: CanvasPage[];
}

export interface CanvasLayoutDiagnostics {
  fitToOnePage?: CanvasFitResult;
  adjustment?: CanvasManualAdjustment;
  pageCount: number;
  overflowNodeIds: string[];
  assets: {
    qrCount: number;
    imageCount: number;
    qrMissingIconCount: number;
    qrMissingDataUrlCount: number;
    qrMissingAssetIds: string[];
  };
}

const CANVAS_TEXT_RENDER_SAFETY_PX = 2;
const CANVAS_TEXT_WIDTH_SAFETY_FACTOR = 0.995;
const CANVAS_TEXT_WRAP_WIDTH_SAFETY_FACTOR = 1.04;
const CANVAS_POPPINS_JUSTIFIED_WRAP_WIDTH_SAFETY_FACTOR = 1;
const CANVAS_TEXT_WRAP_SAFETY_PX = 8;
/*
 * ATENCAO: hoje NENHUM render justifica. A tela usava CSS text-justify e parou (o motor
 * ja entregava o texto pre-quebrado, e Konva/pdfmake/DOCX nunca justificaram de fato).
 *
 * O `align: 'justify'` sobrevive no modelo porque virou, na pratica, um sinal de "quebre
 * com folga": e ele que liga esta margem extra e o `justifiedWrapWidthSafetyFactor` abaixo.
 * Trocar esses nos para `left` mudaria a largura de quebra e, com ela, a paginacao de todo
 * curriculo existente — por isso NAO foi feito junto com a mudanca da tela. Se algum dia
 * for mexido, tem de ser com a suite visual e a extreme rodando, e medindo paginacao.
 */
const CANVAS_JUSTIFIED_TEXT_WRAP_SAFETY_PX = 8;
const CONTACT_TEXT_RENDER_BUFFER_PX = 24;
const CONTACT_TEXT_WRAP_SAFETY_PX = 36;
const SKILL_PILL_TEXT_RENDER_BUFFER_PX = 12;
const SKILL_PILL_VERTICAL_PADDING_PX = 2;
const INLINE_SKILL_TEXT_WRAP_BUFFER_PX = 132;
const INLINE_SKILL_TEXT_LINE_SAFETY_PX = 32;
const INLINE_SKILL_SEPARATOR = '  \u2022  ';
const LANGUAGE_LABEL_RENDER_BUFFER_PX = 10;
const LANGUAGE_VALUE_RENDER_BUFFER_PX = 24;
const LANGUAGE_LABEL_VALUE_GAP_PX = 6;
const PAGINATION_EPSILON_PX = 2;

const FONT_WIDTH_PROFILE = {
  Poppins: {
    base: 0.58,
    narrow: 0.33,
    wide: 0.85,
    space: 0.32,
    punctuation: 0.37,
    digit: 0.63,
    uppercase: 0.075,
  },
  Lato: {
    base: 0.51,
    narrow: 0.27,
    wide: 0.75,
    space: 0.27,
    punctuation: 0.32,
    digit: 0.55,
    uppercase: 0.13,
  },
} as const;

const resolveFontProfile = (fontFamily: string) => (
  fontFamily.toLowerCase().includes('lato') ? FONT_WIDTH_PROFILE.Lato : FONT_WIDTH_PROFILE.Poppins
);

const fontWeightAdjustment = (fontWeight: string) => (
  fontWeight === '700' ? 0.025 : fontWeight === '600' ? 0.018 : fontWeight === '500' ? 0.01 : 0
);

/**
 * Faixas cujo avanco real nao tem relacao com o `base` latino (0,51-0,58em). Sem elas o
 * estimador tratava emoji e ideogramas como letra comum e subestimava a linha — e como o Konva
 * desenha com `wrap: 'none'`, o excesso invade o vizinho em vez de ser cortado.
 */
const WIDE_SCRIPT_RANGES: Array<[RegExp, number]> = [
  // Emoji e pictogramas: quadrado cheio.
  [new RegExp('[\\u{1F000}-\\u{1FAFF}\\u{2600}-\\u{27BF}\\u{2B00}-\\u{2BFF}\\u{FE0F}]', 'u'), 1.15],
  // CJK, kana e hangul: largura plena por convencao tipografica.
  [new RegExp('[\\u{1100}-\\u{11FF}\\u{2E80}-\\u{9FFF}\\u{A960}-\\u{A97F}\\u{AC00}-\\u{D7FF}\\u{F900}-\\u{FAFF}\\u{FF00}-\\u{FFEF}]', 'u'), 1.0],
  // Setas e operadores matematicos: mais largos que letra, menos que ideograma.
  [new RegExp('[\\u{2190}-\\u{21FF}\\u{2200}-\\u{22FF}\\u{2A00}-\\u{2AFF}]', 'u'), 0.9]
];

const wideScriptFactor = (char: string) => {
  for (const [pattern, factor] of WIDE_SCRIPT_RANGES) {
    if (pattern.test(char)) return factor;
  }
  return null;
};

const characterWidthFactor = (char: string, fontFamily: string, fontWeight: string) => {
  const profile = resolveFontProfile(fontFamily);
  const weightedBase = profile.base + fontWeightAdjustment(fontWeight);
  if (char === ' ') return profile.space;
  if (/[\d]/.test(char)) return profile.digit + fontWeightAdjustment(fontWeight) * 0.6;
  if (/[ilIÍÌÎÏíìîï\|!.,:;'"`´]/.test(char)) return profile.narrow;
  if (/[mwMW@%&]/.test(char)) return profile.wide + fontWeightAdjustment(fontWeight);
  if (/[-\u2013\u2014/\\()[\]{}+*=<>?]/.test(char)) return profile.punctuation + fontWeightAdjustment(fontWeight) * 0.5;
  if (/[A-ZÁÀÂÃÄÉÈÊËÓÒÔÕÖÚÙÛÜÇÑ]/.test(char)) return weightedBase + profile.uppercase;
  const wide = wideScriptFactor(char);
  if (wide !== null) return wide;
  return weightedBase;
};

export function estimateCanvasTextWidth(value: string, fontSize: number, fontWeight: string, fontFamily: string, letterSpacing = 0) {
  const text = String(value || '');
  if (!text) return 0;
  const glyphWidth = Array.from(text).reduce((total, char) => total + characterWidthFactor(char, fontFamily, fontWeight) * fontSize, 0);
  return glyphWidth + Math.max(0, Array.from(text).length - 1) * letterSpacing;
}

export function measureCanvasText(value: string, fontSize: number, fontWeight: string, fontFamily: string, letterSpacing = 0) {
  return estimateCanvasTextWidth(value, fontSize, fontWeight, fontFamily, letterSpacing) * CANVAS_TEXT_WIDTH_SAFETY_FACTOR;
}

const measureCanvasTextForWrap = (value: string, fontSize: number, fontWeight: string, fontFamily: string, letterSpacing = 0, widthSafetyFactor = CANVAS_TEXT_WRAP_WIDTH_SAFETY_FACTOR) => (
  estimateCanvasTextWidth(value, fontSize, fontWeight, fontFamily, letterSpacing) * widthSafetyFactor
);

const looksLikeNaturalProse = (text: string) => {
  const normalized = String(text || '').toLowerCase();
  const connectors = normalized.match(/\b(de|da|do|das|dos|em|no|na|nos|nas|que|com|para|por|ao|aos|e|o|a|as|os|um|uma|como)\b/g) || [];
  return normalized.length <= 380 && connectors.length >= 4 && /[.!?]/.test(normalized);
};

const justifiedWrapWidthSafetyFactor = (fontFamily: string, text: string) => (
  resolveFontProfile(fontFamily) === FONT_WIDTH_PROFILE.Poppins && looksLikeNaturalProse(text)
    ? CANVAS_POPPINS_JUSTIFIED_WRAP_WIDTH_SAFETY_FACTOR
    : CANVAS_TEXT_WRAP_WIDTH_SAFETY_FACTOR
);

export function wrapCanvasText(
  text: string,
  width: number,
  fontSize: number,
  fontWeight: string,
  fontFamily: string,
  letterSpacing = 0,
  wrapSafetyPx = CANVAS_TEXT_WRAP_SAFETY_PX,
  widthSafetyFactor = CANVAS_TEXT_WRAP_WIDTH_SAFETY_FACTOR,
) {
  return wrapCanvasTextWithParagraphs(text, width, fontSize, fontWeight, fontFamily, letterSpacing, wrapSafetyPx, widthSafetyFactor).lines;
}

/**
 * Igual a `wrapCanvasText`, mas informa tambem em que linha cada paragrafo do texto original
 * comeca. Dividir um bloco entre paginas precisa desse mapa: sem ele nao da para saber quais
 * `\n` o usuario escreveu e quais quebras vieram do proprio wrap.
 */
export function wrapCanvasTextWithParagraphs(
  text: string,
  width: number,
  fontSize: number,
  fontWeight: string,
  fontFamily: string,
  letterSpacing = 0,
  wrapSafetyPx = CANVAS_TEXT_WRAP_SAFETY_PX,
  widthSafetyFactor = CANVAS_TEXT_WRAP_WIDTH_SAFETY_FACTOR,
): { lines: string[]; paragraphStarts: number[] } {
  const paragraphs = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];
  const paragraphStarts: number[] = [];
  const wrapWidth = Math.max(1, width - wrapSafetyPx);
  const pushWrappedWord = (word: string) => {
    let current = '';
    for (const char of Array.from(word)) {
      const candidate = current + char;
      if (current && measureCanvasTextForWrap(candidate, fontSize, fontWeight, fontFamily, letterSpacing, widthSafetyFactor) > wrapWidth) {
        lines.push(current);
        current = char;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  };

  for (const paragraph of paragraphs) {
    paragraphStarts.push(lines.length);
    const words = paragraph.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    if (words.length === 0) {
      if (lines.length > 0) lines.push('');
      continue;
    }

    let current = '';
    for (const word of words) {
      const wordWidth = measureCanvasTextForWrap(word, fontSize, fontWeight, fontFamily, letterSpacing, widthSafetyFactor);
      if (wordWidth > wrapWidth) {
        if (current) {
          lines.push(current);
          current = '';
        }
        pushWrappedWord(word);
        continue;
      }
      const candidate = current ? `${current} ${word}` : word;
      if (measureCanvasTextForWrap(candidate, fontSize, fontWeight, fontFamily, letterSpacing, widthSafetyFactor) <= wrapWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  return { lines, paragraphStarts };
}

function wrapInlineSkillText(text: string, width: number, fontSize: number, fontWeight: string, fontFamily: string, letterSpacing = 0) {
  const skills = String(text || '').split('\u2022').map(value => value.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const lines: string[] = [];
  const wrapWidth = Math.max(1, width - INLINE_SKILL_TEXT_LINE_SAFETY_PX);
  let current = '';

  skills.forEach(skill => {
    if (measureCanvasText(skill, fontSize, fontWeight, fontFamily, letterSpacing) > wrapWidth) {
      if (current) {
        lines.push(current);
        current = '';
      }
      const wrappedSkill = wrapCanvasText(skill, wrapWidth, fontSize, fontWeight, fontFamily, letterSpacing);
      lines.push(...wrappedSkill.slice(0, -1));
      current = wrappedSkill[wrappedSkill.length - 1] || '';
      return;
    }

    const candidate = current ? `${current}${INLINE_SKILL_SEPARATOR}${skill}` : skill;
    if (current && measureCanvasText(candidate, fontSize, fontWeight, fontFamily, letterSpacing) > wrapWidth) {
      lines.push(current);
      current = skill;
    } else {
      current = candidate;
    }
  });

  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

export function reflowTextNode(node: CanvasTextNode): CanvasTextNode {
  const rawText = node.rawText ?? node.text.replace(/\n/g, ' ');
  const lines = node.preserveLineBreaks
    ? String(rawText || '').replace(/\r\n/g, '\n').split('\n')
    : node.id.startsWith('skills-text')
      ? wrapInlineSkillText(rawText, node.width, node.fontSize, node.fontWeight, node.fontFamily, node.letterSpacing || 0)
      : wrapCanvasText(
        rawText,
        node.width,
        node.fontSize,
        node.fontWeight,
        node.fontFamily,
        node.letterSpacing || 0,
        node.align === 'justify' ? CANVAS_JUSTIFIED_TEXT_WRAP_SAFETY_PX : CANVAS_TEXT_WRAP_SAFETY_PX,
        node.align === 'justify' ? justifiedWrapWidthSafetyFactor(node.fontFamily, rawText) : CANVAS_TEXT_WRAP_WIDTH_SAFETY_FACTOR,
      );
  const measuredHeight = Math.max(node.fontSize * node.lineHeight, lines.length * node.fontSize * node.lineHeight) + CANVAS_TEXT_RENDER_SAFETY_PX;
  const renderedText = lines.join('\n');
  const shouldPreserveBoxHeight = node.verticalAlign === 'middle' || node.verticalAlign === 'bottom';
  const finalHeight = shouldPreserveBoxHeight ? Math.max(node.height || 0, measuredHeight) : measuredHeight;
  return {
    ...node,
    rawText,
    text: renderedText,
    height: finalHeight,
    layout: {
      lines,
      measuredHeight,
      // Comparar com a altura **final**, nao com a de entrada. `measuredHeight` ja soma
      // `CANVAS_TEXT_RENDER_SAFETY_PX`, entao contra a altura de entrada todo no de uma linha
      // nascia com `overflow: true` — falso positivo permanente em `name`, `job-title` e
      // `contact-N-text`.
      overflow: measuredHeight > finalHeight + 1,
    },
  };
}

const baseNode = <T extends CanvasNodeType>(input: {
  id: string;
  type: T;
  name?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  visible?: boolean;
  locked?: boolean;
  binding?: CanvasBinding;
}) => ({
  id: input.id,
  type: input.type,
  name: input.name || input.id,
  x: input.x,
  y: input.y,
  width: input.width,
  height: input.height,
  rotation: input.rotation || 0,
  visible: input.visible ?? true,
  locked: input.locked ?? false,
  binding: input.binding,
});

function textNode(input: Omit<CanvasTextNode, 'type' | 'name' | 'rotation' | 'visible' | 'locked' | 'height' | 'rawText' | 'text' | 'layout' | 'align'> & {
  name?: string;
  height?: number;
  rawText?: string;
  text: string;
  align?: CanvasTextNode['align'];
}): CanvasTextNode {
  const node: CanvasTextNode = {
    ...baseNode({
      id: input.id,
      type: 'text',
      name: input.name,
      x: input.x,
      y: input.y,
      width: input.width,
      height: input.height || input.fontSize * input.lineHeight,
      binding: input.binding,
    }),
    rawText: input.rawText ?? input.text,
    text: input.text,
    fontFamily: input.fontFamily,
    fontSize: input.fontSize,
    fontWeight: input.fontWeight,
    fill: input.fill,
    lineHeight: input.lineHeight,
    align: input.align || 'left',
    verticalAlign: input.verticalAlign,
    letterSpacing: input.letterSpacing,
    preserveLineBreaks: input.preserveLineBreaks,
    layout: { lines: [], measuredHeight: 0, overflow: false },
  };
  return reflowTextNode(node);
}

function rectNode(input: Omit<CanvasRectNode, 'type' | 'name' | 'rotation' | 'visible' | 'locked'> & { name?: string; rotation?: number; visible?: boolean; locked?: boolean }): CanvasRectNode {
  return {
    ...baseNode({ ...input, type: 'rect' }),
    fill: input.fill,
    stroke: input.stroke,
    strokeWidth: input.strokeWidth,
    cornerRadius: input.cornerRadius,
  };
}

function lineNode(input: Omit<CanvasLineNode, 'type' | 'name' | 'rotation' | 'visible' | 'locked' | 'height'> & { name?: string; height?: number; rotation?: number; visible?: boolean; locked?: boolean }): CanvasLineNode {
  return {
    ...baseNode({ ...input, type: 'line', height: input.height || 0 }),
    stroke: input.stroke,
    strokeWidth: input.strokeWidth,
  };
}

function imageNode(input: Omit<CanvasImageNode, 'type' | 'name' | 'rotation' | 'visible' | 'locked' | 'cropMode'> & { name?: string; cropMode?: CanvasImageNode['cropMode']; rotation?: number; visible?: boolean; locked?: boolean }): CanvasImageNode {
  return {
    ...baseNode({ ...input, type: 'image' }),
    src: input.src,
    cornerRadius: input.cornerRadius,
    cropMode: input.cropMode || 'cover',
    borderWidth: input.borderWidth,
    borderColor: input.borderColor,
    shadowColor: input.shadowColor,
    shadowBlur: input.shadowBlur,
    shadowOffsetY: input.shadowOffsetY,
    fallbackFill: input.fallbackFill,
  };
}

function iconNode(input: Omit<CanvasIconNode, 'type' | 'name' | 'rotation' | 'visible' | 'locked' | 'paths' | 'viewBox'> & { name?: string; rotation?: number; visible?: boolean; locked?: boolean; paths?: string[] }): CanvasIconNode {
  return {
    ...baseNode({ ...input, type: 'icon' }),
    iconName: input.iconName,
    paths: input.paths || CONTACT_ICON_PATHS[input.iconName],
    stroke: input.stroke,
    strokeWidth: input.strokeWidth,
    fill: input.fill,
    viewBox: [0, 0, 24, 24],
  };
}

const clean = (value: unknown) => String(value || '').replace(/\s+/g, ' ').trim();
const multiline = (value: unknown) => String(value || '').replace(/\r\n/g, '\n').trim();

/** Binding de um campo do curriculo. `sourceId` so entra quando o item tem `id` (rascunhos antigos podem nao ter). */
const resumeBinding = (path: string, sourceId?: string): CanvasBinding => (
  sourceId ? { source: 'resume', path, sourceId } : { source: 'resume', path }
);

async function withQrData(items: CanvasQrItem[]) {
  return Promise.all(items.map(async item => {
    if (item.skipQrHydration) {
      return {
        ...item,
        dataUrl: undefined,
        qrDataUrl: undefined,
      };
    }
    const qrDataUrl = item.qrDataUrl || item.dataUrl || await generateCanvasQrDataUrl(item.value);
    return {
      ...item,
      qrDataUrl,
      dataUrl: qrDataUrl,
    };
  }));
}

function makeQrNode(resume: ResumeData): CanvasQrGroupNode | null {
  const contract = createCanvasQrContract(resume);
  if (!contract) return null;
  return {
    ...baseNode({
      id: 'qr-card',
      type: 'qrGroup',
      name: 'QR Codes',
      x: contract.x,
      y: contract.y,
      width: contract.width,
      height: contract.height,
      binding: { source: 'generated', path: 'qr' },
    }),
    items: contract.items,
    labels: contract.items.map(item => item.label),
    metrics: contract.metrics,
  };
}

const collectAbsoluteBounds = (
  node: CanvasNode,
  offsetX = 0,
  offsetY = 0,
  parentVisible = true,
  output: Array<{ id: string; left: number; top: number; right: number; bottom: number }> = [],
) => {
  const isVisible = parentVisible && node.visible !== false;
  if (!isVisible) return output;

  const x = offsetX + node.x;
  const y = offsetY + node.y;
  if (node.type === 'line') {
    const stroke = Math.max(1, node.strokeWidth || 1);
    output.push({ id: node.id, left: x, top: y - stroke / 2, right: x + node.width, bottom: y + stroke / 2 });
  } else {
    output.push({ id: node.id, left: x, top: y, right: x + node.width, bottom: y + node.height });
  }

  if (node.type === 'group') {
    node.children.forEach(child => collectAbsoluteBounds(child, x, y, isVisible, output));
  }
  return output;
};

function page(id: string, name: string, nodes: CanvasNode[]): CanvasPage {
  const overflowNodeIds = nodes
    .flatMap(node => collectAbsoluteBounds(node))
    .filter(bounds => (
      bounds.left < 0
      || bounds.top < 0
      || bounds.right > A4_WIDTH_PX
      || bounds.bottom > A4_HEIGHT_PX
    ))
    .map(bounds => bounds.id);
  return {
    id,
    name,
    width: A4_WIDTH_PX,
    height: A4_HEIGHT_PX,
    nodes,
    diagnostics: {
      overflow: overflowNodeIds.length > 0,
      overflowNodeIds,
    },
  };
}

function contactItems(resume: ResumeData): Array<{ icon: ContactIconName; text: string; path: string }> {
  const info = resume.personalInfo;
  return [
    clean(info.email) ? { icon: 'email' as const, text: clean(info.email), path: 'personalInfo.email' } : null,
    clean(info.phone) ? { icon: 'phone' as const, text: clean(info.phone), path: 'personalInfo.phone' } : null,
    clean(info.whatsappPhone) ? { icon: 'whatsapp' as const, text: clean(info.whatsappPhone), path: 'personalInfo.whatsappPhone' } : null,
    clean(info.address) ? { icon: 'location' as const, text: clean(info.address), path: 'personalInfo.address' } : null,
    info.age ? { icon: 'age' as const, text: `${clean(info.age)} anos`, path: 'personalInfo.age' } : null,
    clean(info.maritalStatus) ? { icon: 'marital' as const, text: clean(info.maritalStatus), path: 'personalInfo.maritalStatus' } : null,
    info.cnh && info.cnh !== 'Não possuo' ? { icon: 'cnh' as const, text: `CNH: ${clean(info.cnh)}`, path: 'personalInfo.cnh' } : null,
  ].filter(Boolean) as Array<{ icon: ContactIconName; text: string; path: string }>;
}

interface FlowBlock {
  nodes: CanvasNode[];
  height: number;
  section?: string;
  kind?: 'sectionHeader' | 'item' | 'text';
  keepWithNext?: boolean;
  splittable?: boolean;
  gapAfter?: number;
}

const measureBlockHeight = (nodes: CanvasNode[], top: number) => (
  Math.max(...nodes.map(node => node.y + node.height)) - top
);

const isRightAlignedMetaNode = (node: CanvasNode) => (
  node.type === 'text' && (node.align === 'right' || node.id.includes('-date-'))
);

const minimumKeepWithNextHeight = (placedNodes: CanvasNode[], placedHeight: number) => {
  const textNodes = placedNodes.filter((node): node is CanvasTextNode => node.type === 'text');
  const top = Math.min(...placedNodes.map(node => node.y));
  const descNode = textNodes.find(node => node.id.includes('desc'));
  if (descNode) {
    const lineHeightPx = descNode.fontSize * descNode.lineHeight;
    return Math.min(placedHeight, (descNode.y - top) + lineHeightPx * 2);
  }
  if (textNodes.length === 1) {
    const lineHeightPx = textNodes[0].fontSize * textNodes[0].lineHeight;
    return Math.min(placedHeight, lineHeightPx * (textNodes[0].id === 'skills-text' ? 3 : 2));
  }
  return placedHeight;
};

const restackPlacedItemBlock = (nodes: CanvasNode[], spec: CanvasTemplateSpec, layoutRightLimit = A4_WIDTH_PX - spec.page.paddingX) => {
  const nextNodes = [...nodes];
  const replaceNode = (id: string, updater: (node: CanvasNode) => CanvasNode) => {
    const index = nextNodes.findIndex(node => node.id === id);
    if (index >= 0) nextNodes[index] = updater(nextNodes[index]);
  };
  const restackPair = (prefix: 'exp' | 'edu' | 'course', gapAfterTitle: number, gapAfterMeta = 4) => {
    const title = nextNodes.find(node => node.id.startsWith(`${prefix}-title-`));
    // Sem cargo preenchido nao existe no de titulo. Sair aqui deixava o bloco inteiro sem
    // reempilhamento: a data (alinhada a direita, x=574) e a descricao (largura cheia)
    // ficavam na mesma altura e os textos se sobrepunham de verdade.
    const anchor = title || nextNodes.find(node => node.id.startsWith(`${prefix}-date-`));
    if (!anchor) return;
    const suffix = anchor.id.replace(/^[a-z]+-(?:title|date)-/, '');
    const date = nextNodes.find(node => node.id === `${prefix}-date-${suffix}`);
    const metaId = prefix === 'exp' ? `${prefix}-company-${suffix}` : `${prefix}-school-${suffix}`;
    const descId = `${prefix}-desc-${suffix}`;
    const titleRowBottom = Math.max(title ? nodeBottom(title) : 0, date ? nodeBottom(date) : 0);
    replaceNode(metaId, node => ({ ...node, y: titleRowBottom + gapAfterTitle }));
    const meta = nextNodes.find(node => node.id === metaId);
    // Sem empresa preenchida nao existe no `meta`, e antes a descricao ficava na altura de
    // construcao — que so considera o titulo. Quando a data ocupava duas linhas ela descia
    // sobre a descricao, que e de largura cheia, e os textos colidiam de fato.
    replaceNode(descId, node => ({
      ...node,
      y: meta ? nodeBottom(meta) + gapAfterMeta : titleRowBottom + gapAfterTitle,
    }));
  };

  restackPair('exp', 4, 4);
  restackPair('edu', 5);
  restackPair('course', 5);

  const languageLabels = nextNodes
    .filter((node): node is CanvasTextNode => node.type === 'text' && /^languages-text-\d+-label$/.test(node.id))
    .sort((a, b) => {
      const aIndex = Number(a.id.match(/^languages-text-(\d+)-label$/)?.[1] || 0);
      const bIndex = Number(b.id.match(/^languages-text-(\d+)-label$/)?.[1] || 0);
      return aIndex - bIndex;
    });
  if (languageLabels.length > 0) {
    let cursorX = spec.page.paddingX;
    let cursorY = Math.min(...languageLabels.map(node => node.y));
    let rowHeight = 0;
    const maxRight = layoutRightLimit;
    const languageGap = 28;
    languageLabels.forEach(label => {
      const index = label.id.match(/^languages-text-(\d+)-label$/)?.[1];
      if (index === undefined) return;
      const value = nextNodes.find((node): node is CanvasTextNode => node.type === 'text' && node.id === `languages-text-${index}-value`);
      const naturalWidth = label.width + (value ? LANGUAGE_LABEL_VALUE_GAP_PX + value.width : 0);
      if (cursorX > spec.page.paddingX && cursorX + naturalWidth > maxRight) {
        cursorX = spec.page.paddingX;
        cursorY += rowHeight + 6;
        rowHeight = 0;
      }
      const rowAvailableWidth = maxRight - cursorX;
      const shouldStackValue = Boolean(value)
        && (naturalWidth > rowAvailableWidth
          || label.height > spec.typography.body.lineHeightPx + 2
          || (value?.height || 0) > spec.typography.body.lineHeightPx + 2);
      replaceNode(label.id, node => ({ ...node, x: cursorX, y: cursorY }));
      if (value) {
        replaceNode(value.id, node => ({
          ...node,
          x: shouldStackValue ? cursorX : cursorX + label.width + LANGUAGE_LABEL_VALUE_GAP_PX,
          y: shouldStackValue ? cursorY + label.height + 2 : cursorY,
        }));
      }
      const itemHeight = shouldStackValue && value
        ? label.height + 2 + value.height
        : Math.max(label.height, value?.height || 0);
      const itemWidth = shouldStackValue ? rowAvailableWidth : naturalWidth;
      rowHeight = Math.max(rowHeight, itemHeight);
      cursorX += itemWidth + languageGap;
    });
  }

  const skillBackgrounds = nextNodes
    .filter(node => node.type === 'rect' && /^skills-pill-bg-\d+$/.test(node.id))
    .sort((a, b) => {
      const aIndex = Number(a.id.match(/^skills-pill-bg-(\d+)$/)?.[1] || 0);
      const bIndex = Number(b.id.match(/^skills-pill-bg-(\d+)$/)?.[1] || 0);
      return aIndex - bIndex;
    });
  if (skillBackgrounds.length > 0) {
    const leftX = spec.page.paddingX;
    const maxRight = Math.max(leftX + 120, layoutRightLimit);
    const maxChipWidth = Math.max(1, maxRight - leftX);
    let cursorX = leftX;
    let cursorY = Math.min(...skillBackgrounds.map(node => node.y));
    let rowHeight = spec.skillPill.height;

    skillBackgrounds.forEach(background => {
      const index = background.id.match(/^skills-pill-bg-(\d+)$/)?.[1];
      if (index === undefined) return;
      const text = nextNodes.find((node): node is CanvasTextNode => node.type === 'text' && node.id === `skills-pill-text-${index}`);
      const rawText = text ? (text.rawText || text.text.replace(/\n/g, ' ')) : '';
      const naturalWidth = Math.min(
        maxChipWidth,
        Math.ceil(measureCanvasText(rawText, spec.skillPill.fontSize, '600', spec.fontFamily))
          + SKILL_PILL_TEXT_RENDER_BUFFER_PX
          + spec.skillPill.paddingX * 2,
      );

      if (cursorX > leftX && cursorX + naturalWidth > maxRight) {
        cursorX = leftX;
        cursorY += rowHeight + spec.skillPill.gapY;
        rowHeight = spec.skillPill.height;
      }

      const chipWidth = Math.max(1, Math.min(naturalWidth, maxRight - cursorX));
      const measuredText = text
        ? reflowTextNode({
          ...text,
          x: cursorX,
          y: cursorY,
          width: chipWidth,
          height: spec.skillPill.lineHeightPx,
          rawText,
          text: rawText,
          align: 'center',
          verticalAlign: 'middle',
          lineHeight: spec.skillPill.lineHeightPx / spec.skillPill.fontSize,
        })
        : null;
      const chipHeight = Math.max(
        spec.skillPill.height,
        (measuredText?.height || spec.skillPill.lineHeightPx) + SKILL_PILL_VERTICAL_PADDING_PX * 2,
      );

      replaceNode(background.id, node => ({
        ...node,
        x: cursorX,
        y: cursorY,
        width: chipWidth,
        height: chipHeight,
      }));
      if (measuredText) {
        replaceNode(measuredText.id, () => ({
          ...measuredText,
          x: cursorX,
          y: cursorY,
          width: chipWidth,
          height: chipHeight,
          layout: {
            ...measuredText.layout,
            overflow: measuredText.layout.measuredHeight > chipHeight + 1,
          },
        }));
      }

      rowHeight = Math.max(rowHeight, chipHeight);
      cursorX += chipWidth + spec.skillPill.gapX;
    });
  }

  return nextNodes;
};

function placeBlockAt(block: FlowBlock, y: number, spec: CanvasTemplateSpec, qrNode?: CanvasQrGroupNode | null) {
  const blockTop = Math.min(...block.nodes.map(node => node.y));
  const deltaY = y - blockTop;
  const fullWidthNodes = restackPlacedItemBlock(block.nodes.map(original => {
    // Todo posicionamento parte da geometria natural. Um bloco que ja passou pela coluna do QR
    // carrega a largura reduzida; recuperar aqui devolve a largura cheia quando o bloco cai
    // numa pagina sem cartao, e faz a restricao abaixo recalcular do zero quando ainda houver.
    const node = original.qrUnrestricted
      ? { ...original, x: original.qrUnrestricted.x, width: original.qrUnrestricted.width, qrUnrestricted: undefined }
      : original;
    if (node.type === 'text') return reflowTextNode({ ...node, y: node.y + deltaY });
    return { ...node, y: node.y + deltaY } as CanvasNode;
  }), spec);
  const fullHeight = Math.max(block.kind === 'sectionHeader' ? block.height : 0, measureBlockHeight(fullWidthNodes, y));

  if (!qrNode) return { nodes: fullWidthNodes, height: fullHeight, usesQrColumn: false };

  const qrSafeTop = qrNode.metrics.safeZone.top;
  const qrSafeBottom = qrNode.metrics.safeZone.bottom;
  const overlapsQrBand = y < qrSafeBottom && y + fullHeight > qrSafeTop;
  if (!overlapsQrBand) return { nodes: fullWidthNodes, height: fullHeight, usesQrColumn: false };

  const leftX = spec.page.paddingX;
  const maxRight = qrNode.metrics.safeZone.left;
  const availableWidth = Math.max(220, maxRight - leftX);
  const rightMetaNodes = fullWidthNodes.filter(isRightAlignedMetaNode) as CanvasTextNode[];
  const restrictedNodes = restackPlacedItemBlock(fullWidthNodes.map(node => {
    const nodeBottom = node.y + Math.max(node.height, node.type === 'line' ? node.strokeWidth : 1);
    const nodeOverlapsQrBand = node.y < qrSafeBottom && nodeBottom > qrSafeTop;
    const matchingMeta = node.type === 'text'
      ? rightMetaNodes.find(meta => Math.abs(meta.y - node.y) < 2 && meta.id !== node.id)
      : null;
    const matchingMetaBottom = matchingMeta ? matchingMeta.y + matchingMeta.height : 0;
    const rowOverlapsQrBand = Boolean(matchingMeta && matchingMeta.y < qrSafeBottom && matchingMetaBottom > qrSafeTop);
    if (!nodeOverlapsQrBand && !rowOverlapsQrBand) return node;
    if (node.id.startsWith('skills-pill-')) return node;
    if (node.x < leftX || (node.x >= qrNode.x && !isRightAlignedMetaNode(node))) return node;

    // Guarda a geometria natural para que a continuacao do bloco possa voltar a largura
    // cheia numa pagina onde o cartao de QR nao existe.
    const natural = node.qrUnrestricted ?? { x: node.x, width: node.width };

    if (node.type === 'line' && node.x === leftX) {
      return { ...node, qrUnrestricted: natural, width: Math.min(node.width, availableWidth) };
    }

    if (node.type !== 'text') return node;

    if (isRightAlignedMetaNode(node)) {
      const nextX = Math.min(node.x, maxRight - node.width);
      return reflowTextNode({ ...node, qrUnrestricted: natural, x: Math.max(leftX, nextX), width: Math.min(node.width, availableWidth) });
    }

    const matchingMetaX = matchingMeta ? Math.max(leftX, Math.min(matchingMeta.x, maxRight - matchingMeta.width)) : null;
    const rowRightLimit = matchingMetaX !== null ? matchingMetaX - 12 : maxRight;
    const wrapSafety = node.id.startsWith('skills-text') ? INLINE_SKILL_TEXT_WRAP_BUFFER_PX : 0;
    const nextWidth = Math.max(1, Math.min(node.width, rowRightLimit - node.x, availableWidth - Math.max(0, node.x - leftX)) - wrapSafety);
    return reflowTextNode({ ...node, qrUnrestricted: natural, width: nextWidth });
  }), spec, maxRight);

  return {
    nodes: restrictedNodes,
    height: Math.max(block.kind === 'sectionHeader' ? block.height : 0, measureBlockHeight(restrictedNodes, y)),
    usesQrColumn: true,
  };
}

function cloneTextFragment(node: CanvasTextNode, rawText: string, id: string, y: number): CanvasTextNode {
  return reflowTextNode({
    ...node,
    id,
    name: id === node.id ? node.name : `${node.name} continuação`,
    y,
    rawText,
    text: rawText,
    height: 0,
  });
}

function cloneTextLinesFragment(node: CanvasTextNode, lines: string[], id: string, y: number): CanvasTextNode {
  const lineHeightPx = node.fontSize * node.lineHeight;
  const text = lines.join('\n');
  const measuredHeight = lineHeightPx * lines.length + CANVAS_TEXT_RENDER_SAFETY_PX;
  return {
    ...node,
    id,
    name: id === node.id ? node.name : `${node.name} continuação`,
    y,
    rawText: text,
    text,
    preserveLineBreaks: true,
    height: measuredHeight,
    layout: {
      lines,
      overflow: false,
      measuredHeight,
    },
  };
}

/**
 * Reparte o texto de um no na `cutLine`, devolvendo os dois pedacos com as quebras de linha do
 * usuario preservadas.
 *
 * Antes o corte era `renderedLines.join(' ')`, que tratava quebra do usuario e quebra do wrap
 * como a mesma coisa: 16 bullets separados por `\n` atravessando a virada de pagina voltavam
 * como um paragrafo unico e corrido. Aqui as linhas renderizadas sao reagrupadas pelos
 * paragrafos de origem, entao os `\n` sobrevivem — e o texto continua sendo remontado como
 * `rawText`, o que mantem o fragmento reenquadravel se a largura mudar (coluna do QR).
 */
function splitRawTextAtLine(node: CanvasTextNode, cutLine: number, expectedLineCount: number): { first: string; rest: string } | null {
  const rawText = String(node.rawText ?? node.text ?? '');
  // `preserveLineBreaks` faz o `reflowTextNode` nao quebrar o texto: nesse caso cada `\n` ja e
  // uma linha e nao ha nada a reagrupar.
  const { lines, paragraphStarts } = node.preserveLineBreaks
    ? (() => {
      const porQuebra = rawText.replace(/\r\n/g, '\n').split('\n');
      return { lines: porQuebra, paragraphStarts: porQuebra.map((_, indice) => indice) };
    })()
    : wrapCanvasTextWithParagraphs(
      rawText,
      node.width,
      node.fontSize,
      node.fontWeight,
      node.fontFamily,
      node.letterSpacing || 0,
      node.align === 'justify' ? CANVAS_JUSTIFIED_TEXT_WRAP_SAFETY_PX : CANVAS_TEXT_WRAP_SAFETY_PX,
      node.align === 'justify' ? justifiedWrapWidthSafetyFactor(node.fontFamily, rawText) : CANVAS_TEXT_WRAP_WIDTH_SAFETY_FACTOR,
    );

  // Se a requebra nao reproduzir exatamente o layout do no, `cutLine` apontaria para outra
  // linha. Melhor devolver null e deixar o caminho antigo agir do que cortar no lugar errado.
  if (lines.length !== expectedLineCount) return null;
  if (cutLine <= 0 || cutLine >= lines.length) return null;

  // Reagrupa as linhas em paragrafos, cortando em `cutLine`.
  const paragraphosAte: string[][] = [];
  const paragraphosApos: string[][] = [];
  for (let indice = 0; indice < paragraphStarts.length; indice += 1) {
    const inicio = paragraphStarts[indice];
    const fim = indice + 1 < paragraphStarts.length ? paragraphStarts[indice + 1] : lines.length;
    const doParagrafo = lines.slice(inicio, fim);
    if (fim <= cutLine) {
      paragraphosAte.push(doParagrafo);
    } else if (inicio >= cutLine) {
      paragraphosApos.push(doParagrafo);
    } else {
      // O paragrafo atravessa o corte: parte dele fica em cada pagina.
      paragraphosAte.push(doParagrafo.slice(0, cutLine - inicio));
      paragraphosApos.push(doParagrafo.slice(cutLine - inicio));
    }
  }

  const montar = (grupos: string[][]) => grupos
    .map(linhas => linhas.join(' ').replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '');

  const first = montar(paragraphosAte);
  const rest = montar(paragraphosApos);
  return first && rest ? { first, rest } : null;
}

function splitPlacedBlock(block: FlowBlock, placedNodes: CanvasNode[], limit: number, spec: CanvasTemplateSpec): { first: FlowBlock; rest: FlowBlock } | null {
  if (!block.splittable) return null;
  const textNodes = placedNodes.filter((node): node is CanvasTextNode => node.type === 'text');
  const splitNode = textNodes.find(node => node.id.includes('desc')) || (textNodes.length === 1 ? textNodes[0] : null);

  if (splitNode) {
    const lineHeightPx = splitNode.fontSize * splitNode.lineHeight;
    const availableLines = Math.floor((limit - splitNode.y - CANVAS_TEXT_RENDER_SAFETY_PX) / lineHeightPx);
    const renderedLines = String(splitNode.text || '').split('\n');
    if (availableLines < 2 || renderedLines.length <= availableLines) return null;

    const firstLines = renderedLines.slice(0, availableLines);
    const restLines = renderedLines.slice(availableLines);
    // Corte por paragrafo do texto original: `join(' ')` das linhas renderizadas apagaria as
    // quebras que o usuario escreveu.
    const porParagrafo = splitRawTextAtLine(splitNode, availableLines, renderedLines.length);
    const firstRawText = porParagrafo?.first ?? firstLines.join(' ');
    const restRawText = porParagrafo?.rest ?? restLines.join(' ');
    if (!firstRawText || !restRawText) return null;

    const firstText = splitNode.id.startsWith('skills-text')
      ? cloneTextLinesFragment(splitNode, firstLines, splitNode.id, splitNode.y)
      : cloneTextFragment(splitNode, firstRawText, splitNode.id, splitNode.y);
    const firstNodes = placedNodes.map(node => node.id === splitNode.id ? firstText : node);
    const firstTop = Math.min(...firstNodes.map(node => node.y));
    const firstHeight = measureBlockHeight(firstNodes, firstTop);

    const restText = splitNode.id.startsWith('skills-text')
      ? cloneTextLinesFragment(splitNode, restLines, `${splitNode.id}-cont-${Math.abs(restRawText.length)}`, 0)
      : cloneTextFragment(splitNode, restRawText, `${splitNode.id}-cont-${Math.abs(restRawText.length)}`, 0);
    return {
      first: {
        ...block,
        nodes: firstNodes,
        height: firstHeight,
        keepWithNext: false,
      },
      rest: {
        section: block.section,
        kind: 'text',
        splittable: true,
        nodes: [restText],
        // `placeBlockAt` recalcula por `measureBlockHeight` e ignora `block.height` para tudo
        // que nao e `sectionHeader`, entao somar `itemGap` aqui so induzia a erro.
        height: restText.height,
      },
    };
  }

  if (block.section !== 'languages' && !(block.section === 'skills' && block.kind === 'item')) return null;

  const groupKeyForNode = (node: CanvasNode) => {
    const languageMatch = /^languages-text-(\d+)-/.exec(node.id);
    if (languageMatch) return `language-${languageMatch[1]}`;
    const skillMatch = /^skills-pill-(?:bg|text)-(\d+)/.exec(node.id);
    if (skillMatch) return `skill-${skillMatch[1]}`;
    return `${Math.round(node.y)}-${node.id}`;
  };
  const groups = new Map<string, CanvasNode[]>();
  placedNodes.forEach(node => {
    const key = groupKeyForNode(node);
    groups.set(key, [...(groups.get(key) || []), node]);
  });
  const orderedGroups = Array.from(groups.values())
    .map(nodes => ({
      nodes,
      top: Math.min(...nodes.map(node => node.y)),
      bottom: Math.max(...nodes.map(nodeBottom)),
    }))
    .sort((a, b) => a.top - b.top);
  // Corte por prefixo: `filter` + `slice(length)` so seria equivalente se o predicado valesse
  // para um prefixo. Grupos da mesma linha tem o mesmo `top` e alturas diferentes (idioma com
  // valor empilhado, chip que quebra em duas linhas); com um grupo alto antes de um baixo na
  // ultima linha que cabe, o baixo entrava em `first` **e** em `rest` e o alto sumia.
  const primeiroQueNaoCabe = orderedGroups.findIndex(group => group.bottom > limit);
  const corte = primeiroQueNaoCabe === -1 ? orderedGroups.length : primeiroQueNaoCabe;
  if (corte === 0 || corte === orderedGroups.length) return null;

  const firstGroups = orderedGroups.slice(0, corte);
  const restGroups = orderedGroups.slice(corte);
  const firstNodes = firstGroups.flatMap(group => group.nodes);
  const restNodes = restGroups.flatMap(group => group.nodes);
  const firstTop = Math.min(...firstNodes.map(node => node.y));
  const restTop = Math.min(...restNodes.map(node => node.y));
  const normalizedRestNodes = restNodes.map(node => ({ ...node, y: node.y - restTop } as CanvasNode));

  return {
    first: {
      ...block,
      nodes: firstNodes,
      height: measureBlockHeight(firstNodes, firstTop),
      keepWithNext: false,
    },
    rest: {
      ...block,
      nodes: normalizedRestNodes,
      height: measureBlockHeight(normalizedRestNodes, 0),
      keepWithNext: false,
      splittable: true,
    },
  };
}

function sectionHeader(id: string, title: string, y: number, color: string, spec: CanvasTemplateSpec): FlowBlock {
  const displayTitle = id === 'skills' ? 'Habilidades e Compet\u00eancias' : title;
  const titleFill = spec.typography.section.fill === 'theme' ? getReadableAccentColor(color) : spec.typography.section.fill;
  const ruleY = y + spec.typography.section.lineHeightPx + 6;
  const nodes: CanvasNode[] = [
    textNode({
      id: `${id}-title`,
      name: displayTitle,
      x: spec.page.paddingX,
      y,
      width: A4_WIDTH_PX - spec.page.paddingX * 2,
      fontFamily: spec.fontFamily,
      fontSize: spec.typography.section.size,
      fontWeight: '700',
      fill: titleFill,
      lineHeight: spec.typography.section.lineHeightPx / spec.typography.section.size,
      text: displayTitle.toUpperCase(),
      binding: { source: 'generated', path: `sections.${id}.title` },
    }),
  ];
  if (spec.typography.section.underline) {
    nodes.push(lineNode({ id: `${id}-rule`, name: `${displayTitle} rule`, x: spec.page.paddingX, y: ruleY, width: A4_WIDTH_PX - spec.page.paddingX * 2, stroke: '#d1d5db', strokeWidth: 1 }));
  }
  return {
    height: spec.body.sectionGap,
    section: id,
    kind: 'sectionHeader',
    keepWithNext: true,
    gapAfter: 0,
    nodes,
  };
}

const SECTION_TITLES: Record<string, string> = {
  summary: 'Resumo Profissional',
  experience: 'Experi\u00eancia Profissional',
  education: 'Forma\u00e7\u00e3o Acad\u00eamica',
  courses: 'Cursos Complementares',
  languages: 'Idiomas',
  skills: 'Habilidades e Compet\u00eancias',
};

function makeTextBlock(id: string, rawText: string, y: number, spec: CanvasTemplateSpec, options: Partial<CanvasTextNode> & { x?: number; width?: number; binding?: CanvasBinding }): CanvasTextNode {
  return textNode({
    id,
    name: options.name || id,
    x: options.x ?? spec.page.paddingX,
    y,
    width: options.width ?? A4_WIDTH_PX - spec.page.paddingX * 2,
    fontFamily: options.fontFamily || spec.fontFamily,
    fontSize: options.fontSize || spec.typography.body.size,
    fontWeight: options.fontWeight || '400',
    fill: options.fill || spec.typography.body.fill,
    lineHeight: options.lineHeight || spec.typography.body.lineHeightPx / spec.typography.body.size,
    align: options.align || 'left',
    verticalAlign: options.verticalAlign,
    letterSpacing: options.letterSpacing,
    preserveLineBreaks: options.preserveLineBreaks,
    text: rawText,
    binding: options.binding,
  });
}

function makeSkillPillBlock(skills: string[], y: number, spec: CanvasTemplateSpec): FlowBlock {
  const nodes: CanvasNode[] = [];
  const maxWidth = A4_WIDTH_PX - spec.page.paddingX * 2;
  if (spec.skillPill.mode === 'inline') {
    const text = skills.join(INLINE_SKILL_SEPARATOR);
    const measuredNode = makeTextBlock('skills-text', text, y, spec, {
      name: 'Habilidades',
      width: Math.max(220, maxWidth - INLINE_SKILL_TEXT_WRAP_BUFFER_PX),
      lineHeight: spec.typography.body.lineHeightPx / spec.typography.body.size,
      binding: { source: 'resume', path: 'skills' },
    });
    const node = {
      ...measuredNode,
      text: measuredNode.text.replace(/[ \t]*\u2022[ \t]*/g, INLINE_SKILL_SEPARATOR),
      width: maxWidth,
    };
    return {
      section: 'skills',
      kind: 'text',
      splittable: true,
      nodes: [node],
      height: node.height,
      gapAfter: 10,
    };
  }
  let cursorX = spec.page.paddingX;
  let cursorY = y;
  let rowBottom = y;
  let currentRowHeight = spec.skillPill.height;

  skills.forEach((skill, index) => {
    const textWidth = Math.ceil(measureCanvasText(skill, spec.skillPill.fontSize, '600', spec.fontFamily));
    const chipWidth = Math.min(maxWidth, textWidth + SKILL_PILL_TEXT_RENDER_BUFFER_PX + spec.skillPill.paddingX * 2);
    if (cursorX > spec.page.paddingX && cursorX + chipWidth > spec.page.paddingX + maxWidth) {
      cursorX = spec.page.paddingX;
      cursorY += currentRowHeight + spec.skillPill.gapY;
      currentRowHeight = spec.skillPill.height;
    }

    const measuringText = textNode({
      id: `skills-pill-text-${index}`,
      name: `Habilidade ${index + 1} texto`,
      x: cursorX,
      y: 0,
      width: chipWidth,
      height: spec.skillPill.lineHeightPx,
      fontFamily: spec.fontFamily,
      fontSize: spec.skillPill.fontSize,
      fontWeight: '600',
      fill: spec.skillPill.textFill,
      lineHeight: spec.skillPill.lineHeightPx / spec.skillPill.fontSize,
      align: 'center',
      verticalAlign: 'middle',
      text: skill,
      binding: { source: 'resume', path: `skills.${index}` },
    });
    const chipHeight = Math.max(spec.skillPill.height, measuringText.height + SKILL_PILL_VERTICAL_PADDING_PX * 2);
    const text = {
      ...measuringText,
      x: cursorX,
      y: cursorY,
      width: chipWidth,
      height: chipHeight,
      align: 'center' as const,
      verticalAlign: 'middle' as const,
      layout: {
        ...measuringText.layout,
        overflow: measuringText.layout.measuredHeight > chipHeight + 1,
      },
    };

    nodes.push(rectNode({
      id: `skills-pill-bg-${index}`,
      name: `Habilidade ${index + 1}`,
      x: cursorX,
      y: cursorY,
      width: chipWidth,
      height: chipHeight,
      fill: spec.skillPill.fill,
      cornerRadius: spec.skillPill.radius,
      binding: { source: 'resume', path: `skills.${index}` },
    }));
    nodes.push(text);

    currentRowHeight = Math.max(currentRowHeight, chipHeight);
    rowBottom = Math.max(rowBottom, cursorY + chipHeight);
    cursorX += chipWidth + spec.skillPill.gapX;
  });

    return {
      section: 'skills',
      kind: 'item',
      splittable: true,
      nodes,
      height: rowBottom - y,
      gapAfter: 10,
  };
}

function makeLanguageInlineBlock(languages: Array<{ id?: string; language?: string; proficiency?: string }>, y: number, spec: CanvasTemplateSpec): FlowBlock {
  const nodes: CanvasNode[] = [];
  const maxRight = A4_WIDTH_PX - spec.page.paddingX;
  let cursorX = spec.page.paddingX;
  let cursorY = y;
  let rowBottom = y;
  let currentRowHeight = spec.typography.body.lineHeightPx;
  const gap = 28;

  languages.forEach((language, index) => {
    const value = clean(language.proficiency);
    const label = value ? `${clean(language.language)}:` : clean(language.language);
    const measuredLabelWidth = Math.ceil(measureCanvasTextForWrap(label, spec.typography.body.size, '700', spec.fontFamily)) + LANGUAGE_LABEL_RENDER_BUFFER_PX + CANVAS_TEXT_WRAP_SAFETY_PX;
    const measuredValueWidth = Math.ceil(measureCanvasText(value, spec.typography.body.size, '400', spec.fontFamily)) + LANGUAGE_VALUE_RENDER_BUFFER_PX;
    const naturalItemWidth = measuredLabelWidth + LANGUAGE_LABEL_VALUE_GAP_PX + measuredValueWidth;

    if (cursorX > spec.page.paddingX && cursorX + naturalItemWidth > maxRight) {
      cursorX = spec.page.paddingX;
      cursorY += currentRowHeight + 6;
      currentRowHeight = spec.typography.body.lineHeightPx;
    }

    const rowAvailableWidth = maxRight - cursorX;
    const labelWidth = Math.min(measuredLabelWidth, rowAvailableWidth);
    const sameLineValueX = cursorX + labelWidth + LANGUAGE_LABEL_VALUE_GAP_PX;
    const sameLineValueWidth = Math.max(1, Math.min(measuredValueWidth, maxRight - sameLineValueX));
    const shouldStackValue = Boolean(value)
      && (sameLineValueWidth < Math.min(80, measuredValueWidth) || naturalItemWidth > rowAvailableWidth);
    const labelNode = textNode({
      id: `languages-text-${index}-label`,
      name: `Idioma ${index + 1}`,
      x: cursorX,
      y: cursorY,
      width: labelWidth,
      height: spec.typography.body.lineHeightPx,
      fontFamily: spec.fontFamily,
      fontSize: spec.typography.body.size,
      fontWeight: '700',
      fill: spec.typography.body.fill,
      lineHeight: spec.typography.body.lineHeightPx / spec.typography.body.size,
      text: label,
      binding: resumeBinding(`languages.${index}.language`, language.id),
    });
    const valueX = shouldStackValue ? cursorX : sameLineValueX;
    const valueY = shouldStackValue ? cursorY + labelNode.height + 2 : cursorY;
    const valueWidth = shouldStackValue ? rowAvailableWidth : sameLineValueWidth;
    const valueNode = textNode({
      id: `languages-text-${index}-value`,
      name: `Idioma ${index + 1} nivel`,
      x: valueX,
      y: valueY,
      width: valueWidth,
      height: spec.typography.body.lineHeightPx,
      fontFamily: spec.fontFamily,
      fontSize: spec.typography.body.size,
      fontWeight: '400',
      fill: spec.typography.body.fill,
      lineHeight: spec.typography.body.lineHeightPx / spec.typography.body.size,
      text: value,
      binding: resumeBinding(`languages.${index}.proficiency`, language.id),
    });
    nodes.push(labelNode);
    if (value) nodes.push(valueNode);

    const itemHeight = Math.max(labelNode.y + labelNode.height, value ? valueNode.y + valueNode.height : labelNode.y + labelNode.height) - cursorY;
    currentRowHeight = Math.max(currentRowHeight, itemHeight);
    rowBottom = Math.max(rowBottom, cursorY + itemHeight);
    const itemWidth = shouldStackValue ? rowAvailableWidth : labelWidth + LANGUAGE_LABEL_VALUE_GAP_PX + valueWidth;
    cursorX += itemWidth + gap;
  });

  return {
    section: 'languages',
    kind: 'item',
    splittable: true,
    nodes,
    height: rowBottom - y,
    gapAfter: 14,
  };
}

const nodeBottom = (node: CanvasNode) => node.y + Math.max(node.height, node.type === 'line' ? node.strokeWidth : 0);

const calculateHeaderMetrics = (nodes: CanvasNode[], spec: CanvasTemplateSpec, hasHeaderContent: boolean, layoutBottomOverride?: number) => {
  if (!hasHeaderContent) {
    return {
      headerHeight: 0,
      bodyStartY: spec.body.continuationTop,
    };
  }

  const contentNodes = nodes.filter(node => node.id !== 'header-bg');
  const renderedBottom = Math.max(0, ...contentNodes.map(nodeBottom));
  const layoutBottom = layoutBottomOverride ?? renderedBottom;
  const defaultGapAfterHeader = Math.max(0, spec.body.startY - spec.header.height);
  const bottomPadding = spec.header.kind === 'band' ? 7 : 0;
  const headerRule = nodes.find(node => node.id === 'header-rule' && node.type === 'line');
  const headerRuleBottomPadding = headerRule ? headerRule.y + 28 : 0;
  const measuredHeight = spec.header.kind === 'band'
    ? Math.max(headerRuleBottomPadding, renderedBottom + bottomPadding)
    : layoutBottom + bottomPadding;
  const minimalistBodyStartY = spec.header.kind === 'minimal' && headerRule
    ? headerRule.y + 21
    : null;
  const bodyStartY = minimalistBodyStartY ?? measuredHeight + defaultGapAfterHeader;
  const headerHeight = minimalistBodyStartY === null
    ? measuredHeight
    : Math.max(0, bodyStartY - defaultGapAfterHeader);

  return {
    headerHeight,
    bodyStartY,
  };
};

function buildTemplateFlow(resume: ResumeData, theme: string, startY: number, spec: CanvasTemplateSpec): FlowBlock[] {
  const blocks: FlowBlock[] = [];

  if (clean(resume.summary)) {
    blocks.push(sectionHeader('summary', 'Resumo Profissional', 0, theme, spec));
    const summary = makeTextBlock('summary-text', multiline(resume.summary), 0, spec, {
      name: 'Resumo',
      lineHeight: 1.45,
      align: 'justify',
      binding: { source: 'resume', path: 'summary' },
    });
    blocks.push({ section: 'summary', kind: 'text', splittable: true, nodes: [summary], height: summary.height, gapAfter: spec.body.itemGap });
  }

  const experiences = (resume.experiences || [])
    .filter(exp => clean(exp.jobTitle) || clean(exp.company) || clean(exp.description))
    .slice(0, MAX_PROFESSIONAL_EXPERIENCES);
  if (experiences.length) {
    blocks.push(sectionHeader('experience', SECTION_TITLES.experience, 0, theme, spec));
    experiences.forEach((experience, index) => {
      const titleText = clean(experience.jobTitle) || clean(experience.company);
      const companyText = clean(experience.jobTitle)
        ? [experience.company, experience.location].map(clean).filter(Boolean).join(' - ')
        : clean(experience.location);
      const dateText = [experience.startDate, experience.endDate].map(clean).filter(Boolean).join(' - ');
      const descriptionText = multiline(experience.description);
      const nodes: CanvasNode[] = [];
      let cursorY = 0;

      if (titleText) {
        const title = makeTextBlock(`exp-title-${index}`, titleText, cursorY, spec, {
        name: 'Cargo',
        width: 470,
        fontSize: spec.typography.itemTitle.size,
        fontWeight: '700',
        fill: spec.typography.itemTitle.fill,
        lineHeight: spec.typography.itemTitle.lineHeightPx / spec.typography.itemTitle.size,
        binding: resumeBinding(clean(experience.jobTitle) ? `experiences.${index}.jobTitle` : `experiences.${index}.company`, experience.id),
      });
        nodes.push(title);
        cursorY = title.y + title.height + 4;
      }

      if (dateText) {
        nodes.push(makeTextBlock(`exp-date-${index}`, dateText, 0, spec, {
        name: 'Periodo',
        x: 574,
        width: 180,
        fontWeight: '400',
        fontSize: spec.typography.date.size,
        fill: spec.typography.date.fill,
        lineHeight: spec.typography.date.lineHeightPx / spec.typography.date.size,
        align: 'right',
        preserveLineBreaks: true,
        binding: resumeBinding(`experiences.${index}.dates`, experience.id),
        }));
      }

      if (companyText) {
        const company = makeTextBlock(`exp-company-${index}`, companyText, cursorY, spec, {
        name: 'Empresa',
        fill: spec.typography.muted.fill,
        lineHeight: spec.typography.muted.lineHeightPx / spec.typography.muted.size,
        binding: resumeBinding(`experiences.${index}.company`, experience.id),
      });
        nodes.push(company);
        cursorY = company.y + company.height + 4;
      }

      if (descriptionText) {
        const desc = makeTextBlock(`exp-desc-${index}`, descriptionText, cursorY, spec, {
        name: 'Descricao',
        fill: spec.typography.muted.fill,
        lineHeight: spec.typography.body.lineHeightPx / spec.typography.body.size,
        align: 'justify',
        binding: resumeBinding(`experiences.${index}.description`, experience.id),
      });
        nodes.push(desc);
      }

      if (nodes.length) {
        blocks.push({
          section: 'experience',
          kind: 'item',
          splittable: Boolean(descriptionText),
          nodes,
          height: measureBlockHeight(nodes, 0),
          gapAfter: descriptionText ? spec.body.itemGap : spec.body.compactItemGap,
        });
      }
    });
  }

  const education = (resume.education || []).filter(edu => clean(edu.degree) || clean(edu.institution));
  if (education.length) {
    blocks.push(sectionHeader('education', SECTION_TITLES.education, 0, theme, spec));
    education.forEach((edu, index) => {
      const primaryText = clean(edu.degree) || clean(edu.institution);
      const secondaryText = clean(edu.degree) ? clean(edu.institution) : '';
      const dateText = [edu.startDate, edu.endDate].map(clean).filter(Boolean).join(' - ');
      const nodes: CanvasNode[] = [];
      let cursorY = 0;

      if (primaryText) {
        const title = makeTextBlock(`edu-title-${index}`, primaryText, cursorY, spec, {
        name: 'Curso',
        width: 520,
        fontSize: spec.typography.itemTitle.size,
        fontWeight: '700',
        fill: spec.typography.itemTitle.fill,
        lineHeight: spec.typography.itemTitle.lineHeightPx / spec.typography.itemTitle.size,
        binding: resumeBinding(clean(edu.degree) ? `education.${index}.degree` : `education.${index}.institution`, edu.id),
      });
        nodes.push(title);
        cursorY = title.y + title.height + 5;
      }

      if (dateText) {
        nodes.push(makeTextBlock(`edu-date-${index}`, dateText, 0, spec, {
        name: 'Periodo',
        x: 574,
        width: 180,
        fontSize: spec.typography.date.size,
        fill: spec.typography.date.fill,
        lineHeight: spec.typography.date.lineHeightPx / spec.typography.date.size,
        align: 'right',
        preserveLineBreaks: true,
        binding: resumeBinding(`education.${index}.dates`, edu.id),
        }));
      }

      if (secondaryText) {
        nodes.push(makeTextBlock(`edu-school-${index}`, secondaryText, cursorY, spec, {
        name: 'Instituicao',
        fill: spec.typography.muted.fill,
        lineHeight: spec.typography.muted.lineHeightPx / spec.typography.muted.size,
        binding: resumeBinding(`education.${index}.institution`, edu.id),
        }));
      }

      if (nodes.length) {
        blocks.push({ section: 'education', kind: 'item', nodes, height: measureBlockHeight(nodes, 0), gapAfter: spec.body.compactItemGap });
      }
    });
  }

  const courses = (resume.courses || []).filter(course => clean(course.name) || clean(course.institution));
  if (courses.length) {
    blocks.push(sectionHeader('courses', 'Cursos Complementares', 0, theme, spec));
    courses.forEach((course, index) => {
      const primaryText = clean(course.name) || clean(course.institution);
      const secondaryText = clean(course.name) ? clean(course.institution) : '';
      const dateText = clean(course.completionDate);
      const nodes: CanvasNode[] = [];
      let cursorY = 0;

      if (primaryText) {
        const title = makeTextBlock(`course-title-${index}`, primaryText, cursorY, spec, {
        name: 'Curso complementar',
        width: 520,
        fontSize: spec.typography.itemTitle.size,
        fontWeight: '700',
        fill: spec.typography.itemTitle.fill,
        lineHeight: spec.typography.itemTitle.lineHeightPx / spec.typography.itemTitle.size,
        binding: resumeBinding(clean(course.name) ? `courses.${index}.name` : `courses.${index}.institution`, course.id),
      });
        nodes.push(title);
        cursorY = title.y + title.height + 5;
      }

      if (dateText) {
        nodes.push(makeTextBlock(`course-date-${index}`, dateText, 0, spec, {
        name: 'Ano',
        x: 650,
        width: 104,
        fontSize: spec.typography.date.size,
        fill: spec.typography.date.fill,
        lineHeight: spec.typography.date.lineHeightPx / spec.typography.date.size,
        align: 'right',
        preserveLineBreaks: true,
        binding: resumeBinding(`courses.${index}.completionDate`, course.id),
        }));
      }

      if (secondaryText) {
        nodes.push(makeTextBlock(`course-school-${index}`, secondaryText, cursorY, spec, {
        name: 'Instituicao',
        fill: spec.typography.muted.fill,
        lineHeight: spec.typography.muted.lineHeightPx / spec.typography.muted.size,
        binding: resumeBinding(`courses.${index}.institution`, course.id),
        }));
      }

      if (nodes.length) {
        blocks.push({ section: 'courses', kind: 'item', splittable: false, nodes, height: measureBlockHeight(nodes, 0), gapAfter: spec.body.compactItemGap });
      }
    });
  }

  const languages = (resume.languages || []).filter(lang => clean(lang.language));
  if (languages.length) {
    blocks.push(sectionHeader('languages', 'Idiomas', 0, theme, spec));
    blocks.push(makeLanguageInlineBlock(languages, 0, spec));
  }

  const skills = (resume.skills || []).map(clean).filter(Boolean);
  if (skills.length) {
    blocks.push(sectionHeader('skills', SECTION_TITLES.skills, 0, theme, spec));
    blocks.push(makeSkillPillBlock(skills, 0, spec));
  }

  let cursor = startY;
  return blocks.map(block => {
    const placedNodes = block.nodes.map(node => {
      if (node.type === 'text') return reflowTextNode({ ...node, y: node.y + cursor });
      return { ...node, y: node.y + cursor } as CanvasNode;
    });
    cursor += block.height;
    return { ...block, nodes: placedNodes };
  });
}

function paginateFlow(blocks: FlowBlock[], baseNodes: CanvasNode[], qrNode: CanvasQrGroupNode | null, theme: string, spec: CanvasTemplateSpec, firstPageStartY = spec.body.startY): CanvasPage[] {
  const pages: CanvasPage[] = [];
  let currentNodes: CanvasNode[] = [...baseNodes];
  let currentY: number = firstPageStartY;
  let currentPage = 1;
  const firstPageBottomLimit = A4_HEIGHT_PX - spec.body.firstPageBottomPadding;
  const continuationBottomLimit = A4_HEIGHT_PX - spec.body.bottomPadding;
  const continuationTop = spec.body.continuationTop;
  const hasCurrentFlowContent = () => (
    currentPage === 1
      ? currentNodes.length > baseNodes.length
      : currentNodes.length > 0
  );

  const pushPage = () => {
    pages.push(page(`page-${currentPage}`, currentPage === 1 ? 'Pagina 1' : `Pagina ${currentPage}`, currentNodes));
    currentPage += 1;
    currentNodes = [];
    currentY = continuationTop;
  };

  const pendingBlocks = [...blocks];

  while (pendingBlocks.length > 0) {
    const originalBlock = pendingBlocks.shift() as FlowBlock;
    const gapAfter = originalBlock.gapAfter ?? spec.body.itemGap;
    if (currentPage > 1 && currentNodes.length === 0 && originalBlock.section && originalBlock.kind !== 'sectionHeader') {
      const title = SECTION_TITLES[originalBlock.section];
      if (title) {
        const continuationHeader = placeBlockAt(sectionHeader(originalBlock.section, title, 0, theme, spec), currentY, spec, null);
        currentNodes.push(...continuationHeader.nodes);
        currentY += continuationHeader.height;
      }
    }
    if (originalBlock.keepWithNext && pendingBlocks[0] && hasCurrentFlowContent()) {
      const headerProbe = placeBlockAt(originalBlock, currentY, spec, currentPage === 1 ? qrNode : null);
      const nextProbe = placeBlockAt(pendingBlocks[0], currentY + headerProbe.height + gapAfter, spec, currentPage === 1 ? qrNode : null);
      const limit = currentPage === 1 ? firstPageBottomLimit : continuationBottomLimit;
      // `minimumKeepWithNextHeight` aceita que so as duas primeiras linhas do proximo bloco
      // acompanhem o titulo — o que so faz sentido se o bloco puder ser partido. Um item
      // indivisivel (curso, formacao) que nao cabe inteiro migra sozinho para a pagina
      // seguinte e deixa o titulo orfao no rodape.
      const nextRequiredHeight = originalBlock.section === 'skills' || !pendingBlocks[0].splittable
        ? nextProbe.height
        : minimumKeepWithNextHeight(nextProbe.nodes, nextProbe.height);
      if (currentY + headerProbe.height + gapAfter + nextRequiredHeight > limit) {
        if (currentPage === 1 && qrNode) currentNodes.push(qrNode);
        pushPage();
      }
    }

    const placed = placeBlockAt(originalBlock, currentY, spec, currentPage === 1 ? qrNode : null);
    const placedNodes = placed.nodes;
    const blockHeight = placed.height;
    const limit = currentPage === 1 ? firstPageBottomLimit : continuationBottomLimit;
    const placedOverflowsLimit = placedNodes.some(node => nodeBottom(node) > limit + PAGINATION_EPSILON_PX);

    if ((currentY + blockHeight > limit + PAGINATION_EPSILON_PX || placedOverflowsLimit) && (hasCurrentFlowContent() || originalBlock.splittable)) {
      const split = splitPlacedBlock(originalBlock, placedNodes, limit, spec);
      if (split) {
        currentNodes.push(...split.first.nodes);
        currentY += split.first.height + gapAfter;
        pendingBlocks.unshift(split.rest);
        continue;
      }
      if (currentPage === 1 && qrNode) currentNodes.push(qrNode);
      pushPage();
      if (originalBlock.section && originalBlock.kind !== 'sectionHeader') {
        const title = SECTION_TITLES[originalBlock.section];
        if (title) {
          const continuationHeader = placeBlockAt(sectionHeader(originalBlock.section, title, 0, theme, spec), currentY, spec, null);
          currentNodes.push(...continuationHeader.nodes);
          currentY += continuationHeader.height;
        }
      }
      const retry = placeBlockAt(originalBlock, currentY, spec, null);
      const retryNodes = retry.nodes;
      if (currentY + retry.height > continuationBottomLimit) {
        const retrySplit = splitPlacedBlock(originalBlock, retryNodes, continuationBottomLimit, spec);
        if (retrySplit) {
          currentNodes.push(...retrySplit.first.nodes);
          currentY += retrySplit.first.height + gapAfter;
          pendingBlocks.unshift(retrySplit.rest);
          continue;
        }
      }
      currentNodes.push(...retryNodes);
      currentY += retry.height + gapAfter;
      continue;
    }

    currentNodes.push(...placedNodes);
    currentY += blockHeight + gapAfter;
  }

  if (currentPage === 1 && qrNode) currentNodes.push(qrNode);
  pages.push(page(`page-${currentPage}`, currentPage === 1 ? 'Pagina 1' : `Pagina ${currentPage}`, currentNodes));
  return pages;
}

function buildCanvasDocumentWithSpec(resume: ResumeData, spec: CanvasTemplateSpec): CanvasDocument {
  resume=presentResume(resume);
  const theme = resume.style?.color || '#002e9e';
  const now = new Date().toISOString();
  const readableAccentColor = getReadableAccentColor(theme);
  const headerColors = spec.header.kind === 'band' ? getHeaderContrastColors(theme) : null;
  const headerPrimaryFill = headerColors?.primary;
  const headerSecondaryFill = headerColors?.secondary;
  const headerRuleStroke = headerColors?.rule || spec.header.ruleColor;
  const hasPhoto = Boolean(clean(resume.personalInfo.profilePicture));
  const nameText = clean(resume.personalInfo.name);
  const jobTitleText = clean(resume.personalInfo.jobTitle);
  const headerContacts = contactItems(resume);
  const hasHeaderContent = Boolean(nameText || jobTitleText || headerContacts.length || hasPhoto);
  const headerRuleWidth = A4_WIDTH_PX - spec.page.paddingX * 2 - (hasPhoto ? spec.header.photoReservedWidth : 0);
  const nameY = spec.header.nameY;
  let jobY = nameText ? spec.header.jobY : spec.header.nameY;
  let textHeaderBottom = 0;
  const photoHeaderBottom = hasPhoto ? spec.photo.top + spec.photo.size : 0;
  let headerRuleY = spec.header.ruleY;
  let contactTop = spec.contact.top;
  let headerLayoutBottom: number | undefined;
  const baseNodes: CanvasNode[] = [];
  if (spec.header.kind === 'band') {
    baseNodes.push(rectNode({ id: 'header-bg', name: 'Header', x: 0, y: 0, width: A4_WIDTH_PX, height: spec.header.height, fill: theme, locked: true, binding: { source: 'theme', path: 'color' } }));
  }
  if (nameText) {
    baseNodes.push(textNode({
      id: 'name',
      name: 'Nome',
      x: spec.page.paddingX,
      y: nameY,
      width: A4_WIDTH_PX - spec.page.paddingX * 2 - (hasPhoto ? spec.header.photoReservedWidth : 0),
      height: spec.typography.name.lineHeightPx,
      fontFamily: spec.fontFamily,
      fontSize: spec.typography.name.size,
      fontWeight: spec.typography.name.weight,
      fill: headerPrimaryFill || (spec.typography.name.fill === 'theme' ? readableAccentColor : spec.typography.name.fill),
      lineHeight: spec.typography.name.lineHeightPx / spec.typography.name.size,
      text: spec.typography.name.uppercase ? nameText.toUpperCase() : nameText,
      letterSpacing: spec.typography.name.letterSpacing,
      binding: { source: 'resume', path: 'personalInfo.name' },
    }));
  }
  const nameNode = baseNodes.find(node => node.id === 'name');
  if (nameNode) {
    jobY = Math.max(jobY, nodeBottom(nameNode) + 2);
  }
  if (jobTitleText) {
    baseNodes.push(textNode({
      id: 'job-title',
      name: 'Cargo',
      x: spec.page.paddingX,
      y: jobY,
      width: A4_WIDTH_PX - spec.page.paddingX * 2 - (hasPhoto ? spec.header.photoReservedWidth : 0),
      height: spec.typography.job.lineHeightPx,
      fontFamily: spec.fontFamily,
      fontSize: spec.typography.job.size,
      fontWeight: spec.typography.job.weight,
      fill: headerSecondaryFill || spec.typography.job.fill,
      lineHeight: spec.typography.job.lineHeightPx / spec.typography.job.size,
      text: jobTitleText,
      binding: { source: 'resume', path: 'personalInfo.jobTitle' },
    }));
  }
  textHeaderBottom = Math.max(
    ...baseNodes
      .filter(node => node.id === 'name' || node.id === 'job-title')
      .map(nodeBottom),
    0,
  );
  if (hasHeaderContent) {
    if (spec.header.kind === 'band') {
      if (textHeaderBottom > 0) headerRuleY = textHeaderBottom + 10;
      else if (headerContacts.length > 0) headerRuleY = spec.header.nameY;
      contactTop = headerContacts.length > 0 ? headerRuleY + 16 : spec.contact.top;
    } else if (headerContacts.length > 0) {
      contactTop = textHeaderBottom > 0 ? textHeaderBottom + 10 : spec.header.nameY;
    } else {
      headerRuleY = Math.max(textHeaderBottom, photoHeaderBottom, spec.header.nameY) + 12;
    }
  }
  if (hasHeaderContent && spec.header.kind === 'band') {
    baseNodes.push(lineNode({ id: 'header-rule', name: 'Linha do header', x: spec.page.paddingX, y: headerRuleY, width: headerRuleWidth, stroke: headerRuleStroke, strokeWidth: 1, locked: true }));
  }

  if (resume.personalInfo.profilePicture) {
    baseNodes.push(imageNode({
      id: 'profile-image',
      name: 'Foto',
      x: A4_WIDTH_PX - spec.photo.right - spec.photo.size,
      y: spec.photo.top,
      width: spec.photo.size,
      height: spec.photo.size,
      src: resume.personalInfo.profilePicture,
      cornerRadius: spec.photo.size / 2,
      borderWidth: spec.photo.borderWidth,
      borderColor: spec.photo.borderColor,
      shadowColor: spec.photo.shadowColor,
      shadowBlur: spec.photo.shadowBlur,
      shadowOffsetY: spec.photo.shadowOffsetY,
      fallbackFill: '#dbeafe',
      binding: { source: 'resume', path: 'personalInfo.profilePicture' },
    }));
  }

  let wrapX = spec.contact.leftColumnX;
  let wrapY = contactTop;
  let contactsBottom = 0;
  const makeContactGroup = (
    item: { icon: ContactIconName; text: string; path: string },
    index: number,
    x: number,
    y: number,
    width: number,
    textRenderWidth: number,
    textLayoutWidth = textRenderWidth,
  ): CanvasGroupNode => {
    const measuredText = textNode({
      id: `contact-${index}-text`,
      name: 'Contato texto',
      x: spec.contact.iconSize + spec.contact.iconGap,
      y: 0,
      width: textLayoutWidth,
      height: spec.typography.contact.lineHeightPx,
      fontFamily: spec.fontFamily,
      fontSize: spec.typography.contact.size,
      fontWeight: '400',
      fill: headerSecondaryFill || spec.contact.color,
      lineHeight: spec.typography.contact.lineHeightPx / spec.typography.contact.size,
      text: item.text,
      binding: { source: 'resume', path: item.path },
    });
    const text = { ...measuredText, width: textRenderWidth };
    const groupHeight = text.layout.lines.length > 1
      ? Math.max(spec.typography.contact.lineHeightPx, text.height)
      : spec.typography.contact.lineHeightPx;
    return {
      ...baseNode({
        id: `contact-${index}`,
        type: 'group',
        name: `Contato ${index + 1}`,
        x,
        y,
        width,
        height: groupHeight,
        locked: true,
        binding: { source: 'resume', path: item.path },
      }),
      children: [
        iconNode({
          id: `contact-${index}-icon`,
          name: `Icone ${item.icon}`,
          iconName: item.icon,
          x: 0,
          y: 2,
          width: spec.contact.iconSize,
          height: spec.contact.iconSize,
          stroke: headerSecondaryFill || spec.contact.color,
          strokeWidth: 2,
          locked: true,
        }),
        text,
      ],
    } satisfies CanvasGroupNode;
  };

  if (spec.contact.layout === 'grid') {
    const pendingRows: Array<Array<{ item: { icon: ContactIconName; text: string; path: string }; index: number; col: number }>> = [];
    headerContacts.forEach((item, index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      pendingRows[row] = pendingRows[row] || [];
      pendingRows[row].push({ item, index, col });
    });

    let rowY = contactTop;
    pendingRows.forEach(rowItems => {
      const rowGroups = rowItems.map(({ item, index, col }) => {
        const x = col === 0 ? spec.contact.leftColumnX : spec.contact.rightColumnX;
        const photoLeft = A4_WIDTH_PX - spec.photo.right - spec.photo.size;
        const photoTop = spec.photo.top;
        const photoBottom = spec.photo.top + spec.photo.size;
        const overlapsPhotoBand = hasPhoto
          && col === 1
          && rowY < photoBottom + 8
          && rowY + spec.typography.contact.lineHeightPx > photoTop - 8;
        const maxRight = overlapsPhotoBand ? photoLeft - 8 : A4_WIDTH_PX - spec.page.paddingX;
        const width = Math.max(
          spec.contact.iconSize + spec.contact.iconGap + 1,
          Math.min(spec.contact.width, maxRight - x),
        );
        const textRenderWidth = Math.max(1, width - spec.contact.iconSize - spec.contact.iconGap);
        const textLayoutWidth = overlapsPhotoBand
          ? Math.max(1, textRenderWidth - CONTACT_TEXT_WRAP_SAFETY_PX)
          : textRenderWidth;
        return makeContactGroup(item, index, x, 0, width, textRenderWidth, textLayoutWidth);
      });
      const rowHeight = Math.max(spec.typography.contact.lineHeightPx, ...rowGroups.map(group => group.height));
      rowGroups.forEach(group => {
        baseNodes.push({ ...group, y: rowY });
      });
      contactsBottom = Math.max(contactsBottom, rowY + rowHeight);
      rowY += rowHeight + spec.contact.rowGap;
    });
  } else {
    let wrapRowHeight = 0;
    headerContacts.forEach((item, index) => {
      const textWidth = Math.ceil(measureCanvasText(item.text, spec.typography.contact.size, '400', spec.fontFamily));
      const rightLimit = A4_WIDTH_PX - spec.page.paddingX - (hasPhoto ? spec.header.photoReservedWidth : 0);
      const comfortableGroupWidth = Math.min(spec.contact.width, spec.contact.iconSize + spec.contact.iconGap + textWidth + CONTACT_TEXT_RENDER_BUFFER_PX);
      if (wrapX > spec.contact.leftColumnX && wrapX + comfortableGroupWidth > rightLimit) {
        wrapX = spec.contact.leftColumnX;
        wrapY += Math.max(spec.typography.contact.lineHeightPx, wrapRowHeight) + spec.contact.rowGap;
        wrapRowHeight = 0;
      }
      const availableGroupWidth = Math.max(spec.contact.iconSize + spec.contact.iconGap + 1, rightLimit - wrapX);
      const groupWidth = Math.min(spec.contact.width, comfortableGroupWidth, availableGroupWidth);
      const availableTextWidth = Math.max(1, rightLimit - wrapX - spec.contact.iconSize - spec.contact.iconGap);
      const textRenderWidth = Math.min(
        Math.max(groupWidth - spec.contact.iconSize - spec.contact.iconGap, textWidth + CONTACT_TEXT_RENDER_BUFFER_PX),
        availableTextWidth,
      );
      const isTextWidthCappedByHeaderLimit = textRenderWidth < textWidth + CONTACT_TEXT_RENDER_BUFFER_PX - 1;
      const textLayoutWidth = isTextWidthCappedByHeaderLimit
        ? Math.max(1, textRenderWidth - CONTACT_TEXT_WRAP_SAFETY_PX)
        : textRenderWidth;
      const group = makeContactGroup(item, index, wrapX, wrapY, groupWidth, textRenderWidth, textLayoutWidth);
      wrapRowHeight = Math.max(wrapRowHeight, group.height);
      contactsBottom = Math.max(contactsBottom, wrapY + group.height);
      baseNodes.push(group);
      wrapX += groupWidth + spec.contact.columnGap;
    });
  }

  if (hasHeaderContent && spec.header.kind !== 'band') {
    const headerRuleStrokeWidth = spec.header.kind === 'minimal' ? 2 : 1;
    const headerContentBottom = Math.max(textHeaderBottom, photoHeaderBottom, contactsBottom, spec.header.nameY);
    if (headerContacts.length > 0 && spec.header.kind === 'minimal') {
      headerRuleY = headerContentBottom + (spec.header.kind === 'minimal' ? 19 : 12);
    } else if (spec.header.kind === 'minimal') {
      headerRuleY = headerContentBottom + 19;
    }
    headerLayoutBottom = headerContentBottom + 12 + (spec.header.kind === 'minimal' ? headerRuleStrokeWidth : 0);
    if (spec.header.kind === 'minimal') {
      baseNodes.push(lineNode({ id: 'header-rule', name: 'Linha do header', x: spec.page.paddingX, y: headerRuleY, width: headerRuleWidth, stroke: spec.header.ruleColor, strokeWidth: headerRuleStrokeWidth, locked: true }));
    }
  }

  const headerMetrics = calculateHeaderMetrics(baseNodes, spec, hasHeaderContent, headerLayoutBottom);
  let bodyStartY = headerMetrics.bodyStartY;
  const headerBg = baseNodes.find(node => node.id === 'header-bg');
  if (headerBg?.type === 'rect') {
    const useVisualBandHeight = spec.header.kind === 'band' && Boolean(nameText && jobTitleText && headerContacts.length);
    headerBg.height = useVisualBandHeight
      ? Math.max(headerMetrics.headerHeight, spec.header.visualHeight ?? headerMetrics.headerHeight)
      : headerMetrics.headerHeight;
    headerBg.visible = headerMetrics.headerHeight > 0;
    // A faixa pode ter sido esticada ate `visualHeight` acima da altura medida. O corpo tem de
    // comecar depois dela, com o mesmo respiro do layout padrao: antes ele seguia a altura
    // medida e, com uma linha de contatos, o titulo do resumo ficava escondido sob a faixa.
    if (headerBg.visible && headerBg.height > headerMetrics.headerHeight) {
      const gapAfterHeader = Math.max(0, spec.body.startY - spec.header.height);
      bodyStartY = Math.max(bodyStartY, headerBg.height + gapAfterHeader);
    }
  }

  const qrNode = makeQrNode(resume);
  const flow = buildTemplateFlow(resume, theme, bodyStartY, spec);
  const pages = paginateFlow(flow, baseNodes, qrNode, theme, spec, bodyStartY);
  const overflowNodeIds = pages.flatMap(pageItem => pageItem.diagnostics.overflowNodeIds);

  return {
    id: 'vel-canvas-demo',
    version: 2,
    // Vai para `docProps/core.xml` do DOCX: um titulo de desenvolvimento apareceria como
    // titulo do documento no Word de quem nao preencheu o nome.
    title: resume.personalInfo?.name || 'Curriculo',
    pageSize: 'A4_96DPI',
    theme: {
      template: spec.template,
      color: theme,
      fontFamily: spec.fontFamily,
    },
    metadata: {
      source: 'resume-data',
      createdAt: now,
      updatedAt: now,
      export: {
        pixelRatio: 2,
        rasterPdf: true,
      },
    },
    // O flag e por pagina. Somar `overflowNodeIds.length > 0` marcava **todas** as paginas
    // quando qualquer uma tinha um no fora dos limites; o agregado sai em
    // `getCanvasLayoutDiagnostics`.
    pages: pages.map(pageItem => ({
      ...pageItem,
      diagnostics: {
        overflow: pageItem.diagnostics.overflowNodeIds.length > 0,
        overflowNodeIds: pageItem.diagnostics.overflowNodeIds,
      },
    })),
  };
}

export function buildCanvasDocument(resume: ResumeData): CanvasDocument {
  const base = getCanvasTemplateSpec(resume.style?.template);
  const original = buildCanvasDocumentWithSpec(resume, base);
  const scales = getResumeScales(resume.style);
  if (scales.fontScale !== 1 || scales.spacingScale !== 1) {
    const candidate = buildCanvasDocumentWithSpec(resume, createCompactCanvasSpec(base, scales.fontScale, scales.spacingScale));
    const safe = isSafeCanvasLayout(candidate) && hasSameCanvasContent(original, candidate);
    const result = safe ? candidate : original;
    return { ...result, metadata: { ...result.metadata, adjustment: { status: safe ? 'applied' : 'rejected', ...(safe ? scales : { fontScale: 1, spacingScale: 1 }) } } };
  }
  // Valores manuais explícitos em 100% também prevalecem sobre a opção antiga.
  if (hasManualResumeScales(resume.style) || resume.style?.fitToOnePage !== true) return original;
  let attempts = 1;
  const withResult = (documentModel: CanvasDocument, status: CanvasFitResult['status'], fontScale = 1, spacingScale = 1): CanvasDocument => ({
    ...documentModel,
    metadata: { ...documentModel.metadata, fitToOnePage: { status, fontScale, spacingScale, originalPageCount: original.pages.length, attempts } },
  });
  if (isSafeSinglePageCanvas(original)) return withResult(original, 'already-fits');
  for (const { fontScale, spacingScale } of getCanvasFitCandidates()) {
    attempts++;
    const candidate = buildCanvasDocumentWithSpec(resume, createCompactCanvasSpec(base, fontScale, spacingScale));
    if (isSafeSinglePageCanvas(candidate) && hasSameCanvasContent(original, candidate)) return withResult(candidate, 'adjusted', fontScale, spacingScale);
  }
  // Nunca devolve uma tentativa inválida ou texto menor sem atingir o objetivo.
  return withResult(original, 'cannot-fit');
}

export interface CanvasPageAdjustmentAnalysis {
  pageCount: number;
  scales: ResumeScales;
  rejected: boolean;
  suggestion?: ResumeScales;
}

/** Consultado apenas com o card aberto; não muda dados nem hidrata imagens/QR. */
export function analyzeCanvasPageAdjustment(resume: ResumeData): CanvasPageAdjustmentAnalysis {
  const current = buildCanvasDocument(resume);
  const result: CanvasPageAdjustmentAnalysis = {
    pageCount: current.pages.length,
    scales: current.metadata.adjustment || current.metadata.fitToOnePage || { fontScale: 1, spacingScale: 1 },
    rejected: current.metadata.adjustment?.status === 'rejected',
  };
  if (current.pages.length === 1) return result;
  const base = getCanvasTemplateSpec(resume.style?.template);
  const original = buildCanvasDocumentWithSpec(resume, base);
  for (const scales of [{ fontScale: 1, spacingScale: 1 }, ...getCanvasFitCandidates().filter(item => item.fontScale >= MIN_AUTO_FONT_SCALE)]) {
    const candidate = scales.fontScale === 1 && scales.spacingScale === 1 ? original
      : buildCanvasDocumentWithSpec(resume, createCompactCanvasSpec(base, scales.fontScale, scales.spacingScale));
    if (isSafeSinglePageCanvas(candidate) && hasSameCanvasContent(original, candidate)) return { ...result, suggestion: scales };
  }
  return result;
}

export const resumeToCanvasDocumentSync = buildCanvasDocument;

export async function hydrateCanvasDocumentAssets(documentModel: CanvasDocument): Promise<CanvasDocument> {
  const pages = await Promise.all(documentModel.pages.map(async pageItem => ({
    ...pageItem,
    nodes: await Promise.all(pageItem.nodes.map(async node => {
      if (node.type !== 'qrGroup') return node;
      return {
        ...node,
        items: await withQrData(node.items),
        labels: node.items.map(item => item.label),
      };
    })),
  })));

  return {
    ...documentModel,
    pages,
    metadata: {
      ...documentModel.metadata,
      updatedAt: new Date().toISOString(),
    },
  };
}

export async function resumeToCanvasDocument(resume: ResumeData): Promise<CanvasDocument> {
  return hydrateCanvasDocumentAssets(resumeToCanvasDocumentSync(resume));
}

export function getCanvasLayoutDiagnostics(documentModel: CanvasDocument): CanvasLayoutDiagnostics {
  const allNodes = documentModel.pages.flatMap(pageItem => pageItem.nodes);
  const qrNodes = allNodes.filter((node): node is CanvasQrGroupNode => node.type === 'qrGroup');
  const qrMissingAssetIds = qrNodes.flatMap(node => node.items.flatMap(item => {
    const missing: string[] = [];
    if (!item.iconSrc) missing.push(`${node.id}.${item.id}.icon`);
    if (!(item.qrDataUrl || item.dataUrl)?.startsWith('data:image/')) missing.push(`${node.id}.${item.id}.qr`);
    return missing;
  }));
  return {
    pageCount: documentModel.pages.length,
    ...(documentModel.metadata.fitToOnePage ? { fitToOnePage: documentModel.metadata.fitToOnePage } : {}),
    ...(documentModel.metadata.adjustment ? { adjustment: documentModel.metadata.adjustment } : {}),
    overflowNodeIds: documentModel.pages.flatMap(pageItem => pageItem.diagnostics.overflowNodeIds),
    assets: {
      qrCount: qrNodes.reduce((total, node) => total + node.items.length, 0),
      imageCount: allNodes.filter(node => node.type === 'image').length,
      qrMissingIconCount: qrMissingAssetIds.filter(id => id.endsWith('.icon')).length,
      qrMissingDataUrlCount: qrMissingAssetIds.filter(id => id.endsWith('.qr')).length,
      qrMissingAssetIds,
    },
  };
}

export function cloneCanvasNode(node: CanvasNode): CanvasNode {
  return JSON.parse(JSON.stringify(node));
}

