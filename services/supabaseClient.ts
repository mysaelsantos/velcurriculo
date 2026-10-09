import { createClient } from '@supabase/supabase-js';
import { portalAuthReturn } from '../shared/portalAuthReturn';

// Capture presentation intent before the SDK consumes and clears the token fragment.
// This flag grants no access: the session and every protected operation are still authorized.
export const initialPortalPasswordRecovery = typeof window !== 'undefined' && portalAuthReturn(window.location).recovery;

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

export const hasSupabaseBrowserConfig = Boolean(supabaseUrl && supabasePublishableKey);

export const supabaseBrowser = hasSupabaseBrowserConfig
  ? createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    },
    realtime: {
      params: {
        eventsPerSecond: 4
      }
    }
  })
  : null;
