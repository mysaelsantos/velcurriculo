const runtimeEnv = (import.meta as any).env || (typeof process !== 'undefined' ? process.env : {});
const configuredApiBase = (runtimeEnv.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${configuredApiBase}${normalizedPath}`;
}

export function apiOrigin(): string {
  if (configuredApiBase) return configuredApiBase;
  return typeof window !== 'undefined' ? window.location.origin : '';
}
