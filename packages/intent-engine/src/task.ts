import type { InterpretResult } from './index.js';
import type { VelEdit } from '../../../shared/velChatEdits.js';
import type { executeVelGroups } from './execution.js';

export type TaskStatus='completed'|'partial'|'needs_information'|'unrecognized'|'rejected'|'cancelled'|'failed'|'conversation';
/** Execution status measures completion, never correctness of an automatic edit. */
export function taskStatus(result:InterpretResult<VelEdit>,execution:ReturnType<typeof executeVelGroups>):TaskStatus {
  if(result.control==='cancel')return 'cancelled';
  const waiting=result.segments.filter(s=>s.kind==='open'||s.kind==='clarify');
  const invalid=execution.rejected.length>0||waiting.some(s=>s.issue==='invalid_value'||s.issue==='stale_context');
  if(execution.receipts.length)return waiting.length||invalid?'partial':'completed';
  if(invalid)return 'rejected';
  if(waiting.some(s=>s.issue!=='unsupported'&&(s.target||s.choices?.length)))return 'needs_information';
  if(waiting.length)return 'unrecognized';
  return result.segments.some(s=>s.kind==='ignore')?'cancelled':'conversation';
}
