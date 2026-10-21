import {useRef,useState,type PointerEvent,type MouseEvent} from 'react';

type Options={open:boolean;disabled?:boolean;prepare:()=>void;commit:(open:boolean)=>void};

/** The resume/conversation dock gesture, shared with every expanding composer. */
export function useVelPanelDrag({open,disabled=false,prepare,commit}:Options){
  const [drag,setDrag]=useState({on:false,dy:0});
  const current=useRef(drag),origin=useRef({y0:0,moved:false});
  const barGesture=useRef<{x:number;y:number;id:number}|null>(null);
  const update=(next:typeof drag)=>{current.current=next;setDrag(next);};
  const capture=(event:PointerEvent<HTMLElement>)=>{try{event.currentTarget.setPointerCapture(event.pointerId);}catch{/* The pointer may already have ended. */}};
  const onDragStart=(event:PointerEvent<HTMLElement>)=>{
    if(disabled)return;
    origin.current={y0:event.clientY,moved:false};capture(event);
    if(!open)prepare();
    update({on:true,dy:0});
  };
  const onDragMove=(event:PointerEvent<HTMLElement>)=>{
    if(!current.current.on)return;
    const dy=event.clientY-origin.current.y0;
    if(Math.abs(dy)>4)origin.current.moved=true;
    update({on:true,dy});
  };
  const onDragCancel=()=>{barGesture.current=null;update({on:false,dy:0});};
  const onDragEnd=()=>{
    if(!current.current.on)return;
    let next=open;
    if(!origin.current.moved)next=!open;
    else if(!open&&current.current.dy < -36)next=true;
    else if(open&&current.current.dy > 60)next=false;
    barGesture.current=null;update({on:false,dy:0});commit(next);
  };
  const onBarPointerDown=(event:PointerEvent<HTMLElement>)=>{
    if(open||disabled||!event.isPrimary||event.button!==0)return;
    barGesture.current={x:event.clientX,y:event.clientY,id:event.pointerId};
  };
  const onBarPointerMove=(event:PointerEvent<HTMLElement>)=>{
    if(current.current.on){onDragMove(event);return;}
    const gesture=barGesture.current;if(!gesture||gesture.id!==event.pointerId)return;
    const dy=event.clientY-gesture.y,dx=event.clientX-gesture.x;
    if(dy < -12&&Math.abs(dy)>Math.abs(dx)){
      (document.activeElement as HTMLElement|null)?.blur?.();
      origin.current={y0:gesture.y,moved:true};capture(event);prepare();update({on:true,dy});
    }
  };
  const onBarPointerUp=()=>{barGesture.current=null;if(current.current.on)onDragEnd();};
  const onTitlePointerDown=(event:PointerEvent<HTMLElement>)=>{
    if(!open||!event.isPrimary||event.button!==0||!(event.target instanceof Element)||!event.target.closest('.vel-sticky-title'))return;
    onDragStart(event);
  };
  const onTitlePointerUp=()=>{if(current.current.on){if(!origin.current.moved)onDragCancel();else onDragEnd();}};
  const onHandleClick=(event:MouseEvent<HTMLElement>)=>{
    // Pointer gestures finish on pointerup; the click handles keyboard activation only.
    if(event.detail!==0||disabled)return;
    if(!open)prepare();commit(!open);
  };
  return {drag,onDragStart,onDragMove,onDragEnd,onDragCancel,onBarPointerDown,onBarPointerMove,onBarPointerUp,onTitlePointerDown,onTitlePointerUp,onHandleClick};
}

export function velPanelGeometry(collapsed:number,full:number,open:boolean,drag:{on:boolean;dy:number}){
  const base=open?full:collapsed;
  const height=drag.on?Math.max(collapsed,Math.min(full,base-drag.dy)):base;
  return {height,progress:full>collapsed?(height-collapsed)/(full-collapsed):0};
}
