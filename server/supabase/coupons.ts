import type { Coupon } from '../../types.js';
import { verifyPin } from '../security/pins.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from './serverClient.js';
import { BASE_PRICE } from '../../shared/paymentPricing.js';
export { BASE_PRICE } from '../../shared/paymentPricing.js';

export interface CouponValidationResult {
  valid: boolean;
  message?: string;
  coupon?: Pick<Coupon, 'code' | 'type' | 'value' | 'isActive'>;
  discount?: number;
  amount?: number;
}

function mapCoupon(row: any): Coupon {
  return {
    code: row.code,
    type: row.type,
    value: Number(row.value || 0),
    maxUses: Number(row.max_uses ?? row.maxUses ?? 0),
    usageCount: Number(row.usage_count ?? row.usageCount ?? 0),
    maxUsesPerUser: Number(row.max_uses_per_user ?? row.maxUsesPerUser ?? 1),
    usedBy: row.used_by ?? row.usedBy ?? [],
    isActive: Boolean(row.is_active ?? row.isActive),

    commissionPerUse: Number(row.commission_per_use ?? row.commissionPerUse ?? 1),
    totalWithdrawn: Number(row.total_withdrawn ?? row.totalWithdrawn ?? 0)
  };
}

function calculateDiscount(coupon: Coupon) {
  if (coupon.type === 'fixed') {
    return Math.min(coupon.value, BASE_PRICE - 0.01);
  }

  if (coupon.type === 'percentage') {
    return Math.min(BASE_PRICE * (coupon.value / 100), BASE_PRICE - 0.01);
  }

  return 0;
}

async function loadAffiliateCoupon(code: unknown, pin: unknown) {
  if (!/^\d{6,8}$/.test(String(pin || ''))) return null;
  const cleanCode = String(code || '').toUpperCase().trim();
  if (!cleanCode || !hasSupabaseServerConfig()) return null;

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('coupons')
    .select('*')
    .eq('code', cleanCode)
    .maybeSingle();

  if (error) throw error;
  if (!data || !await verifyPin(String(pin || ''), data.pin_hash)) return null;
  return mapCoupon(data);
}

function affiliateBalance(coupon: Coupon, pendingAmount = 0) {
  const totalEarned = Number(coupon.usageCount || 0) * Number(coupon.commissionPerUse || 0);
  const totalWithdrawn = Number(coupon.totalWithdrawn || 0);
  return Math.max(0, Number((totalEarned - totalWithdrawn - pendingAmount).toFixed(2)));
}

export async function getAffiliateDashboard(code: unknown, pin: unknown) {
  const coupon = await loadAffiliateCoupon(code, pin);
  if (!coupon) return null;

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('withdraw_requests')
    .select('id,coupon_code,requested_at,amount,pix_key,status')
    .eq('coupon_code', coupon.code)
    .order('requested_at', { ascending: false })
    .limit(20);

  if (error) throw error;
  const withdrawRequests = (data || []).map((row: any) => ({
    id: row.id,
    couponCode: row.coupon_code,
    requestedAt: row.requested_at,
    amount: Number(row.amount || 0),
    pixKey: row.pix_key,
    status: row.status
  }));
  const pendingAmount = withdrawRequests
    .filter(item => item.status === 'pending')
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);

  return {
    coupon: { ...coupon, usedBy: undefined },
    totals: {
      totalEarned: Number((Number(coupon.usageCount || 0) * Number(coupon.commissionPerUse || 0)).toFixed(2)),
      totalWithdrawn: Number(coupon.totalWithdrawn || 0),
      pendingAmount,
      availableBalance: affiliateBalance(coupon, pendingAmount)
    },
    withdrawRequests
  };
}

