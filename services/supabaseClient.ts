import { createClient } from '@supabase/supabase-js';
import { googleAuthError, googleAuthDestination, portalAuthRedirect, type GoogleAuthDestination } from '../shared/portalAuthReturn';

// Capture presentation intent before the SDK consumes and clears the token fragment.
// This flag grants no access: the session and every protected operation are still authorized.
export const initialGoogleAuthError = typeof window !== 'undefined' ? googleAuthError(window.location) : '';
export const initialGoogleCodeCallback = typeof window !== 'undefined' && window.location.pathname.replace(/\/$/, '') === '/auth/callback' && new URLSearchParams(window.location.search).has('code');

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

export const hasSupabaseBrowserConfig = Boolean(supabaseUrl && supabasePublishableKey);

export const supabaseBrowser = hasSupabaseBrowserConfig
  ? createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce'
    },
    realtime: {
      params: {
        eventsPerSecond: 4
      }
    }
  })
  : null;

export async function signInWithGoogle(next: GoogleAuthDestination = 'portal') {
  if (!supabaseBrowser) throw new Error('Login temporariamente indisponível.');
  const {error} = await supabaseBrowser.auth.signInWithOAuth({
    provider: 'google',
    options: {redirectTo: portalAuthRedirect(window.location.origin, next), scopes: 'openid email profile', queryParams: {prompt: 'select_account'}},
  });
  if (error) throw new Error('Não foi possível iniciar o login com Google. Tente novamente.');
}

let callbackRedirectStarted = false;
export function finishGoogleAuthRedirect() {
  if (window.location.pathname.replace(/\/$/, '') !== '/auth/callback') return false;
  if (!callbackRedirectStarted) {
    callbackRedirectStarted = true;
    window.location.replace(googleAuthDestination(window.location.search));
  }
  return true;
}
