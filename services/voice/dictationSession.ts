import { Segmenter, type SegmenterEvent } from '../../shared/voiceSegmenter';
import { cleanTranscript, holdPartial } from '../../shared/voiceText';
import { startCapture, type CaptureHandle } from './capture';
import { RemoteBackend } from './remoteBackend';
import { VOICE_SETTLE_TIMEOUT_MS } from '../../shared/voiceRequestPolicy';
import type { LocalVoiceProfile } from './localProfiles';
import { nextVoiceSession, recordVoiceMeasurement } from './diagnostics';
import { voiceServerLabel } from './serverLabel';
import {
  VoiceError,
  type DictationCallbacks,
  type DictationMode,
  type DictationState,
  type TranscriptionBackend,
} from './types';

/**
 * Uma sessão de ditado: microfone → segmentador de fala → transcrição (local ou servidor) → texto.
 *
 * Quem decide ONDE o texto vai (a barra da Vel, um campo do formulário) é o chamador; a sessão só
 * entrega `phrases` (frases fechadas, em ordem) e `tentative` (cauda instável do modo local).
 */
export type SessionOptions = {
  mode: DictationMode;
  callbacks: DictationCallbacks;
  language?: string;
  localProfile?: LocalVoiceProfile;
  /** false: falhas locais nunca autorizam o envio do áudio ao servidor. */
  allowServerFallback?: boolean;
  /** Na chamada Tiny, transcreve somente falas fechadas, sem repetir janelas parciais. */
  partials?: boolean;
  /** Troca os backends (testes). O padrão importa o local sob demanda e usa o RemoteBackend. */
  createBackend?: (mode: DictationMode) => Promise<TranscriptionBackend>;
  startCapture?: typeof startCapture;
  /** Quanto esperar as últimas frases ao parar (ms). */
  settleTimeoutMs?: number;
};

type Slot = { text: string; done: boolean; closesTurn: boolean; failed: boolean };

const defaultBackend = async (mode: DictationMode, language?: string, profile?: LocalVoiceProfile): Promise<TranscriptionBackend> => {
  if (mode === 'local') {
    const { LocalBackend } = await import('./localBackend');
    return new LocalBackend({ ...profile, language: language === 'pt' || !language ? 'portuguese' : language });
  }
  return new RemoteBackend({ language: language === 'portuguese' || !language ? 'pt' : language });
};

