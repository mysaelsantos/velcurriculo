import React, { useLayoutEffect, useRef, useState } from 'react';

export type VelView = 'cv' | 'chat' | 'jobs';
type Props = {
  view: VelView;
  onSelect: (view: VelView) => void;
};
type Bounds = { x: number; y: number; width: number; height: number };

/** The selection follows the measured label, including font-size changes. */
export default function VelViewToggle({ view, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLButtonElement>(null);
  const chat = useRef<HTMLButtonElement>(null);
  const jobs = useRef<HTMLButtonElement>(null);
  const [bounds, setBounds] = useState<Bounds | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const option = view === 'cv' ? cv.current : view === 'chat' ? chat.current : jobs.current;
      if (!option) return;
      // Layout coordinates remain correct during the header's entrance animation.
      const next = { x: option.offsetLeft, y: option.offsetTop, width: option.offsetWidth, height: option.offsetHeight };
      setBounds(previous => previous && Object.keys(next).every(key => previous[key as keyof Bounds] === next[key as keyof Bounds]) ? previous : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of [container.current, cv.current, chat.current, jobs.current]) if (element) observer.observe(element);
    return () => observer.disconnect();
  }, [view]);

  return <div ref={container} className="vel-view-switch vel-glass-pill" role="group" aria-label="Visualização do currículo">
    {bounds && <div
      className="vel-view-selection" aria-hidden="true"
      style={{ width: `var(--vel-toggle-width, ${bounds.width}px)`, height: `var(--vel-toggle-height, ${bounds.height}px)`, transform: `translate(var(--vel-toggle-x, ${bounds.x}px), var(--vel-toggle-y, ${bounds.y}px))` }}
    />}
    <button ref={cv} type="button" aria-pressed={view === 'cv'} onClick={() => onSelect('cv')}>Currículo</button>
    <button ref={chat} type="button" aria-pressed={view === 'chat'} onClick={() => onSelect('chat')}>Conversa</button>
    <button ref={jobs} type="button" aria-pressed={view === 'jobs'} onClick={() => onSelect('jobs')}>Vagas</button>
  </div>;
}
