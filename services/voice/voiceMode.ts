import type { DictationMode } from './types';

/**
 * Qual modo de ditado usar.
 *
 * PADRÃO = servidor. Motivo (medido, whisper-lab/VERIFICACAO-2026-10-07.md): o Whisper local em
 * WASM de 1 thread — o que o site tem, sem COOP/COEP — não produziu texto a tempo, e os modelos
 * `tiny`/`base` erram palavras do domínio ("corrículo"). O servidor usa o `large-v3-turbo`, não
 * pesa no aparelho e funciona em qualquer navegador.
 *
 * O modo local é OPT-IN, para quem quer o texto aparecendo ao vivo e o áudio dentro do aparelho:
 *   ?voz=local      liga e lembra a escolha (localStorage)
 *   ?voz=servidor   volta ao padrão
 * e exige uma GPU com WebGPU; sem ela cai sozinho para o servidor.
 */
export type VoicePreference = 'servidor' | 'local';

const STORAGE_KEY = 'vel.voz';

export function readVoicePreference(): VoicePreference {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('voz');
    if (fromUrl === 'local' || fromUrl === 'servidor') {
      window.localStorage.setItem(STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    return window.localStorage.getItem(STORAGE_KEY) === 'local' ? 'local' : 'servidor';
  } catch {
    return 'servidor'; // armazenamento bloqueado (navegação privativa etc.)
  }
}

/** O aparelho tem uma GPU utilizável pelo Whisper local? (`'gpu' in navigator` não basta: o adaptador pode não existir.) */
export async function probeLocalSupport(): Promise<{ ok: boolean; reason?: string }> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ isFallbackAdapter?: boolean } | null> } }).gpu;
  if (!gpu) return { ok: false, reason: 'Este navegador não tem WebGPU para a voz local; usando o servidor.' };
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter || adapter.isFallbackAdapter) return { ok: false, reason: 'Este aparelho não tem GPU compatível com a voz local; usando o servidor.' };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'Não consegui usar a GPU para a voz local; usando o servidor.' };
  }
}

export async function resolveMode(preference: VoicePreference): Promise<{ mode: DictationMode; notice?: string }> {
  if (preference !== 'local') return { mode: 'server' };
  const support = await probeLocalSupport();
  return support.ok ? { mode: 'local' } : { mode: 'server', notice: support.reason };
}
