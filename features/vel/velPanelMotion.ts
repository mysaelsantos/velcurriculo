/** Aguarda a geometria real do painel/teclado, sem depender da duração do CSS. */
export function afterPanelLayout(panel: HTMLElement | null, run: () => void) {
  let frame = 0;
  let cancelled = false;
  let previous = '';
  let stable = 0;
  const started = performance.now();
  const check = () => {
    if (cancelled) return;
    const rect = panel?.getBoundingClientRect();
    const viewport = window.visualViewport;
    const geometry = [rect?.top, rect?.height, viewport?.height, viewport?.offsetTop]
      .map(value => Math.round((value ?? 0) * 2) / 2).join(':');
    stable = geometry === previous ? stable + 1 : 0;
    previous = geometry;
    if (stable >= 3 || performance.now() - started >= 1200) run();
    else frame = requestAnimationFrame(check);
  };
  frame = requestAnimationFrame(check);
  return () => { cancelled = true; cancelAnimationFrame(frame); };
}

export function panelScrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
}
