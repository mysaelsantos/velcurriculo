import type { PaymentTransaction } from '../../types.js';
import { consumeCouponForPayment } from './coupons.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from './serverClient.js';
import { trackSaleStats } from './analytics.js';
import { statusSecretMatches } from '../security/resumeAuthorization.js';
import { provisionProfileFromTransaction } from './profiles.js';

function mapStatus(status?: string): PaymentTransaction['status'] {
  if (status === 'approved' || status === 'succeeded') return 'succeeded';
  if (status === 'rejected' || status === 'cancelled' || status === 'canceled' || status === 'failed') return 'failed';
  return 'pending';
}

function rawPaymentWithCouponStatus(rawPayment: unknown, couponRedemption: Record<string, unknown>) {
  const base = rawPayment && typeof rawPayment === 'object' && !Array.isArray(rawPayment)
    ? rawPayment as Record<string, unknown>
    : { mercado_pago: rawPayment };

  return {
    ...base,
    coupon_redemption: couponRedemption
  };
}

export async function createPendingTransaction(input: {
  externalReference: string;
  amount: number;
  customerName?: string | null;
  customerEmail?: string | null;
  couponCode?: string | null;
  resumeSnapshot?: unknown;
  resumeHash?: string | null;
  statusSecretHash?: string | null;
  product?: 'pdf_only' | 'pdf_plus_site';
}) {
  if (!hasSupabaseServerConfig()) return null;
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('transactions')
    .insert({
      external_reference: input.externalReference,
      amount: input.amount,
      customer_name: input.customerName || null,
      customer_email: input.customerEmail || null,
      coupon_code: input.couponCode || null,
      resume_snapshot: input.resumeSnapshot || null,
      resume_hash: input.resumeHash || null,
      status_secret_hash: input.statusSecretHash || null,
      product: input.product || 'pdf_only',
      status: 'pending',
      payment_method: 'pix'
    })
    .select('*')
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function attachPaymentToTransaction(externalReference: string, paymentId: string, rawPayment?: unknown) {
  if (!hasSupabaseServerConfig()) return null;
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('transactions')
    .update({
      payment_id: String(paymentId),
      raw_payment: rawPayment || null
    })
    .eq('external_reference', externalReference)
    .select('*')
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function findTransactionByPaymentId(paymentId: string) {
  if (!hasSupabaseServerConfig()) return null;
  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('payment_id', String(paymentId))
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function findAuthorizedStatusTransaction(input: {
  paymentId: string;
  externalReference?: string | null;
  statusSecret?: string | null;
}) {
  if (!hasSupabaseServerConfig()) return null;

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('payment_id', String(input.paymentId))
    .eq('external_reference', String(input.externalReference || ''))
    .maybeSingle();

  if (error) throw error;
  if (!data || !statusSecretMatches(input.statusSecret, data.status_secret_hash)) return null;
  return data;
}

export async function findTransactionSnapshotForRender(paymentId: string, resumeHash: string) {
  if (!hasSupabaseServerConfig()) return null;

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('payment_id', String(paymentId))
    .eq('resume_hash', String(resumeHash))
    .eq('status', 'succeeded')
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function syncTransactionFromPayment(payment: any) {
  if (!hasSupabaseServerConfig()) return null;

  const supabase = getSupabaseServerClient();
  const paymentId = String(payment.id);
  const externalReference = payment.external_reference ? String(payment.external_reference) : null;
  const nextStatus = mapStatus(payment.status);

  let transaction = await findTransactionByPaymentId(paymentId);
  if (!transaction && externalReference) {
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('external_reference', externalReference)
      .maybeSingle();
    if (error) throw error;
    transaction = data;
  }

  if (!transaction) {
    const { data, error } = await supabase
      .from('transactions')
      .insert({
        external_reference: externalReference || `mp-${paymentId}`,
        payment_id: paymentId,
        amount: Number(payment.transaction_amount || 0),
        customer_email: payment.payer?.email || null,
        customer_name: [payment.payer?.first_name, payment.payer?.last_name].filter(Boolean).join(' ') || null,
        status: 'pending',
        payment_method: payment.payment_method_id || 'pix',
        raw_payment: payment
      })
      .select('*')
      .maybeSingle();
    if (error) throw error;
    transaction = data;
  }

  const updates: Record<string, unknown> = {
    payment_id: paymentId,
    status: nextStatus,
    raw_payment: payment
  };

  if (nextStatus !== 'succeeded') {
    const { data: updated, error: updateError } = await supabase
      .from('transactions')
      .update(updates)
      .eq('id', transaction.id)
      .select('*')
      .maybeSingle();

    if (updateError) throw updateError;
    return updated;
  }

  updates.approved_at = transaction.approved_at || new Date().toISOString();

  let { data: claimed, error: claimError } = await supabase
    .from('transactions')
    .update(updates)
    .eq('id', transaction.id)
    .neq('status', 'succeeded')
    .select('*')
    .maybeSingle();

  if (claimError) throw claimError;

  if (claimed) {
    const couponRedemption = await consumeCouponForPayment(claimed.coupon_code, claimed.customer_email, paymentId);
    if (couponRedemption.status !== 'not_applicable') {
      const couponUpdate = {
        status: couponRedemption.status,
        coupon_code: claimed.coupon_code || null,
        message: couponRedemption.message || null,
        checked_at: new Date().toISOString()
      };

      const { data: withCouponStatus, error: couponStatusError } = await supabase
        .from('transactions')
        .update({ raw_payment: rawPaymentWithCouponStatus(payment, couponUpdate) })
        .eq('id', claimed.id)
        .select('*')
        .maybeSingle();

      if (couponStatusError) {
        console.error('[transactions] failed to persist coupon redemption status', couponStatusError);
      } else {
        claimed = withCouponStatus || claimed;
      }
    }
    try {
      await provisionProfileFromTransaction(claimed);
    } catch (profileError) {
      console.error('[transactions] failed to provision user profile', profileError);
    }
    await trackSaleStats(Number(claimed.amount || payment.transaction_amount || 0));
    return claimed;
  }

  return findTransactionByPaymentId(paymentId);
}
