import { logServerError } from '../http/safeLogging.js';
import { RequestSecurityError } from '../http/requestSecurity.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from './serverClient.js';
import { statusSecretMatches } from '../security/resumeAuthorization.js';
import { provisionProfileFromTransaction } from './profiles.js';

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
  if(input.couponCode){
    const {data,error}=await supabase.rpc('create_coupon_payment_intent',{input_value:{
      external_reference:input.externalReference,amount:input.amount,customer_name:input.customerName||null,
      customer_email:input.customerEmail||null,coupon_code:input.couponCode,resume_snapshot:input.resumeSnapshot||null,
      resume_hash:input.resumeHash||null,status_secret_hash:input.statusSecretHash||null,product:input.product||'pdf_only',
    }});
    if(error)throw error;
    if(!data)throw new RequestSecurityError(400,'Este cupom não está disponível para este currículo.');
    return data;
  }
  const { data, error } = await supabase
    .from('transactions')
    .upsert({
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
    }, { onConflict: 'external_reference', ignoreDuplicates: true })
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

export async function findTransactionByExternalReference(reference: string) {
  const { data, error } = await getSupabaseServerClient().from('transactions')
    .select('*').eq('external_reference', reference).maybeSingle();
  if (error) throw error;
  return data;
}

export async function syncTransactionFromPayment(payment: any) {
  if (!hasSupabaseServerConfig()) return null;
  const { data: transaction, error } = await getSupabaseServerClient()
    .rpc('reconcile_resume_payment', { payment_value: payment });
  if (error) throw error;
  if (transaction?.status === 'succeeded') {
    // Retrying a webhook or status check also repairs interrupted provisioning.
    // Financial effects are atomic; provisioning never overwrites user edits.
    try {
      await provisionProfileFromTransaction(transaction);
    } catch (profileError) {
      logServerError('[transactions] failed to provision user profile', profileError);
      throw profileError;
    }
  }
  return transaction;
}
