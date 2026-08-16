import type { VercelRequest, VercelResponse } from '../../server/http/vercelTypes.js';
import { trackAnalyticsEvent } from '../../server/supabase/analytics.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed.' });

  try {
    const { event, resume, amount, paymentId } = req.body || {};
    await trackAnalyticsEvent(event, resume, amount, paymentId);
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('[analytics/track]', error);
    return res.status(200).json({ ok: false });
  }
}
