import { hashPin } from '../security/pins.js';
import { checkAuthServiceError } from '../http/requestSecurity.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from './serverClient.js';
import {isGoogleSession} from '../../shared/googleIdentity.js';

const PDF_BUCKET = process.env.SUPABASE_PDF_BUCKET || 'pdf-renders';

export interface AdminSession {
  userId: string;
  email: string;
  role: 'owner' | 'admin' | 'viewer';
}

/**
 * Escapa os curingas do LIKE/ILIKE (`\`, `%`, `_`) para comparar o texto literal.
 *
 * Usado na busca de admin por e-mail: ILIKE com o e-mail cru deixava `d_no@x` casar com o
 * admin `dono@x` e `%@x` casar com qualquer admin do dominio (escalada de privilegio,
 * achada em 06/10/2026). Coberto por scripts/admin-auth-tests.ts.
 */
export function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, char => `\\${char}`);
}

function allowedBootstrapEmails() {
  return String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(item => item.trim().toLowerCase())
    .filter(Boolean);
}

export async function verifySupabaseAdmin(token: string): Promise<AdminSession | null> {
  if (!token || !hasSupabaseServerConfig()) return null;

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser(token);
  checkAuthServiceError(error);
  if (error || !data.user?.email || !data.user.email_confirmed_at) return null;
  if (!isGoogleSession(data.user, token)) return null;

  const email = data.user.email.toLowerCase();
  const userId = data.user.id;
  const { data: adminByUserId, error: userIdError } = await supabase
    .from('admin_users')
    .select('role,is_active,user_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (userIdError) throw userIdError;
  if (adminByUserId && !adminByUserId.is_active) return null;
  if (adminByUserId?.is_active) {
    if (!['owner','admin','viewer'].includes(adminByUserId.role)) return null;
    return { userId, email, role: adminByUserId.role };
  }

  const { data: adminByEmail, error: emailError } = await supabase
    .from('admin_users')
    .select('role,is_active,user_id')
    .ilike('email', escapeLikePattern(email))
    .limit(1)
    .maybeSingle();

  if (emailError) throw emailError;
  if (adminByEmail?.user_id && adminByEmail.user_id !== userId) return null;
  if (adminByEmail && !adminByEmail.is_active) return null;
  if (adminByEmail?.is_active) {
    if (!['owner','admin','viewer'].includes(adminByEmail.role)) return null;
    return { userId, email, role: adminByEmail.role };
  }

  if (!allowedBootstrapEmails().includes(email)) return null;

  const { data: existing, error: existingError } = await supabase
    .from('admin_users')
    .select('id')
    .ilike('email', escapeLikePattern(email))
    .maybeSingle();
  if (existingError) throw existingError;

  const write = existing?.id
    ? supabase
      .from('admin_users')
      .update({ user_id: userId, role: 'owner', is_active: true, updated_at: new Date().toISOString() })
      .eq('id', existing.id)
      .select('role')
      .single()
    : supabase
      .from('admin_users')
      .insert({ user_id: userId, email, role: 'owner', is_active: true })
      .select('role')
      .single();

  const { data: bootstrapped, error: bootstrapError } = await write;
  if (bootstrapError) throw bootstrapError;
  return { userId, email, role: bootstrapped.role || 'owner' };
}

export async function getAdminDashboardSummary(startDate: string, endDate: string) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc('admin_dashboard_summary', {
    start_date: startDate,
    end_date: endDate
  });
  if (error) throw error;
  return data;
}

export async function getAdminLeadsPage(options: { limit: number; cursor?: string; search?: string }) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc('admin_leads_page', {
    page_limit: options.limit,
    before: options.cursor || null,
    search_query: options.search || null
  });
  if (error) throw error;
  return data;
}

export async function getAdminTransactionsPage(options: { limit: number; cursor?: string; search?: string }) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc('admin_transactions_page', {
    page_limit: options.limit,
    before: options.cursor || null,
    search_query: options.search || null
  });
  if (error) throw error;
  return data;
}

export async function getAdminRecentActivity(limit = 20) {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc('admin_recent_activity', { activity_limit: limit });
  if (error) throw error;
  return data;
}

export async function getAdminRealtimeHealth() {
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc('admin_realtime_health');
  if (error) throw error;
  return data;
}

function normalizeLimit(limit = 25) {
  return Math.max(1, Math.min(Number(limit) || 25, 100));
}

