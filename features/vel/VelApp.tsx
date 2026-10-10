import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './vel.css';
import { useVelFlow, type VelFlow } from './useVelFlow';
import { useVelPixMock } from './useVelPixMock';
import VelPixMockControls from './VelPixMockControls';
import { PAYMENT_CONFIRMATION_COLOR } from '../../shared/paymentPresentation';
import { StepBody, StepList, useStepMeta, type StepMeta } from './VelSteps';
import VelIntro, { VelLogo } from './VelIntro';
import VelResumePreview from './VelResumePreview';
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
import { resolveEditTarget } from './velEditTarget';
import { afterPanelLayout, panelScrollBehavior } from './velPanelMotion';
import { panelOnReopen } from './velPanelReopen';
import VelAccountScreen from './VelAccountScreen';
import { velAccountRoute } from './velRoutes';
import { PublicInformationLinks } from '../public/PublicInformationLinks';
import {COMMERCIAL_RESUME_NOTICE,COMMERCIAL_RESUME_LEGAL_NOTICE,COMMERCIAL_RESUME_LEGAL_SOURCES,COMMERCIAL_RESUME_CONTROLLER} from '../../shared/commercialResume';
const VelWorkspaceCard=React.lazy(()=>import('./VelWorkspaceCard'));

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
const BLUR_UNDER = 56;
/** Altura do degradê com que a continuação do blur entra por baixo da faixa. */
const BLUR_BLEND = 24;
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

function Drawer({ v, open, onClose }: { v: VelFlow; open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const items = useMemo(() => {
    const list = [...v.history].reverse();
    const nq = q.trim().toLowerCase();
    return nq ? list.filter(r => `${r.personalInfo.name} ${r.personalInfo.jobTitle}`.toLowerCase().includes(nq)) : list;
  }, [q, v.history]);
  const name = v.resume.personalInfo.name;
  const fmtDate = (iso: string) => {
    const d = new Date(iso);
    const days = Math.floor((Date.now() - d.getTime()) / 86400000);
    if (days < 1) return 'Hoje';
    if (days < 2) return 'Ontem';
    return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
  };
  return (
    <>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(15,23,41,.18)', backdropFilter: open ? 'blur(8px)' : 'none', WebkitBackdropFilter: open ? 'blur(8px)' : 'none', zIndex: 20, opacity: open ? 1 : 0, pointerEvents: open ? 'auto' : 'none', transition: 'opacity .35s ease' }} />
      <nav aria-label="Menu" style={{ position: 'absolute', top: 12, bottom: 12, left: 0, width: 'calc(84% - 12px)', maxWidth: 308, background: '#fff', borderRadius: '0 28px 28px 0', boxShadow: '0 12px 40px -8px rgba(15,23,41,.22),0 0 0 .5px rgba(15,23,41,.05)', zIndex: 21, display: 'flex', flexDirection: 'column', padding: '18px 14px 20px', boxSizing: 'border-box', transform: open ? 'none' : 'translateX(calc(-100% - 24px))', opacity: open ? 1 : 0, transition: 'transform .42s cubic-bezier(.32,.72,0,1), opacity .3s ease' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '0 10px', height: 44 }}><VelLogo /></div>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar" style={{ background: '#f2f4f7', borderRadius: 999, height: 40, padding: '0 16px', fontSize: 14, color: '#0f1729', marginTop: 12, border: 'none', outline: 'none' }} />
        <button onClick={() => { onClose(); v.hardReset(); }} className="vel-hover-gray" style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10, height: 44, border: 'none', background: 'transparent', borderRadius: 999, padding: '0 14px', fontSize: 14, fontWeight: 500, color: '#0f1729', cursor: 'pointer', textAlign: 'left' }}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke={BLUE} strokeWidth="1.8" strokeLinecap="round"><path d="M9 3.5v11M3.5 9h11" /></svg>
          Novo currículo
        </button>
        {!!v.developerAccess&&<button onClick={()=>{onClose();v.openDeveloper();}} className="vel-hover-gray" style={{display:'flex',alignItems:'center',gap:10,minHeight:44,border:0,background:'transparent',borderRadius:999,padding:'0 14px',fontSize:14,color:BLUE,cursor:'pointer',textAlign:'left'}}>Modo desenvolvedor</button>}
        <div style={{ fontSize: 11, fontWeight: 600, color: '#8a94a6', padding: '18px 10px 6px', letterSpacing: '.05em' }}>MEUS CURRÍCULOS</div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {items.length === 0 && <div style={{ padding: '9px 10px', fontSize: 13, color: '#8a94a6' }}>{q ? 'Nada encontrado.' : 'Os currículos que você baixar aparecem aqui.'}</div>}
          {items.map(r => (
            <button key={r.savedAt} onClick={() => { onClose(); v.openSaved(r); }} className="vel-hover-gray" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 1, padding: '9px 10px', borderRadius: 12, cursor: 'pointer', border: 'none', background: 'transparent', textAlign: 'left' }}>
              <span style={{ fontSize: 14, color: '#0f1729' }}>Currículo · {r.personalInfo.jobTitle || r.personalInfo.name || 'Sem título'}</span>
              <span style={{ fontSize: 11, color: '#8a94a6' }}>{fmtDate(r.savedAt)}</span>
            </button>
          ))}
        </div>
        <PublicInformationLinks className="vel-drawer-information" onNavigate={onClose} />
        <button onClick={() => { onClose(); window.location.hash = '/perfil'; }} className="vel-hover-gray" style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 10, padding: 10, border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left', borderRadius: 12 }}>
          <span style={{ width: 34, height: 34, borderRadius: '50%', background: '#dbeafe', color: BLUE, fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{(name || 'V')[0].toUpperCase()}</span>
          <span style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 14, fontWeight: 500, color: '#0f1729' }}>{name || 'Visitante'}</span>
            <span style={{ fontSize: 11, color: '#8a94a6' }}>Conta e pagamentos</span>
          </span>
        </button>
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
              ? <><strong>✅ Já está pago.</strong> Seus arquivos (PDF, PNG e Word) estão na conversa do WhatsApp. Se mudar algo aqui, o novo download é cobrado à parte.</>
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

