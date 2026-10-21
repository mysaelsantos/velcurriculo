/** Use only after Supabase has verified the token on the server. Decoding is not verification. */
export function isGoogleSession(user: {app_metadata?: Record<string, unknown>} | null | undefined, token: string) {
  try {
    const providers = user?.app_metadata?.providers;
    const google = user?.app_metadata?.provider === 'google' || (Array.isArray(providers) && providers.includes('google'));
    const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return Boolean(google && Array.isArray(claims.amr) && claims.amr.some((entry: {method?: string}) => entry.method === 'oauth'));
  } catch { return false; }
}

export function googleProfile(user: {email?: string; user_metadata?: Record<string, unknown>}) {
  const metadata = user.user_metadata || {};
  const name = String(metadata.full_name || metadata.name || user.email?.split('@')[0] || 'Profissional').trim().slice(0, 160);
  let avatarUrl: string | null = null;
  try {
    const url = new URL(String(metadata.avatar_url || metadata.picture || ''));
    if (url.protocol === 'https:') avatarUrl = url.href;
  } catch { /* A missing photo uses initials in the interface. */ }
  return {name, avatarUrl};
}
