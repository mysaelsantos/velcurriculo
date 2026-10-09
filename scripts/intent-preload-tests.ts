import assert from 'node:assert/strict';
import {scheduleIntentPreparation,type IntentPreloadPlatform} from '../services/intentPreload';
function fixture(){
 let allowed=true,calls=0,next=0,listener:(()=>void)|undefined;
 const frames=new Map<number,()=>void>(),idle=new Map<number,()=>void>();
 const platform:IntentPreloadPlatform={allowed:()=>allowed,frame:callback=>{const id=++next;frames.set(id,callback);return id;},cancelFrame:id=>{frames.delete(id);},idle:callback=>{const id=++next;idle.set(id,callback);return()=>{idle.delete(id);};},subscribe:callback=>{listener=callback;return()=>{listener=undefined;};}};
 const tick=(queue:Map<number,()=>void>)=>{const jobs=[...queue.values()];queue.clear();jobs.forEach(job=>job());};
 return {platform,prepare:async()=>{calls++;},get calls(){return calls;},frame:()=>tick(frames),idle:()=>tick(idle),change:(value:boolean)=>{allowed=value;listener?.();},flush:()=>{tick(frames);tick(frames);tick(idle);},get pending(){return frames.size+idle.size;}};
}
const a=fixture();const stop=scheduleIntentPreparation(a.prepare,a.platform);
assert.equal(a.calls,0);a.frame();assert.equal(a.calls,0);a.frame();assert.equal(a.calls,0);a.idle();await Promise.resolve();assert.equal(a.calls,1);
a.change(false);a.change(true);a.flush();await Promise.resolve();assert.equal(a.calls,1);stop();
const b=fixture();b.change(false);scheduleIntentPreparation(b.prepare,b.platform);assert.equal(b.pending,0);b.flush();await Promise.resolve();assert.equal(b.calls,0);
b.change(true);b.flush();await Promise.resolve();assert.equal(b.calls,1);
const c=fixture();const cancel=scheduleIntentPreparation(c.prepare,c.platform);c.frame();cancel();c.flush();await Promise.resolve();assert.equal(c.calls,0);assert.equal(c.pending,0);
const d=fixture();scheduleIntentPreparation(d.prepare,d.platform);d.frame();d.frame();d.change(false);d.idle();await Promise.resolve();assert.equal(d.calls,0);d.change(true);d.flush();await Promise.resolve();assert.equal(d.calls,1);
const e=fixture();const cancelIdle=scheduleIntentPreparation(e.prepare,e.platform);e.frame();e.frame();cancelIdle();e.flush();await Promise.resolve();assert.equal(e.calls,0);
const f=fixture();let failures=0;scheduleIntentPreparation(async()=>{failures++;throw new Error('Controlled failure');},f.platform);f.flush();await new Promise(resolve=>setImmediate(resolve));f.change(false);f.change(true);f.flush();assert.equal(failures,1);
const g=fixture();const cancelQueued=scheduleIntentPreparation(g.prepare,g.platform);g.flush();cancelQueued();await Promise.resolve();assert.equal(g.calls,0);
const h=fixture();scheduleIntentPreparation(h.prepare,h.platform);h.flush();h.change(false);await Promise.resolve();assert.equal(h.calls,0,'Recheck eligibility immediately before starting');h.change(true);h.flush();await Promise.resolve();assert.equal(h.calls,1,'A skipped microtask resumes on the next eligible event');
console.log('PASS automatic preparation after two paints and idle; visibility/network/data preference gates; resume eligibility; cleanup before frame/idle; single start; failure without retry loop');
