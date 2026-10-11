import { Segmenter } from '../../shared/voiceSegmenter';
import { VOICE_EXPERIMENTS_ENABLED } from '../../shared/voiceRuntimePolicy';

export const NEMOTRON_LAB_AVAILABLE = Boolean(VOICE_EXPERIMENTS_ENABLED && import.meta.env?.DEV && import.meta.env?.VITE_VEL_NEMOTRON_LAB === '1');
export type NemotronResult = { text: string; afterSpeechMs: number; finalizeMs: number };
type Callbacks = { partial(text: string): void; final(result: NemotronResult): void; error(message: string): void };
type Socket = Pick<WebSocket, 'readyState' | 'bufferedAmount' | 'send' | 'close' | 'onopen' | 'onmessage' | 'onerror' | 'onclose'>;

/** Isolated experiment: stateful PCM streaming; never applies edits or calls a paid provider. */
export class NemotronLabStream {
  private socket: Socket | null = null;
  private disposed = false;
  private configured = false;
  private speaking = false;
  private tail = '';
  private lastVoiceAt = 0;
  private segmenter = new Segmenter();
  private pending: { speechAt: number; commitAt: number }[] = [];
  private finishResolve: (() => void) | null = null;
  private prepareReject: ((error: Error) => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private readonly backend: 'cpu' | 'vulkan', private readonly callbacks: Callbacks,
    private readonly createSocket: (url: string) => Socket = url => new WebSocket(url),
    private readonly now: () => number = () => performance.now()) {}

  prepare(): Promise<void> {
    if (this.disposed) return Promise.reject(new Error('Teste encerrado.'));
    return new Promise((resolve, reject) => {
      this.prepareReject = reject;
      const url = new URL(`/__nemotron/${this.backend}/v1/audio/transcriptions/realtime`, window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = this.socket = this.createSocket(url.href);
      this.timer = setTimeout(() => this.fail('O Nemotron não ficou pronto. Confira se o servidor foi iniciado.'), 15000);
      socket.onopen = () => {
        if (this.disposed) { socket.close(); return; }
        // Browser segmentation defines the final turn. Native ASR keeps its context while speaking.
        socket.send(JSON.stringify({ type: 'session.update', session: { sample_rate: 16000, language: 'pt-BR', endpointing_ms: 30000 } }));
      };
      socket.onmessage = event => {
        if (this.disposed) return;
        let message: { type?: string; delta?: string; transcript?: string };
        try { message = JSON.parse(String(event.data)); } catch { this.fail('Resposta inválida do motor.'); return; }
        if (message.type === 'session.updated') {
          this.configured = true; this.prepareReject = null;
          if (this.timer) clearTimeout(this.timer); this.timer = null; resolve();
        } else if (message.type === 'conversation.item.input_audio_transcription.delta' && typeof message.delta === 'string') {
          this.tail = (this.tail + message.delta).slice(-4000); this.callbacks.partial(this.tail);
        } else if (message.type === 'conversation.item.input_audio_transcription.completed') {
          const pending = this.pending.shift();
          this.tail = ''; this.callbacks.partial('');
          // No final is accepted without a locally validated speech turn and an explicit commit.
          if (pending && typeof message.transcript === 'string' && message.transcript.trim()) {
            const now = this.now();
            this.callbacks.final({ text: message.transcript.trim(), afterSpeechMs: now - pending.speechAt, finalizeMs: now - pending.commitAt });
          }
        } else if (message.type === 'input_audio_buffer.committed' && !this.pending.length) {
          this.finishResolve?.(); this.finishResolve = null;
        } else if (message.type === 'error') this.fail('O motor recusou o áudio ou a configuração. Consulte o log local.');
      };
      socket.onerror = () => this.fail('Sem conexão com o Nemotron no notebook.');
      socket.onclose = () => { if (!this.disposed) this.fail('A conexão de transcrição foi encerrada.'); };
    });
  }
  push(chunk: Float32Array) {
    if (this.disposed || !this.configured) return;
    const events = this.segmenter.push(chunk);
    if (this.segmenter.level > this.segmenter.threshold) this.lastVoiceAt = this.now();
    const started = events.some(event => event.type === 'speech-start');
    if (started) {
      this.speaking = true;
      const initial = this.segmenter.snapshot();
      if (initial) this.sendPcm(initial);
    } else if (this.speaking) this.sendPcm(chunk);
    for (const event of events) {
      if (event.type === 'phrase' && event.reason !== 'limite') this.commit();
      else if (event.type === 'discarded') {
        this.speaking = false; this.tail = ''; this.callbacks.partial('');
        this.socket?.send(JSON.stringify({ type: 'input_audio_buffer.clear' }));
      }
    }
  }
  private sendPcm(audio: Float32Array) {
    if (!this.socket || this.socket.readyState !== 1) { this.fail('Conexão de voz indisponível.'); return; }
    if (this.socket.bufferedAmount > 320000) { this.fail('O motor não está acompanhando a fala. Encerre e tente o outro backend.'); return; }
    const bytes = new Uint8Array(audio.length * 2), view = new DataView(bytes.buffer);
    for (let i = 0; i < audio.length; i++) view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, audio[i])) * (audio[i] < 0 ? 32768 : 32767)), true);
    this.socket.send(bytes);
  }
  private commit() {
    if (!this.speaking || this.disposed) return;
    if (this.pending.length >= 4) { this.fail('Há muitas frases aguardando transcrição.'); return; }
    this.speaking = false;
    this.pending.push({ speechAt: this.lastVoiceAt, commitAt: this.now() });
    this.socket?.send(JSON.stringify({ type: 'input_audio_buffer.commit' }));
  }
  async finish(): Promise<void> {
    if (this.disposed) return;
    const valid = this.segmenter.flush().some(event => event.type === 'phrase');
    if (valid) this.commit();
    if (this.pending.length) {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([new Promise<void>(resolve => { this.finishResolve = resolve; }),
        new Promise<void>(resolve => { timeout = setTimeout(resolve, 5000); })]);
      if (timeout) clearTimeout(timeout);
      if (this.pending.length && !this.disposed) this.callbacks.error('A última frase não terminou dentro de cinco segundos.');
    }
    this.dispose();
  }
  private fail(message: string) {
    if (this.disposed) return;
    const reject = this.prepareReject; this.prepareReject = null;
    this.dispose(); reject?.(new Error(message)); this.callbacks.error(message);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.configured = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.prepareReject?.(new Error('Teste encerrado.')); this.prepareReject = null;
    this.finishResolve?.(); this.finishResolve = null;
    this.socket?.close(); this.socket = null;
    this.segmenter.reset(); this.pending = []; this.tail = '';
  }
}
