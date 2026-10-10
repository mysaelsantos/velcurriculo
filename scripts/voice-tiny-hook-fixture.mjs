import React from 'react';
import { createRoot } from 'react-dom/client';
import VelVoiceCall from '../features/vel/VelVoiceCall';
import { DictationSession } from '../services/voice/dictationSession';
import '../features/vel/vel.css';

export function mountVoiceTinyFixture() {
  window.voiceTinyStarts = [];
  DictationSession.prototype.start = async function () {
    window.voiceTinyStarts.push(this.options);
    window.voiceTinyCallbacks = this.options.callbacks;
    this.options.callbacks.onState('listening');
  };
  const element = document.createElement('div'); document.body.replaceChildren(element);
  createRoot(element).render(React.createElement(VelVoiceCall, {
    value: '', onSend() {}, async onUtterance() {}, busy: false, dictationActive: false,
    enabled: true, contextKey: 1, expanded: false, levelRef: { current: 0 }, onActiveChange() {},
  }));
}
