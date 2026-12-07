import {useState,useRef,useCallback,type TouchEvent,type MouseEvent} from 'react';
import {horizontalSwipe,swipeAxis,type SwipeDirection} from '../shared/horizontalSwipe';

/** Page navigation owns the gesture first; mobile callers may delegate a page
 * boundary. Decisions use finger displacement, not clipped visual feedback.
 * The legacy fourth argument remains compatible; CSS owns vertical scrolling,
 * and direction locking prevents accidental page changes in either mode. */
const useSwipeNavigation=(totalPages:number,currentPage:number,setCurrentPage:(page:number)=>void,_allowVerticalScroll=false,
 options:{onEdgeSwipe?:(direction:SwipeDirection)=>void;context?:unknown;delegateEdge?:boolean}={})=>{
 const [swipeOffset,setSwipeOffset]=useState(0),[isDragging,setIsDragging]=useState(false);
 const live=useRef({totalPages,currentPage,setCurrentPage,options});live.current={totalPages,currentPage,setCurrentPage,options};
 const gesture=useRef<{x:number;y:number;width:number;dx:number;dy:number;axis:'horizontal'|'vertical'|null;page:number;pages:number;context:unknown;touchId?:number}|null>(null);
 const cancel=useCallback(()=>{gesture.current=null;setIsDragging(false);setSwipeOffset(0);},[]);
 const start=useCallback((x:number,y:number,width:number,touchId?:number)=>{
  const l=live.current;gesture.current={x,y,width,dx:0,dy:0,axis:null,page:l.currentPage,pages:l.totalPages,context:l.options.context,touchId};setIsDragging(true);
 },[]);
 const move=useCallback((x:number,y:number)=>{
  const g=gesture.current;if(!g)return;
  g.dx=x-g.x;g.dy=y-g.y;g.axis??=swipeAxis(g.dx,g.dy);
  if(g.axis==='vertical'){cancel();return;}
  if(g.axis!=='horizontal')return;
  const edge=g.page===1&&g.dx>0||g.page===g.pages&&g.dx<0;
  setSwipeOffset(edge?(live.current.options.delegateEdge?0:g.dx*.3):Math.max(-g.width*.3,Math.min(g.width*.3,g.dx)));
 },[cancel]);
 const end=useCallback((touchOnly=false)=>{
  const g=gesture.current,l=live.current;cancel();
  if(!g||g.page!==l.currentPage||g.pages!==l.totalPages||g.context!==l.options.context)return;
  const direction=horizontalSwipe(g.dx,g.dy,80);if(!direction)return;
  if(direction==='left'&&g.page<g.pages)l.setCurrentPage(g.page+1);
  else if(direction==='right'&&g.page>1)l.setCurrentPage(g.page-1);
  else if(touchOnly)l.options.onEdgeSwipe?.(direction);
 },[cancel]);
 const onTouchStart=useCallback((e:TouchEvent<HTMLDivElement>)=>{
  const t=e.touches[0];if(e.touches.length!==1||!t){cancel();return;}
  start(t.clientX,t.clientY,e.currentTarget.getBoundingClientRect().width,t.identifier);
 },[start,cancel]);
 const onTouchMove=useCallback((e:TouchEvent<HTMLDivElement>)=>{
  const t=e.touches[0];if(e.touches.length!==1||!t||t.identifier!==gesture.current?.touchId){cancel();return;}
  move(t.clientX,t.clientY);
 },[move,cancel]);
 const onTouchEnd=useCallback((e?:TouchEvent<HTMLDivElement>)=>{
  if(e?.touches.length){cancel();return;}
  if(e&&gesture.current){const t=Array.from(e.changedTouches).find(t=>t.identifier===gesture.current?.touchId);if(!t){cancel();return;}move(t.clientX,t.clientY);}
  end(true);
 },[end,move,cancel]);
 const onMouseDown=useCallback((e:MouseEvent<HTMLDivElement>)=>{
  if(e.button!==0)return;e.preventDefault();start(e.clientX,0,e.currentTarget.getBoundingClientRect().width);
 },[start]);
 const onMouseMove=useCallback((e:MouseEvent<HTMLDivElement>)=>{move(e.clientX,0);},[move]);
 const onMouseUp=useCallback(()=>end(),[end]);
 return {swipeOffset,isDragging,handlers:{onTouchStart,onTouchMove,onTouchEnd,onTouchCancel:cancel,onMouseDown,onMouseMove,onMouseUp,onMouseLeave:onMouseUp},
  swipeStyle:{transform:'translateX('+swipeOffset+'px)',transition:isDragging?'none':'transform 0.3s ease-out',cursor:isDragging?'grabbing':totalPages>1?'grab':'default'}};
};
export default useSwipeNavigation;
