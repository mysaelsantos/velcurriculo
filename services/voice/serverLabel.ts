/// <reference types="vite/client" />
/** Public label only; connection details and authentication stay on the server. */
export const LOCAL_NOTEBOOK_BUILD = false;
export function isNotebookVoiceServer(): boolean {
  return false;
}
export function voiceServerLabel(): string {
  return 'Groq';
}
export function selectVoiceServer(server: 'groq' | 'notebook'): void {
  try { window.sessionStorage.setItem('vel.voz.servidor', 'groq'); } catch { /* Groq does not require storage. */ }
  window.dispatchEvent(new Event('vel:voice-preference'));
}
