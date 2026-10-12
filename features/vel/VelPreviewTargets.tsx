import React, { useEffect, useRef } from 'react';
import type { CanvasPage } from '../../services/canvaDocument';
import { hitTestPage, isOverBackdrop, type PageHit, type PageRect } from '../../services/canvaHitTest';
import { A4_WIDTH_PX } from '../../shared/a4';

/** Uma cor só para o contorno; sobre a faixa escura do cabeçalho ele vira branco (azul sumiria no azul). */
const OUTLINE_BLUE = '#2563eb';
const OUTLINE_BLUE_FILL = 'rgba(37, 99, 235, 0.06)';
const OUTLINE_WHITE = '#ffffff';
const OUTLINE_WHITE_FILL = 'rgba(255, 255, 255, 0.14)';

/** Deslocamento máximo (px de tela) entre tocar e soltar para ainda ser um toque, e não um arrasto. */
const TAP_SLOP_PX = 8;
/** Passou disso parado, é um toque longo (o escudo contra captura, antes do pagamento), não um toque. */
const TAP_MAX_MS = 500;
/** Quanto tempo o contorno do que foi tocado fica à vista antes de apagar. */
const FLASH_MS = 450;

type Props = {
  /** A moldura `.vel-page-frame`: recebe os ponteiros (o canvas fica por baixo, sem eventos). */
  frameRef: React.RefObject<HTMLDivElement>;
  /** O `div` que envolve o `CanvaEnginePreview`; dele sai a caixa da página, já escalada. */
  hostRef: React.RefObject<HTMLDivElement>;
  page: CanvasPage | null;
  enabled: boolean;
  /** A faixa colorida do cabeçalho é escura? (mesma regra do texto do cabeçalho: `getHeaderContrastColors`). */
  bandIsDark: boolean;
  onSelect: (hit: PageHit) => void;
};

/**
 * Faz a prévia do currículo responder a toque (mobile) e a mouse (desktop): descobre qual campo
 * está sob o ponteiro e avisa quem decide o que abrir.
 *
 * O canvas do Konva é só desenho (`listening={false}`) e é compartilhado com o editor clássico,
 * então nada nele muda: esta camada fica na moldura da Vel, lê a caixa da página no DOM e converte
 * o ponteiro para px do A4 (`(cliente - caixa) × 794 / largura da caixa`, que já embute a escala).
 *
 * O hover é imperativo (ref + `style`, sem `setState`): reconstruir o `Stage` a cada movimento do
 * mouse, com centenas de nós, travaria a prévia.
 */
