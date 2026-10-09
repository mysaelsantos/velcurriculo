import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import VoiceInput from '../features/vel/VoiceInput';
import { DictationSession } from '../services/voice/dictationSession';

export function mountConversationFixture() {
  window.sentVoiceTurns = [];
  DictationSession.prototype.start = async function () {
    window.voiceCallbacks = this.options.callbacks;
    if (window.delayVoiceStart) await new Promise(resolve => { window.releaseVoiceStart = resolve; });
    this.options.callbacks.onState('listening');
  };
  function Fixture() {
    const [busy, setBusy] = useState(false);
    const [contextKey, setContextKey] = useState(0);
    const [enabled, setEnabled] = useState(true);
    window.setVoiceBusy = setBusy;
    window.resetVoiceContext = () => setContextKey(key => key + 1);
    window.disableVoice = () => setEnabled(false);
    const onUtterance = async text => {
      if (window.rejectVoiceOnce) { window.rejectVoiceOnce = false; setBusy(true); return false; }
      window.sentVoiceTurns.push(text);
      if (window.delayVoiceAction) {
        window.delayVoiceAction = false;
        await new Promise(resolve => { window.releaseVoiceAction = resolve; });
      }
      return true;
    };
    return React.createElement('div', { className: 'vel-root', style: { position: 'relative', marginTop: 100 } },
      React.createElement(VoiceInput, { value: '', onChange() {}, onUtterance, responseBusy: busy, enabled, contextKey, label: 'Iniciar conversa por voz' }));
  }
  const root = document.createElement('div'); document.body.replaceChildren(root);
  const app = createRoot(root); app.render(React.createElement(Fixture));
  window.unmountVoiceFixture = () => app.unmount();
}
