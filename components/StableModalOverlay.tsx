import React, { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const TOP_OVERSCAN = 180;
const BOTTOM_OVERSCAN = 280;

const getOverlayFrame = (): React.CSSProperties => {
  if (typeof window === 'undefined') return {};

  const viewport = window.visualViewport;
  const scrollY = window.scrollY || window.pageYOffset || 0;
  const scrollX = window.scrollX || window.pageXOffset || 0;
  const top = scrollY + (viewport?.offsetTop ?? 0) - TOP_OVERSCAN;
  const left = scrollX + (viewport?.offsetLeft ?? 0);
  const width = viewport?.width ?? window.innerWidth;
  const height = viewport?.height ?? window.innerHeight;

  return {
    top,
    left,
    width,
    minHeight: height + TOP_OVERSCAN + BOTTOM_OVERSCAN,
    '--nav-modal-overscan-top': `${TOP_OVERSCAN}px`,
    '--nav-modal-overscan-bottom': `${BOTTOM_OVERSCAN}px`,
  } as React.CSSProperties;
};

interface StableModalOverlayProps {
  enabled: boolean;
  className?: string;
  children: React.ReactNode;
}

export const StableModalOverlay: React.FC<StableModalOverlayProps> = ({ enabled, className = '', children }) => {
  const [frame, setFrame] = useState<React.CSSProperties>(() => getOverlayFrame());

  // Frame position tracking
  useLayoutEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;

    const updateFrame = () => setFrame(getOverlayFrame());

    window.addEventListener('scroll', updateFrame, { passive: true });
    window.addEventListener('resize', updateFrame);
    window.visualViewport?.addEventListener('resize', updateFrame);
    window.visualViewport?.addEventListener('scroll', updateFrame);

    return () => {
      window.removeEventListener('scroll', updateFrame);
      window.removeEventListener('resize', updateFrame);
      window.visualViewport?.removeEventListener('resize', updateFrame);
      window.visualViewport?.removeEventListener('scroll', updateFrame);
    };
  }, [enabled]);

  const overlay = (
    <div
      className={`${enabled ? 'nav-experiment-modal-root nav-experiment-modal-flow-root' : 'app-vv-fixed app-modal-root'} ${className}`}
      style={enabled ? frame : undefined}
    >
      {children}
    </div>
  );

  if (!enabled || typeof document === 'undefined') return overlay;

  return createPortal(overlay, document.body);
};
