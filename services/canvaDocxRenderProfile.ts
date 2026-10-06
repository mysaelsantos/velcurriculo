import type { Style } from '../types.js';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../shared/a4.js';
import type { CanvasTextNode } from './canvaDocument.js';

export interface DocxRenderProfile {
  pageWidthPx: number;
  pageHeightPx: number;
  pageWidthPt: number;
  pageHeightPt: number;
  pageWidthTwips: number;
  pageHeightTwips: number;
  fontSizeScale: number;
  lineHeightScale: number;
  letterSpacingTwipsPerPx: number;
  textboxHeightExtraPx: number;
  textboxYOffsetPt: number;
  textboxXOffsetPt: number;
  skillPillTextYOffsetPx: number;
}

export const DEFAULT_DOCX_RENDER_PROFILE: DocxRenderProfile = {
  pageWidthPx: A4_WIDTH_PX,
  pageHeightPx: A4_HEIGHT_PX,
  pageWidthPt: 595.2755905511812,
  pageHeightPt: 841.8897637795277,
  pageWidthTwips: 11906,
  pageHeightTwips: 16838,
  /**
   * 1 = sem correcao, porque `fontPxToHalfPoints` ja converte certo: px -> pt e x0,75, e
   * half-point dobra, entao o fator 1,5 da formula E a conversao exata.
   *
   * Aqui morava um 0,9 sem justificativa no codigo, que encolhia o texto do DOCX em 10%
   * sobre uma conta que ja estava correta. Medido nos renders reais do Word: com 0,9 a
   * largura da linha saia a 0,904x da referencia Konva; com 1 sai a 0,999x. A densidade de
   * tinta passou a bater quase exato (minimalist: 0,0598 contra 0,0598) e todo meanDiff
   * caiu. Sem transbordo: contagem de linhas por bloco e numero de paginas ficaram
   * identicos nos 5 casos da suite visual.
   */
  fontSizeScale: 1,
  lineHeightScale: 1,
  letterSpacingTwipsPerPx: 15,
  textboxHeightExtraPx: 2,
  textboxYOffsetPt: 0,
  textboxXOffsetPt: 0,
  skillPillTextYOffsetPx: -2,
};

const TEMPLATE_OVERRIDES: Partial<Record<Style['template'], Partial<DocxRenderProfile>>> = {
  'template-modern': {},
  'template-classic': {},
  'template-minimalist': {},
};

export const getDocxRenderProfile = (template?: Style['template']): DocxRenderProfile => ({
  ...DEFAULT_DOCX_RENDER_PROFILE,
  ...(template ? TEMPLATE_OVERRIDES[template] : undefined),
});

export const pxToPtX = (value: number, pageWidth = A4_WIDTH_PX, profile = DEFAULT_DOCX_RENDER_PROFILE) => (
  (value / pageWidth) * profile.pageWidthPt + profile.textboxXOffsetPt
);

export const pxToPtY = (value: number, pageHeight = A4_HEIGHT_PX, profile = DEFAULT_DOCX_RENDER_PROFILE) => (
  (value / pageHeight) * profile.pageHeightPt + profile.textboxYOffsetPt
);

export const pxWidthToPt = (value: number, pageWidth = A4_WIDTH_PX, profile = DEFAULT_DOCX_RENDER_PROFILE) => (
  (value / pageWidth) * profile.pageWidthPt
);

export const pxHeightToPt = (value: number, pageHeight = A4_HEIGHT_PX, profile = DEFAULT_DOCX_RENDER_PROFILE) => (
  (value / pageHeight) * profile.pageHeightPt
);

export const fontPxToHalfPoints = (value: number, profile = DEFAULT_DOCX_RENDER_PROFILE) => (
  Math.max(1, Math.round(value * 1.5 * profile.fontSizeScale))
);

export const lineHeightToTwips = (node: CanvasTextNode, profile = DEFAULT_DOCX_RENDER_PROFILE) => (
  Math.max(1, Math.round(node.fontSize * node.lineHeight * 15 * profile.lineHeightScale))
);

export const letterSpacingPxToTwips = (value = 0, profile = DEFAULT_DOCX_RENDER_PROFILE) => (
  Math.round(value * profile.letterSpacingTwipsPerPx)
);

export const textboxHeightPx = (node: CanvasTextNode, profile = DEFAULT_DOCX_RENDER_PROFILE) => (
  node.height + profile.textboxHeightExtraPx
);

export const textboxNodeYOffsetPx = (node: Pick<CanvasTextNode, 'id'>, profile = DEFAULT_DOCX_RENDER_PROFILE) => (
  /^skills-pill-text-\d+$/.test(node.id) ? profile.skillPillTextYOffsetPx : 0
);
