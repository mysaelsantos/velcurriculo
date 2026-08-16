export interface HeaderContrastColors {
  isLight: boolean;
  primary: string;
  secondary: string;
  rule: string;
}

const DEFAULT_THEME_COLOR = '#002E9E';

const normalizeHexColor = (value?: string) => {
  const clean = (value || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return DEFAULT_THEME_COLOR;
  return `#${clean.toUpperCase()}`;
};

const hexToRgb = (hex: string) => {
  const normalized = normalizeHexColor(hex).slice(1);
  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16),
  };
};

const channelToLinear = (channel: number) => {
  const normalized = channel / 255;
  return normalized <= 0.03928
    ? normalized / 12.92
    : Math.pow((normalized + 0.055) / 1.055, 2.4);
};

export const getRelativeLuminance = (hex: string) => {
  const { r, g, b } = hexToRgb(hex);
  return (
    0.2126 * channelToLinear(r)
    + 0.7152 * channelToLinear(g)
    + 0.0722 * channelToLinear(b)
  );
};

export const getHeaderContrastColors = (themeColor?: string): HeaderContrastColors => {
  const luminance = getRelativeLuminance(normalizeHexColor(themeColor));
  const isLight = luminance >= 0.58;

  if (isLight) {
    return {
      isLight,
      primary: '#111827',
      secondary: '#1F2937',
      rule: 'rgba(17,24,39,0.28)',
    };
  }

  return {
    isLight,
    primary: '#FFFFFF',
    secondary: '#E0E7FF',
    rule: 'rgba(255,255,255,0.30)',
  };
};

export const getReadableAccentColor = (themeColor?: string) => {
  const normalized = normalizeHexColor(themeColor);
  const luminance = getRelativeLuminance(normalized);
  return luminance >= 0.58 ? '#111827' : normalized;
};
