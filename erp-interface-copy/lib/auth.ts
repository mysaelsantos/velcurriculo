import { supabase } from './supabase';
import { TeamMember } from '../types';

export interface AuthUser {
    id: string;
    email: string;
    name: string;
    role: 'Admin' | 'Manager' | 'Sales Executive' | 'Support' | 'Technician' | 'Attendant';
    avatar?: string;
    password?: string; // Added to enable delete confirmation
}

export const authService = {
    // Helper to prevent hanging queries (30s default - generous for slow connections)
    async _withTimeout<T>(promise: Promise<T>, ms = 30000): Promise<T> {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                reject(new Error('Operation timed out'));
            }, ms);

            promise
                .then(value => {
                    clearTimeout(timer);
                    resolve(value);
                })
                .catch(err => {
                    clearTimeout(timer);
                    reject(err);
                });
        });
    },

    // Fallback role must never elevate privileges from auth metadata.
    // Supabase user_metadata is not an authorization source for ERP roles.
    _roleFromMeta(_meta?: Record<string, any>): AuthUser['role'] {
        return 'Support';
    },

    _roleFromProfile(role?: string | null): AuthUser['role'] {
        const r = String(role || '').toUpperCase();
        if (r === 'ADMIN') return 'Admin';
        if (r === 'MANAGER') return 'Manager';
        if (r === 'SALES' || r === 'SALES EXECUTIVE') return 'Sales Executive';
        if (r === 'TECHNICIAN' || r === 'BARBER') return 'Technician';
        if (r === 'ATTENDANT') return 'Attendant';
        return 'Support';
    },

    // Sign in with email and password
    async signIn(email: string, password: string): Promise<{ user: AuthUser | null; error: Error | null }> {
        try {
            // No timeout on auth - let Supabase handle its own timeouts
            const { data, error } = await supabase.auth.signInWithPassword({
                email,
                password,
            });

            if (error) throw error;
            if (!data.user) throw new Error('No user returned');

            // Get user profile from users table (15s timeout - generous)
            let profile = null;
            try {
                const { data: profileData, error: profileError } = await this._withTimeout(
                    supabase
                        .from('users')
                        .select('*')
                        .eq('email', email)
                        .single(),
                    15000
                );
                if (!profileError) {
                    profile = profileData;
                }
            } catch (profileErr) {
                console.warn('Profile fetch failed, using auth data only:', profileErr);
            }

            const authUser: AuthUser = {
                id: data.user.id,
                email: data.user.email || email,
                name: profile?.name || data.user.user_metadata?.name || email.split('@')[0],
                role: profile?.role ? this._roleFromProfile(profile.role) : this._roleFromMeta(data.user.user_metadata),
                avatar: profile?.avatar,
                password: profile?.password, // Include password for delete confirmation
            };

            // Keep display metadata fresh without using it for authorization.
            if (
                profile?.role &&
                data.user.user_metadata?.name !== authUser.name
            ) {
                supabase.auth.updateUser({
                    data: { name: authUser.name }
                }).catch(() => { /* best-effort, non-blocking */ });
            }

            return { user: authUser, error: null };
        } catch (err) {
            console.error("SignIn error:", err);
            return { user: null, error: err as Error };
        }
    },

    // Sign up new user
    async signUp(email: string, password: string, name: string): Promise<{ user: AuthUser | null; error: Error | null }> {
        try {
            const { data, error } = await this._withTimeout(supabase.auth.signUp({
                email,
                password,
                options: {
                    data: { name },
                },
            }));

            if (error) throw error;
            if (!data.user) throw new Error('No user returned');

            // Create user profile in users table
            const { error: profileError } = await this._withTimeout(
                supabase
                    .from('users')
                    .insert({
                        id: data.user.id,
                        email,
                        name,
                        role: 'SUPPORT', // Default role
                    })
            );

            if (profileError) throw profileError;

            const authUser: AuthUser = {
                id: data.user.id,
                email,
                name,
                role: 'Support',
            };

            return { user: authUser, error: null };
        } catch (err) {
            return { user: null, error: err as Error };
        }
    },

    // Sign out
    async signOut(): Promise<{ error: Error | null }> {
        try {
            const { error } = await supabase.auth.signOut();
            if (error) throw error;
            return { error: null };
        } catch (err) {
            return { error: err as Error };
        }
    },

    // Get current session
    async getSession() {
        const { data: { session } } = await supabase.auth.getSession();
        return session;
    },

    // Get current user from session
    async getCurrentUser(): Promise<AuthUser | null> {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return null;

            // Attempt to fetch profile with timeout
            let profile = null;
            let profileFetchFailed = false;
            try {
                const { data, error } = await this._withTimeout(
                    supabase
                        .from('users')
                        .select('*')
                        .eq('id', user.id)
                        .single(),
                    15000 // 15s timeout - generous for slow connections
                );
                if (error && error.code !== 'PGRST116') {
                    // PGRST116 = "row not found" — any other error is a real failure
                    profileFetchFailed = true;
                    console.warn("DB error fetching profile:", error.message);
                }
                profile = data;
            } catch (err) {
                profileFetchFailed = true;
                console.warn("Could not fetch user profile from DB:", err);
            }

            // Only sign out if profile was NOT found (confirmed missing, not query error)
            if (!profile && !profileFetchFailed) {
                console.warn('[Auth] User exists in auth but not in users table — signing out (deleted user)');
                await supabase.auth.signOut();
                return null;
            }

            // If fetch failed (timeout/network), keep the session with the lowest ERP role.
            if (!profile && profileFetchFailed) {
                return {
                    id: user.id,
                    email: user.email || '',
                    name: user.user_metadata?.name || user.email?.split('@')[0] || 'User',
                    role: this._roleFromMeta(user.user_metadata),
                    avatar: user.user_metadata?.avatar_url,
                };
            }

            return {
                id: user.id,
                email: user.email || '',
                name: profile.name || user.user_metadata?.name || user.email?.split('@')[0] || 'User',
                role: this._roleFromProfile(profile.role),
                avatar: profile.avatar,
            };
        } catch {
            return null;
        }
    },

    // Convert AuthUser to TeamMember for app compatibility
    toTeamMember(authUser: AuthUser): TeamMember {
        return {
            id: authUser.id,
            name: authUser.name,
            email: authUser.email,
            role: authUser.role,
            status: 'Active',
            avatar: authUser.avatar,
            image: authUser.avatar,
            password: authUser.password, // Pass through for delete confirmation
        } as TeamMember;
    },

    // Listen to auth state changes - fetches real role from database
    onAuthStateChange(callback: (user: AuthUser | null) => void) {
        return supabase.auth.onAuthStateChange((event, session) => {
            console.log('[Auth] State changed:', event);
            if (session?.user) {
                // Fetch the REAL role from DB before calling callback
                // If the DB is temporarily unavailable, keep the authenticated session
                // with the lowest ERP role instead of trusting auth metadata for permissions.
                (async () => {
                    const fallbackUser: AuthUser = {
                        id: session.user.id,
                        email: session.user.email || '',
                        name: session.user.user_metadata?.name || session.user.email?.split('@')[0] || 'User',
                        role: this._roleFromMeta(session.user.user_metadata),
                        avatar: session.user.user_metadata?.avatar_url,
                    };

                    try {
                        const { data: profile, error } = await supabase
                            .from('users')
                            .select('name, role, avatar')
                            .eq('id', session.user.id)
                            .single();

                        if (error && error.code !== 'PGRST116') {
                            console.warn('[Auth] DB error fetching profile — using auth metadata fallback:', error.message);
                            callback(fallbackUser);
                            return;
                        }

                        if (profile) {
                            // Keep display metadata fresh without creating a USER_UPDATED loop.
                            if (
                                event !== 'USER_UPDATED' &&
                                session.user.user_metadata?.name !== profile.name
                            ) {
                                supabase.auth.updateUser({
                                    data: { name: profile.name }
                                }).catch(() => { /* best-effort */ });
                            }

                            callback({
                                id: session.user.id,
                                email: session.user.email || '',
                                name: profile.name || session.user.user_metadata?.name || session.user.email?.split('@')[0] || 'User',
                                role: this._roleFromProfile(profile.role),
                                avatar: profile.avatar || session.user.user_metadata?.avatar_url,
                            });
                        } else {
                            // Profile missing (PGRST116) — user is a client or was deleted
                            console.warn('[Auth] User not found in users table — denying ERP access');
                            await supabase.auth.signOut();
                            callback(null);
                        }
                    } catch (err) {
                        console.warn('[Auth] Could not verify user — using auth metadata fallback:', err);
                        callback(fallbackUser);
                    }
                })();
            } else {
                callback(null);
            }
        });
    },
};
