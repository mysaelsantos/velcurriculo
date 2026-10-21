import type { Style } from '../types.js';

export const MIN_RESUME_FONT_SCALE = 0.85;
export const MIN_RESUME_SPACING_SCALE = 0.8;
export const MIN_AUTO_FONT_SCALE = 0.9;
export interface ResumeScales { fontScale: number; spacingScale: number }

export const hasManualResumeScales = (style: Style) => style.fontScale !== undefined || style.spacingScale !== undefined;
export const isLegacyResumeFitEnabled = (style: Style) => style.fitToOnePage === true && !hasManualResumeScales(style);

const normalize = (value: unknown, minimum: number) => typeof value === 'number' && Number.isFinite(value)
  ? Math.round(Math.max(minimum, Math.min(1, value)) * 100) / 100 : 1;

export const getResumeScales = (style: Style): ResumeScales => ({
  fontScale: normalize(style.fontScale, MIN_RESUME_FONT_SCALE),
  spacingScale: normalize(style.spacingScale, MIN_RESUME_SPACING_SCALE),
});

export function withResumeScales(style: Style, scales: ResumeScales): Style {
  const next = { ...style };
  const normalized = getResumeScales({ ...style, ...scales });
  delete next.fitToOnePage;
  for (const key of ['fontScale', 'spacingScale'] as const) {
    if (normalized[key] === 1) delete next[key];
    else next[key] = normalized[key];
  }
  return next;
}
