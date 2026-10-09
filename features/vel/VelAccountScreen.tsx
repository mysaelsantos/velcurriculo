import React, { lazy, Suspense } from 'react';
import { VelLogo } from './VelIntro';
import type { VelAccountRoute } from './velRoutes';

const ProfilePage = lazy(() => import('../../components/ProfilePage'));
const MyCouponsPage = lazy(() => import('../../components/MyCouponsPage'));

export default function VelAccountScreen({ route }: { route: VelAccountRoute }) {
  const isProfile = route === 'profile';
  return (
    <section className="vel-root vel-account-screen" aria-label="Conta e pagamentos">
      <header className="vel-account-header">
        <button
          type="button"
          aria-label={isProfile ? 'Voltar ao currículo' : 'Voltar à conta'}
          onClick={() => { window.location.hash = isProfile ? '/' : '/perfil'; }}
          className="vel-hover-ghost vel-account-back"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m12 5-7 7 7 7M5 12h14" />
          </svg>
        </button>
        <VelLogo />
      </header>
      <div className="vel-account-content">
        <Suspense fallback={<p role="status" className="vel-account-loading">Carregando sua conta…</p>}>
          {route === 'coupons'
            ? <MyCouponsPage embedded />
            : <ProfilePage initialView={route === 'site' ? 'site' : 'profile'} embedded />}
        </Suspense>
      </div>
    </section>
  );
}