const scrim = (rgb: string, dir: 'top' | 'bottom'): React.CSSProperties => {
  const g = dir === 'top' ? '180deg' : '0deg';
  const m = dir === 'top' ? 'to bottom' : 'to top';
  return {
    background: `linear-gradient(${g},rgba(${rgb},.92) 0%,rgba(${rgb},.68) 44%,rgba(${rgb},.22) 72%,rgba(${rgb},0) 100%)`,
    backdropFilter: 'blur(2px) saturate(1.02)', WebkitBackdropFilter: 'blur(2px) saturate(1.02)',
    WebkitMaskImage: `linear-gradient(${m},#000 0%,rgba(0,0,0,.92) 52%,rgba(0,0,0,.34) 82%,transparent 100%)`,
    maskImage: `linear-gradient(${m},#000 0%,rgba(0,0,0,.92) 52%,rgba(0,0,0,.34) 82%,transparent 100%)`,
  };
};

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
  const [pixMockActive, setPixMockActive] = useState(false);
  const v = useVelPixMock(useVelFlow(pixMockActive), setPixMockActive);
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
      message: nome
        ? `O currículo de ${nome.split(' ')[0]} que está aberto será apagado deste aparelho. Os que você já baixou continuam em Meus currículos.`
        : 'O currículo que está aberto será apagado deste aparelho. Os que você já baixou continuam em Meus currículos.',
      confirmLabel: 'Começar um novo',
      cancelLabel: 'Continuar neste',
    });
    if (ok) v.hardReset();
  };
  // The internal card uses the same panel without changing the saved editing step.
  const flow = v.workspace ? { ...v.flow, open: true, list: false } : v.flow;
  const paymentConfirmed = !v.workspace && flow.step === 'pix' && v.pixState === 'confirmed';
  const welcomeActive=!!v.welcomeOffer&&!v.workspace&&!flow.list&&!flow.edit&&flow.step===v.welcomeOffer.flow.step;
  const [information,setInformation]=useState(false);
  const wasInformation=useRef(false);
  const stepMeta = useStepMeta(v);
  const meta: StepMeta = v.workspace ? {sub:'',subColor:'#8a94a6',ok:true,label:'Pronto',go:()=>v.setWorkspace(null)} : v.pixMockActive ? {
    ...stepMeta,
    sub: flow.step === 'pix' ? 'Simulação sem cobrança · expira em 30 segundos' : flow.step === 'download' ? 'Pagamento simulado · escolha o formato' : flow.step === 'rate' ? 'Avaliação simulada · não será enviada' : 'Modo mock · sem cobrança',
    subColor: '#0056d6',
  } : stepMeta;
  const rootRef = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const headerLogoRef = useRef<SVGSVGElement>(null);
  const [drawer, setDrawer] = useState(false);
  const [rootH, setRootH] = useState(760);
  const [rootW, setRootW] = useState(390);
  const [safeTop, setSafeTop] = useState(0);
  const [modalH, setModalH] = useState(340);
  const [drag, setDrag] = useState<{ on: boolean; dy: number }>({ on: false, dy: 0 });
  const dragRef = useRef<{ y0: number; moved: boolean }>({ y0: 0, moved: false });
  const [input, setInput] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [callActive, setCallActive] = useState(false);
  const voiceLevelRef = useRef(0);
  const callLevelRef = useRef(0);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [barH, setBarH] = useState(BAR_MIN);
  // Campo de texto que cresce enquanto a pessoa digita; o painel recolhido cresce junto.
  useLayoutEffect(() => {
    const ta = textRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    const next = Math.min(ta.scrollHeight, TEXT_MAX);
    ta.style.height = `${next}px`;
    ta.style.overflowY = ta.scrollHeight > TEXT_MAX ? 'auto' : 'hidden';
    setBarH(Math.max(BAR_MIN, next + 14));
  }, [input]);
  const barGesture = useRef<{ x: number; y: number; id: number } | null>(null);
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
    if (!body || !flow.open || drag.on) return;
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
  }, [flow.step, flow.list, flow.open, v.workspace, v.checkoutDocument, v.cardNonce, v.qrEditor.view, v.picker, v.cropping, viewport.height, ctaVisible, drag.on]);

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
      if (content) setModalH(content.offsetHeight + 2 + (ctaVisible ? footerSpace : 18));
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
  }, [ctaVisible, footerSpace, welcomeActive, flow.step, flow.list, v.workspace, v.checkoutDocument, v.cardNonce]);

  // Volta ao topo da folha a cada troca de etapa.
  useLayoutEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [welcomeActive, flow.step, flow.list, flow.open, v.workspace, v.checkoutDocument, v.cardNonce]);

  // O foco vindo de um toque na prévia (item a expandir, QR) é lido na montagem do card; depois
  // disso não pode sobrar, ou reabriria o mesmo item em navegações que não vieram da prévia.
  useEffect(() => { if (v.focus) v.clearFocus(); }, [v.focus]); // eslint-disable-line react-hooks/exhaustive-deps

  // Um único pedido por mudança; mede o destino quando o painel acaba de se acomodar.
  useEffect(() => {
    const chat = chatRef.current;
    if (flow.view !== 'chat' || !chat || drag.on) return;
    const cancel = afterPanelLayout(panelRef.current, () => {
      const top = Math.max(0, chat.scrollHeight - chat.clientHeight);
      if (Math.abs(top - chat.scrollTop) > 2) chat.scrollTo({ top, behavior: panelScrollBehavior() });
    });
    chat.addEventListener('pointerdown', cancel);
    chat.addEventListener('wheel', cancel, { passive: true });
    return () => { cancel(); chat.removeEventListener('pointerdown', cancel); chat.removeEventListener('wheel', cancel); };
  }, [flow.view, flow.msgs.length, v.typing, flow.open, modalH, drag.on]);

  // Entrar na etapa Período sempre começa pelo mês de início.
  useEffect(() => { if (flow.step === 'period') v.setPeriodTab('start'); }, [flow.step]); // eslint-disable-line react-hooks/exhaustive-deps

  const p2 = flow.phase === 2;
  const desktop = rootW >= 768;
  const toggleGap = desktop ? 0 : 10;
  const sideSteps = !v.intro && rootW >= 1200 && viewport.height >= 600;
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
  const base = flow.open ? full : coll;
  const h = drag.on ? Math.max(coll, Math.min(full, base - drag.dy)) : base;
  const p = full > coll ? (h - coll) / (full - coll) : 0;
  const ease = 'cubic-bezier(.32,.72,0,1)';
  const padT = (p2 ? 140 + toggleGap : 90) + (desktop ? 16 : safeTop);
  // O blur do painel sobe (6rem - BLUR_UNDER) acima do topo: a última mensagem para acima dele, com folga.
  const padB = h + (96 - BLUR_UNDER) + 20 + (desktop ? 14 : 0);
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
  const rgb = v.intro ? '255,255,255' : '238,240,244';
  const doneN = v.order.filter(k => flow.done.includes(k)).length;
  const hidePlaceholder = inputFocused || voiceActive || callActive || input.length > 0;
  const ph = useRotatingPlaceholder(p2 ? PLACEHOLDERS_P2 : flow.step === 'name' ? PLACEHOLDERS_P1_NAME : PLACEHOLDERS_P1, hidePlaceholder);
  const showToast = !!v.toast && flow.view === 'cv' && !flow.open;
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

  // Escolhe o conteúdo antes de subir o painel, sem substituí-lo ao terminar a animação.
  const preparePanelOpen = () => {if(!welcomeActive)v.setFlow(f => panelOnReopen(f, v.pending(f.done, f.bin).length > 0, v.isPaid));};

  const onDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (paymentConfirmed) return;
    dragRef.current = { y0: e.clientY, moved: false };
    // Um toque muito rápido pode já ter soltado: a captura falha, mas o gesto continua valendo.
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (!flow.open) preparePanelOpen();
    setDrag({ on: true, dy: 0 });
  };
  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.on) return;
    const dy = e.clientY - dragRef.current.y0;
    if (Math.abs(dy) > 4) dragRef.current.moved = true;
    setDrag({ on: true, dy });
  };
  const onTitlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!flow.open || !e.isPrimary || e.button !== 0) return;
    if (!(e.target instanceof Element) || !e.target.closest('.vel-sticky-title')) return;
    onDragStart(e);
  };
  const onTitlePointerUp = () => {
    if (!drag.on) return;
    // Um toque no título não recolhe o card; só o gesto de arrastar.
    if (!dragRef.current.moved) onDragCancel();
    else onDragEnd();
  };
  /*
   * Deslizar a barra de texto para cima abre o painel, em qualquer ponto dela. Só vira
   * arrasto depois de o dedo subir 12px na vertical — um toque no campo, no botão de etapas
   * ou no de enviar continua sendo toque.
   */
  const onBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (flow.open) return;
    barGesture.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onBarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = barGesture.current;
    if (drag.on) { onDragMove(e); return; }
    if (!g || g.id !== e.pointerId) return;
    const dy = e.clientY - g.y, dx = e.clientX - g.x;
    if (dy < -12 && Math.abs(dy) > Math.abs(dx)) {
      (document.activeElement as HTMLElement | null)?.blur?.();
      dragRef.current = { y0: g.y, moved: true };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      preparePanelOpen();
      setDrag({ on: true, dy });
    }
  };
  const onBarPointerUp = () => {
    barGesture.current = null;
    if (drag.on) onDragEnd();
  };

  // Um gesto interrompido pelo navegador não equivale a soltar nem a tocar na alça.
  const onDragCancel = () => {
    barGesture.current = null;
    setDrag({ on: false, dy: 0 });
  };

  const onDragEnd = () => {
    if (!drag.on) return;
    let open = flow.open;
    if (!dragRef.current.moved) open = !open;
    else if (!flow.open && drag.dy < -36) open = true;
    else if (flow.open && drag.dy > 60) open = false;
    setDrag({ on: false, dy: 0 });
    if (v.workspace) { if (!open) v.setWorkspace(null); return; }
    // Recolher não conclui a edição; o próximo gesto decide qual card pode abrir.
    v.setFlow(f => ({ ...f, open, ...(open ? {} : { list: false }) }));
  };

  const ctaBg = meta.doneColor ? '#067647' : meta.busy ? '#5b8de0' : mode === 'ready' ? BLUE : '#f2f4f7';
  const ctaGo = () => { if (blocked) return; if (mode === 'ready' || mode === 'sec') meta.go?.(); };
  const ctaLabel = meta.label || (flow.edit ? 'Salvar' : 'Continuar');

  return (
    <div className="vel-root" ref={rootRef} style={{ position: 'fixed', left: 0, right: 0, top: viewport.top, height: viewport.height, display: 'flex', flexDirection: 'column', background: v.intro ? '#fff' : '#eef0f4', overflow: 'clip', transition: 'background .5s ease' }}>

      {/* Os botões de 44px já ganham 5px na linha de 54px; mais 5px igualam os 10px laterais. */}
      <div ref={headerRef} style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 8, pointerEvents: 'none', paddingTop: desktop ? 'calc(16px + env(safe-area-inset-top))' : 'calc(5px + env(safe-area-inset-top))' }}>
        <div style={{ height: 54, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: desktop ? '0 24px' : '0 10px' }}>
          <button aria-label="Menu" data-public-return-focus onClick={() => setDrawer(true)} className="vel-hover-gray" style={{ pointerEvents: 'auto', width: 44, height: 44, border: 'none', background: '#fff', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#0f1729" strokeWidth="1.8" strokeLinecap="round"><path d="M3.5 7h13M3.5 13h8" /></svg>
          </button>
          <VelLogo logoRef={headerLogoRef} style={{ visibility: v.intro ? 'hidden' : 'visible', position: 'absolute', left: desktop ? 84 : '50%', transform: desktop ? undefined : 'translateX(-50%)' }} />
          <div className="vel-header-actions" data-expanded={v.downloadAvailable} role="group" aria-label="Ações do currículo">
            {v.downloadAvailable && <button type="button" aria-label="Baixar currículo" title="Baixar currículo" onClick={v.openDownload} disabled={!v.canOpenDownload} className="vel-header-download vel-hover-gray">
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3v9M6.5 8.5 10 12l3.5-3.5M4 13v3h12v-3" /></svg>
            </button>}
            <button
              type="button"
              aria-label="Novo currículo"
              onClick={() => { void novoCurriculo(); }}
              className="vel-header-new vel-hover-gray"
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#0f1729" strokeWidth="1.8" strokeLinecap="round"><path d="M10 4v12M4 10h12" /></svg>
            </button>
          </div>
        </div>
        {p2 && (
          <div className="vel-view-toggle" style={{ display: 'flex', justifyContent: 'center', marginTop: desktop ? -48 : toggleGap, padding: '0 0 10px', animation: 'vin .4s ease both' }}>
            <div style={{ pointerEvents: 'auto', position: 'relative', display: 'grid', gridTemplateColumns: '1fr 1fr', width: 232, background: '#fff', borderRadius: 999, padding: 3 }}>
              <div style={{ position: 'absolute', top: 3, bottom: 3, left: 3, width: 'calc(50% - 3px)', background: BLUE, borderRadius: 999, transform: flow.view === 'cv' ? 'translateX(0)' : 'translateX(100%)', transition: `transform .4s ${ease}` }} />
              <button onClick={() => v.setFlow(f => ({ ...f, view: 'cv' }))} style={{ position: 'relative', zIndex: 1, height: 36, border: 'none', background: 'transparent', borderRadius: 999, fontSize: 13, fontWeight: 500, color: flow.view === 'cv' ? '#fff' : '#5f6b7f', cursor: 'pointer', transition: 'color .3s' }}>Currículo</button>
              <button onClick={() => { v.setFlow(f => ({ ...f, view: 'chat' })); v.setUnread(0); v.setToast(null); }} style={{ position: 'relative', zIndex: 1, height: 36, boxSizing: 'border-box', padding: '4px 4px 4px 0', border: 'none', background: 'transparent', borderRadius: 999, fontSize: 13, fontWeight: 500, color: flow.view === 'chat' ? '#fff' : '#5f6b7f', cursor: 'pointer', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', gap: 0, transition: 'color .3s' }}>
                <span style={{ textAlign: 'center' }}>Conversa</span>
                <span className="vel-message-count" style={{ minWidth: 28, height: 28, padding: '0 5px', boxSizing: 'border-box', borderRadius: 999, background: flow.view === 'chat' ? 'rgba(255,255,255,.22)' : v.unread ? BLUE : 'rgba(15,23,41,.08)', color: flow.view === 'chat' || v.unread ? '#fff' : '#5f6b7f', fontSize: 10.5, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{v.unread || flow.msgs.length}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {v.intro && <VelIntro leaving={v.intro === 'leaving'} onBegin={v.beginIntro} rootRef={rootRef} headerLogoRef={headerLogoRef} desktop={desktop} price={v.price} />}
      <ResumeDialog v={v} />
      {information&&welcomeActive&&<CommercialResumeInformation onClose={()=>setInformation(false)}/>}
      <Drawer v={v} open={drawer} onClose={() => setDrawer(false)} />

      {sideSteps && (
        <aside className="vel-steps-sidebar" aria-label="Etapas do currículo" {...((p2 ? !v.canEditFromPreview : v.typing || v.importState === 'busy' || v.cropping) ? { inert: '' } : {})}>
          <VelStepNavigation v={v} />
        </aside>
      )}

      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        {/* Conversa */}
        <div ref={chatRef} className="vel-view-layer" data-active={flow.view === 'chat'} aria-hidden={flow.view !== 'chat'} {...(flow.view !== 'chat' ? { inert: '' } : {})} style={{ position: 'absolute', inset: 0, overflowY: 'auto' }}>
          <div style={{ maxWidth: 720, margin: '0 auto', boxSizing: 'border-box', ...(sideSteps ? { width: 'calc(100% - 704px)' } : {}), padding: `${padT}px 20px ${padB}px`, display: 'flex', flexDirection: 'column', gap: 18 }}>
            {(v.intro ? [] : flow.msgs).map((m, i) => (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 10, animation: 'vin .32s cubic-bezier(.2,.8,.2,1) both' }}>
                {m.role === 'user'
                  ? <div style={{ alignSelf: 'flex-end', maxWidth: '78%', background: p2 ? '#fff' : '#f2f4f7', borderRadius: 22, padding: '10px 16px', fontSize: 15, lineHeight: 1.45 }}>{m.text}</div>
                  : <AsstText m={m} />}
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
          </div>
        </div>

        {/* Mantém a folha montada na fase do currículo, inclusive durante a conversa.
            O recorte fica na vel-root, na borda da tela: as margens do preview só enquadram
            a folha e não devem cortar sua sombra nem o deslocamento durante o swipe. */}
        {(p2 || flow.view === 'cv') && (
          <div className="vel-preview-viewport vel-view-layer" data-active={flow.view === 'cv'} data-scrollable={previewScrollable} aria-hidden={flow.view !== 'cv'} {...(flow.view !== 'cv' ? { inert: '' } : {})} style={{ position: 'absolute', top: previewTop - previewScrollPadding, left: desktop ? 64 : 0, right: desktop ? 64 : 0, bottom: previewBottom, padding: desktop ? 0 : `${previewScrollPadding}px 16px`, boxSizing: 'border-box' }}>
            <VelResumePreview resume={v.resume} isPaid={v.isPaid} showFillHints={v.pending().length > 0} keyboardOpen={previewScrollable} onEditTarget={editFromPreview} editEnabled={flow.view === 'cv' && v.canEditFromPreview} />
          </div>
        )}

        {/*
          Cabeçalho com o mesmo GradualBlur do painel (mesmas props), ancorado no topo: borra o
          conteúdo que rola por baixo do logo e do seletor. Substitui o degradê opaco anterior.
          A altura termina logo abaixo do seletor Currículo/Conversa (fase 2) ou do logo.
        */}
        <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: headerBlurH, zIndex: 4, pointerEvents: 'none' }}>
          <GradualBlur target="parent" position="top" height={`${headerBlurH}px`} strength={2} divCount={5} curve="bezier" exponential={true} opacity={1} />
        </div>
        <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: -16, height: flow.view === 'cv' && !flow.open ? coll + 12 : Math.round(h * 0.5 + 80), zIndex: 5, pointerEvents: 'none', ...scrim(rgb, 'bottom'), transition: drag.on ? 'none' : `height .5s ${ease}` }} />

        {/* Painel inferior. Fica acima do cabeçalho (zIndex 8): quando sobe, ele e o blur cobrem o seletor e o logo, em vez de o seletor aparecer por cima do card. */}
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 9, display: 'flex', justifyContent: 'center', padding: keyboardOpen ? `0 ${desktop ? 24 : 12}px ${KB_PAD}px` : `0 ${desktop ? 24 : 12}px calc(${desktop ? 24 : 10}px + env(safe-area-inset-bottom))`, pointerEvents: 'none', visibility: v.intro ? 'hidden' : 'visible' }}>
          <div style={{ position: 'relative', width: '100%', maxWidth: desktop ? 520 : 460, pointerEvents: 'auto' }}>
            {showToast && (
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 'calc(100% + 12px)', zIndex: 2, display: 'flex', justifyContent: 'center' }}>
                <div onClick={() => { v.setFlow(f => ({ ...f, view: 'chat' })); v.setUnread(0); v.setToast(null); }} style={{ maxWidth: '100%', boxSizing: 'border-box', background: '#fff', borderRadius: 20, boxShadow: '0 0 0 1px #e6e9ee,0 10px 30px rgba(15,23,41,.12)', padding: '10px 10px 10px 14px', display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', animation: 'vin .35s cubic-bezier(.2,.8,.2,1) both' }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: BLUE, flex: 'none' }} />
                  {v.toast?.typing && <Dots />}
                  {v.toast?.text && <span style={{ fontSize: 13, lineHeight: 1.4, color: '#0f1729' }}>{v.toast.text}</span>}
                  {v.toast?.action && (
                    <button onClick={e => { e.stopPropagation(); v.runAction(v.toast?.action); }} className="vel-hover-blue" style={{ flex: 'none', height: 34, border: 'none', borderRadius: 999, background: '#eff6ff', color: BLUE, padding: '0 12px', fontSize: 12.5, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap' }}>{v.toast.action.label}</button>
                  )}
                </div>
              </div>
            )}

            {/*
              Blur atrás do painel, saindo da borda de cima: borra o fundo (currículo/conversa)
              logo acima e destaca o painel. Ancorado ao topo do painel, acompanha quando ele
              cresce, encolhe ou é arrastado. Props do exemplo do React Bits, sem alteração.

              A faixa de 6rem fica deslocada para baixo (BLUR_UNDER px escondidos atrás do
              painel), então só ~40px aparecem acima dele.
            */}
            <div aria-hidden="true" className={`vel-dock-blur${drag.on ? ' is-dragging' : ''}`} style={{ position: 'absolute', left: -12, right: -12, bottom: `calc(100% - ${BLUR_UNDER}px)`, height: '6rem', zIndex: 0, pointerEvents: 'none', opacity: v.intro || callActive && !flow.open ? 0 : 1 }}>
              {/* Opacidade = quanto o painel está aberto: some ao recolher, sem diminuir a intensidade. */}
              <GradualBlur target="parent" position="bottom" height="6rem" strength={2} divCount={5} curve="bezier" exponential={true} opacity={p} />
            </div>
            {/*
              Continuação atrás do painel inteiro: a faixa acima termina logo abaixo da borda do
              painel, e nas laterais (margens e cantos arredondados) aparecia o corte. Esta camada
              cobre do fim da faixa até o rodapé com a intensidade da camada mais forte do blur
              (2rem), entrando em degradê por baixo da faixa — o efeito do topo não muda.
            */}
            <div aria-hidden="true" style={{ position: 'absolute', left: -12, right: -12, top: BLUR_UNDER - BLUR_BLEND, bottom: -60, zIndex: 0, pointerEvents: 'none', opacity: v.intro ? 0 : p, transition: drag.on ? 'none' : `opacity .5s ${ease}`, backdropFilter: 'blur(2rem)', WebkitBackdropFilter: 'blur(2rem)', WebkitMaskImage: `linear-gradient(to bottom, transparent 0, #000 ${BLUR_BLEND}px)`, maskImage: `linear-gradient(to bottom, transparent 0, #000 ${BLUR_BLEND}px)` }} />
            <VelVoiceBackdrop levelRef={voiceLevelRef} active={voiceListening && !callActive && !v.intro && !flow.open && !drag.on} />
            {active && <VelVoiceCall value={input} onSend={send} onUtterance={v.handleText} busy={v.typing || v.processingText} dictationActive={voiceActive} enabled={!v.intro && !v.workspace} contextKey={v.voiceContext} expanded={flow.open} levelRef={callLevelRef} onActiveChange={setCallActive} />}
            <div ref={panelRef} role={welcomeActive&&flow.open?'dialog':undefined} aria-labelledby={welcomeActive&&flow.open?'vel-wa-t':undefined} tabIndex={welcomeActive?-1:undefined} className="vel-composer-glass" data-collapsed={!flow.open} data-call-active={callActive} data-payment-confirmed={paymentConfirmed} aria-hidden={information || callActive && !flow.open || undefined} {...(information || callActive && !flow.open ? { inert: '' } : {})} style={{ position: 'relative', zIndex: 1, outline: 'none', borderRadius: 28, background: paymentConfirmed ? PAYMENT_CONFIRMATION_COLOR : undefined, boxShadow: paymentConfirmed ? '0 0 0 1px #07834c,0 10px 30px #07834c33' : '0 0 0 1px #e6e9ee,0 10px 30px rgba(15,23,41,.10)', overflow: 'hidden', height: h, transition: drag.on ? 'none' : `height .5s ${ease}, background .5s ease, box-shadow .5s ease, transform .42s ${ease}, opacity .28s ease` }}>
              {/* A alça sobrepõe a área de rolagem: o conteúdo passa por baixo dela e do blur. */}
              <div className="vel-panel-handle" onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragCancel} style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 4, height: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', touchAction: 'none', userSelect: 'none', cursor: 'grab' }}>
                <div style={{ width: 36, height: 4, borderRadius: 2, background: drag.on ? '#aab3c2' : '#d5dae2', transition: 'background .2s' }} />
              </div>
              <div style={{ position: 'relative' }}>
                {/*
                  A rolagem fica só no conteúdo da etapa. O botão principal mora FORA dela, preso
                  ao rodapé do painel: antes ele era `sticky` dentro da área que rola e, no fim da
                  rolagem (e no "quique" do iOS), andava junto com o conteúdo.
                */}
                <div ref={bodyRef} className="vel-step-scroll" data-scrollable={flow.open && !drag.on && modalH > cap} style={{ height: Math.max(0, h), overflowY: flow.open && !drag.on && modalH > cap ? 'auto' : 'hidden', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' } as React.CSSProperties}>
                  <div ref={modalRef} aria-hidden={!flow.open||undefined} {...(!flow.open?{inert:''}:{})} style={{ padding: `22px 18px ${ctaVisible ? footerSpace : 18}px`, display: 'flex', flexDirection: 'column', gap: 14, opacity: Math.min(1, p * 1.4), pointerEvents: flow.open ? 'auto' : 'none', transition: drag.on ? 'none' : `opacity .35s ease, padding-bottom .45s ${ease}` }}>
                    <div key={`${welcomeActive}-${!!v.workspace}-${flow.list}-${flow.step}-${v.checkoutDocument}-${v.cardNonce}`} onPointerDown={onTitlePointerDown} onPointerMove={onDragMove} onPointerUp={onTitlePointerUp} onPointerCancel={onDragCancel} style={{ display: 'flex', flexDirection: 'column', gap: 4, minHeight: flow.list ? 0 : 120, opacity: !v.workspace && v.typing && !p2 ? 0.45 : 1, transition: 'opacity .25s', animation: `${flow.dir > 0 ? 'vR' : 'vL'} .45s cubic-bezier(.2,.8,.2,1) both` }}>
                      <VoiceConversationActive.Provider value={callActive}>
                        {v.workspace ? <React.Suspense fallback={<div style={{height:120}}/>}><VelWorkspaceCard access={v.workspace} resume={v.resume} onClose={()=>v.setWorkspace(null)} onStartPixMock={v.startPixMock}/></React.Suspense> : welcomeActive ? <SharedWelcomeBody v={v}/> : flow.list ? <StepList v={v} /> : <StepBody v={v} meta={meta} />}
                        {v.pixMockActive && !v.workspace && !paymentConfirmed && <VelPixMockControls v={v}/>}
                      </VoiceConversationActive.Provider>
                    </div>
                  </div>
                </div>

                <div aria-hidden={!flow.open||!ctaVisible||undefined} {...(!flow.open||!ctaVisible?{inert:''}:{})} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '0 18px 18px', zIndex: 3, opacity: ctaVisible ? Math.min(1, p * 1.4) : 0, transform: ctaVisible ? 'none' : 'translateY(14px)', pointerEvents: ctaVisible && flow.open ? 'auto' : 'none', transition: drag.on ? 'none' : `opacity .3s ease, transform .45s ${ease}` }}>
                  <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: -28, bottom: 0, zIndex: -1, pointerEvents: 'none', ...scrim('255,255,255', 'bottom') }} />
                  {welcomeActive?<SharedWelcomeActions v={v} onInformation={()=>setInformation(true)}/>:<button onClick={ctaGo} disabled={meta.disabled} className="vel-press-sm" style={{ position: 'relative', width: '100%', height: 50, border: 'none', borderRadius: 999, background: ctaBg, cursor: meta.disabled ? 'default' : 'pointer', overflow: 'hidden', transition: 'background .4s ease' }}>
                    <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14.5, fontWeight: 500, color: '#0f1729', opacity: mode === 'ready' ? 0 : 1, transform: mode === 'ready' ? 'translateY(-16px)' : 'none', transition: `opacity .3s, transform .45s ${ease}` }}>{meta.sec || ''}</span>
                    <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 15, fontWeight: 500, color: '#fff', opacity: mode === 'ready' ? 1 : 0, transform: mode === 'ready' ? 'none' : 'translateY(16px)', transition: `opacity .3s, transform .45s ${ease}` }}>
                      {ctaLabel}
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7h8M7.5 3.5L11 7l-3.5 3.5" /></svg>
                    </span>
                  </button>}
                </div>

                {/* Barra recolhida: etapas + mensagem */}
                <div className="vel-text-composer" aria-hidden={flow.open || callActive || undefined} {...(flow.open || callActive ? { inert: '' } : {})} onPointerDown={onBarPointerDown} onPointerMove={onBarPointerMove} onPointerUp={onBarPointerUp} onPointerCancel={onDragCancel} style={{ position: 'absolute', top: 20, left: 0, right: 0, height: barH, boxSizing: 'border-box', display: 'flex', alignItems: 'flex-end', gap: 6, padding: '0 6px 8px', touchAction: 'none', opacity: Math.max(0, 1 - p * 2.5), pointerEvents: flow.open || callActive ? 'none' : 'auto', transition: drag.on ? 'none' : 'opacity .35s ease' }}>
                  <button aria-label={sideSteps ? 'Anexos' : 'Etapas'} onClick={() => sideSteps ? v.openStep('attachments') : v.setFlow(f => ({ ...f, open: true, list: true }))} className="vel-hover-gray" style={{ position: 'relative', width: 40, height: 40, flex: 'none', border: 'none', background: 'transparent', borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {sideSteps ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#0f1729" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V3M7 8l5-5 5 5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></svg> : <><svg width="36" height="36" viewBox="0 0 36 36" style={{ position: 'absolute', inset: 2, transform: 'rotate(-90deg)' }}>
                      <circle cx="18" cy="18" r="16" fill="none" stroke="#e6e9ee" strokeWidth="2.5" />
                      <circle cx="18" cy="18" r="16" fill="none" stroke={BLUE} strokeWidth="2.5" strokeLinecap="round" strokeDasharray="100.53" strokeDashoffset={(100.53 * (1 - doneN / v.order.length)).toFixed(2)} style={{ transition: `stroke-dashoffset .9s ${ease}` }} />
                    </svg>
                    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="#0f1729" strokeWidth="2" strokeLinecap="round" style={{ position: 'relative' }}><path d="M3.5 7h13M3.5 13h8" /></svg></>}
                  </button>
                  <div style={{ position: 'relative', flex: 1, minWidth: 0, display: 'flex' }}>
                    {/* Cresce com o texto (até ~5 linhas). Enter envia; Shift+Enter quebra a linha. */}
                    <textarea ref={textRef} className="vel-message-input" rows={1} value={input} onFocus={() => setInputFocused(true)} onBlur={() => setInputFocused(false)} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} aria-label="Mensagem para a Vel" style={{ flex: 1, minWidth: 0, height: 42, border: 'none', outline: 'none', resize: 'none', fontSize: 16, lineHeight: '22px', padding: '10px 2px', background: 'transparent', color: '#0f1729', position: 'relative', zIndex: 1, boxSizing: 'border-box', display: 'block', overflowY: 'hidden', fontFamily: 'inherit' }} />
                    {!hidePlaceholder && <span aria-hidden="true" style={{ position: 'absolute', left: 2, right: 0, top: 10, lineHeight: '22px', fontSize: 15, color: '#8a94a6', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', pointerEvents: 'none', opacity: ph.visible ? 1 : 0, transform: `translateY(${ph.visible ? 0 : -6}px)`, transition: 'opacity 1s ease, transform 1s cubic-bezier(.4,0,.2,1)' }}>{ph.text}</span>}
                  </div>
                  {active && <VoiceConversationActive.Provider value={callActive}><VoiceInput value={input} onChange={setInput} textareaRef={textRef} label="Ditar mensagem" onActiveChange={setVoiceActive} onListeningChange={setVoiceListening} levelRef={voiceLevelRef} /></VoiceConversationActive.Provider>}
                  <span aria-hidden="true" style={{ width: 40, flex: 'none' }} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