export async function getAdminPdfRendersPage(options: { limit: number; search?: string }) {
  const supabase = getSupabaseServerClient();
  let query = supabase
    .from('pdf_renders')
    .select('id,storage_path,file_name,byte_length,page_count,template,source,customer_email,customer_name,created_at')
    .order('created_at', { ascending: false })
    .limit(normalizeLimit(options.limit));

  const search = options.search?.trim().replace(/[(),\"\\]/g, '').slice(0, 160);
  if (search) query = query.ilike('customer_name', `%${escapeLikePattern(search)}%`);

  const { data, error } = await query;
  if (error) throw error;

  const items = await Promise.all((data || []).map(async (row: any) => {
    let signedUrl: string | null = null;
    if (row.storage_path) {
      const signed = await supabase.storage.from(PDF_BUCKET).createSignedUrl(row.storage_path, 60 * 10);
      signedUrl = signed.data?.signedUrl || null;
    }

    return {
      id: row.id,
      storagePath: row.storage_path,
      fileName: row.file_name,
      byteLength: row.byte_length,
      pageCount: row.page_count,
      template: row.template,
      source: row.source,
      customerEmail: row.customer_email,
      customerName: row.customer_name,
      createdAt: row.created_at,
      signedUrl
    };
  }));

  return { items };
}

export async function getAdminReviewsPage(options: { limit: number; search?: string }) {
  const supabase = getSupabaseServerClient();
  let query = supabase
    .from('reviews')
    .select('id,author,email,rating,text,approved,created_at')
    .order('created_at', { ascending: false })
    .limit(normalizeLimit(options.limit));

  const search = options.search?.trim().replace(/[(),\"\\]/g, '').slice(0, 160);
  if (search) query = query.or(`author.ilike.%${search}%,email.ilike.%${search}%,text.ilike.%${search}%`);

  const { data, error } = await query;
  if (error) throw error;
  return {
    items: (data || []).map((row: any) => ({
      id: row.id,
      author: row.author,
      email: row.email,
      rating: row.rating,
      text: row.text,
      approved: row.approved,
      createdAt: row.created_at
    }))
  };
}

export async function updateAdminReview(id: string, input: { approved?: boolean; delete?: boolean }) {
  const supabase = getSupabaseServerClient();
  if (input.delete) {
    const { error } = await supabase.from('reviews').delete().eq('id', id);
    if (error) throw error;
    return { ok: true };
  }

  const { data, error } = await supabase
    .from('reviews')
    .update({ approved: Boolean(input.approved) })
    .eq('id', id)
    .select('id,approved')
    .single();
  if (error) throw error;
  return { ok: true, review: data };
}

export async function getAdminBugReportsPage(options: { limit: number; search?: string }) {
  const supabase = getSupabaseServerClient();
  let query = supabase
    .from('bug_reports')
    .select('id,description,images,user_name,user_email,user_agent,url,status,created_at')
    .order('created_at', { ascending: false })
    .limit(normalizeLimit(options.limit));

  const search = options.search?.trim().replace(/[(),\"\\]/g, '').slice(0, 160);
  if (search) {
    query = query.or(`description.ilike.%${search}%,user_name.ilike.%${search}%,user_email.ilike.%${search}%,status.ilike.%${search}%`);
  }

  const { data, error } = await query;
  if (error) throw error;
  return {
    items: (data || []).map((row: any) => {
      const images = Array.isArray(row.images) ? row.images.filter((image: unknown) => typeof image === 'string') : [];
      return {
        id: row.id,
        description: row.description,
        userName: row.user_name,
        userEmail: row.user_email,
        userAgent: row.user_agent,
        url: row.url,
        status: row.status,
        createdAt: row.created_at,
        imageCount: images.length,
        images: images.slice(0, 3)
      };
    })
  };
}

export async function updateAdminBugReport(id: string, status: string) {
  const normalized = ['pending', 'in_progress', 'resolved'].includes(status) ? status : 'pending';
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('bug_reports')
    .update({ status: normalized })
    .eq('id', id)
    .select('id,status')
    .single();
  if (error) throw error;
  return { ok: true, bug: data };
}

export async function getAdminCouponsPage(options: { limit: number; search?: string }) {
  const supabase = getSupabaseServerClient();
  let query = supabase
    .from('coupons')
    .select('code,type,value,max_uses,usage_count,max_uses_per_user,is_active,commission_per_use,total_withdrawn,created_at')
    .order('created_at', { ascending: false })
    .limit(normalizeLimit(options.limit));

  const search = options.search?.trim().replace(/[(),\"\\]/g, '').slice(0, 160);
  if (search) query = query.ilike('code', `%${search}%`);

  const { data, error } = await query;
  if (error) throw error;
  return {
    items: (data || []).map((row: any) => ({
      code: row.code,
      type: row.type,
      value: row.value,
      maxUses: row.max_uses,
      usageCount: row.usage_count,
      maxUsesPerUser: row.max_uses_per_user,
      isActive: row.is_active,
      commissionPerUse: row.commission_per_use,
      totalWithdrawn: row.total_withdrawn,
      createdAt: row.created_at
    }))
  };
}

export async function createAdminCoupon(input: {
  code?: unknown;
  type?: unknown;
  value?: unknown;
  maxUses?: unknown;
  maxUsesPerUser?: unknown;
  isActive?: unknown;
  pin?: unknown;
  commissionPerUse?: unknown;
}) {
  const code = String(input.code || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').trim();
  const type = input.type === 'percentage' ? 'percentage' : 'fixed';
  const value = Number(input.value);
  const maxUses = Math.max(1, Math.floor(Number(input.maxUses) || 1));
  const maxUsesPerUser = Math.max(1, Math.floor(Number(input.maxUsesPerUser) || 1));
  const commissionPerUse = Math.max(0, Number(input.commissionPerUse) || 0);
  const pin = String(input.pin || '').trim();

  if (code.length < 3 || code.length > 32) {
    return { ok: false, status: 400, message: 'Informe um codigo de 3 a 32 caracteres.' };
  }

  if (!Number.isFinite(value) || value <= 0) {
    return { ok: false, status: 400, message: 'Informe um desconto maior que zero.' };
  }

  if (type === 'percentage' && value > 100) {
    return { ok: false, status: 400, message: 'Cupom percentual nao pode passar de 100%.' };
  }

  if (pin && !/^\d{6,8}$/.test(pin)) {
    return { ok: false, status: 400, message: 'PIN deve ter de 6 a 8 numeros.' };
  }

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('coupons')
    .insert({
      code,
      type,
      value,
      max_uses: maxUses,
      max_uses_per_user: maxUsesPerUser,
      is_active: input.isActive !== false,
      pin_hash: pin ? await hashPin(pin) : null,
      commission_per_use: commissionPerUse
    })
    .select('code,type,value,max_uses,usage_count,max_uses_per_user,is_active,commission_per_use,total_withdrawn,created_at')
    .single();

  if (error) {
    if (error.code === '23505') return { ok: false, status: 409, message: 'Ja existe um cupom com esse codigo.' };
    throw error;
  }

  return {
    ok: true,
    coupon: {
      code: data.code,
      type: data.type,
      value: data.value,
      maxUses: data.max_uses,
      usageCount: data.usage_count,
      maxUsesPerUser: data.max_uses_per_user,
      isActive: data.is_active,
      commissionPerUse: data.commission_per_use,
      totalWithdrawn: data.total_withdrawn,
      createdAt: data.created_at
    }
  };
}

export async function getAdminSitesPage(options: { limit: number; search?: string }) {
  const supabase = getSupabaseServerClient();
  let query = supabase
    .from('public_resume_sites')
    .select('id,slug,is_published,title,linkedin_url,whatsapp_url,updated_at,created_at')
    .order('updated_at', { ascending: false })
    .limit(normalizeLimit(options.limit));

  const search = options.search?.trim().replace(/[(),\"\\]/g, '').slice(0, 160);
  if (search) query = query.ilike('slug', `%${escapeLikePattern(search)}%`);

  const { data, error } = await query;
  if (error) throw error;
  return {
    items: (data || []).map((row: any) => ({
      id: row.id,
      slug: row.slug,
      isPublished: row.is_published,
      title: row.title,
      linkedinUrl: row.linkedin_url,
      whatsappUrl: row.whatsapp_url,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }))
  };
}

export async function resetAdminAffiliatePin(code: unknown, pin: unknown) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(normalized) || !/^\d{6,8}$/.test(String(pin || ''))) return { ok: false, status: 400, message: 'Informe um PIN de 6 a 8 números.' };
  const { data, error } = await getSupabaseServerClient().from('coupons').update({ pin_hash: await hashPin(String(pin)), pin: null }).eq('code', normalized).select('code').maybeSingle();
  if (error) throw error;
  return data ? { ok: true } : { ok: false, status: 404, message: 'Cupom não encontrado.' };
}
