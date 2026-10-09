import React,{useEffect,useMemo,useRef,useState} from 'react';
import {QueryClient,QueryClientProvider,useQuery} from '@tanstack/react-query';
import {FileText,Globe,Briefcase,Bell,User,LogOut,Plus,Download,Bookmark,Check,X} from 'lucide-react';
import type {PublicResumeSite,UserPortalDashboard} from '../../types';
import {fetchPortalSettingRows,fetchPublishedPortalJobs,markPortalNotificationRead,startPortalJobApplication,togglePortalSavedJob,DEFAULT_PORTAL_SETTINGS} from '../../services/portalApi';
import {readProfileResponse} from '../../services/profileAccess';
import {supabaseBrowser} from '../../services/supabaseClient';
import {portalAuthRedirect} from '../../shared/portalAuthReturn';
import {downloadPaidResume} from '../../services/paidDownloads';
import {safeWebLink,safeActionLink} from '../../shared/webLinks';
import {readCustomizerPreview} from '../../shared/portalPreview';
import {PORTAL_TABS,portalTabLabel,portalTabOrder,type PortalTab} from '../../shared/portalNavigation';
import {MobileBottomNav,MobileInstallBanner} from './MobilePwaShell';
import {usePortalSession} from './usePortalSession';
import {usePortalMetadata} from './usePortalMetadata';
import './portal.css';

const icons={agendar:FileText,historico:Globe,feed:Briefcase,planos:Bell,perfil:User};
function asset(value:string) {
  if(value.startsWith('/')&&!value.startsWith('//'))return value;
  return safeWebLink(value);
}
function editorUrl(){return location.hostname==='app.velcurriculo.com.br'?'https://velcurriculo.com.br/?ui=vel':location.origin+'/?ui=vel';}
function formatDate(value?:string){const date=value&&new Date(value);return date&&!Number.isNaN(date.getTime())?date.toLocaleDateString('pt-BR'):'';}
function Panel({children}:React.PropsWithChildren){return <div className="vel-portal-card">{children}</div>;}
function Empty({title,children}:React.PropsWithChildren<{title:string}>){return <Panel><h2>{title}</h2><p>{children}</p></Panel>;}

