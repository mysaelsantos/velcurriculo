// Fixture de integração servido somente pelo Vite durante a suíte de navegador.
import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useVoiceDictation } from '../hooks/useVoiceDictation';
import { DictationSession } from '../services/voice/dictationSession';

export function mountDictationFixture() {
  DictationSession.prototype.start = async function () {
    window.voiceCallbacks = this.options.callbacks;
    this.options.callbacks.onState('listening');
  };
  DictationSession.prototype.cancel = function () { this.options.callbacks.onState('idle'); };
  function Fixture() {
    const [value, setValue] = useState('Atuo em São Paulo');
    const textareaRef = useRef(null);
    const voice = useVoiceDictation({ value, onChange: setValue, textareaRef, maxLength: 100 });
    return React.createElement('div', { style: { position: 'relative' } },
      React.createElement('textarea', { ref: textareaRef, value, onChange: event => setValue(event.target.value), 'aria-label': 'Ditado integrado', style: { width: 300, height: 120, font: '16px/22px Arial', padding: 10 } }),
      React.createElement('button', { onPointerDown: event => event.preventDefault(), onClick: voice.toggle }, 'Microfone'),
      React.createElement('output', null, voice.state));
  }
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  createRoot(root).render(React.createElement(Fixture));
}
