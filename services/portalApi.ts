import type { JobApplication,JobPost,SavedJob,ProfileSession, StoreSetting, UserPortalDashboard } from '../types';
import {readProfileResponse,ProfileRequestError} from './profileAccess';

export type PortalSettingsMap = Record<string, string>;

export const DEFAULT_PORTAL_SETTINGS: PortalSettingsMap = {
  store_name: 'Vel Curriculo',
  'theme.primary_color': '#00BF62',
  'theme.bg_color': '#111111',
  'theme.card_bg_color': '#222222',
  'theme.text_color': '#ffffff',
  'theme.font_family': 'Inter, sans-serif',
  'theme.heading_font': 'Inter, sans-serif',
  'theme.btn_radius': '8',
  'theme.card_radius': '12',
  'theme.card_shadow': 'true',
  'navbar.default_tab': 'agendar',
  'navbar.show_labels': 'true',
  'navbar.active_color': '#00BF62',
  'navbar.tab_order': '["agendar","historico","feed","planos","perfil"]',
  'navbar.tab_agendar_visible': 'true',
  'navbar.tab_historico_visible': 'true',
  'navbar.tab_feed_visible': 'true',
  'navbar.tab_planos_visible': 'true',
  'navbar.tab_perfil_visible': 'true',
  'navbar.tab_agendar_label': 'Currículos',
  'navbar.tab_historico_label': 'Site',
  'navbar.tab_feed_label': 'Vagas',
  'navbar.tab_planos_label': 'Avisos',
  'navbar.tab_perfil_label': 'Perfil',
  'loading.enabled': 'true',
  'loading.title': 'Vel Curriculo',
  'loading.subtitle': 'Preparando seu painel profissional',
  'hero.title': 'Seu painel profissional',
  'hero.subtitle': 'Curriculos, site publico, vagas e notificacoes em uma experiencia de app.',
  'hero.badge': 'Area do usuario',
  'curriculos.empty_title': 'Nenhum curriculo pago',
  'curriculos.empty_body': 'Quando uma compra for aprovada, seus curriculos aparecem aqui.',
  'site.empty_title': 'Site publico',
  'site.empty_body': 'Publique uma pagina profissional a partir do seu curriculo.',
  'vagas.empty_title': 'Vagas chegando',
  'vagas.empty_body': 'Novas oportunidades aparecerão aqui.',
  'notificacoes.empty_title': 'Sem notificacoes',
  'notificacoes.empty_body': 'Alertas sobre curriculos, sites e vagas vao aparecer aqui.',
  'profile.title': 'Meu Perfil',
  'pwa_store_name': 'Vel Curriculo',
  'pwa_store_short_name': 'Vel',
  'pwa_store_description': 'Crie curriculos, publique seu site profissional e acompanhe vagas.',
  'pwa_store_start_url': '/#/portal',
  'pwa_store_theme_color': '#00BF62',
  'pwa_store_bg_color': '#111111',
  'pwa_store_display': 'standalone',
  'pwa_store_orientation': 'portrait-primary',
  'pwa_store_categories': 'business,productivity',
  'pwa.install_prompt_enabled': 'true',
  'announcement.enabled': 'false',
  'announcement.text': '',
  'announcement.type': 'info',
  'announcement.dismissible': 'true',
  'footer.text': 'Vel Curriculo',
  'branding.show_powered_by': 'false',
  'seo.title': 'Vel Curriculo | Painel profissional',
  'seo.description': 'Gerencie curriculos, site publico e oportunidades em um painel profissional.',
};

async function readJson<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.message || data?.error || `Erro HTTP ${response.status}`);
  }
  return data as T;
}

export function settingsArrayToMap(settings: StoreSetting[] = []): PortalSettingsMap {
  const map = { ...DEFAULT_PORTAL_SETTINGS };
  for (const item of settings) {
    if (item.key && item.value != null) map[item.key] = item.value;
  }
  if (map['portal.primary_color'] && !settings.some(item => item.key === 'theme.primary_color')) map['theme.primary_color'] = map['portal.primary_color'];
  if (map['portal.background'] && !settings.some(item => item.key === 'theme.bg_color')) map['theme.bg_color'] = map['portal.background'];
  return map;
}

export async function fetchPortalSettings(): Promise<PortalSettingsMap> {
  return settingsArrayToMap(await fetchPortalSettingRows());
}

function readSettingRows(data: unknown): StoreSetting[] {
  const rows = (data as {settings?: unknown} | null)?.settings;
  if (!Array.isArray(rows) || rows.some(item => !item || typeof item.key !== 'string' || (item.value !== null && typeof item.value !== 'string'))) {
    throw new Error('Não foi possível carregar as configurações. Tente novamente.');
  }
  return rows;
}

