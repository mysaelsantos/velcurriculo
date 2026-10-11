/// <reference types="vite/client" />
/** Public label only; connection details and authentication stay on the server. */
export const LOCAL_NOTEBOOK_BUILD = import.meta.env?.VITE_VEL_VOICE_SERVER === 'notebook';
export function isNotebookVoiceServer(): boolean {
  if (LOCAL_NOTEBOOK_BUILD) return true;
  try { return window.sessionStorage.getItem('vel.voz.servidor') === 'notebook'; } catch { return false; }
}
export function voiceServerLabel(): string {
  return isNotebookVoiceServer() ? 'Notebook · Whisper Turbo' : 'Groq';
}
export function selectVoiceServer(server: 'groq' | 'notebook'): void {
  window.sessionStorage.setItem('vel.voz.servidor', server);
  window.dispatchEvent(new Event('vel:voice-preference'));
}
