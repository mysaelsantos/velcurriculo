import type { ResumeRenderEngine, Style } from '../types';

export const CANVA_TEST_HOST = 'teste.velcurriculo.com.br';
export const NAV_EXPERIMENT_HOST = 'velcurriculo.com.br';
export const CANVA_PRODUCTION_HOSTS = new Set(['velcurriculo.com.br', 'www.velcurriculo.com.br']);
export const CANVA_RESERVED_HOSTS = new Set([
  'velcurriculo.com.br',
  'www.velcurriculo.com.br',
  'admin.velcurriculo.com.br',
  CANVA_TEST_HOST,
  NAV_EXPERIMENT_HOST,
]);

const CANVA_SUPPORTED_TEMPLATES = new Set<Style['template']>([
  'template-modern',
  'template-classic',
  'template-minimalist',
]);
const CANVA_LEGACY_TEMPLATE_ALIASES = new Set(['modern', 'classic', 'minimalist']);

export function normalizeHostname(hostname: string) {
  return hostname.toLowerCase();
}

export function isLocalDevHost(hostname: string) {
  const normalized = normalizeHostname(hostname);
  return normalized === 'localhost'
    || normalized === '127.0.0.1'
    || normalized === '::1'
    || /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalized)
    || /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(normalized)
    || /^192\.168\.\d{1,3}\.\d{1,3}$/.test(normalized);
}

export function isAdminHost(hostname: string) {
  return normalizeHostname(hostname).startsWith('admin.');
}

export function isPublicResumeHost(hostname: string) {
  const normalized = normalizeHostname(hostname);
  return normalized.endsWith('.velcurriculo.com.br') && !CANVA_RESERVED_HOSTS.has(normalized);
}

export function canAccessCanvaLab(hostname: string, isDev: boolean) {
  const normalized = normalizeHostname(hostname);
  return normalized === CANVA_TEST_HOST || (isDev && isLocalDevHost(normalized));
}

export function isCanvaTemplateSupported(template?: Style['template'] | string) {
  if (!template) return true;
  const normalized = String(template).trim();
  return CANVA_SUPPORTED_TEMPLATES.has(normalized as Style['template'])
    || CANVA_LEGACY_TEMPLATE_ALIASES.has(normalized);
}

export function resolveMainRenderEngine({
  hostname,
  template,
  routePath,
  isProfileRoute,
  canAccessLab = false,
}: {
  hostname: string;
  isDev: boolean;
  template?: Style['template'];
  routePath: string;
  isProfileRoute: boolean;
  canAccessLab?: boolean;
}): ResumeRenderEngine {
  const normalized = normalizeHostname(hostname);
  const isCanvaLabRoute = canAccessLab && (routePath === '#/canva-lab' || routePath === '#canva-lab');

  if (isAdminHost(normalized) || isPublicResumeHost(normalized) || isCanvaLabRoute || isProfileRoute) {
    return 'legacy';
  }

  // O Canva Engine e o caminho padrao do editor principal. Se um curriculo
  // antigo trouxer um template fora do contrato atual, o builder normaliza para
  // Modern em vez de reabrir o legado silenciosamente.
  return 'canva';
}
