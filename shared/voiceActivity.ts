/** Energy above the DC offset. A stuck/non-finite microphone buffer is not speech. */
export function acousticRms(samples: Float32Array): number {
  if (!samples.length) return 0;
  let sum = 0, squares = 0;
  for (const sample of samples) {
    if (!Number.isFinite(sample)) return 0;
    sum += sample; squares += sample * sample;
  }
  return Math.sqrt(Math.max(0, squares / samples.length - (sum / samples.length) ** 2));
}

export const STEADY_NOISE_SECONDS = 3;
/** Conservative noise heuristic, not a probability or a replacement for speech recognition. */
export const steadyEnergy = (mean: number, variance: number) => mean > 0 && Math.sqrt(Math.max(0, variance)) / mean < 0.08;

/** A sustained flat envelope (fan/hum/static) must not produce a new 15 s request forever. */
export class SteadyNoiseTracker {
  private frames: Array<{ energy: number; samples: number }> = [];
  private samples = 0;
  private sum = 0;
  private squares = 0;

  reset() { this.frames = []; this.samples = 0; this.sum = 0; this.squares = 0; }

  push(energy: number, samples: number, sampleRate: number): boolean {
    const keep = STEADY_NOISE_SECONDS * sampleRate;
    this.frames.push({ energy, samples }); this.samples += samples;
    this.sum += energy * samples; this.squares += energy * energy * samples;
    while (this.frames.length > 1 && this.samples - this.frames[0].samples >= keep) {
      const first = this.frames.shift()!; this.samples -= first.samples;
      this.sum -= first.energy * first.samples; this.squares -= first.energy * first.energy * first.samples;
    }
    if (this.samples < keep || this.frames.length < 12) return false;
    const mean = this.sum / this.samples;
    return steadyEnergy(mean, this.squares / this.samples - mean * mean);
  }
}
