import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { captureSupported } from '../services/voice/capture';
import { DictationSession } from '../services/voice/dictationSession';
import { readVoicePreference, resolveMode, VOICE_PREFERENCE_EVENT } from '../services/voice/voiceMode';
import type { DictationMode, DictationState } from '../services/voice/types';
import type { VoiceDictation } from './useVoiceDictation';

type Params = {
  busy: boolean;
  enabled: boolean;
  contextKey?: number;
  onUtterance(text: string): Promise<boolean | void>;
};

/** Captura independente do composer: limpar/enviar texto não fecha a conversa. */
export function useVoiceConversation({ busy, enabled, contextKey, onUtterance }: Params): VoiceDictation & { status: string; transcribing: boolean; processing: boolean; muted: boolean; toggleMuted(): void; stop(): void } {
  const [supported] = useState(captureSupported);
  const [state, setState] = useState<DictationState>('idle');
  const [mode, setMode] = useState<DictationMode>('server');
  const [progress, setProgress] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  const [pending, setPending] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const generation = useRef(0);
  const session = useRef<DictationSession | null>(null);
  const queue = useRef<string[]>([]);
  const running = useRef(false);
  const retryBlocked = useRef(false);
  const stateRef = useRef<DictationState>('idle');
  const levelAt = useRef(0);
  const params = useRef({ busy, enabled, onUtterance });
  useLayoutEffect(() => { params.current = { busy, enabled, onUtterance }; });

  const stop = useCallback(() => {
    generation.current++;
    session.current?.cancel();
    session.current = null;
    queue.current = [];
    retryBlocked.current = false;
    stateRef.current = 'idle';
    setState('idle'); setPending(0); setLevel(0); setProgress(null);
    setTranscribing(false);
    mutedRef.current = false; setMuted(false);
  }, []);

  const begin = useCallback(async () => {
    if (!params.current.enabled) return;
    const token = ++generation.current;
    const current = () => generation.current === token;
    stateRef.current = 'preparing'; setState('preparing'); setNotice(null);
    const resolved = await resolveMode(readVoicePreference());
    if (!current()) return;
    setMode(resolved.mode);
    if (resolved.notice) setNotice(resolved.notice);
    if (resolved.unavailable) { stateRef.current = 'error'; setState('error'); return; }
    const next = new DictationSession({
      mode: resolved.mode, localProfile: resolved.localProfile,
      allowServerFallback: resolved.allowServerFallback,
      partials: resolved.localProfile?.precision === 'fp16' ? false : undefined,
      callbacks: {
      onState: value => { if (current()) { stateRef.current = value; setState(value); } },
      onText: view => {
        if (!current()) return;
        setTranscribing(view.pending > 0);
      },
      onUtterance: text => {
        if (!current()) return;
        if (queue.current.length >= 12) {
          stop(); setNotice('Muitas falas aguardando resposta. Ligue o microfone novamente para continuar.'); return;
        }
        queue.current.push(text); setPending(queue.current.length);
      },
      onProgress: value => { if (current()) setProgress(value); },
      onMode: value => { if (current()) setMode(value); },
      onLevel: rms => {
        if (!current() || performance.now() - levelAt.current < 90) return;
        levelAt.current = performance.now(); setLevel(Math.min(1, rms * 6));
      },
      onNotice: message => { if (current()) setNotice(message); },
      onError: message => { if (current()) { stop(); setNotice(message); } },
    } });
    session.current = next;
    await next.start();
  }, [stop]);

  useLayoutEffect(() => { stop(); }, [contextKey, stop]);
  useLayoutEffect(() => { if (!enabled) stop(); }, [enabled, stop]);
  useEffect(() => { if (!busy) retryBlocked.current = false; }, [busy]);

  // Uma fala por commit do React: a próxima usa o currículo e os callbacks atualizados,
  // e espera também a resposta agendada (typing), além da Promise da ação.
  useEffect(() => {
    if (busy || !enabled || running.current || retryBlocked.current || !pending || state !== 'listening') return;
    const text = queue.current[0];
    const token = generation.current;
    running.current = true; setProcessing(true);
    void (async () => {
      try {
        const accepted = await params.current.onUtterance(text);
        if (generation.current === token) {
          if (accepted !== false) queue.current.shift(); else retryBlocked.current = true;
        }
      } catch {
        if (generation.current === token) {
          // Uma ação pode já ter produzido efeito: não repetir automaticamente.
          stop(); setNotice('Não consegui concluir essa fala. Confira o resultado antes de tentar novamente.');
        }
      } finally {
        running.current = false; setProcessing(false); setPending(queue.current.length);
      }
    })();
  }, [busy, enabled, pending, processing, state, stop]);

  useEffect(() => {
    window.addEventListener(VOICE_PREFERENCE_EVENT, stop);
    return () => window.removeEventListener(VOICE_PREFERENCE_EVENT, stop);
  }, [stop]);
  useEffect(() => {
    const onHide = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [stop]);
  useEffect(() => () => { generation.current++; session.current?.cancel(); queue.current = []; }, []);
  const toggle = useCallback(() => {
    if (stateRef.current === 'idle' || stateRef.current === 'error') void begin(); else stop();
  }, [begin, stop]);
  const clearNotice = useCallback(() => setNotice(null), []);
  const toggleMuted = useCallback(() => {
    if (stateRef.current !== 'listening') return;
    const next = !mutedRef.current;
    mutedRef.current = next; setMuted(next); setLevel(0);
    session.current?.setMuted(next);
  }, []);
  const status = state === 'preparing' ? 'Preparando o microfone…'
    : state === 'listening' ? pending > 0 ? `Ouvindo · ${pending} ${pending === 1 ? 'fala aguardando' : 'falas aguardando'}`
      : busy || processing ? 'Ouvindo · Respondendo…' : transcribing ? 'Ouvindo · Transcrevendo…' : 'Ouvindo · Pode falar'
    : '';
  return { supported, state, mode, progress, notice, level, toggle, clearNotice, status: muted && state === 'listening' ? 'Microfone silenciado' : status, transcribing, processing: processing || pending > 0, muted, toggleMuted, stop };
}
