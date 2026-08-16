import type { VercelRequest } from './vercelTypes.js';

export function bearerToken(req: VercelRequest) {
  const header = req.headers.authorization || req.headers.Authorization;
  return String(Array.isArray(header) ? header[0] : header || '').replace(/^Bearer\s+/i, '').trim();
}
