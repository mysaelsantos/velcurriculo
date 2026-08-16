import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../server/supabase/serverClient.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed.' });
  if (!hasSupabaseServerConfig()) return res.status(503).json({ message: 'Supabase não configurado.' });

  try {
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
    console.error('[reviews]', error);
    return res.status(500).json({ message: 'Erro ao enviar avaliação.' });
  }
}
