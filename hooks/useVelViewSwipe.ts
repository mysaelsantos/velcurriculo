import {useEffect,useRef,type RefObject} from 'react';
import {horizontalSwipe,swipeAxis,viewAfterSwipe,type SwipeDirection,type ScreenView} from '../shared/horizontalSwipe';

const ignored='.vel-page-frame,[data-view-swipe-ignore],button,a,input,textarea,select,[contenteditable="true"],[role="slider"],[role="dialog"],[role="alertdialog"]';
export const hasSwipeDialog=()=>Boolean(document.querySelector('[aria-modal="true"]'));
/** Screen gestures own only the background/chat. The preview owns page gestures
 * and explicitly delegates its last-page edge through the same selection action. */
export function useVelViewSwipe(root:RefObject<HTMLDivElement>,options:{enabled:boolean;view:ScreenView;context:unknown;onSwipe:(direction:SwipeDirection)=>void}) {
 const live=useRef(options);live.current=options;
 useEffect(()=>{
  const element=root.current;if(!element)return;
  let gesture:{id:number;x:number;y:number;dx:number;dy:number;t:number;axis:'horizontal'|'vertical'|null;view:ScreenView;context:unknown}|null=null;
  const cancel=()=>{gesture=null;};
  const valid=()=>gesture&&live.current.enabled&&gesture.view===live.current.view&&gesture.context===live.current.context&&!hasSwipeDialog()&&!document.getSelection()?.toString();
  const start=(e:TouchEvent)=>{
   cancel();const touch=e.touches[0],target=e.target;
   if(!live.current.enabled||e.touches.length!==1||!touch||!(target instanceof Element)||target.closest(ignored)||hasSwipeDialog())return;
   const box=element.getBoundingClientRect();
   // Keep system back/forward gestures and text selection available.
   if(touch.clientX-box.left<20||box.right-touch.clientX<20||document.getSelection()?.toString())return;
   gesture={id:touch.identifier,x:touch.clientX,y:touch.clientY,dx:0,dy:0,t:performance.now(),axis:null,view:live.current.view,context:live.current.context};
  };
  const move=(e:TouchEvent)=>{
   if(!valid()||e.touches.length!==1){cancel();return;}
   const touch=e.touches[0],g=gesture!;if(touch.identifier!==g.id){cancel();return;}
   g.dx=touch.clientX-g.x;g.dy=touch.clientY-g.y;
   g.axis??=swipeAxis(g.dx,g.dy);
   if(g.axis==='vertical'){cancel();return;}
   if(g.axis==='horizontal'&&viewAfterSwipe(g.view,g.dx<0?'left':'right')&&e.cancelable)e.preventDefault();
  };
  const end=(e:TouchEvent)=>{
   if(!valid()||e.touches.length){cancel();return;}
   const g=gesture!;cancel();const touch=Array.from(e.changedTouches).find(t=>t.identifier===g.id);
   if(!touch||performance.now()-g.t>1000)return;
   const direction=horizontalSwipe(touch.clientX-g.x,touch.clientY-g.y);
   if(direction&&viewAfterSwipe(g.view,direction))live.current.onSwipe(direction);
  };
  element.addEventListener('touchstart',start,{passive:true});
  element.addEventListener('touchmove',move,{passive:false});
  element.addEventListener('touchend',end,{passive:true});
  element.addEventListener('touchcancel',cancel,{passive:true});
  return()=>{element.removeEventListener('touchstart',start);element.removeEventListener('touchmove',move);element.removeEventListener('touchend',end);element.removeEventListener('touchcancel',cancel);};
 },[root]);
}
