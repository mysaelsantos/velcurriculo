import type { DictationMode, DictationState } from './types';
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
/** Estado da chamada atual, sem áudio ou transcrição. O card não cria outra captura. */
export type VoiceTestStatus = {
  state: DictationState;
  mode: DictationMode;
  progress: number | null;
  notice: string | null;
};
const idleStatus: VoiceTestStatus = { state: 'idle', mode: 'server', progress: null, notice: null };
let status = idleStatus;
let statusOwner: symbol | null = null;
const statusListeners = new Set<() => void>();
export const voiceTestStatus = () => status;
export function publishVoiceTestStatus(owner: symbol, next: VoiceTestStatus): void {
  statusOwner = owner;
  if (status.state === next.state && status.mode === next.mode && status.progress === next.progress && status.notice === next.notice) return;
  status = { ...next };
  for (const listener of statusListeners) listener();
}
export function releaseVoiceTestStatus(owner: symbol): void {
  if (statusOwner !== owner) return;
  statusOwner = null;
  status = idleStatus;
  for (const listener of statusListeners) listener();
}
export function subscribeVoiceTestStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => { statusListeners.delete(listener); };
}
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
