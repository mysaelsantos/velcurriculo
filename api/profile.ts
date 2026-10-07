import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { bearerToken } from '../server/http/auth.js';
import {
  createAdminCoupon,
  getAdminDashboardSummary,
  getAdminBugReportsPage,
  getAdminCouponsPage,
  getAdminLeadsPage,
  getAdminPdfRendersPage,
  getAdminRecentActivity,
  getAdminRealtimeHealth,
  getAdminReviewsPage,
  getAdminSitesPage,
  getAdminTransactionsPage,
  updateAdminBugReport,
  updateAdminReview,
  verifySupabaseAdmin
} from '../server/supabase/admin.js';
import { getAffiliateDashboard, requestAffiliateWithdraw, validateCoupon } from '../server/supabase/coupons.js';
import {
  checkPublicSlugAvailability,
  getProfileBySession,
  getProfileDashboard,
  getPortalSettings,
  getPublicResumeSite,
  getUserPortalDashboard,
  loginProfile,
  markPortalNotificationRead,
  revokeProfileSession,
  saveAuthPublicResumeSite,
  savePortalSettings,
  savePublicResumeSite,
  startPortalJobApplication,
  setupProfilePin,
  togglePortalSavedJob
} from '../server/supabase/profiles.js';
import { curriculoDoWhatsapp } from '../server/supabase/whatsappLinks.js';

function routeName(req: VercelRequest) {
  return String(req.query.route || '').trim();
}

function positiveInt(value: unknown, fallback: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), max);
}

function yyyyMmDd(value: unknown, fallback: string) {
  const text = String(value || '');
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : fallback;
}

function todayString() {
  return new Date().toISOString().slice(0, 10);
}

