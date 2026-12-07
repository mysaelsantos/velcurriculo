import {useLayoutEffect,useRef,useState,type RefObject} from 'react';

type Point={x:number;y:number};
type Position=Point&{scale:number};
type Gesture={kind:'pinch';ids:number[];distance:number;scale:number;anchor:Point;box:DOMRect}|{kind:'pan';id:number;start:Point;position:Position};
type Options={context:unknown;page:number;onGestureStart:()=>void};
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
const distance=(a:Touch,b:Touch)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);

/** Transform only the rendered sheet; keep its clipping frame and canvas mounted. */
export function usePreviewZoom(frameRef:RefObject<HTMLDivElement>,hostRef:RefObject<HTMLDivElement>,options:Options){
  const live=useRef(options);live.current=options;
  const controls=useRef<{reset:(animated?:boolean)=>void;ownsGesture:()=>boolean}|null>(null);
  const [flags,setFlags]=useState({zoomed:false,interacting:false});
  useLayoutEffect(()=>{
    const frame=frameRef.current,host=hostRef.current;if(!frame||!host)return;
    let position:Position={scale:1,x:0,y:0},gesture:Gesture|null=null,blocked=false,raf=0,mouse:number|null=null;
    let fitting=false,fitRaf=0;
    let width=frame.clientWidth,height=frame.clientHeight;
    const zoomed=()=>position.scale>1.001;
    const notify=()=>{
      frame.dataset.previewZoomed=String(zoomed());
      if(gesture||blocked||mouse!==null||fitting)frame.dataset.previewGesture='true';else delete frame.dataset.previewGesture;
      const next={zoomed:zoomed(),interacting:!!gesture||blocked||mouse!==null||fitting};
      setFlags(previous=>previous.zoomed===next.zoomed&&previous.interacting===next.interacting?previous:next);
    };
    const paint=()=>{
      raf=0;host.style.transform=`translate3d(${position.x}px,${position.y}px,0) scale(${position.scale})`;
      frame.dataset.previewZoom=String(position.scale);
    };
    const update=(next:Position)=>{
      const scale=clamp(next.scale,1,4);
      position={scale,x:clamp(next.x,-width*(scale-1),0),y:clamp(next.y,-height*(scale-1),0)};
      notify();if(!raf)raf=requestAnimationFrame(paint);
    };
    const stopFit=()=>{cancelAnimationFrame(fitRaf);fitRaf=0;fitting=false;};
    const finish=()=>{
      stopFit();
      gesture=null;blocked=false;
      if(mouse!==null){const id=mouse;mouse=null;if(frame.hasPointerCapture(id))frame.releasePointerCapture(id);}
      if(position.scale<1.02)update({scale:1,x:0,y:0});else notify();
    };
    const reset=(animated=false)=>{
      finish();
      if(!animated||!zoomed()||window.matchMedia('(prefers-reduced-motion: reduce)').matches){update({scale:1,x:0,y:0});return;}
      // Keep the logical position aligned with every painted frame so a new
      // pinch or drag can take over the return animation without a jump.
      cancelAnimationFrame(raf);raf=0;paint();
      const from={...position},started=performance.now();
      fitting=true;live.current.onGestureStart();notify();
      const step=(now:number)=>{
        const progress=clamp((now-started)/280,0,1),remaining=Math.pow(1-progress,3);
        position={scale:1+(from.scale-1)*remaining,x:from.x*remaining,y:from.y*remaining};paint();
        if(progress<1)fitRaf=requestAnimationFrame(step);
        else{fitRaf=0;fitting=false;notify();}
      };
      fitRaf=requestAnimationFrame(step);
    };
    const begin=()=>{stopFit();live.current.onGestureStart();notify();};
    const prevent=(event:Event)=>{if(event.cancelable)event.preventDefault();};
    const point=(touch:Touch)=>({x:touch.clientX,y:touch.clientY});
    const pan=(touch:Touch)=>{gesture={kind:'pan',id:touch.identifier,start:point(touch),position:{...position}};begin();};
    const start=(event:TouchEvent)=>{
      if((event.target as Element).closest('[data-preview-zoom-reset]'))return;
      if(blocked){prevent(event);return;}
      if(event.touches.length>2){gesture=null;blocked=true;begin();prevent(event);return;}
      if(event.touches.length===2){
        const [a,b]=Array.from(event.touches),box=frame.getBoundingClientRect();
        if(![a,b].every(touch=>touch.clientX>=box.left&&touch.clientX<=box.right&&touch.clientY>=box.top&&touch.clientY<=box.bottom))return;
        const d=distance(a,b);if(d<1)return;
        gesture={kind:'pinch',ids:[a.identifier,b.identifier],distance:d,scale:position.scale,box,
          anchor:{x:((a.clientX+b.clientX)/2-box.left-position.x)/position.scale,y:((a.clientY+b.clientY)/2-box.top-position.y)/position.scale}};
        begin();prevent(event);
      }else if(event.touches.length===1&&zoomed()){pan(event.touches[0]);prevent(event);}
    };
    const move=(event:TouchEvent)=>{
      if(blocked){prevent(event);return;}if(!gesture)return;
      prevent(event);
      if(event.touches.length>2){gesture=null;blocked=true;notify();return;}
      if(gesture.kind==='pinch'){
        const g=gesture,a=Array.from(event.touches).find(touch=>touch.identifier===g.ids[0]),b=Array.from(event.touches).find(touch=>touch.identifier===g.ids[1]);if(!a||!b)return;
        const scale=clamp(g.scale*distance(a,b)/g.distance,1,4);
        update({scale,x:(a.clientX+b.clientX)/2-g.box.left-g.anchor.x*scale,y:(a.clientY+b.clientY)/2-g.box.top-g.anchor.y*scale});
      }else{
        const g=gesture,touch=Array.from(event.touches).find(touch=>touch.identifier===g.id);if(!touch)return;
        update({...g.position,x:g.position.x+touch.clientX-g.start.x,y:g.position.y+touch.clientY-g.start.y});
      }
    };
    const end=(event:TouchEvent)=>{
      if(!gesture&&!blocked)return;
      if(blocked){if(!event.touches.length)finish();return;}
      if(event.touches.length===1&&zoomed())pan(event.touches[0]);
      else if(!event.touches.length)finish();
    };
    let mouseStart:Point={x:0,y:0},mousePosition=position;
    const pointerDown=(event:PointerEvent)=>{
      if(event.pointerType==='touch'||event.button!==0||!zoomed()||(event.target as Element).closest('button'))return;
      mouse=event.pointerId;mouseStart={x:event.clientX,y:event.clientY};mousePosition={...position};
      frame.setPointerCapture(mouse);begin();prevent(event);
    };
    const pointerMove=(event:PointerEvent)=>{
      if(mouse!==event.pointerId)return;
      update({...mousePosition,x:mousePosition.x+event.clientX-mouseStart.x,y:mousePosition.y+event.clientY-mouseStart.y});prevent(event);
    };
    const pointerEnd=(event:PointerEvent)=>{if(mouse===event.pointerId)finish();};
    const wheel=(event:WheelEvent)=>{
      if(!event.ctrlKey)return;
      prevent(event);stopFit();live.current.onGestureStart();
      const box=frame.getBoundingClientRect(),factor=event.deltaMode===1?16:event.deltaMode===2?height:1;
      const scale=clamp(position.scale*Math.exp(-event.deltaY*factor*.01),1,4),ratio=scale/position.scale;
      update({scale,x:event.clientX-box.left-(event.clientX-box.left-position.x)*ratio,y:event.clientY-box.top-(event.clientY-box.top-position.y)*ratio});
    };
    const visibility=()=>{if(document.hidden)finish();};
    controls.current={reset,ownsGesture:()=>zoomed()||!!gesture||blocked||mouse!==null||fitting};
    notify();paint();
    const observer=new ResizeObserver(()=>{
      const nextWidth=frame.clientWidth,nextHeight=frame.clientHeight;
      if(Math.abs(nextWidth-width)>.5||Math.abs(nextHeight-height)>.5){width=nextWidth;height=nextHeight;reset();}
    });observer.observe(frame);
    frame.addEventListener('touchstart',start,{capture:true,passive:false});
    frame.addEventListener('touchmove',move,{capture:true,passive:false});
    frame.addEventListener('touchend',end,{capture:true,passive:true});
    frame.addEventListener('touchcancel',finish,{capture:true,passive:true});
    frame.addEventListener('pointerdown',pointerDown,true);frame.addEventListener('pointermove',pointerMove,true);
    frame.addEventListener('pointerup',pointerEnd,true);frame.addEventListener('pointercancel',pointerEnd,true);frame.addEventListener('lostpointercapture',pointerEnd,true);
    frame.addEventListener('wheel',wheel,{passive:false});window.addEventListener('blur',finish);document.addEventListener('visibilitychange',visibility);
    return()=>{
      controls.current=null;cancelAnimationFrame(raf);cancelAnimationFrame(fitRaf);observer.disconnect();
      frame.removeEventListener('touchstart',start,true);frame.removeEventListener('touchmove',move,true);frame.removeEventListener('touchend',end,true);frame.removeEventListener('touchcancel',finish,true);
      frame.removeEventListener('pointerdown',pointerDown,true);frame.removeEventListener('pointermove',pointerMove,true);frame.removeEventListener('pointerup',pointerEnd,true);frame.removeEventListener('pointercancel',pointerEnd,true);frame.removeEventListener('lostpointercapture',pointerEnd,true);
      frame.removeEventListener('wheel',wheel);window.removeEventListener('blur',finish);document.removeEventListener('visibilitychange',visibility);
    };
  },[frameRef,hostRef]);
  useLayoutEffect(()=>{controls.current?.reset();},[options.context,options.page]);
  return {...flags,reset:()=>controls.current?.reset(true),ownsGesture:()=>controls.current?.ownsGesture()??false};
}
