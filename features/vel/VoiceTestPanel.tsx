import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Mic } from 'lucide-react';
import { readVoicePreference, readLocalVoiceProfile, writeVoicePreference, VOICE_PREFERENCE_EVENT, type VoicePreference } from '../../services/voice/voiceMode';
import { subscribeVoiceMeasurements, voiceMeasurements, subscribeVoiceTestStatus, voiceTestStatus } from '../../services/voice/diagnostics';
import './velIntentDiagnostics.css';
import { voiceServerLabel, isNotebookVoiceServer, selectVoiceServer, LOCAL_NOTEBOOK_BUILD } from '../../services/voice/serverLabel';

/** Somente dentro do card desenvolvedor; abrir este painel não liga o microfone. */
export default function VoiceTestPanel({ disabled = false, onContinue }: { disabled?: boolean; onContinue: () => void }) {
  const [preference, setPreference] = useState(readVoicePreference);
  const [server, setServer] = useState(() => isNotebookVoiceServer() ? 'notebook' : 'groq');
  const [selectionError, setSelectionError] = useState('');
  const measurements = useSyncExternalStore(subscribeVoiceMeasurements, voiceMeasurements);
  const voice = useSyncExternalStore(subscribeVoiceTestStatus, voiceTestStatus);
  useEffect(() => {
    const update = () => { setPreference(readVoicePreference()); setServer(isNotebookVoiceServer() ? 'notebook' : 'groq'); };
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
      {!LOCAL_NOTEBOOK_BUILD && <label className="vel-intent-feedback">Servidor de voz
        <select aria-label="Servidor de voz" value={server} disabled={disabled} onChange={event => {
          if (disabled) return;
          try { selectVoiceServer(event.target.value as 'groq' | 'notebook'); writeVoicePreference('servidor'); setSelectionError(''); }
          catch { setSelectionError('Não consegui guardar a escolha nesta aba. Permita o armazenamento para testar o notebook.'); }
        }}>
          <option value="groq">Groq</option><option value="notebook">Notebook · Whisper Turbo</option>
        </select>
      </label>}
      {server === 'notebook' && <p>O notebook precisa permanecer ligado e conectado. Em produção, o teste exige acesso desenvolvedor válido; se expirar, envie o código novamente. Falhas não enviam o áudio ao Groq.</p>}
      {selectionError && <p role="alert" className="vel-intent-error">{selectionError}</p>}
      <label className="vel-intent-feedback">Motor de transcrição
        <select aria-label="Motor de transcrição" disabled={disabled} value={preference} onChange={event => change(event.target.value as VoicePreference)}>
          <option value="local">{profile.label} · somente local</option>
          <option value="misto">{profile.label} + {voiceServerLabel()} · misto</option>
          <option value="servidor">{voiceServerLabel()} · servidor</option>
        </select>
      </label>
      <p role="status">{preparing ? voice.progress === null ? 'Preparando o motor…' : `Baixando/preparando: ${voice.progress}%`
        : active ? `Microfone ativo · ${voice.mode === 'local' ? profile.label : voiceServerLabel()}` : 'Microfone desligado.'}</p>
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
