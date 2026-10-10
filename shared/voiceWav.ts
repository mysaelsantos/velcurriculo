import { STEADY_NOISE_SECONDS, steadyEnergy } from './voiceActivity.js';

/**
 * WAV PCM 16 bits mono — formato que o Whisper (e o Groq) aceitam sem conversão — e base64.
 * Puro (sem DOM): serve ao navegador, ao servidor e aos testes.
 */

/** Float32 [-1, 1] → WAV PCM16 mono com cabeçalho de 44 bytes. */
export function encodeWavPcm16(samples: Float32Array, sampleRate = 16000): Uint8Array {
  const dataBytes = samples.length * 2;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);
  const tag = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  tag(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return out;
}

/** Bytes → base64, em blocos (o `String.fromCharCode(...grande)` estoura a pilha). */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export type WavStats = { sampleRate: number; durationS: number; rms: number; activeRatio: number; steadyNoise: boolean };

/**
 * Lê um WAV PCM16 mono e mede a energia: duração, RMS geral e a fração de janelas de 20 ms com
 * energia de fala. Serve para NÃO enviar silêncio ao provedor — o Groq devolve texto inventado
 * ("E aí") com `no_speech_prob = 0` quando recebe silêncio digital, então a métrica dele não
 * protege. Devolve `null` se não for um WAV PCM16 que a gente entenda.
 */
export function wavStats(bytes: Uint8Array, activeRms = 0.012): WavStats | null {
  if (bytes.length < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (text(0) !== 'RIFF' || text(8) !== 'WAVE') return null;

  let offset = 12;
  let rate = 0;
  let channels = 0;
  let bits = 0;
  let dataStart = -1;
  let dataSize = 0;
  while (offset + 8 <= bytes.length) {
    const id = text(offset);
    const size = view.getUint32(offset + 4, true);
    if (id === 'fmt ') {
      channels = view.getUint16(offset + 10, true);
      rate = view.getUint32(offset + 12, true);
      bits = view.getUint16(offset + 22, true);
    }
    if (id === 'data') {
      dataStart = offset + 8;
      dataSize = Math.min(size, bytes.length - dataStart);
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (dataStart < 0 || bits !== 16 || channels < 1 || !rate) return null;

  const frames = Math.floor(dataSize / (2 * channels));
  if (frames === 0) return { sampleRate: rate, durationS: 0, rms: 0, activeRatio: 0, steadyNoise: false };

  const window = Math.max(1, Math.round(rate * 0.02));
  let sumSquares = 0;
  let windows = 0;
  let active = 0;
  let windowSum = 0;
  let windowMean = 0;
  let windowCount = 0;
  let energySum = 0, energySquares = 0;
  for (let i = 0; i < frames; i += 1) {
    const sample = view.getInt16(dataStart + i * 2 * channels, true) / 32768;
    sumSquares += sample * sample;
    windowSum += sample * sample;
    windowMean += sample;
    windowCount += 1;
    if (windowCount === window) {
      windows += 1;
      const energy = Math.sqrt(Math.max(0, windowSum / windowCount - (windowMean / windowCount) ** 2));
      if (energy > activeRms) { active += 1; energySum += energy; energySquares += energy * energy; }
      windowSum = 0;
      windowMean = 0;
      windowCount = 0;
    }
  }
  const mean = active ? energySum / active : 0;
  return { sampleRate: rate, durationS: frames / rate, rms: Math.sqrt(sumSquares / frames), activeRatio: windows ? active / windows : 0,
    steadyNoise: active * window / rate >= STEADY_NOISE_SECONDS && active / windows > 0.8 && steadyEnergy(mean, energySquares / active - mean * mean) };
}
