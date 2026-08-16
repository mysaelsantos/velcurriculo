import React from 'react';
import { HashRouter } from 'react-router-dom';

const ErpStoreCustomizer = React.lazy(() => import('./ErpStoreCustomizerBridge.jsx'));

export default function PortalCustomizer() {
  return (
    <HashRouter>
      <React.Suspense
        fallback={
          <div className="flex min-h-dvh items-center justify-center bg-zinc-950 text-sm font-semibold text-white">
            Carregando customizador...
          </div>
        }
      >
        <ErpStoreCustomizer />
      </React.Suspense>
    </HashRouter>
  );
}
