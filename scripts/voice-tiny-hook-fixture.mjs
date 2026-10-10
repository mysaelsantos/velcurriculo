import React from 'react';
import { createRoot } from 'react-dom/client';
import VelVoiceCall from '../features/vel/VelVoiceCall';
import VelWorkspaceCard from '../features/vel/VelWorkspaceCard';
import { emptyResume } from '../features/vel/velModel';
import { recordVoiceMeasurement } from '../services/voice/diagnostics';
import { DictationSession } from '../services/voice/dictationSession';
import '../features/vel/vel.css';

export function mountVoiceTinyFixture() {
  window.voiceTinyStarts = [];
  window.recordVoiceTinyMeasurement = recordVoiceMeasurement;
  DictationSession.prototype.start = async function () {
    window.voiceTinyStarts.push(this.options);
    window.voiceTinyCallbacks = this.options.callbacks;
    this.options.callbacks.onState('listening');
  };
  const element = document.createElement('div'); document.body.replaceChildren(element);
  function Fixture() {
    const [open, setOpen] = React.useState(false);
    const [expiresAt, setExpiresAt] = React.useState(Date.now() + 60_000);
    window.expireVoiceAccess = () => setExpiresAt(Date.now() - 1);
    return React.createElement(React.Fragment, null,
      React.createElement('button', { onClick: () => setOpen(true) }, 'Abrir modo desenvolvedor'),
      open && React.createElement('div', { style: { width: 'min(480px, calc(100vw - 32px))', padding: 16, boxSizing: 'border-box', overflow: 'hidden' } },
        React.createElement(VelWorkspaceCard, { access: { expiresAt }, resume: emptyResume(), onClose: () => setOpen(false) })),
      React.createElement(VelVoiceCall, {
    value: '', onSend() {}, async onUtterance() {}, busy: false, dictationActive: false,
    enabled: true, contextKey: 1, expanded: false, levelRef: { current: 0 }, onActiveChange() {},
      }));
  }
  createRoot(element).render(React.createElement(Fixture));
}
