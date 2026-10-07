import React, { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useVoiceDictation } from '../../hooks/useVoiceDictation';

/**
 * Botão de microfone da Vel: toque para ditar, toque de novo para parar.
 *
 * Fica num componente próprio de propósito: o nível do microfone muda ~11 vezes por segundo e, se o
 * estado vivesse no `VelApp`, a tela inteira (conversa, currículo, painel) renderizaria a cada
 * mudança. Aqui só o botão renderiza.
 */
const BLUE = '#0056d6';
const RED = '#e5484d';

type Props = {
  value: string;
  onChange(value: string): void;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  maxLength?: number;
  size?: number;
  style?: CSSProperties;
  /** Texto do aria-label, ex.: "Ditar mensagem". */
  label?: string;
};

const MicIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
    <path d="M19 11v1a7 7 0 0 1-14 0v-1" />
    <path d="M12 19v3" />
  </svg>
);

const Spinner = ({ color }: { color: string }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" strokeOpacity=".2" />
    <path d="M21 12a9 9 0 0 0-9-9">
      <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur=".8s" repeatCount="indefinite" />
    </path>
  </svg>
);

export default function VoiceInput({ value, onChange, textareaRef, maxLength, size = 40, style, label = 'Ditar por voz' }: Props) {
  const voice = useVoiceDictation({ value, onChange, textareaRef, maxLength });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [bubble, setBubble] = useState<{ text: string; top: number } | null>(null);

  // Aviso/erro: balão fora do painel (que tem overflow oculto), some sozinho.
  useEffect(() => {
    if (!voice.notice) { setBubble(null); return; }
    const rect = buttonRef.current?.getBoundingClientRect();
    setBubble({ text: voice.notice, top: Math.max(8, (rect?.top ?? 120) - 64) });
    const timer = window.setTimeout(() => { setBubble(null); voice.clearNotice(); }, 5200);
    return () => window.clearTimeout(timer);
  }, [voice.notice]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!voice.supported) return null;

  const listening = voice.state === 'listening';
  const busy = voice.state === 'preparing' || voice.state === 'working';
  const title = voice.state === 'preparing'
    ? (voice.progress !== null ? `Baixando a voz local… ${voice.progress}%` : 'Preparando o microfone…')
    : listening ? 'Toque para parar de ditar' : voice.state === 'working' ? 'Finalizando o texto…' : label;
  const ring = listening ? Math.round(2 + voice.level * 9) : 0;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={listening ? 'Parar ditado' : label}
        aria-pressed={listening}
        title={title}
        onClick={voice.toggle}
        className="vel-press vel-hover-gray"
        style={{
          position: 'relative', width: size, height: size, flex: 'none', border: 'none', borderRadius: '50%', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: listening ? '#fdecec' : 'transparent', color: listening ? RED : '#0f1729',
          boxShadow: listening ? `0 0 0 ${ring}px rgba(229,72,77,.22)` : 'none',
          transition: 'background .2s, box-shadow .12s ease-out', ...style,
        }}
      >
        {busy ? <Spinner color={voice.state === 'preparing' ? BLUE : '#8a94a6'} /> : listening ? (
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="2.5" fill="currentColor" /></svg>
        ) : <MicIcon />}
        {voice.state === 'preparing' && voice.progress !== null && (
          <span aria-hidden="true" style={{ position: 'absolute', bottom: 1, fontSize: 9, fontWeight: 600, color: BLUE }}>{voice.progress}%</span>
        )}
      </button>
      <span role="status" aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
        {listening ? 'Ouvindo' : ''}
      </span>
      {bubble && createPortal(
        <div role="alert" style={{ position: 'fixed', left: 12, right: 12, top: bubble.top, zIndex: 10000, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}>
          <div style={{ maxWidth: 420, background: '#0f1729', color: '#fff', borderRadius: 14, padding: '10px 14px', fontSize: 13, lineHeight: 1.4, boxShadow: '0 10px 30px rgba(15,23,41,.25)' }}>{bubble.text}</div>
        </div>,
        document.body,
      )}
    </>
  );
}
