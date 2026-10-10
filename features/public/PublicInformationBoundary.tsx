import React, { Suspense, useEffect, useRef, useSyncExternalStore } from 'react';
import { PUBLIC_DOCUMENTS } from '../../shared/publicInformation';
import { PUBLIC_NAVIGATION_EVENT, publicPageForPath } from './publicRoutes';
import './publicInformation.css';

const PublicInformationPage = React.lazy(() => import('./PublicInformationPage'));
const subscribe = (listener: () => void) => {
  window.addEventListener('popstate', listener);
  window.addEventListener(PUBLIC_NAVIGATION_EVENT, listener);
  return () => { window.removeEventListener('popstate', listener); window.removeEventListener(PUBLIC_NAVIGATION_EVENT, listener); };
};
const snapshot = () => publicPageForPath(window.location.pathname);

/** Keep the workspace mounted so reading a document never resets a draft or checkout. */
export default function PublicInformationBoundary({ children }: { children: React.ReactNode }) {
  const page = useSyncExternalStore(subscribe, snapshot, () => null);
  const workspace = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!page) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    workspace.current?.setAttribute('inert', '');
    return () => {
      workspace.current?.removeAttribute('inert');
      if (!publicPageForPath(window.location.pathname)) {
        const rect = opener.current?.getBoundingClientRect();
        const visible = opener.current?.isConnected && rect && rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < innerWidth && rect.bottom > 0 && rect.top < innerHeight && !opener.current.closest('[hidden], [inert]');
        const target = visible ? opener.current : workspace.current?.querySelector<HTMLElement>('[data-public-return-focus]');
        target?.focus({ preventScroll: true });
      }
    };
  }, [!!page]);
  useEffect(() => {
    if (!page) return;
    const originalTitle = document.title;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const previousDescription = meta?.content;
    const description = meta ?? Object.assign(document.createElement('meta'), { name: 'description' });
    if (!meta) document.head.append(description);
    const existingCanonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const previousCanonical = existingCanonical?.href;
    const canonical = existingCanonical ?? Object.assign(document.createElement('link'), { rel: 'canonical' });
    if (!existingCanonical) document.head.append(canonical);
    const doc = PUBLIC_DOCUMENTS[page];
    document.title = `${doc.title} | Vel Currículos`;
    description.content = doc.description;
    canonical.href = `https://velcurriculo.com.br${doc.path}`;
    return () => {
      document.title = originalTitle;
      if (meta) meta.content = previousDescription!; else description.remove();
      if (existingCanonical) existingCanonical.href = previousCanonical!; else canonical.remove();
    };
  }, [page]);
  return <>
    <div ref={workspace} hidden={!!page} aria-hidden={page ? true : undefined}>{children}</div>
    {page && <Suspense fallback={<div className="vel-public-loading" role="status">Abrindo informações da Vel…</div>}>
      <PublicInformationPage page={page} />
    </Suspense>}
  </>;
}
