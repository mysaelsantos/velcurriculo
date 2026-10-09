import { logServerError } from '../../server/http/safeLogging.js';
import type { VercelRequest, VercelResponse } from '../../server/http/vercelTypes.js';
import { trackAnalyticsEvent } from '../../server/supabase/analytics.js';
import { protectRequest } from '../../server/http/requestSecurity.js';
import { isValidResumePayload, validateRequestBodySize } from '../../server/http/guards.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed.' });

  if (req.query.security === 'csp') {
    try {
      await protectRequest(req, 'csp-report', 120);
      if (Buffer.byteLength(JSON.stringify(req.body || {})) > 16_000) return res.status(204).json({});
      const report = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      const blocked = String(report?.['csp-report']?.['blocked-uri'] || '');
      let origin = 'inline-or-other';
      try { origin = new URL(blocked).origin; } catch { /* Never log paths, queries, tokens or source samples. */ }
      console.warn('[security:csp]', { directive: String(report?.['csp-report']?.['effective-directive'] || '').replace(/[^a-z-]/g, '').slice(0, 40), blockedOrigin: origin });
    } catch { /* Reports are advisory and never affect navigation. */ }
    return res.status(204).json({});
  }
  try {
    await protectRequest(req, 'analytics', 120);
    if (!validateRequestBodySize(req.body)) return res.status(413).json({ ok: false });
    const { event, resume, amount, paymentId } = req.body || {};
    if (!['visitor', 'resume_generated', 'sale'].includes(event) || (event === 'resume_generated' && !isValidResumePayload(resume))) return res.status(400).json({ ok: false });
    await trackAnalyticsEvent(event, resume, amount, paymentId);
    return res.status(200).json({ ok: true });
  } catch (error) {
    logServerError('[analytics/track]', error);
    return res.status(200).json({ ok: false });
  }
}