function PortalContent() {
  const query=useQuery({queryKey:['store-customization'],queryFn:fetchPortalSettingRows,staleTime:300_000,retry:false,refetchOnWindowFocus:false});
  const [preview,setPreview]=useState<Record<string,string>>({});
  const previewMode=new URLSearchParams(location.hash.split('?')[1]||location.search).get('preview')==='1'||window.parent!==window;
  const session=usePortalSession(!previewMode);
  const [active,setActive]=useState<PortalTab>('agendar'),[selectedTab,setSelectedTab]=useState(false);
  const [announcementDismissed,setAnnouncementDismissed]=useState(false);
  const [loginMode,setLoginMode]=useState<'account'|'purchase'>('account');
  const [email,setEmail]=useState(''),[credential,setCredential]=useState('');
  const [authMode,setAuthMode]=useState<'login'|'register'|'reset'>('login'),[authMessage,setAuthMessage]=useState(''),[authBusy,setAuthBusy]=useState(false);
  const [selectedJob,setSelectedJob]=useState<string|null>(null),[notice,setNotice]=useState('');
  const [newPassword,setNewPassword]=useState('');
  useEffect(()=>{if(session.passwordRecovery){setSelectedTab(true);setActive('perfil');}},[session.passwordRecovery]);
  const settings=useMemo(()=>({...DEFAULT_PORTAL_SETTINGS,...Object.fromEntries((query.data||[]).map(row=>[row.key,row.value||''])),...preview}),[query.data,preview]);
  const g=(key:string,fallback='')=>settings[key]??fallback;
  const color=(key:string,fallback:string)=>CSS.supports('color',g(key))?g(key):fallback;
  const number=(key:string,fallback:number,max=64)=>{const value=Number(g(key,String(fallback)));return Number.isFinite(value)?Math.max(0,Math.min(max,value)):fallback;};
  usePortalMetadata(settings);
  const accent=color('theme.primary_color','#00bf62');
  const heroOrder=useMemo(()=>{
    let order:unknown;try{order=JSON.parse(g('sections.order','["hero"]'));}catch{order=['hero'];}
    const keys=Array.isArray(order)?order.filter((key):key is string=>typeof key==='string'&&/^hero(?:_\d+)?$/.test(key)):[];
    return [...new Set(keys.length?keys:['hero'])].slice(0,12);
  },[g('sections.order')]);
  const tabs=portalTabOrder(g('navbar.tab_order')).map(key=>({key,label:portalTabLabel(key,g(`navbar.tab_${key}_label`)),icon:icons[key],visible:g(`navbar.tab_${key}_visible`,'true')!=='false'}));
  // Keep account access reachable even if every configurable tab has been hidden.
  if(!tabs.some(tab=>tab.visible))tabs.find(tab=>tab.key==='perfil')!.visible=true;
  useEffect(()=>{
    const supported=tabs.filter(tab=>tab.visible).map(tab=>tab.key);
    const initial=g('navbar.default_tab') as PortalTab;
    if(!selectedTab||!supported.includes(active))setActive(supported.includes(initial)?initial:supported[0]);
  },[g('navbar.default_tab'),g('navbar.tab_order'),...PORTAL_TABS.map(tab=>g(`navbar.tab_${tab.key}_visible`)),selectedTab,active]);
  useEffect(()=>{
    const listener=(event:MessageEvent)=>{const draft=readCustomizerPreview(event,location.origin,window.parent);if(draft)setPreview(draft);};
    window.addEventListener('message',listener);return()=>window.removeEventListener('message',listener);
  },[]);
  const jobsQuery=useQuery({queryKey:['portal-public-jobs'],queryFn:({signal})=>fetchPublishedPortalJobs(signal),enabled:active==='feed',retry:false,staleTime:60_000,refetchOnWindowFocus:false});
  const dashboard=session.dashboard;
  const account=dashboard?.access==='account';
  const jobs=jobsQuery.data||dashboard?.jobs||[];
  const changeTab=(tab:PortalTab)=>{setSelectedTab(true);setActive(tab);setNotice('');};
  const requireAccount=()=>{setCredential('');setLoginMode('account');changeTab('perfil');};
  const accessPrompt=<Empty title="Acesse seu perfil">Entre para ver seus currículos e seu site.<button onClick={()=>changeTab('perfil')}>Entrar</button></Empty>;
  async function authenticate(event:React.FormEvent){event.preventDefault();setAuthMessage('');await session.login(loginMode,email.trim(),credential);setCredential('');}
  async function accountAction(event:React.FormEvent){
    event.preventDefault();if(previewMode||authBusy)return;setAuthBusy(true);setAuthMessage('');
    try{
      if(!supabaseBrowser)throw new Error('Acesso temporariamente indisponível.');
      const result=authMode==='register'
        ? await supabaseBrowser.auth.signUp({email:email.trim(),password:credential,options:{emailRedirectTo:portalAuthRedirect(location.origin)}})
        : await supabaseBrowser.auth.resetPasswordForEmail(email.trim(),{redirectTo:portalAuthRedirect(location.origin)});
      if(result.error)throw new Error('Não foi possível concluir. Confira os dados e tente novamente.');
      setAuthMessage('Confira seu e-mail para continuar.');setCredential('');
    }catch(error){setAuthMessage(error instanceof Error?error.message:'Não foi possível concluir.');}finally{setAuthBusy(false);}
  }
  const style={
    '--booking-primary':accent,'--booking-navbar-bg':g('navbar.bg_color')||undefined,
    '--portal-card':color('theme.card_bg_color',color('theme.secondary_color','#222222')),'--portal-radius':`${number('theme.card_radius',12)}px`,
    '--portal-heading-font':g('theme.heading_font','Inter, sans-serif'),'--portal-scale':Math.max(.7,Math.min(1.3,number('theme.ui_scale',1))),
    '--portal-card-shadow':g('theme.card_shadow','true')==='false'?'none':'0 4px 16px rgba(0,0,0,.1)',
    '--portal-button':color('theme.btn_bg_color',accent),'--portal-button-text':color('theme.btn_text_color','#111111'),
    '--portal-button-radius':`${number('theme.btn_radius',8,9999)}px`,
    background:color('theme.bg_color','#111111'),color:color('theme.text_color','#ffffff'),fontFamily:g('theme.font_family','Inter, sans-serif'),
  } as React.CSSProperties;
  return <div className="public-native-app vel-portal" style={style}>
    <div className="booking-app-container vel-portal-container">
      <header className="vel-portal-header">
        <span>{g('store_name','Vel Currículo')}</span>
        {session.identity?<button aria-label="Sair" onClick={()=>{session.logout();setNotice('');setSelectedJob(null);setCredential('');}}><LogOut size={18}/></button>:<button onClick={()=>changeTab('perfil')}><User size={18}/> Entrar</button>}
      </header>
      {g('sections.announcement_visible','true')!=='false'&&g('announcement.enabled')==='true'&&!announcementDismissed&&g('announcement.text')&&<div className="vel-portal-announcement" style={{background:color('announcement.bg_color',g('announcement.type')==='alert'?'#dc2626':g('announcement.type')==='promo'?accent:'#1e3a5f'),color:color('announcement.text_color','#ffffff')}}>
        {g('announcement.text')}{safeWebLink(g('announcement.link_url'))&&<a href={safeWebLink(g('announcement.link_url'))} target="_blank" rel="noopener noreferrer">{g('announcement.link_label','Saiba mais')}</a>}
        {g('announcement.dismissible','true')!=='false'&&<button aria-label="Fechar aviso" onClick={()=>setAnnouncementDismissed(true)}><X size={16}/></button>}
      </div>}
      <main className="vel-portal-main booking-hide-scrollbar" aria-busy={session.loading||query.isLoading}>
        {query.isLoading&&g('sections.loading_visible','true')!=='false'&&g('loading.enabled','true')!=='false'&&<Panel><div role="status" style={{background:color('loading.bg_color','transparent')}}>{asset(g('loading.logo'))&&<img className="vel-portal-logo" src={asset(g('loading.logo'))} alt=""/>}<h2>{g('loading.title','Carregando portal...')}</h2><p>{g('loading.subtitle')}</p></div></Panel>}
        {query.isError&&<Panel><p role="alert">Não foi possível carregar as configurações.</p><button onClick={()=>void query.refetch()}>Tentar novamente</button></Panel>}
        {active==='agendar'&&<>
          {heroOrder.filter(key=>g(`sections.${key}_visible`,'true')!=='false').map(key=><section key={key} className="vel-portal-hero">
            {asset(g(key+'.bg_video'))?<video autoPlay muted loop playsInline poster={asset(g(key+'.bg_image'))||undefined} src={asset(g(key+'.bg_video'))}/>:asset(g(key+'.bg_image'))&&<img className="vel-portal-hero-bg" src={asset(g(key+'.bg_image'))} alt=""/>}
            <div className="vel-portal-hero-copy" style={asset(g(key+'.bg_image'))||asset(g(key+'.bg_video'))?{background:color(key+'.overlay_color','rgba(0,0,0,.65)')}:undefined}>
              {g(key+'.show_logo','true')!=='false'&&asset(g(key+'.logo',g('pwa_store_icon')))&&<img className="vel-portal-logo" src={asset(g(key+'.logo',g('pwa_store_icon')))} alt=""/>}
              <small>{g(key+'.badge','Área do usuário')}</small><h1>{g(key+'.title','Seu painel profissional')}</h1><p>{g(key+'.subtitle')}</p>
              <a className="vel-portal-button" href={editorUrl()}><Plus size={18}/>Criar currículo</a>
            </div>
          </section>)}
          <h2>Seus currículos</h2>
          {!dashboard&&!session.loading&&accessPrompt}
          {dashboard&&!dashboard.resumes.length&&<Empty title={g('curriculos.empty_title','Nenhum currículo pago')}>{g('curriculos.empty_body')}</Empty>}
          {dashboard?.resumes.map(resume=><Panel key={resume.id}><h3>{resume.resumeSnapshot.personalInfo.name||'Currículo'}</h3><p>{resume.resumeSnapshot.personalInfo.jobTitle}</p><small>{formatDate(resume.createdAt)}</small>
            <div className="vel-portal-actions">{(['pdf','docx','png'] as const).map(format=><button key={format} disabled={session.busy||session.loading||previewMode} onClick={()=>void session.run((token,signal)=>downloadPaidResume(resume.resumeSnapshot,format,{bearer:token},signal))}><Download size={15}/>{format==='docx'?'Word':format.toUpperCase()}</button>)}</div>
          </Panel>)}
        </>}
        {active==='historico'&&(dashboard?<SiteForm key={dashboard.profile.id} dashboard={dashboard} disabled={session.busy||session.loading||previewMode} run={session.run} onSave={site=>{session.setDashboard(old=>old?{...old,site}:old);setNotice('Site salvo.');}}/>:!session.loading&&accessPrompt)}
        {active==='feed'&&<>
          <h1>Vagas</h1>
          {jobsQuery.isLoading&&<p role="status">Carregando vagas...</p>}
          {jobsQuery.isError&&<Panel><p role="alert">Não foi possível carregar as vagas.</p><button onClick={()=>void jobsQuery.refetch()}>Tentar novamente</button></Panel>}
          {!jobsQuery.isLoading&&!jobsQuery.isError&&!jobs.length&&<Empty title={g('vagas.empty_title','Nenhuma vaga disponível')}>{g('vagas.empty_body')}</Empty>}
          {jobs.map(job=>{
            const saved=dashboard?.savedJobs.some(item=>item.jobId===job.id);
            const application=dashboard?.applications.find(item=>item.jobId===job.id);
            return <Panel key={job.id}><h2>{job.title}</h2><p>{[job.company,job.location,job.workMode].filter(Boolean).join(' · ')}</p>{job.salary&&<small>{job.salary}</small>}<p className="vel-portal-description">{job.description}</p><div className="vel-portal-actions">
              <button disabled={session.busy||session.loading||previewMode} aria-pressed={!!saved} onClick={async()=>{
                if(!account){requireAccount();return;}
                const result=await session.run((token,signal)=>togglePortalSavedJob(token,job.id,!saved,signal));
                if(result)session.setDashboard(old=>old?{...old,savedJobs:[...old.savedJobs.filter(item=>item.jobId!==job.id),...(result.item?[result.item]:[])]}:old);
              }}><Bookmark size={16}/>{saved?'Salva':'Salvar'}</button>
              <button disabled={session.busy||session.loading||previewMode||!!application} onClick={()=>account?setSelectedJob(job.id):requireAccount()}>{application?<><Check size={16}/>No seu acompanhamento</>:'Acompanhar'}</button>
              {safeWebLink(job.applyUrl)&&<a href={safeWebLink(job.applyUrl)} target="_blank" rel="noopener noreferrer">Candidatar-se na empresa</a>}
            </div></Panel>;
          })}
          {selectedJob&&dashboard&&account&&<ApplicationForm key={selectedJob+dashboard.profile.id} dashboard={dashboard} busy={session.busy} error={session.error} onCancel={()=>setSelectedJob(null)} onSubmit={async(resumeId,coverNote,status)=>{
            const result=await session.run((token,signal)=>startPortalJobApplication(token,{jobId:selectedJob,resumeId,coverNote,status},signal));
            if(result){session.setDashboard(old=>old?{...old,applications:[...old.applications.filter(item=>item.jobId!==result.application.jobId),result.application]}:old);setSelectedJob(null);setNotice('Registro salvo no seu perfil.');}
          }}/>}
        </>}
        {active==='planos'&&<><h1>Avisos</h1>{!account?<Empty title="Seus avisos">Entre com sua conta para acompanhar os avisos.<button onClick={requireAccount}>Entrar</button></Empty>:dashboard.notifications.length?dashboard.notifications.map(item=><Panel key={item.id}><h2>{item.title}</h2><p>{item.message}</p><small>{formatDate(item.createdAt)}</small>{!item.read&&<button disabled={session.busy} onClick={async()=>{
          const result=await session.run((token,signal)=>markPortalNotificationRead(token,item.id,signal));
          if(result?.notification?.id===item.id)session.setDashboard(old=>old?{...old,notifications:old.notifications.map(row=>row.id===item.id?result.notification:row)}:old);
        }}>Marcar como lido</button>}{safeActionLink(item.actionUrl)&&<a href={safeActionLink(item.actionUrl)} target="_blank" rel="noopener noreferrer">{item.actionLabel||'Saiba mais'}</a>}</Panel>):<Empty title={g('notificacoes.empty_title','Sem notificações')}>{g('notificacoes.empty_body')}</Empty>}</>}
        {active==='perfil'&&<><h1>{g('profile.title','Meu Perfil')}</h1>
          {session.passwordRecovery&&<Panel><h2>Definir nova senha</h2><form onSubmit={async event=>{event.preventDefault();const saved=await session.run(async()=>{
            if(!supabaseBrowser)throw new Error('Acesso temporariamente indisponível.');
            const result=await supabaseBrowser.auth.updateUser({password:newPassword});if(result.error)throw new Error('Não foi possível alterar sua senha. Tente novamente.');return true;
          });if(saved){setNewPassword('');session.finishPasswordRecovery();setNotice('Senha alterada.');}}}><label>Nova senha<input type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={newPassword} onChange={event=>setNewPassword(event.target.value)}/></label><button disabled={session.busy}>Salvar senha</button></form></Panel>}
          {dashboard?<Panel><h2>{dashboard.profile.name||'Seu perfil'}</h2><p>{dashboard.profile.email}</p><button onClick={session.logout}>Sair</button>{dashboard.access==='purchase'&&<button onClick={()=>{session.logout();setLoginMode('account');}}>Entrar com minha conta</button>}</Panel>:!session.identity&&<Panel>
            <div className="vel-portal-actions"><button aria-pressed={loginMode==='account'} onClick={()=>{setLoginMode('account');setAuthMode('login');setCredential('');}}>E-mail e senha</button><button aria-pressed={loginMode==='purchase'} onClick={()=>{setLoginMode('purchase');setAuthMode('login');setCredential('');}}>Usar PIN</button></div>
            <form onSubmit={authMode==='login'?authenticate:accountAction}>
              <label>E-mail<input type="email" autoComplete="email" required value={email} onChange={event=>setEmail(event.target.value)} maxLength={254}/></label>
              {authMode!=='reset'&&<label>{loginMode==='purchase'?'PIN':'Senha'}<input type="password" autoComplete={authMode==='register'?'new-password':'current-password'} required value={credential} onChange={event=>setCredential(event.target.value)} inputMode={loginMode==='purchase'?'numeric':undefined} minLength={loginMode==='purchase'?4:authMode==='register'?8:1} maxLength={loginMode==='purchase'?8:128}/></label>}
              <button disabled={session.loading||authBusy||previewMode}>{session.loading||authBusy?'Aguarde...':authMode==='register'?'Criar conta':authMode==='reset'?'Enviar link':'Entrar'}</button>
            </form>
            {loginMode==='account'&&<div className="vel-portal-actions"><button onClick={()=>{setAuthMode(authMode==='register'?'login':'register');setAuthMessage('');setCredential('');}}>{authMode==='register'?'Já tenho conta':'Criar conta'}</button><button onClick={()=>{setAuthMode(authMode==='reset'?'login':'reset');setAuthMessage('');setCredential('');}}>{authMode==='reset'?'Voltar':'Esqueci minha senha'}</button></div>}
            {authMessage&&<p role="status">{authMessage}</p>}
          </Panel>}
        </>}
        {session.loading&&<p role="status">Carregando seu perfil...</p>}
        {session.error&&<Panel><p role="alert">{session.error}</p>{session.identity&&<button disabled={session.loading||session.busy} onClick={()=>void session.retry()}>Tentar novamente</button>}</Panel>}
        {notice&&<p role="status">{notice}</p>}
        <MobileInstallBanner enabled={!previewMode&&g('pwa.install_prompt_enabled','true')!=='false'} appName={g('pwa_store_name','Vel Currículo')} accent={accent} onToast={message=>setNotice(message)}/>
        {g('sections.footer_visible','true')!=='false'&&<footer style={{background:color('footer.bg_color','transparent'),color:color('footer.text_color',color('theme.text_color','#ffffff'))}}>
          {asset(g('footer.logo'))&&<img className="vel-portal-logo" src={asset(g('footer.logo'))} alt=""/>}
          {g('footer.text','Vel Currículo')}
          <div className="vel-portal-actions">{['instagram','facebook','tiktok'].map(network=>safeWebLink(g('footer.'+network))&&<a key={network} href={safeWebLink(g('footer.'+network))} target="_blank" rel="noopener noreferrer">{network}</a>)}
          {/^[+\d ()-]{8,24}$/.test(g('footer.whatsapp'))&&<a href={'https://wa.me/'+g('footer.whatsapp').replace(/\D/g,'')} target="_blank" rel="noopener noreferrer">WhatsApp</a>}</div>
        </footer>}
      </main>
      {g('sections.navbar_visible','true')!=='false'&&<MobileBottomNav tabs={tabs} active={active} onChange={changeTab} activeColor={color('navbar.active_color',accent)} showLabels={g('navbar.show_labels','true')!=='false'} liquidGlass={g('navbar.liquid_glass','false')==='true'}/>}
    </div>
  </div>;
}

