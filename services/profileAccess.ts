export const PROFILE_SESSION_STORAGE_KEY = '@velcurriculo:profile_session_v1';
export type StoredProfileSession = {token: string; expiresAt?: string};

export class ProfileRequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function readLocalCache(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function writeLocalCache(key: string, value: string) {
  try { localStorage.setItem(key,value); } catch { /* The current session still works in memory. */ }
}
export function readProfileSession(): StoredProfileSession | null {
  try {
    const data=JSON.parse(readLocalCache(PROFILE_SESSION_STORAGE_KEY) || 'null');
    return data && typeof data.token==='string' && data.token.length>0 && data.token.length<=4096
      ? {token:data.token,expiresAt:typeof data.expiresAt==='string'?data.expiresAt:undefined} : null;
  } catch { return null; }
}
export function clearProfileSession(token: string) {
  // An old response must not clear a newer session saved by another view or tab.
  if (readProfileSession()?.token!==token) return;
  try { localStorage.removeItem(PROFILE_SESSION_STORAGE_KEY); } catch { /* Optional cache. */ }
}
export async function readProfileResponse<T>(response: Response): Promise<T> {
  const data=await response.json().catch(()=>null);
  if (!response.ok) throw new ProfileRequestError(response.status,
    typeof data?.message==='string' ? data.message : 'Não foi possível carregar seu perfil. Tente novamente.');
  if (!data || typeof data!=='object') throw new ProfileRequestError(503,'Não foi possível carregar seu perfil. Tente novamente.');
  return data as T;
}
