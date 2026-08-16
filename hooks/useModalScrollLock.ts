import { useLayoutEffect } from 'react';

const canScrollInsideModal = (target: EventTarget | null) => {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('[data-modal-scroll-allowed], textarea, input, select'));
};

export function useModalScrollLock(active: boolean, enabled = true) {
  useLayoutEffect(() => {
    if (!active || !enabled || typeof window === 'undefined') return undefined;

    const root = document.documentElement;
    const body = document.body;
    const restoreScrollY = window.scrollY || window.pageYOffset || 0;
    const previousRootOverflow = root.style.overflow;
    const previousBodyOverflow = body.style.overflow;
    const previousRootOverscroll = root.style.overscrollBehavior;
    const previousBodyOverscroll = body.style.overscrollBehavior;

    const blockBackgroundScroll = (event: TouchEvent | WheelEvent) => {
      if (canScrollInsideModal(event.target)) return;
      event.preventDefault();
    };

    root.classList.add('nav-modal-scroll-locked');
    root.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    root.style.overscrollBehavior = 'none';
    body.style.overscrollBehavior = 'none';

    document.addEventListener('touchmove', blockBackgroundScroll, { passive: false, capture: true });
    document.addEventListener('wheel', blockBackgroundScroll, { passive: false, capture: true });

    return () => {
      document.removeEventListener('touchmove', blockBackgroundScroll, { capture: true } as AddEventListenerOptions);
      document.removeEventListener('wheel', blockBackgroundScroll, { capture: true } as AddEventListenerOptions);
      root.classList.remove('nav-modal-scroll-locked');
      root.style.overflow = previousRootOverflow;
      body.style.overflow = previousBodyOverflow;
      root.style.overscrollBehavior = previousRootOverscroll;
      body.style.overscrollBehavior = previousBodyOverscroll;
      window.scrollTo({ top: restoreScrollY, left: 0, behavior: 'instant' });
    };
  }, [active, enabled]);
}