function SiteForm({dashboard,disabled,run,onSave}:{dashboard:UserPortalDashboard;disabled:boolean;run:ReturnType<typeof usePortalSession>['run'];onSave:(site:PublicResumeSite)=>void}) {
  const eligible=dashboard.resumes.filter(row=>row.product==='pdf_plus_site');
  const [form,setForm]=useState({resumeId:dashboard.site?.resumeId||eligible[0]?.id||'',slug:dashboard.site?.slug||dashboard.suggestedSlug,title:dashboard.site?.title||'',bio:dashboard.site?.bio||'',about:dashboard.site?.about||'',portfolioUrl:dashboard.site?.portfolioUrl||'',linkedinUrl:dashboard.site?.linkedinUrl||'',whatsappUrl:dashboard.site?.whatsappUrl||'',themeColor:dashboard.site?.themeColor||'#0b5cff',isPublished:dashboard.site?.isPublished||false});
  const update=(key:string,value:string|boolean)=>setForm(old=>({...old,[key]:value}));
  if(!eligible.length)return <Empty title="Seu site profissional">O site fica disponível na compra de currículo + site.<a href={editorUrl()}>Criar currículo</a></Empty>;
  return <Panel><h1>Seu site</h1>{dashboard.site?.slug&&dashboard.site.isPublished&&<a href={`https://${dashboard.site.slug}.velcurriculo.com.br`} target="_blank" rel="noopener noreferrer">Abrir site publicado</a>}
    <form onSubmit={async event=>{event.preventDefault();const result=await run(async(token,signal)=>{
      const data=await readProfileResponse<{site:PublicResumeSite}>(await fetch(dashboard.access==='purchase'?'/api/profile/site':'/api/portal/site',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify(form),signal}));
      if(!data.site?.id||data.site.profileId!==dashboard.profile.id)throw new Error('Não foi possível confirmar o salvamento do site.');return data.site;
    });if(result)onSave(result);}}>
      <label>Currículo<select required value={form.resumeId} onChange={event=>update('resumeId',event.target.value)}>{eligible.map(row=><option key={row.id} value={row.id}>{row.resumeSnapshot.personalInfo.name} · {formatDate(row.createdAt)}</option>)}</select></label>
      {(['slug','title','bio','about','portfolioUrl','linkedinUrl','whatsappUrl','themeColor'] as const).map(key=><label key={key}>{{slug:'Endereço do site',title:'Título',bio:'Apresentação',about:'Sobre você',portfolioUrl:'Portfólio',linkedinUrl:'LinkedIn',whatsappUrl:'WhatsApp',themeColor:'Cor'}[key]}{key==='about'?<textarea value={form[key]} maxLength={1200} onChange={event=>update(key,event.target.value)}/>:<input type={key==='themeColor'?'color':'text'} required={key==='slug'} maxLength={key==='bio'?280:key==='title'?120:300} value={form[key]} onChange={event=>update(key,event.target.value)}/>}</label>)}
      <label className="vel-portal-checkbox"><input type="checkbox" checked={form.isPublished} onChange={event=>update('isPublished',event.target.checked)}/>Publicar site</label><button disabled={disabled}>Salvar site</button>
    </form>
  </Panel>;
}
function ApplicationForm({dashboard,busy,error,onCancel,onSubmit}:{dashboard:UserPortalDashboard;busy:boolean;error:string;onCancel:()=>void;onSubmit:(resumeId:string,coverNote:string,status:'started'|'applied')=>Promise<void>}) {
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const node=dialog.current;const previous=document.activeElement;node?.showModal();return()=>{node?.close();if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};},[]);
  const [resumeId,setResumeId]=useState(dashboard.resumes[0]?.id||''),[note,setNote]=useState('');
  const [applied,setApplied]=useState(false);
  return <dialog ref={dialog} className="vel-portal-dialog" aria-labelledby="portal-application-title" onCancel={event=>{event.preventDefault();if(!busy)onCancel();}}><Panel><h2 id="portal-application-title">Acompanhar oportunidade</h2><p>Guarde seu registro aqui. A candidatura é feita pelo link da empresa.</p><form onSubmit={event=>{event.preventDefault();void onSubmit(resumeId,note,applied?'applied':'started');}}>
    <label>Currículo<select value={resumeId} onChange={event=>setResumeId(event.target.value)}><option value="">Sem currículo anexado</option>{dashboard.resumes.map(row=><option key={row.id} value={row.id}>{row.resumeSnapshot.personalInfo.name} · {formatDate(row.createdAt)}</option>)}</select></label>
    <label>Anotações (opcional)<textarea value={note} maxLength={2000} onChange={event=>setNote(event.target.value)}/></label><label className="vel-portal-checkbox"><input type="checkbox" checked={applied} onChange={event=>setApplied(event.target.checked)}/>Já me candidatei na empresa</label><div className="vel-portal-actions"><button type="button" disabled={busy} onClick={onCancel}>Cancelar</button><button disabled={busy}>{busy?'Salvando...':'Salvar no perfil'}</button></div>
    {error&&<p role="alert">{error}</p>}
  </form></Panel></dialog>;
}
export default function VelPortal() {
  const [client]=useState(()=>new QueryClient());
  return <QueryClientProvider client={client}><PortalContent/></QueryClientProvider>;
}
