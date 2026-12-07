import React from 'react';
import GradualBlur from './GradualBlur';
import type {useVelPanelDrag} from './useVelPanelDrag';
import {usePanelMotion,type PanelMotion} from './VelPanelKinematics';

export const VEL_PANEL_EASE='cubic-bezier(.32,.72,0,1)';
export const VEL_BLUR_UNDER=56;
export const VEL_BLUR_BLEND=24;

export function velPanelScrim(rgb:string,dir:'top'|'bottom'):React.CSSProperties{
  const g=dir==='top'?'180deg':'0deg',m=dir==='top'?'to bottom':'to top';
  return {background:`linear-gradient(${g},rgba(${rgb},.92) 0%,rgba(${rgb},.68) 44%,rgba(${rgb},.22) 72%,rgba(${rgb},0) 100%)`,backdropFilter:'blur(2px) saturate(1.02)',WebkitBackdropFilter:'blur(2px) saturate(1.02)',WebkitMaskImage:`linear-gradient(${m},#000 0%,rgba(0,0,0,.92) 52%,rgba(0,0,0,.34) 82%,transparent 100%)`,maskImage:`linear-gradient(${m},#000 0%,rgba(0,0,0,.92) 52%,rgba(0,0,0,.34) 82%,transparent 100%)`};
}

export function VelDockBlur({progress,dragging,hidden=false,bandClass='',fillClass='',motion}:{progress:number;dragging:boolean;hidden?:boolean;bandClass?:string;fillClass?:string;motion?:PanelMotion}){
  progress=usePanelMotion(motion)?.progress??progress;
  return <>
    <div aria-hidden="true" className={`vel-dock-blur ${bandClass}${dragging?' is-dragging':''}`} style={{position:'absolute',left:-12,right:-12,bottom:`calc(100% - ${VEL_BLUR_UNDER}px)`,height:'6rem',zIndex:0,pointerEvents:'none',opacity:hidden?0:1}}>
      <GradualBlur target="parent" position="bottom" height="6rem" strength={2} divCount={5} curve="bezier" exponential opacity={progress}/>
    </div>
    <div aria-hidden="true" className={fillClass||undefined} data-dragging={dragging} style={{position:'absolute',left:-12,right:-12,top:VEL_BLUR_UNDER-VEL_BLUR_BLEND,bottom:-60,zIndex:0,pointerEvents:'none',opacity:hidden?0:progress,transition:dragging?'none':`opacity .5s ${VEL_PANEL_EASE}`,backdropFilter:'blur(2rem)',WebkitBackdropFilter:'blur(2rem)',WebkitMaskImage:`linear-gradient(to bottom, transparent 0, #000 ${VEL_BLUR_BLEND}px)`,maskImage:`linear-gradient(to bottom, transparent 0, #000 ${VEL_BLUR_BLEND}px)`}}/>
  </>;
}

type Gesture=ReturnType<typeof useVelPanelDrag>;
export type VelPanelSurfaceProps={
  motion?:PanelMotion;
  open:boolean;height:number;progress:number;dragging:boolean;barHeight:number;scrollable:boolean;
  handle:Pick<Gesture,'onDragStart'|'onDragMove'|'onDragEnd'|'onDragCancel'>;
  barGesture:Pick<Gesture,'onBarPointerDown'|'onBarPointerMove'|'onBarPointerUp'|'onDragCancel'>;
  panelRef?:React.Ref<HTMLDivElement>;bodyRef?:React.Ref<HTMLDivElement>;contentRef?:React.Ref<HTMLDivElement>;
  panelProps?:React.HTMLAttributes<HTMLDivElement>&Record<string,unknown>;
  contentProps?:React.HTMLAttributes<HTMLDivElement>;barProps?:React.HTMLAttributes<HTMLDivElement>;
  footerProps?:React.HTMLAttributes<HTMLDivElement>;handleLabel?:string;handleClick?:Gesture['onHandleClick'];
  footerSpace:number;footerVisible?:boolean;barHidden?:boolean;content:React.ReactNode;footer:React.ReactNode;bar:React.ReactNode;
};

