import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../server/supabase/serverClient.js';

function actionName(req: VercelRequest) {
  return String(req.query.action || '').trim();
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  try {
    const action = actionName(req);

    if (action === 'ai-suggest') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
      return res.status(200).json({
        title: 'Ideia de conteudo',
        caption: 'Publique uma atualizacao curta e objetiva para manter o app ativo.',
        hashtags: ['app', 'cliente'],
        suggestions: [
          { title: 'Atualizacao rapida', caption: 'Conte ao cliente o que esta disponivel hoje.' }
        ]
      });
    }

    if (action === 'approve-campaign') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
      if (hasSupabaseServerConfig() && req.body?.draftId) {
        const supabase = getSupabaseServerClient();
        await supabase
          .from('feed_campaign_drafts')
          .update({ status: 'approved', updatedAt: new Date().toISOString() })
          .eq('id', req.body.draftId);
      }
      return res.status(200).json({ ok: true, push: { sent: 0 } });
    }

    if (action === 'instagram-auth-url') {
      return res.status(200).json({ ok: false, configured: false, authUrl: null, message: 'Instagram nao configurado.' });
    }

    if (action === 'instagram-sync') {
      return res.status(200).json({ ok: true, synced: 0, message: 'Instagram nao configurado.' });
    }

    return res.status(404).json({ error: 'Feed action not found.' });
  } catch (error: any) {
    console.error('[feed]', error);
    return res.status(500).json({ error: error?.message || 'Feed API failed.' });
  }
}
