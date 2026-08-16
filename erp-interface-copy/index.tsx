import React from 'react';
import ReactDOM from 'react-dom/client';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
const appDisplayName = import.meta.env.VITE_APP_DISPLAY_NAME || 'Artefact Ink';
const appShortName = import.meta.env.VITE_APP_SHORT_NAME || appDisplayName;
document.title = appDisplayName;
document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', appShortName);

// Early slug detection: paths like /lagoa should go to PublicSite
// This runs BEFORE any module loads to prevent admin flash
const pathname = window.location.pathname;
const hash = window.location.hash;
const search = window.location.search;
const hostname = window.location.hostname.toLowerCase();
const normalizedHostname = hostname.startsWith('www.') ? hostname.slice(4) : hostname;
const isArtefactClientDomain = normalizedHostname === 'artefactink.com';
const isArtefactAdminDomain = hostname === 'admin.artefactink.com';
const isArtefactProfessionalDomain = hostname === 'professional.artefactink.com';
const searchParams = new URLSearchParams(search);
const hashParams = hash.startsWith("#") ? new URLSearchParams(hash.substring(1)) : new URLSearchParams();
const isPublicPasswordRecovery =
  searchParams.get("public_reset") === "1" ||
  searchParams.get("type") === "recovery" ||
  hashParams.get("type") === "recovery";

if (!hash && !isPublicPasswordRecovery && pathname !== '/' && pathname !== '/index.html') {
  // This is a slug route (e.g. /lagoa) — redirect to #/site immediately
  const targetHash = isArtefactProfessionalDomain ? '#/profissional' : isArtefactAdminDomain ? '' : '#/site';
  window.location.replace(`${window.location.origin}/${targetHash}`);
} else {

const isPublicSite = isPublicPasswordRecovery || isArtefactClientDomain || hash === '#/site' || hash.startsWith('#/site/') || hash.startsWith('#/site?');
const isFieldApp = isArtefactProfessionalDomain || hash === '#/profissional'
  || hash.startsWith('#/profissional/')
  || hash.startsWith('#/profissional?')
  || hash === '#/barbeiro'
  || hash.startsWith('#/barbeiro/')
  || hash.startsWith('#/barbeiro?')
  || hash === '#/technician'
  || hash.startsWith('#/technician/')
  || hash.startsWith('#/technician?');

if (isFieldApp && !isPublicPasswordRecovery) {
  // ============================================================
  // technician APP PATH — isolated mobile/PWA app, no ERP shell loaded
  // ============================================================
  Promise.all([
    import('./pages/FieldApp'),
    import('@tanstack/react-query'),
  ]).then(([
    { default: FieldApp },
    { QueryClient, QueryClientProvider },
  ]) => {
    const queryClient = new QueryClient();
    root.render(
      <React.StrictMode>
        <QueryClientProvider client={queryClient}>
          <FieldApp />
        </QueryClientProvider>
      </React.StrictMode>
    );
  });
} else if (isPublicSite) {
  // ============================================================
  // PUBLIC SITE PATH — 100% isolated, ZERO ERP code loaded
  // ============================================================
  import('./pages/PublicSite').then(({ default: PublicSite }) => {
    root.render(
      <React.StrictMode>
        <PublicSite />
      </React.StrictMode>
    );
  });
} else {
  // ============================================================
  // ERP PATH — dynamic import to keep PublicSite bundle clean
  // ============================================================
  Promise.all([
    import('./App'),
    import('./context/AppDataContext'),
    import('./context/UnitContext'),
    import('@tanstack/react-query'),
  ]).then(([
    { default: App },
    { AppDataProvider },
    { UnitProvider },
    { QueryClient, QueryClientProvider },
  ]) => {
    const queryClient = new QueryClient();
    root.render(
      <React.StrictMode>
        <QueryClientProvider client={queryClient}>
          <AppDataProvider>
            <UnitProvider>
              <App />
            </UnitProvider>
          </AppDataProvider>
        </QueryClientProvider>
      </React.StrictMode>
    );
  });
}
} // close slug detection else
