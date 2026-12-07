import { useCallback,useEffect,useMemo,useRef,useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { ResumeConversation } from '../shared/resumeConversation';
import { isGoogleSession } from '../shared/googleIdentity';
import { supabaseBrowser } from '../services/supabaseClient';
import { accountConversations,hydrateConversations,persistConversation,subscribeConversations,type LocalConversation } from '../services/resumeConversations';
import { readProfileResponse } from '../services/profileAccess';

export function useResumeHistory(enabled=true){
  const [purchaseHistory,setHistory]=useState<LocalConversation[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const history=useMemo(()=>purchaseHistory.filter(entry=>!entry.deletedAt),[purchaseHistory]);
  const [authReady,setAuthReady]=useState(false);
  const session=useRef<Session|null>(null),alive=useRef(true),generation=useRef(0),controller=useRef<AbortController>(),syncTimer=useRef<ReturnType<typeof setTimeout>>(),saving=useRef(false);
  const ownedPayments=useRef(new Set<string>());
  const update=useCallback(()=>{if(alive.current)setHistory(accountConversations(session.current?.user.id));},[]);
  const flushRef=useRef<()=>Promise<void>>(async()=>{});
  const schedule=useCallback(()=>{clearTimeout(syncTimer.current);syncTimer.current=setTimeout(()=>void flushRef.current(),1200);},[]);
  const save=useCallback(async(entry:ResumeConversation)=>{
    if(!enabled)return;
    const local:LocalConversation={...entry,ownerId:entry.ownerId||(entry.paymentId&&ownedPayments.current.has(entry.paymentId)?session.current?.user.id:undefined),dirty:true};
    try{await persistConversation(local);}catch(cause){if(alive.current)setError(cause instanceof Error?cause.message:'Não foi possível salvar a conversa.');}
    if(local.paymentId&&ownedPayments.current.has(local.paymentId))schedule();
  },[enabled,schedule]);
  flushRef.current=async()=>{
    const current=session.current,epoch=generation.current;
    if(!enabled||!current)return;
    if(saving.current){schedule();return;}
    saving.current=true;
    try{
      const local=accountConversations(current.user.id).filter(c=>c.dirty&&c.paymentId&&ownedPayments.current.has(c.paymentId));
      for(const entry of local){
        if(epoch!==generation.current)return;
        const result=await readProfileResponse<{deletedAt?:string}>(await fetch('/api/profile?route=resume-conversations',{method:entry.deletedAt?'DELETE':'PUT',headers:{'Content-Type':'application/json',Authorization:`Bearer ${current.access_token}`},body:JSON.stringify({id:entry.id,paymentId:entry.paymentId,resume:entry.resume,flow:entry.flow}),signal:controller.current?.signal}));
        if(epoch!==generation.current)return;
        const latest=accountConversations(current.user.id).find(c=>c.id===entry.id);
        if(latest?.updatedAt===entry.updatedAt||result.deletedAt)await persistConversation({...entry,...(result.deletedAt?{deletedAt:result.deletedAt}:{}),ownerId:current.user.id,dirty:false});
        else schedule();
      }
    }catch(cause){if(alive.current&&epoch===generation.current&&!controller.current?.signal.aborted)setError('A alteração está salva neste aparelho. Não conseguimos sincronizar com a conta agora.');}
    finally{saving.current=false;}
  };
  const refresh=useCallback(async()=>{
    const current=session.current,epoch=generation.current;
    if(!enabled||!current){setLoading(false);update();return;}
    setLoading(true);setError('');
    try{
      await hydrateConversations();
      if(!alive.current||epoch!==generation.current)return;
      const data=await readProfileResponse<{conversations:ResumeConversation[]}>(await fetch('/api/profile?route=resume-conversations',{cache:'no-store',headers:{Authorization:`Bearer ${current.access_token}`},signal:controller.current?.signal}));
      if(!Array.isArray(data.conversations))throw new Error('Resposta inválida.');
      if(!alive.current||epoch!==generation.current)return;
      ownedPayments.current=new Set(data.conversations.map(c=>c.paymentId).filter((id):id is string=>!!id));
      for(const remote of data.conversations){
        if(!remote.id||!remote.resume?.personalInfo||!remote.paidResume?.personalInfo)continue;
        if(epoch!==generation.current)return;
        const local=accountConversations(current.user.id);
        const newer=local.find(c=>c.id===remote.id&&(c.dirty||c.updatedAt>remote.updatedAt));
        // Purchase-only fallbacks must not duplicate a richer local chat for the same payment.
        if(!remote.deletedAt&&!remote.flow&&local.some(c=>c.paymentId===remote.paymentId&&c.flow))continue;
        if(!newer||remote.deletedAt)await persistConversation({...remote,ownerId:current.user.id,dirty:false});
      }
      update();schedule();
    }catch(cause){if(alive.current&&epoch===generation.current&&!controller.current?.signal.aborted)setError('Não foi possível carregar os currículos da sua conta. Tente novamente.');}
    finally{if(alive.current&&epoch===generation.current)setLoading(false);}
  },[enabled,schedule,update]);
  useEffect(()=>{
    alive.current=true;
    if(!enabled){setLoading(false);return;}
    const unsubscribe=subscribeConversations(update);
    let authVersion=0,mounted=true;
    const accept=(value:Session|null)=>{
      if(!mounted)return;
      const next=value&&isGoogleSession(value.user,value.access_token)?value:null;
      const changed=next?.user.id!==session.current?.user.id;
      session.current=next;
      setAuthReady(true);
      if(changed){generation.current++;controller.current?.abort();controller.current=new AbortController();ownedPayments.current.clear();setError('');}
      update();
      if(changed||!next)void refresh();
    };
    void hydrateConversations().then(()=>{if(mounted){update();if(!session.current)setLoading(false);}});
    const subscription=supabaseBrowser?.auth.onAuthStateChange((_event,value)=>{authVersion++;queueMicrotask(()=>{if(mounted)accept(value);});});
    const start=authVersion;
    void supabaseBrowser?.auth.getSession().then(({data})=>{if(mounted&&start===authVersion)accept(data.session);}).catch(()=>{if(mounted&&start===authVersion){accept(null);setError('Não foi possível recuperar sua sessão. Entre novamente com Google.');}});
    if(!supabaseBrowser)setAuthReady(true);
    return()=>{mounted=false;alive.current=false;generation.current++;session.current=null;ownedPayments.current.clear();controller.current?.abort();clearTimeout(syncTimer.current);subscription?.data.subscription.unsubscribe();unsubscribe();};
  },[enabled,refresh,update]);
  const removeConversation=useCallback((entry:ResumeConversation)=>save({...entry,deletedAt:new Date().toISOString(),updatedAt:new Date().toISOString()}),[save]);
  return {history,purchaseHistory,historyLoading:loading,historyError:error,refreshHistory:refresh,saveConversation:save,removeConversation,historyOwnerId:session.current?.user.id,historyAuthReady:authReady};
}