export class DictationSession {
  private readonly diagnosticSession = nextVoiceSession();
  private mode: DictationMode;
  private readonly cb: DictationCallbacks;
  private backend: TranscriptionBackend | null = null;
  private capture: CaptureHandle | null = null;
  private readonly segmenter = new Segmenter();
  private slots: Slot[] = [];
  private tentative = '';
  private ready = false;
  private stopping = false;
  private muted = false;
  private cancelled = false;
  private stopped: Promise<void> | null = null;
  private inflight = new Set<Promise<void>>();
  private switching: Promise<void> | null = null;
  private partialToken = 0;
  private partialBusy = false;
  private lastPartialSeconds = 0;
  private partialTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly options: SessionOptions) {
    this.mode = options.createBackend ? options.mode : 'server';
    this.cb = options.callbacks;
  }

  get currentMode() {
    return this.mode;
  }

  private state(state: DictationState) {
    this.cb.onState(state);
  }

  private emit() {
    if (this.cancelled) return;
    // No modo conversa, descarrega apenas falas completas. O limite de 15 s é transporte,
    // não autorização para executar metade de um comando. Falhas invalidam a fala inteira.
    if (this.cb.onUtterance) {
      while (this.slots.length) {
        const end = this.slots.findIndex(slot => slot.closesTurn);
        if (end < 0 || this.slots.slice(0, end + 1).some(slot => !slot.done)) break;
        const turn = this.slots.splice(0, end + 1);
        const text = turn.map(slot => slot.text).filter(Boolean).join(' ').trim();
        if (text && !turn.some(slot => slot.failed)) this.cb.onUtterance(text);
        if (this.cancelled) return;
      }
    }
    const phrases: string[] = [];
    // Uma frase posterior não ultrapassa outra que ainda está sendo transcrita.
    for (const slot of this.slots) {
      if (slot.text) phrases.push(slot.text);
      if (!slot.done) break;
    }
    this.cb.onText({
      phrases,
      tentative: this.slots.every(slot => slot.done) ? this.tentative : '',
      pending: this.slots.filter((slot) => !slot.done).length,
    });
  }

  private makeBackend(mode: DictationMode) {
    return (this.options.createBackend ?? ((m) => defaultBackend(m, this.options.language, this.options.localProfile)))(mode);
  }

  private async measure<T>(phase: 'prepare' | 'final', backend: TranscriptionBackend, run: () => Promise<T>): Promise<T> {
    const started = performance.now();
    let success = false;
    try { const result = await run(); success = true; return result; }
    finally {
      if (!this.cancelled) recordVoiceMeasurement({
        session: this.diagnosticSession, phase, provider: backend.kind,
        profile: backend.kind === 'local' ? this.options.localProfile?.label ?? 'Whisper Base' : voiceServerLabel(),
        elapsedMs: performance.now() - started, success,
      });
    }
  }

  async start(): Promise<void> {
    this.state('preparing');
    try {
      const capture = await (this.options.startCapture ?? startCapture)((chunk) => this.onChunk(chunk), undefined,
        () => this.fail(new VoiceError('O microfone foi desconectado. Ligue novamente para continuar.')));
      this.capture = capture;
      capture.setMuted?.(this.muted);
    } catch (error) {
      this.fail(error);
      return;
    }
    if (this.stopping) return this.cleanup(); // a pessoa desistiu enquanto o microfone abria: fecha-o já

    try {
      this.backend = await this.makeBackend(this.mode);
      if (this.stopping) return this.cleanup();
      // O total só é conhecido arquivo a arquivo, então a porcentagem crua cai quando um arquivo
      // grande começa; a que a pessoa vê nunca anda para trás.
      let best = 0;
      await this.measure('prepare', this.backend, () => this.backend!.prepare((loaded, total) => {
        if (total <= 0) return;
        best = Math.max(best, Math.min(100, Math.round((100 * loaded) / total)));
        this.cb.onProgress(best);
      }));
    } catch (error) {
      if (this.stopping) return this.cleanup();
      if (this.mode === 'local' && this.options.allowServerFallback !== false) {
        // Modelo local não carregou (rede, memória, GPU): segue pelo servidor em vez de travar.
        try {
          await this.switchToServer(`Não consegui carregar a voz local; usando ${voiceServerLabel()} no modo misto.`);
        } catch (fallbackError) {
          this.fail(fallbackError);
          return;
        }
      } else {
        this.fail(error);
        return;
      }
    }
    this.cb.onProgress(null);
    if (this.stopping) return this.cleanup();

    this.ready = true;
    this.state('listening');
    if (this.backend?.partial && this.options.partials !== false) this.partialTimer = setInterval(() => this.maybeRequestPartial(), 350);
  }

  /** Idempotente: duas frases falhando ao mesmo tempo trocam de backend uma única vez. */
  private switchToServer(notice: string): Promise<void> {
    if (this.options.allowServerFallback === false) return Promise.reject(new VoiceError('A voz local falhou. O áudio não foi enviado ao servidor.'));
    if (this.cancelled) return Promise.resolve();
    if (this.mode === 'server') return this.switching ?? Promise.resolve();
    this.mode = 'server';
    this.switching = (async () => {
      this.backend?.dispose();
      const backend = await this.makeBackend('server');
      if (this.cancelled) { backend.dispose(); return; }
      await this.measure('prepare', backend, () => backend.prepare(() => undefined));
      if (this.cancelled) { backend.dispose(); return; }
      this.backend = backend;
      this.cb.onMode('server');
      this.cb.onNotice(notice);
    })();
    return this.switching;
  }

  private fail(error: unknown) {
    if (this.cancelled) return;
    const message = error instanceof VoiceError ? error.userMessage : 'O ditado por voz falhou.';
    this.cancelled = true;
    this.stopping = true;
    this.cleanup();
    this.cb.onError(message);
    this.state('error');
  }

  private onChunk(chunk: Float32Array) {
    if (!this.ready || this.stopping || this.muted) return;
    const events = this.segmenter.push(chunk);
    this.cb.onLevel(this.segmenter.level);
    for (const event of events) this.handle(event);
  }

  private handle(event: SegmenterEvent) {
    if (event.type === 'speech-start') {
      this.lastPartialSeconds = 0;
      return;
    }
    if (event.type === 'discarded') {
      this.partialToken += 1;
      this.tentative = '';
      // Um fragmento curto depois do limite ainda encerra a fala anterior.
      if (this.cb.onUtterance && this.slots.length) {
        const last = this.slots[this.slots.length - 1];
        // Noise cannot authorize the prefix of an unfinished long command.
        if (event.reason === 'ruido' && !last.closesTurn) last.failed = true;
        last.closesTurn = true;
      }
      this.emit();
      return;
    }

    // Frase fechada: o parcial vira o texto provisório dela e o texto final chega em seguida.
    if (this.cb.onUtterance && this.slots.length >= 8) {
      this.fail(new VoiceError('A transcrição acumulou muitas frases. Ligue o microfone novamente para continuar.'));
      return;
    }
    const slot: Slot = { text: this.tentative.trim(), done: false, closesTurn: event.reason !== 'limite', failed: false };
    this.slots.push(slot);
    this.tentative = '';
    this.partialToken += 1; // resultados de parciais antigos não valem mais
    this.emit();

    const task: Promise<void> = this.finalize(slot, event.audio).finally(() => { this.inflight.delete(task); });
    this.inflight.add(task);
  }

  private async finalize(slot: Slot, audio: Float32Array) {
    const backend = this.backend;
    if (!backend) {
      slot.done = true;
      slot.failed = true;
      return;
    }
    // O worker local consome o buffer ao receber; guarda uma cópia para tentar de novo no servidor.
    const spare = backend.kind === 'local' && this.options.allowServerFallback !== false ? audio.slice() : null;
    try {
      slot.text = cleanTranscript(await this.measure('final', backend, () => backend.final(audio)));
    } catch (error) {
      if (this.cancelled) return;
      if (backend.kind === 'local' && this.options.allowServerFallback === false) {
        slot.failed = true;
        slot.text = '';
        this.fail(error);
        return;
      }
      if (spare) {
        try {
          await this.switchToServer(`A voz local falhou; usando ${voiceServerLabel()} no modo misto.`);
          if (this.cancelled) return;
          const remote = this.backend!;
          slot.text = cleanTranscript(await this.measure('final', remote, () => remote.final(spare)));
        } catch (fallbackError) {
          if (this.cancelled) return;
          slot.failed = true;
          slot.text = '';
          this.cb.onNotice(fallbackError instanceof VoiceError ? fallbackError.userMessage : 'Não consegui transcrever essa frase.');
        }
      } else {
        slot.failed = true;
        slot.text = '';
        this.cb.onNotice(error instanceof VoiceError ? error.userMessage : 'Não consegui transcrever essa frase.');
      }
    } finally {
      slot.done = true;
      if (this.cb.onUtterance && !slot.text) slot.failed = true;
      this.emit();
    }
  }

  /** Modo local: pede o texto parcial da frase em andamento, sem competir com a fila de finais. */
  private maybeRequestPartial() {
    const backend = this.backend;
    if (!backend?.partial || !this.ready || this.stopping || this.muted || this.partialBusy || this.inflight.size > 0) return;
    if (!this.segmenter.speaking || this.segmenter.windowSeconds < 0.9) return;
    if (this.segmenter.windowSeconds - this.lastPartialSeconds < 0.5) return;
    const audio = this.segmenter.snapshot();
    if (!audio) return;

    const token = ++this.partialToken;
    this.partialBusy = true;
    this.lastPartialSeconds = this.segmenter.windowSeconds;
    const show = (text: string, final: boolean) => {
      if (this.cancelled || token !== this.partialToken) return;
      this.tentative = holdPartial(this.tentative, cleanTranscript(text), final);
      this.emit();
    };
    backend.partial(audio, (delta) => show(delta, false))
      .then((text) => show(text, true))
      .catch(() => undefined) // parcial é só conforto: o texto final decide
      .finally(() => { this.partialBusy = false; });
  }

  /** Silencia a trilha sem reabrir o dispositivo; falas já concluídas continuam na fila. */
  setMuted(muted: boolean) {
    if (this.cancelled || this.stopping || this.muted === muted) return;
    this.muted = muted;
    this.capture?.setMuted?.(muted);
    this.segmenter.reset();
    this.partialToken++;
    this.tentative = '';
    // Descarta apenas a cauda de uma fala longa ainda não encerrada pela pausa.
    if (this.cb.onUtterance) {
      let end = this.slots.length - 1;
      while (end >= 0 && !this.slots[end].closesTurn) end--;
      this.slots.splice(end + 1);
    }
    this.cb.onLevel(0);
    this.emit();
  }

  /** Para o microfone na hora, fecha a frase em andamento e espera as últimas frases ficarem prontas. */
  stop(): Promise<void> {
    if (this.stopped) return this.stopped;
    this.stopping = true;
    this.stopped = (async () => {
      if (this.partialTimer) clearInterval(this.partialTimer);
      this.partialTimer = null;
      const capture = this.capture;
      this.capture = null;
      await capture?.stop(); // libera o microfone antes de qualquer espera
      if (this.cancelled) return;
      if (this.ready) {
        for (const event of this.segmenter.flush()) this.handle(event);
        if (this.cb.onUtterance && this.slots.length) this.slots[this.slots.length - 1].closesTurn = true;
        this.state(this.inflight.size ? 'working' : 'idle');
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<void>((resolve) => { timer = setTimeout(resolve, this.options.settleTimeoutMs ?? VOICE_SETTLE_TIMEOUT_MS); });
        await Promise.race([Promise.allSettled([...this.inflight]).then(() => undefined), timeout]);
        clearTimeout(timer);
      }
      if (this.cancelled) return;
      this.tentative = '';
      this.emit();
      this.cancelled = true; // ignora respostas que só chegaram depois do timeout de finalização
      this.cleanup();
      this.state('idle');
    })();
    return this.stopped;
  }

  /** Interrompe sem esperar nada (a pessoa digitou, saiu da tela ou o app foi para segundo plano). */
  cancel() {
    this.cancelled = true;
    this.partialToken += 1;
    this.stopping = true;
    this.cleanup();
    this.state('idle');
  }

  private cleanup() {
    if (this.partialTimer) clearInterval(this.partialTimer);
    this.partialTimer = null;
    this.ready = false;
    const capture = this.capture;
    this.capture = null;
    void capture?.stop();
    this.backend?.dispose();
    this.backend = null;
    this.cb.onProgress(null);
  }
}
