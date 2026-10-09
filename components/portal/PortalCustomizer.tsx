import React from 'react';
import { HashRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const ErpStoreCustomizer = React.lazy(() => import('./ErpStoreCustomizerBridge.jsx'));

export default function PortalCustomizer() {
  const [queryClient] = React.useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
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
    </QueryClientProvider>
  );
}
