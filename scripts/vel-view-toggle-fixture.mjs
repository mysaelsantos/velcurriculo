import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import VelViewToggle from '../features/vel/VelViewToggle.tsx';
import '../features/vel/vel.css';

export function mountViewToggleFixture() {
  function Fixture() {
    const [view, setView] = useState('cv');
    return React.createElement('main', { className: 'vel-root' },
      React.createElement('div', { style: { position: 'absolute', top: 80, left: 0, right: 0, height: 44, fontSize: 18, overflow: 'hidden' } }, 'TEXTO ATRÁS DO VIDRO · '.repeat(15)),
      React.createElement('div', { className: 'vel-view-toggle', style: { display: 'flex', justifyContent: 'center', marginTop: 80, position: 'relative' } }, React.createElement(VelViewToggle, { view, onSelect: setView })),
    );
  }
  createRoot(document.body.appendChild(document.createElement('div'))).render(React.createElement(Fixture));
}
