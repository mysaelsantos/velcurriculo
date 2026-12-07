import {useCallback,useLayoutEffect,useRef,useState,type RefObject} from 'react';
import {completesNavigationDrag,SCREEN_VIEWS,swipeAxis,type ScreenView} from '../shared/horizontalSwipe';

const ignored='[data-view-swipe-ignore],button,a,input,textarea,select,[contenteditable="true"],[role="slider"],[role="menu"],[role="dialog"],[role="alertdialog"]';
const editable='input,textarea,select,[contenteditable="true"],[role="slider"],[role="menu"]';
export const hasSwipeDialog=()=>Boolean(document.querySelector('[aria-modal="true"]'));
type Options={enabled:boolean;drawerEnabled:boolean;drawer:boolean;view:ScreenView;context:unknown;onSelect:(view:ScreenView)=>void;onDrawerChange:(open:boolean)=>void};
type Controls={select:(view:ScreenView)=>void;drawer:(open:boolean)=>void;sync:()=>void};
type Gesture={id:number;x:number;y:number;dx:number;dy:number;axis:'horizontal'|'vertical'|null;kind:'views'|'drawer';view:ScreenView;context:unknown;drawerStart:number;startPosition:number;page?:number;pages?:number};
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));

/** Paint translations directly; only a completed release changes navigation state. */
export function useVelViewSwipe(root:RefObject<HTMLDivElement>,options:Options){
 const live=useRef(options);live.current=options;
 const controls=useRef<Controls|null>(null);
 const [previewView,setPreviewView]=useState<ScreenView|null>(null);
 useLayoutEffect(()=>{
  const element=root.current;if(!element)return;
  let width=element.clientWidth,position=SCREEN_VIEWS.indexOf(live.current.view),drawerPosition=Number(live.current.drawer);
  let lastView=live.current.view,lastDrawer=live.current.drawer,context=live.current.context,paintTarget=live.current.view;
  let gesture:Gesture|null=null,timer:ReturnType<typeof setTimeout>|undefined,pendingView:ScreenView|null=null,viewDestination:ScreenView|null=null;
  let token=0,blockClickUntil=0,destroyed=false,frame=0;
  let resize:ResizeObserver|undefined;
  let layers:HTMLElement[]=[],drawer:HTMLElement|null=null,backdrop:HTMLElement|null=null,dock:HTMLElement|null=null,scrim:HTMLElement|null=null,pill:HTMLElement|null=null,toggle:HTMLElement|null=null;
  let buttons:HTMLButtonElement[]=[],drawerWidth=308,peek:ScreenView|null=null;
  let bounds:{x:number;y:number;width:number;height:number}[]=[];
  let bar:HTMLElement|null=null,voiceCall:HTMLElement|null=null,headerActions:HTMLElement|null=null;
  const observed=new WeakSet<Element>();
  // Read geometry only on mount, React layout changes or ResizeObserver delivery.
  // After acquiring a gesture, frame updates only write styles.
  const measure=()=>{
   layers=Array.from(element.querySelectorAll<HTMLElement>('[data-screen]'));
   drawer=element.querySelector<HTMLElement>('[data-swipe-drawer]');backdrop=element.querySelector<HTMLElement>('.vel-drawer-backdrop');
   dock=element.querySelector<HTMLElement>('.vel-resume-dock');scrim=element.querySelector<HTMLElement>('.vel-resume-scrim');
   bar=dock?.querySelector<HTMLElement>('.vel-text-composer')??null;voiceCall=dock?.querySelector<HTMLElement>('.vel-voice-call')??null;
   headerActions=element.querySelector<HTMLElement>('.vel-header-actions');
   toggle=element.querySelector<HTMLElement>('.vel-view-switch');pill=toggle?.querySelector<HTMLElement>('.vel-view-selection')??null;
   buttons=Array.from(toggle?.querySelectorAll<HTMLButtonElement>(':scope > button')??[]);
   bounds=buttons.map(button=>({x:button.offsetLeft,y:button.offsetTop,width:button.offsetWidth,height:button.offsetHeight}));
   drawerWidth=drawer?.offsetWidth||308;
   if(resize)for(const node of [drawer,toggle,...buttons])if(node&&!observed.has(node)){observed.add(node);resize.observe(node);}
   if(element.dataset.swipeKind==='views')for(const layer of layers)if(layer.dataset.swipeVisible!=='true')layer.dataset.swipeVisible='true';
  };
  const preview=(next:ScreenView|null)=>{if(peek!==next){peek=next;setPreviewView(next);}};
  const duration=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches?1:280;
  const phase=(kind:'views'|'drawer',value:'dragging'|'settling')=>{element.dataset.swipeKind=kind;element.dataset.swipePhase=value;element.style.setProperty('--vel-navigation-duration',`${duration()}ms`);};
  const paint=(all=false)=>{
   if(destroyed)return;
   const kind=element.dataset.swipeKind;
   if(all||kind!=='drawer'){
    for(const layer of layers)layer.style.transform=`translate3d(${(SCREEN_VIEWS.indexOf(layer.dataset.screen as ScreenView)-position)*width}px,0,0)`;
    // The shared dock stays anchored; only its small control subtree morphs.
    if(dock)dock.style.transform='none';
    if(scrim)scrim.style.opacity='1';
    const barPosition=String(clamp(position,0,2));
    if(dock){
     if(kind==='views'&&(position>1||live.current.view==='jobs'||dock.dataset.dockMorph==='true'))dock.dataset.dockMorph='true';
     else delete dock.dataset.dockMorph;
    }
    bar?.style.setProperty('--vel-bar-position',barPosition);voiceCall?.style.setProperty('--vel-bar-position',barPosition);headerActions?.style.setProperty('--vel-bar-position',barPosition);
    if(pill&&bounds.length===3){
     const fraction=clamp(position,0,2),a=bounds[Math.floor(fraction)],b=bounds[Math.ceil(fraction)],t=fraction-Math.floor(fraction);
     const lerp=(left:number,right:number)=>left+(right-left)*t;
     pill.style.width=`${lerp(a.width,b.width)}px`;pill.style.height=`${lerp(a.height,b.height)}px`;
     pill.style.transform=`translate3d(${lerp(a.x,b.x)}px,${lerp(a.y,b.y)}px,0)`;
     // Confine the interpolated color value to the tiny toggle subtree. A
     // registered number also handles the middle label when skipping a tab.
     toggle?.style.setProperty('--vel-tab-position',String(fraction));
    }
   }
   if(all||kind!=='views'){
    if(drawer)drawer.style.transform=`translate3d(${(drawerPosition-1)*(drawerWidth+24)}px,0,0)`;
    if(backdrop)backdrop.style.opacity=String(drawerPosition);
   }
  };
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;paint();});};
  const flush=()=>{if(frame){cancelAnimationFrame(frame);frame=0;paint();}};
  const stop=()=>{
   flush();clearTimeout(timer);token++;gesture=null;pendingView=null;viewDestination=null;
   delete element.dataset.gestureOwner;delete element.dataset.swipeKind;delete element.dataset.swipePhase;
   if(dock)delete dock.dataset.dockMorph;
   for(const layer of layers)delete layer.dataset.swipeVisible;
   preview(null);
  };
  const visible=(target:ScreenView)=>{
   paintTarget=target;
   for(const layer of layers)if(layer.dataset.swipeVisible!=='true')layer.dataset.swipeVisible='true';
  };
  const readPosition=()=>{
   const chat=layers.find(layer=>layer.dataset.screen==='chat');
   if(!chat)return position;
   try{return 1-new DOMMatrixReadOnly(getComputedStyle(chat).transform).m41/width;}catch{return position;}
  };
  const readDrawer=()=>{
   if(!drawer)return drawerPosition;
   try{return clamp(1+new DOMMatrixReadOnly(getComputedStyle(drawer).transform).m41/(drawerWidth+24),0,1);}catch{return drawerPosition;}
  };
  const freeze=(kind:'views'|'drawer')=>{
   flush();const visual=kind==='views'?readPosition():readDrawer();clearTimeout(timer);token++;pendingView=null;
   const switched=Boolean(element.dataset.swipeKind&&element.dataset.swipeKind!==kind);
   if(switched){position=SCREEN_VIEWS.indexOf(live.current.view);drawerPosition=Number(live.current.drawer);}
   phase(kind,'dragging');if(kind==='views')position=visual;else drawerPosition=visual;paint(switched);void element.offsetWidth;
  };
  const settleView=(target:ScreenView,commit:boolean)=>{
   flush();clearTimeout(timer);const attempt=++token;
   viewDestination=target;
   const adjacent=target===live.current.view?paintTarget:target;
   visible(adjacent);preview(adjacent);phase('views','settling');position=SCREEN_VIEWS.indexOf(target);paint();
   timer=setTimeout(()=>{
    if(attempt!==token||destroyed)return;
    if(commit&&live.current.view!==target){pendingView=target;live.current.onSelect(target);}
    else stop();
   },duration()+24);
  };
  const settleDrawer=(open:boolean,commit:boolean)=>{
   flush();clearTimeout(timer);const attempt=++token;
   phase('drawer','settling');drawerPosition=Number(open);paint();
   if(commit&&live.current.drawer!==open){lastDrawer=open;live.current.onDrawerChange(open);}
   timer=setTimeout(()=>{if(attempt===token&&!destroyed)stop();},duration()+24);
  };
  const reset=()=>{stop();position=SCREEN_VIEWS.indexOf(live.current.view);drawerPosition=Number(live.current.drawer);paint();};
  const sync=()=>{
   measure();schedule();
   const now=live.current;
   if(context!==now.context){
    context=now.context;lastView=now.view;lastDrawer=now.drawer;
    if(element.dataset.swipeKind==='drawer'&&element.dataset.swipePhase==='settling'){position=SCREEN_VIEWS.indexOf(now.view);paint();}
    else reset();
    return;
   }
   if(pendingView===now.view){lastView=now.view;stop();position=SCREEN_VIEWS.indexOf(now.view);paint();return;}
   if(now.view!==lastView){lastView=now.view;freeze('views');settleView(now.view,false);}
   if(now.drawer!==lastDrawer){lastDrawer=now.drawer;freeze('drawer');settleDrawer(now.drawer,false);}
   if(gesture&&!(gesture.kind==='drawer'?now.drawerEnabled:now.enabled))reset();
  };
  controls.current={
   select:next=>{if(next===live.current.view&&!element.dataset.swipeKind){live.current.onSelect(next);return;}gesture=null;freeze('views');settleView(next,true);},
   drawer:open=>{gesture=null;freeze('drawer');settleDrawer(open,true);},sync,
  };
  measure();element.dataset.pagerReady='true';paint();
  const cancel=()=>{
   if(!gesture)return;
   const g=gesture;gesture=null;delete element.dataset.gestureOwner;
   if(element.dataset.swipePhase==='dragging'){
    if(g.kind==='drawer')settleDrawer(live.current.drawer,false);else settleView(g.view,false);
   }
  };
  const valid=()=>gesture&&(gesture.kind==='drawer'?live.current.drawerEnabled:live.current.enabled)&&gesture.view===live.current.view&&gesture.context===live.current.context&&!hasSwipeDialog()&&!document.getSelection()?.toString();
  const start=(event:TouchEvent)=>{
   if(gesture)cancel();
   const touch=event.touches[0],target=event.target;
   if(event.touches.length!==1||!touch||!(target instanceof Element)||hasSwipeDialog()||document.getSelection()?.toString())return;
   if(target.closest('[data-preview-zoomed="true"],[data-preview-gesture="true"]'))return;
   const box=element.getBoundingClientRect(),edge=touch.clientX-box.left>=8&&touch.clientX-box.left<=36;
   const drawerGesture=live.current.drawerEnabled&&(live.current.drawer||edge||(element.dataset.swipeKind==='drawer'&&element.dataset.swipePhase==='settling'));
   if(drawerGesture){if(target.closest(editable)||target.closest('[data-view-swipe-ignore]'))return;}
   else if(!live.current.enabled||target.closest(ignored)||touch.clientX-box.left<20||box.right-touch.clientX<20)return;
   const frame=target.closest<HTMLElement>('.vel-page-frame');
   let startView=live.current.view,startPosition=SCREEN_VIEWS.indexOf(startView),drawerStart=live.current.drawer?1:0;
   if(drawerGesture&&element.dataset.swipeKind==='drawer'&&element.dataset.swipePhase==='settling'){freeze('drawer');drawerStart=drawerPosition;}
   if(!drawerGesture&&element.dataset.swipeKind==='views'&&element.dataset.swipePhase==='settling'&&viewDestination){
    startView=viewDestination;freeze('views');startPosition=position;lastView=startView;element.dataset.gestureOwner='views';
    if(live.current.view!==startView)live.current.onSelect(startView);
   }
   gesture={id:touch.identifier,x:touch.clientX,y:touch.clientY,dx:0,dy:0,axis:null,kind:drawerGesture?'drawer':'views',view:startView,context:live.current.context,drawerStart,startPosition,page:frame?Number(frame.dataset.page):undefined,pages:frame?Number(frame.dataset.pageCount):undefined};
   if(drawerGesture)element.dataset.gestureOwner='drawer';
  };
  const move=(event:TouchEvent)=>{
   if(!valid()||event.touches.length!==1){cancel();return;}
   const g=gesture!,touch=Array.from(event.touches).find(t=>t.identifier===g.id);if(!touch){cancel();return;}
   g.dx=touch.clientX-g.x;g.dy=touch.clientY-g.y;g.axis??=swipeAxis(g.dx,g.dy);
   if(g.axis==='vertical'){cancel();return;}if(g.axis!=='horizontal')return;
   if(g.kind==='views'&&g.view==='cv'&&g.page&&g.pages&&((g.dx<0&&g.page<g.pages)||(g.dx>0&&g.page>1))){cancel();return;}
   if(g.kind==='drawer'){
    if(!live.current.drawer&&g.dx<=0){cancel();return;}
    if(element.dataset.swipePhase!=='dragging'||element.dataset.swipeKind!=='drawer')freeze('drawer');
    drawerPosition=clamp(g.drawerStart+g.dx/(drawerWidth+24),0,1);
   }else{
    const index=SCREEN_VIEWS.indexOf(g.view),next=SCREEN_VIEWS[index+(g.dx<0?1:-1)];
    if(!next){cancel();return;}
    if(element.dataset.swipePhase!=='dragging'||element.dataset.swipeKind!=='views')freeze('views');
    position=clamp(g.startPosition-g.dx/width,0,2);visible(next);preview(next);if(element.dataset.gestureOwner!=='views')element.dataset.gestureOwner='views';
   }
   if(event.cancelable)event.preventDefault();schedule();
  };
  const end=(event:TouchEvent)=>{
   if(!valid()||event.touches.length){cancel();return;}
   const g=gesture!,touch=Array.from(event.changedTouches).find(t=>t.identifier===g.id);gesture=null;delete element.dataset.gestureOwner;
   if(!touch||g.axis!=='horizontal'){
    if(element.dataset.swipePhase==='dragging'){if(g.kind==='drawer')settleDrawer(live.current.drawer,false);else settleView(g.view,false);}
    return;
   }
   const dx=touch.clientX-g.x;
   blockClickUntil=performance.now()+450;
   if(g.kind==='drawer'){
    settleDrawer(completesNavigationDrag(dx,drawerWidth)?dx>0:live.current.drawer,true);
   }else{
    const target=SCREEN_VIEWS[SCREEN_VIEWS.indexOf(g.view)+(dx<0?1:-1)];
    settleView(target&&completesNavigationDrag(dx,width)?target:g.view,true);
   }
  };
  const click=(event:MouseEvent)=>{if(performance.now()<blockClickUntil){event.preventDefault();event.stopPropagation();}};
  const pointerDown=()=>{blockClickUntil=0;};
  resize=new ResizeObserver(()=>{const next=element.clientWidth;measure();if(next!==width){width=next;reset();}else schedule();});resize.observe(element);measure();
  element.addEventListener('touchstart',start,{passive:true,capture:true});
  element.addEventListener('touchmove',move,{passive:false,capture:true});
  element.addEventListener('touchend',end,{passive:true,capture:true});
  element.addEventListener('touchcancel',cancel,{passive:true,capture:true});
  element.addEventListener('click',click,true);
  element.addEventListener('pointerdown',pointerDown,true);
  return()=>{
   destroyed=true;clearTimeout(timer);cancelAnimationFrame(frame);resize?.disconnect();controls.current=null;
   element.removeEventListener('touchstart',start,true);element.removeEventListener('touchmove',move,true);element.removeEventListener('touchend',end,true);element.removeEventListener('touchcancel',cancel,true);element.removeEventListener('click',click,true);element.removeEventListener('pointerdown',pointerDown,true);
  };
 },[root]);
 useLayoutEffect(()=>controls.current?.sync());
 const selectView=useCallback((next:ScreenView)=>{if(controls.current)controls.current.select(next);else live.current.onSelect(next);},[]);
 const setDrawer=useCallback((open:boolean)=>{if(controls.current)controls.current.drawer(open);else live.current.onDrawerChange(open);},[]);
 return {selectView,setDrawer,previewView};
}
