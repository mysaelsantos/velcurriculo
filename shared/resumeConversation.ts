import type { ResumeData } from '../types.js';
import type { Flow } from '../features/vel/velFlowTypes.js';
import type { ChatAction, StepKey } from '../features/vel/velModel.js';
import { RESUME_FORM_STEPS as FORM_STEPS } from './resumeSteps.js';

export type ResumeConversation = {
  id: string;
  resume: ResumeData;
  paidResume: ResumeData;
  paymentId?: string;
  flow: Flow | null;
  createdAt: string;
  updatedAt: string;
  /** Hides a deleted conversation while retaining its purchase entitlement. */
  deletedAt?: string;
  /** Local partition: a signed-out browser must not show another account's cloud history. */
  ownerId?: string;
};
const steps = new Set<string>([...FORM_STEPS, 'start','ai','ctps','ctpsHelp','attachments','pay','pix','download','googleLogin','ownerChange','rate','qr','layout','coupon','couponTerms']);
const text = (value: unknown, max: number) => typeof value === 'string' ? value.slice(0, max) : '';
function action(value: any): ChatAction | undefined {
  if (!value || typeof value !== 'object' || value.undo || value.undoId || value.pendingId) return undefined;
  if (!steps.has(value.step) && !['cv','chat'].includes(value.view)) return undefined;
  return {label:text(value.label,160), ...(steps.has(value.step)?{step:value.step as StepKey,edit:!!value.edit}:{}),...(['cv','chat'].includes(value.view)?{view:value.view}: {})};
}
export function conversationFlow(value: any): Flow | null {
  if (!value || typeof value !== 'object' || !Array.isArray(value.msgs)) return null;
  const month = (v:any) => ({m:Math.min(11,Math.max(0,Number(v?.m)||0)), y:Math.min(2100,Math.max(1900,Number(v?.y)||2020))});
  return {
    phase:value.phase===1?1:2, view:value.view==='chat'?'chat':'cv', step:steps.has(value.step)?value.step:'download',
    open:!!value.open,list:false,edit:false,dir:1,done:FORM_STEPS.filter(s=>Array.isArray(value.done)&&value.done.includes(s)),
    bin:value.bin==='no'?'no':value.bin==='yes'?'yes':null,
    period:{start:month(value.period?.start),end:month(value.period?.end),current:!!value.period?.current},
    expIdx:Math.min(100,Math.max(0,Number(value.expIdx)||0)), eduIdx:Math.min(100,Math.max(0,Number(value.eduIdx)||0)),rateShown:!!value.rateShown,
    msgs:value.msgs.filter((m:any)=>m&&(m.role==='asst'||m.role==='user')&&typeof m.text==='string').map((m:any)=>({role:m.role,text:m.text,action:action(m.action),extra:action(m.extra),...(Array.isArray(m.suggestions)?{suggestions:m.suggestions.slice(0,8).map((s:unknown)=>text(s,200)).filter(Boolean)}:{})})),
  };
}
