import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../server/supabase/serverClient.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed.' });
  if (!hasSupabaseServerConfig()) return res.status(503).json({ message: 'Supabase não configurado.' });

  try {
    const supabase = getSupabaseServerClient();
    const body = req.body || {};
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
    console.error('[bug-reports]', error);
    return res.status(500).json({ message: 'Erro ao reportar bug.' });
  }
}
