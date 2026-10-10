import React, { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { VoiceDictation } from '../../hooks/useVoiceDictation';
import { readVoicePreference, readLocalVoiceProfile, writeVoicePreference, type VoicePreference } from '../../services/voice/voiceMode';
import { subscribeVoiceMeasurements, voiceMeasurements } from '../../services/voice/diagnostics';

/** Comparador opt-in; não aparece nem baixa pesos na visita normal ao site. */
export default function VoiceTestPanel({ voice }: { voice: VoiceDictation }) {
  const [enabled] = useState(() => new URLSearchParams(window.location.search).has('voz') || readVoicePreference() !== 'servidor');
  const [preference, setPreference] = useState(readVoicePreference);
  const [expanded, setExpanded] = useState(true);
  const measurements = useSyncExternalStore(subscribeVoiceMeasurements, voiceMeasurements);
  if (!enabled) return null;
  const prepared = [...measurements].reverse().find(item => item.phase === 'prepare');
  const final = [...measurements].reverse().find(item => item.phase === 'final');
  const preparing = voice.state === 'preparing';
  const active = voice.state === 'listening' || preparing;
  const profile = readLocalVoiceProfile();
  const change = (next: VoicePreference) => { writeVoicePreference(next); setPreference(next); voice.clearNotice(); };
  return createPortal(<aside aria-label="Teste de voz local" style={{
    position: 'fixed', right: 12, top: 145, width: 'min(280px, calc(100vw - 24px))', zIndex: 90,
    borderRadius: 20, padding: '12px 16px', background: '#fff', color: '#0f1729',
    boxShadow: '0 4px 24px #0f172920', fontSize: 13, lineHeight: 1.5,
  }}>
    <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}
      style={{ border: 0, background: 'transparent', color: 'inherit', font: 'inherit', fontWeight: 600, width: '100%', textAlign: 'left', cursor: 'pointer' }}>
      Teste de voz · {active ? voice.mode === 'local' ? 'Local' : 'Groq' : 'Microfone desligado'} {expanded ? '−' : '+'}
    </button>
    {expanded && <>
      <label style={{ display: 'block', marginTop: 8 }}>Transcrição
        <select aria-label="Motor de transcrição" value={preference} onChange={event => change(event.target.value as VoicePreference)}
          style={{ display: 'block', width: '100%', border: 0, borderRadius: 12, padding: 10, background: '#f1f3f7', color: 'inherit', font: 'inherit' }}>
          <option value="local">{profile.label} · somente local</option>
          <option value="misto">{profile.label} + Groq · misto</option>
          <option value="servidor">Groq · servidor</option>
        </select>
      </label>
      <p style={{ margin: '8px 0' }}>{preparing ? voice.progress === null ? 'Preparando o motor…' : `Baixando/preparando: ${voice.progress}%`
        : active ? 'Pode falar. A frase segue após a pausa.' : 'Escolha o motor e ligue o microfone.'}</p>
      {preference !== 'servidor' && <div>Pesos {profile.label}: aproximadamente {Math.round(profile.weightBytes / 1_000_000)} MB.</div>}
      {prepared && <div>Preparação ({prepared.profile}): {(prepared.elapsedMs / 1000).toFixed(2)} s{!prepared.success && ' · falhou'}</div>}
      {final && <div>Última transcrição ({final.profile}): {(final.elapsedMs / 1000).toFixed(2)} s{!final.success && ' · falhou'}</div>}
      <small>Tempos de preparação e transcrição; não incluem a pausa nem a edição no currículo.</small>
      {voice.notice && <p role="alert" style={{ margin: '8px 0 0', color: '#a33128' }}>{voice.notice}</p>}
    </>}
  </aside>, document.body);
}
