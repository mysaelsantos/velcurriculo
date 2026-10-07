import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/* ------------------------------------------------------------------ */
/* Confirmação de exclusão                                             */
/* ------------------------------------------------------------------ */

type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Icone no topo do card (ex.: "currículo novo"). Sem ele, o card de exclusão de sempre. */
  icon?: React.ReactNode;
};
type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn>(async () => true);

/** `const confirm = useConfirm(); if (await confirm({ title })) remover();` */
export const useConfirm = () => useContext(ConfirmContext);

/**
 * Modal flutuante de "tem certeza?". Vai para o `body` por portal: dentro do painel ele
 * herdaria o recorte e a animação da folha.
 */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const confirm = useCallback<ConfirmFn>(options => new Promise(resolve => setState({ ...options, resolve })), []);
  const close = (ok: boolean) => {
    state?.resolve(ok);
    setState(null);
  };

  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && createPortal(
        <div className="vel-root" style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, boxSizing: 'border-box', background: 'rgba(15,23,41,.28)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', animation: 'vin .2s ease both' }} onClick={() => close(false)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="vel-confirm-t" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 320, background: '#fff', borderRadius: 26, boxShadow: '0 20px 50px rgba(15,23,41,.22)', padding: '24px 20px 14px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'center', animation: 'vpop .35s cubic-bezier(.34,1.56,.64,1) both' }}>
            {state.icon && <div style={{ width: 60, height: 60, borderRadius: '50%', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 4px' }}>{state.icon}</div>}
            <span id="vel-confirm-t" style={{ fontSize: 17, fontWeight: 600, color: '#0f1729' }}>{state.title}</span>
            {state.message && <span style={{ fontSize: 13.5, lineHeight: 1.5, color: '#5f6b7f' }}>{state.message}</span>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 10 }}>
              <button autoFocus onClick={() => close(true)} className="vel-press-sm" style={{ height: 48, border: 'none', borderRadius: 999, background: '#b42318', color: '#fff', fontSize: 15, fontWeight: 500, cursor: 'pointer' }}>{state.confirmLabel || 'Excluir'}</button>
              <button onClick={() => close(false)} className="vel-hover-gray" style={{ height: 44, border: 'none', borderRadius: 999, background: 'transparent', color: '#5f6b7f', fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>{state.cancelLabel || 'Cancelar'}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </ConfirmContext.Provider>
  );
}

/* ------------------------------------------------------------------ */
/* Lista ordenável                                                     */
/* ------------------------------------------------------------------ */

const LONG_PRESS_MS = 1300;
const MOVE_TOLERANCE = 8;

export type DragHandleProps = {
  onPointerDown: (e: React.PointerEvent) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  style: React.CSSProperties;
  'aria-label': string;
};

/** Toque longo não começa em campo de texto: no iOS, segurar ali é posicionar o cursor. */
const isEditable = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  return !!el?.closest?.('input, textarea, select, [contenteditable="true"], button');
};

/** Primeiro ancestral que rola (o corpo do painel), para a rolagem automática nas bordas. */
const scrollParentOf = (el: HTMLElement | null): HTMLElement | null => {
  for (let node = el?.parentElement; node; node = node.parentElement) {
    const oy = getComputedStyle(node).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
};
const EDGE = 48;
const EDGE_SPEED = 10;

type Drag = { from: number; to: number; startY: number; lastY: number; dy: number; tops: number[]; heights: number[]; gap: number; pointerId: number; scroller: HTMLElement | null; startScroll: number };

/**
 * Lista vertical que se reordena arrastando:
 *  - pela alça (ao lado do "x"), na hora;
 *  - segurando qualquer ponto do card por 1,3 s.
 *
 * Antes dos 1,3 s, mexer o dedo é rolagem normal (o temporizador cancela). Durante o arrasto
 * a rolagem do painel fica travada, para o card acompanhar o dedo.
 */
export function SortableList<T>({ items, getKey, onReorder, gap = 8, render }: {
  items: T[];
  getKey: (item: T) => string;
  onReorder: (from: number, to: number) => void;
  gap?: number;
  render: (item: T, index: number, ctx: { handle: DragHandleProps; dragging: boolean }) => React.ReactNode;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ timer: number | null; x: number; y: number; index: number; pointerId: number }>({ timer: null, x: 0, y: 0, index: -1, pointerId: -1 });
  dragRef.current = drag;

  /** Depois de um arrasto (ou toque longo), o navegador ainda dispara um clique ao soltar. */
  const swallowClick = useRef(false);

  const begin = useCallback((index: number, clientY: number, pointerId: number) => {
    const rows = rowRefs.current.slice(0, items.length);
    const tops = rows.map(r => r?.offsetTop ?? 0);
    const heights = rows.map(r => r?.offsetHeight ?? 0);
    const scroller = scrollParentOf(containerRef.current);
    try { navigator.vibrate?.(12); } catch { /* sem vibração */ }
    swallowClick.current = true;
    setDrag({ from: index, to: index, startY: clientY, lastY: clientY, dy: 0, tops, heights, gap, pointerId, scroller, startScroll: scroller?.scrollTop ?? 0 });
  }, [gap, items.length]);

  const compute = (d: Drag, clientY: number): Drag => {
    // A rolagem do painel durante o arrasto também desloca o card.
    const dy = clientY - d.startY + ((d.scroller?.scrollTop ?? 0) - d.startScroll);
    const center = d.tops[d.from] + d.heights[d.from] / 2 + dy;
    let to = 0;
    for (let i = 0; i < d.tops.length; i++) if (center > d.tops[i] + d.heights[i] / 2) to = i;
    return { ...d, dy, to, lastY: clientY };
  };

  const cancelPress = () => {
    if (press.current.timer) clearTimeout(press.current.timer);
    press.current.timer = null;
  };

  // Trava a rolagem enquanto arrasta (touchmove precisa de listener não passivo).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const block = (e: TouchEvent) => { if (dragRef.current) e.preventDefault(); };
    el.addEventListener('touchmove', block, { passive: false });
    return () => el.removeEventListener('touchmove', block);
  }, []);

  // Move/solta no documento: o dedo pode sair da linha durante o arrasto.
  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      setDrag(compute(d, e.clientY));
    };
    // Perto da borda do painel, rola sozinho para dar para levar o card até lá.
    let frame = 0;
    const tick = () => {
      const d = dragRef.current;
      const sc = d?.scroller;
      if (d && sc) {
        const r = sc.getBoundingClientRect();
        const step = d.lastY < r.top + EDGE ? -EDGE_SPEED : d.lastY > r.bottom - EDGE ? EDGE_SPEED : 0;
        if (step) {
          const before = sc.scrollTop;
          sc.scrollTop = before + step;
          if (sc.scrollTop !== before) setDrag(compute(d, d.lastY));
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const onUp = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      setDrag(null);
      if (d.to !== d.from) onReorder(d.from, d.to);
      // O clique de soltar chega logo em seguida; se não chegar (soltou fora), não fica armado.
      window.setTimeout(() => { swallowClick.current = false; }, 400);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [drag !== null, onReorder]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => () => cancelPress(), []);

  const offsetFor = (i: number) => {
    if (!drag) return 0;
    if (i === drag.from) return drag.dy;
    const size = drag.heights[drag.from] + drag.gap;
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return -size;
    if (drag.from > drag.to && i < drag.from && i >= drag.to) return size;
    return 0;
  };

  return (
    <div ref={containerRef} style={{ display: 'flex', flexDirection: 'column', gap, position: 'relative' }}>
      {items.map((item, i) => {
        const dragging = drag?.from === i;
        const handle: DragHandleProps = {
          'aria-label': 'Arrastar para reordenar',
          onPointerDown: e => {
            e.preventDefault();
            e.stopPropagation();
            cancelPress();
            begin(i, e.clientY, e.pointerId);
          },
          // Teclado: setas sobem/descem o item.
          onKeyDown: e => {
            if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); onReorder(i, i - 1); }
            if (e.key === 'ArrowDown' && i < items.length - 1) { e.preventDefault(); onReorder(i, i + 1); }
          },
          style: { touchAction: 'none', cursor: dragging ? 'grabbing' : 'grab' },
        };
        return (
          <div
            key={getKey(item)}
            ref={el => { rowRefs.current[i] = el; }}
            onClickCapture={e => {
              if (!swallowClick.current) return;
              swallowClick.current = false;
              e.preventDefault();
              e.stopPropagation();
            }}
            onPointerDown={e => {
              swallowClick.current = false;
              if (items.length < 2 || drag || isEditable(e.target)) return;
              press.current = { timer: null, x: e.clientX, y: e.clientY, index: i, pointerId: e.pointerId };
              const startY = e.clientY;
              press.current.timer = window.setTimeout(() => {
                press.current.timer = null;
                begin(i, startY, press.current.pointerId);
              }, LONG_PRESS_MS);
            }}
            onPointerMove={e => {
              if (!press.current.timer) return;
              if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > MOVE_TOLERANCE) cancelPress();
            }}
            onPointerUp={cancelPress}
            onPointerCancel={cancelPress}
            onContextMenu={e => { if (items.length > 1) e.preventDefault(); }}
            style={{
              position: 'relative',
              zIndex: dragging ? 5 : 1,
              transform: `translateY(${offsetFor(i)}px) scale(${dragging ? 1.02 : 1})`,
              transition: dragging ? 'box-shadow .2s, scale .2s' : 'transform .25s cubic-bezier(.2,.8,.2,1)',
              boxShadow: dragging ? '0 14px 30px rgba(15,23,41,.18)' : 'none',
              borderRadius: 20,
              WebkitTouchCallout: 'none',
              WebkitUserSelect: dragging ? 'none' : undefined,
              userSelect: dragging ? 'none' : undefined,
            } as React.CSSProperties}
          >
            {render(item, i, { handle, dragging })}
          </div>
        );
      })}
    </div>
  );
}

/** Ícone da alça (seis pontos). */
export const GripIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="#5f6b7f" aria-hidden="true">
    {[3, 7, 11].flatMap(y => [4.5, 9.5].map(x => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.3" />))}
  </svg>
);

export const moveItem = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};
