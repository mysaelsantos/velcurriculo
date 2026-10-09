export type VelAccountRoute = 'profile' | 'site' | 'coupons';

/** Compartilhado pela entrada da aplicação e pela navegação sem recarregar a Vel. */
export function velAccountRoute(hash: string): VelAccountRoute | null {
  const path = hash.split('?')[0];
  if (path === '#/perfil' || path === '#perfil') return 'profile';
  if (path === '#/perfil/site' || path === '#perfil/site') return 'site';
  if (path === '#/meus-cupons' || path === '#meus-cupons') return 'coupons';
  return null;
}
