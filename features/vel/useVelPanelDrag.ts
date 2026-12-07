import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent,type MouseEvent} from 'react';

export type PanelDrag={on:boolean;dy:number};
export type PanelDragSource={subscribe:(listener:()=>void)=>()=>void;getSnapshot:()=>PanelDrag};
type Options={open:boolean;disabled?:boolean;prepare:()=>void;commit:(open:boolean)=>void;isolateMotion?:boolean};
type PointerEnd={pointerId:number;clientY?:number};

/** The resume/conversation dock gesture, shared with every expanding composer. */
export function useVelPanelDrag({open,disabled=false,prepare,commit,isolateMotion=false}:Options){
  const [drag,setDrag]=useState({on:false,dy:0});
  const current=useRef(drag),origin=useRef({y0:0,moved:false});
  const owner=useRef<{id:number;target:HTMLElement;title:boolean}|null>(null);
  const barGesture=useRef<{x:number;y:number;id:number}|null>(null);
  const listeners=useRef(new Set<()=>void>()),frame=useRef(0);
  const [motion]=useState<PanelDragSource>(()=>({getSnapshot:()=>current.current,subscribe:listener=>{listeners.current.add(listener);return()=>{listeners.current.delete(listener);};}}));
  const release=()=>{
    const pointer=owner.current;owner.current=null;barGesture.current=null;
    if(pointer)try{if(pointer.target.hasPointerCapture(pointer.id))pointer.target.releasePointerCapture(pointer.id);}catch{/* Capture may already have been released by the browser. */}
  };
  useEffect(()=>()=>{cancelAnimationFrame(frame.current);frame.current=0;release();listeners.current.clear();},[]);
  const publish=()=>{frame.current=0;for(const listener of listeners.current)listener();};
  const update=(next:typeof drag)=>{
    const previous=current.current;if(previous.on===next.on&&previous.dy===next.dy)return;
    current.current=next;
    // Business state changes at the gesture boundaries. The small visual
    // subscribers consume the latest pointer position once per display frame.
    if(!isolateMotion||previous.on!==next.on)setDrag(next);
    if(previous.on!==next.on){cancelAnimationFrame(frame.current);publish();}
    else if(!frame.current)frame.current=requestAnimationFrame(publish);
  };
  const capture=(event:PointerEvent<HTMLElement>,title=false)=>{owner.current={id:event.pointerId,target:event.currentTarget,title};try{event.currentTarget.setPointerCapture(event.pointerId);}catch{/* Document-level termination still handles a failed capture. */}};
  const onDragStart=(event:PointerEvent<HTMLElement>)=>{
    if(disabled||current.current.on||!event.isPrimary||event.button!==0)return;
    origin.current={y0:event.clientY,moved:false};capture(event);
    if(!open)prepare();
    update({on:true,dy:0});
  };
  const onDragMove=(event:PointerEvent<HTMLElement>)=>{
    if(!current.current.on||event.pointerId!==owner.current?.id)return;
    const dy=event.clientY-origin.current.y0;
    if(Math.abs(dy)>4)origin.current.moved=true;
    update({on:true,dy});
  };
  const onDragCancel=(event?:PointerEnd)=>{
    if(event&&event.pointerId!==(owner.current?.id??barGesture.current?.id))return;
    release();update({on:false,dy:0});
  };
  const onDragEnd=(event?:PointerEnd)=>{
    if(!current.current.on||event&&event.pointerId!==owner.current?.id)return;
    if(disabled){onDragCancel();return;}
    if(event&&Number.isFinite(event.clientY)){
      const dy=event.clientY!-origin.current.y0;
      if(Math.abs(dy)>4)origin.current.moved=true;
      current.current={on:true,dy};
    }
    // A stationary title tap must never act as the handle's toggle.
    if(owner.current?.title&&!origin.current.moved){onDragCancel();return;}
    let next=open;
    if(!origin.current.moved)next=!open;
    else if(!open&&current.current.dy < -36)next=true;
    else if(open&&current.current.dy > 60)next=false;
    release();update({on:false,dy:0});commit(next);
  };
  const onBarPointerDown=(event:PointerEvent<HTMLElement>)=>{
    if(open||disabled||current.current.on||!event.isPrimary||event.button!==0)return;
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
  const onBarPointerUp=(event:PointerEnd)=>{
    if(current.current.on){onDragEnd(event);return;}
    if(barGesture.current?.id===event.pointerId)barGesture.current=null;
  };
  const onTitlePointerDown=(event:PointerEvent<HTMLElement>)=>{
    if(!open||!event.isPrimary||event.button!==0||!(event.target instanceof Element)||!event.target.closest('.vel-sticky-title'))return;
    onDragStart(event);if(owner.current?.id===event.pointerId)owner.current.title=true;
  };
  const onTitlePointerUp=(event:PointerEnd)=>{if(current.current.on)onDragEnd(event);};
  const onHandleClick=(event:MouseEvent<HTMLElement>)=>{
    // Pointer gestures finish on pointerup; the click handles keyboard activation only.
    if(event.detail!==0||disabled)return;
    if(!open)prepare();commit(!open);
  };
  const live=useRef({cancel:onDragCancel,end:onDragEnd});live.current={cancel:onDragCancel,end:onDragEnd};
  // An external open/close or availability change invalidates both an active
  // gesture and a bar press which has not crossed the drag threshold yet.
  useLayoutEffect(()=>live.current.cancel(),[disabled,open]);
  useEffect(()=>{
    const cancel=(event:globalThis.PointerEvent)=>live.current.cancel(event);
    const lost=(event:globalThis.PointerEvent)=>{
      const pointer=owner.current;
      // Touch starts with implicit capture on a textarea/span. Moving capture
      // to the card intentionally releases that child, not our gesture owner.
      if(pointer&&event.pointerId===pointer.id&&(event.target===pointer.target||!pointer.target.isConnected))live.current.cancel(event);
    };
    const end=(event:globalThis.PointerEvent)=>{if(current.current.on)live.current.end(event);else if(barGesture.current?.id===event.pointerId)barGesture.current=null;};
    const blur=()=>live.current.cancel();
    const visibility=()=>{if(document.hidden)blur();};
    document.addEventListener('lostpointercapture',lost,true);
    document.addEventListener('pointercancel',cancel);
    document.addEventListener('pointerup',end);
    window.addEventListener('blur',blur);document.addEventListener('visibilitychange',visibility);
    return()=>{document.removeEventListener('lostpointercapture',lost,true);document.removeEventListener('pointercancel',cancel);document.removeEventListener('pointerup',end);window.removeEventListener('blur',blur);document.removeEventListener('visibilitychange',visibility);};
  },[]);
  return {drag,motion,onDragStart,onDragMove,onDragEnd,onDragCancel,onBarPointerDown,onBarPointerMove,onBarPointerUp,onTitlePointerDown,onTitlePointerUp,onHandleClick};
}

export function velPanelGeometry(collapsed:number,full:number,open:boolean,drag:{on:boolean;dy:number}){
  const base=open?full:collapsed;
  const height=drag.on?Math.max(collapsed,Math.min(full,base-drag.dy)):base;
  return {height,progress:full>collapsed?(height-collapsed)/(full-collapsed):0};
}
