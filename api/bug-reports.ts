import { logServerError } from '../server/http/safeLogging.js';
import { validateRequestBodySize as safeBodySize } from '../server/http/guards.js';
import { protectRequest, limitSetting, safeRequestError } from '../server/http/requestSecurity.js';
import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../server/supabase/serverClient.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed.' });
  if (!hasSupabaseServerConfig()) return res.status(503).json({ message: 'Supabase não configurado.' });

  try {
    await protectRequest(req, 'bugs', limitSetting('BUGS_RATE_LIMIT_PER_HOUR', 10));
    if (!safeBodySize(req.body) || typeof req.body?.description !== 'string' || !req.body.description.trim() || req.body.description.length > 8000 || (req.body.images && (!Array.isArray(req.body.images) || req.body.images.length > 10 || req.body.images.some((image: unknown) => typeof image !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image))))) return res.status(400).json({ message: 'Relato inválido ou muito grande.' });
    const supabase = getSupabaseServerClient();
    const body = req.body || {};
    if (['userName', 'userEmail', 'userAgent', 'url'].some(key => body[key] !== undefined && (typeof body[key] !== 'string' || body[key].length > 2000))) return res.status(400).json({ message: 'Dados do relato inválidos.' });
    const { error } = await supabase.from('bug_reports').insert({
      description: body.description,
      images: body.images || [],
      user_name: body.userName || 'Anônimo',
      user_email: body.userEmail || 'sem-email',
      user_agent: body.userAgent,
      url: body.url,
      status: 'pending'
    });

    if (error) throw error;
    return res.status(200).json({ ok: true });
  } catch (error) {
    logServerError('[bug-reports]', error);
    const safe = safeRequestError(error);
    return res.status(safe.status).json({ message: safe.message });
  }
}
