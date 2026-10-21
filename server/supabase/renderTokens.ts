import { RequestSecurityError } from '../http/requestSecurity.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getSupabaseServerClient, hasSupabaseServerConfig } from './serverClient.js';
import type { ResumeData } from '../../types.js';

const DEFAULT_TOKEN_TTL_SECONDS = 15 * 60;
const CLAIM_TTL_SECONDS = 2 * 60;

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function createRenderToken(paymentId: string, email?: string | null, resumeHash?: string | null, revision?: {snapshot:ResumeData;sourceResumeHash:string}) {
  if (!hasSupabaseServerConfig()) return null;
  if (!resumeHash) throw new Error('Resume hash is required for render token.');

  const token = randomBytes(32).toString('hex');
  const supabase = getSupabaseServerClient();
  const expiresAt = new Date(Date.now() + DEFAULT_TOKEN_TTL_SECONDS * 1000).toISOString();

  const { error } = await supabase.from('render_tokens').insert({
    token_hash: hashToken(token),
    payment_id: String(paymentId),
    customer_email: email?.toLowerCase().trim() || null,
    resume_hash: resumeHash,
    expires_at: expiresAt,
    ...(revision ? {authorized_snapshot:revision.snapshot,source_resume_hash:revision.sourceResumeHash} : {})
  });

  if (error) throw error;
  return token;
}

export async function claimRenderToken(token?: string | null) {
  const cleanToken = String(token || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(cleanToken) || !hasSupabaseServerConfig()) return { valid: false, message: 'Token invalido.' };

  const supabase = getSupabaseServerClient();
  const tokenHash = hashToken(cleanToken);
  const now = new Date();
  const claimId = randomUUID();
  const claimExpiresAt = new Date(now.getTime() + CLAIM_TTL_SECONDS * 1000).toISOString();

  const { data, error } = await supabase
    .from('render_tokens')
    .update({
      claimed_at: now.toISOString(),
      claim_expires_at: claimExpiresAt,
      claim_id: claimId
    })
    .eq('token_hash', tokenHash)
    .is('used_at', null)
    .gt('expires_at', now.toISOString())
    .or(`claimed_at.is.null,claim_expires_at.lt.${now.toISOString()}`)
    .select('payment_id, customer_email, resume_hash, authorized_snapshot, source_resume_hash')
    .maybeSingle();

  if (error) throw new RequestSecurityError(503, 'Autorização temporariamente indisponível.');
  if (!data) return { valid: false, message: 'Token expirado, ja utilizado ou em processamento.' };

  return {
    valid: true,
    claimId,
    paymentId: data.payment_id as string,
    customerEmail: data.customer_email as string | null,
    resumeHash: data.resume_hash as string,
    authorizedSnapshot: data.authorized_snapshot as ResumeData | null,
    sourceResumeHash: data.source_resume_hash as string | null
  };
}

export async function completeRenderTokenClaim(claimId?: string | null) {
  const cleanClaimId = String(claimId || '').trim();
  if (!cleanClaimId || !hasSupabaseServerConfig()) return false;

  const supabase = getSupabaseServerClient();
  const { data, error } = await supabase
    .from('render_tokens')
    .update({ used_at: new Date().toISOString() })
    .eq('claim_id', cleanClaimId)
    .is('used_at', null).select('id');

  if (error) throw error;
  if (!data?.length) throw new RequestSecurityError(503, 'Autorização temporariamente indisponível. Tente novamente.');
  return true;
}

export async function releaseRenderTokenClaim(claimId: string) {
  const { error } = await getSupabaseServerClient().from('render_tokens')
    .update({ claimed_at: null, claim_expires_at: null, claim_id: null }).eq('claim_id', claimId).is('used_at', null);
  if (error) throw error;
}
