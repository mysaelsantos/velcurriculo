import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../server/supabase/serverClient.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    if (hasSupabaseServerConfig() && req.body?.subscription?.endpoint) {
      const supabase = getSupabaseServerClient();
      await supabase.from('push_subscriptions').upsert({
        clientId: req.body?.clientId || req.body?.recipientId || null,
        endpoint: req.body.subscription.endpoint,
        subscription: req.body.subscription,
        keys: req.body.subscription.keys || {},
        user_agent: req.headers['user-agent'] || null,
        updated_at: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }, { onConflict: 'endpoint' });
    }

    return res.status(200).json({ ok: true, subscribed: true });
  } catch (error: any) {
    console.error('[push]', error);
    return res.status(500).json({ error: error?.message || 'Push subscription failed.' });
  }
}
