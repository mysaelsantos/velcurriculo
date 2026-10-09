/** Auth callbacks use a pathname so consuming the token fragment cannot lose the portal route. */
export function portalAuthReturn(location: {pathname: string; hash: string}) {
  const callback = location.pathname.replace(/\/$/, '') === '/auth/callback';
  const parameters = new URLSearchParams(location.hash.replace(/^#/, ''));
  return {callback, recovery: callback && parameters.get('type') === 'recovery'};
}

export function portalAuthRedirect(origin: string) {
  return new URL('/auth/callback', origin).href;
}
