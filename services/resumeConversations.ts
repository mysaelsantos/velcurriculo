import type { ResumeConversation } from '../shared/resumeConversation';
import { conversationFlow } from '../shared/resumeConversation';
import { readSavedResumes, versionId } from '../features/vel/velServices';
import { downloadProofFor } from './paidDownloads';

export type LocalConversation = ResumeConversation & { dirty?: boolean };
const KEY='vel:conversations:v1';
const entries=new Map<string,LocalConversation>();
const listeners=new Set<()=>void>();
export const conversationStorageKey=(c:Pick<ResumeConversation,'ownerId'|'id'>)=>`${c.ownerId||'device'}:${c.id}`;
const notify=()=>listeners.forEach(fn=>fn());
let database:Promise<IDBDatabase>|undefined,hydration:Promise<void>|undefined;
function db(){
  return database ||= new Promise((resolve,reject)=>{
    const request=indexedDB.open('vel-resume-conversations',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('conversations',{keyPath:'key'});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
async function readIndexed(){
  const database=await db();
  return new Promise<LocalConversation[]>((resolve,reject)=>{
    const request=database.transaction('conversations').objectStore('conversations').getAll();
    request.onsuccess=()=>resolve(request.result.map(({key:_key,...value})=>value));
    request.onerror=()=>reject(request.error);
  });
}
function merge(entry:LocalConversation){
  if(!entry?.id||!entry.resume?.personalInfo||!entry.paidResume?.personalInfo)return;
  if(entry.ownerId)entries.delete(conversationStorageKey({id:entry.id}));
  entry={...entry,updatedAt:typeof entry.updatedAt==='string'?entry.updatedAt:new Date(0).toISOString()};
  const key=conversationStorageKey(entry),old=entries.get(key);
  if(!old||(!old.deletedAt&&entry.deletedAt)||(!old.deletedAt&&!entry.deletedAt&&old.updatedAt<entry.updatedAt))entries.set(key,{...entry,flow:conversationFlow(entry.flow)});
}
export function accountConversations(ownerId?:string){
  const visible=[...entries.values()].filter(c=>!c.ownerId||c.ownerId===ownerId);
  const result=new Map<string,LocalConversation>();
  for(const item of visible){const old=result.get(item.id);if(!old||old.updatedAt<item.updatedAt)result.set(item.id,item);}
  return [...result.values()].sort((a,b)=>a.updatedAt.localeCompare(b.updatedAt));
}
export function visibleConversations(ownerId?:string){return accountConversations(ownerId).filter(c=>!c.deletedAt);}
export function subscribeConversations(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};}
export function hydrateConversations(){
  return hydration ||= (async()=>{
    try{const stored=JSON.parse(localStorage.getItem(KEY)||'[]');if(Array.isArray(stored))stored.forEach(merge);}catch{/* IndexedDB remains available. */}
    try{(await readIndexed()).forEach(merge);}catch{/* Restricted browsers can use localStorage. */}
    for(const saved of readSavedResumes()){
      const {savedAt,...resume}=saved;
      const id=`legacy_${versionId(resume).replace(/[^a-zA-Z0-9_-]/g,'_')}`;
      if([...entries.values()].some(c=>versionId(c.paidResume)===versionId(resume)))continue;
      merge({id,resume,paidResume:resume,paymentId:downloadProofFor(resume)?.paymentId||undefined,flow:null,createdAt:savedAt,updatedAt:savedAt});
    }
    notify();
  })();
}
export async function persistConversation(entry:LocalConversation){
  const clean={...entry,flow:conversationFlow(entry.flow)};
  const previous=entries.get(conversationStorageKey(clean))||entries.get(conversationStorageKey({id:entry.id}));
  if(previous?.deletedAt&&!clean.deletedAt)return;
  const deviceKey=conversationStorageKey({id:entry.id});
  if(clean.ownerId){
    entries.delete(deviceKey);
    try{
      const fallback=JSON.parse(localStorage.getItem(KEY)||'[]');
      if(Array.isArray(fallback)&&fallback.some(c=>!c.ownerId&&c.id===clean.id))localStorage.setItem(KEY,JSON.stringify(fallback.filter(c=>c.ownerId||c.id!==clean.id)));
    }catch{/* The primary IndexedDB write below persists the account partition. */}
  }
  entries.set(conversationStorageKey(clean),clean);notify();
  try{
    const database=await db();
    await new Promise<void>((resolve,reject)=>{
      const tx=database.transaction('conversations','readwrite');
      if(clean.ownerId)tx.objectStore('conversations').delete(deviceKey);
      tx.objectStore('conversations').put({...clean,key:conversationStorageKey(clean)});
      tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  }catch{
    try{localStorage.setItem(KEY,JSON.stringify([...entries.values()]));}
    catch{throw new Error('Não foi possível salvar neste aparelho. Entre com Google para guardar sua conversa na conta.');}
  }
}
