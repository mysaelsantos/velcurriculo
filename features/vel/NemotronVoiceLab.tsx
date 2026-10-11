import React, { useEffect, useRef, useState } from 'react';
import { startCapture, type CaptureHandle } from '../../services/voice/capture';
import { NemotronLabStream, type NemotronResult } from '../../services/voice/nemotronLab';

export default function NemotronVoiceLab() {
  const [backend, setBackend] = useState<'cpu' | 'vulkan'>('cpu');
  const [state, setState] = useState<'idle' | 'preparing' | 'listening' | 'finishing'>('idle');
  const [notice, setNotice] = useState('');
  const [partial, setPartial] = useState('');
  const [results, setResults] = useState<NemotronResult[]>([]);
  const session = useRef<{ stream: NemotronLabStream; capture?: CaptureHandle; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const cancel = () => {
    const current = session.current; session.current = null;
    if (current?.timer) clearTimeout(current.timer);
    current?.stream.dispose(); void current?.capture?.stop();
  };
  useEffect(() => {
    const hidden = () => { if (document.hidden) { cancel(); setState('idle'); setPartial(''); } };
    document.addEventListener('visibilitychange', hidden);
    return () => { document.removeEventListener('visibilitychange', hidden); cancel(); };
  }, []);
  async function stop() {
    const current = session.current;
    if (!current) return;
    setState('finishing'); if (current.timer) clearTimeout(current.timer);
    await current.capture?.stop(); await current.stream.finish();
    if (session.current === current) { session.current = null; setPartial(''); setState('idle'); }
  }
  async function start() {
    if (session.current) return;
    setNotice(''); setPartial(''); setState('preparing');
    const current = { stream: null as unknown as NemotronLabStream, capture: undefined as CaptureHandle | undefined, timer: undefined as ReturnType<typeof setTimeout> | undefined };
    const active = () => session.current === current;
    current.stream = new NemotronLabStream(backend, {
      partial: text => { if (active()) setPartial(text); },
      final: result => { if (active()) setResults(previous => [...previous.slice(-19), result]); },
      error: message => { if (active()) { cancel(); setNotice(message); setPartial(''); setState('idle'); } },
    });
    session.current = current;
    try {
      await current.stream.prepare();
      if (!active()) return;
      const capture = await startCapture(chunk => { if (active()) current.stream.push(chunk); }, undefined,
        () => { if (active()) { cancel(); setNotice('O microfone foi desconectado.'); setState('idle'); } });
      if (!active()) { await capture.stop(); return; }
      current.capture = capture; setState('listening');
      current.timer = setTimeout(() => { if (active()) { void stop(); } }, 90000);
    } catch (error) {
      if (active()) { cancel(); setState('idle'); setNotice(error instanceof Error ? error.message : 'Não consegui iniciar o teste.'); }
    }
  }
  return <section aria-label="Nemotron no notebook" className="vel-intent-details">
    <strong>Nemotron 3.5 · português brasileiro</strong>
    <p>Transcrição contínua no notebook. Este teste mostra o texto reconhecido e não altera o currículo. O áudio não é salvo nem enviado ao Groq.</p>
    <label className="vel-intent-feedback">Processamento
      <select aria-label="Backend Nemotron" value={backend} disabled={state !== 'idle'} onChange={event => { setBackend(event.target.value as 'cpu' | 'vulkan'); setResults([]); setNotice(''); }}>
        <option value="cpu">CPU · 8 threads</option><option value="vulkan">GPU AMD · Vulkan</option>
      </select>
    </label>
    <button type="button" className="vel-intent-primary" disabled={state === 'finishing'} onClick={() => {
      if (state === 'preparing') { cancel(); setState('idle'); }
      else if (state === 'listening') void stop(); else void start();
    }}>{state === 'preparing' ? 'Cancelar preparação' : state === 'listening' ? 'Parar teste' : state === 'finishing' ? 'Terminando a última frase…' : 'Testar microfone com Nemotron'}</button>
    <p role="status">{state === 'listening' ? 'Ouvindo · fale uma frase e faça uma pausa.' : state === 'preparing' ? 'Conectando ao motor…' : 'Microfone desligado.'}</p>
    {partial && <p aria-live="polite">{partial} …</p>}
    {notice && <p role="alert" className="vel-intent-error">{notice}</p>}
    {results.map((result, index) => <div key={index}><p>{result.text}</p><small>Após parar de falar: {(result.afterSpeechMs / 1000).toFixed(2)} s · finalização após a pausa: {(result.finalizeMs / 1000).toFixed(2)} s</small></div>)}
    <p>Teste limitado a 90 segundos. Resultados ficam apenas neste card; baixar ou preparar o modelo não entra no tempo da frase.</p>
  </section>;
}
