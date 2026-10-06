import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../shared/a4.js';
import type { Style } from '../types.js';

export type CanvasTemplateName = Style['template'];

export interface CanvasTemplateSpec {
  template: CanvasTemplateName;
  fontFamily: 'Poppins' | 'Lato';
  page: {
    width: number;
    height: number;
    paddingX: number;
  };
  header: {
    kind: 'band' | 'plain' | 'minimal';
    height: number;
    nameY: number;
    jobY: number;
    ruleY: number;
    ruleColor: string;
    ruleWidth?: number;
    visualHeight?: number;
    fill?: string;
    photoReservedWidth: number;
  };
  typography: {
    name: { size: number; lineHeightPx: number; weight: '600' | '700'; fill: string; uppercase?: boolean; letterSpacing?: number };
    job: { size: number; lineHeightPx: number; weight: '400' | '500'; fill: string };
    contact: { size: number; lineHeightPx: number; fill: string };
    body: { size: number; lineHeightPx: number; fill: string };
    muted: { size: number; lineHeightPx: number; fill: string };
    itemTitle: { size: number; lineHeightPx: number; fill: string };
    date: { size: number; lineHeightPx: number; fill: string };
    section: { size: number; lineHeightPx: number; fill: 'theme' | string; underline: boolean };
  };
  contact: {
    iconSize: number;
    iconGap: number;
    columnGap: number;
    rowGap: number;
    top: number;
    leftColumnX: number;
    rightColumnX: number;
    width: number;
    color: string;
    layout: 'grid' | 'wrap';
  };
  photo: {
    size: number;
    top: number;
    right: number;
    borderWidth: number;
    borderColor: string;
    shadowColor: string;
    shadowBlur: number;
    shadowOffsetY: number;
  };
  body: {
    startY: number;
    continuationTop: number;
    bottomPadding: number;
    firstPageBottomPadding: number;
    sectionGap: number;
    itemGap: number;
    compactItemGap: number;
  };
  skillPill: {
    mode: 'pills' | 'inline';
    fontSize: number;
    lineHeightPx: number;
    height: number;
    paddingX: number;
    gapX: number;
    gapY: number;
    fill: string;
    textFill: string;
    radius: number;
  };
  qr: {
    bottom: number;
    right: number;
    safeGapX: number;
    safeGapY: number;
    itemIconSize: number;
    qrSize: number;
    gap: number;
    iconToQrGap: number;
    padding: number;
    radius: number;
    borderColor: string;
    shadowColor: string;
    shadowBlur: number;
    shadowOffsetY: number;
  };
}

