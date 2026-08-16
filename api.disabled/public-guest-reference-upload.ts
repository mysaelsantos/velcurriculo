import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  return res.status(200).json({ ok: true, urls: [], paths: [] });
}
