import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { composeDictation, type DictationAnchor } from '../shared/voiceText';
import { captureSupported } from '../services/voice/capture';
import { DictationSession } from '../services/voice/dictationSession';
import type { DictationMode, DictationState } from '../services/voice/types';
import { readVoicePreference, resolveMode, VOICE_PREFERENCE_EVENT } from '../services/voice/voiceMode';
import { DictationTextPresentation } from '../services/voice/textPresentation';

/**
 * Ditado por voz para um campo de texto controlado (`value` / `onChange`).
 *
 * O texto ditado entra NO CURSOR (ou no fim, se o campo não está em foco) e vai crescendo conforme
 * as frases fecham. Se a pessoa digitar, apagar ou enviar durante o ditado, o ditado é interrompido
 * e o que ela fez é respeitado: o app nunca briga com a mão da pessoa.
 */
export type VoiceDictation = {
  /** Falso quando o navegador não permite (sem HTTPS, sem microfone, sem AudioWorklet): esconda o botão. */
  supported: boolean;
  state: DictationState;
  mode: DictationMode;
  /** Download do modelo local, 0–100, ou `null`. */
  progress: number | null;
  /** Último aviso ou erro para mostrar à pessoa. */
  notice: string | null;
  /** Nível do microfone, 0–1 (suavizado). */
  level: number;
  toggle(): void;
  clearNotice(): void;
};

type Params = {
  value: string;
  onChange(value: string): void;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  /** Limite do campo: o texto ditado é cortado aqui (e o valor cortado é o que conta como "nosso"). */
  maxLength?: number;
  /** A persistent field can change modes without carrying a live recording across them. */
  contextKey?: unknown;
};

