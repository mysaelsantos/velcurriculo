import assert from 'node:assert/strict';
import {askVel} from '../features/vel/velServices.js';
import {enhanceText,suggestSkills,reviewFullResume} from '../services/aiTextService.js';
import {getAiSessionState,setAiSessionEnabled,runWithAiSession,AiSessionBlockedError} from '../services/velAiSession.js';
import {intentUsage,type Trial} from '../services/velIntentTelemetry.js';
const originalFetch=globalThis.fetch;let calls=0;
try{
 globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({reply:'Resposta controlada',edits:[],text:'Texto controlado',skills:['Excel']}),{headers:{'Content-Type':'application/json'}});};
 setAiSessionEnabled(false);
 await assert.rejects(()=>askVel('Uma pergunta',[],{},'summary'),AiSessionBlockedError);
 await assert.rejects(()=>enhanceText('Um pedido'),AiSessionBlockedError);
 await assert.rejects(()=>suggestSkills('Caixa',''),AiSessionBlockedError);
 await assert.rejects(()=>reviewFullResume({}),AiSessionBlockedError);assert.equal(calls,0);
 setAiSessionEnabled(true);assert.equal(await enhanceText('Pedido permitido'),'Texto controlado');assert.equal(calls,1);
 let release!:(value:string)=>void,signal!:AbortSignal;
 const pending=runWithAiSession(async current=>{signal=current;return new Promise<string>(resolve=>{release=resolve;});});
 assert.equal(getAiSessionState().inFlight,1);setAiSessionEnabled(false);assert(signal.aborted);
 setAiSessionEnabled(true);release('Resposta antiga');await assert.rejects(()=>pending,AiSessionBlockedError);assert.equal(getAiSessionState().inFlight,0);
 await assert.rejects(()=>runWithAiSession(async()=>{throw new Error('Rede controlada');}),/Rede controlada/);assert.equal(getAiSessionState().inFlight,0);
 const trials=['rule','semantic','provider','mixed'].map((source,id)=>({id,started:0,source,targets:[],kinds:[],changed:false}) as Trial);
 assert.deepEqual(intentUsage(trials),{total:4,ai:2,local:3,aiPercent:50,localPercent:75});
 assert.deepEqual(intentUsage([]),{total:0,ai:0,local:0,aiPercent:0,localPercent:0});
 console.log('PASS all text/chat/suggestion/review calls blocked; allowed calls preserved; abort and off/on stale result rejection; cleanup; usage percentages and mixed overlap');
}finally{setAiSessionEnabled(true);globalThis.fetch=originalFetch;}
