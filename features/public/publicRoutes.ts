import { PUBLIC_DOCUMENTS, PUBLIC_PAGE_ORDER, type PublicPageId } from '../../shared/publicInformation';

export const PUBLIC_NAVIGATION_EVENT = 'vel:public-navigation';
export function publicPageForPath(pathname: string): PublicPageId | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  return PUBLIC_PAGE_ORDER.find(id => PUBLIC_DOCUMENTS[id].path === path) ?? null;
}
function changeUrl(url: string, state: Record<string, unknown>) {
  window.history.pushState(state, '', url);
  window.dispatchEvent(new Event(PUBLIC_NAVIGATION_EVENT));
}
export function openPublicPage(id: PublicPageId) {
  const current = window.location.pathname + window.location.search + window.location.hash;
  const previousState = window.history.state || {};
  const returnUrl = publicPageForPath(window.location.pathname) ? previousState.velPublicReturn : current;
  changeUrl(PUBLIC_DOCUMENTS[id].path, { ...previousState, velPublicReturn: returnUrl || '/' });
}
export function closePublicPage() {
  const returnUrl = window.history.state?.velPublicReturn;
  // Only internal destinations; a direct visit returns to the home screen.
  const safeReturn = typeof returnUrl === 'string' && returnUrl.startsWith('/') && !returnUrl.startsWith('//') && !publicPageForPath(returnUrl.split(/[?#]/)[0]) ? returnUrl : '/';
  const { velPublicReturn: _, ...state } = window.history.state || {};
  changeUrl(safeReturn, state);
}
