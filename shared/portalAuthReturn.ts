/** Auth callbacks use a pathname so consuming the token fragment cannot lose the portal route. */
export function portalAuthReturn(location: {pathname: string; hash: string}) {
  const callback = location.pathname.replace(/\/$/, '') === '/auth/callback';
  const parameters = new URLSearchParams(location.hash.replace(/^#/, ''));
  return {callback, recovery: callback && parameters.get('type') === 'recovery'};
}

export type GoogleAuthDestination = 'portal' | 'profile' | 'admin' | 'admin-portal' | 'affiliate';

export function portalAuthRedirect(origin: string, next: GoogleAuthDestination = 'portal') {
  const url = new URL('/auth/callback', origin);
  if (next !== 'portal') url.searchParams.set('next', next);
  return url.href;
}

export function googleAuthDestination(search: string) {
  const next = new URLSearchParams(search).get('next');
  return next === 'profile' ? '/#/perfil' : next === 'admin' ? '/#/admin' : next === 'admin-portal' ? '/#/admin/portal' : next === 'affiliate' ? '/#/meus-cupons' : '/#/portal';
}

export function googleAuthError(location: {search: string; hash: string}) {
  const query = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (![query, hash].some(params => params.has('error') || params.has('error_code'))) return '';
  return [query, hash].some(params => params.get('error') === 'access_denied')
    ? 'O login com Google foi cancelado. Tente novamente quando quiser.'
    : 'Não foi possível entrar com Google. Tente novamente.';
}
