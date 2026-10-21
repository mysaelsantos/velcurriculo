import type { CanvasDocument, CanvasNode } from './canvaDocument.js';
import type { CanvasTemplateSpec } from './canvaTemplateSpecs.js';

import { MIN_RESUME_SPACING_SCALE } from '../shared/resumeLayoutSettings.js';
export { MIN_RESUME_FONT_SCALE } from '../shared/resumeLayoutSettings.js';

export interface CanvasFitResult {
  status: 'already-fits' | 'adjusted' | 'cannot-fit';
  fontScale: number;
  spacingScale: number;
  originalPageCount: number;
  attempts: number;
}

export interface CanvasManualAdjustment {
  status: 'applied' | 'rejected';
  fontScale: number;
  spacingScale: number;
}

// Ordem explícita e limitada: preserva fontes enquanto houver espaço a recuperar.
// Não usamos busca binária: desvio de QR e itens indivisíveis tornam a paginação
// descontínua. Nenhum estado global ou cache é alterado entre tentativas.
export const getCanvasFitCandidates = () => [
  ...[0.95, 0.9, 0.85, MIN_RESUME_SPACING_SCALE].map(spacingScale => ({ fontScale: 1, spacingScale })),
  ...Array.from({ length: 15 }, (_, index) => ({ fontScale: (99 - index) / 100, spacingScale: MIN_RESUME_SPACING_SCALE })),
];

export function createCompactCanvasSpec(base: CanvasTemplateSpec, fontScale: number, spacingScale: number): CanvasTemplateSpec {
  const spec: CanvasTemplateSpec = JSON.parse(JSON.stringify(base));
  for (const typography of Object.values(spec.typography)) {
    typography.size *= fontScale;
    typography.lineHeightPx *= fontScale;
    if ('letterSpacing' in typography && typography.letterSpacing !== undefined) typography.letterSpacing *= fontScale;
  }
  // A linha sob o título e a folga de renderização não podem invadir o item.
  const sectionMinimum = spec.typography.section.lineHeightPx + (spec.typography.section.underline ? 13 : 8);
  spec.body.sectionGap = Math.max(sectionMinimum, base.body.sectionGap * spacingScale);
  spec.body.itemGap *= spacingScale;
  spec.body.compactItemGap *= spacingScale;
  spec.skillPill.fontSize *= fontScale;
  spec.skillPill.lineHeightPx *= fontScale;
  spec.skillPill.height = Math.max(spec.skillPill.lineHeightPx + 5, base.skillPill.height * spacingScale);
  spec.skillPill.gapY *= spacingScale;
  // Cabeçalho, foto, ícones, larguras, margens e contrato de QR ficam intactos.
  // Só a tipografia do cabeçalho acompanha a redução de fontes.
  return spec;
}

const leaves = (nodes: CanvasNode[], ox = 0, oy = 0): CanvasNode[] => nodes.flatMap(node => {
  if (!node.visible) return [];
  if (node.type === 'group') return leaves(node.children, ox + node.x, oy + node.y);
  return [{ ...node, x: ox + node.x, y: oy + node.y }];
});

const contentSignature = (documentModel: CanvasDocument) => {
  const content = new Map<string, string>();
  for (const node of documentModel.pages.flatMap(page => leaves(page.nodes))) {
    if (node.type === 'text' && node.binding?.source === 'resume') {
      const key = `${node.binding.path}:${node.binding.sourceId || ''}`;
      // Fragmentos de continuação têm novas quebras de linha, mas os caracteres
      // e a ordem do conteúdo precisam sobreviver à nova paginação.
      content.set(key, (content.get(key) || '') + node.rawText.replace(/\s/g, ''));
    }
  }
  return JSON.stringify([...content.entries()].sort(([a], [b]) => a.localeCompare(b)));
};

export const hasSameCanvasContent = (original: CanvasDocument, candidate: CanvasDocument) => (
  contentSignature(original) === contentSignature(candidate)
);

const intersects = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }, tolerance = 0.5) => (
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > tolerance
  && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > tolerance
);

/** Uma página sem overflow não basta: caixas podem colidir dentro da folha. */
function isSafeCanvasPage(page: CanvasDocument['pages'][number]): boolean {
  if (page.diagnostics.overflow) return false;
  const nodes = leaves(page.nodes);
  if (nodes.some(node => ![node.x, node.y, node.width, node.height].every(Number.isFinite))) return false;
  // Diagnóstico recebido pode estar desatualizado após edição do documento.
  if (nodes.some(node => node.width < 0 || node.height < 0 || node.x < -0.5 || node.y < -0.5
    || node.x + node.width > page.width + 0.5 || node.y + node.height > page.height + 0.5)) return false;
  const texts = nodes.filter(node => node.type === 'text' && node.text.trim());
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      if (intersects(texts[i], texts[j], 2)) return false;
    }
    for (const asset of nodes) {
      if (asset.type === 'image' && intersects(texts[i], asset)) return false;
      if (asset.type === 'qrGroup' && intersects(texts[i], asset.metrics.safeZone)) return false;
      if (asset.type === 'icon' && intersects(texts[i], asset)) return false;
      if (asset.type === 'line' && intersects(texts[i], { ...asset, y: asset.y - asset.strokeWidth / 2, height: asset.strokeWidth })) return false;
    }
  }
  const band = nodes.find(node => node.id === 'header-bg');
  if (band && nodes.some(node => /^(summary|experience|exp|education|edu|courses|course|languages|skills)-/.test(node.id) && node.y < band.y + band.height - 0.5)) return false;
  // Fundo das habilidades também deve respeitar a reserva dos QR.
  const qr = nodes.find(node => node.type === 'qrGroup');
  if (qr?.type === 'qrGroup' && nodes.some(node => node.id.startsWith('skills-pill-bg-') && intersects(node, qr.metrics.safeZone))) return false;
  return true;
}

export const isSafeCanvasLayout = (documentModel: CanvasDocument) => documentModel.pages.every(isSafeCanvasPage);
export const isSafeSinglePageCanvas = (documentModel: CanvasDocument) => documentModel.pages.length === 1 && isSafeCanvasLayout(documentModel);
