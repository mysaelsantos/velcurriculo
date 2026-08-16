import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../server/supabase/serverClient.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const quote = req.body?.quote || {};
    const guestToken = String(req.body?.guestToken || '');
    const clientId = quote.clientId || (guestToken.startsWith('guest_') ? guestToken.slice('guest_'.length) : null);

    if (hasSupabaseServerConfig()) {
      const supabase = getSupabaseServerClient();
      const { error } = await supabase.from('tattoo_quote_requests').insert({
        ...quote,
        clientId,
        status: quote.status || 'pending',
        createdAt: quote.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      if (error) throw error;
    }

    return res.status(200).json({ ok: true, quote: { ...quote, clientId } });
  } catch (error: any) {
    console.error('[public-guest-quote]', error);
    return res.status(500).json({ error: error?.message || 'Nao foi possivel salvar orcamento.' });
  }
}
