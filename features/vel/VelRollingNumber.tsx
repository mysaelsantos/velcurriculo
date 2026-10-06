import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { MAX_ROLL, digitAt, hasDigit, retarget, rollDeltas, settled, springStep, wrap10, type Spring } from './velRoll';

/** Altura de uma linha de dígito e a folga acima/abaixo onde o dígito que sai desaparece. */
const ROW = 32;
const PAD = 8;
const PLACES = [1, 0];
const WHEEL = Array.from({ length: 30 }, (_, i) => i % 10);
const FADE = `linear-gradient(to bottom, transparent 0, #000 ${PAD}px, #000 calc(100% - ${PAD}px), transparent 100%)`;

/**
 * Número que gira na vertical ao mudar, como a transição numericText da Apple: sobe quando o
 * número aumenta, desce quando diminui, passando pelos números do meio. Cada casa é uma roda de
 * três voltas (0–9 ×3) presa a uma mola; se o valor muda no meio do giro, a mola só troca de
 * alvo e mantém a velocidade, então deslizar o dedo fica contínuo. A fonte vem de quem usa
 * (use `tabular-nums` para as casas terem a mesma largura).
 */
export function RollingNumber({ value, muted = false }: { value: number; muted?: boolean }) {
  const strips = useRef<Array<HTMLSpanElement | null>>([null, null]);
  const springs = useRef<Spring[]>(PLACES.map(p => ({ pos: digitAt(value, p), vel: 0, target: digitAt(value, p) })));
  const before = useRef(value);
  const frame = useRef(0);
  const last = useRef(0);

  const paint = () => {
    PLACES.forEach((_, i) => {
      const el = strips.current[i];
      if (!el) return;
      const s = springs.current[i];
      // Três voltas idênticas: andar 10 linhas não muda nada, então a roda fica na volta do meio.
      el.style.transform = `translate3d(0, ${PAD - (10 + wrap10(s.pos)) * ROW}px, 0)`;
      // Um toque de desfoque quando gira rápido, como no efeito da Apple.
      const blur = Math.min(1.4, Math.max(0, (Math.abs(s.vel) - 3) * 0.12));
      el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : 'none';
    });
  };

  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last.current) / 1000 || 0.016);
    last.current = now;
    let moving = false;
    springs.current = springs.current.map(s => {
      if (settled(s)) return s;
      const next = springStep(s, dt);
      if (!settled(next)) { moving = true; return next; }
      const k = Math.floor(s.target / 10) * 10; // mantém os números pequenos; visualmente igual
      return { pos: s.target - k, vel: 0, target: s.target - k };
    });
    paint();
    frame.current = moving ? requestAnimationFrame(loop) : 0;
  };
  const kick = () => {
    if (frame.current) return;
    last.current = performance.now();
    frame.current = requestAnimationFrame(loop);
  };

  useLayoutEffect(() => { paint(); }, []);
  useEffect(() => () => { if (frame.current) cancelAnimationFrame(frame.current); frame.current = 0; }, []);

  useLayoutEffect(() => {
    const from = before.current;
    before.current = value;
    if (from === value) return;
    const roll = Math.abs(value - from) <= MAX_ROLL && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const deltas = rollDeltas(from, value);
    springs.current = springs.current.map((s, i) => {
      const place = PLACES[i];
      if (roll && hasDigit(from, place) && hasDigit(value, place)) return retarget(s, s.target + deltas[i]);
      const d = digitAt(value, place);
      return { pos: d, vel: 0, target: d }; // chega no lugar, sem girar
    });
    paint();
    kick();
  }, [value]);

  return (
    <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', height: ROW + PAD * 2, color: muted ? '#9ca3af' : '#0f1729', transition: 'color .2s' }}>
      {PLACES.map((p, i) => {
        const shown = hasDigit(value, p);
        return (
          <span key={p} style={{ position: 'relative', display: 'inline-block', overflow: 'hidden', width: shown ? '1ch' : 0, height: ROW + PAD * 2, opacity: shown ? 1 : 0, transition: 'width .3s cubic-bezier(.2,.8,.2,1), opacity .25s', WebkitMaskImage: FADE, maskImage: FADE }}>
            <span ref={el => { strips.current[i] = el; }} style={{ position: 'absolute', left: 0, top: 0, width: '100%', willChange: 'transform' }}>
              {WHEEL.map((d, k) => <span key={k} style={{ display: 'block', height: ROW, lineHeight: `${ROW}px`, textAlign: 'center' }}>{d}</span>)}
            </span>
          </span>
        );
      })}
    </span>
  );
}
