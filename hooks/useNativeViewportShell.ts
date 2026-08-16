import { useEffect } from 'react';

const px = (value: number) => `${Math.max(0, Math.round(value))}px`;

export function useNativeViewportShell() {
  useEffect(() => {
    const root = document.documentElement;
    const userAgent = navigator.userAgent || '';
    const isIOS = /iphone|ipad|ipod/i.test(userAgent);
    const isAndroid = /android/i.test(userAgent);
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true;

    root.classList.toggle('app-platform-ios', isIOS);
    root.classList.toggle('app-platform-android', isAndroid);
    root.classList.toggle('app-platform-standalone', isStandalone);
    root.classList.toggle('app-platform-browser', !isStandalone);

    let frame = 0;
    const updateViewportVars = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const visualViewport = window.visualViewport;
        const top = visualViewport?.offsetTop ?? 0;
        const left = visualViewport?.offsetLeft ?? 0;
        const width = visualViewport?.width ?? window.innerWidth;
        const height = visualViewport?.height ?? window.innerHeight;
        const bottom = Math.max(0, window.innerHeight - top - height);

        root.style.setProperty('--app-vv-top', px(top));
        root.style.setProperty('--app-vv-left', px(left));
        root.style.setProperty('--app-vv-width', px(width));
        root.style.setProperty('--app-vv-height', px(height));
        root.style.setProperty('--app-vv-bottom', px(bottom));
        root.style.setProperty('--app-viewport-width', px(window.innerWidth));
        root.style.setProperty('--app-viewport-inner-height', px(window.innerHeight));
      });
    };

    updateViewportVars();
    window.addEventListener('resize', updateViewportVars);
    window.addEventListener('orientationchange', updateViewportVars);
    window.visualViewport?.addEventListener('resize', updateViewportVars);
    window.visualViewport?.addEventListener('scroll', updateViewportVars);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', updateViewportVars);
      window.removeEventListener('orientationchange', updateViewportVars);
      window.visualViewport?.removeEventListener('resize', updateViewportVars);
      window.visualViewport?.removeEventListener('scroll', updateViewportVars);
      root.classList.remove('app-platform-ios', 'app-platform-android', 'app-platform-standalone', 'app-platform-browser');
    };
  }, []);
}
