import { logServerError } from '../server/http/safeLogging.js';
import { validateRequestBodySize as safeBodySize } from '../server/http/guards.js';
import { protectRequest, limitSetting, safeRequestError } from '../server/http/requestSecurity.js';
import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../server/supabase/serverClient.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed.' });
  if (!hasSupabaseServerConfig()) return res.status(503).json({ message: 'Supabase não configurado.' });

  try {
    await protectRequest(req, 'reviews', limitSetting('REVIEWS_RATE_LIMIT_PER_HOUR', 10));
    if (!safeBodySize(req.body) || !Number.isInteger(req.body?.rating) || req.body.rating < 1 || req.body.rating > 5 || typeof req.body.text !== 'string' || req.body.text.length > 2000 || (req.body.author && (typeof req.body.author !== 'string' || req.body.author.length > 120)) || (req.body.email && (typeof req.body.email !== 'string' || req.body.email.length > 254))) return res.status(400).json({ message: 'Avaliação inválida.' });
    const supabase = getSupabaseServerClient();
    const { rating, text, author, email } = req.body || {};
    const { error } = await supabase.from('reviews').insert({
      author: author || 'Anônimo',
      email: email || 'não-informado',
      rating,
      text,
      approved: false
    });

    if (error) throw error;
    return res.status(200).json({ ok: true });
  } catch (error) {
    logServerError('[reviews]', error);
    const safe = safeRequestError(error);
    return res.status(safe.status).json({ message: safe.message });
  }
}
