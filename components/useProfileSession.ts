import {useEffect,useRef,useState} from 'react';
import {usePortalSession} from './portal/usePortalSession';

/** The embedded profile and portal share Supabase's single Google session. */
export function useProfileSession<T extends {profile:{id:string};resumes:unknown[]}>(options:{
  enabled?:boolean;onDashboard:(dashboard:T)=>void;onError:(message:string)=>void;
}) {
  const session=usePortalSession(options.enabled!==false);
  const [working,setIsLoading]=useState(false);
  const callbacks=useRef(options);callbacks.current=options;
  useEffect(()=>{if(session.dashboard)callbacks.current.onDashboard(session.dashboard as unknown as T);},[session.dashboard]);
  useEffect(()=>{if(session.error)callbacks.current.onError(session.error);},[session.error]);
  return {
    sessionToken:session.identity?.token||'',dashboard:session.dashboard as unknown as T|null,
    isLoading:session.loading||working,setIsLoading,loadError:session.error,
    loadDashboard:async(token:string)=>token===session.identity?.token?session.retry():undefined,authenticate:()=>session.login('profile'),logout:session.logout,
  };
}
