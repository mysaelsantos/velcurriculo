import React, { useEffect, useRef, useState } from 'react';

export default function ResumeOnePageOffer({ onAccept, onDismiss }: { onAccept: () => Promise<boolean>; onDismiss: () => void }) {
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    root.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  return <section ref={root} data-testid="resume-one-page-offer" aria-label="Deixar currículo em uma página" onKeyDown={event => {
    if (event.key === 'Escape' && !busy) { event.preventDefault(); onDismiss(); }
  }} style={{ display: 'flex', flexDirection: 'column', gap: 14, color: '#0f1729', textAlign: 'center' }}>
    <div className="vel-sticky-title" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 17, fontWeight: 400 }}>Seu currículo pode ficar em uma página</span>
      <span style={{ fontSize: 13, color: '#8a94a6' }}>Tudo cabe com um ajuste leve</span>
    </div>
    <p style={{ fontSize: 13, lineHeight: 1.5, color: '#8a94a6', margin: '4px 0' }}>Ajustamos os espaços e as fontes. A foto e os QR Codes mantêm o tamanho.</p>
    <button type="button" disabled={busy} className="vel-press-sm" onClick={async () => { setBusy(true); try { await onAccept(); } finally { setBusy(false); } }} style={{ height: 50, border: 0, borderRadius: 999, background: '#0056d6', color: '#fff', fontSize: 14.5, fontWeight: 500, cursor: 'pointer', opacity: busy ? .6 : 1 }}>{busy ? 'Ajustando…' : 'Deixar em uma página'}</button>
    <button type="button" disabled={busy} className="vel-hover-gray" onClick={onDismiss} style={{ height: 34, alignSelf: 'center', border: 0, borderRadius: 999, padding: '0 14px', background: 'transparent', fontSize: 12.5, color: '#8a94a6', cursor: 'pointer' }}>Manter duas páginas</button>
  </section>;
}
