import type { ResumeData } from '../../types.js';
import { hashResumeSnapshot } from './resumeAuthorization.js';
import { RequestSecurityError } from '../http/requestSecurity.js';
import { findAuthorizedStatusTransaction, findTransactionSnapshotForRender } from '../supabase/transactions.js';
import { getSupabaseServerClient } from '../supabase/serverClient.js';
import { getProfileBySession, getOrCreateAuthProfile, getPublicResumeSite } from '../supabase/profiles.js';
import { codigoValido, hashDoCodigo } from '../supabase/whatsappLinks.js';
import { createRenderToken } from '../supabase/renderTokens.js';
import { assessResumeOwnership, type ResumeOwnership } from '../../shared/resumeOwnership.js';
import { accountPaidResumes } from '../supabase/resumeConversations.js';

export class ResumeOwnershipError extends RequestSecurityError {
  constructor(public paidResume:ResumeData, public paymentId:string, public assessment:ResumeOwnership) {
    super(409,'Os dados desta versão indicam que o currículo pode ser de outra pessoa.');
  }
}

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
  if (!bearer && !body.publicSlug && !body.whatsappCode && !(body.paymentId && body.externalReference && body.statusSecret) && !Array.isArray(body.paymentProofs)) throw new RequestSecurityError(403, 'Autorização de download ausente.');
  const db = getSupabaseServerClient();
  let transaction: any = null;
  const candidates:any[]=[];
  let revisionsAllowed = !body.publicSlug;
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
  }
  if (body.paymentId && body.externalReference && body.statusSecret) {
    const paid=await findAuthorizedStatusTransaction(body);
    if(paid)candidates.push(paid);
  }
  if (Array.isArray(body.paymentProofs)) {
    for(const proof of body.paymentProofs.slice(0,10)) {
      if(!proof||typeof proof.paymentId!=='string'||typeof proof.externalReference!=='string'||typeof proof.statusSecret!=='string')continue;
      if(candidates.some(t=>t.payment_id===proof.paymentId))continue;
      const paid=await findAuthorizedStatusTransaction(proof);
      if(paid)candidates.push(paid);
    }
  }
  if (bearer) {
    const legacy = await getProfileBySession(bearer);
    const profile = legacy?.profile || await getOrCreateAuthProfile(bearer);
    if (profile) {
      if(legacy){
        const {data:rows,error}=await db.from('user_resumes').select('payment_id,resume_hash,resume_snapshot').eq('profile_id',profile.id);
        if(error)throw error;
        for(const row of rows||[])if(legacy.session.authorized_payment_ids.includes(row.payment_id)) {
          const paid=await findTransactionSnapshotForRender(row.payment_id,row.resume_hash);
          if(paid)candidates.push(paid);
        }
      }else for(const row of await accountPaidResumes(profile.id))candidates.push(row.transaction);
      revisionsAllowed=true;
    }
  } else if (!transaction && !candidates.length && typeof body.publicSlug === 'string') {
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
  if(transaction)candidates.unshift(transaction);
  const succeeded=candidates.filter(t=>t.status==='succeeded'&&t.resume_hash&&t.resume_snapshot);
  // Prefer the purchased source of the open conversation, then any owned purchase of this person.
  succeeded.sort((a,b)=>Number(b.payment_id===body.sourcePaymentId)-Number(a.payment_id===body.sourcePaymentId));
  transaction=succeeded.find(t=>body.resume&&sameDownloadSnapshot(body.resume,t.resume_snapshot))
    || (revisionsAllowed?succeeded.find(t=>body.resume&&assessResumeOwnership(t.resume_snapshot,body.resume).decision==='same_person'):null)
    || succeeded[0];
  if (!transaction || transaction.status !== 'succeeded' || !transaction.resume_hash || !transaction.resume_snapshot) {
    throw new RequestSecurityError(403, 'Não foi possível confirmar o pagamento desta versão.');
  }
  const exact=body.resume&&sameDownloadSnapshot(body.resume,transaction.resume_snapshot);
  if(!exact){
    if(!revisionsAllowed)throw new RequestSecurityError(409,'O download público permite somente a versão publicada.');
    const assessment=assessResumeOwnership(transaction.resume_snapshot,body.resume);
    if(assessment.decision!=='same_person')throw new ResumeOwnershipError(transaction.resume_snapshot,transaction.payment_id,assessment);
  }
  const requested=exact?transaction.resume_snapshot:downloadableSnapshot(body.resume);
  const hash=exact?transaction.resume_hash:hashResumeSnapshot(requested);
  return {
    renderToken:issueGrant?await createRenderToken(transaction.payment_id,transaction.customer_email,hash,exact?undefined:{snapshot:requested,sourceResumeHash:transaction.resume_hash}):null,
    paymentId:String(transaction.payment_id),paidResume:transaction.resume_snapshot as ResumeData,eligible:true,
  };
}
