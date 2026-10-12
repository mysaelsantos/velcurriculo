import React, { useLayoutEffect, useRef, useState } from 'react';
import GradualBlur from './GradualBlur';
import type { ChatAction } from './velModel';

type Toast = { typing?: boolean; text?: string; action?: ChatAction } | null;
type Props = { toast: Toast; active: boolean; onOpen(): void; onAction(action: ChatAction): void };

/** Keep the last notice only for its exit animation; exiting controls are inert. */
export default function VelActionToast({ toast, active, onOpen, onAction }: Props) {
  const [displayed, setDisplayed] = useState<Toast>(null);
  const [visible, setVisible] = useState(false);
  const [multiline, setMultiline] = useState(false);
  const messageRef = useRef<HTMLButtonElement>(null);
  const showing = active && !!toast;

  useLayoutEffect(() => {
    let first = 0, second = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (showing) {
      setDisplayed(toast);
      first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setVisible(true)); });
    } else {
      setVisible(false);
      timer = setTimeout(() => setDisplayed(null), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 280);
    }
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); clearTimeout(timer); };
  }, [showing, toast]);

  useLayoutEffect(() => {
    const message = messageRef.current;
    if (!message) return;
    const measure = () => {
      const lineHeight = parseFloat(getComputedStyle(message).lineHeight);
      setMultiline(Number.isFinite(lineHeight) && message.clientHeight > lineHeight * 1.5);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(message);
    return () => observer.disconnect();
  }, [displayed]);

  if (!displayed) return null;
  return <div className="vel-action-toast-position" data-visible={visible} aria-hidden={!showing || undefined} {...(!showing ? { inert: '' } : {})}>
    <div className="vel-action-toast-wrap">
      <div className="vel-action-toast-blur" aria-hidden="true">
        <GradualBlur target="parent" position="bottom" height="6rem" strength={2} divCount={5} curve="bezier" exponential={true} opacity={1} style={{ top: 0, bottom: 'auto' }} />
      </div>
      <div className="vel-action-toast-blur-fill" aria-hidden="true" />
      <div className="vel-action-toast" data-multiline={multiline}>
        <button ref={messageRef} type="button" className="vel-action-toast-message" aria-label="Abrir conversa" onClick={() => { if (showing) onOpen(); }}>
          {displayed.typing && <span className="vel-action-toast-dots" aria-label="Respondendo">{[0, 1, 2].map(i => <span key={i} style={{ animationDelay: `${i * .15}s` }} />)}</span>}
          {displayed.text && <span>{displayed.text}</span>}
        </button>
        {displayed.action && <button type="button" className="vel-action-toast-action vel-hover-blue" onClick={() => { if (showing && displayed.action) onAction(displayed.action); }}>{displayed.action.label}</button>}
      </div>
    </div>
  </div>;
}
