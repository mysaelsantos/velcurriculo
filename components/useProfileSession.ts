import {useCallback,useEffect,useRef,useState} from 'react';
import {clearProfileSession,PROFILE_SESSION_STORAGE_KEY,ProfileRequestError,readProfileResponse,readProfileSession,writeLocalCache,type StoredProfileSession} from '../services/profileAccess';

export function useProfileSession<T extends {profile: {id: string}; resumes: unknown[]}>(options: {
  enabled?: boolean; onDashboard: (dashboard: T)=>void; onError: (message: string)=>void;
}) {
  const [sessionToken,setSessionToken]=useState('');
  const [dashboard,setDashboard]=useState<T|null>(null);
  const [isLoading,setIsLoading]=useState(false);
  const [loadError,setLoadError]=useState('');
  const callbacks=useRef(options);callbacks.current=options;
  const tokenRef=useRef(''), version=useRef(0), controller=useRef<AbortController|null>(null);
  const cancel=useCallback(()=>{version.current++;controller.current?.abort();},[]);

  const loadDashboard=useCallback(async(token: string)=>{
    if(!token || token!==tokenRef.current)return;
    cancel();const request=version.current;
    const active=new AbortController();controller.current=active;
    setIsLoading(true);setLoadError('');
    try {
      const data=await readProfileResponse<T>(await fetch('/api/profile/me',{
        headers:{Authorization:`Bearer ${token}`},signal:active.signal,
      }));
      if(request!==version.current)return;
      if(!data.profile?.id || !Array.isArray(data.resumes))throw new ProfileRequestError(503,'Não foi possível carregar seu perfil. Tente novamente.');
      setDashboard(data);callbacks.current.onDashboard(data);
    }catch(error){
      if(request!==version.current)return;
      const message=error instanceof Error ? error.message : 'Não foi possível carregar seu perfil. Tente novamente.';
      if(error instanceof ProfileRequestError && error.status===401){
        clearProfileSession(token);tokenRef.current='';setSessionToken('');setDashboard(null);
      }else setLoadError(message);
      callbacks.current.onError(message);
    }finally{if(request===version.current)setIsLoading(false);}
  },[cancel]);

  const saveSession=useCallback(async(session: StoredProfileSession)=>{
    tokenRef.current=session.token;setSessionToken(session.token);setDashboard(null);
    writeLocalCache(PROFILE_SESSION_STORAGE_KEY,JSON.stringify(session));
    await loadDashboard(session.token);
  },[loadDashboard]);

  const authenticate=useCallback(async(input:{email: string; pin: string; setupToken?: string|null; paymentProofs: unknown})=>{
    cancel();const request=version.current;
    const active=new AbortController();controller.current=active;setIsLoading(true);
    try {
      const response=await fetch(input.setupToken?'/api/profile/setup-pin':'/api/profile/login',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),signal:active.signal,
      });
      const session=await readProfileResponse<StoredProfileSession>(response);
      if(request!==version.current)return false;
      if(typeof session.token!=='string' || !session.token)throw new ProfileRequestError(503,'Não foi possível acessar o perfil. Tente novamente.');
      await saveSession(session);
      return tokenRef.current===session.token;
    }catch(error){if(request!==version.current)return false;throw error;}
    finally{if(request===version.current)setIsLoading(false);}
  },[cancel,saveSession]);

  const logout=useCallback(()=>{
    const token=tokenRef.current;cancel();tokenRef.current='';
    clearProfileSession(token);setSessionToken('');setDashboard(null);setLoadError('');setIsLoading(false);
    if(token)void fetch('/api/profile/logout',{method:'POST',headers:{Authorization:`Bearer ${token}`}}).catch(()=>null);
  },[cancel]);

  useEffect(()=>{
    if(options.enabled===false)return;
    const stored=readProfileSession();
    if(stored){tokenRef.current=stored.token;setSessionToken(stored.token);setDashboard(null);void loadDashboard(stored.token);}
    else{tokenRef.current='';setSessionToken('');setDashboard(null);setLoadError('');setIsLoading(false);}
    return ()=>{cancel();tokenRef.current='';};
  },[options.enabled,cancel,loadDashboard]);
  return {sessionToken,dashboard,isLoading,setIsLoading,loadError,loadDashboard,authenticate,logout};
}
