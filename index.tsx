
import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/700.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import './index.css';
import { velAccountRoute } from './features/vel/velRoutes';
import { installFocusRingFade } from './services/focusRingFade';
import { installRoundedCarets } from './services/roundedCaret';
import PublicInformationBoundary from './features/public/PublicInformationBoundary';

installFocusRingFade();
installRoundedCarets();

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
  pathname.replace(/\/$/, '') === '/auth/callback' ||
  hash === '#/portal' ||
  hash.startsWith('#/portal/') ||
  hash.startsWith('#/portal?') ||
  hash === '#/app' ||
  hash.startsWith('#/app/') ||
  hash.startsWith('#/app?') ||
  pathname === '/portal' ||
  pathname.startsWith('/portal/');

// Interface Vel: padrao nos dominios dos clientes. `?ui=classic` volta para o editor
// clássico e fica lembrado neste navegador; `?ui=vel` desfaz.
//
// So vale nestes hosts: a mesma build atende admin.*, os sites publicos *.velcurriculo.com.br
// e app.*, que tambem abrem na raiz sem hash e sao escolhidos pelo dominio dentro do App.
// A conta acompanha a interface escolhida; as rotas administrativas seguem no App.
const VEL_DEFAULT_HOSTS = new Set(['velcurriculo.com.br', 'www.velcurriculo.com.br', 'localhost', '127.0.0.1']);
const VEL_OPT_IN_HOSTS = new Set([...VEL_DEFAULT_HOSTS, 'teste.velcurriculo.com.br']);
const uiParam = new URLSearchParams(window.location.search).get('ui');
const storedUi = (() => {
  try {
    if (uiParam === 'vel' || uiParam === 'classic') localStorage.setItem('vel:ui', uiParam);
    return localStorage.getItem('vel:ui');
  } catch {
    return null; // armazenamento indisponível: vale o padrão do host
  }
})();
const wantsVel = VEL_OPT_IN_HOSTS.has(hostname) && (
  uiParam === 'vel' || uiParam === 'classic'
    ? uiParam === 'vel'
    : storedUi === 'vel' || storedUi === 'classic'
      ? storedUi === 'vel'
      : VEL_DEFAULT_HOSTS.has(hostname)
);
// Link de parceiro com cupom (#/?cupom=CODIGO ou #/cupom=CODIGO) também abre a Vel.
const isCouponLink = /^#\/?\??cupom=/i.test(hash);
// Link "continuar pelo site" do bot do WhatsApp (#continuar=CODIGO): so a Vel sabe abrir, entao
// ele abre a Vel mesmo para quem escolheu o editor classico neste navegador.
const isWhatsappLink = /^#continuar=/.test(hash) && VEL_OPT_IN_HOSTS.has(hostname);
// Com o site ja aberto na mesma aba, trocar so o "#" nao recarrega a pagina: recarrega aqui
// para a Vel ler o codigo (no clique vindo do WhatsApp a pagina ja carrega do zero).
window.addEventListener('hashchange', () => {
  if (/^#continuar=/.test(window.location.hash)) window.location.reload();
});
const isVelRoute = isWhatsappLink || (wantsVel && !isUserPortalRoute && (hash === '' || hash === '#' || hash === '#/' || isCouponLink || velAccountRoute(hash) !== null));

/**
 * Cada tela num carregador proprio, dentro de um objeto — e NAO num ternario nem em `if`s.
 *
 * Com os tres `import()` na mesma expressao (ternario ou `if`s, que o minificador reescreve
 * como ternario), as chamadas de pre-carregamento do Vite chegam ao minificador ainda com o
 * mesmo marcador no lugar da lista de dependencias, sao fundidas numa so e depois recebem a
 * lista do App. Resultado em producao: o JS do portal e da Vel carregava, mas o CSS deles
 * (`apiUrl-*.css`, `VelApp-*.css`) nunca era pedido — a Vel ficava sem animacoes, estados de
 * toque e a moldura arredondada da previa. Propriedades de objeto nao sao fundidas.
 */
const SCREENS = {
  portal: () => import('./components/portal/UserPortal'),
  vel: () => import('./features/vel/VelApp'),
  classic: () => import('./App'),
};
const screen: keyof typeof SCREENS = isUserPortalRoute ? 'portal' : isVelRoute ? 'vel' : 'classic';
const Workspace = React.lazy(SCREENS[screen]);
// Public documents can load immediately, in parallel with the preserved workspace.
root.render(
  <React.StrictMode>
    <PublicInformationBoundary><React.Suspense fallback={null}><Workspace /></React.Suspense></PublicInformationBoundary>
  </React.StrictMode>
);
