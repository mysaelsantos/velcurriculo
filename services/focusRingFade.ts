/**
 * Anel de foco do teclado com fade, em todo o site.
 *
 * O anel em si é CSS (`:where(:focus-visible)` em index.css, trocando o contorno padrão do
 * navegador). Aqui só se anima a entrada e a saída, com a API de animações: por CSS isso dependeria
 * de cada elemento listar `outline-color` na própria `transition`, e um botão com
 * `transition: transform` simplesmente não animaria. Anéis feitos com box-shadow (Tailwind
 * `ring`, campos do Vel) seguem por transição de CSS.
 */

const DURATION_MS = 200;
const INSTALLED = 'focusRingFade';

/** `transparent` ou alfa zero. Atenção: "rgb(255, 255, 0)" termina em ", 0)" e NÃO é transparente. */
export const isTransparentColor = (color: string) =>
  color === 'transparent'
  || /^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*0(\.0+)?\s*\)$/.test(color)
  || /\/\s*0(\.0+)?\s*\)$/.test(color);

type Ring = { style: string; width: string; offset: string; color: string };

export function installFocusRingFade() {
  if (typeof document === 'undefined' || typeof Element.prototype.animate !== 'function') return;
  const root = document.documentElement;
  if (root.dataset[INSTALLED]) return;
  root.dataset[INSTALLED] = '1';

  const rings = new WeakMap<Element, Ring>();
  const frame = (r: Ring, color: string): Keyframe => ({ outlineStyle: r.style, outlineWidth: r.width, outlineOffset: r.offset, outlineColor: color });
  const fade = (el: HTMLElement, ring: Ring, from: string, to: string) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([frame(ring, from), frame(ring, to)], { duration: DURATION_MS, easing: 'ease' });
  };

  document.addEventListener('focusin', e => {
    const el = e.target;
    if (!(el instanceof HTMLElement)) return;
    const cs = getComputedStyle(el);
    // Só o que de fato mostra um contorno: campos com `outline: none` e anel de caixa ficam de fora.
    if (cs.outlineStyle === 'none' || !(parseFloat(cs.outlineWidth) > 0) || isTransparentColor(cs.outlineColor)) {
      rings.delete(el);
      return;
    }
    const ring: Ring = { style: cs.outlineStyle, width: cs.outlineWidth, offset: cs.outlineOffset, color: cs.outlineColor };
    rings.set(el, ring);
    fade(el, ring, 'transparent', ring.color);
  }, true);

  document.addEventListener('focusout', e => {
    const el = e.target;
    if (!(el instanceof HTMLElement)) return;
    const ring = rings.get(el);
    if (!ring) return;
    rings.delete(el);
    fade(el, ring, ring.color, 'transparent');
  }, true);
}
