import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import VelViewToggle from '../features/vel/VelViewToggle.tsx';
import '../features/vel/vel.css';

export function mountViewToggleFixture() {
  function Fixture() {
    const [view, setView] = useState('cv');
    const [count, setCount] = useState(43);
    return React.createElement('main', { className: 'vel-root' },
      React.createElement(VelViewToggle, { view, count, unread: view !== 'chat', onSelect: setView }),
      React.createElement('button', { onClick: () => setCount(12345678) }, 'Aumentar contador'),
    );
  }
  createRoot(document.body.appendChild(document.createElement('div'))).render(React.createElement(Fixture));
}
