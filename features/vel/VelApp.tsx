import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './vel.css';
import ResumeOnePageOffer from '../../components/ResumeOnePageOffer';
import { useGoogleAccount, type GoogleAccountState } from '../../hooks/useGoogleAccount';
import { VelDrawerAccount, VelPaidGoogleInvite } from './VelGoogleAccount';
import VelResumeActions,{type ResumeMenuAction} from './VelResumeActions';
import type {ResumeConversation} from '../../shared/resumeConversation';
import { useVelFlow, type VelFlow } from './useVelFlow';
import { useVelPixMock } from './useVelPixMock';
import VelPixMockControls from './VelPixMockControls';
import { PAYMENT_CONFIRMATION_COLOR } from '../../shared/paymentPresentation';
import { StepBody, StepList, useStepMeta, type StepMeta } from './VelSteps';
import VelIntro, { VelLogo } from './VelIntro';
import VelResumePreview from './VelResumePreview';
import VelViewToggle, {type VelView} from './VelViewToggle';
import VelHeaderActions from './VelHeaderActions';
import {useVelJobsModel} from './useVelJobsModel';
import {useVelJobsDock} from './VelJobsDock';
import {Search,SlidersHorizontal} from 'lucide-react';
import './velJobs.css';
import VelActionToast from './VelActionToast';
import {useVelViewSwipe} from '../../hooks/useVelViewSwipe';
import { ConfirmProvider, useConfirm } from './VelSortable';
import GradualBlur from './GradualBlur';
import VoiceInput, { VoiceConversationActive } from './VoiceInput';
import VelVoiceCall from './VelVoiceCall';
import VelVoiceBackdrop from './VelVoiceBackdrop';
import VelStepNavigation from './VelStepNavigation';
import { trackVisitor } from '../../services/tracker';
import { prepareIntentEngine } from '../../services/velIntentEngine';
import { scheduleIntentPreparation } from '../../services/intentPreload';
import type { PageHit } from '../../services/canvaHitTest';
import { FORM_STEPS, type ChatAction, type ChatMessage } from './velModel';
import { CHAT_GIFS } from './velChatGifs';
import { resolveEditTarget } from './velEditTarget';
import { afterPanelLayout, panelScrollBehavior } from './velPanelMotion';
import { panelOnReopen } from './velPanelReopen';
import {useVelPanelDrag,velPanelGeometry} from './useVelPanelDrag';
import VelPanelSurface,{VelDockBlur,VEL_PANEL_EASE,VEL_BLUR_UNDER,velPanelScrim as scrim} from './VelPanelSurface';
import {VelPanelChatBody,VelPanelBottomScrim} from './VelPanelKinematics';
import VelAccountScreen from './VelAccountScreen';
import { velAccountRoute } from './velRoutes';
import { PublicInformationLinks } from '../public/PublicInformationLinks';
import {COMMERCIAL_RESUME_NOTICE,COMMERCIAL_RESUME_LEGAL_NOTICE,COMMERCIAL_RESUME_LEGAL_SOURCES,COMMERCIAL_RESUME_CONTROLLER} from '../../shared/commercialResume';
const VelWorkspaceCard=React.lazy(()=>import('./VelWorkspaceCard'));
const VelJobsView=React.lazy(()=>import('./VelJobsView'));

/**
 * Interface Vel — fluxo "Híbrido" do Claude Design ligado ao app real.
 *
 * Conversa com a Vel + folhas de etapa num painel inferior arrastável + prévia de produção do
 * currículo (motor Canva, sem alterações).
 */

/** Altura da barra de texto com uma linha; a barra cresce com o texto até TEXT_MAX. */
const BAR_MIN = 56;
/** Altura máxima do campo de texto (≈5 linhas); daí em diante ele rola por dentro. */
const TEXT_MAX = 130;
/** Espaço que o botão principal ocupa no rodapé do painel (botão + respiro), reservado no fim do conteúdo. */
const CTA_SPACE = 86;
/** Quanto da faixa de blur (6rem) fica escondido atrás do painel — o resto aparece acima. */
const BLUR_UNDER = VEL_BLUR_UNDER;
/** Folga entre o painel e o teclado, com ele aberto. */
const KB_PAD = 8;
/** Folga entre o painel e o topo da tela, quando ele sobe até lá. */
const TOP_GAP = 8;
const BLUE = '#0056d6';

const Dots = () => (
  <span style={{ display: 'flex', gap: 4, alignItems: 'center', padding: '4px 0' }}>
    {[0, 1, 2].map(i => <span key={i} style={{ width: 6, height: 6, borderRadius: '50%', background: BLUE, animation: `vdot 1.1s ${i * 0.15}s infinite ease-in-out` }} />)}
  </span>
);

function AsstText({ m }: { m: ChatMessage }) {
  const words = (m.text || '').trim().split(/\s+/);
  const live = !!m.born && Date.now() - m.born < 2500;
  const step = words.length > 1 ? Math.min(0.055, 1 / (words.length - 1)) : 0;
  return (
    <div style={{ fontSize: 15, lineHeight: 1.6, color: '#0f1729' }}>
      {words.map((t, i) => (
        <span key={i} style={{ display: 'inline-block', paddingRight: '.27em', animation: live ? `vword .6s cubic-bezier(.23,1,.32,1) ${(i * step).toFixed(3)}s both` : 'none' }}>{t}</span>
      ))}
    </div>
  );
}

const EditIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke={BLUE} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11.5V13h1.5l7-7L10 4.5l-7 7zM9 5.5L10.5 7" /></svg>
);

const PLACEHOLDERS_P1_NAME = ['Responda aqui', 'Pergunte algo', 'Digite seu nome'];
const PLACEHOLDERS_P1 = ['Escolha uma opção abaixo', 'Pergunte algo'];
const PLACEHOLDERS_P2 = ['Peça um ajuste', 'Mude a cor', 'Melhore meu resumo', 'Sugira habilidades', 'Arraste para cima'];

function useRotatingPlaceholder(list: string[], paused: boolean) {
  const [tick, setTick] = useState({ c: 0, out: false });
  useEffect(() => {
    if (paused) return;
    const t = window.setInterval(() => {
      const n = Date.now();
      const c = Math.floor(n / 6000), out = n % 6000 >= 5000;
      setTick(prev => (prev.c === c && prev.out === out ? prev : { c, out }));
    }, 200);
    return () => clearInterval(t);
  }, [paused]);
  return { text: list[tick.c % list.length], visible: !tick.out };
}

