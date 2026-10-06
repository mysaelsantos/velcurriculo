
import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/700.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './index.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);

const hash = window.location.hash;
const pathname = window.location.pathname;
const hostname = window.location.hostname.toLowerCase();
const isUserPortalRoute =
  hostname.startsWith('app.') ||
  hash === '#/portal' ||
  hash.startsWith('#/portal/') ||
  hash.startsWith('#/portal?') ||
  hash === '#/app' ||
  hash.startsWith('#/app/') ||
  hash.startsWith('#/app?') ||
  pathname === '/portal' ||
  pathname.startsWith('/portal/');

// Interface Vel (nova): `?ui=vel` liga e lembra neste navegador, `?ui=classic` desliga.
// Rotas com hash (#/perfil, #/admin...) seguem no app clássico.
const uiParam = new URLSearchParams(window.location.search).get('ui');
try {
  if (uiParam === 'vel') localStorage.setItem('vel:ui', 'vel');
  if (uiParam === 'classic') localStorage.removeItem('vel:ui');
} catch { /* armazenamento indisponível */ }
const wantsVel = uiParam === 'vel' || (uiParam !== 'classic' && (() => {
  try { return localStorage.getItem('vel:ui') === 'vel'; } catch { return false; }
})());
// Link de parceiro com cupom (#/?cupom=CODIGO ou #/cupom=CODIGO) também abre a Vel.
const isCouponLink = /^#\/?\??cupom=/i.test(hash);
const isVelRoute = wantsVel && !isUserPortalRoute && (hash === '' || hash === '#' || hash === '#/' || isCouponLink);

const boot = isUserPortalRoute
  ? import('./components/portal/UserPortal').then(module => module.default)
  : isVelRoute
    ? import('./features/vel/VelApp').then(module => module.default)
    : import('./App').then(module => module.default);

boot.then(Component => {
  root.render(
    <React.StrictMode>
      <Component />
    </React.StrictMode>
  );
});
