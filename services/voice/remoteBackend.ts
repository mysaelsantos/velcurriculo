import { bytesToBase64, encodeWavPcm16 } from '../../shared/voiceWav';
import { VoiceError, type TranscriptionBackend } from './types';
import { VOICE_REQUEST_TIMEOUT_MS } from '../../shared/voiceRequestPolicy';
import { startProcessing } from '../processingMetrics';
import { isNotebookVoiceServer, LOCAL_NOTEBOOK_BUILD } from './serverLabel';

/**
 * Modo servidor: cada frase fechada vira um WAV de 16 kHz (≈ 32 KB/s; uma frase de 15 s ≈ 640 KB em
 * base64, bem abaixo dos 4,5 MB da Vercel) e segue para `POST /api/enhance-text` com a tarefa
 * `transcribe_audio`. Não há texto parcial: o texto da frase aparece quando ela termina.
 */
export type RemoteOptions = { endpoint?: string; language?: string; fetchImpl?: typeof fetch; retryDelayMs?: number; requestTimeoutMs?: number };

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => { clearTimeout(timer); reject(new VoiceError('A sessão de voz foi encerrada.')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    signal.addEventListener('abort', abort, {once:true});
  });
}

export class RemoteBackend implements TranscriptionBackend {
  readonly kind = 'server' as const;
  private disposed = false;
  private readonly notebook = isNotebookVoiceServer();
  private requests = new Set<AbortController>();
  private lifecycle = new AbortController();

  constructor(private readonly options: RemoteOptions = {}) {}

  async prepare() {
    /* nada a baixar */
  }

  async final(audio: Float32Array): Promise<string> {
    if (this.disposed) throw new VoiceError('A sessão de voz foi encerrada.');
    const { endpoint = '/api/enhance-text', language = 'pt', fetchImpl = fetch, retryDelayMs = 600 } = this.options;
    const metric = startProcessing('voice', 'audio', audio.length * 2 + 44);
    let outcome: 'ok' | 'error' | 'aborted' = 'error';
    try {
    const body = await metric.phase('prepare', async () => JSON.stringify({
      task: 'transcribe_audio',
      ...(this.notebook && !LOCAL_NOTEBOOK_BUILD ? {provider: 'notebook'} : {}),
      audio: bytesToBase64(encodeWavPcm16(audio, 16000)),
      mimeType: 'audio/wav',
      language,
    }));
    const deadline = performance.now() + (this.options.requestTimeoutMs ?? VOICE_REQUEST_TIMEOUT_MS);

    let lastError: VoiceError = new VoiceError('Não consegui transcrever agora.', true);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (this.disposed) throw new VoiceError('A sessão de voz foi encerrada.');
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw lastError;
      const controller = new AbortController();
      this.requests.add(controller);
      const timer = setTimeout(() => controller.abort(), remaining);
      try {
        metric.attempt();
        const response = await metric.phase('request', () => fetchImpl(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: controller.signal }));
        metric.server(response);
        const data = await metric.phase('response', async () => {
          try {return await response.json() as {text?:string;message?:string;skipped?:string};}
          catch {if(response.ok)throw new VoiceError('O servidor devolveu uma transcrição inválida. Tente novamente.');return {};}
        });
        if (controller.signal.aborted) throw new VoiceError('A transcrição demorou demais. Tente falar novamente.');
        if (response.ok) {
          if(typeof data?.text!=='string')throw new VoiceError('O servidor devolveu uma transcrição inválida. Tente novamente.');
          if(this.notebook && !data.text.trim())throw new VoiceError(data.skipped === 'silencio' || data.skipped === 'curto'
            ? 'A captura não detectou fala suficiente nesse trecho. Tente repetir a frase.'
            : 'O motor do notebook não encontrou fala legível nesse trecho. Tente repetir a frase.');
          outcome='ok';return data.text;
        }
        const message = typeof data?.message === 'string' && data.message ? data.message : 'Não consegui transcrever agora.';
        // Erro do nosso lado (>= 500) vale uma nova tentativa; 4xx (limite, formato) não.
        lastError = new VoiceError(message, response.status >= 500);
        if (response.status < 500) throw lastError;
      } catch (error) {
        if (this.disposed) throw new VoiceError('A sessão de voz foi encerrada.');
        if (error instanceof VoiceError && !error.retryable) throw error;
        // A timeout/network failure does not establish that the provider stopped.
        // Only a completed HTTP 5xx response can be retried automatically.
        if (!(error instanceof VoiceError)) throw new VoiceError(controller.signal.aborted ? 'A transcrição demorou demais. Tente falar novamente.' : 'Sem conexão para transcrever o áudio.', true);
      } finally {
        clearTimeout(timer);
        this.requests.delete(controller);
      }
      if (attempt === 0 && deadline - performance.now() > retryDelayMs) await metric.phase('retry_wait', () => wait(retryDelayMs, this.lifecycle.signal));
      else break;
    }
    throw lastError;
    } finally {metric.finish(this.disposed?'aborted':outcome);}
  }

  dispose() {
    this.disposed = true;
    this.lifecycle.abort();
    for (const request of this.requests) request.abort();
    this.requests.clear();
  }
}
