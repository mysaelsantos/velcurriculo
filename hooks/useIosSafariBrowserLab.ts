import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type IosSafariLabOverlayMode = 'normal' | 'stable-viewport' | 'flow-modal' | 'page-flow' | 'wizard-runway';

export type IosSafariLabMeasurements = {
  scrollY: number;
  innerHeight: number;
  innerWidth: number;
  visualViewportHeight: number;
  visualViewportWidth: number;
  visualViewportOffsetTop: number;
  visualViewportOffsetLeft: number;
  safeTop: number;
  safeBottom: number;
  standalone: boolean;
  modalRoots: number;
  overlayOpen: boolean;
  topSample: string;
  bottomSample: string;
  wizardNavTop: number | null;
  wizardNavBottom: number | null;
  wizardNavNearBottom: boolean;
};

const TEST_HOSTNAME = 'teste.velcurriculo.com.br';
const STORAGE_KEY = '@velcurriculo:ios-safari-browser-lab-mode';
const PAGE_FLOW_TOP_OFFSET = 96;
const PAGE_FLOW_BOTTOM_OFFSET = 220;
const DEFAULT_MODE: IosSafariLabOverlayMode = 'wizard-runway';

const isOverlayMode = (value: string | null): value is IosSafariLabOverlayMode => (
  value === 'normal' ||
  value === 'stable-viewport' ||
  value === 'flow-modal' ||
  value === 'page-flow' ||
  value === 'wizard-runway'
);

const readStoredMode = (): IosSafariLabOverlayMode => {
  if (typeof window === 'undefined') return DEFAULT_MODE;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'fixed' || stored === 'absolute' || stored === 'body-scroll') {
      return DEFAULT_MODE;
    }
    return isOverlayMode(stored) ? stored : DEFAULT_MODE;
  } catch {
    return DEFAULT_MODE;
  }
};

const px = (value: number) => `${Math.max(0, Math.round(value))}px`;

const readCssPx = (styles: CSSStyleDeclaration, name: string) => {
  const value = Number.parseFloat(styles.getPropertyValue(name));
  return Number.isFinite(value) ? value : 0;
};

const getIsStandalone = () => (
  window.matchMedia('(display-mode: standalone)').matches ||
  (window.navigator as any).standalone === true
);

const getIsIOS = () => {
  const userAgent = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouchPoints = navigator.maxTouchPoints || 0;

  return /iphone|ipad|ipod/i.test(userAgent) ||
    (platform === 'MacIntel' && maxTouchPoints > 1);
};

const getIsTestHost = () => window.location.hostname.toLowerCase() === TEST_HOSTNAME;

const isVisible = (element: Element) => {
  const styles = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return styles.display !== 'none' &&
    styles.visibility !== 'hidden' &&
    styles.opacity !== '0' &&
    rect.width > 0 &&
    rect.height > 0;
};

export const getIsIosSafariBrowserLabActive = () => (
  typeof window !== 'undefined' &&
  getIsTestHost() &&
  getIsIOS() &&
  !getIsStandalone()
);

const emptyMeasurements = (): IosSafariLabMeasurements => ({
  scrollY: 0,
  innerHeight: 0,
  innerWidth: 0,
  visualViewportHeight: 0,
  visualViewportWidth: 0,
  visualViewportOffsetTop: 0,
  visualViewportOffsetLeft: 0,
  safeTop: 0,
  safeBottom: 0,
  standalone: false,
  modalRoots: 0,
  overlayOpen: false,
  topSample: '-',
  bottomSample: '-',
  wizardNavTop: null,
  wizardNavBottom: null,
  wizardNavNearBottom: false,
});

const describeElement = (element: Element | null) => {
  if (!element) return '-';
  const id = element.id ? `#${element.id}` : '';
  const classes = typeof element.className === 'string'
    ? element.className
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(className => `.${className}`)
      .join('')
    : '';
  return `${element.tagName.toLowerCase()}${id}${classes}`.slice(0, 42);
};

const canScrollInsideOverlay = (target: EventTarget | null) => {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest(
    '[data-ios-lab-scroll-allowed], .app-modal-scroll-panel, textarea, input, select'
  ));
};

