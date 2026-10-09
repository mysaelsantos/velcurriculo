import React, { createContext, useContext, useLayoutEffect, type CSSProperties, type RefObject } from 'react';
import { useVoiceDictation, type VoiceDictation } from '../../hooks/useVoiceDictation';
import { useVoiceConversation } from '../../hooks/useVoiceConversation';

/**
 * Botão de microfone da Vel: toque para ditar, toque de novo para parar.
 *
 * Fica num componente próprio de propósito: o nível do microfone muda ~11 vezes por segundo e, se o
 * estado vivesse no `VelApp`, a tela inteira (conversa, currículo, painel) renderizaria a cada
 * mudança. Aqui só o botão renderiza.
 */
const BLUE = '#0056d6';
/** Evita que o ditado de um formulário capture a mesma fala que a conversa. */
export const VoiceConversationActive = createContext(false);

type Props = {
  value: string;
  onChange(value: string): void;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  maxLength?: number;
  size?: number;
  style?: CSSProperties;
  /** Texto do aria-label, ex.: "Ditar mensagem". */
  label?: string;
  /** Avisa só quando a sessão começa/termina, sem propagar atualizações do nível do microfone. */
  onActiveChange?(active: boolean): void;
  /** Só fica ligado enquanto o microfone está ouvindo. */
  onListeningChange?(listening: boolean): void;
  /** Atualiza o medidor no pai sem redesenhar o painel a cada mudança de volume. */
  levelRef?: { current: number };
  /** No chat, cada fala concluída segue para a fila de ações. Nos formulários continua ditado. */
  onUtterance?(text: string): Promise<boolean | void>;
  responseBusy?: boolean;
  enabled?: boolean;
  expanded?: boolean;
  contextKey?: number;
};

export const MicIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
    <path d="M19 11v1a7 7 0 0 1-14 0v-1" />
    <path d="M12 19v3" />
  </svg>
);

/** As barras acompanham o volume captado; no silêncio, ficam pequenas e estáveis. */
export const VoiceWave = ({ level }: { level: number }) => (
  <span aria-hidden="true" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2.5, width: 24, height: 24, color: '#8a94a6' }}>
    {[0.35, 0.7, 1, 0.7, 0.35].map((weight, i) => (
      <span key={i} className="vel-voice-wave-bar" style={{ height: 4.8 + Math.min(1, Math.max(0, level)) * 19.2 * weight }} />
    ))}
  </span>
);

export const Spinner = ({ color, active }: { color: string; active: boolean }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" strokeOpacity=".2" />
    <path className="vel-voice-spinner" style={{ transformOrigin: '12px 12px', animation: active ? 'vspin .8s linear infinite' : 'none' }} d="M21 12a9 9 0 0 0-9-9" />
  </svg>
);

export default function VoiceInput(props: Props) {
  return props.onUtterance ? <ConversationInput {...props} onUtterance={props.onUtterance} /> : <DictationInput {...props} />;
}

function DictationInput(props: Props) {
  const voice = useVoiceDictation(props);
  const conversationActive = useContext(VoiceConversationActive);
  useLayoutEffect(() => {
    if (conversationActive && (voice.state === 'preparing' || voice.state === 'listening')) voice.toggle();
  }, [conversationActive, voice.state, voice.toggle]);
  return conversationActive ? null : <VoiceControl {...props} voice={voice} />;
}

function ConversationInput(props: Props & { onUtterance(text: string): Promise<boolean | void> }) {
  const voice = useVoiceConversation({ busy: !!props.responseBusy, enabled: props.enabled !== false, contextKey: props.contextKey, onUtterance: props.onUtterance });
  return <VoiceControl {...props} voice={voice} status={voice.status} />;
}

function VoiceControl({ voice, status, expanded, onUtterance, size = 40, style, label = 'Ditar por voz', onActiveChange, onListeningChange, levelRef }: Props & { voice: VoiceDictation; status?: string }) {
  const active = voice.state === 'preparing' || voice.state === 'listening' || voice.state === 'working';
  useLayoutEffect(() => { onActiveChange?.(active); }, [active, onActiveChange]);
  useLayoutEffect(() => () => { onActiveChange?.(false); }, [onActiveChange]);
  useLayoutEffect(() => { onListeningChange?.(voice.state === 'listening'); }, [voice.state, onListeningChange]);
  useLayoutEffect(() => () => { onListeningChange?.(false); }, [onListeningChange]);
  useLayoutEffect(() => { if (levelRef) levelRef.current = voice.state === 'listening' ? voice.level : 0; }, [levelRef, voice.level, voice.state]);
  useLayoutEffect(() => () => { if (levelRef) levelRef.current = 0; }, [levelRef]);

  if (!voice.supported) return null;

  const listening = voice.state === 'listening';
  const busy = voice.state === 'preparing' || voice.state === 'working';
  const title = voice.state === 'preparing'
    ? (voice.progress !== null ? `Baixando a voz local… ${voice.progress}%` : 'Preparando o microfone…')
    : listening ? onUtterance ? 'Encerrar conversa por voz' : 'Toque para parar de ditar' : voice.state === 'working' ? 'Finalizando o texto…' : label;

  return (
    <>
      <button
        type="button"
        aria-label={active ? onUtterance ? 'Encerrar conversa por voz' : 'Parar ditado' : label}
        aria-pressed={active}
        title={title}
        onPointerDown={event => event.preventDefault()}
        onClick={voice.toggle}
        className={listening ? 'vel-press' : 'vel-press vel-hover-gray'}
        style={{
          position: 'relative', width: size, height: size, flex: 'none', border: 'none', borderRadius: '50%', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: expanded && active ? '#fff' : 'transparent', color: '#0f1729', boxShadow: expanded && active ? '0 2px 12px rgba(15,23,41,.10)' : 'none',
          transition: 'background .2s', ...style,
        }}
      >
        <span aria-hidden="true" style={{ position: 'relative', width: 24, height: 24 }}>
          <span className="vel-voice-icon" data-active={!busy && !listening}><MicIcon /></span>
          <span className="vel-voice-icon" data-active={listening}><VoiceWave level={voice.level} /></span>
          <span className="vel-voice-icon" data-active={busy}><Spinner color={voice.state === 'preparing' ? BLUE : '#8a94a6'} active={busy} /></span>
        </span>
        {voice.state === 'preparing' && voice.progress !== null && (
          <span aria-hidden="true" style={{ position: 'absolute', bottom: 1, fontSize: 9, fontWeight: 600, color: BLUE }}>{voice.progress}%</span>
        )}
      </button>
      <span role="status" aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
        {voice.notice ?? status ?? (listening ? 'Ouvindo' : '')}
      </span>
    </>
  );
}
