import { LinearResampler } from '../../shared/voiceResample';
import { VoiceError } from './types';

/**
 * Microfone → PCM mono 16 kHz, em blocos de 1024 amostras, pelo AudioWorklet (`/pcm-worklet.js`).
 *
 * Pede um AudioContext a 16 kHz (sem reamostrar). Se o navegador recusar essa taxa — ou a ligação
 * do microfone nela —, refaz o contexto na taxa padrão e reamostra em software: um Firefox/Safari que
 * não aceite 16 kHz continua funcionando em vez de quebrar (risco não verificado em aparelho real).
 */
export type CaptureHandle = { stop(): Promise<void>; contextRate: number; setMuted?(muted: boolean): void };

const micErrorMessage = (error: unknown) => {
  const name = (error as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Permita o microfone no navegador para ditar.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Não encontrei um microfone neste aparelho.';
  if (name === 'NotReadableError') return 'O microfone está em uso por outro aplicativo.';
  return 'Não consegui abrir o microfone.';
};

export const captureSupported = () => (
  typeof window !== 'undefined'
  && window.isSecureContext
  && Boolean(navigator.mediaDevices?.getUserMedia)
  && typeof AudioContext !== 'undefined'
  && typeof AudioWorkletNode !== 'undefined'
);

export async function startCapture(onChunk: (pcm16k: Float32Array) => void, workletUrl = '/pcm-worklet.js', onInterrupted?: () => void): Promise<CaptureHandle> {
  if (!captureSupported()) throw new VoiceError('Este navegador não permite ditar por voz (precisa de HTTPS e microfone).');

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    throw new VoiceError(micErrorMessage(error));
  }

  const build = async (rate?: number) => {
    const ctx = rate ? new AudioContext({ sampleRate: rate }) : new AudioContext();
    try {
      await ctx.audioWorklet.addModule(workletUrl);
      const source = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, 'pcm-capture');
      const resampler = new LinearResampler(ctx.sampleRate, 16000);
      node.port.onmessage = (event: MessageEvent<Float32Array>) => onChunk(resampler.process(event.data));
      // O grafo precisa chegar ao destino para o worklet rodar; ganho 0 evita eco.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      source.connect(node);
      node.connect(mute);
      mute.connect(ctx.destination);
      await ctx.resume();
      return { ctx, source, node, mute };
    } catch (error) {
      await ctx.close().catch(() => undefined);
      throw error;
    }
  };

  let parts: Awaited<ReturnType<typeof build>>;
  try {
    parts = await build(16000);
  } catch {
    try {
      parts = await build();
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      throw new VoiceError('Não consegui iniciar a captura de áudio neste navegador.');
    }
  }

  let stopped = false;
  const onEnded = () => { if (!stopped) onInterrupted?.(); };
  stream.getAudioTracks().forEach(track => track.addEventListener('ended', onEnded));
  return {
    contextRate: parts.ctx.sampleRate,
    setMuted(muted) {
      if (!stopped) stream.getAudioTracks().forEach(track => { track.enabled = !muted; });
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      stream.getAudioTracks().forEach(track => track.removeEventListener('ended', onEnded));
      parts.node.port.onmessage = null;
      try {
        parts.node.disconnect();
        parts.source.disconnect();
        parts.mute.disconnect();
      } catch { /* já desconectado */ }
      stream.getTracks().forEach((track) => track.stop());
      await parts.ctx.close().catch(() => undefined);
    },
  };
}