export const CANVAS_TEMPLATE_SPECS: Record<CanvasTemplateName, CanvasTemplateSpec> = {
  'template-modern': {
    template: 'template-modern',
    fontFamily: 'Poppins',
    page: { width: A4_WIDTH_PX, height: A4_HEIGHT_PX, paddingX: 40 },
    header: {
      kind: 'band',
      height: 198,
      visualHeight: 206,
      nameY: 31,
      jobY: 76,
      ruleY: 108,
      ruleColor: '#3b82f6',
      fill: 'theme',
      photoReservedWidth: 170,
    },
    typography: {
      name: { size: 29, lineHeightPx: 36, weight: '700', fill: '#ffffff' },
      job: { size: 16, lineHeightPx: 22, weight: '500', fill: '#e0e7ff' },
      contact: { size: 14, lineHeightPx: 19, fill: '#e0e7ff' },
      body: { size: 14, lineHeightPx: 20, fill: '#374151' },
      muted: { size: 14, lineHeightPx: 20, fill: '#4b5563' },
      itemTitle: { size: 15, lineHeightPx: 20, fill: '#111827' },
      date: { size: 14, lineHeightPx: 18, fill: '#6b7280' },
      section: { size: 14, lineHeightPx: 18, fill: 'theme', underline: true },
    },
    contact: {
      iconSize: 14,
      iconGap: 8,
      columnGap: 20,
      rowGap: 5,
      top: 124,
      leftColumnX: 40,
      rightColumnX: 407,
      width: 280,
      color: '#e0e7ff',
      layout: 'grid',
    },
    photo: {
      size: 100,
      top: 40,
      right: 50,
      borderWidth: 3,
      borderColor: '#ffffff',
      shadowColor: 'rgba(0,0,0,0.10)',
      shadowBlur: 10,
      shadowOffsetY: 4,
    },
    body: {
      startY: 219,
      continuationTop: 62,
      bottomPadding: 56,
      firstPageBottomPadding: 50,
      sectionGap: 38,
      itemGap: 17,
      compactItemGap: 10,
    },
    skillPill: {
      mode: 'pills',
      fontSize: 13,
      lineHeightPx: 17,
      height: 22,
      paddingX: 8,
      gapX: 7,
      gapY: 5,
      fill: '#e5e7eb',
      textFill: '#1f2937',
      radius: 11,
    },
    qr: {
      bottom: 40,
      right: 40,
      safeGapX: 18,
      safeGapY: 14,
      itemIconSize: 20,
      qrSize: 72,
      gap: 15,
      iconToQrGap: 4,
      padding: 10,
      radius: 8,
      borderColor: '#e5e7eb',
      shadowColor: 'rgba(15,23,42,0.16)',
      shadowBlur: 10,
      shadowOffsetY: 4,
    },
  },
  'template-classic': {
    template: 'template-classic',
    fontFamily: 'Poppins',
    page: { width: A4_WIDTH_PX, height: A4_HEIGHT_PX, paddingX: 40 },
    header: {
      kind: 'plain',
      height: 174,
      nameY: 40,
      jobY: 83,
      ruleY: 158,
      ruleColor: '#e5e7eb',
      photoReservedWidth: 170,
    },
    typography: {
      name: { size: 32, lineHeightPx: 38, weight: '600', fill: 'theme' },
      job: { size: 18, lineHeightPx: 24, weight: '500', fill: '#4b5563' },
      contact: { size: 13, lineHeightPx: 18, fill: '#374151' },
      body: { size: 14, lineHeightPx: 20, fill: '#374151' },
      muted: { size: 14, lineHeightPx: 20, fill: '#4b5563' },
      itemTitle: { size: 15, lineHeightPx: 20, fill: '#111827' },
      date: { size: 12, lineHeightPx: 16, fill: '#6b7280' },
      section: { size: 16, lineHeightPx: 21, fill: 'theme', underline: true },
    },
    contact: {
      iconSize: 14,
      iconGap: 6,
      columnGap: 24,
      rowGap: 8,
      top: 116,
      leftColumnX: 40,
      rightColumnX: 407,
      width: 690,
      color: '#374151',
      layout: 'wrap',
    },
    photo: {
      size: 100,
      top: 40,
      right: 50,
      borderWidth: 3,
      borderColor: '#e5e7eb',
      shadowColor: 'rgba(0,0,0,0.10)',
      shadowBlur: 10,
      shadowOffsetY: 4,
    },
    body: {
      startY: 202,
      continuationTop: 70,
      bottomPadding: 56,
      firstPageBottomPadding: 62,
      sectionGap: 40,
      itemGap: 17,
      compactItemGap: 10,
    },
    skillPill: {
      mode: 'inline',
      fontSize: 14,
      lineHeightPx: 20,
      height: 20,
      paddingX: 0,
      gapX: 18,
      gapY: 4,
      fill: 'transparent',
      textFill: '#374151',
      radius: 0,
    },
    qr: {
      bottom: 50,
      right: 40,
      safeGapX: 18,
      safeGapY: 14,
      itemIconSize: 20,
      qrSize: 72,
      gap: 15,
      iconToQrGap: 4,
      padding: 10,
      radius: 8,
      borderColor: '#e5e7eb',
      shadowColor: 'rgba(15,23,42,0.16)',
      shadowBlur: 10,
      shadowOffsetY: 4,
    },
  },
  'template-minimalist': {
    template: 'template-minimalist',
    fontFamily: 'Lato',
    page: { width: A4_WIDTH_PX, height: A4_HEIGHT_PX, paddingX: 40 },
    header: {
      kind: 'minimal',
      height: 164,
      nameY: 40,
      jobY: 76,
      ruleY: 151,
      ruleColor: '#111827',
      photoReservedWidth: 170,
    },
    typography: {
      name: { size: 26, lineHeightPx: 32, weight: '700', fill: '#111827', uppercase: true, letterSpacing: 2 },
      job: { size: 16, lineHeightPx: 22, weight: '400', fill: '#6b7280' },
      contact: { size: 12, lineHeightPx: 17, fill: '#4b5563' },
      body: { size: 13, lineHeightPx: 19, fill: '#374151' },
      muted: { size: 13, lineHeightPx: 19, fill: '#4b5563' },
      itemTitle: { size: 14, lineHeightPx: 19, fill: '#111827' },
      date: { size: 12, lineHeightPx: 16, fill: '#6b7280' },
      section: { size: 13, lineHeightPx: 18, fill: '#111827', underline: false },
    },
    contact: {
      iconSize: 14,
      iconGap: 8,
      columnGap: 24,
      rowGap: 8,
      top: 108,
      leftColumnX: 40,
      rightColumnX: 407,
      width: 690,
      color: '#4b5563',
      layout: 'wrap',
    },
    photo: {
      size: 100,
      top: 40,
      right: 50,
      borderWidth: 3,
      borderColor: '#e5e7eb',
      shadowColor: 'rgba(0,0,0,0.10)',
      shadowBlur: 10,
      shadowOffsetY: 4,
    },
    body: {
      startY: 192,
      continuationTop: 70,
      bottomPadding: 56,
      firstPageBottomPadding: 62,
      sectionGap: 28,
      itemGap: 15,
      compactItemGap: 8,
    },
    skillPill: {
      mode: 'inline',
      fontSize: 13,
      lineHeightPx: 19,
      height: 19,
      paddingX: 0,
      gapX: 18,
      gapY: 4,
      fill: 'transparent',
      textFill: '#374151',
      radius: 0,
    },
    qr: {
      bottom: 50,
      right: 40,
      safeGapX: 18,
      safeGapY: 14,
      itemIconSize: 20,
      qrSize: 72,
      gap: 15,
      iconToQrGap: 4,
      padding: 10,
      radius: 8,
      borderColor: '#e5e7eb',
      shadowColor: 'rgba(15,23,42,0.16)',
      shadowBlur: 10,
      shadowOffsetY: 4,
    },
  },
} as const;

export function getCanvasTemplateSpec(template?: Style['template']): CanvasTemplateSpec {
  return CANVAS_TEMPLATE_SPECS[template || 'template-modern'] || CANVAS_TEMPLATE_SPECS['template-modern'];
}
