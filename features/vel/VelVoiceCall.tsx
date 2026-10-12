import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { useVoiceConversation } from '../../hooks/useVoiceConversation';
import { MicIcon, Spinner } from './VoiceInput';
import VelVoiceBackdrop from './VelVoiceBackdrop';
import { publishVoiceTestStatus, releaseVoiceTestStatus } from '../../services/voice/diagnostics';
import { VOICE_PREFERENCE_EVENT } from '../../services/voice/voiceMode';
import { isNotebookVoiceServer } from '../../services/voice/serverLabel';

type Props = {
  value: string;
  onSend(): void;
  onUtterance(text: string): Promise<boolean | void>;
  busy: boolean;
  dictationActive: boolean;
  enabled: boolean;
  contextKey: number;
  expanded: boolean;
  levelRef: { current: number };
  onActiveChange(active: boolean): void;
};

const CallIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
  <path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" />
</svg>;
const SendIcon = () => <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  <path d="M12 19V5M5 12l7-7 7 7" />
</svg>;

/** Um botão que muda de enviar para chamada, e controles próprios para a sessão contínua. */
export default function VelVoiceCall({ value, onSend, onUtterance, busy, dictationActive, enabled, contextKey, expanded, levelRef, onActiveChange }: Props) {
  const voice = useVoiceConversation({ busy, enabled, contextKey, onUtterance });
  const active = voice.state === 'preparing' || voice.state === 'listening';
  const hasText = !!value.trim();
  const preparing = voice.state === 'preparing';
  const processing = active && (preparing || busy || voice.transcribing || voice.processing);
  const [loadingRunning, setLoadingRunning] = useState(false);
  const loadingGradient = `vel-loading-${useId().replace(/:/g, '')}`;
  useLayoutEffect(() => {
    if (!active) { setLoadingRunning(false); return; }
    if (processing) { setLoadingRunning(true); return; }
    // Keep the stroke moving through the 650ms opacity transition, then stop
    // the invisible animation. A new request cancels this pending stop.
    const timer = setTimeout(() => setLoadingRunning(false), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700);
    return () => clearTimeout(timer);
  }, [active, processing]);
  const diagnosticsOwner = useRef(Symbol('voice-call'));
  useLayoutEffect(() => {
    publishVoiceTestStatus(diagnosticsOwner.current, {
      state: voice.state, mode: voice.mode, progress: voice.progress, notice: voice.notice,
    });
  }, [voice.state, voice.mode, voice.progress, voice.notice]);
  useLayoutEffect(() => {
    const owner = diagnosticsOwner.current;
    return () => releaseVoiceTestStatus(owner);
  }, []);
  useLayoutEffect(() => {
    window.addEventListener(VOICE_PREFERENCE_EVENT, voice.clearNotice);
    return () => window.removeEventListener(VOICE_PREFERENCE_EVENT, voice.clearNotice);
  }, [voice.clearNotice]);
  useLayoutEffect(() => { onActiveChange(active); }, [active, onActiveChange]);
  useLayoutEffect(() => () => { onActiveChange(false); }, [onActiveChange]);
  useLayoutEffect(() => { levelRef.current = voice.state === 'listening' && !voice.muted ? voice.level : 0; }, [voice.state, voice.level, voice.muted, levelRef]);
  useLayoutEffect(() => () => { levelRef.current = 0; }, [levelRef]);

  const startCall = () => {
    if (dictationActive || hasText || !enabled) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    voice.toggle();
  };
  return <div className="vel-voice-call" data-active={active} data-expanded={expanded}>
    <div className="vel-call-launch" aria-hidden={active || expanded || undefined} {...(active || expanded ? { inert: '' } : {})}>
      <button type="button" aria-label={hasText ? 'Enviar' : 'Iniciar conversa por voz'} title={hasText ? 'Enviar mensagem' : 'Iniciar conversa por voz'}
        disabled={hasText ? busy : !voice.supported || !enabled || dictationActive}
        onPointerDown={event => event.preventDefault()} onClick={hasText ? onSend : startCall}
        className="vel-call-action vel-press" data-send={hasText}>
        <span className="vel-call-action-icons" aria-hidden="true">
          <span className="vel-voice-icon" data-active={!hasText}><CallIcon /></span>
          <span className="vel-voice-icon" data-active={hasText}><SendIcon /></span>
        </span>
      </button>
    </div>
    <div className="vel-call-controls" aria-hidden={!active || undefined} {...(!active ? { inert: '' } : {})}>
      <div className="vel-call-light"><VelVoiceBackdrop levelRef={levelRef} active={active} processing={active && (busy || voice.transcribing)} call /></div>
      <div className="vel-call-pill vel-glass-pill" data-processing={processing} data-loading-running={loadingRunning} role="group" aria-label="Controles da conversa por voz">
      <svg className="vel-call-loading-ring" viewBox="0 0 88 44" fill="none" aria-hidden="true">
        <defs><linearGradient id={loadingGradient} x1="0" y1="0" x2="88" y2="44" gradientUnits="userSpaceOnUse"><stop stopColor="#60a5fa" stopOpacity=".15" /><stop offset=".5" stopColor="#3b82f6" stopOpacity=".8" /><stop offset="1" stopColor="#60a5fa" stopOpacity=".15" /></linearGradient></defs>
        <rect x="1" y="1" width="86" height="42" rx="21" pathLength="100" stroke={`url(#${loadingGradient})`} />
      </svg>
      <button type="button" className="vel-call-control vel-press" aria-label={voice.muted ? 'Ativar microfone da chamada' : 'Silenciar microfone da chamada'}
        aria-pressed={voice.muted} title={voice.muted ? 'Ativar microfone' : 'Silenciar microfone'} onClick={voice.toggleMuted} disabled={preparing}>
        <span className="vel-call-action-icons" aria-hidden="true">
          <span className="vel-voice-icon" data-active={preparing}><Spinner color="#0056d6" active={preparing} /></span>
          <span className="vel-voice-icon" data-active={!preparing}><MicIcon /></span>
          <svg className="vel-call-mute-slash" data-active={voice.muted} width="24" height="24" viewBox="0 0 24 24"><path d="M3 3l18 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </span>
      </button>
      <button type="button" className="vel-call-control vel-call-end vel-press" aria-label="Encerrar conversa por voz" title="Encerrar conversa por voz" onClick={voice.stop}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
      </div>
    </div>
    <span className={isNotebookVoiceServer() && (active || voice.notice) ? 'vel-call-test-status' : 'vel-call-status-sr'} role="status" aria-live="polite">{voice.notice ?? voice.status}</span>
  </div>;
}
