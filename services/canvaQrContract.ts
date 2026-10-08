import QRCode from 'qrcode';
import type { ResumeData } from '../types.js';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../shared/a4.js';
import { getCanvasTemplateSpec } from './canvaTemplateSpecs.js';
import { buildLinkedinQrUrl, buildWhatsappQrUrl, getResumeQrEntries, QR_ERROR_CORRECTION, QR_PIXELS_PER_MODULE, qrPngDataUrl } from '../shared/qrContract.js';

/** `linkedin` e `whatsapp` sao os fixos; os extras usam o id do item de `qrLinks`. */
export type CanvasQrKind = string;

export interface CanvasQrContractItem {
  id: CanvasQrKind;
  label: string;
  value: string;
  color: string;
  iconSrc: string;
}

export interface CanvasQrMetrics {
  cardWidth: number;
  cardHeight: number;
  itemIconSize: number;
  qrSize: number;
  padding: number;
  gap: number;
  iconToQrGap: number;
  radius: number;
  borderColor: string;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetY: number;
  safePaddingX: number;
  safePaddingY: number;
  safeZone: {
    x: number;
    y: number;
    width: number;
    height: number;
    left: number;
    top: number;
    right: number;
    bottom: number;
  };
}

export interface CanvasQrContract {
  items: CanvasQrContractItem[];
  metrics: CanvasQrMetrics;
  x: number;
  y: number;
  width: number;
  height: number;
}

export const normalizeLinkedinUrl = buildLinkedinQrUrl;
export const normalizeWhatsappUrl = buildWhatsappQrUrl;

/** Mesma lista do motor do servidor (`getResumeQrEntries`): LinkedIn, WhatsApp e os extras, no maximo `MAX_QR_TOTAL`. */
export function getCanvasQrItems(resume: ResumeData): CanvasQrContractItem[] {
  return getResumeQrEntries(resume).map(entry => ({
    id: entry.id,
    label: entry.label,
    value: entry.value,
    color: entry.color,
    iconSrc: `/${entry.icon}`,
  }));
}

export function createCanvasQrContract(resume: ResumeData): CanvasQrContract | null {
  const items = getCanvasQrItems(resume);
  if (items.length === 0) return null;

  const spec = getCanvasTemplateSpec(resume.style?.template).qr;
  const cardWidth = spec.padding * 2 + items.length * spec.qrSize + Math.max(0, items.length - 1) * spec.gap;
  const cardHeight = spec.padding * 2 + spec.itemIconSize + spec.iconToQrGap + spec.qrSize;
  const x = A4_WIDTH_PX - spec.right - cardWidth;
  const y = A4_HEIGHT_PX - spec.bottom - cardHeight;
  const safePaddingX = spec.safeGapX;
  const safePaddingY = spec.safeGapY;
  const safeZone = {
    x: x - safePaddingX,
    y: y - safePaddingY,
    width: cardWidth + safePaddingX * 2,
    height: cardHeight + safePaddingY * 2,
    left: x - safePaddingX,
    top: y - safePaddingY,
    right: x + cardWidth + safePaddingX,
    bottom: y + cardHeight + safePaddingY,
  };

  return {
    items,
    x,
    y,
    width: cardWidth,
    height: cardHeight,
    metrics: {
      cardWidth,
      cardHeight,
      itemIconSize: spec.itemIconSize,
      qrSize: spec.qrSize,
      padding: spec.padding,
      gap: spec.gap,
      iconToQrGap: spec.iconToQrGap,
      radius: spec.radius,
      borderColor: spec.borderColor,
      shadowColor: spec.shadowColor,
      shadowBlur: spec.shadowBlur,
      shadowOffsetY: spec.shadowOffsetY,
      safePaddingX,
      safePaddingY,
      safeZone,
    },
  };
}

/**
 * `scale` (pixels por modulo) em vez de `width`: com largura fixa o PNG saia com 2,58 px por
 * modulo e a borda de alto contraste do QR chegava reamostrada. Como o export roda em
 * `pixelRatio: 2` sobre um QR de 65px (130px de destino), a escala 8 garante que a imagem
 * sempre seja **reduzida** — antes os 116px eram ampliados, o que borra o codigo.
 */
/** Mantido como alias: a fonte unica agora e `QR_PIXELS_PER_MODULE` em shared/qrContract. */
export const CANVA_QR_PIXELS_PER_MODULE = QR_PIXELS_PER_MODULE;

export async function generateCanvasQrDataUrl(value: string) {
  return qrPngDataUrl(value);
}
