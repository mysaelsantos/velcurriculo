import { VoiceError, type TranscriptionBackend } from './types';
import type { WorkerRequest, WorkerResponse } from '../../workers/whisperStream.worker';

/**
 * Modo local: o Whisper roda num Web Worker, na GPU do aparelho (WebGPU). O áudio não sai dele;
 * o tráfego é o download dos arquivos do modelo, reutilizados pelo cache do navegador.
 *
 * Esta classe só existe quando a pessoa escolheu o modo local: é importada sob demanda
 * (`import()`), então nada disto entra no pacote principal do site.
 */
export type LocalOptions = {
  model?: string; revision?: string; precision?: 'fp16' | 'mixed'; weightBytes?: number; language?: string;
  workerFactory?: () => Worker; transcriptionTimeoutMs?: number;
};

type Pending = { resolve(message: WorkerResponse): void; reject(error: Error): void; onDelta?: (text: string) => void; timer?: ReturnType<typeof setTimeout> };
/** `Omit` comum achata a união; este distribui por cada tipo de mensagem. */
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

export class LocalBackend implements TranscriptionBackend {
  readonly kind = 'local' as const;
  private worker: Worker | null = null;
  private disposed = false;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private onProgress: ((loaded: number, total: number) => void) | null = null;

  constructor(private readonly options: LocalOptions = {}) {}

  private ensureWorker() {
    if (this.worker) return this.worker;
    // O Vite empacota o worker a partir deste padrão exato (`new Worker(new URL(...), { type: 'module' })`).
    const worker = this.options.workerFactory?.() ?? new Worker(new URL('../../workers/whisperStream.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data;
      if (message.type === 'progress') return this.onProgress?.(message.loaded, message.total);
      const entry = this.pending.get(message.id);
      if (!entry) return;
      if (message.type === 'delta') return entry.onDelta?.(message.text);
      this.pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.type === 'error') {
        // A pessoa vê uma frase simples; o motivo técnico fica no console para quem for investigar.
        console.warn(`[voz-local] ${message.stage}: ${message.message}`);
        entry.reject(new VoiceError(message.stage === 'load' ? 'Não consegui carregar a voz local.' : 'Falha ao transcrever no aparelho.'));
      }
      else entry.resolve(message);
    };
    worker.onerror = () => {
      const error = new VoiceError('O motor de voz local parou de responder.');
      for (const entry of this.pending.values()) { clearTimeout(entry.timer); entry.reject(error); }
      this.pending.clear();
    };
    this.worker = worker;
    return worker;
  }

  private call(message: WithoutId<WorkerRequest>, transfer: Transferable[] = [], onDelta?: (text: string) => void) {
    if (this.disposed) return Promise.reject(new VoiceError('A voz local foi encerrada.'));
    const worker = this.ensureWorker();
    const id = ++this.seq;
    return new Promise<WorkerResponse>((resolve, reject) => {
      const timer = message.type === 'transcribe' ? setTimeout(() => {
        this.pending.delete(id);
        reject(new VoiceError('A transcrição no aparelho demorou demais.'));
      }, this.options.transcriptionTimeoutMs ?? 25_000) : undefined;
      this.pending.set(id, { resolve, reject, onDelta, timer });
      try { worker.postMessage({ ...message, id } as WorkerRequest, transfer); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }

  async prepare(onProgress: (loaded: number, total: number) => void) {
    this.onProgress = onProgress;
    const model = this.options.model ?? 'onnx-community/whisper-base';
    // Sem tempo-limite curto de propósito: o 1º download pode levar minutos em rede lenta.
    try {
      await this.call({ type: 'load', model, device: 'webgpu', revision: this.options.revision, precision: this.options.precision, weightBytes: this.options.weightBytes });
    } finally { this.onProgress = null; }
  }

  async partial(audio: Float32Array, onDelta: (text: string) => void) {
    const reply = await this.call({ type: 'transcribe', audio, language: this.options.language ?? 'portuguese', stream: true }, [audio.buffer], onDelta);
    return reply.type === 'result' ? reply.text : '';
  }

  async final(audio: Float32Array) {
    const reply = await this.call({ type: 'transcribe', audio, language: this.options.language ?? 'portuguese', stream: false }, [audio.buffer]);
    return reply.type === 'result' ? reply.text : '';
  }

  dispose() {
    // Quem esperava resposta recebe um erro (e pode tentar de novo no servidor) em vez de ficar pendurado.
    this.disposed = true;
    const error = new VoiceError('A voz local foi encerrada.');
    for (const entry of this.pending.values()) { clearTimeout(entry.timer); entry.reject(error); }
    this.pending.clear();
    this.worker?.terminate(); // libera o modelo da memória do aparelho
    this.worker = null;
  }
}
