import type { ResumeData } from '../types';
import { resumeSnapshotKey } from './resumeSnapshot';
const requests = new Map<string, { key: string; created: number }>();
export function paymentRequestKey(resume: ResumeData, product: string, coupon: string | null) {
  const source = resumeSnapshotKey(resume) + product + (coupon || '');
  let hash = 2166136261;
  for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
  const storage = `vel:pix-request:${source.length}:${hash >>> 0}`;
  let entry = requests.get(storage);
  if (!entry) { try { entry = JSON.parse(sessionStorage.getItem(storage) || 'null'); } catch { /* memory fallback */ } }
  if (!entry || Date.now() - entry.created > 9 * 60_000) {
    entry = { key: crypto.randomUUID(), created: Date.now() };
    requests.set(storage, entry);
    try { sessionStorage.setItem(storage, JSON.stringify(entry)); } catch { /* memory fallback */ }
  }
  return entry.key;
}
