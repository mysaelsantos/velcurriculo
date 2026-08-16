import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../server/supabase/serverClient.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    if (hasSupabaseServerConfig() && req.body?.quoteId) {
      const supabase = getSupabaseServerClient();
      await supabase.from('tattoo_quote_requests').update({
        status: 'declined',
        declineReason: req.body?.reason || null,
        updatedAt: new Date().toISOString()
      }).eq('id', req.body.quoteId);
    }

    return res.status(200).json({ success: true, quoteId: req.body?.quoteId || null });
  } catch (error: any) {
    console.error('[public-guest-decline-quote]', error);
    return res.status(500).json({ error: error?.message || 'Nao foi possivel recusar.' });
  }
}
