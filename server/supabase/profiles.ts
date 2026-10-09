import { createHash, randomBytes } from 'node:crypto';
import type { JobApplication, JobPost, ResumeData, SavedJob, StoreSetting, UserNotification } from '../../types.js';
import { hashPin, verifyPin } from '../security/pins.js';
import { checkAuthServiceError, RequestSecurityError } from '../http/requestSecurity.js';
import { statusSecretMatches } from '../security/resumeAuthorization.js';
import { safeWebLink,safeActionLink } from '../../shared/webLinks.js';
import { isPublicPortalSetting } from '../../shared/publicPortalSettings.js';
import { createRenderToken } from './renderTokens.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from './serverClient.js';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;
const SETUP_TTL_SECONDS = 60 * 60 * 24;
const RESERVED_SLUGS = new Set(['www', 'admin', 'api', 'app', 'velcurriculo', 'mail', 'email', 'cdn', 'assets']);

const DEFAULT_PORTAL_SETTINGS: Record<string, string> = {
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
  pwa_store_name: 'Vel Curriculo',
  pwa_store_short_name: 'Vel',
  pwa_store_description: 'Crie curriculos, publique seu site profissional e acompanhe vagas.',
  pwa_store_start_url: '/#/portal',
  pwa_store_theme_color: '#00BF62',
  pwa_store_bg_color: '#111111',
  pwa_store_display: 'standalone',
  pwa_store_orientation: 'portrait-primary',
  pwa_store_categories: 'business,productivity',
  'pwa.install_prompt_enabled': 'true',
  'announcement.enabled': 'false',
  'announcement.text': '',
  'announcement.type': 'info',
  'announcement.dismissible': 'true',
  'footer.text': 'Vel Curriculo',
  'branding.show_powered_by': 'false',
  'seo.title': 'Vel Curriculo | Painel profissional',
  'seo.description': 'Gerencie curriculos, site publico e oportunidades em um painel profissional.'
};

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function isMissingRelationError(error: any) {
  return error?.code === 'PGRST205' || error?.code === '42P01' || /Could not find the table|relation .* does not exist/i.test(String(error?.message || ''));
}

function normalizeEmail(email?: string | null) {
  return String(email || '').toLowerCase().trim();
}

export function normalizePublicSlug(value?: string | null) {
  const normalized = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 40);

  return normalized;
}

export function isReservedPublicSlug(slug: string) {
  return RESERVED_SLUGS.has(slug) || slug.length < 3;
}

export function suggestPublicSlug(name?: string | null, email?: string | null) {
  const fromName = normalizePublicSlug(name);
  if (fromName && !isReservedPublicSlug(fromName)) return fromName;
  const fromEmail = normalizePublicSlug(String(email || '').split('@')[0]);
  if (fromEmail && !isReservedPublicSlug(fromEmail)) return fromEmail;
  return `perfil-${randomBytes(3).toString('hex')}`;
}

function mapProfile(row: any) {
  return {
    id: row.id,
    email: row.email,
    name: row.name || null,
    authUserId: row.auth_user_id || null,
    pinSet: Boolean(row.pin_hash),
    createdAt: row.created_at
  };
}

function mapResume(row: any) {
  return {
    id: row.id,
    profileId: row.profile_id,
    paymentId: row.payment_id || null,
    resumeHash: row.resume_hash,
    resumeSnapshot: row.resume_snapshot as ResumeData,
    product: row.product,
    createdAt: row.created_at
  };
}