/** Original resume dock DOM, layering and motion. Only its contents vary per screen. */
export default function VelPanelSurface({stateProps,...base}:VelPanelSurfaceProps&{stateProps?:Partial<VelPanelSurfaceProps>}){
  const {open,height:baseHeight,progress:baseProgress,motion,dragging,barHeight,scrollable,handle,barGesture,panelRef,bodyRef,contentRef,panelProps={},contentProps={},barProps={},footerProps={},handleLabel,handleClick,footerSpace,footerVisible=true,barHidden=false,content,footer,bar}={...base,...stateProps};
  const geometry=usePanelMotion(motion),height=geometry?.height??baseHeight,progress=geometry?.progress??baseProgress;
  const ease=VEL_PANEL_EASE;
  const handleStyle:React.CSSProperties={position:'absolute',top:0,left:0,right:0,zIndex:4,height:20,display:'flex',alignItems:'center',justifyContent:'center',touchAction:'none',userSelect:'none',cursor:'grab'};
  const handleEvents={onPointerDown:handle.onDragStart,onPointerMove:handle.onDragMove,onPointerUp:handle.onDragEnd,onPointerCancel:handle.onDragCancel};
  const handleMark=<div style={{width:36,height:4,borderRadius:2,background:dragging?'#aab3c2':'#d5dae2',transition:'background .2s'}}/>;
  // overflow:clip e não hidden: um contêiner hidden ainda pode ser rolado por foco/scrollIntoView,
  // o que subia o puxador para baixo do seletor e cortava o fim do conteúdo.
  return <div {...panelProps} ref={panelRef} className={`vel-composer-glass${panelProps.className?' '+panelProps.className:''}`} data-collapsed={!open} data-dragging={dragging} style={{position:'relative',zIndex:1,outline:'none',borderRadius:28,boxShadow:open?'0 0 0 1px #e6e9ee,0 10px 30px rgba(15,23,41,.10)':undefined,overflow:'clip',height,transition:dragging?'none':`height .5s ${ease}, background .5s ease, box-shadow .5s ease, transform .42s ${ease}, opacity .28s ease`,...panelProps.style}}>
    {handleLabel?<button type="button" className="vel-panel-handle" aria-label={handleLabel} aria-expanded={open} onClick={handleClick} {...handleEvents} style={{...handleStyle,width:'100%',border:0,padding:0,background:'transparent'}}>{handleMark}</button>:<div className="vel-panel-handle" {...handleEvents} style={handleStyle}>{handleMark}</div>}
    {/* The body follows the animated shell. A second target height here would
        jump ahead of the shell and pull its bottom actions out of place. */}
    <div style={{position:'absolute',inset:0}}>
      <div ref={bodyRef} className="vel-step-scroll" data-scrollable={open&&!dragging&&scrollable} style={{height:'100%',overflowY:open&&!dragging&&scrollable?'auto':'hidden',overscrollBehavior:'contain',WebkitOverflowScrolling:'touch'}}>
        <div {...contentProps} ref={contentRef} aria-hidden={!open||undefined} {...(!open?{inert:''}:{})} style={{padding:`22px 18px ${footerVisible?footerSpace:18}px`,display:'flex',flexDirection:'column',gap:14,opacity:Math.min(1,progress*1.4),pointerEvents:open?'auto':'none',transition:dragging?'none':`opacity .35s ease, padding-bottom .45s ${ease}`,...contentProps.style}}>{content}</div>
      </div>
      <div {...footerProps} aria-hidden={!open||!footerVisible||undefined} {...(!open||!footerVisible?{inert:''}:{})} style={{position:'absolute',left:0,right:0,bottom:0,padding:'0 18px 18px',zIndex:3,opacity:footerVisible?Math.min(1,progress*1.4):0,transform:footerVisible?'none':'translateY(14px)',pointerEvents:footerVisible&&open?'auto':'none',transition:dragging?'none':`opacity .3s ease, transform .45s ${ease}`,...footerProps.style}}>{footer}</div>
      <div {...barProps} className={`vel-text-composer${barProps.className?' '+barProps.className:''}`} aria-hidden={open||barHidden||undefined} {...(open||barHidden?{inert:''}:{})} onPointerDown={barGesture.onBarPointerDown} onPointerMove={barGesture.onBarPointerMove} onPointerUp={barGesture.onBarPointerUp} onPointerCancel={barGesture.onDragCancel} style={{position:'absolute',top:20,left:0,right:0,height:barHeight,boxSizing:'border-box',display:'flex',alignItems:'flex-end',gap:6,padding:'0 6px 8px',touchAction:'none',opacity:Math.max(0,1-progress*2.5),pointerEvents:open||barHidden?'none':'auto',transition:dragging?'none':'opacity .35s ease,--vel-bar-position var(--vel-navigation-duration,280ms) cubic-bezier(.22,.8,.3,1)',...barProps.style}}>{bar}</div>
    </div>
  </div>;
}
