import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatBRL } from './velModel';

/**
 * Abertura com o carrossel 3D dos três modelos (porta fiel do protótipo).
 * Arrastar troca o modelo da frente; tocar nele abre a visualização ampliada.
 */

const CARDS = [
  { src: '/vel/cv-tpl-2.png', alt: 'Modelo Clássico', d: '.26s', fd: -1.4 },
  { src: '/vel/cv-tpl-1.png', alt: 'Modelo Moderno', d: '.13s', fd: 0 },
  { src: '/vel/cv-tpl-3.png', alt: 'Modelo Minimalista', d: '0s', fd: -2.8 },
];
const CROP = [{ x: 5, y: 5, w: 467, h: 661 }, { x: 0, y: 0, w: 476, h: 668 }, { x: 5, y: 5, w: 467, h: 661 }];
const STEP = 112;
const SHADOW = '0 0 0 .5px rgba(15,23,41,.04),0 3px 8px rgba(15,23,41,.04),0 12px 24px -2px rgba(15,23,41,.07),0 26px 46px -6px rgba(15,23,41,.07)';

const crop = (i: number) => { const c = CROP[i]; return { ar: c.w / c.h, il: `${-c.x / c.w * 100}%`, it: `${-c.y / c.h * 100}%`, iw: `${481 / c.w * 100}%` }; };
const rel = (i: number, idx: number) => { const r = (((i - idx) % 3) + 3) % 3; return r === 2 ? -1 : r; };
const wrap3 = (x: number) => ((((x + 1.5) % 3) + 3) % 3) - 1.5;

type Rect = { l: number; t: number; w: number; h: number };
type Viewer = { idx: number; phase: 'from' | 'open' | 'back'; from: Rect; to: Rect & { pillTop: number } };

export const VelLogo = ({ style, logoRef }: { style?: React.CSSProperties; logoRef?: React.Ref<SVGSVGElement> }) => (
  <svg ref={logoRef} width="108" height="20" viewBox="0 0 108 20" role="img" aria-label="Vel currículo" style={{ display: 'block', overflow: 'visible', ...style }}>
    <text x="0" y="16.1" textLength={108} lengthAdjust="spacingAndGlyphs" fill="#0075e3" fontFamily="Poppins, system-ui, sans-serif" fontSize="19.5">
      <tspan fontWeight="700" letterSpacing="-0.9">Vel</tspan>
      <tspan dx="3.4" fontWeight="400">currículo</tspan>
    </text>
  </svg>
);