export function useVoiceDictation({ value, onChange, textareaRef, maxLength,contextKey }: Params): VoiceDictation {
  const [supported] = useState(captureSupported);
  const [state, setState] = useState<DictationState>('idle');
  const [mode, setMode] = useState<DictationMode>('server');
  const [progress, setProgress] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [level, setLevel] = useState(0);

  const sessionRef = useRef<DictationSession | null>(null);
  const stateRef = useRef<DictationState>('idle');
  const anchorRef = useRef<DictationAnchor | null>(null);
  /** Valores que NÓS escrevemos no campo; qualquer outro valor é edição da pessoa. */
  const composedRef = useRef<string[]>([]);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const levelAtRef = useRef(0);
  const maxLengthRef = useRef(maxLength);
  const generationRef = useRef(0);
  const presentationRef = useRef<DictationTextPresentation | null>(null);
  const revealRef = useRef<{ previous: string; next: string; caret: number } | null>(null);
  valueRef.current = value;
  onChangeRef.current = onChange;
  maxLengthRef.current = maxLength;

  const setStateBoth = useCallback((next: DictationState) => {
    stateRef.current = next;
    setState(next);
    if (next === 'idle' || next === 'error') {
      anchorRef.current = null;
      composedRef.current = [];
      setLevel(0);
    }
  }, []);

  const begin = useCallback(async () => {
    const generation = ++generationRef.current;
    const currentSession = () => generationRef.current === generation;
    presentationRef.current?.clear();
    revealRef.current = null;
    setNotice(null);
    const textarea = textareaRef?.current ?? null;
    const current = valueRef.current;
    let start = current.length;
    let end = current.length;
    if (textarea && document.activeElement === textarea) {
      start = textarea.selectionStart ?? current.length;
      end = textarea.selectionEnd ?? start;
    }
    anchorRef.current = { before: current.slice(0, start), after: current.slice(end) };
    composedRef.current = [current];

    setStateBoth('preparing');
    const resolved = await resolveMode(readVoicePreference());
    const { mode: chosen, notice: modeNotice } = resolved;
    if (!currentSession()) return;
    if (modeNotice) setNotice(modeNotice);
    setMode(chosen);
    if (resolved.unavailable) { setStateBoth('error'); return; }

    const session = new DictationSession({
      mode: chosen,
      localProfile: resolved.localProfile,
      allowServerFallback: resolved.allowServerFallback,
      partials: resolved.localProfile?.precision === 'fp16' ? false : undefined,
      callbacks: {
        onState: next => { if (currentSession()) setStateBoth(next); },
        onText: (view) => {
          if (!currentSession()) return;
          const anchor = anchorRef.current;
          if (!anchor) return;
          const { value: composed, caret } = composeDictation(anchor, view.phrases, view.tentative);
          const next = maxLengthRef.current ? composed.slice(0, maxLengthRef.current) : composed;
          if (next === valueRef.current) return;
          revealRef.current = { previous: valueRef.current, next, caret: Math.min(caret, next.length) };
          composedRef.current = [...composedRef.current.slice(-7), next];
          valueRef.current = next;
          onChangeRef.current(next);
        },
        onProgress: next => { if (currentSession()) setProgress(next); },
        onLevel: (rms) => {
          if (!currentSession()) return;
          const now = performance.now();
          if (now - levelAtRef.current < 90) return; // ~11 atualizações por segundo bastam para as ondas
          levelAtRef.current = now;
          setLevel(Math.min(1, rms * 6));
        },
        onMode: next => { if (currentSession()) setMode(next); },
        onNotice: next => { if (currentSession()) setNotice(next); },
        onError: next => { if (currentSession()) setNotice(next); },
      },
    });
    sessionRef.current = session;
    await session.start();
  }, [setStateBoth, textareaRef]);

  const stop = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) {
      generationRef.current += 1;
      setStateBoth('idle');
      return;
    }
    await session.stop();
    if (sessionRef.current === session) sessionRef.current = null;
  }, [setStateBoth]);

  const toggle = useCallback(() => {
    if (stateRef.current === 'idle' || stateRef.current === 'error') void begin();
    else void stop();
  }, [begin, stop]);

  // O valor completo já foi aplicado pelo React: a animação altera apenas sua apresentação.
  useLayoutEffect(() => {
    const reveal = revealRef.current;
    if (!reveal || reveal.next !== value) { presentationRef.current?.clear(); return; }
    revealRef.current = null;
    const textarea = textareaRef?.current;
    if (!textarea) return;
    if (document.activeElement === textarea) textarea.setSelectionRange(reveal.caret, reveal.caret);
    presentationRef.current ??= new DictationTextPresentation();
    presentationRef.current.reveal(textarea, reveal.previous, reveal.next);
  }, [value, textareaRef]);

  // A pessoa editou o campo durante o ditado: o ditado cede (sem apagar nada do que ela fez).
  useEffect(() => {
    if (stateRef.current === 'idle' || stateRef.current === 'error' || composedRef.current.length === 0) return;
    if (composedRef.current.includes(value)) return;
    generationRef.current += 1;
    revealRef.current = null;
    presentationRef.current?.clear();
    sessionRef.current?.cancel();
    sessionRef.current = null;
    setStateBoth('idle');
  }, [value, setStateBoth]);

  useLayoutEffect(()=>{
    generationRef.current+=1;
    sessionRef.current?.cancel();sessionRef.current=null;
    revealRef.current=null;presentationRef.current?.clear();
    setNotice(null);setStateBoth('idle');
  },[contextKey,setStateBoth]);

  // Aba/app em segundo plano: o navegador corta o microfone; encerra direito em vez de ficar "ouvindo".
  useEffect(() => {
    const onPreference = () => {
      generationRef.current += 1;
      sessionRef.current?.cancel(); sessionRef.current = null;
      revealRef.current = null; presentationRef.current?.clear();
      setNotice(null); setStateBoth('idle');
    };
    window.addEventListener(VOICE_PREFERENCE_EVENT, onPreference);
    return () => window.removeEventListener(VOICE_PREFERENCE_EVENT, onPreference);
  }, [setStateBoth]);
  useEffect(() => {
    const onHide = () => { if (document.hidden) void stop(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [stop]);

  // Saiu da tela: solta o microfone e o modelo.
  useEffect(() => () => {
    generationRef.current += 1;
    sessionRef.current?.cancel();
    sessionRef.current = null;
    presentationRef.current?.clear();
  }, []);

  const clearNotice = useCallback(() => setNotice(null), []);
  return { supported, state, mode, progress, notice, level, toggle, clearNotice };
}
