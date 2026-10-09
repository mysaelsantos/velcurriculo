/** Start only after paint, while visible/online, and when the browser permits normal data usage. */
export interface IntentPreloadPlatform {
 allowed():boolean;
 frame(callback:()=>void):number;
 cancelFrame(id:number):void;
 idle(callback:()=>void):()=>void;
 subscribe(callback:()=>void):()=>void;
}
type NetworkPreference=EventTarget&{saveData?:boolean};
export function browserIntentPreloadPlatform():IntentPreloadPlatform {
 const connection=(navigator as Navigator&{connection?:NetworkPreference}).connection;
 return {
  allowed:()=>document.visibilityState==='visible'&&navigator.onLine!==false&&connection?.saveData!==true,
  frame:callback=>window.requestAnimationFrame(callback),cancelFrame:id=>window.cancelAnimationFrame(id),
  idle:callback=>{
   let idleId:number|undefined;
   const timer=window.setTimeout(()=>{
    if(typeof window.requestIdleCallback==='function')idleId=window.requestIdleCallback(callback,{timeout:1500});
    else callback();
   },750);
   return ()=>{window.clearTimeout(timer);if(idleId!==undefined)window.cancelIdleCallback(idleId);};
  },
  subscribe:callback=>{
   document.addEventListener('visibilitychange',callback);window.addEventListener('online',callback);window.addEventListener('offline',callback);connection?.addEventListener('change',callback);
   return ()=>{document.removeEventListener('visibilitychange',callback);window.removeEventListener('online',callback);window.removeEventListener('offline',callback);connection?.removeEventListener('change',callback);};
  },
 };
}
export function scheduleIntentPreparation(prepare:()=>Promise<void>,platform=browserIntentPreloadPlatform()):()=>void {
 let stopped=false,started=false,queued=false,frames:number[]=[],cancelIdle:(()=>void)|undefined;
 const clear=()=>{frames.forEach(id=>platform.cancelFrame(id));frames=[];cancelIdle?.();cancelIdle=undefined;};
 const check=()=>{
  if(stopped||started||queued)return;
  clear();if(!platform.allowed())return;
  frames.push(platform.frame(()=>{frames.push(platform.frame(()=>{
   cancelIdle=platform.idle(()=>{
    cancelIdle=undefined;if(stopped||started||!platform.allowed())return;
    queued=true;
    // Failures are reported by the engine; explicit preparation remains available for retry.
    void Promise.resolve().then(()=>{
     queued=false;if(stopped||started||!platform.allowed())return;
     started=true;unsubscribe();return prepare();
    }).catch(()=>{});
   });
  }));}));
 };
 const unsubscribe=platform.subscribe(check);check();
 return ()=>{stopped=true;clear();unsubscribe();};
}
