import React, { useLayoutEffect, useRef, useState } from 'react';

export type VelView = 'cv' | 'chat' | 'jobs';
type Props = {
  view: VelView;
  count: number;
  unread: boolean;
  onSelect: (view: VelView) => void;
};
type Bounds = { x: number; y: number; width: number; height: number };

/** Measure the actual option, including its counter, rather than assuming equal halves. */
export default function VelViewToggle({ view, count, unread, onSelect }: Props) {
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
  }, [view, count]);

  return <div ref={container} className="vel-view-switch vel-glass-pill" role="group" aria-label="Visualização do currículo">
    {bounds && <div
      className="vel-view-selection" aria-hidden="true"
      style={{ width: bounds.width, height: bounds.height, transform: `translate(${bounds.x}px, ${bounds.y}px)` }}
    />}
    <button ref={cv} type="button" aria-pressed={view === 'cv'} onClick={() => onSelect('cv')}>Currículo</button>
    <button ref={chat} className="vel-view-chat" type="button" aria-pressed={view === 'chat'} onClick={() => onSelect('chat')}>
      <span>Conversa</span>
      <span className="vel-message-count" data-unread={unread}>{count}</span>
    </button>
    <button ref={jobs} type="button" aria-pressed={view === 'jobs'} onClick={() => onSelect('jobs')}>Vagas</button>
  </div>;
}
