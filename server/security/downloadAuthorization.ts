import type { ResumeData } from '../../types.js';
import { hashResumeSnapshot } from './resumeAuthorization.js';
import { RequestSecurityError } from '../http/requestSecurity.js';
import { findAuthorizedStatusTransaction, findTransactionSnapshotForRender } from '../supabase/transactions.js';
import { getSupabaseServerClient } from '../supabase/serverClient.js';
import { getProfileBySession, getOrCreateAuthProfile, getPublicResumeSite } from '../supabase/profiles.js';
import { codigoValido, hashDoCodigo } from '../supabase/whatsappLinks.js';
import { createRenderToken } from '../supabase/renderTokens.js';

export function downloadableSnapshot(resume: ResumeData) {
  const { savedAt: _savedAt, whatsappPagamento: _status, ...snapshot } = resume as ResumeData & { savedAt?: unknown; whatsappPagamento?: unknown };
  const normalized = JSON.parse(JSON.stringify(snapshot));
  normalized.personalInfo = { name: '', jobTitle: '', email: '', phone: '', whatsappPhone: '', address: '', age: '', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '', ...normalized.personalInfo };
  normalized.style = { template: 'template-modern', color: '#002e9e', showQRCode: true, showLinkedinQr: true, ...normalized.style };
  for (const key of ['summary']) normalized[key] ??= '';
  for (const key of ['experiences', 'education', 'courses', 'languages', 'skills']) normalized[key] ??= [];
  return normalized as ResumeData;
}
export function sameDownloadSnapshot(requested: ResumeData, stored: ResumeData) {
  return hashResumeSnapshot(downloadableSnapshot(requested)) === hashResumeSnapshot(downloadableSnapshot(stored));
}
export async function authorizeDownload(body: any, bearer: string, issueGrant = true) {
  if (!bearer && !body.publicSlug && !body.whatsappCode && !(body.paymentId && body.externalReference && body.statusSecret)) throw new RequestSecurityError(403, 'Autorização de download ausente.');
  const db = getSupabaseServerClient();
  let transaction: any = null;
  if (body.whatsappCode && codigoValido(body.whatsappCode)) {
    const { data: link, error } = await db.from('wa_links_site').select('conversation_id')
      .eq('token_hash', hashDoCodigo(body.whatsappCode)).gt('expires_at', new Date().toISOString()).maybeSingle();
    if (error) throw error;
    if (link?.conversation_id) {
      const { data: session, error: sessionError } = await db.from('wa_curriculos').select('pix,dados')
        .eq('conversation_id', link.conversation_id).maybeSingle();
      if (sessionError) throw sessionError;
      if (session?.pix?.paymentId && session?.dados?.personalInfo?.name) {
        transaction = await findAuthorizedStatusTransaction(session.pix);
      }
    }
  } else if (body.paymentId && body.externalReference && body.statusSecret) {
    transaction = await findAuthorizedStatusTransaction(body);
  } else if (bearer) {
    const legacy = await getProfileBySession(bearer);
    const profile = legacy?.profile || await getOrCreateAuthProfile(bearer);
    if (profile) {
      const { data: rows, error } = await db.from('user_resumes').select('payment_id,resume_hash,resume_snapshot')
        .eq('profile_id', profile.id);
      if (error) throw error;
      const paid = rows?.find(row => (!legacy || legacy.session.authorized_payment_ids.includes(row.payment_id)) && body.resume && sameDownloadSnapshot(body.resume, row.resume_snapshot));
      if (paid) transaction = await findTransactionSnapshotForRender(paid.payment_id, paid.resume_hash);
    }
  } else if (typeof body.publicSlug === 'string') {
    const site = await getPublicResumeSite(body.publicSlug);
    // The published page is intentionally public. Only its current published snapshot is allowed.
    if (site?.resumeSnapshot && body.resume && sameDownloadSnapshot(body.resume, site.resumeSnapshot)) {
      const { data: row, error } = await db.from('public_resume_sites').select('published_resume_id').eq('slug', site.slug).eq('is_published', true).maybeSingle();
      if (error) throw error;
      const { data: paid, error: paidError } = await db.from('user_resumes').select('payment_id,resume_hash').eq('id', row?.published_resume_id || '').maybeSingle();
      if (paidError) throw paidError;
      if (paid) transaction = await findTransactionSnapshotForRender(paid.payment_id, paid.resume_hash);
    }
  }
  if (!transaction || transaction.status !== 'succeeded' || !transaction.resume_hash || !transaction.resume_snapshot) {
    throw new RequestSecurityError(403, 'Não foi possível confirmar o pagamento desta versão.');
  }
  if (!body.resume || !sameDownloadSnapshot(body.resume, transaction.resume_snapshot)) {
    throw new RequestSecurityError(409, 'As alterações desta versão ainda não foram pagas.');
  }
  return { renderToken: issueGrant ? await createRenderToken(transaction.payment_id, transaction.customer_email, transaction.resume_hash) : null };
}
