import { randomBytes } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../server/supabase/serverClient.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const name = String(req.body?.name || '').trim() || 'Cliente';
    const phone = String(req.body?.phone || '').trim();
    const client = {
      id: randomBytes(16).toString('hex'),
      name,
      email: `${randomBytes(8).toString('hex')}@guest.local`,
      phone,
      isGuest: true,
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    if (hasSupabaseServerConfig()) {
      const supabase = getSupabaseServerClient();
      await supabase.from('clients').insert(client);
    }

    return res.status(200).json({ guestToken: `guest_${client.id}`, client });
  } catch (error: any) {
    console.error('[public-guest-start]', error);
    return res.status(500).json({ error: error?.message || 'Nao foi possivel iniciar convidado.' });
  }
}