export default function PreviewTargetLayer({ frameRef, hostRef, page, enabled, bandIsDark, onSelect }: Props) {
  const outlineRef = useRef<HTMLDivElement>(null);
  // Os ouvintes nativos são registrados uma vez; o que muda a cada render vai por aqui.
  const live = useRef({ page, enabled, bandIsDark, onSelect });
  live.current = { page, enabled, bandIsDark, onSelect };

  useEffect(() => {
    const frame = frameRef.current;
    const outline = outlineRef.current;
    if (!frame || !outline) return undefined;

    let down: { id: number; x: number; y: number; t: number; moved: boolean } | null = null;
    let raf = 0;
    let pendingMove: PointerEvent | null = null;
    let flashTimer = 0;

    const pageBox = () => hostRef.current?.querySelector<HTMLElement>(':scope > .flex > div') ?? null;

    const hide = () => {
      outline.style.opacity = '0';
      frame.classList.remove('vel-target-hover');
    };

    const show = (rect: PageRect) => {
      const box = pageBox();
      if (!box) return;
      const b = box.getBoundingClientRect();
      const f = frame.getBoundingClientRect();
      if (!b.width) return;
      const s = b.width / A4_WIDTH_PX;
      const pad = 2;
      // Sobre a faixa escura do cabeçalho: branco. Em qualquer outro lugar: azul.
      const current = live.current.page;
      const white = live.current.bandIsDark && Boolean(current) && isOverBackdrop(current as CanvasPage, rect);
      outline.style.borderColor = white ? OUTLINE_WHITE : OUTLINE_BLUE;
      outline.style.backgroundColor = white ? OUTLINE_WHITE_FILL : OUTLINE_BLUE_FILL;
      outline.style.left = `${b.left - f.left + rect.left * s - pad}px`;
      outline.style.top = `${b.top - f.top + rect.top * s - pad}px`;
      outline.style.width = `${(rect.right - rect.left) * s + pad * 2}px`;
      outline.style.height = `${(rect.bottom - rect.top) * s + pad * 2}px`;
      outline.style.opacity = '1';
    };

    const hitAt = (clientX: number, clientY: number): PageHit | null => {
      const current = live.current.page;
      const box = pageBox();
      if (!current || !box) return null;
      const r = box.getBoundingClientRect();
      if (!r.width) return null;
      const k = A4_WIDTH_PX / r.width;
      return hitTestPage(current, (clientX - r.left) * k, (clientY - r.top) * k);
    };

    const flash = (rect: PageRect) => {
      show(rect);
      frame.classList.remove('vel-target-hover');
      window.clearTimeout(flashTimer);
      flashTimer = window.setTimeout(hide, FLASH_MS);
    };

    const onDown = (e: PointerEvent) => {
      if (!live.current.enabled || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
      window.clearTimeout(flashTimer);
      hide();
    };

    const onMove = (e: PointerEvent) => {
      if (down && e.pointerId === down.id) {
        if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP_PX) down.moved = true;
        return;
      }
      if (e.pointerType !== 'mouse') return;
      pendingMove = e;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const move = pendingMove;
        pendingMove = null;
        if (!move) return;
        // Botão apertado = arrastando para trocar de página, não procurando o que tocar.
        if (!live.current.enabled || move.buttons) { hide(); return; }
        const hit = hitAt(move.clientX, move.clientY);
        if (!hit) { hide(); return; }
        show(hit.rect);
        frame.classList.add('vel-target-hover');
      });
    };

    const onUp = (e: PointerEvent) => {
      const start = down;
      if (!start || start.id !== e.pointerId) return;
      down = null;
      if (start.moved || !live.current.enabled) return;
      if (performance.now() - start.t > TAP_MAX_MS) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP_PX) return;
      const hit = hitAt(e.clientX, e.clientY);
      if (!hit) return;
      flash(hit.rect);
      live.current.onSelect(hit);
    };

    // Rolagem vertical ou gesto tomado pelo navegador: não é toque.
    const onCancel = () => { down = null; };
    // A second finger may land outside this frame; a pinch is never an edit tap.
    const onAdditionalPointer=(e:PointerEvent)=>{if(e.pointerType==='touch'&&!e.isPrimary){down=null;hide();}};
    const onLeave = () => { if (!down) hide(); };

    frame.addEventListener('pointerdown', onDown);
    frame.addEventListener('pointermove', onMove);
    frame.addEventListener('pointerup', onUp);
    frame.addEventListener('pointercancel', onCancel);
    frame.addEventListener('pointerleave', onLeave);
    window.addEventListener('pointerdown',onAdditionalPointer);
    return () => {
      frame.removeEventListener('pointerdown', onDown);
      frame.removeEventListener('pointermove', onMove);
      frame.removeEventListener('pointerup', onUp);
      frame.removeEventListener('pointercancel', onCancel);
      frame.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointerdown',onAdditionalPointer);
      cancelAnimationFrame(raf);
      window.clearTimeout(flashTimer);
      hide();
    };
  }, [frameRef, hostRef]);

  // Outra página ou prévia desligada: o contorno e o cursor de mão não podem ficar para trás.
  useEffect(() => {
    if (outlineRef.current) outlineRef.current.style.opacity = '0';
    frameRef.current?.classList.remove('vel-target-hover');
  }, [page, enabled, frameRef]);

  return <div ref={outlineRef} className="vel-target-outline" aria-hidden="true" />;
}
