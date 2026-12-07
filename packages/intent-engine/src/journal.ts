import type { ResumeData } from '../../../types.js';
import { validateResumeRestoration } from './execution.js';

type Patch={path:string[];before:unknown;after:unknown;owner?:string;descendantOwners?:Array<[string,string]>};
export interface JournalGroup { patches:Patch[]; labels:string[]; }
export interface JournalRequest<F=unknown> {id:string;session:string;groups:JournalGroup[];flowBefore:F;flowAfter:F;undone?:boolean;}
const clone=<T>(v:T):T=>v===undefined?v:structuredClone(v);
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const key=(path:string[])=>path.map(encodeURIComponent).join('/');
const isItemArray=(v:unknown[]):boolean=>v.every(x=>x&&typeof x==='object'&&'id' in x);
const personalTargets=new Set(['name','jobTitle','email','phone','whatsappPhone','address','age','maritalStatus','cnh','linkedin','profilePicture']);
/** A course name and a personal name are different undo targets. */
function matchesTarget(path:string[],target:string,itemId?:string):boolean {
  if(itemId&&path[1]!==`@${itemId}`)return false;
  const [section,field]=target.split('.');
  if(target==='qr'&&path[0]==='style')return ['showQRCode','showLinkedinQr'].includes(path[1]);
  const root=section==='qr'?'qrLinks':section==='photo'?'personalInfo':section;
  if(field)return path[0]===root&&path.at(-1)===field;
  if(personalTargets.has(target))return path[0]==='personalInfo'&&path[1]===target;
  if(target==='photo')return path[0]==='personalInfo'&&path[1]==='profilePicture';
  return path[0]===root;
}
/** Deltas hold only changed values/items and order references, never full snapshots. */
function diff(before:any,after:any,path:string[]=[],out:Patch[]=[]):Patch[] {
  if(equal(before,after))return out;
  if(Array.isArray(before)&&Array.isArray(after)) {
    if(isItemArray(before)&&isItemArray(after)) {
      for(const id of new Set([...before,...after].map(x=>x.id)))diff(before.find(x=>x.id===id),after.find(x=>x.id===id),[...path,`@${id}`],out);
      const a=before.map(x=>x.id),b=after.map(x=>x.id);if(!equal(a,b))out.push({path:[...path,'$order'],before:a,after:b});
    } else if(before.every(x=>typeof x==='string')&&after.every(x=>typeof x==='string')) {
      for(const value of new Set([...before,...after]))if(before.includes(value)!==after.includes(value))out.push({path:[...path,`#${value}`],before:before.includes(value)?value:undefined,after:after.includes(value)?value:undefined});
      if(!equal(before,after))out.push({path:[...path,'$order'],before:[...before],after:[...after]});
    }else out.push({path,before:clone(before),after:clone(after)});
  } else if(before&&after&&typeof before==='object'&&typeof after==='object')for(const prop of new Set([...Object.keys(before),...Object.keys(after)]))diff(before[prop],after[prop],[...path,prop],out);
  else out.push({path,before:clone(before),after:clone(after)});
  return out;
}
function read(root:any,path:string[]):any {
  for(const part of path){if(root===undefined)return undefined;if(part==='$order')return root.map((x:any)=>typeof x==='string'?x:x.id);if(part.startsWith('@'))root=root.find((x:any)=>x.id===part.slice(1));else if(part.startsWith('#'))return root.includes(part.slice(1))?part.slice(1):undefined;else root=root[part];}return root;
}
function write(root:any,path:string[],value:unknown):void {
  const part=path[0];if(path.length===1){if(part==='$order'){const ids=value as string[],id=(x:any)=>typeof x==='string'?x:x.id;root.sort((a:any,b:any)=>{const ai=ids.indexOf(id(a)),bi=ids.indexOf(id(b));return (ai<0?ids.length:ai)-(bi<0?ids.length:bi);});}
    else if(part.startsWith('@')){const i=root.findIndex((x:any)=>x.id===part.slice(1));if(value===undefined){if(i>=0)root.splice(i,1);}else if(i>=0)root[i]=clone(value);else root.push(clone(value));}
    else if(part.startsWith('#')){const i=root.indexOf(part.slice(1));if(value===undefined){if(i>=0)root.splice(i,1);}else if(i<0)root.push(value);}
    else if(value===undefined)delete root[part];else root[part]=clone(value);return;}
  const child=part.startsWith('@')?root.find((x:any)=>x.id===part.slice(1)):root[part];if(child!==undefined)write(child,path.slice(1),value);
}
export class ResumeJournal<F=unknown> {
  revision=0;
  private owners=new Map<string,string>();
  private history:JournalRequest<F>[]=[];
  constructor(public session:string){}
  reset(session:string){this.session=session;this.revision++;this.owners.clear();this.history=[];}
  track(before:ResumeData,after:ResumeData,origin:string,touched:string[][]=[]):void {
    const changes=diff(before,after);for(const p of changes){const k=key(p.path);if(p.path.at(-1)?.startsWith('@'))for(const descendant of this.owners.keys())if(descendant.startsWith(k+'/'))this.owners.delete(descendant);this.owners.set(k,origin);}
    for(const path of touched)this.owners.set(key(path),origin);
    if(changes.length||touched.length)this.revision++;
  }
  record(id:string,receipts:Array<{before:ResumeData;after:ResumeData;changed:string[]}>,flowBefore:F,flowAfter:F,extend=false):JournalRequest<F> {
    const previous=extend?this.history.find(x=>x.id===id&&!x.undone):undefined;
    const entry=previous||{id,session:this.session,groups:[],flowBefore,flowAfter};
    receipts.forEach(r=>{const patches=diff(r.before,r.after).map(p=>({...p,owner:this.owners.get(key(p.path)),...(p.path.at(-1)?.startsWith('@')?{descendantOwners:[...this.owners].filter(([descendant])=>descendant.startsWith(key(p.path)+'/'))}:{})}));if(!patches.length)return;entry.groups.push({patches,labels:r.changed});this.track(r.before,r.after,id);});
    entry.flowAfter=flowAfter;
    if(!previous){this.history.push(entry);this.history=this.history.slice(-20);}return entry;
  }
  latest(target?:string,itemId?:string):JournalRequest<F>|undefined {return [...this.history].reverse().find(x=>!x.undone&&(!target&&!itemId||target&&x.groups.some(g=>g.patches.some(p=>matchesTarget(p.path,target,itemId)))));}
  undo(current:ResumeData,id?:string,target?:string,itemId?:string) {
    const entry=id?this.history.find(x=>x.id===id&&!x.undone):this.latest(target,itemId);
    if(!entry||entry.session!==this.session)return {resume:current,changed:[] as string[],conflicts:['Esse pedido não está mais disponível para desfazer.'],entry,restored:[] as JournalGroup[]};
    let resume=clone(current);const changed:string[]=[],conflicts:string[]=[],restored:JournalGroup[]=[];
    for(const group of [...entry.groups].reverse()) {
      if(target&&!group.patches.some(p=>matchesTarget(p.path,target,itemId)))continue;
      const eligible=group.patches.filter(p=>p.path.at(-1)!=='$order');
      const orderConflict=group.patches.filter(p=>p.path.at(-1)==='$order').some(p=>{
        const currentOrder=read(resume,p.path) as string[], expected=p.after as string[];
        if(!eligible.length)return this.owners.get(key(p.path))!==entry.id||!equal(currentOrder,expected);
        const common=new Set(expected.filter(id=>currentOrder.includes(id)));
        return !equal(currentOrder.filter(id=>common.has(id)),expected.filter(id=>common.has(id)));
      });
      const conflict=orderConflict||eligible.some(p=>{
        const k=key(p.path);
        if(this.owners.get(k)!==entry.id||!equal(read(resume,p.path),p.after))return true;
        return [...this.owners].some(([descendant,owner])=>descendant.startsWith(k+'/')&&owner!==entry.id);
      });
      if(conflict){conflicts.push(`Preservei edições posteriores em ${group.labels.join(', ')||'um campo'}.`);continue;}
      const projected=clone(resume);
      for(const patch of [...eligible].reverse())write(projected,patch.path,patch.before);
      // Insert restored members beside their original neighbours without moving later manual items.
      for(const p of group.patches.filter(p=>p.path.at(-1)==='$order')){
        const before=p.before as string[],after=p.after as string[];
        if(!eligible.length){write(projected,p.path,before);continue;}
        const list=read(projected,p.path.slice(0,-1)) as any[],itemId=(x:any)=>typeof x==='string'?x:x.id;
        const restoredIds=before.filter(id=>!after.includes(id)),items=new Map(list.filter(item=>restoredIds.includes(itemId(item))).map(item=>[itemId(item),item]));
        for(let i=list.length-1;i>=0;i--)if(restoredIds.includes(itemId(list[i])))list.splice(i,1);
        for(const id of restoredIds){
          const item=items.get(id);if(item===undefined)continue;const position=before.indexOf(id);
          const next=before.slice(position+1).find(other=>list.some(x=>itemId(x)===other));
          const previous=[...before.slice(0,position)].reverse().find(other=>list.some(x=>itemId(x)===other));
          const insertion=next?list.findIndex(x=>itemId(x)===next):previous?list.findIndex(x=>itemId(x)===previous)+1:list.length;
          list.splice(insertion,0,item);
        }
      }
      const error=validateResumeRestoration(projected,resume);if(error){conflicts.push(error);continue;}
      resume=projected;changed.push(...group.labels);restored.push(group);
    }
    if(restored.length){for(const group of restored)for(const p of group.patches){const k=key(p.path);if(p.owner)this.owners.set(k,p.owner);else this.owners.delete(k);if(p.descendantOwners)for(const [descendant,owner]of p.descendantOwners)this.owners.set(descendant,owner);}this.revision++;entry.groups=entry.groups.filter(g=>!restored.includes(g));entry.undone=!entry.groups.length;}
    return {resume,changed:[...new Set(changed)],conflicts,entry,restored};
  }
}
