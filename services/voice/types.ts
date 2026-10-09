/**
 * Tipos do ditado por voz. Dois jeitos de transformar a fala em texto, com a mesma interface:
 *  - `local`  — Whisper no aparelho (WebGPU), sem enviar áudio; mostra o texto parcial ao vivo;
 *  - `server` — cada frase vai ao servidor (Whisper large no Groq) quando a pessoa faz uma pausa.
 */
export type DictationMode = 'local' | 'server';

/** idle → preparing (microfone/modelo) → listening → working (terminando as últimas frases) → idle. */
export type DictationState = 'idle' | 'preparing' | 'listening' | 'working' | 'error';

export type DictationView = {
  /** Frases já fechadas, na ordem em que foram faladas (o texto de uma frase pode ser refinado depois). */
  phrases: string[];
  /** Cauda ainda instável da frase em andamento (só no modo local). */
  tentative: string;
  /** Frases fechadas que ainda esperam o texto final. */
  pending: number;
};

export type DictationCallbacks = {
  /** Fala final, uma única vez e em ordem; cortes por limite só são enviados após a pausa. */
  onUtterance?(text: string): void;
  onState(state: DictationState): void;
  onText(view: DictationView): void;
  /** Progresso do download do modelo local (0–100) ou `null` quando não há download. */
  onProgress(percent: number | null): void;
  onLevel(rms: number): void;
  onMode(mode: DictationMode): void;
  /** Aviso que não interrompe (ex.: "usando o servidor"). */
  onNotice(message: string): void;
  /** Erro que encerrou o ditado. */
  onError(message: string): void;
};

export interface TranscriptionBackend {
  readonly kind: DictationMode;
  prepare(onProgress: (loaded: number, total: number) => void): Promise<void>;
  /** Só o modo local: texto parcial de uma janela em andamento (com deltas token a token). */
  partial?(audio: Float32Array, onDelta: (text: string) => void): Promise<string>;
  /** Texto final de uma frase fechada. */
  final(audio: Float32Array): Promise<string>;
  dispose(): void;
}

/** Erro com mensagem já pronta para a pessoa ler. */
export class VoiceError extends Error {
  constructor(public readonly userMessage: string, public readonly retryable = false) {
    super(userMessage);
  }
}
