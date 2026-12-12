import { logServerError } from '../server/http/safeLogging.js';
import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { protectLogin, recordLoginFailure, protectRequest, safeRequestError, limitSetting } from '../server/http/requestSecurity.js';
import { validateRequestBodySize,jsonSize } from '../server/http/guards.js';
import { authorizeDownload, ResumeOwnershipError } from '../server/security/downloadAuthorization.js';
import { listResumeConversations,saveResumeConversation } from '../server/supabase/resumeConversations.js';
import { uploadPortalAsset,uploadPortalVideo } from '../server/security/portalAssets.js';
import { isValidResumePayload } from '../server/http/guards.js';
import { bearerToken } from '../server/http/auth.js';
import {
  createAdminCoupon,
  resetAdminAffiliatePin,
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
  getOrCreateAuthProfile,
  getPortalSettings,
  getPublicResumeSite,
  getUserPortalDashboard,
  getPublishedPortalJobs,
  markPortalNotificationRead,
  revokeProfileSession,
  saveAuthPublicResumeSite,
  savePortalSettings,
  startPortalJobApplication,
  togglePortalSavedJob
} from '../server/supabase/profiles.js';
import { curriculoDoWhatsapp } from '../server/supabase/whatsappLinks.js';
import {enterWorkspace,exportWorkspace,shareWorkspaceResume} from '../server/security/workspaceTools.js';
import {getJobsCatalog} from '../server/jobs/catalog.js';
import {handleJobRoutes} from '../server/jobs/http.js';
import {publicJobApiCache} from '../server/jobs/publicApiCache.js';
import {readPublicJobSnapshot,hydratePublicJob} from '../server/jobs/registry.js';
import {parseJobSearch,searchJobs,publicJobProjection} from '../server/jobs/search.js';
import {jobUrl} from '../server/jobs/publication.js';
import {reviewJob} from '../server/jobs/review.js';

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
    if(route==='jobs-maintenance'||route==='jobs-indexing'||route==='jobs-empregando-sync'||route==='jobs-free-sync'||route==='jobs-automation-status'||route==='jobs-google-audit'||route==='jobs-qualification'){await handleJobRoutes(req,res,route);return;}
    const validBody=route==='portal-upload'&&req.body?.video?jsonSize(req.body)<=4_200_000:validateRequestBodySize(req.body);
    if (req.method !== 'GET' && !validBody) return res.status(413).json({ message: 'Pedido muito grande.' });
    await protectRequest(req, 'profile', limitSetting('PROFILE_RATE_LIMIT_PER_HOUR', 2400));
    if(await handleJobRoutes(req,res,route))return;
    if(route==='admin-job-publication'){
      if(req.method!=='POST')return res.status(405).json({message:'Método não permitido.'});
      const admin=await verifySupabaseAdmin(bearerToken(req));
      if(!admin||admin.role==='viewer')return res.status(403).json({message:'Admin não autorizado.'});
      return res.status(200).json(await reviewJob(req.body,admin.userId));
    }
    if (['login', 'affiliate-login', 'affiliate-withdraw', 'setup-pin'].includes(route)) await protectLogin(req, req.body?.email || req.body?.code);
    if (route === 'whatsapp-continuar') await protectRequest(req, 'whatsapp-link', 240);
    if (route === 'coupons-validate') await protectRequest(req, 'coupons', 60);
    if (['workspace-entry','workspace-export','workspace-share'].includes(route)) {
      if(req.method!=='POST')return res.status(405).json({message:'Método não permitido.'});
      const result=route==='workspace-entry'?await enterWorkspace(req,res):route==='workspace-share'?await shareWorkspaceResume(req):await exportWorkspace(req);
      return res.status(200).json(result);
    }
    if (route === 'resume-conversations') {
      if(req.method==='GET')return res.status(200).json(await listResumeConversations(bearerToken(req)));
      if(req.method==='PUT')return res.status(200).json(await saveResumeConversation(bearerToken(req),req.body));
      if(req.method==='DELETE')return res.status(200).json(await saveResumeConversation(bearerToken(req),req.body,true));
      return res.status(405).json({message:'Método não permitido.'});
    }
    if (route === 'download-authorize' || route === 'download-check') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Método não permitido.' });
      if (!isValidResumePayload(req.body?.resume)) return res.status(400).json({ message: 'Currículo inválido.' });
      await protectRequest(req, 'download-authorize', 180);
      try { return res.status(200).json(await authorizeDownload(req.body,bearerToken(req),route==='download-authorize')); }
      catch(error){
        if(error instanceof ResumeOwnershipError)return res.status(409).json({code:'RESUME_OWNER_CHANGED',message:error.message,paidResume:error.paidResume,paymentId:error.paymentId,assessment:error.assessment});
        throw error;
      }
    }
    if (route === 'portal-upload') {
      if(req.method!=='POST')return res.status(405).json({message:'Método não permitido.'});
      const admin=await verifySupabaseAdmin(bearerToken(req));
      if(!admin||admin.role==='viewer')return res.status(403).json({message:'Admin não autorizado.'});
      await protectRequest(req,'portal-upload',limitSetting('PORTAL_UPLOAD_RATE_LIMIT_PER_HOUR',60));
      return res.status(200).json(req.body?.video?await uploadPortalVideo(req.body.video):await uploadPortalAsset(req.body?.image));
    }
    if (route === 'setup-pin' || route === 'login') {
      return res.status(410).json({message:'O acesso ao perfil agora é feito somente com Google.'});
    }

    if (route === 'logout') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      await revokeProfileSession(bearerToken(req));
      return res.status(200).json({ ok: true });
    }

    if (route === 'me') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const dashboard = await getUserPortalDashboard(bearerToken(req));
      if (!dashboard) return res.status(401).json({ message: 'Sessao invalida.' });
      return res.status(200).json(dashboard);
    }

    if (route === 'resumes') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const dashboard = await getUserPortalDashboard(bearerToken(req));
      if (!dashboard) return res.status(401).json({ message: 'Sessao invalida.' });
      return res.status(200).json({ resumes: dashboard.resumes, site: dashboard.site });
    }

    if (route === 'site') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const site = await saveAuthPublicResumeSite(bearerToken(req), req.body || {});
      if (!site) return res.status(401).json({ message: 'Sessao invalida.' });
      return res.status(200).json({ site });
    }

    if (route === 'check-slug') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const auth = await getOrCreateAuthProfile(bearerToken(req));
      if (!auth) return res.status(401).json({ message: 'Sessao invalida.' });
      return res.status(200).json(await checkPublicSlugAvailability(req.body?.slug, auth.id));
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
      let downloadAuthorized = false;
      if (doWhatsapp.situacao === 'pago') {
        try { await authorizeDownload({ whatsappCode: req.body.codigo, resume: doWhatsapp.resume }, '', false); downloadAuthorized = true; }
        catch (error: any) { if (![403, 409].includes(error?.status)) throw error; }
      }
      return res.status(200).json({ ...doWhatsapp, downloadAuthorized });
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
    if (route === 'jobs-feed') {
      if(req.method!=='GET')return res.status(405).json({message:'Método não permitido.'});
      const catalog=await getJobsCatalog();
      const filters=parseJobSearch(req.query);
      const now=new Date(),snapshot=await readPublicJobSnapshot(catalog,now);
      const result=searchJobs(snapshot,filters);
      // Personal searches, favorites, pagination revisions and partial upstream
      // responses keep the original no-store behavior.
      if(!filters.q&&!filters.location&&!filters.ids&&!filters.revision&&!catalog.unavailableSources.length)
        res.setHeader('Cache-Control',publicJobApiCache(req.headers,snapshot,now,new Date()));
      return res.status(200).json({...result,source:catalog.provider,sources:catalog.sources,unavailableSources:catalog.unavailableSources,updatedAt:catalog.fetchedAt});
    }
    if(route==='job-detail'){
      if(req.method!=='GET')return res.status(405).json({message:'Método não permitido.'});
      const id=typeof req.query.jobId==='string'?req.query.jobId:'';
      if(!/^[a-f0-9-]{36}$/i.test(id))return res.status(404).json({message:'Vaga não encontrada.'});
      const catalog=await getJobsCatalog().catch(()=>undefined),now=new Date();
      const entry=(await readPublicJobSnapshot(catalog,now)).find(entry=>entry.job.id===id);
      if(!entry)return res.status(404).json({message:'Vaga não encontrada.'});
      const full=await hydratePublicJob(entry),job=publicJobProjection(full.job);
      if(full.state==='open'&&catalog&&!catalog.unavailableSources.length)
        res.setHeader('Cache-Control',publicJobApiCache(req.headers,[full],now,new Date()));
      return res.status(200).json({job,state:full.state});
    }
    if (route === 'portal-jobs') {
      if(req.method!=='GET')return res.status(405).json({message:'Método não permitido.'});
      return res.status(200).json({jobs:await getPublishedPortalJobs()});
    }

    if (route === 'portal-notification-read') {
      if (req.method !== 'PATCH') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const notification = await markPortalNotificationRead(bearerToken(req), String(req.body?.id || ''));
      if (!notification) return res.status(404).json({ message: 'Notificacao nao encontrada.' });
      return res.status(200).json({ notification });
    }

    if (route === 'portal-saved-job') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const result = await togglePortalSavedJob(bearerToken(req), String(req.body?.jobId || ''),req.body?.saved);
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
      if (!admin || (req.method !== 'GET' && admin.role === 'viewer')) return res.status(403).json({ message: 'Admin nao autorizado.' });
      if (req.method === 'GET') return res.status(200).json({ admin, settings: await getPortalSettings() });
      if (req.method === 'POST') {
        const result = await savePortalSettings(req.body?.settings);
        return res.status(200).json({ admin, ...result });
      }
      return res.status(405).json({ message: 'Metodo nao permitido.' });
    }

    if (route === 'coupons-validate') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed.' });
      if(req.body?.resume!==undefined&&!isValidResumePayload(req.body.resume))return res.status(400).json({message:'Currículo inválido.'});
      const result = await validateCoupon(req.body?.code ?? '', req.body?.email,req.body?.resume);
      if (!result.valid) return res.status(400).json({ valid: false, reason: result.reason, message: result.message || 'Cupom invalido.' });
      return res.status(200).json(result);
    }

    if (route === 'affiliate-login') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      if (!await getOrCreateAuthProfile(bearerToken(req))) return res.status(401).json({message:'Entre com Google para acessar seus cupons.'});
      const dashboard = await getAffiliateDashboard(req.body?.code, req.body?.pin);
      if (!dashboard) { await recordLoginFailure(req, req.body?.code); return res.status(401).json({ message: 'Cupom ou PIN invalido.' }); }
      return res.status(200).json(dashboard);
    }

    if (route === 'affiliate-withdraw') {
      if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });
      if (!await getOrCreateAuthProfile(bearerToken(req))) return res.status(401).json({message:'Entre com Google para acessar seus cupons.'});
      const result = await requestAffiliateWithdraw({
        code: req.body?.code,
        pin: req.body?.pin,
        pixKey: req.body?.pixKey
      });
      if (!result.ok) { if (result.status === 401) await recordLoginFailure(req, req.body?.code); return res.status(result.status || 400).json({ message: result.message || 'Nao foi possivel solicitar saque.' }); }
      return res.status(200).json(result);
    }

    if (route === 'admin-v2-dashboard') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin || (req.method !== 'GET' && admin.role === 'viewer')) return res.status(403).json({ message: 'Admin nao autorizado.' });
      const summary = await getAdminDashboardSummary(
        yyyyMmDd(req.query.start, daysAgoString(30)),
        yyyyMmDd(req.query.end, todayString())
      );
      return res.status(200).json({ admin, summary });
    }

    if (route === 'admin-v2-leads') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin || (req.method !== 'GET' && admin.role === 'viewer')) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json(await getAdminLeadsPage({
        limit: positiveInt(req.query.limit, 25, 100),
        cursor: typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined
      }));
    }

    if (route === 'admin-v2-transactions') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin || (req.method !== 'GET' && admin.role === 'viewer')) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json(await getAdminTransactionsPage({
        limit: positiveInt(req.query.limit, 25, 100),
        cursor: typeof req.query.cursor === 'string' ? req.query.cursor : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined
      }));
    }

    if (route === 'admin-v2-pdfs') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin || (req.method !== 'GET' && admin.role === 'viewer')) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json(await getAdminPdfRendersPage({
        limit: positiveInt(req.query.limit, 25, 100),
        search: typeof req.query.search === 'string' ? req.query.search : undefined
      }));
    }

    if (route === 'admin-v2-reviews') {
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin || (req.method !== 'GET' && admin.role === 'viewer')) return res.status(403).json({ message: 'Admin nao autorizado.' });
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
      if (!admin || (req.method !== 'GET' && admin.role === 'viewer')) return res.status(403).json({ message: 'Admin nao autorizado.' });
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
      if (!admin || (req.method !== 'GET' && admin.role === 'viewer')) return res.status(403).json({ message: 'Admin nao autorizado.' });
      if (req.method === 'GET') {
        return res.status(200).json(await getAdminCouponsPage({
          limit: positiveInt(req.query.limit, 25, 100),
          search: typeof req.query.search === 'string' ? req.query.search : undefined
        }));
      }
      if (req.method === 'PATCH') {
        const result = await resetAdminAffiliatePin(req.body?.code, req.body?.pin);
        return res.status(result.ok ? 200 : result.status || 400).json(result);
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
      if (!admin || (req.method !== 'GET' && admin.role === 'viewer')) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json(await getAdminSitesPage({
        limit: positiveInt(req.query.limit, 25, 100),
        search: typeof req.query.search === 'string' ? req.query.search : undefined
      }));
    }

    if (route === 'admin-v2-activity') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin || (req.method !== 'GET' && admin.role === 'viewer')) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json({ admin, activity: await getAdminRecentActivity(positiveInt(req.query.limit, 20, 100)) });
    }

    if (route === 'admin-v2-realtime-health') {
      if (req.method !== 'GET') return res.status(405).json({ message: 'Metodo nao permitido.' });
      const admin = await verifySupabaseAdmin(bearerToken(req));
      if (!admin || (req.method !== 'GET' && admin.role === 'viewer')) return res.status(403).json({ message: 'Admin nao autorizado.' });
      return res.status(200).json({ admin, health: await getAdminRealtimeHealth() });
    }

    return res.status(404).json({ message: 'Rota de perfil nao encontrada.' });
  } catch (error: any) {
    logServerError('[profile-router]', error);
    const safe = safeRequestError(error);
    return res.status(safe.status).json({ message: safe.message });
  }
}
