import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Mic } from 'lucide-react';
import { readVoicePreference, readLocalVoiceProfile, writeVoicePreference, VOICE_PREFERENCE_EVENT, type VoicePreference } from '../../services/voice/voiceMode';
import { subscribeVoiceMeasurements, voiceMeasurements, subscribeVoiceTestStatus, voiceTestStatus } from '../../services/voice/diagnostics';
import './velIntentDiagnostics.css';

/** Somente dentro do card desenvolvedor; abrir este painel não liga o microfone. */
export default function VoiceTestPanel({ disabled = false, onContinue }: { disabled?: boolean; onContinue: () => void }) {
  const [preference, setPreference] = useState(readVoicePreference);
  const measurements = useSyncExternalStore(subscribeVoiceMeasurements, voiceMeasurements);
  const voice = useSyncExternalStore(subscribeVoiceTestStatus, voiceTestStatus);
  useEffect(() => {
    const update = () => setPreference(readVoicePreference());
    window.addEventListener(VOICE_PREFERENCE_EVENT, update);
    return () => window.removeEventListener(VOICE_PREFERENCE_EVENT, update);
  }, []);
  const prepared = [...measurements].reverse().find(item => item.phase === 'prepare');
  const final = [...measurements].reverse().find(item => item.phase === 'final');
  const preparing = voice.state === 'preparing';
  const active = voice.state === 'listening' || preparing;
  const profile = readLocalVoiceProfile();
  const change = (next: VoicePreference) => { if (!disabled) writeVoicePreference(next); };
  return <aside aria-label="Teste de voz" className="vel-intent-diagnostics vel-intent-embedded">
    <section className="vel-intent-panel">
      <header><span className="vel-intent-icon"><Mic size={22}/></span><div><strong>Teste de voz</strong><p>Compare os motores de transcrição no seu aparelho.</p></div></header>
      <label className="vel-intent-feedback">Motor de transcrição
        <select aria-label="Motor de transcrição" disabled={disabled} value={preference} onChange={event => change(event.target.value as VoicePreference)}>
          <option value="local">{profile.label} · somente local</option>
          <option value="misto">{profile.label} + Groq · misto</option>
          <option value="servidor">Groq · servidor</option>
        </select>
      </label>
      <p role="status">{preparing ? voice.progress === null ? 'Preparando o motor…' : `Baixando/preparando: ${voice.progress}%`
        : active ? `Microfone ativo · ${voice.mode === 'local' ? profile.label : 'Groq'}` : 'Microfone desligado.'}</p>
      {preference !== 'servidor' && <p>Pesos {profile.label}: aproximadamente {Math.round(profile.weightBytes / 1_000_000)} MB. O download começa ao ligar o microfone.</p>}
      <div className="vel-intent-details"><dl>
        <dt>Última preparação{prepared ? ` (${prepared.profile})` : ''}</dt><dd>{prepared ? `${(prepared.elapsedMs / 1000).toFixed(2)} s${!prepared.success ? ' · falhou' : ''}` : '—'}</dd>
        <dt>Última transcrição{final ? ` (${final.profile})` : ''}</dt><dd>{final ? `${(final.elapsedMs / 1000).toFixed(2)} s${!final.success ? ' · falhou' : ''}` : '—'}</dd>
      </dl><p>Os tempos não incluem a pausa nem a edição no currículo. As medições ficam nesta aba, sem guardar áudio ou frases.</p></div>
      <p className="vel-intent-note">Trocar o motor encerra a chamada atual. Volte à conversa e ligue o microfone para testar; depois reabra este card para conferir os tempos.</p>
      {voice.notice && <p role="alert" className="vel-intent-error">{voice.notice}</p>}
      <button type="button" className="vel-intent-primary" disabled={disabled} onClick={onContinue}>Voltar à conversa para testar</button>
    </section>
  </aside>;
}
