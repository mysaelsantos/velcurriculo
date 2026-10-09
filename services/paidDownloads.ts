import type { ResumeData } from '../types';
import { resumeSnapshotKey } from './resumeSnapshot';
import {readProfileResponse} from './profileAccess';

export type DownloadProof = { paymentId?: string | null; externalReference?: string | null; statusSecret?: string | null; whatsappCode?: string; publicSlug?: string; bearer?: string | null };
const PROOFS_KEY = 'vel:download-proofs:v1';
function snapshotKey(resume: ResumeData) {
  const { savedAt: _savedAt, whatsappPagamento: _status, ...data } = resume as ResumeData & { savedAt?: unknown; whatsappPagamento?: unknown };
  const text = resumeSnapshotKey(data as ResumeData);
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return `${text.length}:${value >>> 0}`;
}
function proofs(): Array<{ key: string; proof: DownloadProof }> {
  try { const value = JSON.parse(localStorage.getItem(PROOFS_KEY) || '[]'); return Array.isArray(value) ? value.filter(item=>item&&typeof item.key==='string'&&item.proof&&typeof item.proof==='object'&&!Array.isArray(item.proof)) : []; } catch { return []; }
}
const memory = new Map<string, DownloadProof>();
function isPaymentProof(proof?: DownloadProof) {
  return Boolean(proof?.paymentId && proof.externalReference && proof.statusSecret);
}
export function rememberDownloadProof(resume: ResumeData, proof: DownloadProof) {
  const key = snapshotKey(resume);
  const stored = proofs();
  const candidates = [memory.get(key), stored.find(p => p.key === key)?.proof];
  const previous = candidates.find(isPaymentProof) || candidates.find(Boolean);
  // A transient session must not replace the purchase capability needed after logging in again.
  const preferred = isPaymentProof(previous) && !isPaymentProof(proof) ? previous! : proof;
  memory.set(key, preferred);
  const { bearer: _bearer, ...persistent } = preferred;
  const entries = Object.keys(persistent).length ? [{key, proof: persistent}] : [];
  try { localStorage.setItem(PROOFS_KEY, JSON.stringify([...entries, ...stored.filter(p => p.key !== key)].slice(0, 30))); } catch { /* Memory still supports the current session. */ }
}
export function hasDownloadProof(resume: ResumeData) { return Boolean(memory.get(snapshotKey(resume)) || proofs().find(p => p.key === snapshotKey(resume))); }
export function profilePaymentProofs() {
  const verifiedInputs=[...memory.values(),...proofs().map(item=>item.proof)].filter(proof=>proof?.paymentId&&proof.externalReference&&proof.statusSecret)
    .map(proof=>({paymentId:String(proof.paymentId),externalReference:proof.externalReference,statusSecret:proof.statusSecret}));
  return [...new Map(verifiedInputs.map(proof=>[proof.paymentId,proof])).values()].slice(0,30);
}
export async function downloadPaidResume(resume: ResumeData, format: 'pdf' | 'docx' | 'png', proofOverride?: DownloadProof,signal?:AbortSignal) {
  const proof = proofOverride || memory.get(snapshotKey(resume)) || proofs().find(p => p.key === snapshotKey(resume))?.proof || {};
  const response = await fetch('/api/profile?route=download-authorize', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(proof.bearer ? { Authorization: `Bearer ${proof.bearer}` } : {}) },
    body: JSON.stringify({ ...proof, bearer: undefined, resume }),
    signal,
  });
  const grant = await readProfileResponse<{renderToken:string;message?:string}>(response);
  if (typeof grant.renderToken!=='string'||!grant.renderToken) throw new Error('Não foi possível autorizar o download.');
  const render = await fetch('/api/pdf/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ formats: [format], renderToken: grant.renderToken }),signal });
  const result = await readProfileResponse<{files:Array<{fileName:string;downloadUrl?:string}>}>(render);
  if (!Array.isArray(result.files)||!result.files.length||result.files.some(file=>!file||typeof file.fileName!=='string'||!file.fileName||typeof file.downloadUrl!=='string'||!file.downloadUrl)) throw new Error('Não foi possível entregar o arquivo.');
  const files: Array<{ fileName: string; downloadUrl?: string }> = result.files;
  const bytes = await Promise.all(files.map(async file => {
    if (!file.downloadUrl) throw new Error('Arquivo indisponível. Tente novamente.');
    const fetched = await fetch(file.downloadUrl,{signal});
    if (!fetched.ok) throw new Error('Não foi possível baixar o arquivo.');
    return { name: file.fileName, blob: await fetched.blob() };
  }));
  let blob = bytes[0]?.blob, name = bytes[0]?.name;
  if (bytes.length > 1) {
    const { zipSync } = await import('fflate');
    const entries = await Promise.all(bytes.map(async file => [file.name, new Uint8Array(await file.blob.arrayBuffer())] as const));
    blob = new Blob([zipSync(Object.fromEntries(entries))], { type: 'application/zip' });
    name = `${name.replace(/\.png$/i, '')}.zip`;
  }
  if (!blob) throw new Error('Nenhum arquivo disponível.');
  signal?.throwIfAborted();
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  rememberDownloadProof(resume, proof);
}