export async function requestAffiliateWithdraw(input: { code?: unknown; pin?: unknown; pixKey?: unknown }) {
  const dashboard = await getAffiliateDashboard(input.code, input.pin);
  if (!dashboard) return { ok: false, status: 401, message: 'Cupom ou PIN invalido.' };

  const pixKey = String(input.pixKey || '').trim();
  if (pixKey.length < 5 || pixKey.length > 180) {
    return { ok: false, status: 400, message: 'Informe uma chave PIX valida.' };
  }

  const { data, error } = await getSupabaseServerClient().rpc('request_affiliate_withdraw', {
    coupon_code_value: dashboard.coupon.code, pix_key_value: pixKey,
  });
  if (error) throw error;
  return data;
}

export async function validateCoupon(code: unknown, email?: unknown, snapshot?: unknown): Promise<CouponValidationResult> {
  if (typeof code !== 'string' || code.length > 120) return { valid: false, message: 'Código de cupom inválido.' };
  if (email !== undefined && email !== null && typeof email !== 'string') return { valid: false, message: 'E-mail inválido.' };
  const cleanCode = code.toUpperCase().trim();
  const userEmail = typeof email === 'string' ? email.toLowerCase().trim() : undefined;
  if (userEmail && (userEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail))) return { valid: false, message: 'E-mail inválido.' };

  if (!cleanCode) return { valid: false, message: 'Digite um código de cupom' };
  if (!hasSupabaseServerConfig()) return { valid: false, message: 'Supabase não configurado.' };

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.from('coupons').select('*').eq('code', cleanCode).maybeSingle();

  if (error) throw error;
  if (!data) return { valid: false, message: 'Cupom não encontrado' };

  const coupon = mapCoupon(data);

  if (!coupon.isActive) return { valid: false, message: 'Este cupom não está mais ativo' };
  const unavailable = 'Este cupom não está disponível para este currículo.';
  if (coupon.usageCount >= coupon.maxUses) return { valid: false, message: unavailable };

  if (userEmail && Array.isArray(coupon.usedBy)) {
    const userUsageCount = coupon.usedBy.filter(item => item === userEmail).length;
    const maxUsesPerUser = coupon.maxUsesPerUser || 1;
    if (userUsageCount >= maxUsesPerUser) {
      return {
        valid: false,
        message: unavailable
      };
    }
  }

  if (snapshot !== undefined) {
    const {data: eligible,error: identityError}=await supabase.rpc('check_coupon_resume',{
      code_value:cleanCode,email_value:userEmail||'',snapshot_value:snapshot,
    });
    if(identityError)throw identityError;
    if(eligible!==true)return {valid:false,message:unavailable};
  }

  const discount = Number(calculateDiscount(coupon).toFixed(2));
  return {
    valid: true,
    coupon: { code: coupon.code, type: coupon.type, value: coupon.value, isActive: coupon.isActive },
    discount,
    amount: Math.max(0.01, Number((BASE_PRICE - discount).toFixed(2)))
  };
}

export async function consumeCouponForPayment(code: string | null | undefined, email: string | null | undefined, paymentId: string) {
  const cleanCode = code?.toUpperCase().trim();
  const cleanEmail = email?.toLowerCase().trim();
  if (!cleanCode) return { ok: true, status: 'not_applicable' as const };
  if (!cleanEmail) return { ok: false, status: 'failed' as const, message: 'Email ausente para consumo do cupom.' };
  if (!hasSupabaseServerConfig()) return { ok: false, status: 'failed' as const, message: 'Supabase nao configurado para consumir cupom.' };

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase.rpc('redeem_coupon_usage', {
    coupon_code: cleanCode,
    user_email: cleanEmail,
    payment_id_value: String(paymentId)
  });

  if (error) {
    console.warn('[coupons] RPC redeem_coupon_usage unavailable.');
    return { ok: false, status: 'failed' as const, message: 'Consumo de cupom temporariamente indisponível.' };
  }

  if (!data) {
    return { ok: false, status: 'failed' as const, message: 'Cupom nao pode ser consumido no momento da aprovacao.' };
  }

  return { ok: true, status: 'redeemed' as const };
}
