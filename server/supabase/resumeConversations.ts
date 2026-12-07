import type { ResumeData } from '../../types.js';
import {createHash} from 'node:crypto';
import { conversationFlow, type ResumeConversation } from '../../shared/resumeConversation.js';
import { RequestSecurityError } from '../http/requestSecurity.js';
import { isValidResumePayload } from '../http/guards.js';
import { getOrCreateAuthProfile } from './profiles.js';
import { getSupabaseServerClient } from './serverClient.js';

const deletionId=(id:string)=>`removed_${createHash('sha256').update(id).digest('hex').slice(0,48)}`;
// A separate metadata row keeps a late ordinary save from resurrecting a deleted chat.
const isDeletion=(row:any)=>typeof row.flow_state?.deletedConversationId==='string'&&row.id===deletionId(row.flow_state.deletedConversationId)&&typeof row.flow_state.deletedAt==='string';

export async function accountPaidResumes(profileId: string) {
  const db = getSupabaseServerClient();
  const {data:resumes,error} = await db.from('user_resumes').select('id,payment_id,resume_hash,resume_snapshot,created_at').eq('profile_id',profileId).order('created_at',{ascending:false}).limit(100);
  if (error) throw error;
  if (!resumes?.length) return [];
  const {data:payments,error:paymentError} = await db.from('transactions').select('payment_id,resume_hash,resume_snapshot,customer_email,status').in('payment_id',resumes.map(r=>r.payment_id).filter(Boolean)).eq('status','succeeded');
  if (paymentError) throw paymentError;
  return resumes.flatMap(row => {
    const payment=payments?.find(p=>p.payment_id===row.payment_id&&p.resume_hash===row.resume_hash&&p.status==='succeeded');
    return payment?.resume_snapshot ? [{...row,transaction:payment}] : [];
  });
}

export async function listResumeConversations(token: string) {
  const profile = await getOrCreateAuthProfile(token);
  if (!profile) throw new RequestSecurityError(401,'Entre com Google para carregar suas conversas.');
  const db = getSupabaseServerClient();
  const [purchases, stored] = await Promise.all([
    accountPaidResumes(profile.id),
    db.from('resume_conversations').select('*').eq('profile_id',profile.id).order('updated_at',{ascending:false}).limit(200),
  ]);
  if (stored.error) throw stored.error;
  const rows=stored.data||[],deletions=new Map<string,any>(rows.filter(isDeletion).map(row=>[row.flow_state.deletedConversationId,row]));
  const conversations: ResumeConversation[] = rows.filter(row=>!isDeletion(row)).flatMap(row => {
    const purchase=purchases.find(p=>p.payment_id===row.payment_id);
    const deletion=deletions.get(row.id);
    return purchase ? [{id:row.id,paymentId:row.payment_id,resume:row.resume_snapshot,paidResume:purchase.transaction.resume_snapshot,flow:conversationFlow(row.flow_state),createdAt:row.created_at,updatedAt:row.updated_at,...(deletion?{deletedAt:deletion.flow_state.deletedAt}:{})}] : [];
  });
  // Purchase-only entries can also be deleted before their first ordinary save.
  for(const [id,row]of deletions){
    if(conversations.some(c=>c.id===id))continue;
    const purchase=purchases.find(p=>p.payment_id===row.payment_id);
    if(purchase)conversations.push({id,paymentId:row.payment_id,resume:row.resume_snapshot,paidResume:purchase.transaction.resume_snapshot,flow:conversationFlow(row.flow_state.conversation),createdAt:row.created_at,updatedAt:row.updated_at,deletedAt:row.flow_state.deletedAt});
  }
  for (const purchase of purchases) {
    if (conversations.some(c=>c.paymentId===purchase.payment_id)) continue;
    conversations.push({id:`purchase_${purchase.id}`,paymentId:purchase.payment_id,resume:purchase.transaction.resume_snapshot,paidResume:purchase.transaction.resume_snapshot,flow:null,createdAt:purchase.created_at,updatedAt:purchase.created_at});
  }
  return {conversations};
}

export async function saveResumeConversation(token: string, body: any, remove=false) {
  const profile = await getOrCreateAuthProfile(token);
  if (!profile) throw new RequestSecurityError(401,'Entre com Google para salvar sua conversa.');
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(body?.id || '') || body.id.startsWith('removed_') || !isValidResumePayload(body?.resume) || typeof body?.paymentId!=='string') throw new RequestSecurityError(400,'Conversa inválida.');
  const purchases = await accountPaidResumes(profile.id);
  if (!purchases.some(p=>p.payment_id===body.paymentId)) throw new RequestSecurityError(403,'Esta compra não pertence à sua conta. Use o mesmo e-mail informado no pagamento.');
  // Saving edits is allowed even for a different person; download authorization is independent.
  const db=getSupabaseServerClient();
  const now=new Date().toISOString();
  if(!remove){
    const {data:removed,error:removedError}=await db.from('resume_conversations').select('id,flow_state').eq('profile_id',profile.id).eq('id',deletionId(body.id)).maybeSingle();
    if(removedError)throw removedError;
    if(removed&&isDeletion(removed))return {saved:true,updatedAt:now,deletedAt:removed.flow_state.deletedAt};
  }
  const {error} = await db.from('resume_conversations').upsert({id:remove?deletionId(body.id):body.id,profile_id:profile.id,payment_id:body.paymentId,resume_snapshot:body.resume as ResumeData,flow_state:remove?{deletedConversationId:body.id,deletedAt:now,conversation:conversationFlow(body.flow)}:conversationFlow(body.flow),updated_at:now},{onConflict:'profile_id,id'});
  if(error)throw error;
  return {saved:true,updatedAt:now,...(remove?{deletedAt:now}:{})};
}
