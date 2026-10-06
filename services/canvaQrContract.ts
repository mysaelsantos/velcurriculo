import QRCode from 'qrcode';
import type { ResumeData } from '../types.js';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../shared/a4.js';
import { getCanvasTemplateSpec } from './canvaTemplateSpecs.js';
import { buildLinkedinQrUrl, buildWhatsappQrUrl, QR_ERROR_CORRECTION, QR_PIXELS_PER_MODULE, qrPngDataUrl } from '../shared/qrContract.js';

export type CanvasQrKind = 'linkedin' | 'whatsapp';

export interface CanvasQrContractItem {
  id: CanvasQrKind;
  label: 'LinkedIn' | 'WhatsApp';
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

export function getCanvasQrItems(resume: ResumeData): CanvasQrContractItem[] {
  const items: CanvasQrContractItem[] = [];
  const linkedin = resume.style?.showLinkedinQr !== false ? normalizeLinkedinUrl(resume.personalInfo?.linkedin) : '';
  const whatsapp = resume.style?.showQRCode ? normalizeWhatsappUrl(resume.personalInfo?.whatsappPhone || resume.personalInfo?.phone) : '';

  if (linkedin) items.push({ id: 'linkedin', label: 'LinkedIn', value: linkedin, color: '#0a66c2', iconSrc: '/linkedin.png' });
  if (whatsapp) items.push({ id: 'whatsapp', label: 'WhatsApp', value: whatsapp, color: '#22c55e', iconSrc: '/whatsapp.png' });
  return items;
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
