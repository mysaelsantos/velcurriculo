import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { JobApplication, JobPost, ResumeData, SavedJob, StoreSetting, UserNotification } from '../../types.js';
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
  'navbar.tab_agendar_label': 'Agendar',
  'navbar.tab_historico_label': 'Historico',
  'navbar.tab_feed_label': 'Feed',
  'navbar.tab_planos_label': 'Projetos',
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
  'vagas.empty_body': 'Este modulo fica preparado para oportunidades e candidaturas.',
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
  return error?.code === 'PGRST205' || /Could not find the table|relation .* does not exist/i.test(String(error?.message || ''));
}

function isMissingColumnError(error: any, column?: string) {
  const message = String(error?.message || '');
  return (
    (error?.code === '42703' || error?.code === 'PGRST204') &&
    (!column || message.includes(column) || String(error?.details || '').includes(column))
  );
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

function hashPin(pin: string) {
  const salt = randomBytes(16).toString('hex');
  const key = scryptSync(pin, salt, 32).toString('hex');
  return `scrypt:${salt}:${key}`;
}

function verifyPin(pin: string, stored?: string | null) {
  const [scheme, salt, key] = String(stored || '').split(':');
  if (scheme !== 'scrypt' || !salt || !key) return false;
  const candidate = scryptSync(pin, salt, 32);
  const expected = Buffer.from(key, 'hex');
  return expected.length === candidate.length && timingSafeEqual(expected, candidate);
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
    actionUrl: row.action_url || null,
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
    applyUrl: row.apply_url || null,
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
  if (error || !data.user?.id || !data.user.email) return null;
  return data.user;
}

export async function provisionProfileFromTransaction(transaction: any) {
  if (!hasSupabaseServerConfig() || !transaction?.customer_email || !transaction?.resume_snapshot || !transaction?.resume_hash) {
    return null;
  }

  const supabase = getSupabaseServerClient();
  const email = normalizeEmail(transaction.customer_email);
  const name = transaction.customer_name || transaction.resume_snapshot?.personalInfo?.name || null;

  const { data: profile, error: profileError } = await supabase
    .from('user_profiles')
    .upsert({ email, name, updated_at: new Date().toISOString() }, { onConflict: 'email' })
    .select('*')
    .maybeSingle();

  if (profileError) throw profileError;
  if (!profile) return null;

  const product = transaction.product === 'pdf_plus_site' ? 'pdf_plus_site' : 'pdf_only';
  const { data: existingResume, error: existingResumeError } = await supabase
    .from('user_resumes')
    .select('*')
    .eq('transaction_id', transaction.id)
    .maybeSingle();
  if (existingResumeError) throw existingResumeError;

  let userResume = existingResume;
  if (!userResume) {
    const { data: insertedResume, error: resumeError } = await supabase
      .from('user_resumes')
      .insert({
        profile_id: profile.id,
        transaction_id: transaction.id,
        payment_id: transaction.payment_id || null,
        resume_hash: transaction.resume_hash,
        resume_snapshot: transaction.resume_snapshot,
        product
      })
      .select('*')
      .maybeSingle();

    if (resumeError) throw resumeError;
    userResume = insertedResume;
  }

  await supabase
    .from('transactions')
    .update({ profile_id: profile.id, user_resume_id: userResume?.id || null })
    .eq('id', transaction.id);

  if (product === 'pdf_plus_site' && userResume) {
    await supabase
      .from('public_resume_sites')
      .upsert({
        profile_id: profile.id,
        published_resume_id: userResume.id,
        resume_snapshot: transaction.resume_snapshot,
        title: transaction.resume_snapshot?.personalInfo?.jobTitle || null,
        bio: transaction.resume_snapshot?.summary || null,
        about: transaction.resume_snapshot?.summary || null,
        linkedin_url: transaction.resume_snapshot?.personalInfo?.linkedin || null,
        whatsapp_url: transaction.resume_snapshot?.personalInfo?.whatsappPhone || transaction.resume_snapshot?.personalInfo?.phone || null,
        theme_color: transaction.resume_snapshot?.style?.color || null,
        updated_at: new Date().toISOString()
      }, { onConflict: 'profile_id' });
  }

  return { profile: mapProfile(profile), userResume: userResume ? mapResume(userResume) : null };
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

async function createSession(profile: any) {
  const supabase = getSupabaseServerClient();
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  const { error } = await supabase.from('profile_sessions').insert({
    profile_id: profile.id,
    token_hash: sha256(token),
    expires_at: expiresAt
  });
  if (error) throw error;
  return { token, expiresAt, profile: mapProfile(profile) };
}

export async function setupProfilePin(input: { email?: string | null; setupToken?: string | null; pin?: string | null }) {
  const email = normalizeEmail(input.email);
  const pin = String(input.pin || '').trim();
  const tokenHash = sha256(String(input.setupToken || '').trim());
  if (!email || !/^\d{6}$/.test(pin) || !input.setupToken) return null;

  const supabase = getSupabaseServerClient();
  const now = new Date().toISOString();
  const { data: setup, error: setupError } = await supabase
    .from('profile_setup_tokens')
    .select('*, user_profiles(*)')
    .eq('token_hash', tokenHash)
    .is('used_at', null)
    .gt('expires_at', now)
    .maybeSingle();

  if (setupError) throw setupError;
  const profile = setup?.user_profiles;
  if (!setup || !profile || normalizeEmail(profile.email) !== email) return null;

  const { data: updated, error: updateError } = await supabase
    .from('user_profiles')
    .update({ pin_hash: hashPin(pin), pin_set_at: now, updated_at: now })
    .eq('id', profile.id)
    .select('*')
    .maybeSingle();

  if (updateError) throw updateError;

  await supabase.from('profile_setup_tokens').update({ used_at: now }).eq('id', setup.id);
  return createSession(updated);
}

export async function loginProfile(email?: string | null, pin?: string | null) {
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
  if (!profile || !verifyPin(cleanPin, profile.pin_hash)) return null;
  return createSession(profile);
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

  return {
    profile: mapProfile(auth.profile),
    resumes: resumesWithTokens,
    site: mapSite(site),
    suggestedSlug: suggestPublicSlug(auth.profile.name, auth.profile.email)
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
    const error = new Error(slugCheck.message || 'Subdominio indisponivel.');
    (error as any).status = 409;
    throw error;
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
  if (!resume) {
    const error = new Error('Curriculo com site nao encontrado para este perfil.');
    (error as any).status = 403;
    throw error;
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
    portfolio_url: String(input.portfolioUrl || '').slice(0, 300) || null,
    linkedin_url: String(input.linkedinUrl || resumeSnapshot.personalInfo?.linkedin || '').slice(0, 300) || null,
    whatsapp_url: String(input.whatsappUrl || resumeSnapshot.personalInfo?.whatsappPhone || resumeSnapshot.personalInfo?.phone || '').slice(0, 80) || null,
    theme_color: String(input.themeColor || resumeSnapshot.style?.color || '#0b5cff').slice(0, 32),
    resume_snapshot: resumeSnapshot,
    updated_at: new Date().toISOString()
  };

  const { data: site, error } = await supabase
    .from('public_resume_sites')
    .upsert(payload, { onConflict: 'profile_id' })
    .select('*')
    .maybeSingle();
  if (error) throw error;
  return mapSite(site);
}

export async function saveAuthPublicResumeSite(token: string | null | undefined, input: any) {
  const profile = await getPortalProfileByToken(token);
  if (!profile) return null;
  const slugCheck = await checkPublicSlugAvailability(input.slug, profile.id);
  if (!slugCheck.available) {
    const error = new Error(slugCheck.message || 'Subdominio indisponivel.');
    (error as any).status = 409;
    throw error;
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
    const error = new Error('Curriculo com site nao encontrado para este perfil.');
    (error as any).status = 403;
    throw error;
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
    portfolio_url: String(input.portfolioUrl || '').slice(0, 300) || null,
    linkedin_url: String(input.linkedinUrl || resumeSnapshot.personalInfo?.linkedin || '').slice(0, 300) || null,
    whatsapp_url: String(input.whatsappUrl || resumeSnapshot.personalInfo?.whatsappPhone || resumeSnapshot.personalInfo?.phone || '').slice(0, 80) || null,
    theme_color: String(input.themeColor || resumeSnapshot.style?.color || '#0b5cff').slice(0, 32),
    resume_snapshot: resumeSnapshot,
    updated_at: new Date().toISOString()
  };

  const { data: site, error } = await supabase
    .from('public_resume_sites')
    .upsert(payload, { onConflict: 'profile_id' })
    .select('*')
    .maybeSingle();
  if (error) throw error;
  return mapSite(site);
}

export async function getPublicResumeSite(slugInput?: string | null) {
  const slug = normalizePublicSlug(slugInput);
  if (!slug || isReservedPublicSlug(slug)) return null;
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('public_resume_sites')
    .select('*')
    .ilike('slug', slug)
    .eq('is_published', true)
    .maybeSingle();
  if (error) throw error;
  return mapSite(data);
}

export async function getOrCreateAuthProfile(token?: string | null) {
  const user = await getAuthUserFromToken(token);
  if (!user?.email) return null;

  const supabase = getSupabaseServerClient();
  const email = normalizeEmail(user.email);
  const name = String(user.user_metadata?.name || user.user_metadata?.full_name || email.split('@')[0] || 'Profissional').trim();
  const now = new Date().toISOString();
  let hasAuthUserIdColumn = true;

  const { data: byAuth, error: byAuthError } = await supabase
    .from('user_profiles')
    .select('*')
    .eq('auth_user_id', user.id)
    .maybeSingle();
  if (byAuthError && isMissingColumnError(byAuthError, 'auth_user_id')) {
    hasAuthUserIdColumn = false;
  } else if (byAuthError) {
    throw byAuthError;
  }
  if (byAuth) return mapProfile(byAuth);

  const { data: byEmail, error: byEmailError } = await supabase
    .from('user_profiles')
    .select('*')
    .ilike('email', email)
    .maybeSingle();
  if (byEmailError) throw byEmailError;

  if (byEmail) {
    const { data: updated, error: updateError } = await supabase
      .from('user_profiles')
      .update({
        ...(hasAuthUserIdColumn ? { auth_user_id: user.id } : {}),
        name: byEmail.name || name,
        updated_at: now
      })
      .eq('id', byEmail.id)
      .select('*')
      .maybeSingle();
    if (updateError && !(hasAuthUserIdColumn && isMissingColumnError(updateError, 'auth_user_id'))) throw updateError;
    return mapProfile(updated || byEmail);
  }

  const { data: inserted, error: insertError } = await supabase
    .from('user_profiles')
    .insert({
      email,
      name,
      ...(hasAuthUserIdColumn ? { auth_user_id: user.id } : {}),
      updated_at: now
    })
    .select('*')
    .maybeSingle();
  if (insertError && hasAuthUserIdColumn && isMissingColumnError(insertError, 'auth_user_id')) {
    const { data: fallbackInserted, error: fallbackInsertError } = await supabase
      .from('user_profiles')
      .insert({ email, name, updated_at: now })
      .select('*')
      .maybeSingle();
    if (fallbackInsertError) throw fallbackInsertError;
    return fallbackInserted ? mapProfile(fallbackInserted) : null;
  }
  if (insertError) throw insertError;
  return inserted ? mapProfile(inserted) : null;
}

async function getPortalProfileByToken(token?: string | null) {
  const authProfile = await getOrCreateAuthProfile(token);
  if (authProfile) return authProfile;
  const legacy = await getProfileBySession(token);
  return legacy?.profile ? mapProfile(legacy.profile) : null;
}

export async function getPortalSettings() {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('store_settings')
    .select('*')
    .order('key', { ascending: true });
  if (error && isMissingRelationError(error)) {
    return Object.entries(DEFAULT_PORTAL_SETTINGS).map(([key, value]) => ({ key, value }));
  }
  if (error) throw error;
  return (data || []).map(mapSetting);
}

export async function savePortalSettings(entries: Array<{ key?: string; value?: string | null }>) {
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
  if (error && isMissingRelationError(error)) return { settings: await getPortalSettings(), skipped: true };
  if (error) throw error;
  return { settings: await getPortalSettings() };
}

export async function getUserPortalDashboard(token?: string | null) {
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
  if (notificationsRes.error && !isMissingRelationError(notificationsRes.error)) throw notificationsRes.error;
  if (jobsRes.error && !isMissingRelationError(jobsRes.error)) throw jobsRes.error;
  if (savedJobsRes.error && !isMissingRelationError(savedJobsRes.error)) throw savedJobsRes.error;
  if (applicationsRes.error && !isMissingRelationError(applicationsRes.error)) throw applicationsRes.error;

  return {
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

export async function togglePortalSavedJob(token: string | null | undefined, jobId: string) {
  const profile = await getPortalProfileByToken(token);
  if (!profile) return null;
  const cleanJobId = String(jobId || '').trim();
  if (!cleanJobId) {
    const error = new Error('Vaga invalida.');
    (error as any).status = 400;
    throw error;
  }
  const supabase = getSupabaseServerClient();
  const { data: job, error: jobError } = await supabase
    .from('job_posts')
    .select('id,status')
    .eq('id', cleanJobId)
    .maybeSingle();
  if (jobError) throw jobError;
  if (!job || job.status !== 'published') {
    const error = new Error('Vaga nao encontrada ou indisponivel.');
    (error as any).status = 404;
    throw error;
  }

  const { data: existing, error: existingError } = await supabase
    .from('saved_jobs')
    .select('*')
    .eq('profile_id', profile.id)
    .eq('job_id', cleanJobId)
    .maybeSingle();
  if (existingError) throw existingError;

  if (existing) {
    const { error } = await supabase.from('saved_jobs').delete().eq('id', existing.id);
    if (error) throw error;
    return { saved: false, jobId: cleanJobId };
  }

  const { data, error } = await supabase
    .from('saved_jobs')
    .insert({ profile_id: profile.id, job_id: cleanJobId })
    .select('*')
    .maybeSingle();
  if (error) throw error;
  return { saved: true, item: data ? mapSavedJob(data) : null };
}

export async function startPortalJobApplication(token: string | null | undefined, input: any) {
  const profile = await getPortalProfileByToken(token);
  if (!profile) return null;
  const supabase = getSupabaseServerClient();
  const jobId = String(input.jobId || '').trim();
  if (!jobId) {
    const error = new Error('Vaga invalida.');
    (error as any).status = 400;
    throw error;
  }

  const resumeId = String(input.resumeId || '').trim();
  if (resumeId) {
    const { data: resume, error: resumeError } = await supabase
      .from('user_resumes')
      .select('id')
      .eq('id', resumeId)
      .eq('profile_id', profile.id)
      .maybeSingle();
    if (resumeError) throw resumeError;
    if (!resume) {
      const error = new Error('Curriculo nao pertence a este perfil.');
      (error as any).status = 403;
      throw error;
    }
  }

  const { data: job, error: jobError } = await supabase
    .from('job_posts')
    .select('id,status')
    .eq('id', jobId)
    .maybeSingle();
  if (jobError) throw jobError;
  if (!job || job.status !== 'published') {
    const error = new Error('Vaga nao encontrada ou indisponivel.');
    (error as any).status = 404;
    throw error;
  }

  const payload = {
    profile_id: profile.id,
    job_id: jobId,
    resume_id: resumeId || null,
    status: input.status === 'applied' ? 'applied' : 'started',
    cover_note: String(input.coverNote || '').slice(0, 2000) || null,
    updated_at: new Date().toISOString()
  };
  const { data, error } = await supabase
    .from('job_applications')
    .upsert(payload, { onConflict: 'profile_id,job_id' })
    .select('*')
    .maybeSingle();
  if (error) throw error;
  return data ? mapApplication(data) : null;
}
