import { bytesToBase64, encodeWavPcm16 } from '../../shared/voiceWav';
import { VoiceError, type TranscriptionBackend } from './types';

/**
 * Modo servidor: cada frase fechada vira um WAV de 16 kHz (≈ 32 KB/s; uma frase de 15 s ≈ 640 KB em
 * base64, bem abaixo dos 4,5 MB da Vercel) e segue para `POST /api/enhance-text` com a tarefa
 * `transcribe_audio`. Não há texto parcial: o texto da frase aparece quando ela termina.
 */
export type RemoteOptions = { endpoint?: string; language?: string; fetchImpl?: typeof fetch; retryDelayMs?: number; requestTimeoutMs?: number };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class RemoteBackend implements TranscriptionBackend {
  readonly kind = 'server' as const;
  private disposed = false;
  private requests = new Set<AbortController>();

  constructor(private readonly options: RemoteOptions = {}) {}

  async prepare() {
    /* nada a baixar */
  }

  async final(audio: Float32Array): Promise<string> {
    const { endpoint = '/api/enhance-text', language = 'pt', fetchImpl = fetch, retryDelayMs = 600 } = this.options;
    const body = JSON.stringify({
      task: 'transcribe_audio',
      audio: bytesToBase64(encodeWavPcm16(audio, 16000)),
      mimeType: 'audio/wav',
      language,
    });

    let lastError: VoiceError = new VoiceError('Não consegui transcrever agora.', true);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (this.disposed) throw new VoiceError('A sessão de voz foi encerrada.');
      const controller = new AbortController();
      this.requests.add(controller);
      const timer = setTimeout(() => controller.abort(), this.options.requestTimeoutMs ?? 12_000);
      try {
        const response = await fetchImpl(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: controller.signal });
        const data = (await response.json().catch(() => ({}))) as { text?: string; message?: string };
        if (response.ok) return typeof data.text === 'string' ? data.text : '';
        const message = typeof data.message === 'string' && data.message ? data.message : 'Não consegui transcrever agora.';
        // Erro do nosso lado (>= 500) vale uma nova tentativa; 4xx (limite, formato) não.
        lastError = new VoiceError(message, response.status >= 500);
        if (response.status < 500) throw lastError;
      } catch (error) {
        if (this.disposed) throw new VoiceError('A sessão de voz foi encerrada.');
        if (error instanceof VoiceError && !error.retryable) throw error;
        if (!(error instanceof VoiceError)) lastError = new VoiceError(controller.signal.aborted ? 'A transcrição demorou demais. Tente falar novamente.' : 'Sem conexão para transcrever o áudio.', true);
      } finally {
        clearTimeout(timer);
        this.requests.delete(controller);
      }
      if (attempt === 0) await wait(retryDelayMs);
    }
    throw lastError;
  }

  dispose() {
    this.disposed = true;
    for (const request of this.requests) request.abort();
    this.requests.clear();
  }
}