export default function VelIntro({ leaving, onBegin, rootRef, headerLogoRef, desktop = false, price }: { leaving: boolean; onBegin: (idx: number) => void; rootRef: React.RefObject<HTMLDivElement>; headerLogoRef: React.RefObject<SVGSVGElement>; desktop?: boolean; price: number }) {
  const [inn, setInn] = useState(false);
  const [settled, setSettled] = useState(false);
  const [idx, setIdx] = useState(1);
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [wrapI, setWrapI] = useState(-1);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [logoTarget, setLogoTarget] = useState<Rect | null>(null);
  const drag = useRef<{ x0: number; id: number; moved: boolean; ci: number | null; s: Array<{ x: number; t: number }> } | null>(null);

  // A logo termina no slot real do cabeçalho, incluindo margens e área segura.
  useEffect(() => {
    const root = rootRef.current, logo = headerLogoRef.current;
    if (!root || !logo) return;
    const measure = () => {
      const r = root.getBoundingClientRect(), target = logo.getBoundingClientRect();
      const next = { l: target.left - r.left, t: target.top - r.top, w: target.width, h: target.height };
      setLogoTarget(previous => previous && Object.keys(next).every(key => previous[key as keyof Rect] === next[key as keyof Rect]) ? previous : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(logo);
    if (logo.parentElement) observer.observe(logo.parentElement);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [rootRef, headerLogoRef, desktop]);

  useEffect(() => {
    const a = setTimeout(() => setInn(true), 120);
    const b = setTimeout(() => setSettled(true), 1900);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, []);

  const settle = useCallback((n: number, offset: number) => {
    const ni = (((idx + n) % 3) + 3) % 3;
    let w = -1;
    for (let i = 0; i < 3; i++) if (Math.abs(wrap3(rel(i, idx) + offset / STEP) - rel(i, ni)) > 1.5) w = i;
    setIdx(ni); setDx(0); setDragging(false); setWrapI(w);
  }, [idx]);

  const frontRect = () => {
    const root = rootRef.current;
    const el = root?.querySelector('[data-front="y"]');
    if (!root || !el) return null;
    const r = el.getBoundingClientRect(), R = root.getBoundingClientRect();
    return { R, from: { l: r.left - R.left, t: r.top - R.top, w: r.width, h: r.height } };
  };

  const openCard = () => {
    if (viewer) return;
    const m = frontRect();
    if (!m) return;
    const W = m.R.width, H = m.R.height, gap = 22, pillH = 50, pad = 24, side = 20;
    const ar = crop(idx).ar;
    let h = H - pad * 2 - gap - pillH, w = h * ar;
    if (w > W - side * 2) { w = W - side * 2; h = w / ar; }
    const top = (H - (h + gap + pillH)) / 2;
    setViewer({ idx, phase: 'from', from: m.from, to: { l: (W - w) / 2, t: top, w, h, pillTop: top + h + gap } });
    setTimeout(() => setViewer(v => (v ? { ...v, phase: 'open' } : v)), 50);
  };

  const closeCard = () => {
    if (!viewer || viewer.phase !== 'open') return;
    const m = frontRect();
    setViewer({ ...viewer, phase: 'back', from: m ? m.from : viewer.from });
    setTimeout(() => setViewer(null), 760);
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (viewer || !settled || leaving) return;
    const el = (e.target as HTMLElement).closest?.('[data-ci]');
    drag.current = { x0: e.clientX, id: e.pointerId, moved: false, ci: el ? Number(el.getAttribute('data-ci')) : null, s: [{ x: e.clientX, t: Date.now() }] };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (wrapI !== -1) setWrapI(-1);
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const off = e.clientX - d.x0;
    if (!d.moved && Math.abs(off) > 6) { d.moved = true; setDragging(true); }
    if (!d.moved) return;
    d.s.push({ x: e.clientX, t: Date.now() });
    if (d.s.length > 5) d.s.shift();
    setDx(off);
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.moved) {
      if (d.ci == null || e.type === 'pointercancel') return;
      const r = rel(d.ci, idx);
      if (r === 0) openCard(); else settle(r, 0);
      return;
    }
    const off = e.clientX - d.x0, a = d.s[0], b = d.s[d.s.length - 1];
    const vel = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
    settle(Math.max(-1, Math.min(1, Math.round(-(off + vel * 160) / STEP))), off);
  };

  const open = viewer?.phase === 'open';
  const rc = viewer ? (open ? viewer.to : viewer.from) : { l: 0, t: 0, w: 0, h: 0 };
  const txt: React.CSSProperties = { opacity: inn ? 1 : 0, transform: inn ? 'none' : 'translateY(14px)' };

  return (
    <>
      <div className="vel-intro-logo" style={{ position: 'absolute', top: logoTarget?.t ?? 0, left: logoTarget?.l ?? 0, width: logoTarget?.w ?? 108, height: logoTarget?.h ?? 20, zIndex: 31, pointerEvents: 'none', opacity: inn && logoTarget ? 1 : 0, transformOrigin: desktop ? 'left center' : 'center', transform: leaving ? 'none' : 'translateY(36px) scale(1.5)', transition: 'opacity .8s ease .2s, transform .85s cubic-bezier(.65,0,.35,1)' }}>
        <VelLogo />
      </div>
      <div className={desktop ? 'vel-intro-content is-desktop' : 'vel-intro-content'} style={{ position: 'absolute', inset: 0, zIndex: 30, background: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 40, padding: '70px 24px 48px', boxSizing: 'border-box', opacity: leaving ? 0 : 1, transform: leaving ? 'scale(.97)' : 'none', transition: 'opacity .55s ease, transform .7s cubic-bezier(.16,1,.3,1)', pointerEvents: leaving ? 'none' : 'auto' }}>
        <div onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} style={{ position: 'relative', width: '100%', maxWidth: 'var(--vel-intro-carousel-width, 380px)', height: 'var(--vel-intro-carousel-height, 340px)', flexShrink: desktop ? 0 : 1, perspective: 1200, perspectiveOrigin: '50% 40%', touchAction: 'pan-y', userSelect: 'none', WebkitUserSelect: 'none', cursor: dragging ? 'grabbing' : 'grab' }}>
          {CARDS.map((c, i) => {
            const r = rel(i, idx), p = wrap3(r + dx / STEP), ap = Math.abs(p), a1 = Math.min(ap, 1);
            const t = inn
              ? `translate3d(calc(${p.toFixed(3)} * var(--vel-intro-card-spread, 112px)),${(a1 * 10).toFixed(1)}px,${(30 - ap * 120).toFixed(1)}px) rotateY(${(-p * 22).toFixed(1)}deg) rotateZ(${(p * 1.5).toFixed(2)}deg) scale(${(1 - 0.16 * a1).toFixed(3)})`
              : 'translate3d(-560px,-10px,-160px) rotateY(60deg) rotateZ(-6deg)';
            const mine = viewer?.idx === i;
            const cr = crop(i);
            return (
              <div key={c.src} data-ci={i} style={{ position: 'absolute', left: '50%', top: '50%', width: 'var(--vel-intro-card-width, 186px)', marginLeft: 'calc(var(--vel-intro-card-width, 186px) / -2)', marginTop: `calc(var(--vel-intro-card-width, 186px) / ${-2 * cr.ar})`, zIndex: ap < 0.5 ? 3 : ap > 1.02 || (!dragging && i === wrapI) ? 1 : 2, transformStyle: 'preserve-3d', transform: t, opacity: inn ? Math.max(0, Math.min(1, 1 - (ap - 1) * 4)) : 0, transition: !settled ? `transform 1.5s cubic-bezier(.16,1,.3,1) ${c.d}, opacity .6s ease ${c.d}` : dragging ? 'none' : 'transform .7s cubic-bezier(.16,1,.3,1), opacity .4s ease' }}>
                <div style={{ animation: inn && !mine ? `vfloat 4.2s ease-in-out ${1.6 + c.fd}s infinite` : 'none' }}>
                  <div data-front={r === 0 ? 'y' : 'n'} style={{ position: 'relative', aspectRatio: String(cr.ar), borderRadius: 8, overflow: 'hidden', background: '#fff', visibility: mine ? 'hidden' : 'visible', boxShadow: SHADOW }}>
                    <img src={c.src} alt={c.alt} draggable={false} style={{ position: 'absolute', display: 'block', maxWidth: 'none', height: 'auto', left: cr.il, top: cr.it, width: cr.iw, pointerEvents: 'none' }} />
                    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', borderRadius: 8, boxShadow: 'inset 0 0 24px rgba(15,23,41,.035)', background: 'linear-gradient(90deg,rgba(15,23,41,.025),rgba(15,23,41,0) 14%,rgba(15,23,41,0) 86%,rgba(15,23,41,.025))' }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center', maxWidth: 'var(--vel-intro-copy-width, 320px)', marginTop: 'var(--vel-intro-copy-offset, -34px)', flexShrink: desktop ? 0 : 1, ...txt, transition: 'opacity .8s ease .9s, transform .9s cubic-bezier(.16,1,.3,1) .9s' }}>
          <span style={{ fontSize: 'var(--vel-intro-title-size, 24px)', fontWeight: 600, letterSpacing: '-.02em', lineHeight: 1.2, color: '#0f1729', textWrap: 'balance' } as React.CSSProperties}>Seu currículo pronto em poucos minutos</span>
          <span style={{ fontSize: 'var(--vel-intro-description-size, 14.5px)', lineHeight: 1.55, color: '#5f6b7f' }}>Escolha entre 3 modelos profissionais. A Vel monta tudo com você, passo a passo.</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, flexShrink: 0, marginTop: 'var(--vel-intro-button-gap, 0px)', ...txt, transition: 'opacity .8s ease 1.1s, transform .9s cubic-bezier(.16,1,.3,1) 1.1s' }}>
          <button onClick={() => { if (!viewer) onBegin(idx); }} className="vel-hover-primary vel-press" style={{ height: 54, minWidth: 220, border: 'none', borderRadius: 999, background: '#0056d6', color: '#fff', fontSize: 16, fontWeight: 500, padding: '0 36px', cursor: 'pointer', transition: 'background .2s' }}>Começar</button>
          <span style={{ fontSize: 12.5, lineHeight: 1.4, color: '#5f6b7f', textAlign: 'center' }}>Baixe por <strong style={{ color: '#0056d6', fontWeight: 600 }}>{formatBRL(price)}</strong> · pagamento único</span>
        </div>
      </div>

      {viewer && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 35, overflow: 'hidden' }}>
          <div onClick={closeCard} style={{ position: 'absolute', inset: 0, background: 'rgba(15,23,41,.58)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', opacity: open ? 1 : 0, transition: 'opacity .5s ease' }} />
          <div style={{ position: 'absolute', left: rc.l, top: rc.t, width: rc.w, height: rc.h, borderRadius: open ? 14 : 8, boxShadow: open ? '0 34px 80px rgba(0,0,0,.42),0 8px 20px rgba(0,0,0,.2)' : SHADOW, overflow: 'hidden', background: '#fff', pointerEvents: 'none', transition: 'left .7s cubic-bezier(.16,1,.3,1), top .7s cubic-bezier(.16,1,.3,1), width .7s cubic-bezier(.16,1,.3,1), height .7s cubic-bezier(.16,1,.3,1), border-radius .7s ease, box-shadow .7s ease' }}>
            <img src={CARDS[viewer.idx].src} alt={CARDS[viewer.idx].alt} draggable={false} style={{ position: 'absolute', display: 'block', maxWidth: 'none', height: 'auto', left: crop(viewer.idx).il, top: crop(viewer.idx).it, width: crop(viewer.idx).iw }} />
          </div>
          <div style={{ position: 'absolute', left: 0, right: 0, top: viewer.to.pillTop, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}>
            <button onClick={closeCard} className="vel-press" style={{ pointerEvents: 'auto', height: 50, padding: '0 26px 0 18px', border: 'none', borderRadius: 999, background: '#fff', color: '#0f1729', fontSize: 15, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', boxShadow: '0 8px 24px rgba(15,23,41,.28)', opacity: open ? 1 : 0, transform: open ? 'none' : 'translateY(14px)', transition: `opacity .4s ease ${open ? '.35s' : '0s'}, transform .5s cubic-bezier(.16,1,.3,1) ${open ? '.35s' : '0s'}` }}>
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="#0f1729" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4.5L6.5 10l5.5 5.5" /></svg>
              Voltar
            </button>
          </div>
        </div>
      )}
    </>
  );
}