function mapSite(row: any) {
  if (!row) return null;
  return {
    id: row.id,
    profileId: row.profile_id,
    resumeId: row.published_resume_id || null,
    slug: row.slug || null,
    isPublished: Boolean(row.is_published),
    title: row.title || null,
    bio: row.bio || null,
    about: row.about || null,
    portfolioUrl: row.portfolio_url || null,
    linkedinUrl: row.linkedin_url || null,
    whatsappUrl: row.whatsapp_url || null,
    themeColor: row.theme_color || null,
    resumeSnapshot: row.resume_snapshot || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapSetting(row: any): StoreSetting {
  return {
    id: row.id,
    key: row.key,
    value: row.value ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapNotification(row: any): UserNotification {
  return {
    id: row.id,
    profileId: row.profile_id || null,
    authUserId: row.auth_user_id || null,
    type: row.type || 'info',
    title: row.title,
    message: row.message || null,
    actionLabel: row.action_label || null,
    actionUrl: safeActionLink(row.action_url) || null,
    category: row.category || 'profile',
    read: Boolean(row.read),
    readAt: row.read_at || null,
    createdAt: row.created_at
  };
}

function mapJob(row: any): JobPost {
  return {
    id: row.id,
    title: row.title,
    company: row.company || null,
    location: row.location || null,
    workMode: row.work_mode || null,
    salary: row.salary || null,
    description: row.description || null,
    applyUrl: safeWebLink(row.apply_url) || null,
    tags: Array.isArray(row.tags) ? row.tags : [],
    status: row.status || 'draft',
    featured: Boolean(row.featured),
    publishedAt: row.published_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapSavedJob(row: any): SavedJob {
  return {
    id: row.id,
    profileId: row.profile_id,
    jobId: row.job_id,
    createdAt: row.created_at
  };
}

function mapApplication(row: any): JobApplication {
  return {
    id: row.id,
    profileId: row.profile_id,
    jobId: row.job_id,
    resumeId: row.resume_id || null,
    status: row.status || 'started',
    coverNote: row.cover_note || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function getAuthUserFromToken(token?: string | null) {
  const cleanToken = String(token || '').replace(/^Bearer\s+/i, '').trim();
  if (!cleanToken || !hasSupabaseServerConfig()) return null;

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser(cleanToken);
  checkAuthServiceError(error);
  if (error || !data.user?.id || !data.user.email || !data.user.email_confirmed_at) return null;
  return data.user;
}

export async function provisionProfileFromTransaction(transaction: any) {
  if (!hasSupabaseServerConfig() || !transaction?.id) return null;
  const { data, error } = await getSupabaseServerClient()
    .rpc('provision_paid_resume', { transaction_id_value: transaction.id });
  if (error) throw error;
  if (!data?.profile) return null;
  return { profile: mapProfile(data.profile), userResume: data.resume ? mapResume(data.resume) : null };
}

export async function createProfileSetupToken(email?: string | null, paymentId?: string | null) {
  if (!hasSupabaseServerConfig()) return null;
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return null;

  const supabase = getSupabaseServerClient();
  const { data: profile, error } = await supabase
    .from('user_profiles')
    .select('*')
    .eq('email', cleanEmail)
    .maybeSingle();

  if (error) throw error;
  if (!profile || profile.pin_hash) return null;

  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SETUP_TTL_SECONDS * 1000).toISOString();
  const { error: insertError } = await supabase.from('profile_setup_tokens').insert({
    profile_id: profile.id,
    payment_id: paymentId || null,
    token_hash: sha256(token),
    expires_at: expiresAt
  });

  if (insertError) throw insertError;
  return token;
}

async function createSession(profile: any, paymentProofs?: unknown) {
  const supabase = getSupabaseServerClient();
  const paymentIds=new Set<string>();
  if (profile.pin_payment_id) paymentIds.add(profile.pin_payment_id);
  const proofs=Array.isArray(paymentProofs) ? paymentProofs.slice(0,30) : [];
  // Convenience proofs supplied by the browser are independently verified; email alone never grants access.
  await Promise.all(proofs.map(async proof => {
    if (!proof || typeof proof.paymentId!=='string' || typeof proof.externalReference!=='string' || typeof proof.statusSecret!=='string') return;
    const {data,error}=await supabase.from('transactions').select('payment_id,customer_email,status_secret_hash')
      .eq('payment_id',proof.paymentId).eq('external_reference',proof.externalReference).eq('status','succeeded').maybeSingle();
    if (error) throw error;
    if (data && normalizeEmail(data.customer_email)===normalizeEmail(profile.email) && statusSecretMatches(proof.statusSecret,data.status_secret_hash)) paymentIds.add(data.payment_id);
  }));
  if (!paymentIds.size) throw new RequestSecurityError(403,'Entre com o e-mail confirmado para recuperar compras que não estão salvas neste dispositivo.');
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  const { error } = await supabase.from('profile_sessions').insert({
    profile_id: profile.id,
    authorized_payment_ids:[...paymentIds],
    token_hash: sha256(token),
    expires_at: expiresAt
  });
  if (error) throw error;
  return { token, expiresAt, profile: {...mapProfile(profile),name:null,authUserId:null} };
}

export async function setupProfilePin(input: { email?: string | null; setupToken?: string | null; pin?: string | null; paymentProofs?:unknown }) {
  const email = normalizeEmail(input.email);
  const pin = String(input.pin || '').trim();
  const tokenHash = sha256(String(input.setupToken || '').trim());
  if (!email || !/^\d{6}$/.test(pin) || !/^[a-f0-9]{64}$/i.test(String(input.setupToken || '').trim())) return null;

  const supabase = getSupabaseServerClient();
  const { data: updated, error: updateError } = await supabase.rpc('configure_profile_pin',{
    token_hash_value:tokenHash,email_value:email,pin_hash_value:await hashPin(pin),
  });
  if (updateError) throw updateError;
  if (updated) return createSession(updated,input.paymentProofs);
  // The credential may have committed before a session write or the response failed.
  // A consumed link can only recover its original purchase with the already saved PIN.
  const {data:setup,error:setupError}=await supabase.from('profile_setup_tokens')
    .select('payment_id,used_at,expires_at,user_profiles(*)').eq('token_hash',tokenHash).maybeSingle();
  if (setupError) throw setupError;
  const profile=setup?.user_profiles as any;
  if (!setup?.used_at || !(new Date(setup.expires_at).getTime()>Date.now()) || !profile
    || normalizeEmail(profile.email)!==email || profile.pin_payment_id!==setup.payment_id
    || !await verifyPin(pin,profile.pin_hash)) return null;
  const {data:paid,error:paymentError}=await supabase.from('transactions').select('payment_id')
    .eq('payment_id',setup.payment_id).eq('customer_email',email).eq('status','succeeded').maybeSingle();
  if (paymentError) throw paymentError;
  return paid ? createSession(profile,input.paymentProofs) : null;
}

export async function loginProfile(email?: string | null, pin?: string | null, paymentProofs?:unknown) {
  const cleanEmail = normalizeEmail(email);
  const cleanPin = String(pin || '').trim();
  if (!cleanEmail || !/^\d{6}$/.test(cleanPin)) return null;

  const supabase = getSupabaseServerClient();
  const { data: profile, error } = await supabase
    .from('user_profiles')
    .select('*')
    .eq('email', cleanEmail)
    .maybeSingle();

  if (error) throw error;
  if (!profile || !await verifyPin(cleanPin, profile.pin_hash)) return null;
  return createSession(profile,paymentProofs);
}

export async function revokeProfileSession(token?: string | null) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken || !hasSupabaseServerConfig()) return false;
  const supabase = getSupabaseServerClient();
  const { error } = await supabase
    .from('profile_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('token_hash', sha256(cleanToken));
  if (error) throw error;
  return true;
}

export async function getProfileBySession(token?: string | null) {
  const cleanToken = String(token || '').replace(/^Bearer\s+/i, '').trim();
  if (!cleanToken || !hasSupabaseServerConfig()) return null;

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('profile_sessions')
    .select('*, user_profiles(*)')
    .eq('token_hash', sha256(cleanToken))
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();

  if (error) throw error;
  if (!data?.user_profiles) return null;
  if (!Array.isArray(data.authorized_payment_ids)) return null;
  return { session: data, profile: data.user_profiles };
}

export async function getProfileDashboard(token?: string | null) {
  const auth = await getProfileBySession(token);
  if (!auth) return null;
  const supabase = getSupabaseServerClient();
  const { data: resumes, error: resumesError } = await supabase
    .from('user_resumes')
    .select('*')
    .eq('profile_id', auth.profile.id)
    .in('payment_id',auth.session.authorized_payment_ids.length ? auth.session.authorized_payment_ids : ['no-authorized-payment'])
    .order('created_at', { ascending: false });
  if (resumesError) throw resumesError;

  const { data: site, error: siteError } = await supabase
    .from('public_resume_sites')
    .select('*')
    .eq('profile_id', auth.profile.id)
    .maybeSingle();
  if (siteError) throw siteError;

  const resumesWithTokens = await Promise.all((resumes || []).map(async (resume) => ({
    ...mapResume(resume),
    renderToken: resume.payment_id ? await createRenderToken(resume.payment_id, auth.profile.email, resume.resume_hash) : null
  })));

  const accessibleSite=resumes?.some(resume=>resume.id===site?.published_resume_id) ? site : null;
  const name=resumes?.[0]?.resume_snapshot?.personalInfo?.name || null;
  return {
    profile: {...mapProfile(auth.profile),name,authUserId:null},
    resumes: resumesWithTokens,
    site: mapSite(accessibleSite),
    suggestedSlug: suggestPublicSlug(name, auth.profile.email)
  };
}

export async function checkPublicSlugAvailability(slugInput?: string | null, profileId?: string | null) {
  const slug = normalizePublicSlug(slugInput);
  if (!slug || isReservedPublicSlug(slug)) return { available: false, slug, message: 'Subdominio reservado ou curto demais.' };

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('public_resume_sites')
    .select('id, profile_id')
    .ilike('slug', slug)
    .maybeSingle();
  if (error) throw error;
  const available = !data || (profileId && data.profile_id === profileId);
  return { available, slug, message: available ? null : 'Subdominio ja esta em uso.' };
}

export async function savePublicResumeSite(token: string | null | undefined, input: any) {
  const auth = await getProfileBySession(token);
  if (!auth) return null;
  const slugCheck = await checkPublicSlugAvailability(input.slug, auth.profile.id);
  if (!slugCheck.available) {
    throw new RequestSecurityError(409,slugCheck.message || 'Subdominio indisponivel.');
  }

  const resumeId = String(input.resumeId || '').trim();
  const supabase = getSupabaseServerClient();
  const { data: resume, error: resumeError } = await supabase
    .from('user_resumes')
    .select('*')
    .eq('id', resumeId)
    .eq('profile_id', auth.profile.id)
    .eq('product', 'pdf_plus_site')
    .maybeSingle();
  if (resumeError) throw resumeError;
  if (!resume || !auth.session.authorized_payment_ids.includes(resume.payment_id)) {
    throw new RequestSecurityError(403,'Curriculo com site nao encontrado para este perfil.');
  }

  const {data:existingSite,error:existingSiteError}=await supabase.from('public_resume_sites').select('published_resume_id').eq('profile_id',auth.profile.id).maybeSingle();
  if (existingSiteError) throw existingSiteError;
  if (existingSite?.published_resume_id) {
    const {data:existingResume,error}=await supabase.from('user_resumes').select('payment_id').eq('id',existingSite.published_resume_id).maybeSingle();
    if(error)throw error;
    if(!existingResume||!auth.session.authorized_payment_ids.includes(existingResume.payment_id))throw new RequestSecurityError(403,'Comprove o acesso ao currículo já publicado para alterar este site.');
  }

  const resumeSnapshot = resume.resume_snapshot as ResumeData;
  const payload = {
    profile_id: auth.profile.id,
    published_resume_id: resume.id,
    slug: slugCheck.slug,
    is_published: Boolean(input.isPublished),
    title: String(input.title || resumeSnapshot.personalInfo?.jobTitle || '').slice(0, 120),
    bio: String(input.bio || resumeSnapshot.summary || '').slice(0, 280),
    about: String(input.about || resumeSnapshot.summary || '').slice(0, 1200),
    portfolio_url: safeWebLink(String(input.portfolioUrl || '').slice(0,300)) || null,
    linkedin_url: safeWebLink(String(input.linkedinUrl || resumeSnapshot.personalInfo?.linkedin || '').slice(0,300)) || null,
    whatsapp_url: String(input.whatsappUrl || resumeSnapshot.personalInfo?.whatsappPhone || resumeSnapshot.personalInfo?.phone || '').slice(0, 80) || null,
    theme_color: String(input.themeColor || resumeSnapshot.style?.color || '#0b5cff').slice(0, 32),
    resume_snapshot: resumeSnapshot,
    updated_at: new Date().toISOString()
  };

  const { data: site, error } = await supabase.rpc('save_pin_resume_site',{
    session_hash_value:sha256(String(token || '').replace(/^Bearer\s+/i,'').trim()),payload_value:payload,
  });
  if (error) throw error;
  if (!site) throw new RequestSecurityError(403,'Não foi possível confirmar a propriedade deste site.');
  return mapSite(site);
}

export async function saveAuthPublicResumeSite(token: string | null | undefined, input: any) {
  const profile = await getPortalProfileByToken(token);
  if (!profile) return null;
  const slugCheck = await checkPublicSlugAvailability(input.slug, profile.id);
  if (!slugCheck.available) {
    throw new RequestSecurityError(409,slugCheck.message || 'Subdominio indisponivel.');
  }

  const resumeId = String(input.resumeId || '').trim();
  const supabase = getSupabaseServerClient();
  const { data: resume, error: resumeError } = await supabase
    .from('user_resumes')
    .select('*')
    .eq('id', resumeId)
    .eq('profile_id', profile.id)
    .eq('product', 'pdf_plus_site')
    .maybeSingle();
  if (resumeError) throw resumeError;
  if (!resume) {
    throw new RequestSecurityError(403,'Curriculo com site nao encontrado para este perfil.');
  }

  const resumeSnapshot = resume.resume_snapshot as ResumeData;
  const payload = {
    profile_id: profile.id,
    published_resume_id: resume.id,
    slug: slugCheck.slug,
    is_published: Boolean(input.isPublished),
    title: String(input.title || resumeSnapshot.personalInfo?.jobTitle || '').slice(0, 120),
    bio: String(input.bio || resumeSnapshot.summary || '').slice(0, 280),
    about: String(input.about || resumeSnapshot.summary || '').slice(0, 1200),
    portfolio_url: safeWebLink(String(input.portfolioUrl || '').slice(0,300)) || null,
    linkedin_url: safeWebLink(String(input.linkedinUrl || resumeSnapshot.personalInfo?.linkedin || '').slice(0,300)) || null,
    whatsapp_url: String(input.whatsappUrl || resumeSnapshot.personalInfo?.whatsappPhone || resumeSnapshot.personalInfo?.phone || '').slice(0, 80) || null,
    theme_color: String(input.themeColor || resumeSnapshot.style?.color || '#0b5cff').slice(0, 32),
    resume_snapshot: resumeSnapshot,
    updated_at: new Date().toISOString()
  };

  const { data: site, error } = await supabase.rpc('save_auth_resume_site', {
    profile_id_value: profile.id, auth_user_id_value: profile.authUserId, payload_value: payload,
  });
  if (error) throw error;
  if (!site) throw new RequestSecurityError(403,'Não foi possível confirmar a compra e a propriedade deste site.');
  return mapSite(site);
}

export async function getPublicResumeSite(slugInput?: string | null) {
  const slug = normalizePublicSlug(slugInput);
  if (!slug || isReservedPublicSlug(slug)) return null;
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc('get_paid_public_resume_site', {slug_value: slug});
  if (error) throw error;
  return mapSite(data);
}

export async function getOrCreateAuthProfile(token?: string | null) {
  const user = await getAuthUserFromToken(token);
  if (!user?.email) return null;

  const supabase = getSupabaseServerClient();
  const email = normalizeEmail(user.email);
  const name = String(user.user_metadata?.name || user.user_metadata?.full_name || email.split('@')[0] || 'Profissional').trim();
  const {data,error}=await supabase.rpc('resolve_verified_profile', {
    auth_user_id_value:user.id,email_value:email,name_value:name,
  });
  if (error) throw error;
  return data ? mapProfile(data) : null;
}

async function getPortalProfileByToken(token?: string | null) {
  // Account-wide notifications, applications and settings require a confirmed email identity.
  return getOrCreateAuthProfile(token);
}

export async function getPortalSettings() {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('store_settings')
    .select('id,key,value,created_at,updated_at')
    .order('key', { ascending: true });
  if (error && isMissingRelationError(error)) {
    return Object.entries(DEFAULT_PORTAL_SETTINGS).map(([key, value]) => ({ key, value }));
  }
  if (error) throw error;
  return (data || []).filter(row => isPublicPortalSetting(row.key)).map(mapSetting);
}

export async function savePortalSettings(entries: unknown) {
  if (!Array.isArray(entries) || entries.length>500 || entries.some(item=>!item || !isPublicPortalSetting(item.key)
    || (item.value!=null && (typeof item.value!=='string' || item.value.length>20_000)))) {
    throw new RequestSecurityError(400,'Configuração inválida para o customizador.');
  }
  const cleaned = entries
    .map(item => ({
      key: String(item.key || '').trim(),
      value: item.value == null ? '' : String(item.value),
      updated_at: new Date().toISOString()
    }))
    .filter(item => item.key && item.key.length <= 120);

  if (!cleaned.length) return { settings: await getPortalSettings() };

  const supabase = getSupabaseServerClient();
  const { error } = await supabase
    .from('store_settings')
    .upsert(cleaned, { onConflict: 'key' });
  if (error && isMissingRelationError(error)) throw new RequestSecurityError(503,'Não foi possível salvar agora. Tente novamente em instantes.');
  if (error) throw error;
  return { settings: await getPortalSettings() };
}

export async function getUserPortalDashboard(token?: string | null) {
  const purchase = await getProfileBySession(token);
  if (purchase) {
    const dashboard = await getProfileDashboard(token);
    if (!dashboard) return null;
    return {...dashboard,access:'purchase' as const,notifications:[],jobs:[],savedJobs:[],applications:[]};
  }
  const profile = await getPortalProfileByToken(token);
  if (!profile) return null;

  const supabase = getSupabaseServerClient();
  const [resumesRes, siteRes, notificationsRes, jobsRes, savedJobsRes, applicationsRes] = await Promise.all([
    supabase
      .from('user_resumes')
      .select('*')
      .eq('profile_id', profile.id)
      .order('created_at', { ascending: false }),
    supabase
      .from('public_resume_sites')
      .select('*')
      .eq('profile_id', profile.id)
      .maybeSingle(),
    supabase
      .from('user_notifications')
      .select('*')
      .eq('profile_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('job_posts')
      .select('*')
      .eq('status', 'published')
      .order('featured', { ascending: false })
      .order('published_at', { ascending: false, nullsFirst: false })
      .limit(50),
    supabase
      .from('saved_jobs')
      .select('*')
      .eq('profile_id', profile.id)
      .order('created_at', { ascending: false }),
    supabase
      .from('job_applications')
      .select('*')
      .eq('profile_id', profile.id)
      .order('created_at', { ascending: false })
  ]);

  if (resumesRes.error) throw resumesRes.error;
  if (siteRes.error) throw siteRes.error;
  for (const response of [notificationsRes,jobsRes,savedJobsRes,applicationsRes]) {
    if (response.error) throw new RequestSecurityError(503,'Não foi possível carregar o portal. Tente novamente.');
  }

  return {
    access:'account' as const,
    profile,
    resumes: (resumesRes.data || []).map(mapResume),
    site: mapSite(siteRes.data),
    suggestedSlug: suggestPublicSlug(profile.name, profile.email),
    notifications: (notificationsRes.data || []).map(mapNotification),
    jobs: (jobsRes.data || []).map(mapJob),
    savedJobs: (savedJobsRes.data || []).map(mapSavedJob),
    applications: (applicationsRes.data || []).map(mapApplication)
  };
}

export async function markPortalNotificationRead(token: string | null | undefined, notificationId: string) {
  const profile = await getPortalProfileByToken(token);
  if (!profile) return null;
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('user_notifications')
    .update({ read: true, read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .eq('profile_id', profile.id)
    .select('*')
    .maybeSingle();
  if (error) throw error;
  return data ? mapNotification(data) : null;
}

export async function getPublishedPortalJobs() {
  const {data,error}=await getSupabaseServerClient().from('job_posts')
    .select('id,title,company,location,work_mode,salary,description,apply_url,tags,status,featured,published_at,created_at,updated_at')
    .eq('status','published').order('featured',{ascending:false}).order('published_at',{ascending:false,nullsFirst:false}).limit(50);
  if(error)throw new RequestSecurityError(503,'Não foi possível carregar as vagas. Tente novamente.');
  return (data||[]).map(mapJob);
}

function portalActionError(error:any) {
  if(error.code==='42501')throw new RequestSecurityError(403,'Não foi possível confirmar a propriedade desta operação.');
  if(error.code==='P0002')throw new RequestSecurityError(404,'Vaga não encontrada ou indisponível.');
  if(error.code==='22023')throw new RequestSecurityError(400,'Dados da operação inválidos.');
  throw new RequestSecurityError(503,'Não foi possível concluir agora. Tente novamente.');
}
const PORTAL_UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export async function togglePortalSavedJob(token: string | null | undefined, jobId: string, saved: unknown) {
  const profile = await getPortalProfileByToken(token);
  if (!profile) return null;
  const cleanJobId = String(jobId || '').trim();
  if (!PORTAL_UUID.test(cleanJobId) || typeof saved!=='boolean') {
    throw new RequestSecurityError(400,'Vaga invalida.');
  }
  const {data,error}=await getSupabaseServerClient().rpc('set_portal_saved_job',{
    profile_value:profile.id,auth_user_value:profile.authUserId,job_value:cleanJobId,saved_value:saved,
  });
  if(error)portalActionError(error);
  if(!data || data.saved!==saved || data.jobId!==cleanJobId
    ||(saved&&(!data.item?.id||data.item.profile_id!==profile.id||data.item.job_id!==cleanJobId))
    ||(!saved&&data.item!==null))throw new RequestSecurityError(503,'Não foi possível confirmar a alteração.');
  return {...data,item:data.item?mapSavedJob(data.item):null};
}

export async function startPortalJobApplication(token: string | null | undefined, input: any) {
  const profile = await getPortalProfileByToken(token);
  if (!profile) return null;
  const jobId = String(input.jobId || '').trim();
  if (!PORTAL_UUID.test(jobId)) {
    throw new RequestSecurityError(400,'Vaga invalida.');
  }

  const resumeId = String(input.resumeId || '').trim();
  if ((resumeId&&!PORTAL_UUID.test(resumeId)) || (input.status!=null&&!['started','applied'].includes(input.status))
    || (input.coverNote!=null&&(typeof input.coverNote!=='string'||input.coverNote.length>2000)))throw new RequestSecurityError(400,'Candidatura inválida.');
  const {data,error}=await getSupabaseServerClient().rpc('submit_portal_job_application',{
    profile_value:profile.id,auth_user_value:profile.authUserId,job_value:jobId,resume_value:resumeId||null,note_value:input.coverNote||'',status_value:input.status||'started',
  });
  if(error)portalActionError(error);
  if(!data?.id||data.profile_id!==profile.id||data.job_id!==jobId||!['started','applied','viewed','rejected','hired'].includes(data.status))throw new RequestSecurityError(503,'Não foi possível confirmar o registro.');
  return mapApplication(data);
}