function daysAgoString(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const route = routeName(req);
  res.setHeader('Cache-Control', 'no-store');

  try {
    if (route === 'setup-pin') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const session = await setupProfilePin({ email: req.body?.email, setupToken: req.body?.setupToken, pin: req.body?.pin });
      if (!session) return res.status(401).json({ message: 'Token ou PIN invalido.' });
      return res.status(200).json(session);
    }

    if (route === 'login') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const session = await loginProfile(req.body?.email, req.body?.pin);
      if (!session) return res.status(401).json({ message: 'Email ou PIN invalido.' });
      return res.status(200).json(session);
    }

    if (route === 'logout') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      await revokeProfileSession(bearerToken(req));
      return res.status(200).json({ ok: true });
    }

    if (route === 'me') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const dashboard = await getProfileDashboard(bearerToken(req));
      if (!dashboard) return res.status(401).json({ message: 'Sessao invalida.' });
      return res.status(200).json(dashboard);
    }

    if (route === 'resumes') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const dashboard = await getProfileDashboard(bearerToken(req));
      if (!dashboard) return res.status(401).json({ message: 'Sessao invalida.' });
      return res.status(200).json({ resumes: dashboard.resumes, site: dashboard.site });
    }

    if (route === 'site') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const site = await savePublicResumeSite(bearerToken(req), req.body || {});
      if (!site) return res.status(401).json({ message: 'Sessao invalida.' });
      return res.status(200).json({ site });
    }

    if (route === 'check-slug') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const auth = await getProfileBySession(bearerToken(req));
      if (!auth) return res.status(401).json({ message: 'Sessao invalida.' });
      return res.status(200).json(await checkPublicSlugAvailability(req.body?.slug, auth.profile.id));
    }

    if (route === 'public-site') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const site = await getPublicResumeSite(String(req.query.slug || ''));
      if (!site) return res.status(404).json({ message: 'Site nao encontrado.' });
      return res.status(200).json({ site });
    }

    if (route === 'whatsapp-continuar') {
      // Link "continuar pelo site" mandado pelo bot do WhatsApp (?continuar=CODIGO).
      // Resposta igual para codigo invalido, vencido ou inexistente: nao da pista a quem chuta.
      // POST com o codigo no corpo: na query ele ficaria gravado no log de acesso.
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const doWhatsapp = await curriculoDoWhatsapp(req.body?.codigo);
      if (!doWhatsapp) return res.status(404).json({ message: 'Link expirado ou invalido.' });
      return res.status(200).json(doWhatsapp);
    }

    if (route === 'public-site-pdf') {
      return res.status(410).json({ message: 'Download publico usa o motor visual legado no navegador.' });
    }

    if (route === 'portal-settings') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      return res.status(200).json({ settings: await getPortalSettings() });
    }

    if (route === 'portal-me') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const dashboard = await getUserPortalDashboard(bearerToken(req));
      if (!dashboard) return res.status(401).json({ message: 'Sessao Supabase invalida.' });
      return res.status(200).json(dashboard);
    }

    if (route === 'portal-notification-read') {
      if (req.method !== 'PATCH') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const notification = await markPortalNotificationRead(bearerToken(req), String(req.body?.id || ''));
      if (!notification) return res.status(404).json({ message: 'Notificacao nao encontrada.' });
      return res.status(200).json({ notification });
    }

    if (route === 'portal-saved-job') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const result = await togglePortalSavedJob(bearerToken(req), String(req.body?.jobId || ''));
      if (!result) return res.status(401).json({ message: 'Sessao Supabase invalida.' });
      return res.status(200).json(result);
    }

    if (route === 'portal-site') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const site = await saveAuthPublicResumeSite(bearerToken(req), req.body || {});
      if (!site) return res.status(401).json({ message: 'Sessao Supabase invalida.' });
      return res.status(200).json({ site });
    }

    if (route === 'portal-job-application') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const application = await startPortalJobApplication(bearerToken(req), req.body || {});
      if (!application) return res.status(401).json({ message: 'Sessao Supabase invalida.' });
      return res.status(200).json({ application });
    }

    if (route === 'admin-portal-settings') {
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin) return res.status(403).json({ message: 'Admin nao autorizado.' });
      if (req.method === 'GET') return res.status(200).json({ admin, settings: await getPortalSettings() });
      if (req.method === 'POST') {
        const result = await savePortalSettings(Array.isArray(req.body?.settings) ? req.body.settings : []);
        return res.status(200).json({ admin, ...result });
      }
      return res.status(405).json({ message: 'Metodo nao permitido.' });
    }

    if (route === 'coupons-validate') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed.' });
      const result = await validateCoupon(String(req.body?.code || ''), req.body?.email);
      if (!result.valid) return res.status(400).json({ message: result.message || 'Cupom invalido.' });
      return res.status(200).json(result);
    }

    if (route === 'affiliate-login') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const dashboard = await getAffiliateDashboard(req.body?.code, req.body?.pin);
      if (!dashboard) return res.status(401).json({ message: 'Cupom ou PIN invalido.' });
      return res.status(200).json(dashboard);
    }

    if (route === 'affiliate-withdraw') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const result = await requestAffiliateWithdraw({
        code: req.body?.code,
        pin: req.body?.pin,
        pixKey: req.body?.pixKey
      });
      if (!result.ok) return res.status(result.status || 400).json({ message: result.message || 'Nao foi possivel solicitar saque.' });
      return res.status(200).json(result);
    }

    if (route === 'admin-v2-dashboard') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin) return res.status(403).json({ message: 'Admin nao autorizado.' });
      const summary = await getAdminDashboardSummary(
        yyyyMmDd(req.query.start, daysAgoString(30)),
        yyyyMmDd(req.query.end, todayString())
      );
      return res.status(200).json({ admin, summary });
    }

    if (route === 'admin-v2-leads') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json(await getAdminLeadsPage({
        limit: positiveInt(req.query.limit, 25, 100),
        cursor: typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined
      }));
    }

    if (route === 'admin-v2-transactions') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json(await getAdminTransactionsPage({
        limit: positiveInt(req.query.limit, 25, 100),
        cursor: typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined
      }));
    }

    if (route === 'admin-v2-pdfs') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json(await getAdminPdfRendersPage({
        limit: positiveInt(req.query.limit, 25, 100),
        search: typeof req.query.search === 'string' ? req.query.search : undefined
      }));
    }

    if (route === 'admin-v2-reviews') {
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin) return res.status(403).json({ message: 'Admin nao autorizado.' });
      if (req.method === 'GET') {
        return res.status(200).json(await getAdminReviewsPage({
          limit: positiveInt(req.query.limit, 25, 100),
          search: typeof req.query.search === 'string' ? req.query.search : undefined
        }));
      }
      if (req.method === 'PATCH') {
        return res.status(200).json(await updateAdminReview(String(req.body?.id || ''), {
          approved: req.body?.approved,
          delete: req.body?.delete
        }));
      }
      return res.status(405).json({ message: 'Metodo nao permitido.' });
    }

    if (route === 'admin-v2-bugs') {
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin) return res.status(403).json({ message: 'Admin nao autorizado.' });
      if (req.method === 'GET') {
        return res.status(200).json(await getAdminBugReportsPage({
          limit: positiveInt(req.query.limit, 25, 100),
          search: typeof req.query.search === 'string' ? req.query.search : undefined
        }));
      }
      if (req.method === 'PATCH') {
        return res.status(200).json(await updateAdminBugReport(String(req.body?.id || ''), String(req.body?.status || 'pending')));
      }
      return res.status(405).json({ message: 'Metodo nao permitido.' });
    }

    if (route === 'admin-v2-coupons') {
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin) return res.status(403).json({ message: 'Admin nao autorizado.' });
      if (req.method === 'GET') {
        return res.status(200).json(await getAdminCouponsPage({
          limit: positiveInt(req.query.limit, 25, 100),
          search: typeof req.query.search === 'string' ? req.query.search : undefined
        }));
      }
      if (req.method === 'POST') {
        const result = await createAdminCoupon(req.body || {});
        return res.status(result.ok ? 201 : (result.status || 400)).json(result);
      }
      return res.status(405).json({ message: 'Metodo nao permitido.' });
    }

    if (route === 'admin-v2-sites') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json(await getAdminSitesPage({
        limit: positiveInt(req.query.limit, 25, 100),
        search: typeof req.query.search === 'string' ? req.query.search : undefined
      }));
    }

    if (route === 'admin-v2-activity') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json({ admin, activity: await getAdminRecentActivity(positiveInt(req.query.limit, 20, 100)) });
    }

    if (route === 'admin-v2-realtime-health') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json({ admin, health: await getAdminRealtimeHealth() });
    }

    return res.status(404).json({ message: 'Rota de perfil nao encontrada.' });
  } catch (error: any) {
    console.error('[profile-router]', route, error);
    return res.status(error?.status || 500).json({ message: error?.message || 'Erro no perfil.' });
  }
}
