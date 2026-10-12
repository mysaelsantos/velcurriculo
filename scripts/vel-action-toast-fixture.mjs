import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import VelActionToast from '../features/vel/VelActionToast.tsx';
import '../features/vel/vel.css';

export function mountActionToastFixture() {
  function Fixture() {
    const [toast, setToast] = useState(null), [session, setSession] = useState(1);
    window.toastFixture = {
      show: text => setToast({ text, action: { label: 'Desfazer', type: 'undo' } }),
      hide: () => setToast(null),
      reset: () => { setToast(null); setSession(s => s + 1); },
    };
    return React.createElement('main', { className: 'vel-root', style: { position: 'fixed', inset: 0, background: '#eef0f4' } },
      React.createElement('div', { style: { position: 'absolute', inset: '0 12px', fontSize: 20, lineHeight: '24px', overflow: 'hidden', background: '#fff' } }, 'CURRÍCULO · TEXTO PARA CONFERIR O BLUR · '.repeat(250)),
      React.createElement('div', { style: { position: 'absolute', left: 12, right: 12, bottom: 100, height: 0, zIndex: 9 } },
        React.createElement(VelActionToast, { key: session, toast, active: !!toast, onOpen: () => { window.toastOpens = (window.toastOpens || 0) + 1; }, onAction: () => { window.toastActions = (window.toastActions || 0) + 1; } }),
      ),
    );
  }
  createRoot(document.body.appendChild(document.createElement('div'))).render(React.createElement(Fixture));
}
