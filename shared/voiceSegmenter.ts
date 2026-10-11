/**
 * Segmentador de fala do ditado: recebe o PCM do microfone (16 kHz, mono) e decide onde cada
 * frase começa e termina. Puro (sem DOM, sem relógio): o tempo é contado em amostras, então o
 * teste dá exatamente o mesmo resultado que o navegador.
 *
 * Corrige dois defeitos medidos no `WhisperStreamer` do whisper-lab:
 *  - "Sim."/"Não." (≈ 0,4 s de fala) eram descartados em silêncio porque o fechamento exigia 1 s
 *    de janela. Aqui o critério é o TEMPO DE FALA detectado (`minSpeechMs`), não a janela;
 *  - o ruído curto (tosse, porta) é descartado de forma explícita (`discarded`), não some sem rastro.
 */

import { acousticRms, SteadyNoiseTracker } from './voiceActivity.js';
import { VOICE_END_SILENCE_MS } from './voiceRuntimePolicy.js';

export type SegmenterOptions = {
  sampleRate: number;
  /** Áudio guardado ANTES da fala detectada, para não cortar o início da primeira palavra. */
  preRollMs: number;
  /** Silêncio que fecha a frase. */
  silenceMs: number;
  /** Fala mínima (tempo com voz) para a frase valer; abaixo disso é ruído. */
  minSpeechMs: number;
  /** Frase contínua mais longa que isso é cortada à força. */
  maxPhraseS: number;
  vadMultiplier: number;
  minRms: number;
};

export const DEFAULT_SEGMENTER: SegmenterOptions = {
  sampleRate: 16000,
  preRollMs: 400,
  silenceMs: VOICE_END_SILENCE_MS,
  minSpeechMs: 250,
  maxPhraseS: 15,
  vadMultiplier: 4,
  minRms: 0.006,
};

export type SegmenterEvent =
  | { type: 'speech-start' }
  | { type: 'phrase'; audio: Float32Array; speechMs: number; reason: 'silencio' | 'limite' | 'fim' }
  | { type: 'discarded'; speechMs: number; reason?: 'ruido' };

export class Segmenter {
  private readonly o: SegmenterOptions;
  private chunks: Float32Array[] = [];
  private buffered = 0;
  private clock = 0;
  private active = false;
  private lastVoiceClock = 0;
  private voicedSamples = 0;
  private noiseFloor = 0.004;
  private lastRms = 0;
  private continuation = false;
  private readonly steadyNoise = new SteadyNoiseTracker();

  constructor(options: Partial<SegmenterOptions> = {}) {
    this.o = { ...DEFAULT_SEGMENTER, ...options };
  }

  get speaking() {
    return this.active;
  }

  /** Descarta a fala em andamento ao silenciar, sem misturar trechos antes/depois da pausa. */
  reset() {
    this.chunks = []; this.buffered = 0; this.active = false;
    this.voicedSamples = 0; this.lastRms = 0; this.continuation = false;
    this.steadyNoise.reset();
  }

  get level() {
    return this.lastRms;
  }

  get threshold() {
    return Math.max(this.o.minRms, this.noiseFloor * this.o.vadMultiplier);
  }

  /** Duração da frase em andamento, em segundos. */
  get windowSeconds() {
    return this.active ? this.buffered / this.o.sampleRate : 0;
  }

  push(chunk: Float32Array): SegmenterEvent[] {
    if (!chunk.length) return [];
    const events: SegmenterEvent[] = [];
    const { sampleRate } = this.o;
    this.clock += chunk.length;
    this.chunks.push(chunk);
    this.buffered += chunk.length;

    const rms = acousticRms(chunk);
    this.lastRms = rms;
    const noise = this.steadyNoise.push(rms, chunk.length, sampleRate);
    if (noise && rms >= this.o.minRms) {
      this.noiseFloor = Math.max(this.noiseFloor, rms);
      if (this.active) {
        const speechMs = this.voicedSamples / sampleRate * 1000;
        this.chunks = []; this.buffered = 0; this.active = false;
        this.voicedSamples = 0; this.continuation = false;
        return [{ type: 'discarded', speechMs, reason: 'ruido' }];
      }
    }
    if (!this.active) this.noiseFloor = Math.min(0.05, Math.max(0.0005, this.noiseFloor * 0.97 + rms * 0.03));

    if (!noise && rms > this.threshold) {
      this.lastVoiceClock = this.clock;
      this.voicedSamples += chunk.length;
      if (!this.active) {
        this.active = true;
        events.push({ type: 'speech-start' });
      }
    }

    if (!this.active) {
      // Fora de uma frase guarda só o pré-roll: menos memória e menos silêncio indo ao modelo.
      const keep = Math.round((this.o.preRollMs / 1000) * sampleRate);
      while (this.chunks.length > 1 && this.buffered - this.chunks[0].length >= keep) {
        this.buffered -= this.chunks.shift()!.length;
      }
      return events;
    }

    if (this.clock - this.lastVoiceClock >= Math.round((this.o.silenceMs / 1000) * sampleRate)) {
      events.push(...this.close('silencio'));
    } else if (this.buffered >= Math.round(this.o.maxPhraseS * sampleRate)) {
      events.push(...this.close('limite'));
    }
    return events;
  }

  /** Fim da gravação: fecha a frase em andamento (se houver fala suficiente). */
  flush(): SegmenterEvent[] {
    return this.active ? this.close('fim') : [];
  }

  /** Áudio da frase em andamento (sem o silêncio do começo), para pedir texto parcial. */
  snapshot(): Float32Array | null {
    if (!this.active) return null;
    const audio = this.concat();
    const trimmed = this.trim(audio);
    return trimmed?.audio ?? null;
  }

  private concat() {
    const out = new Float32Array(this.buffered);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }

  /** Corta o silêncio das pontas deixando uma margem — janela só de ruído é onde o Whisper inventa frase. */
  private trim(audio: Float32Array): { audio: Float32Array } | null {
    const { sampleRate } = this.o;
    const frame = Math.max(1, Math.round(sampleRate * 0.02));
    const threshold = this.threshold;
    let first = -1;
    let last = -1;
    for (let i = 0; i + frame <= audio.length; i += frame) {
      if (acousticRms(audio.subarray(i, i + frame)) > threshold) {
        if (first < 0) first = i;
        last = i + frame;
      }
    }
    if (first < 0) return null;
    const start = Math.max(0, first - Math.round(sampleRate * 0.2));
    const end = Math.min(audio.length, last + Math.round(sampleRate * 0.25));
    return { audio: audio.slice(start, end) };
  }

  private close(reason: 'silencio' | 'limite' | 'fim'): SegmenterEvent[] {
    const speechMs = (this.voicedSamples / this.o.sampleRate) * 1000;
    const audio = this.concat();
    this.chunks = [];
    this.buffered = 0;
    // Após um corte técnico, segue dentro da mesma fala até a pausa, inclusive quando
    // o limite coincide exatamente com a última palavra.
    this.active = reason === 'limite';
    this.voicedSamples = 0;

    const continued = this.continuation;
    this.continuation = reason === 'limite';
    if (speechMs === 0 || (!continued && speechMs < this.o.minSpeechMs)) return [{ type: 'discarded', speechMs }];
    const trimmed = this.trim(audio);
    return trimmed ? [{ type: 'phrase', audio: trimmed.audio, speechMs, reason }] : [{ type: 'discarded', speechMs, reason: 'ruido' }];
  }
}
