import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { signInWithGoogle, supabaseBrowser } from '../services/supabaseClient';
import { googleProfile, isGoogleSession } from '../shared/googleIdentity';

/** Account presentation without loading the portal or using résumé data as identity. */
export function useGoogleAccount() {
  const [account, setAccount] = useState<ReturnType<typeof googleProfile> & { email: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const signingIn = useRef(false);
  useEffect(() => {
    let alive = true, version = 0;
    const accept = (session: Session | null) => {
      if (!alive) return;
      setAccount(session && isGoogleSession(session.user, session.access_token)
        ? { ...googleProfile(session.user), email: session.user.email || '' } : null);
      setLoading(false);
      setBusy(false);
      signingIn.current = false;
    };
    if (!supabaseBrowser) { setLoading(false); return; }
    const subscription = supabaseBrowser.auth.onAuthStateChange((_event, session) => {
      version++;
      accept(session);
    });
    const initialVersion = version;
    void supabaseBrowser.auth.getSession().then(({ data, error: cause }) => {
      if (!alive || version !== initialVersion) return;
      accept(cause ? null : data.session);
    }).catch(() => { if (version === initialVersion) accept(null); });
    return () => { alive = false; subscription.data.subscription.unsubscribe(); };
  }, []);
  const login = useCallback(async () => {
    if (signingIn.current) return;
    signingIn.current = true;
    setBusy(true);
    setError('');
    try { await signInWithGoogle('profile'); }
    catch (cause) {
      signingIn.current = false;
      setBusy(false);
      setError(cause instanceof Error ? cause.message : 'Não foi possível entrar com Google. Tente novamente.');
    }
  }, []);
  return { account, loading, busy, error, login };
}

export type GoogleAccountState = ReturnType<typeof useGoogleAccount>;
