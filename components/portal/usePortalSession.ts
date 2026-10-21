import {useCallback,useEffect,useRef,useState} from 'react';
import type {Session} from '@supabase/supabase-js';
import type {UserPortalDashboard} from '../../types';
import {supabaseBrowser,initialGoogleAuthError,initialGoogleCodeCallback,signInWithGoogle,finishGoogleAuthRedirect} from '../../services/supabaseClient';
import {fetchPortalDashboard} from '../../services/portalApi';
import {ProfileRequestError,clearProfileSession,readProfileSession} from '../../services/profileAccess';
import {isGoogleSession} from '../../shared/googleIdentity';
import type {GoogleAuthDestination} from '../../shared/portalAuthReturn';

type Identity={token:string;kind:'account';userId:string};
function clearLegacySession(){const stored=readProfileSession();if(stored)clearProfileSession(stored.token);}
export function usePortalSession(enabled=true) {
  const [identity,setIdentity]=useState<Identity|null>(null);
  const [dashboard,setDashboard]=useState<UserPortalDashboard|null>(null);
  const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(initialGoogleAuthError);
  const identityRef=useRef<Identity|null>(null),generation=useRef(0),loadVersion=useRef(0);
  const pending=useRef<AbortController|null>(null),action=useRef<AbortController|null>(null),authenticating=useRef(false);
  const cancel=useCallback(()=>{generation.current++;loadVersion.current++;pending.current?.abort();action.current?.abort();action.current=null;},[]);
  const reset=useCallback(()=>{cancel();identityRef.current=null;setIdentity(null);setDashboard(null);setLoading(false);setBusy(false);setError('');},[cancel]);
  const logout=useCallback(()=>{
    reset();clearLegacySession();
    void supabaseBrowser?.auth.signOut({scope:'local'}).catch(()=>null);
  },[reset]);
  const load=useCallback(async(current:Identity)=>{
    const request=++loadVersion.current,epoch=generation.current;
    pending.current?.abort();const controller=new AbortController();pending.current=controller;
    setLoading(true);setError('');
    try{
      const result=await fetchPortalDashboard(current.token,controller.signal);
      if(request!==loadVersion.current||epoch!==generation.current)return;
      if(result.access!=='account')throw new ProfileRequestError(401,'Entre com Google para acessar seu perfil.');
      setDashboard(result);
    }catch(cause){
      if(request!==loadVersion.current||epoch!==generation.current)return;
      if(cause instanceof ProfileRequestError&&cause.status===401)logout();
      setError(cause instanceof Error?cause.message:'Não foi possível carregar seu portal.');
    }finally{if(request===loadVersion.current&&epoch===generation.current)setLoading(false);}
  },[logout]);
  const activate=useCallback(async(current:Identity)=>{
    cancel();identityRef.current=current;setIdentity(current);setDashboard(null);setBusy(false);
    await load(current);
  },[cancel,load]);
  const login=useCallback(async(next:GoogleAuthDestination='portal')=>{
    if(!enabled||authenticating.current)return;
    authenticating.current=true;setLoading(true);setError('');
    try{await signInWithGoogle(next);}
    catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível entrar com Google.');setLoading(false);}
    finally{authenticating.current=false;}
  },[enabled]);
  useEffect(()=>{
    if(!enabled)return;
    let alive=true,authVersion=0;
    clearLegacySession();
    const accept=(session:Session|null)=>{
      if(!alive)return;
      if(!session){reset();return;}
      if(!isGoogleSession(session.user,session.access_token)){
        reset();setError('Entre com Google para acessar seu perfil.');
        void supabaseBrowser?.auth.signOut({scope:'local'}).catch(()=>null);return;
      }
      if(finishGoogleAuthRedirect())return;
      const current:Identity={token:session.access_token,kind:'account',userId:session.user.id};
      // Token renewal for the same user must preserve a pending save and unsaved form.
      if(identityRef.current?.userId===current.userId){identityRef.current=current;setIdentity(current);}
      else void activate(current);
    };
    const version=authVersion,epoch=generation.current;
    void supabaseBrowser?.auth.getSession().then(({data,error:sessionError})=>{
      if(!alive||version!==authVersion||epoch!==generation.current)return;
      if(sessionError){setError('Não foi possível recuperar sua sessão. Entre novamente com Google.');return;}
      if(data.session)accept(data.session);
    }).catch(()=>{if(alive)setError('Não foi possível recuperar sua sessão.');});
    const subscription=supabaseBrowser?.auth.onAuthStateChange((event,session)=>{
      const eventVersion=++authVersion;
      queueMicrotask(()=>{if(alive&&eventVersion===authVersion){accept(session);if(event==='INITIAL_SESSION'&&!session)setError(initialGoogleAuthError||(initialGoogleCodeCallback?'O login com Google expirou ou foi interrompido. Tente novamente.':''));}});
    });
    return()=>{alive=false;subscription?.data.subscription.unsubscribe();cancel();identityRef.current=null;};
  },[enabled,activate,cancel,reset]);
  const run=useCallback(async<T,>(operation:(token:string,signal:AbortSignal)=>Promise<T>):Promise<T|undefined>=>{
    if(!enabled)return;
    const current=identityRef.current;if(!current||action.current)return;
    const epoch=generation.current;loadVersion.current++;pending.current?.abort();setLoading(false);
    const controller=new AbortController();action.current=controller;setBusy(true);setError('');
    try{
      const result=await operation(current.token,controller.signal);
      return epoch===generation.current?result:undefined;
    }catch(cause){
      if(epoch===generation.current){
        if(cause instanceof ProfileRequestError&&cause.status===401)logout();
        setError(cause instanceof Error?cause.message:'Não foi possível concluir agora.');
      }
    }finally{if(epoch===generation.current){action.current=null;setBusy(false);}}
  },[logout,enabled]);
  return {identity,dashboard,setDashboard,loading,busy,error,login,logout,run,retry:()=>identityRef.current&&load(identityRef.current)};
}
