import React,{useSyncExternalStore} from 'react';
import {velPanelGeometry,type PanelDragSource} from './useVelPanelDrag';

export type PanelMotion={source:PanelDragSource;collapsed:number;full:number;open:boolean};
const idle={on:false,dy:0};
const noSubscribe=()=>()=>{};
const getIdle=()=>idle;

/** Only geometry consumers subscribe; form fields, preview and history stay mounted. */
export function usePanelMotion(motion?:PanelMotion){
 const drag=useSyncExternalStore(motion?.source.subscribe??noSubscribe,motion?.source.getSnapshot??getIdle,getIdle);
 return motion?velPanelGeometry(motion.collapsed,motion.full,motion.open,drag):null;
}

export function VelPanelChatBody({motion,bottomSpace,style,children}:{motion:PanelMotion;bottomSpace:number;style:React.CSSProperties;children:React.ReactNode}){
 const geometry=usePanelMotion(motion)!;
 return <div style={{...style,paddingBottom:geometry.height+bottomSpace}}>{children}</div>;
}

export function VelPanelBottomScrim({motion,collapsed,style}:{motion:PanelMotion;collapsed:boolean;style:React.CSSProperties}){
 const geometry=usePanelMotion(motion)!;
 return <div className="vel-resume-scrim" aria-hidden="true" style={{...style,height:collapsed?motion.collapsed+12:Math.round(geometry.height*.5+80)}}/>;
}
