import type { DictationMode } from './types';
import { BASE_GPU, TINY_FP16, type LocalVoiceProfile } from './localProfiles';
import { voiceServerLabel } from './serverLabel';

/** Servidor permanece o padrão. A escolha explícita é lembrada neste navegador. */
export type VoicePreference = 'servidor' | 'local' | 'misto';
const STORAGE_KEY = 'vel.voz';
const PROFILE_KEY = 'vel.voz.modelo';
export const VOICE_PREFERENCE_EVENT = 'vel:voice-preference';
const validPreference = (value: string | null): value is VoicePreference =>
  value === 'local' || value === 'servidor' || value === 'misto';

function readChoice(key: string, parameter: string): string | null {
  let fromUrl: string | null = null;
  try { fromUrl = new URLSearchParams(window.location.search).get(parameter); } catch { /* SSR */ }
  const valid = parameter === 'voz' ? validPreference(fromUrl) : fromUrl === 'tiny-fp16' || fromUrl === 'base';
  if (valid) {
    try { window.localStorage.setItem(key, fromUrl!); } catch { /* A URL funciona mesmo sem armazenamento. */ }
    return fromUrl;
  }
  try { return window.localStorage.getItem(key); } catch { return null; }
}

export function readVoicePreference(): VoicePreference {
  const choice = readChoice(STORAGE_KEY, 'voz');
  return validPreference(choice) ? choice : 'servidor';
}

export function readLocalVoiceProfile(): LocalVoiceProfile {
  return readChoice(PROFILE_KEY, 'vozModelo') === 'base' ? BASE_GPU : TINY_FP16;
}

export function writeVoicePreference(preference: VoicePreference): void {
  // Remove a escolha anterior da URL sem recarregar ou perder o currículo em edição.
  const url = new URL(window.location.href);
  url.searchParams.set('voz', preference);
  url.searchParams.set('vozModelo', 'tiny-fp16');
  window.history.replaceState(window.history.state, '', url);
  try {
    window.localStorage.setItem(STORAGE_KEY, preference);
    window.localStorage.setItem(PROFILE_KEY, 'tiny-fp16');
  } catch { /* A URL continua sendo a fonte da preferência. */ }
  window.dispatchEvent(new Event(VOICE_PREFERENCE_EVENT));
}

/** Verifica FP16 antes do download; existir navigator.gpu não basta. */
export async function probeLocalSupport(requireFp16 = false): Promise<{ ok: boolean; reason?: string }> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{
    isFallbackAdapter?: boolean; features?: { has(feature: string): boolean };
  } | null> } }).gpu;
  if (!gpu) return { ok: false, reason: 'Este navegador não oferece WebGPU para a voz local.' };
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter || adapter.isFallbackAdapter) return { ok: false, reason: 'Este aparelho não oferece uma GPU compatível com a voz local.' };
    if (requireFp16 && !adapter.features?.has('shader-f16')) return { ok: false, reason: 'A GPU deste navegador não oferece FP16 para o teste Tiny.' };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'Não consegui acessar a GPU para a voz local.' };
  }
}

export type ResolvedVoiceMode = {
  mode: DictationMode;
  localProfile?: LocalVoiceProfile;
  allowServerFallback: boolean;
  notice?: string;
  unavailable?: boolean;
};

export async function resolveMode(preference: VoicePreference, profile = readLocalVoiceProfile()): Promise<ResolvedVoiceMode> {
  if (preference === 'servidor') return { mode: 'server', allowServerFallback: true };
  const support = await probeLocalSupport(profile.precision === 'fp16');
  if (support.ok) return { mode: 'local', localProfile: profile, allowServerFallback: preference === 'misto' };
  if (preference === 'misto') return { mode: 'server', allowServerFallback: true, notice: `${support.reason} Usando ${voiceServerLabel()} no modo misto.` };
  return {
    mode: 'local', localProfile: profile, allowServerFallback: false, unavailable: true,
    notice: `${support.reason} Escolha voz=servidor ou voz=misto para usar ${voiceServerLabel()}.`,
  };
}
