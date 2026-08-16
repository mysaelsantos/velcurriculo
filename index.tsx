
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

const boot = isUserPortalRoute
  ? import('./components/portal/UserPortal').then(module => module.default)
  : import('./App').then(module => module.default);

boot.then(Component => {
  root.render(
    <React.StrictMode>
      <Component />
    </React.StrictMode>
  );
});