function Drawer({ v, auth, open, onClose, onResumeSelected }: { v: VelFlow; auth: GoogleAccountState; open: boolean; onClose: () => void; onResumeSelected:()=>void }) {
  const [q, setQ] = useState('');
  const confirm=useConfirm();
  const action=async(saved:ResumeConversation,choice:ResumeMenuAction)=>{
    if(choice==='delete'){
      if(await confirm({title:'Excluir este currículo?',message:'O currículo e esta conversa serão removidos de Meus currículos. Sua compra continua válida para criar novas versões da mesma pessoa.',confirmLabel:'Excluir currículo',cancelLabel:'Cancelar'}))await v.deleteSaved(saved);
      return;
    }
    onClose();onResumeSelected();v.openSaved(saved,choice);
  };
  const items = useMemo(() => {
    const list = [...v.history].reverse();
    const nq = q.trim().toLowerCase();
    return nq ? list.filter(r => `${r.resume.personalInfo.name} ${r.resume.personalInfo.jobTitle}`.toLowerCase().includes(nq)) : list;
  }, [q, v.history]);
  const fmtDate = (iso: string) => {
    const d = new Date(iso);
    const days = Math.floor((Date.now() - d.getTime()) / 86400000);
    if (days < 1) return 'Hoje';
    if (days < 2) return 'Ontem';
    return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
  };
  return (
    <>
      <div className="vel-drawer-backdrop" onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(15,23,41,.18)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', zIndex: 20, opacity: 'var(--vel-drawer-progress, 0)', pointerEvents: open ? 'auto' : 'none' }} />
      <nav data-swipe-drawer aria-label="Menu" aria-hidden={!open} {...(!open?{inert:''}:{})} style={{ position: 'absolute', top: 12, bottom: 12, left: 0, width: 'calc(84% - 12px)', maxWidth: 308, background: '#fff', borderRadius: '0 28px 28px 0', boxShadow: '0 12px 40px -8px rgba(15,23,41,.22),0 0 0 .5px rgba(15,23,41,.05)', zIndex: 21, display: 'flex', flexDirection: 'column', padding: '18px 14px 20px', boxSizing: 'border-box', transform: 'translateX(calc((var(--vel-drawer-progress, 0) - 1) * (100% + 24px)))', pointerEvents:open?'auto':'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '0 10px', height: 44 }}><VelLogo /></div>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar" style={{ background: '#f2f4f7', borderRadius: 999, height: 40, padding: '0 16px', fontSize: 14, color: '#0f1729', marginTop: 12, border: 'none', outline: 'none' }} />
        <button onClick={() => { onClose(); onResumeSelected(); v.hardReset(); }} className="vel-hover-gray" style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10, height: 44, border: 'none', background: 'transparent', borderRadius: 999, padding: '0 14px', fontSize: 14, fontWeight: 500, color: '#0f1729', cursor: 'pointer', textAlign: 'left' }}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke={BLUE} strokeWidth="1.8" strokeLinecap="round"><path d="M9 3.5v11M3.5 9h11" /></svg>
          Novo currículo
        </button>
        {!!v.developerAccess&&<button onClick={()=>{onClose();onResumeSelected();v.openDeveloper();}} className="vel-hover-gray" style={{display:'flex',alignItems:'center',gap:10,minHeight:44,border:0,background:'transparent',borderRadius:999,padding:'0 14px',fontSize:14,color:BLUE,cursor:'pointer',textAlign:'left'}}>Modo desenvolvedor</button>}
        <div style={{ fontSize: 11, fontWeight: 600, color: '#8a94a6', padding: '18px 10px 6px' }}>Meus currículos</div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {v.historyLoading && <div role="status" style={{padding:'9px 10px',fontSize:13,color:'#8a94a6'}}>Carregando seus currículos…</div>}
          {v.historyError && <div style={{padding:'9px 10px',fontSize:12,color:'#8a94a6'}}><p role="alert" style={{margin:'0 0 6px'}}>{v.historyError}</p><button type="button" onClick={()=>void v.refreshHistory()} className="vel-hover-gray" style={{border:0,background:'#f7f8fa',borderRadius:999,padding:'7px 12px',color:BLUE,cursor:'pointer'}}>Tentar novamente</button></div>}
          {!v.historyLoading && items.length === 0 && <div style={{ padding: '9px 10px', fontSize: 13, color: '#8a94a6' }}>{q ? 'Nada encontrado.' : 'Seus currículos e conversas aparecem aqui depois do download.'}</div>}
          {items.map(r => (
            <div key={r.id} className="vel-resume-row" data-conversation-id={r.id} data-current={r.id===v.activeConversationId}>
            <button aria-current={r.id===v.activeConversationId?'page':undefined} onClick={() => { onClose(); onResumeSelected(); v.openSaved(r); }} style={{ flex:1,minWidth:0,display: 'flex', flexDirection: 'column', gap: 3, padding: '11px 10px', borderRadius: 12, cursor: 'pointer', border: 'none', background:'transparent', textAlign: 'left' }}>
              <span style={{ width:'100%',fontSize: 14, color: '#0f1729',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis' }}>{r.resume.personalInfo.jobTitle || 'Currículo'} · {r.resume.personalInfo.name || 'Sem nome'}</span>
              <span style={{ width:'100%',fontSize: 12, color: '#8a94a6',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis' }}>{r.flow?.msgs.at(-1)?.text || 'Currículo salvo'} </span>
              <span style={{ fontSize: 10, color: '#8a94a6' }}>{fmtDate(r.updatedAt)}</span>
            </button>
            <VelResumeActions name={r.resume.personalInfo.name||'Sem nome'} enabled={open} onAction={choice=>void action(r,choice)}/>
            </div>
          ))}
        </div>
        <PublicInformationLinks className="vel-drawer-information" onNavigate={onClose} />
        <VelDrawerAccount auth={auth} onOpen={() => { onClose(); window.location.hash = '/perfil'; }} />
      </nav>
    </>
  );
}

/** Boas-vindas no mesmo painel arrastável das etapas. */
function SharedWelcomeBody({v}:{v:VelFlow}) {
  const offer=v.welcomeOffer;
  if(!offer)return null;
  const d={...offer,resume:v.resume,flow:v.flow};
  const order = FORM_STEPS.filter(k => !(d.flow.bin === 'no' && (k === 'exp' || k === 'period')));
  const doneN = order.filter(k => d.flow.done.includes(k)).length;
  const pct = order.length ? Math.round(doneN / order.length * 100) : 0;
  const name = d.resume.personalInfo.name.trim();
  const firstName = name.split(' ')[0];
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('') || 'V';
  const photo = d.resume.personalInfo.profilePicture;
  const falta = order.length - doneN;
  const commercial=!!d.commercial;
  const pago = !commercial&&d.whatsappPagamento === 'pago';
  const pixAberto = !commercial&&d.whatsappPagamento === 'pix_aberto';
  return <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:14,textAlign:'center'}}>
        <div style={{ position: 'relative' }}>
          {photo
            ? <img src={photo} alt="" style={{ width: 68, height: 68, borderRadius: '50%', objectFit: 'cover', boxShadow: '0 0 0 3px #fff, 0 0 0 4px #e3e7ed' }} />
            : <div style={{ width: 68, height: 68, borderRadius: '50%', background: '#eff6ff', color: BLUE, fontSize: 24, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{initials}</div>}
          <span title={commercial?'Preparado pela equipe comercial':'Veio do WhatsApp'} style={{ position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: '50%', background: commercial?BLUE:'#25D366', boxShadow: '0 0 0 3px #fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {commercial?<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true"><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/></svg>:<svg width="14" height="14" viewBox="0 0 24 24" fill="#fff" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.3.5-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l2 1c.3.1.4.2.5.3.1.2.1.7-.1 1.3z" /></svg>}
          </span>
        </div>
        <div className="vel-sticky-title" style={{position:'sticky',top:20,zIndex:3,width:'100%',display:'flex',flexDirection:'column',gap:6}}>
          <div className="vel-title-scroll-blur" aria-hidden="true"><GradualBlur target="parent" position="top" height="100%" strength={2} divCount={5} curve="bezier" exponential={true} /></div>
          <span id="vel-wa-t" style={{ fontSize: 21, fontWeight: 600, letterSpacing: '-.01em', color: '#0f1729' }}>{firstName ? `Oi, ${firstName}! 👋` : 'Oi! 👋'}</span>
        </div>
        <div>
          <span style={{ fontSize: 14, lineHeight: 1.55, color: '#5f6b7f' }}>
            {commercial?'Nossa equipe comercial preparou este currículo para você com a IA da Vel, a partir de informações profissionais públicas. Revise e ajuste o que quiser.':<>Que bom te ver por aqui. Este é o currículo que você montou no WhatsApp. {pago ? '' : falta > 0 ? 'Continue de onde parou, com a prévia ao vivo.' : 'Está tudo preenchido: confira e ajuste o que quiser.'}</>}
          </span>
        </div>
        {(pago || pixAberto) && (
          <div role="note" style={{ width: '100%', boxSizing: 'border-box', borderRadius: 16, padding: '11px 13px', textAlign: 'left', fontSize: 13, lineHeight: 1.5, background: pago ? '#ecfdf3' : '#fffaeb', color: pago ? '#05603a' : '#93370d' }}>
            {pago
              ? <><strong>✅ Já está pago.</strong> Seus arquivos (PDF, PNG e Word) estão na conversa do WhatsApp. Atualizações para a mesma pessoa podem ser baixadas sem novo pagamento.</>
              : <><strong>Pix em aberto no WhatsApp.</strong> Se você pagar por lá, os arquivos chegam na conversa: não precisa pagar de novo aqui.</>}
          </div>
        )}
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6, background: '#f7f8fa', borderRadius: 18, padding: '12px 14px', boxSizing: 'border-box', textAlign: 'left' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5 }}>
            <span style={{ color: '#0f1729', fontWeight: 500 }}>{doneN} de {order.length} etapas feitas</span>
            <span style={{ color: commercial?BLUE:'#1a9e52', fontWeight: 500 }}>{commercial?'Equipe comercial':'via WhatsApp'}</span>
          </div>
          <div style={{ height: 6, borderRadius: 3, background: '#e3e7ed', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${pct}%`, background: BLUE, borderRadius: 3, transition: 'width .6s ease' }} />
          </div>
        </div>
  </div>;
}

function SharedWelcomeActions({v,onInformation}:{v:VelFlow;onInformation:()=>void}) {
  const d=v.welcomeOffer;
  if(!d)return null;
  const commercial=!!d.commercial,pago=!commercial&&d.whatsappPagamento==='pago';
  const falta=v.pending().length;
  return <div style={{display:'flex',flexDirection:'column',gap:2}}>
          {commercial?<>
            <button onClick={v.viewDraft} className="vel-hover-primary vel-press-sm" style={{height:52,border:'none',borderRadius:999,background:BLUE,color:'#fff',fontSize:15.5,fontWeight:500,cursor:'pointer'}}>Revisar e editar</button>
            <button data-commercial-information onClick={()=>onInformation()} className="vel-hover-gray" style={{minHeight:46,border:'none',borderRadius:999,background:'transparent',color:BLUE,fontSize:13.5,fontWeight:500,cursor:'pointer'}}>Informações sobre este currículo</button>
          </>:pago ? (
            <>
              <button onClick={v.viewDraft} className="vel-hover-primary vel-press-sm" style={{ height: 52, border: 'none', borderRadius: 999, background: BLUE, color: '#fff', fontSize: 15.5, fontWeight: 500, cursor: 'pointer' }}>Ver o currículo</button>
              <button onClick={v.continueDraft} className="vel-hover-gray" style={{ height: 46, border: 'none', borderRadius: 999, background: 'transparent', color: BLUE, fontSize: 14.5, fontWeight: 500, cursor: 'pointer' }}>Editar mesmo assim</button>
            </>
          ) : (
            <>
              <button onClick={v.continueDraft} className="vel-hover-primary vel-press-sm" style={{ height: 52, border: 'none', borderRadius: 999, background: BLUE, color: '#fff', fontSize: 15.5, fontWeight: 500, cursor: 'pointer' }}>{falta > 0 ? 'Continuar editando' : 'Revisar e baixar'}</button>
              <button onClick={v.viewDraft} className="vel-hover-gray" style={{ height: 46, border: 'none', borderRadius: 999, background: 'transparent', color: BLUE, fontSize: 14.5, fontWeight: 500, cursor: 'pointer' }}>Só quero ver o currículo</button>
            </>
          )}
  </div>;
}

function CommercialResumeInformation({onClose}:{onClose:()=>void}) {
  const dialog=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{dialog.current?.focus({preventScroll:true});},[]);
  return <div style={{position:'absolute',inset:0,zIndex:40,display:'flex',alignItems:'flex-end',justifyContent:'center',padding:'24px 16px calc(16px + env(safe-area-inset-bottom))',boxSizing:'border-box',background:'rgba(15,23,41,.28)',backdropFilter:'blur(8px) saturate(140%)',WebkitBackdropFilter:'blur(8px) saturate(140%)',animation:'vin .3s ease both'}}>
    <div ref={dialog} className="vel-commercial-info-dialog" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="vel-commercial-info" onKeyDown={event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();return;}
      if(event.key!=='Tab')return;
      const frame=event.currentTarget,items=Array.from(frame.querySelectorAll<HTMLElement>('button:not([disabled]),summary,a[href]')).filter(item=>item.getClientRects().length>0),first=items[0],last=items[items.length-1];
      if(!first){event.preventDefault();return;}
      if(event.shiftKey&&(document.activeElement===first||document.activeElement===frame)){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    }} style={{position:'relative',width:'100%',maxWidth:400,maxHeight:'100%',overflow:'hidden',minHeight:0,outline:'none',background:'#fff',borderRadius:28,boxShadow:'0 -4px 40px rgba(15,23,41,.18),0 0 0 1px rgba(15,23,41,.04)',boxSizing:'border-box',display:'flex',flexDirection:'column',alignItems:'center',textAlign:'center',animation:'vpop .5s cubic-bezier(.34,1.56,.64,1) both'}}>
          <div data-commercial-info-body style={{width:'100%',minHeight:0,flex:'1 1 auto',overflowY:'auto',overscrollBehavior:'contain'}}>
          <div style={{display:'flex',flexDirection:'column',gap:14,padding:'24px 22px 98px',boxSizing:'border-box'}}>
          <div className="vel-sticky-title vel-commercial-info-title" style={{position:'sticky',top:24,zIndex:3,flexShrink:0}}>
            <div className="vel-title-scroll-blur" aria-hidden="true"><GradualBlur target="parent" position="top" height="100%" strength={2} divCount={5} curve="bezier" exponential={true} /></div>
            <span id="vel-commercial-info" style={{fontSize:20,fontWeight:500,color:'#0f1729'}}>Sobre este currículo</span>
          </div>
          <div style={{display:'flex',flexDirection:'column',gap:16,textAlign:'left',fontSize:13,lineHeight:1.6,color:'#5f6b7f'}}>{COMMERCIAL_RESUME_NOTICE.map(section=><div key={section.title}><strong style={{display:'block',fontWeight:500,color:'#0f1729',marginBottom:4}}>{section.title}</strong><p style={{margin:0}}>{section.text}</p></div>)}</div>
          <details style={{width:'100%',boxSizing:'border-box',borderRadius:16,padding:'12px 14px',background:'#f7f8fa',textAlign:'left',fontSize:13,lineHeight:1.6,color:'#5f6b7f'}}>
            <summary style={{cursor:'pointer',fontWeight:500,color:BLUE}}>LGPD e seus direitos</summary>
            <div style={{display:'flex',flexDirection:'column',gap:14,marginTop:14}}>
              {COMMERCIAL_RESUME_LEGAL_NOTICE.map(section=><div key={section.title}><strong style={{display:'block',fontWeight:500,color:'#0f1729',marginBottom:4}}>{section.title}</strong><p style={{margin:0}}>{section.text}</p></div>)}
              <div style={{display:'flex',flexWrap:'wrap',gap:14}}>{COMMERCIAL_RESUME_LEGAL_SOURCES.map(source=><a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer" style={{color:BLUE,textDecoration:'underline',textUnderlineOffset:3}}>{source.label}</a>)}</div>
            </div>
          </details>
          <div style={{width:'100%',textAlign:'left',fontSize:12,lineHeight:1.6,color:'#5f6b7f'}}><strong style={{display:'block',fontWeight:500,color:'#0f1729'}}>Responsável e contato</strong><p style={{margin:0}}>{COMMERCIAL_RESUME_CONTROLLER.name} · {COMMERCIAL_RESUME_CONTROLLER.brand}</p><p style={{margin:'4px 0 0'}}>{COMMERCIAL_RESUME_CONTROLLER.contact}</p></div>
          </div>
          </div>
          <div className="vel-commercial-info-footer">
            <div className="vel-commercial-info-footer-blur" aria-hidden="true">
              <GradualBlur target="parent" position="bottom" height="100%" strength={2} divCount={5} curve="bezier" exponential={true} />
            </div>
            <button onClick={()=>onClose()} className="vel-hover-primary vel-press-sm" style={{width:'100%',height:50,border:0,borderRadius:999,background:BLUE,color:'#fff',fontSize:15,fontWeight:500,cursor:'pointer'}}>Voltar ao currículo</button>
          </div>
    </div>
  </div>;
}

function ResumeDialog({ v }: { v: VelFlow }) {
  const d = v.resumeOffer;
  if (!d) return null;
  const order = FORM_STEPS.filter(k => !(d.flow.bin === 'no' && (k === 'exp' || k === 'period')));
  const doneN = order.filter(k => d.flow.done.includes(k)).length;
  const ago = Math.max(0, Date.now() - d.t);
  const when = d.fromWhatsapp ? 'do WhatsApp' : d.fromClassic ? 'do editor anterior' : ago < 60e3 ? 'salvo agora' : ago < 3600e3 ? `salvo há ${Math.round(ago / 60e3)} min` : ago < 86400e3 ? `salvo há ${Math.round(ago / 3600e3)} h` : `salvo há ${Math.round(ago / 86400e3)} dia(s)`;
  const firstName = d.resume.personalInfo.name.split(' ')[0];
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, boxSizing: 'border-box', background: 'rgba(15,23,41,.28)', backdropFilter: 'blur(8px) saturate(140%)', WebkitBackdropFilter: 'blur(8px) saturate(140%)', animation: 'vin .3s ease both' }}>
      <div role="dialog" aria-modal="true" aria-labelledby="vel-resume-t" style={{ width: '100%', maxWidth: 360, background: '#fff', borderRadius: 28, boxShadow: '0 20px 50px rgba(15,23,41,.22)', padding: '28px 22px 14px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, textAlign: 'center', animation: 'vpop .45s cubic-bezier(.34,1.56,.64,1) both' }}>
        <div style={{ width: 64, height: 64, borderRadius: '50%', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke={BLUE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7.5V12l3 2" /></svg>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span id="vel-resume-t" style={{ fontSize: 20, fontWeight: 600, letterSpacing: '-.01em', color: '#0f1729' }}>Continuar de onde parou?</span>
          <span style={{ fontSize: 14, lineHeight: 1.55, color: '#5f6b7f' }}>{d.fromWhatsapp
            ? `${firstName ? `${firstName}, trouxe` : 'Trouxe'} o currículo que você começou no WhatsApp. Vamos continuar daqui?`
            : `${firstName ? `${firstName}, encontrei` : 'Encontrei'} um currículo em produção! Vamos continuar de onde parou ou começamos um novo?`}</span>
        </div>
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6, background: '#f7f8fa', borderRadius: 18, padding: '12px 14px', boxSizing: 'border-box', textAlign: 'left' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5 }}>
            <span style={{ color: '#0f1729', fontWeight: 500 }}>{doneN} de {order.length} etapas feitas</span>
            <span style={{ color: '#8a94a6' }}>{when}</span>
          </div>
          <div style={{ height: 6, borderRadius: 3, background: '#e3e7ed', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${order.length ? Math.round(doneN / order.length * 100) : 0}%`, background: BLUE, borderRadius: 3 }} />
          </div>
        </div>
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 2, marginTop: 4 }}>
          <button onClick={v.continueDraft} className="vel-hover-primary vel-press-sm" style={{ height: 52, border: 'none', borderRadius: 999, background: BLUE, color: '#fff', fontSize: 15.5, fontWeight: 500, cursor: 'pointer' }}>Continuar editando</button>
          <button onClick={v.discardDraft} className="vel-hover-gray" style={{ height: 46, border: 'none', borderRadius: 999, background: 'transparent', color: '#5f6b7f', fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>Começar do zero</button>
        </div>
      </div>
    </div>
  );
}

/** Confirmações ("tem certeza?") ficam disponíveis para todas as etapas. */
export default function VelApp() {
  const [accountRoute, setAccountRoute] = useState(() => velAccountRoute(window.location.hash));
  useEffect(() => {
    const sync = () => setAccountRoute(velAccountRoute(window.location.hash));
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return (
    <ConfirmProvider>
      {/* Mantém a conversa e o currículo ao voltar da conta. */}
      <div hidden={accountRoute !== null}>
        <VelScreen active={accountRoute === null} />
      </div>
      {accountRoute && <VelAccountScreen route={accountRoute} />}
    </ConfirmProvider>
  );
}

/**
 * Área realmente visível da tela (acima do teclado no celular).
 *
 * No iOS — e no Chrome do Android desde a versão 108 — abrir o teclado NÃO diminui a área de
 * layout: só a área visível encolhe, e o navegador rola a página para mostrar o campo. Com a
 * Vel em `position: fixed; inset: 0`, tudo era empurrado para cima e o painel continuava do
 * tamanho antigo, parte atrás do teclado. A Vel passa a ocupar exatamente esta caixa.
 */
function useVisibleViewport() {
  const read = () => {
    const vv = window.visualViewport;
    return { top: vv?.offsetTop ?? 0, height: vv?.height ?? window.innerHeight };
  };
  const [box, setBox] = useState(read);
  useEffect(() => {
    const vv = window.visualViewport;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setBox(prev => {
        const next = read();
        return Math.abs(next.top - prev.top) < 1 && Math.abs(next.height - prev.height) < 1 ? prev : next;
      }));
    };
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      cancelAnimationFrame(frame);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return box;
}

/** Trava a rolagem da página enquanto a Vel está aberta: ela é uma tela só, sem página atrás. */
function useLockPageScroll() {
  useEffect(() => {
    const els = [document.documentElement, document.body];
    const saved = els.map(el => [el.style.overflow, el.style.overscrollBehavior] as const);
    els.forEach(el => { el.style.overflow = 'hidden'; el.style.overscrollBehavior = 'none'; });
    return () => els.forEach((el, i) => { el.style.overflow = saved[i][0]; el.style.overscrollBehavior = saved[i][1]; });
  }, []);
}

function VelScreen({ active }: { active: boolean }) {
  const googleAccount = useGoogleAccount();
  const [pixMockActive, setPixMockActive] = useState(false);
  const v = useVelPixMock(useVelFlow(pixMockActive, !!googleAccount.account), setPixMockActive);
  useEffect(() => {
    if (v.flow.step === 'googleLogin' && googleAccount.account) v.finishGoogleInvite();
  }, [v.flow.step, v.finishGoogleInvite, googleAccount.account]);
  const confirm = useConfirm();
  useEffect(()=>{
    if(active&&import.meta.env.VITE_VEL_INTENT_SEMANTIC==='1')return scheduleIntentPreparation(()=>prepareIntentEngine('automatic'));
  },[active]);

  /** Botao "+": currículo novo, com o card de confirmacao da Vel (antes, a caixa nativa do navegador). */
  const novoCurriculo = async () => {
    if (!v.flow.done.length) return v.hardReset();
    const nome = v.resume.personalInfo.name.trim();
    const ok = await confirm({
      icon: <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={BLUE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M12 11v6M9 14h6" /></svg>,
      title: 'Começar um currículo novo?',
      message: v.history.some(c=>c.id===v.activeConversationId) ? 'Seu currículo e esta conversa continuam salvos em Meus currículos. Vamos começar uma nova conversa?' : nome
        ? `O currículo de ${nome.split(' ')[0]} que está aberto será apagado deste aparelho. Os que você já baixou continuam em Meus currículos.`
        : 'O currículo que está aberto será apagado deste aparelho. Os que você já baixou continuam em Meus currículos.',
      confirmLabel: 'Começar um novo',
      cancelLabel: 'Continuar neste',
    });
    if (ok) v.hardReset();
  };
  // The internal card uses the same panel without changing the saved editing step.
  const flow = v.workspace ? { ...v.flow, open: true, list: false } : v.flow;
  // Browsing jobs is a screen state, separate from the saved resume/editor flow.
  const [jobsOpen,setJobsOpen]=useState(false);
  const [jobsVisited,setJobsVisited]=useState(false);
  const view:VelView=jobsOpen?'jobs':flow.view;
  useEffect(()=>{if(flow.phase!==2||v.intro)setJobsOpen(false);},[flow.phase,v.intro]);
  const paymentConfirmed = !v.workspace && flow.step === 'pix' && v.pixState === 'confirmed';
  const welcomeActive=!!v.welcomeOffer&&!v.workspace&&!flow.list&&!flow.edit&&flow.step===v.welcomeOffer.flow.step;
  const [information,setInformation]=useState(false);
  const wasInformation=useRef(false);
  const stepMeta = useStepMeta(v);
  const meta: StepMeta = v.workspace ? {sub:'',subColor:'#8a94a6',ok:true,label:'Pronto',go:()=>v.setWorkspace(null)} : v.onePageOffer.offer ? {sub:'',subColor:'#8a94a6',auto:true} : v.pixMockActive ? {
    ...stepMeta,
    sub: flow.step === 'pix' ? 'Simulação sem cobrança · expira em 30 segundos' : flow.step === 'download' ? 'Pagamento simulado · escolha o formato' : flow.step === 'rate' ? 'Avaliação simulada · não será enviada' : 'Modo mock · sem cobrança',
    subColor: '#0056d6',
  } : stepMeta;
  const rootRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const jobsContentRef=useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const headerLogoRef = useRef<SVGSVGElement>(null);
  const [drawer, commitDrawer] = useState(false);
  const [rootH, setRootH] = useState(760);
  const [rootW, setRootW] = useState(390);
  const [safeTop, setSafeTop] = useState(0);
  const [modalH, setModalH] = useState(340);
  const panelGesture=useVelPanelDrag({open:flow.open,disabled:paymentConfirmed||jobsOpen,isolateMotion:true,
    prepare:()=>{if(!welcomeActive)v.setFlow(f=>panelOnReopen(f,v.pending(f.done,f.bin).length>0,v.isPaid));},
    commit:open=>{
      if(v.workspace){if(!open)v.setWorkspace(null);return;}
      if(!open)v.onePageOffer.cancel();
      v.setFlow(f=>({...f,open,...(open?{}:{list:false})}));
    },
  });
  const {drag,onDragStart,onDragMove,onDragEnd,onDragCancel,onBarPointerDown,onBarPointerMove,onBarPointerUp,onTitlePointerDown,onTitlePointerUp}=panelGesture;
  const [input, setInput] = useState('');
  useEffect(()=>setInput(''),[v.voiceContext]);
  const [inputFocused, setInputFocused] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [callActive, setCallActive] = useState(false);
  const voiceLevelRef = useRef(0);
  const callLevelRef = useRef(0);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [barH, setBarH] = useState(BAR_MIN);
  const mode = flow.list || meta.auto ? 'hidden' : meta.ok ? 'ready' : meta.sec ? 'sec' : 'hidden';
  const ctaVisible = welcomeActive || mode !== 'hidden';
  const footerSpace=welcomeActive?126:CTA_SPACE;
  useLayoutEffect(()=>{
    if(!welcomeActive||!flow.open)return;
    const frame=panelRef.current;
    if(!information)(wasInformation.current?frame?.querySelector<HTMLElement>('[data-commercial-information]'):frame)?.focus({preventScroll:true});
    wasInformation.current=information;
  },[welcomeActive,flow.open,information]);
  useEffect(()=>{if(!welcomeActive)setInformation(false);},[welcomeActive]);

  useEffect(() => { void trackVisitor(); }, []);

  const viewport = useVisibleViewport();
  // Teclado aberto: a área visível fica bem menor que a janela. Sem a barra de gestos à vista,
  // o respiro do safe-area viraria um vão entre o painel e o teclado.
  const keyboardOpen = viewport.height < window.innerHeight - 120;
  useLockPageScroll();

  // Foco/teclado: rola só o conteúdo do painel, depois de a geometria se acomodar.
  // Uma troca de card, perda de foco ou gesto manual cancela o pedido anterior.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || jobsOpen || !flow.open || drag.on) return;
    let timer = 0;
    let cancelLayout = () => {};
    const cancel = () => { clearTimeout(timer); cancelLayout(); };
    const reveal = (el: HTMLElement) => {
      cancel();
      timer = window.setTimeout(() => {
        cancelLayout = afterPanelLayout(panelRef.current, () => {
          if (!el.isConnected || !body.contains(el) || document.activeElement !== el) return;
          const box = body.getBoundingClientRect();
          const field = el.getBoundingClientRect();
          const top = box.top + 8;
          const bottom = box.bottom - (ctaVisible ? footerSpace : 18);
          const delta = field.height > bottom - top || field.top < top
            ? field.top - top : field.bottom > bottom ? field.bottom - bottom : 0;
          if (Math.abs(delta) > 2) body.scrollTo({ top: body.scrollTop + delta, behavior: panelScrollBehavior() });
        });
      }, 350);
    };
    const onFocus = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el?.matches?.('input, textarea, select')) return;
      reveal(el);
    };
    body.addEventListener('focusin', onFocus);
    body.addEventListener('focusout', cancel);
    body.addEventListener('pointerdown', cancel);
    body.addEventListener('wheel', cancel, { passive: true });
    const active = document.activeElement;
    if (active instanceof HTMLElement && body.contains(active) && active.matches('input, textarea, select')) reveal(active);
    return () => {
      cancel();
      body.removeEventListener('focusin', onFocus);
      body.removeEventListener('focusout', cancel);
      body.removeEventListener('pointerdown', cancel);
      body.removeEventListener('wheel', cancel);
    };
  }, [jobsOpen, flow.step, flow.list, flow.open, v.workspace, v.checkoutDocument, v.cardNonce, v.qrEditor.view, v.picker, v.cropping, viewport.height, ctaVisible, drag.on]);

  // Após a abertura, conversa e currículo compartilham o mesmo fundo do cabeçalho.
  const chromeColor = active && !v.intro ? '#eef0f4' : '#ffffff';
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && meta.getAttribute('content') !== chromeColor) meta.setAttribute('content', chromeColor);
    document.body.style.setProperty('background-color', chromeColor);
    document.documentElement.style.setProperty('background-color', chromeColor);
  }, [chromeColor]);

  useLayoutEffect(() => {
    const root = rootRef.current, modal = modalRef.current;
    if (!root || !modal) return;
    const measure = () => {
      setRootH(root.offsetHeight || 760);
      setRootW(root.offsetWidth || 390);
      // Mede o conteúdo + reserva FINAL do botão. O padding animado não deve
      // realimentar a transição de altura a cada frame.
      const content = modal.firstElementChild as HTMLElement | null;
      // Os 20px da alça estão no padding do scroll e são somados à altura em `full`.
      if (!jobsOpen && content) setModalH(content.offsetHeight + 2 + (ctaVisible ? footerSpace : 18));
      // Recuo do topo (entalhe, barra de status) já em px: o painel não pode subir por baixo dele.
      const header = headerRef.current;
      if (header) setSafeTop(parseFloat(getComputedStyle(header).paddingTop) || 0);
    };
    measure();
    if (!window.ResizeObserver) return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    // content-box ignora a animação do padding, mas acompanha expansões e conteúdo assíncrono.
    ro.observe(modal);
    return () => ro.disconnect();
  }, [jobsOpen, ctaVisible, footerSpace, welcomeActive, flow.step, flow.list, v.workspace, v.checkoutDocument, v.cardNonce]);

  // Volta ao topo da folha a cada troca de etapa.
  useLayoutEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [welcomeActive, flow.step, flow.list, flow.open, v.workspace, v.checkoutDocument, v.cardNonce]);

  // O foco vindo de um toque na prévia (item a expandir, QR) é lido na montagem do card; depois
  // disso não pode sobrar, ou reabriria o mesmo item em navegações que não vieram da prévia.
  useEffect(() => { if (v.focus) v.clearFocus(); }, [v.focus]); // eslint-disable-line react-hooks/exhaustive-deps

  // Um único pedido por mudança; mede o destino quando o painel acaba de se acomodar.
  useEffect(() => {
    const chat = chatRef.current;
    if (view !== 'chat' || !chat || drag.on) return;
    const cancel = afterPanelLayout(panelRef.current, () => {
      const top = Math.max(0, chat.scrollHeight - chat.clientHeight);
      if (Math.abs(top - chat.scrollTop) > 2) chat.scrollTo({ top, behavior: panelScrollBehavior() });
    });
    chat.addEventListener('pointerdown', cancel);
    chat.addEventListener('wheel', cancel, { passive: true });
    return () => { cancel(); chat.removeEventListener('pointerdown', cancel); chat.removeEventListener('wheel', cancel); };
  }, [view, flow.msgs.length, v.typing, flow.open, modalH, drag.on]);

  // Entrar na etapa Período sempre começa pelo mês de início.
  useEffect(() => { if (flow.step === 'period') v.setPeriodTab('start'); }, [flow.step]); // eslint-disable-line react-hooks/exhaustive-deps

  const p2 = flow.phase === 2;
  const desktop = rootW >= 768;
  const commitView=(next:VelView)=>{
    const focused=document.activeElement;
    if(focused instanceof HTMLElement&&focused.matches('input,textarea,select,[contenteditable="true"]'))focused.blur();
    setJobsOpen(next==='jobs');
    if(next==='jobs'){setJobsVisited(true);return;}
    v.setFlow(f=>({...f,view:next}));
    if(next==='chat'){v.setUnread(0);v.setToast(null);}
  };
  const touchLayout=!desktop||(rootW<1024&&window.matchMedia('(pointer: coarse)').matches);
  const viewSwipeEnabled=active&&p2&&touchLayout&&!v.intro&&!v.resumeOffer&&!drawer&&!information&&!keyboardOpen&&!inputFocused&&!voiceActive&&!callActive&&!v.workspace&&!v.cropping&&!v.picker&&v.importState!=='busy';
  const drawerSwipeEnabled=active&&touchLayout&&!v.intro&&!v.resumeOffer&&!information&&!keyboardOpen&&!inputFocused&&!v.workspace&&!v.cropping&&!v.picker&&v.importState!=='busy';
  const navigation=useVelViewSwipe(rootRef,{enabled:viewSwipeEnabled,drawerEnabled:drawerSwipeEnabled,drawer,view,context:v.resume,onSelect:commitView,onDrawerChange:commitDrawer});
  const {selectView,setDrawer}=navigation;
  useEffect(()=>{if(navigation.previewView==='jobs')setJobsVisited(true);},[navigation.previewView]);
  useEffect(()=>{if(p2)void import('./VelJobsView');},[p2]);
  const toggleGap = desktop ? 0 : 10;
  const sideSteps = !v.intro && !jobsOpen && rootW >= 1200 && viewport.height >= 600;
  useEffect(() => {
    if (sideSteps && flow.list) v.setFlow(f => ({ ...f, list: false, open: false }));
  }, [sideSteps, flow.list]);
  /*
   * Teto do painel. Com o teclado fechado = a tela disponível, deixando o cabeçalho (e, na fase
   * do currículo, o seletor Currículo/Conversa) à vista. O protótipo travava em 500px: em
   * celular alto o painel parava de crescer com metade da tela livre, e um curso ou experiência
   * a mais (ou o campo de e-mail do pagamento) virava rolagem em vez de o card crescer.
   *
   * Com o teclado aberto a área visível é pequena (em celular, menos da metade da tela) e
   * reservar o cabeçalho e o seletor deixava o conteúdo apertado: o painel pode subir até o
   * topo, por cima deles. Só cresce até onde o conteúdo precisa.
   */
  const cap = keyboardOpen
    ? Math.max(160, rootH - safeTop - TOP_GAP - KB_PAD - 20)
    : Math.max(240, rootH - (p2 ? 132 + toggleGap : 84) - (desktop ? 30 : 0));
  const full = 20 + Math.min(modalH, cap);
  /** Altura do painel recolhido: alça + barra de texto (que cresce com o texto). */
  const coll = 20 + barH;
  const {height:h,progress:p}=velPanelGeometry(coll,full,flow.open,drag);
  const panelMotion={source:panelGesture.motion,collapsed:coll,full,open:flow.open};
  const ease = VEL_PANEL_EASE;
  const padT = (p2 ? 140 + toggleGap : 90) + (desktop ? 16 : safeTop);
  // O blur do painel sobe (6rem - BLUR_UNDER) acima do topo: a última mensagem para acima dele, com folga.
  const chatBottomSpace = (96 - BLUR_UNDER) + 20 + (desktop ? 14 : 0);
  /** Altura do blur do cabeçalho: até logo abaixo do seletor (fase 2) ou do logo. */
  const headerBlurH = (p2 ? (desktop ? 64 : 100 + toggleGap) : 64) + safeTop;
  // No desktop, a folha fica entre o seletor (54 - 48 + 42px) e a barra,
  // com a mesma folga de 24px nos dois lados. A sombra pode ocupar essa folga.
  const previewTop = safeTop + (p2 ? (desktop ? 72 : 118 + toggleGap) : 76);
  // Preserva a folha já nos primeiros quadros da abertura do teclado, antes dos 120px.
  const previewScrollable = !desktop && (keyboardOpen || (
    viewport.height < window.innerHeight - 1 && Boolean(document.activeElement?.matches('input, textarea, [contenteditable="true"]'))
  ));
  const previewScrollPadding = previewScrollable ? 24 : 0;
  const previewBottom = keyboardOpen || previewScrollable
    ? coll + KB_PAD + (desktop ? 24 : 12) - previewScrollPadding
    : `calc(${coll + (desktop ? 48 : 22)}px + env(safe-area-inset-bottom))`;
  const jobsModel=useVelJobsModel({active:active&&(jobsOpen||navigation.previewView==='jobs')});
  const jobsDock=useVelJobsDock({active:active&&jobsOpen,query:jobsModel.query,onQuery:jobsModel.setQuery,
    filters:{location:jobsModel.search.location,mode:jobsModel.mode,category:jobsModel.category},onSearch:jobsModel.searchJobs,
    suggestedRole:v.resume.personalInfo.jobTitle,selectedJob:jobsModel.selected,availabilityConfirmed:!!jobsModel.selected&&jobsModel.jobs.some(job=>job.id===jobsModel.selected!.id),saved:!!jobsModel.selected&&jobsModel.savedIds.has(jobsModel.selected.id),onSave:jobsModel.save},
    {layer:rootRef,panel:panelRef,body:bodyRef,content:jobsContentRef,text:textRef,top:previewTop+10});
  const {content:jobsContent,footer:jobsFooter,...jobsSurface}=jobsDock.surface;
  // Campo de texto que cresce enquanto a pessoa digita; o painel recolhido cresce junto.
  useLayoutEffect(() => {
    const ta = textRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    const next = Math.min(ta.scrollHeight, TEXT_MAX);
    ta.style.height = `${next}px`;
    ta.style.overflowY = ta.scrollHeight > TEXT_MAX ? 'auto' : 'hidden';
    setBarH(Math.max(BAR_MIN, next + 14));
  }, [input,jobsOpen,jobsModel.query]);
  const rgb = v.intro ? '255,255,255' : '238,240,244';
  const doneN = v.order.filter(k => flow.done.includes(k)).length;
  const hidePlaceholder = inputFocused || voiceActive || callActive || input.length > 0;
  const ph = useRotatingPlaceholder(p2 ? PLACEHOLDERS_P2 : flow.step === 'name' ? PLACEHOLDERS_P1_NAME : PLACEHOLDERS_P1, hidePlaceholder);
  const showToast = !!v.toast && view === 'cv' && !flow.open && !(callActive && v.toast.typing);
  const blocked = !v.workspace && (v.typing || (flow.step === 'pix' && v.pixState === 'checking'));

  /** Toque numa parte do currículo: abre o card dela já em modo edição (ver `velEditTarget`). */
  const editFromPreview = (hit: PageHit) => {
    const target = resolveEditTarget(hit.binding, v.resume, v.order);
    if (!target) return;
    // Fecha o teclado, como o gesto de abrir o painel já faz, para o card não nascer sob ele.
    (document.activeElement as HTMLElement | null)?.blur?.();
    v.openCard(target);
  };

  const send = () => {
    const t = input.trim();
    if (!t || v.typing || v.processingText) return;
    setInput('');
    void v.handleText(t);
  };

  const ctaBg = meta.doneColor ? '#067647' : meta.busy ? '#5b8de0' : mode === 'ready' ? BLUE : '#f2f4f7';
  const ctaGo = () => { if (blocked) return; if (mode === 'ready' || mode === 'sec') meta.go?.(); };
  const ctaLabel = meta.label || (flow.edit ? 'Salvar' : 'Continuar');

  return (
    <div className="vel-root" ref={rootRef} data-active-view={view} data-view-swipe-enabled={viewSwipeEnabled} style={{ position: 'fixed', left: 0, right: 0, top: viewport.top, height: viewport.height, display: 'flex', flexDirection: 'column', background: v.intro ? '#fff' : '#eef0f4', overflow: 'clip', transition: 'background .5s ease' }}>

      {/* Os botões de 44px já ganham 5px na linha de 54px; mais 5px igualam os 10px laterais. */}
      <div ref={headerRef} style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 8, pointerEvents: 'none', paddingTop: desktop ? 'calc(16px + env(safe-area-inset-top))' : 'calc(5px + env(safe-area-inset-top))' }}>
        <div style={{ height: 54, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: desktop ? '0 24px' : '0 10px' }}>
          <button aria-label="Menu" data-public-return-focus onClick={() => setDrawer(true)} className="vel-hover-gray vel-glass-pill" style={{ pointerEvents: 'auto', width: 44, height: 44, border: 'none', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#0f1729" strokeWidth="1.8" strokeLinecap="round"><path d="M3.5 7h13M3.5 13h8" /></svg>
          </button>
          <VelLogo logoRef={headerLogoRef} style={{ visibility: v.intro ? 'hidden' : 'visible', position: 'absolute', left: desktop ? 84 : '50%', transform: desktop ? undefined : 'translateX(-50%)' }} />
          <VelHeaderActions jobs={jobsOpen} downloadAvailable={v.downloadAvailable} downloadChecking={v.downloadChecking} canDownload={v.canOpenDownload} onlySaved={jobsModel.onlySaved} onDownload={()=>{selectView('cv');v.openDownload();}} onSaved={()=>{jobsDock.close();jobsModel.setSelected(null);jobsModel.setOnlySaved(value=>!value);jobsModel.changePage(1);}} onNew={()=>{void novoCurriculo();}}/>
        </div>
        {p2 && !v.intro && (
          <div className="vel-view-toggle" style={{ display: 'flex', justifyContent: 'center', marginTop: desktop ? -48 : toggleGap, padding: '0 0 10px' }}>
            <VelViewToggle view={view} onSelect={selectView} />
          </div>
        )}
      </div>

      {v.intro && <VelIntro leaving={v.intro === 'leaving'} onBegin={v.beginIntro} rootRef={rootRef} headerLogoRef={headerLogoRef} desktop={desktop} price={v.price} />}
      <ResumeDialog v={v} />
      {information&&welcomeActive&&<CommercialResumeInformation onClose={()=>setInformation(false)}/>}
      <Drawer v={v} auth={googleAccount} open={drawer} onClose={() => setDrawer(false)} onResumeSelected={()=>setJobsOpen(false)} />

      {sideSteps && (
        <aside className="vel-steps-sidebar" aria-label="Etapas do currículo" {...((p2 ? !v.canEditFromPreview : v.typing || v.importState === 'busy' || v.cropping) ? { inert: '' } : {})}>
          <VelStepNavigation v={v} />
        </aside>
      )}

      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        {/* Conversa */}
        <div ref={chatRef} className="vel-view-layer" data-screen="chat" data-active={view === 'chat'} aria-hidden={view !== 'chat'} {...(view !== 'chat' ? { inert: '' } : {})} style={{ position: 'absolute', inset: 0, overflowY: 'auto' }}>
          <VelPanelChatBody motion={panelMotion} bottomSpace={chatBottomSpace} style={{ maxWidth: 720, margin: '0 auto', boxSizing: 'border-box', ...(sideSteps ? { width: 'calc(100% - 704px)' } : {}), padding: `${padT}px 20px 0`, display: 'flex', flexDirection: 'column', gap: 18 }}>
            {(v.intro ? [] : flow.msgs).map((m, i) => (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 10, animation: 'vin .32s cubic-bezier(.2,.8,.2,1) both' }}>
                {m.role === 'user'
                  ? <div style={{ alignSelf: 'flex-end', maxWidth: '78%', background: p2 ? '#fff' : '#f2f4f7', borderRadius: 22, padding: '10px 16px', fontSize: 15, lineHeight: 1.45 }}>{m.text}</div>
                  : <AsstText m={m} />}
                {m.role === 'asst' && m.gif && CHAT_GIFS[m.gif] && (
                  <img src={CHAT_GIFS[m.gif].src} alt={CHAT_GIFS[m.gif].alt} data-chat-gif={m.gif} loading="lazy" decoding="async" onLoad={() => { const chat = chatRef.current; if (chat && i === flow.msgs.length - 1) chat.scrollTo({ top: chat.scrollHeight, behavior: panelScrollBehavior() }); }} style={{ display: 'block', width: 'auto', height: 'auto', maxWidth: 'min(200px, 65%)', maxHeight: 160, borderRadius: 16, alignSelf: 'flex-start', objectFit: 'contain' }} />
                )}
                {(m.action || m.extra) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {[m.action, m.extra].filter((a): a is ChatAction => !!a).map(a => (
                      <button key={a.label} onClick={() => v.runAction(a)} className="vel-hover-blue vel-press" style={{ height: 40, border: 'none', borderRadius: 999, background: '#eff6ff', color: BLUE, padding: '0 16px 0 12px', fontSize: 13.5, fontWeight: 500, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, transition: 'background .15s' }}>
                        <EditIcon />{a.label}
                      </button>
                    ))}
                  </div>
                )}
                {!!m.choices?.length && (
                  <div role="group" aria-label="Esclarecer pedido" style={{display:'flex',flexWrap:'wrap',gap:8}}>
                    {m.choices.map(a=><button key={a.label} disabled={v.typing||v.processingText} onClick={()=>v.runAction(a)} className="vel-hover-blue vel-press" style={{minHeight:40,border:0,borderRadius:999,background:'#eff6ff',color:BLUE,padding:'8px 16px',fontSize:13.5,cursor:'pointer'}}>{a.label}</button>)}
                  </div>
                )}
                {/* Sugestões da Vel: só na última resposta e com a conversa parada. */}
                {m.role === 'asst' && !!m.suggestions?.length && i === flow.msgs.length - 1 && !v.typing && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {m.suggestions.map((s, k) => (
                      <button key={s} onClick={() => void v.handleText(s, true)} className="vel-hover-gray vel-press" style={{ height: 36, border: 'none', borderRadius: 999, background: p2 ? '#fff' : '#f2f4f7', color: '#0f1729', padding: '0 14px', fontSize: 13, fontWeight: 500, cursor: 'pointer', animation: `vpop .45s ${k * 0.06}s cubic-bezier(.34,1.56,.64,1) both` }}>{s}</button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {v.typing && <div style={{ padding: '6px 0', animation: 'vin .3s ease both' }}><Dots /></div>}
          </VelPanelChatBody>
        </div>

        {/* Mantém a folha montada na fase do currículo, inclusive durante a conversa.
            O recorte fica na vel-root, na borda da tela: as margens do preview só enquadram
            a folha e não devem cortar sua sombra nem o deslocamento durante o swipe. */}
        {(p2 || flow.view === 'cv') && (
          <div className="vel-preview-viewport vel-view-layer" data-screen="cv" data-active={view === 'cv'} data-scrollable={previewScrollable} aria-hidden={view !== 'cv'} {...(view !== 'cv' ? { inert: '' } : {})} style={{ position: 'absolute', top: previewTop - previewScrollPadding, left: desktop ? 64 : 0, right: desktop ? 64 : 0, bottom: previewBottom, padding: desktop ? 0 : `${previewScrollPadding}px 16px`, boxSizing: 'border-box' }}>
            <VelResumePreview resume={v.resume} isPaid={v.isPaid} showFillHints={v.pending().length > 0} keyboardOpen={previewScrollable} onEditTarget={editFromPreview} editEnabled={view === 'cv' && v.canEditFromPreview} delegateScreenSwipe={viewSwipeEnabled&&view==='cv'} showFitStatus={!(flow.open && flow.step === 'layout' && !flow.list && !v.workspace && !welcomeActive)} />
          </div>
        )}

        {p2&&<div className="vel-view-layer" data-screen="jobs" data-active={jobsOpen} aria-hidden={!jobsOpen} {...(!jobsOpen?{inert:''}:{})} style={{position:'absolute',inset:0}}>{(jobsVisited||navigation.previewView==='jobs')&&<React.Suspense fallback={<div style={{padding:`${previewTop+10}px 24px`}}>Carregando vagas…</div>}><VelJobsView model={jobsModel} active={(jobsOpen||navigation.previewView==='jobs')&&active} top={previewTop+10} suggestedRole={v.resume.personalInfo.jobTitle} onResume={()=>selectView('cv')}/></React.Suspense>}</div>}

        {/*
          Cabeçalho com o mesmo GradualBlur do painel (mesmas props), ancorado no topo: borra o
          conteúdo que rola por baixo do logo e do seletor. Substitui o degradê opaco anterior.
          A altura termina logo abaixo do seletor Currículo/Conversa (fase 2) ou do logo.
        */}
        <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: headerBlurH, zIndex: 4, pointerEvents: 'none' }}>
          <GradualBlur target="parent" position="top" height={`${headerBlurH}px`} strength={2} divCount={5} curve="bezier" exponential={true} opacity={1} />
        </div>
        <VelPanelBottomScrim motion={panelMotion} collapsed={view==='cv'&&!flow.open} style={{ position: 'absolute', left: 0, right: 0, bottom: -16, zIndex: 5, pointerEvents: 'none', opacity:'var(--vel-dock-alpha, 1)', ...scrim(rgb, 'bottom'), transition: drag.on ? 'none' : `height .5s ${ease}` }} />
        {jobsOpen&&jobsDock.open&&!jobsDock.showJob&&<button type="button" className="vel-jobs-filter-backdrop" style={{zIndex:8}} tabIndex={-1} aria-label="Fechar filtros" onClick={jobsDock.close}/>}

        {/* Painel inferior. Fica acima do cabeçalho (zIndex 8): quando sobe, ele e o blur cobrem o seletor e o logo, em vez de o seletor aparecer por cima do card. */}
        <div className="vel-resume-dock" data-shared-dock data-dock-mode={jobsOpen?'jobs':'resume'} data-active={true} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 9, display: 'flex', justifyContent: 'center', padding: keyboardOpen ? `0 ${desktop ? 24 : 12}px ${KB_PAD}px` : `0 ${desktop ? 24 : 12}px calc(${desktop ? 24 : 10}px + env(safe-area-inset-bottom))`, pointerEvents: 'none', visibility: v.intro ? 'hidden' : undefined }}>
          <div data-view-swipe-ignore style={{ position: 'relative', width: '100%', maxWidth: desktop ? 520 : 460, pointerEvents: 'auto' }}>
            <VelActionToast key={v.voiceContext} toast={v.toast} active={showToast} onOpen={() => selectView('chat')} onAction={v.runAction} />

            <VelDockBlur motion={jobsOpen?jobsDock.surface.motion:panelMotion} bandClass={jobsOpen?'vel-jobs-dock-blur':''} fillClass={jobsOpen?'vel-jobs-dock-blur-fill':''} progress={jobsOpen?jobsDock.surface.progress:p} dragging={jobsOpen?jobsDock.surface.dragging:drag.on} hidden={!!v.intro || callActive && !flow.open}/>
            <VelVoiceBackdrop levelRef={voiceLevelRef} active={!jobsOpen && voiceListening && !callActive && !v.intro && !flow.open && !drag.on} />
            {active && <div className="vel-dock-resume-call" style={{display:'contents'}} aria-hidden={jobsOpen||undefined} {...(jobsOpen?{inert:''}:{})}><VelVoiceCall value={input} onSend={send} onUtterance={v.handleText} busy={v.typing || v.processingText} dictationActive={voiceActive} enabled={!jobsOpen && !v.intro && !v.workspace} contextKey={v.voiceContext} expanded={!jobsOpen && flow.open} levelRef={callLevelRef} onActiveChange={setCallActive} /></div>}
            <VelPanelSurface stateProps={jobsOpen?jobsSurface:undefined} panelRef={panelRef} bodyRef={bodyRef} contentRef={modalRef}
              motion={panelMotion} open={flow.open} height={h} progress={p} dragging={drag.on} barHeight={barH}
              scrollable={modalH>cap} handle={panelGesture} barGesture={panelGesture}
              footerSpace={footerSpace} footerVisible={ctaVisible} barHidden={callActive}
              panelProps={{role:welcomeActive&&flow.open?'dialog':undefined,'aria-labelledby':welcomeActive&&flow.open?'vel-wa-t':undefined,tabIndex:welcomeActive?-1:undefined,'data-call-active':callActive,'data-payment-confirmed':paymentConfirmed,'aria-hidden':information || callActive && !flow.open || undefined,...(information || callActive && !flow.open?{inert:''}:{}),style:{background:paymentConfirmed?PAYMENT_CONFIRMATION_COLOR:undefined,...(paymentConfirmed?{boxShadow:'0 0 0 1px #07834c,0 10px 30px #07834c33'}:{})}}}
              content={<>
                    <div hidden={jobsOpen} aria-hidden={jobsOpen||undefined} {...(jobsOpen?{inert:''}:{})}><div key={`${welcomeActive}-${!!v.workspace}-${flow.list}-${flow.step}-${v.checkoutDocument}-${v.cardNonce}`} onPointerDown={onTitlePointerDown} onPointerMove={onDragMove} onPointerUp={onTitlePointerUp} onPointerCancel={onDragCancel} style={{ display: 'flex', flexDirection: 'column', gap: 4, minHeight: flow.list ? 0 : 120, opacity: !v.workspace && v.typing && !p2 ? 0.45 : 1, transition: 'opacity .25s', animation: `${flow.dir > 0 ? 'vR' : 'vL'} .45s cubic-bezier(.2,.8,.2,1) both` }}>
                      <VoiceConversationActive.Provider value={callActive}>
                        {v.workspace ? <React.Suspense fallback={<div style={{height:120}}/>}><VelWorkspaceCard access={v.workspace} resume={v.resume} onClose={()=>v.setWorkspace(null)} onStartPixMock={v.startPixMock}/></React.Suspense> : v.onePageOffer.offer ? <ResumeOnePageOffer onAccept={v.onePageOffer.accept} onDismiss={v.onePageOffer.dismiss}/> : welcomeActive ? <SharedWelcomeBody v={v}/> : flow.list ? <StepList v={v} /> : flow.step === 'googleLogin' ? <VelPaidGoogleInvite auth={googleAccount} onSkip={v.finishGoogleInvite} /> : <StepBody v={v} meta={meta} />}
                        {v.pixMockActive && !v.workspace && !paymentConfirmed && <VelPixMockControls v={v}/>}
                      </VoiceConversationActive.Provider>
                    </div></div>
                    <div ref={jobsContentRef} hidden={!jobsOpen} aria-hidden={!jobsOpen||undefined} {...(!jobsOpen?{inert:''}:{})}>{jobsContent}</div>
              </>} footer={<>
                <div style={{display:jobsOpen?'none':'contents'}} aria-hidden={jobsOpen||undefined} {...(jobsOpen?{inert:''}:{})}>
                  <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: -28, bottom: 0, zIndex: -1, pointerEvents: 'none', ...scrim('255,255,255', 'bottom') }} />
                  {welcomeActive?<SharedWelcomeActions v={v} onInformation={()=>setInformation(true)}/>:<button onClick={ctaGo} disabled={meta.disabled} className="vel-press-sm" style={{ position: 'relative', width: '100%', height: 50, border: 'none', borderRadius: 999, background: ctaBg, cursor: meta.disabled ? 'default' : 'pointer', overflow: 'hidden', transition: 'background .4s ease' }}>
                    <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14.5, fontWeight: 500, color: '#0f1729', opacity: mode === 'ready' ? 0 : 1, transform: mode === 'ready' ? 'translateY(-16px)' : 'none', transition: `opacity .3s, transform .45s ${ease}` }}>{meta.sec || ''}</span>
                    <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 15, fontWeight: 500, color: '#fff', opacity: mode === 'ready' ? 1 : 0, transform: mode === 'ready' ? 'none' : 'translateY(16px)', transition: `opacity .3s, transform .45s ${ease}` }}>
                      {ctaLabel}
                    </span>
                  </button>}
                </div><div style={{display:jobsOpen?'contents':'none'}} aria-hidden={!jobsOpen||undefined} {...(!jobsOpen?{inert:''}:{})}>{jobsFooter}</div>
              </>} bar={<>
                  <span className="vel-dock-mode-stack">
                   <span className="vel-dock-resume-controls" aria-hidden={jobsOpen||undefined} {...(jobsOpen?{inert:''}:{})}>
                  <button aria-label={sideSteps ? 'Anexos' : 'Etapas'} onClick={() => sideSteps ? v.openStep('attachments') : v.setFlow(f => ({ ...f, open: true, list: true }))} className="vel-hover-gray" style={{ position: 'relative', width: 40, height: 40, flex: 'none', border: 'none', background: 'transparent', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {sideSteps ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0f1729" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V3M7 8l5-5 5 5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></svg> : <><svg width="36" height="36" viewBox="0 0 36 36" style={{ position: 'absolute', inset: 2, transform: 'rotate(-90deg)' }}>
                      <circle cx="18" cy="18" r="16" fill="none" stroke="#e6e9ee" strokeWidth="2.5" />
                      <circle cx="18" cy="18" r="16" fill="none" stroke={BLUE} strokeWidth="2.5" strokeLinecap="round" strokeDasharray="100.53" strokeDashoffset={(100.53 * (1 - doneN / v.order.length)).toFixed(2)} style={{ transition: `stroke-dashoffset .9s ${ease}` }} />
                    </svg>
                    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="#0f1729" strokeWidth="2" strokeLinecap="round" style={{ position: 'relative' }}><path d="M3.5 7h13M3.5 13h8" /></svg></>}
                  </button>
                   </span><span className="vel-dock-jobs-controls" aria-hidden={!jobsOpen||undefined} {...(!jobsOpen?{inert:''}:{})}>
                    <button ref={jobsDock.filterButton} type="button" className="vel-jobs-filter-toggle vel-hover-gray" aria-label={jobsDock.count?`Filtros de vagas, ${jobsDock.count} ativos`:'Filtros de vagas'} aria-expanded={jobsDock.open} aria-controls={jobsDock.id} onClick={jobsDock.expand}><SlidersHorizontal size={20}/>{jobsDock.count>0&&<span>{jobsDock.count}</span>}</button>
                   </span>
                  </span>
                  <div style={{ position: 'relative', flex: 1, minWidth: 0, display: 'flex' }}>
                    {/* Cresce com o texto (até ~5 linhas). Enter envia; Shift+Enter quebra a linha. */}
                    <textarea ref={textRef} className="vel-message-input" rows={1} wrap={jobsOpen?'off':'soft'}
                      value={jobsOpen?jobsModel.query:input} onFocus={() => setInputFocused(true)} onBlur={() => setInputFocused(false)}
                      onChange={e => jobsOpen?jobsModel.setQuery(e.target.value.replace(/\n/g,' ')):setInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && (jobsOpen||!e.shiftKey)) { e.preventDefault(); if(jobsOpen)jobsDock.submit();else send(); } }}
                      aria-label={jobsOpen?'Cargo ou empresa':'Mensagem para a Vel'} enterKeyHint={jobsOpen?'search':'send'}
                      style={{ flex: 1, minWidth: 0, height: 42, border: 'none', outline: 'none', resize: 'none', fontSize: 16, lineHeight: '22px', padding: '10px 2px', background: 'transparent', color: '#0f1729', position: 'relative', zIndex: 1, boxSizing: 'border-box', display: 'block', overflowY: 'hidden', fontFamily: 'inherit' }} />
                    {!hidePlaceholder && <span className="vel-dock-resume-placeholder" aria-hidden="true" style={{ position: 'absolute', left: 2, right: 0, top: 10, lineHeight: '22px', fontSize: 15, color: '#8a94a6', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', pointerEvents: 'none', opacity: ph.visible ? 'calc(1 - var(--vel-bar-jobs,0))' : 0, transform: `translateY(${ph.visible ? 0 : -6}px)`, transition: 'opacity 1s ease, transform 1s cubic-bezier(.4,0,.2,1)' }}>{ph.text}</span>}
                    {!jobsModel.query&&!inputFocused&&!voiceActive&&<span className="vel-dock-jobs-placeholder" aria-hidden="true">Buscar vagas</span>}
                    <span className="vel-dock-draft-preview vel-dock-resume-controls" style={{color:input?'#0f1729':'#8a94a6',fontSize:input?16:15}} aria-hidden="true">{input||ph.text}</span>
                    <span className="vel-dock-draft-preview vel-dock-jobs-controls" style={{color:jobsModel.query?'#0f1729':'#8a94a6',fontSize:jobsModel.query?16:15}} aria-hidden="true">{jobsModel.query||'Buscar vagas'}</span>
                  </div>
                  {active && <VoiceConversationActive.Provider value={callActive}><VoiceInput contextKey={v.voiceContext*2+Number(jobsOpen)} value={jobsOpen?jobsModel.query:input} onChange={jobsOpen?jobsModel.setQuery:setInput} textareaRef={textRef} label={jobsOpen?'Ditar busca de vagas':'Ditar mensagem'} onActiveChange={setVoiceActive} onListeningChange={setVoiceListening} levelRef={voiceLevelRef} /></VoiceConversationActive.Provider>}
                  <span className="vel-dock-mode-stack">
                    <span className="vel-dock-jobs-controls" aria-hidden={!jobsOpen||undefined} {...(!jobsOpen?{inert:''}:{})}><button type="button" className="vel-jobs-search-submit vel-hover-gray" aria-label="Buscar vagas" onClick={jobsDock.submit}><Search size={20}/></button></span>
                  </span>
              </>}/>
          </div>
        </div>
      </div>
    </div>
  );
}
