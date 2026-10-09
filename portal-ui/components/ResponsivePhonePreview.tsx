import React, { useEffect, useRef, useState } from 'react';

const PHONE_FRAME_WIDTH = 414;
const PHONE_FRAME_HEIGHT = 896;
const PHONE_VIEWPORT_WIDTH = 430;
const PHONE_VIEWPORT_HEIGHT = 950;
const PHONE_VIEWPORT_SCALE = 0.925;
const PREVIEW_MARGIN = 16;

export const RESPONSIVE_PHONE_IFRAME_STYLE: React.CSSProperties = {
  width: PHONE_VIEWPORT_WIDTH,
  height: PHONE_VIEWPORT_HEIGHT,
  transform: `scale(${PHONE_VIEWPORT_SCALE})`,
  transformOrigin: 'top left',
};

export function ResponsivePhonePreview({
  children,
  frameClassName = '',
}: {
  children: React.ReactNode;
  frameClassName?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const updateScale = () => {
      const host = hostRef.current;
      if (!host) return;

      const rect = host.getBoundingClientRect();
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      const availableWidth = Math.max(0, rect.width - PREVIEW_MARGIN);
      const availableHeight = Math.max(0, viewportHeight - rect.top - PREVIEW_MARGIN);
      const nextScale = Math.min(
        1,
        availableWidth / PHONE_FRAME_WIDTH,
        availableHeight / PHONE_FRAME_HEIGHT,
      );

      setScale(Number(Math.max(0.35, nextScale).toFixed(3)));
    };

    updateScale();

    const resizeObserver = new ResizeObserver(updateScale);
    if (hostRef.current) resizeObserver.observe(hostRef.current);

    window.addEventListener('resize', updateScale);
    window.addEventListener('scroll', updateScale, { passive: true });
    window.visualViewport?.addEventListener('resize', updateScale);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', updateScale);
      window.removeEventListener('scroll', updateScale);
      window.visualViewport?.removeEventListener('resize', updateScale);
    };
  }, []);

  return (
    <aside ref={hostRef} className="hidden xl:flex xl:w-[450px] 2xl:w-[470px] shrink-0 items-start justify-center">
      <div className="sticky top-4 flex w-full justify-center">
        <div
          className="shrink-0"
          style={{
            width: PHONE_FRAME_WIDTH * scale,
            height: PHONE_FRAME_HEIGHT * scale,
          }}
        >
          <div
            className={`relative overflow-hidden rounded-[2.35rem] border-[8px] border-neutral-900 bg-background shadow-2xl ring-1 ring-white/10 ${frameClassName}`}
            style={{
              width: PHONE_FRAME_WIDTH,
              height: PHONE_FRAME_HEIGHT,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          >
            {children}
          </div>
        </div>
      </div>
    </aside>
  );
}