export function useIosSafariBrowserLab() {
  const [mode, setModeState] = useState<IosSafariLabOverlayMode>(readStoredMode);
  const [measurements, setMeasurements] = useState<IosSafariLabMeasurements>(emptyMeasurements);
  const restoreScrollYRef = useRef<number | null>(null);
  const isActive = useMemo(() => (
    typeof window !== 'undefined' ? getIsIosSafariBrowserLabActive() : false
  ), []);

  const setMode = useCallback((nextMode: IosSafariLabOverlayMode) => {
    setModeState(nextMode);
    try {
      window.localStorage.setItem(STORAGE_KEY, nextMode);
    } catch {
      // LocalStorage is optional for the lab; the UI still works without it.
    }
  }, []);

  useEffect(() => {
    if (!isActive) return undefined;

    const root = document.documentElement;
    let frame = 0;

    root.classList.add('vel-ios-browser-lab');

    const updateMeasurements = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const styles = window.getComputedStyle(root);
        const visualViewport = window.visualViewport;
        const safeTop = readCssPx(styles, '--app-safe-top');
        const safeBottom = readCssPx(styles, '--app-safe-bottom');
        const visualViewportHeight = visualViewport?.height ?? window.innerHeight;
        const visualViewportWidth = visualViewport?.width ?? window.innerWidth;
        const visualViewportOffsetTop = visualViewport?.offsetTop ?? 0;
        const visualViewportOffsetLeft = visualViewport?.offsetLeft ?? 0;
        const scrollY = window.scrollY || window.pageYOffset || 0;
        const modalRoots = document.querySelectorAll('.app-modal-root').length;
        const visibleModalRoots = Array.from(document.querySelectorAll('.app-modal-root')).filter(isVisible);
        const visibleBleedOverlays = Array.from(document.querySelectorAll('.app-bleed-fixed')).filter(isVisible);
        const overlayOpen = visibleModalRoots.length > 0 || visibleBleedOverlays.length > 0;
        const sampleX = Math.max(1, Math.min(window.innerWidth - 1, Math.round(window.innerWidth / 2)));
        const topSample = describeElement(document.elementFromPoint(sampleX, 6));
        const bottomSample = describeElement(document.elementFromPoint(sampleX, Math.max(1, window.innerHeight - 6)));
        const wizardNav = document.getElementById('vel-agenda-wizard-navbar') ?? document.getElementById('wizard-nav');
        const wizardNavRect = wizardNav?.getBoundingClientRect();
        const wizardNavTop = wizardNavRect ? wizardNavRect.top : null;
        const wizardNavBottom = wizardNavRect ? wizardNavRect.bottom : null;
        const wizardNavAtEdge = bottomSample.includes('#vel-agenda-wizard-navbar') || bottomSample.includes('#wizard-nav');
        const wizardNavNearBottom = wizardNavRect
          ? wizardNavAtEdge || (wizardNavRect.top < window.innerHeight && wizardNavRect.bottom > window.innerHeight - 180)
          : false;

        root.style.setProperty('--ios-lab-visible-height', px(visualViewportHeight));
        root.style.setProperty('--ios-lab-visible-width', px(visualViewportWidth));
        root.style.setProperty('--ios-lab-offset-top', px(visualViewportOffsetTop));
        root.style.setProperty('--ios-lab-scroll-y', px(scrollY));
        root.style.setProperty('--ios-lab-wizard-top', wizardNavTop === null ? '0px' : px(wizardNavTop));
        root.style.setProperty('--ios-lab-wizard-bottom', wizardNavBottom === null ? '0px' : px(wizardNavBottom));
        root.classList.toggle('vel-ios-lab-overlay-open', overlayOpen);
        root.classList.toggle('vel-ios-lab-wizard-near-bottom', wizardNavNearBottom);

        setMeasurements({
          scrollY,
          innerHeight: window.innerHeight,
          innerWidth: window.innerWidth,
          visualViewportHeight,
          visualViewportWidth,
          visualViewportOffsetTop,
          visualViewportOffsetLeft,
          safeTop,
          safeBottom,
          standalone: getIsStandalone(),
          modalRoots,
          overlayOpen,
          topSample,
          bottomSample,
          wizardNavTop,
          wizardNavBottom,
          wizardNavNearBottom,
        });
      });
    };

    const observer = new MutationObserver(updateMeasurements);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });

    updateMeasurements();
    window.addEventListener('resize', updateMeasurements);
    window.addEventListener('scroll', updateMeasurements, { passive: true });
    window.addEventListener('orientationchange', updateMeasurements);
    window.visualViewport?.addEventListener('resize', updateMeasurements);
    window.visualViewport?.addEventListener('scroll', updateMeasurements);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', updateMeasurements);
      window.removeEventListener('scroll', updateMeasurements);
      window.removeEventListener('orientationchange', updateMeasurements);
      window.visualViewport?.removeEventListener('resize', updateMeasurements);
      window.visualViewport?.removeEventListener('scroll', updateMeasurements);
      root.classList.remove('vel-ios-browser-lab');
      root.classList.remove('vel-ios-lab-overlay-open');
      root.removeAttribute('data-ios-lab-overlay-mode');
      root.style.removeProperty('--ios-lab-visible-height');
      root.style.removeProperty('--ios-lab-visible-width');
      root.style.removeProperty('--ios-lab-offset-top');
      root.style.removeProperty('--ios-lab-scroll-y');
      root.style.removeProperty('--ios-lab-wizard-top');
      root.style.removeProperty('--ios-lab-wizard-bottom');
    };
  }, [isActive]);

  useEffect(() => {
    if (!isActive) return;
    document.documentElement.setAttribute('data-ios-lab-overlay-mode', mode);
  }, [isActive, mode]);

  useEffect(() => {
    if (!isActive || mode !== 'page-flow') return undefined;

    let frame = 0;
    let correcting = false;

    const getMaxUsefulScroll = () => Math.max(
      PAGE_FLOW_TOP_OFFSET,
      document.documentElement.scrollHeight - window.innerHeight - PAGE_FLOW_BOTTOM_OFFSET
    );

    const clampPageFlowScroll = () => {
      if (correcting) return;
      if (frame) window.cancelAnimationFrame(frame);

      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const currentY = window.scrollY || window.pageYOffset || 0;
        const minY = PAGE_FLOW_TOP_OFFSET;
        const maxY = getMaxUsefulScroll();
        const nextY = Math.min(Math.max(currentY, minY), maxY);

        if (Math.abs(nextY - currentY) > 1) {
          correcting = true;
          window.scrollTo({ top: nextY, left: 0, behavior: 'instant' });
          window.requestAnimationFrame(() => {
            correcting = false;
          });
        }
      });
    };

    window.scrollTo({ top: PAGE_FLOW_TOP_OFFSET, left: 0, behavior: 'instant' });
    window.addEventListener('scroll', clampPageFlowScroll, { passive: true });
    window.addEventListener('resize', clampPageFlowScroll);
    window.visualViewport?.addEventListener('resize', clampPageFlowScroll);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', clampPageFlowScroll);
      window.removeEventListener('resize', clampPageFlowScroll);
      window.visualViewport?.removeEventListener('resize', clampPageFlowScroll);
    };
  }, [isActive, mode]);

  useEffect(() => {
    if (!isActive || mode === 'normal') return undefined;

    const blockOverlayScroll = (event: TouchEvent | WheelEvent) => {
      const hasModalRoot = document.querySelector('.app-modal-root');
      if (!hasModalRoot) return;
      if (canScrollInsideOverlay(event.target)) return;
      event.preventDefault();
    };

    document.addEventListener('touchmove', blockOverlayScroll, { passive: false, capture: true });
    document.addEventListener('wheel', blockOverlayScroll, { passive: false, capture: true });

    return () => {
      document.removeEventListener('touchmove', blockOverlayScroll, { capture: true } as AddEventListenerOptions);
      document.removeEventListener('wheel', blockOverlayScroll, { capture: true } as AddEventListenerOptions);
    };
  }, [isActive, mode]);

  useEffect(() => {
    if (!isActive || mode !== 'flow-modal') return;

    if (measurements.overlayOpen) {
      if (restoreScrollYRef.current === null) {
        restoreScrollYRef.current = window.scrollY || window.pageYOffset || 0;
      }

      window.requestAnimationFrame(() => {
        const modalRoot = document.querySelector('.app-modal-root') as HTMLElement | null;
        modalRoot?.scrollIntoView({ block: 'start', inline: 'nearest' });
        window.requestAnimationFrame(() => {
          window.scrollBy({ top: 96, left: 0, behavior: 'instant' });
        });
      });
      return;
    }

    if (restoreScrollYRef.current !== null) {
      const restoreY = restoreScrollYRef.current;
      restoreScrollYRef.current = null;
      window.requestAnimationFrame(() => window.scrollTo({ top: restoreY, left: 0, behavior: 'instant' }));
    }
  }, [isActive, measurements.overlayOpen, mode]);

  return { isActive, mode, setMode, measurements };
}
