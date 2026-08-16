import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../server/supabase/serverClient.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const guestToken = String(req.body?.guestToken || req.query.guestToken || '');
    const clientId = guestToken.startsWith('guest_') ? guestToken.slice('guest_'.length) : '';

    if (!hasSupabaseServerConfig() || !clientId) return res.status(200).json({ quotes: [] });

    const supabase = getSupabaseServerClient();
    const { data, error } = await supabase
      .from('tattoo_quote_requests')
      .select('*')
      .eq('clientId', clientId)
      .order('createdAt', { ascending: false });

    if (error) throw error;
    return res.status(200).json({ quotes: data || [] });
  } catch (error: any) {
    console.error('[public-guest-quotes]', error);
    return res.status(500).json({ error: error?.message || 'Nao foi possivel carregar orcamentos.' });
  }
}
