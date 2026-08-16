import React, { useEffect, useRef, useState } from 'react';

interface MeasuredChartFrameProps {
  height: number;
  className?: string;
  children: (size: { width: number; height: number }) => React.ReactNode;
}

export const MeasuredChartFrame: React.FC<MeasuredChartFrameProps> = ({ height, className = '', children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      if (!ref.current) return;
      setWidth(Math.max(0, Math.floor(ref.current.getBoundingClientRect().width)));
    };
    const scheduleUpdate = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };

    scheduleUpdate();
    const observer = new ResizeObserver(scheduleUpdate);
    if (ref.current) observer.observe(ref.current);
    window.addEventListener('resize', scheduleUpdate);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, []);

  return (
    <div ref={ref} className={`min-w-[1px] ${className || 'w-full'}`} style={{ height }}>
      {width > 0 ? children({ width, height }) : null}
    </div>
  );
};
