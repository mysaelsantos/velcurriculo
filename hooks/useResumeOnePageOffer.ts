import { useCallback, useEffect, useRef, useState } from 'react';
import type { ResumeData } from '../types';
import { resumeSnapshotKey } from '../services/resumeSnapshot';
import { withResumeScales, type ResumeScales } from '../shared/resumeLayoutSettings';

type Request = { source: 'completion' | 'import'; resume: ResumeData; session: string | number };
type Offer = Request & { scales: ResumeScales; key: string };
const storageKey = 'resume:one-page-offers:v1';
const fingerprint = (value: string) => {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return `${value.length}:${hash >>> 0}`;
};
const readSeen = (): string[] => {
  try { const value = JSON.parse(localStorage.getItem(storageKey) || '[]'); return Array.isArray(value) ? value.filter(x => typeof x === 'string').slice(-32) : []; } catch { return []; }
};

export default function useResumeOnePageOffer({ resume, session, blocked, paid, onApply }: {
  resume: ResumeData; session: string | number; blocked: boolean; paid: boolean;
  onApply: (scales: ResumeScales) => void;
}) {
  const [request, setRequest] = useState<Request | null>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const current = useRef({ resume, session, blocked, paid, onApply });
  current.current = { resume, session, blocked, paid, onApply };
  const epoch = useRef(0);
  const seen = useRef<string[]>(readSeen());
  const cancel = useCallback(() => { epoch.current++; setRequest(null); setOffer(null); }, []);
  const dismiss = cancel;
  const trigger = useCallback((source: Request['source'], candidate: ResumeData = current.current.resume) => {
    epoch.current++; setOffer(null); setRequest({ source, resume: candidate, session: current.current.session });
  }, []);
  useEffect(() => {
    if (!request) return;
    if (request.session !== session || paid) { cancel(); return; }
    // QR da importação pode mudar o documento antes de liberar a oferta.
    if (blocked) return;
    if (request.source === 'completion' && request.resume !== resume) { cancel(); return; }
    let cancelled = false;
    const generation = epoch.current;
    const candidate = resume;
    const timer = window.setTimeout(async () => {
      try {
        const key = fingerprint(resumeSnapshotKey(candidate));
        if (seen.current.includes(key)) { if (!cancelled) cancel(); return; }
        const { analyzeCanvasPageAdjustment } = await import('../services/canvaDocument');
        if (cancelled || generation !== epoch.current) return;
        const analysis = analyzeCanvasPageAdjustment(candidate);
        const now = current.current;
        if (cancelled || generation !== epoch.current || now.resume !== candidate || now.session !== session || now.blocked || now.paid) return;
        setRequest(null);
        if (analysis.pageCount !== 2 || !analysis.suggestion || analysis.rejected) return;
        seen.current = [...seen.current.filter(x => x !== key), key].slice(-32);
        try { localStorage.setItem(storageKey, JSON.stringify(seen.current)); } catch { /* sessão ainda deduplica */ }
        setOffer({ ...request, resume: candidate, scales: analysis.suggestion, key });
      } catch { if (!cancelled) cancel(); }
    }, 180);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [request, resume, session, blocked, paid, cancel]);
  const visible = offer && offer.resume === resume && offer.session === session && !blocked && !paid ? offer : null;
  useEffect(() => {
    if (offer && (offer.resume !== resume || offer.session !== session || blocked || paid)) cancel();
  }, [offer, resume, session, blocked, paid, cancel]);
  const accept = useCallback(async () => {
    if (!offer) return false;
    try {
    const generation = epoch.current;
    const { buildCanvasDocument } = await import('../services/canvaDocument');
    const { isSafeSinglePageCanvas, hasSameCanvasContent } = await import('../services/canvaFitToPage');
    const now = current.current;
    if (generation !== epoch.current || now.resume !== offer.resume || now.session !== offer.session || now.blocked || now.paid) { cancel(); return false; }
    const original = buildCanvasDocument(now.resume);
    const adjusted = buildCanvasDocument({ ...now.resume, style: withResumeScales(now.resume.style, offer.scales) });
    if (!isSafeSinglePageCanvas(adjusted) || !hasSameCanvasContent(original, adjusted)) { cancel(); return false; }
    cancel(); now.onApply(offer.scales); return true;
    } catch { cancel(); return false; }
  }, [offer, cancel]);
  return { offer: visible, pending: Boolean(request), trigger, cancel, dismiss, accept };
}
