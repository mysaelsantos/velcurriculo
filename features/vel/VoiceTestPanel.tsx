import React, { useSyncExternalStore } from 'react';
import { Mic } from 'lucide-react';
import { subscribeVoiceMeasurements, voiceMeasurements, subscribeVoiceTestStatus, voiceTestStatus } from '../../services/voice/diagnostics';
import './velIntentDiagnostics.css';
import { VOICE_END_SILENCE_MS } from '../../shared/voiceRuntimePolicy';

/** Somente dentro do card desenvolvedor; abrir este painel não liga o microfone. */
export default function VoiceTestPanel({ disabled = false, onContinue }: { disabled?: boolean; onContinue: () => void }) {
  const measurements = useSyncExternalStore(subscribeVoiceMeasurements, voiceMeasurements);
  const voice = useSyncExternalStore(subscribeVoiceTestStatus, voiceTestStatus);
  const prepared = [...measurements].reverse().find(item => item.phase === 'prepare');
  const final = [...measurements].reverse().find(item => item.phase === 'final');
  const preparing = voice.state === 'preparing';
  const active = voice.state === 'listening' || preparing;
  return <aside aria-label="Teste de voz" className="vel-intent-diagnostics vel-intent-embedded">
    <section className="vel-intent-panel">
      <header><span className="vel-intent-icon"><Mic size={22}/></span><div><strong>Teste de voz</strong><p>Transcrição pelo Groq · Whisper Large V3 Turbo.</p></div></header>
      <p role="status">{preparing ? 'Preparando o microfone…' : active ? 'Microfone ativo · Groq' : 'Microfone desligado.'}</p>
      <div className="vel-intent-details"><dl>
        <dt>Pausa para encerrar a fala</dt><dd>{VOICE_END_SILENCE_MS} ms</dd>
        <dt>Última preparação{prepared ? ` (${prepared.profile})` : ''}</dt><dd>{prepared ? `${(prepared.elapsedMs / 1000).toFixed(2)} s${!prepared.success ? ' · falhou' : ''}` : '—'}</dd>
        <dt>Última transcrição{final ? ` (${final.profile})` : ''}</dt><dd>{final ? `${(final.elapsedMs / 1000).toFixed(2)} s${!final.success ? ' · falhou' : ''}` : '—'}</dd>
      </dl><p>Os tempos não incluem a pausa nem a edição no currículo. As medições ficam nesta aba, sem guardar áudio ou frases.</p></div>
      <p className="vel-intent-note">Volte à conversa e ligue o microfone para testar; depois reabra este card para conferir os tempos.</p>
      {voice.notice && <p role="alert" className="vel-intent-error">{voice.notice}</p>}
      <button type="button" className="vel-intent-primary" disabled={disabled} onClick={onContinue}>Voltar à conversa para testar</button>
    </section>
  </aside>;
}
