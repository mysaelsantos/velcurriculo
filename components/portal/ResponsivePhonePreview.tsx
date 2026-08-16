import React, { useEffect, useRef, useState } from 'react';

const PHONE_FRAME_WIDTH = 414;
const PHONE_FRAME_HEIGHT = 896;
const PREVIEW_MARGIN = 16;

export const RESPONSIVE_PHONE_IFRAME_STYLE: React.CSSProperties = {
  width: 430,
  height: 950,
  transform: 'scale(0.925)',
  transformOrigin: 'top left',
};

export function ResponsivePhonePreview({
  children,
}: {
  children: React.ReactNode;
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
      const nextScale = Math.min(1, availableWidth / PHONE_FRAME_WIDTH, availableHeight / PHONE_FRAME_HEIGHT);
      setScale(Number(Math.max(0.35, nextScale).toFixed(3)));
    };

    updateScale();
    const resizeObserver = new ResizeObserver(updateScale);
    if (hostRef.current) resizeObserver.observe(hostRef.current);
    window.addEventListener('resize', updateScale);
    window.visualViewport?.addEventListener('resize', updateScale);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', updateScale);
      window.visualViewport?.removeEventListener('resize', updateScale);
    };
  }, []);

  return (
    <aside ref={hostRef} className="hidden xl:flex xl:w-[450px] shrink-0 items-start justify-center">
      <div className="sticky top-4 flex w-full justify-center">
        <div
          className="shrink-0"
          style={{ width: PHONE_FRAME_WIDTH * scale, height: PHONE_FRAME_HEIGHT * scale }}
        >
          <div
            className="relative overflow-hidden rounded-[2.35rem] border-[8px] border-neutral-950 bg-slate-950 shadow-2xl ring-1 ring-white/10"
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
