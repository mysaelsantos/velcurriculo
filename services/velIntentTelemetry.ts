/** Test measurements contain no messages, resume values, URLs or provider keys. */
import type {TaskStatus} from '../packages/intent-engine/src/task';
import {getProcessingMetrics,clearProcessingMetrics} from './processingMetrics';
export type Trial = {id:number; started:number; taskId?:number;taskStatus?:TaskStatus;processingMs?:number; visibleMs?:number; interpretationMs?:number; inferenceMs?:number; source:string; targets:string[]; kinds:string[]; changed:boolean; providerCalls?:number;providerBlocked?:boolean;cancelled?:boolean; error?:boolean; rating?:'correct'|'incorrect'; outcome?:'changed'|'unchanged'|'pending'|'cancelled';undoConflicts?:string[];clarifications?:string[];catalogVersion?:string;queryVersion?:number};
export type IntentLoadTrigger='automatic'|'manual'|'request';
type Loading = {state:string; started?:number; trigger?:IntentLoadTrigger;startAfterPageMs?:number;firstRequestMs?:number; firstByteMs?:number; downloadMs?:number; readyMs?:number; loadedBytes:number; totalBytes:number; cached?:boolean};
const state:{model:string;loading:Loading;trials:Trial[]}={model:'',loading:{state:'idle',loadedBytes:0,totalBytes:0},trials:[]};
let sequence=0,active:number|undefined,developerUntil=0;
export type IntentExample={trial:number;phrase:string;expected:string;category:'field'|'value'|'target'|'negation'|'undo'|'other'};
let examples:IntentExample[]=[];
let accessTimer:ReturnType<typeof setTimeout>|undefined;
const expireExamples=()=>{if(developerUntil&&developerUntil<=Date.now()){examples=[];developerUntil=0;}};
export function getIntentExamples(){expireExamples();return structuredClone(examples);}
export function saveIntentExample(example:IntentExample){expireExamples();if(!intentTestEnabled()||!state.trials.some(t=>t.id===example.trial)||!example.phrase.trim()||example.phrase.length>4000||!example.expected.trim()||example.expected.length>500||!['field','value','target','negation','undo','other'].includes(example.category))return false;examples=[...examples.filter(e=>e.trial!==example.trial),{...example,phrase:example.phrase.trim(),expected:example.expected.trim()}].slice(-100);emit();return true;}
export function exportIntentExamples(){return {version:1,exportedAt:new Date().toISOString(),examples:getIntentExamples(),note:'Voluntarily reviewed examples, kept only in this tab. No resume snapshots; not sent to a service or used for automatic training.'};}
const now=()=>performance.timeOrigin+performance.now();
export const intentTestFromUrl=()=>typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('intentTest')==='1';
export const intentTestEnabled=()=>typeof window!=='undefined'&&(developerUntil>Date.now()||intentTestFromUrl());
/** Measurement access follows the authenticated workspace lifetime; it grants no server permissions. */
export function enableWorkspaceIntentTest(expiresAt:number){expireExamples();if(Number.isFinite(expiresAt)&&expiresAt>Date.now()){if(accessTimer)clearTimeout(accessTimer);developerUntil=expiresAt;accessTimer=setTimeout(()=>{expireExamples();emit();},Math.min(expiresAt-Date.now()+1,2147483647));emit();}}
export function getIntentMeasurements(){return structuredClone(state);}
function emit(){if(intentTestEnabled())window.dispatchEvent(new CustomEvent('vel:intent-measurements',{detail:getIntentMeasurements()}));}
export function beginIntentTrial(){if(!intentTestEnabled())return undefined;const trial:Trial={id:++sequence,started:now(),source:'pending',targets:[],kinds:[],changed:false};state.trials.push(trial);state.trials=state.trials.slice(-100);active=trial.id;emit();return trial.id;}
export function updateIntentTrial(id:number|undefined,values:Partial<Omit<Trial,'id'|'started'>>){const trial=state.trials.find(t=>t.id===id);if(trial){Object.assign(trial,values);emit();}}
export function activeIntentTrial(){return active;}
export function recordIntentProviderResult(id:number|undefined,status:TaskStatus){const trial=state.trials.find(t=>t.id===id);if(!trial)return;const before=trial.taskStatus;updateIntentTrial(id,{taskStatus:before==='partial'||before==='needs_information'&&status==='completed'?'partial':before==='completed'&&['failed','rejected','cancelled'].includes(status)?'partial':before&&status==='conversation'?before:status});}
export function finishIntentTrial(id:number|undefined,changed:boolean,error=false){const trial=state.trials.find(t=>t.id===id);if(trial)updateIntentTrial(id,{processingMs:now()-trial.started,changed:trial.cancelled?false:changed,error,...(trial.cancelled?{taskStatus:'cancelled' as const}:error?{taskStatus:'failed' as const}:{})});}
export function markIntentProvider(id=active){const trial=state.trials.find(t=>t.id===id);if(trial)updateIntentTrial(trial.id,{providerCalls:(trial.providerCalls||0)+1,source:trial.kinds.includes('edit')||trial.kinds.includes('edits')?'mixed':'provider'});}
export function markIntentResponseVisible(id:number|undefined){const trial=state.trials.find(t=>t.id===id);if(trial&&trial.visibleMs===undefined)updateIntentTrial(trial.id,{visibleMs:now()-trial.started});}
/** Keep chat trials, but discard measurements belonging to a terminated worker. */
export function resetIntentLoad(){state.model='';state.loading={state:'idle',loadedBytes:0,totalBytes:0};emit();}
export function startIntentLoad(trigger:IntentLoadTrigger='request'){if(state.loading.state==='ready'||state.loading.state==='loading')return;state.loading={state:'loading',started:now(),trigger,startAfterPageMs:performance.now(),loadedBytes:0,totalBytes:0};emit();}
export function recordIntentLoad(event:{event:string;at?:number;loaded?:number;total?:number;model?:string}){
 const load=state.loading;const elapsed=()=>Math.max(0,(event.at??now())-(load.started??now()));
 if(event.model)state.model=event.model;
 if(event.event==='request'&&load.firstRequestMs===undefined)load.firstRequestMs=elapsed();
 if(event.event==='progress'){load.loadedBytes=event.loaded??load.loadedBytes;load.totalBytes=event.total??load.totalBytes;if(load.loadedBytes>0&&load.firstByteMs===undefined)load.firstByteMs=elapsed();}
 if(event.event==='downloaded')load.downloadMs=elapsed()-(load.firstByteMs??elapsed());
 if(event.event==='ready'){load.state='ready';load.readyMs=elapsed();load.cached=load.firstRequestMs===undefined;}
 if(event.event==='error')load.state='error';emit();
}
export function rateIntentTrial(id:number,rating:'correct'|'incorrect'){updateIntentTrial(id,{rating});}
export function clearIntentTrials(){state.trials=[];examples=[];active=undefined;clearProcessingMetrics();emit();}
export function intentUsage(trials:Trial[]){
 const measured=trials.filter(trial=>trial.source!=='pending'),total=measured.length;
 const ai=measured.filter(trial=>(trial.providerCalls||0)>0||['provider','mixed'].includes(trial.source)).length;
 const local=measured.filter(trial=>['local','rule','semantic','mixed'].includes(trial.source)).length;
 return {total,ai,local,aiPercent:total?Math.round(ai/total*100):0,localPercent:total?Math.round(local/total*100):0};
}
export function intentTaskSummary(trials:Trial[]){
 const tasks=new Map<number,Trial>();for(const trial of trials)if(trial.taskStatus)tasks.set(trial.taskId??trial.id,trial);
 const count=(status:TaskStatus)=>[...tasks.values()].filter(t=>t.taskStatus===status).length;
 return {tasks:tasks.size,completed:count('completed'),partial:count('partial'),needsInformation:count('needs_information'),unrecognized:count('unrecognized'),rejected:count('rejected'),cancelled:count('cancelled'),failed:count('failed'),incorrectEdits:trials.filter(t=>t.changed&&t.rating==='incorrect').length};
}
export function exportIntentMeasurements(){const {trials,...rest}=getIntentMeasurements();return {version:2,exportedAt:new Date().toISOString(),...rest,processing:getProcessingMetrics(),usage:intentUsage(trials),tasks:intentTaskSummary(trials),trials:trials.map(({started,...trial})=>trial),note:'Manual ratings; no messages or resume values. Completion measures execution, not correctness. Tasks link pending replies within the last 100 requests. Incorrect edits require an incorrect manual rating on a changed request. Usage is participation in chat requests; mixed requests count in both paths, not confidence. Load trigger distinguishes automatic, manual and request preparation. Load times start at preparation; startAfterPageMs is since navigation. Cache means no model fetch in this worker. Observed accuracy is not a probability. Processing is bounded session-only voice/import timing. Server phases overlap the request duration; do not add them to that duration. Voice starts after segmentation, excluding speaking and silence detection.'};}
