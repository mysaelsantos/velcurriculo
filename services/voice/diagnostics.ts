/** Medições da aba, sem áudio, transcrição ou dados do currículo. */
export type VoiceMeasurement = {
  session: number;
  phase: 'prepare' | 'final';
  provider: 'local' | 'server';
  profile: string;
  elapsedMs: number;
  success: boolean;
};
let sequence = 0;
let measurements: readonly VoiceMeasurement[] = [];
const listeners = new Set<() => void>();
export const nextVoiceSession = () => ++sequence;
export const voiceMeasurements = () => measurements;
export function recordVoiceMeasurement(measurement: VoiceMeasurement): void {
  measurements = [...measurements.slice(-99), { ...measurement, elapsedMs: Math.round(measurement.elapsedMs) }];
  for (const listener of listeners) listener();
}
export function subscribeVoiceMeasurements(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