export async function fetchPortalSettingRows(): Promise<StoreSetting[]> {
  return readSettingRows(await readJson(await fetch('/api/portal/settings', {cache:'no-store'})));
}

export async function saveAdminPortalSettingRows(token: string, settings: Array<{key: string; value: string}>): Promise<StoreSetting[]> {
  const data = await readJson<{settings: StoreSetting[]; skipped?: boolean}>(await fetch('/api/admin/portal-settings', {
    method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({settings}),
  }));
  if (data?.skipped) throw new Error('Não foi possível salvar agora. Suas alterações continuam aqui para tentar novamente.');
  return readSettingRows(data);
}

export async function fetchPortalDashboard(token: string,signal?:AbortSignal): Promise<UserPortalDashboard> {
  const data=await readProfileResponse<UserPortalDashboard>(await fetch('/api/portal/me', {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}` },
    signal,
  }));
  const text=(value:unknown)=>value==null||typeof value==='string';
  if(!data.profile?.id || typeof data.profile.email!=='string'||!text(data.profile.name)||typeof data.suggestedSlug!=='string'
    || !['account','purchase'].includes(data.access) || !Array.isArray(data.resumes)
    || !Array.isArray(data.jobs)||!Array.isArray(data.notifications)||!Array.isArray(data.savedJobs)||!Array.isArray(data.applications)
    ||data.resumes.some(row=>!row?.id||row.profileId!==data.profile.id||!row.resumeSnapshot?.personalInfo||!text(row.resumeSnapshot.personalInfo.name)||!text(row.resumeSnapshot.personalInfo.jobTitle))
    ||data.jobs.some(row=>!row?.id||typeof row.title!=='string'||!text(row.description))
    ||data.notifications.some(row=>!row?.id||typeof row.title!=='string'||typeof row.read!=='boolean'||!text(row.message))
    ||data.savedJobs.some(row=>!row?.id||row.profileId!==data.profile.id||typeof row.jobId!=='string')
    ||data.applications.some(row=>!row?.id||row.profileId!==data.profile.id||typeof row.jobId!=='string')
    ||(data.site!==null&&(!data.site?.id||data.site.profileId!==data.profile.id)))
    throw new ProfileRequestError(503,'Não foi possível carregar seu portal. Tente novamente.');
  return data;
}

export async function fetchPublishedPortalJobs(signal?:AbortSignal):Promise<JobPost[]> {
  const data=await readProfileResponse<{jobs:JobPost[]}>(await fetch('/api/portal/jobs',{cache:'no-store',signal}));
  if(!Array.isArray(data.jobs)||data.jobs.some(job=>!job?.id||job.status!=='published'||typeof job.title!=='string'||(job.description!=null&&typeof job.description!=='string')))throw new Error('Não foi possível carregar as vagas. Tente novamente.');
  return data.jobs;
}

export async function loginPortalWithPin(email: string, pin: string): Promise<ProfileSession> {
  return readJson<ProfileSession>(await fetch('/api/profile/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, pin, paymentProofs:(await import('./paidDownloads')).profilePaymentProofs() }),
  }));
}

export async function markPortalNotificationRead(token: string, id: string,signal?:AbortSignal) {
  const data=await readProfileResponse<{notification:UserPortalDashboard['notifications'][number]}>(await fetch('/api/portal/notifications/read', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ id }),
    signal,
  }));
  if(data.notification?.id!==id||data.notification.read!==true)throw new Error('Não foi possível confirmar a leitura do aviso.');
  return data;
}

export async function togglePortalSavedJob(token: string, jobId: string,saved:boolean,signal?:AbortSignal) {
  const data=await readProfileResponse<{saved:boolean;jobId:string;item:SavedJob|null}>(await fetch('/api/portal/saved-job', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jobId,saved }),signal,
  }));
  if(data.saved!==saved||data.jobId!==jobId||(saved&&(!data.item?.id||data.item.jobId!==jobId))||(!saved&&data.item!==null))throw new Error('Não foi possível confirmar a alteração.');
  return data;
}

export async function savePortalSite(token: string, payload: Record<string, unknown>) {
  return readJson(await fetch('/api/portal/site', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  }));
}

export async function startPortalJobApplication(token: string, payload: Record<string, unknown>,signal?:AbortSignal) {
  const data=await readProfileResponse<{application:JobApplication}>(await fetch('/api/portal/job-application', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),signal,
  }));
  if(!data.application?.id||data.application.jobId!==payload.jobId)throw new Error('Não foi possível confirmar o registro.');
  return data;
}

export async function saveAdminPortalSettings(token: string, settings: Array<{ key: string; value: string }>) {
  return settingsArrayToMap(await saveAdminPortalSettingRows(token,settings));
}
