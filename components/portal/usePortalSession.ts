import {useCallback,useEffect,useRef,useState} from 'react';
import type {UserPortalDashboard} from '../../types';
import {supabaseBrowser,initialPortalPasswordRecovery} from '../../services/supabaseClient';
import {fetchPortalDashboard} from '../../services/portalApi';
import {profilePaymentProofs} from '../../services/paidDownloads';
import {clearProfileSession,readProfileSession,readProfileResponse,ProfileRequestError,PROFILE_SESSION_STORAGE_KEY,writeLocalCache,type StoredProfileSession} from '../../services/profileAccess';

type Identity={token:string;kind:'account'|'purchase';userId?:string};
export function usePortalSession(enabled=true) {
  const [identity,setIdentity]=useState<Identity|null>(null);
  const [dashboard,setDashboard]=useState<UserPortalDashboard|null>(null);
  const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [passwordRecovery,setPasswordRecovery]=useState(false);
  const identityRef=useRef<Identity|null>(null),generation=useRef(0),loadVersion=useRef(0);
  const pending=useRef<AbortController|null>(null),action=useRef<AbortController|null>(null),authenticating=useRef(false);
  const cancel=useCallback(()=>{generation.current++;loadVersion.current++;pending.current?.abort();action.current?.abort();action.current=null;},[]);
  const reset=useCallback(()=>{cancel();identityRef.current=null;setIdentity(null);setDashboard(null);setLoading(false);setBusy(false);setError('');setPasswordRecovery(false);},[cancel]);
  const logout=useCallback(()=>{
    const previous=identityRef.current;reset();
    if(previous?.kind==='purchase') {
      clearProfileSession(previous.token);
      void fetch('/api/profile/logout',{method:'POST',headers:{Authorization:`Bearer ${previous.token}`}}).catch(()=>null);
    }else if(previous)void supabaseBrowser?.auth.signOut({scope:'local'}).catch(()=>null);
  },[reset]);
  const load=useCallback(async(current:Identity)=>{
    const request=++loadVersion.current,epoch=generation.current;
    pending.current?.abort();const controller=new AbortController();pending.current=controller;
    setLoading(true);setError('');
    try{
      const result=await fetchPortalDashboard(current.token,controller.signal);
      if(request!==loadVersion.current||epoch!==generation.current)return;
      if(result.access!==current.kind)throw new ProfileRequestError(503,'Não foi possível confirmar o acesso ao portal.');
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
  const login=useCallback(async(kind:Identity['kind'],email:string,credential:string)=>{
    if(!enabled||authenticating.current)return;
    cancel();const epoch=generation.current;authenticating.current=true;setLoading(true);setError('');
    try{
      let current:Identity;
      if(kind==='purchase') {
        let setupToken:string|undefined;
        try{const context=JSON.parse(sessionStorage.getItem('@velcurriculo:profile_setup_context_v1')||'null');
          if(context?.email?.toLowerCase()===email.toLowerCase()&&/^[a-f0-9]{64}$/i.test(context?.setupToken))setupToken=context.setupToken;
        }catch { /* Optional setup capability. */ }
        const stored=await readProfileResponse<StoredProfileSession>(await fetch(setupToken?'/api/profile/setup-pin':'/api/profile/login',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,pin:credential,setupToken,paymentProofs:profilePaymentProofs()}),
        }));
        if(typeof stored.token!=='string'||!stored.token)throw new Error('Não foi possível acessar seu perfil.');
        if(epoch!==generation.current)return;
        writeLocalCache(PROFILE_SESSION_STORAGE_KEY,JSON.stringify(stored));current={token:stored.token,kind};
      }else{
        if(!supabaseBrowser)throw new Error('Acesso temporariamente indisponível.');
        const {data,error:loginError}=await supabaseBrowser.auth.signInWithPassword({email,password:credential});
        if(loginError||!data.session)throw new Error('Não foi possível entrar. Confira seu e-mail e senha.');
        current={token:data.session.access_token,kind,userId:data.session.user.id};
      }
      if(epoch!==generation.current)return;
      await activate(current);
    }catch(cause){if(epoch===generation.current){setError(cause instanceof Error?cause.message:'Não foi possível entrar.');setLoading(false);}}
    finally{authenticating.current=false;}
  },[activate,cancel,enabled]);
  useEffect(()=>{
    if(!enabled)return;
    let alive=true;
    const stored=readProfileSession();
    if(stored&&!initialPortalPasswordRecovery)void activate({token:stored.token,kind:'purchase'});
    else void supabaseBrowser?.auth.getSession().then(({data})=>{
      if(alive&&!identityRef.current&&data.session){
        if(initialPortalPasswordRecovery){
          if(stored)clearProfileSession(stored.token);
          setPasswordRecovery(true);
        }
        void activate({token:data.session.access_token,kind:'account',userId:data.session.user.id});
      }else if(alive&&!identityRef.current&&stored&&initialPortalPasswordRecovery)void activate({token:stored.token,kind:'purchase'});
    }).catch(()=>{if(alive)setError('Não foi possível recuperar sua sessão.');});
    const subscription=supabaseBrowser?.auth.onAuthStateChange((event,session)=>{
      if(!alive||authenticating.current)return;
      if(event==='PASSWORD_RECOVERY'&&session){
        const purchaseSession=readProfileSession();
        if(purchaseSession)clearProfileSession(purchaseSession.token);
        setPasswordRecovery(true);
        queueMicrotask(()=>{if(alive)void activate({token:session.access_token,kind:'account',userId:session.user.id});});
        return;
      }
      if(identityRef.current?.kind==='purchase')return;
      if(event==='SIGNED_OUT'){reset();return;}
      if(session&&identityRef.current?.token!==session.access_token)
        queueMicrotask(()=>{
          if(!alive||authenticating.current||identityRef.current?.kind==='purchase')return;
          const current:Identity={token:session.access_token,kind:'account',userId:session.user.id};
          // Token renewal for the same user must not discard a form or cancel its save.
          if(identityRef.current?.userId===current.userId){identityRef.current=current;setIdentity(current);}
          else void activate(current);
        });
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
  return {identity,dashboard,setDashboard,loading,busy,error,login,logout,run,passwordRecovery,finishPasswordRecovery:()=>setPasswordRecovery(false),retry:()=>identityRef.current&&load(identityRef.current)};
}
