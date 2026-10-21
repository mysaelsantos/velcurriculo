import type {JobPost} from '../../types';
import {safeWebLink} from '../../shared/webLinks.js';

export type JobMode='Todas'|'Presencial'|'Híbrido'|'Remoto';
export const JOB_MODES:JobMode[]=['Todas','Presencial','Híbrido','Remoto'];
export function jobApplyLink(job:JobPost,confirmed:boolean,now=Date.now()):string|null {
  if(!confirmed||job.status!=='published'||(job.validThrough&&Date.parse(job.validThrough)<=now))return null;
  return safeWebLink(job.applyUrl);
}
export function jobPublicLink(job:JobPost):string|null {
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(job.id))return null;
  // The UUID route also supports favorites saved before public URLs existed.
  return `https://velcurriculo.com.br/vagas/${job.id}`;
}
export const jobText=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function jobMode(value?:string|null):Exclude<JobMode,'Todas'>|null {
  const mode=jobText(value||'');
  if(['remote','remoto','home office','home-office'].includes(mode))return 'Remoto';
  if(['hybrid','hibrido'].includes(mode))return 'Híbrido';
  if(['onsite','on-site','presencial'].includes(mode))return 'Presencial';
  return null;
}
export function filterJobs(jobs:JobPost[],query:string,location:string,mode:JobMode):JobPost[] {
  const words=jobText(query).split(/\s+/).filter(Boolean),place=jobText(location);
  return jobs.filter(job=>words.every(word=>jobText([job.title,job.company,...job.tags].filter(Boolean).join(' ')).includes(word))
    &&(!place||jobText(job.location||'').includes(place))&&(mode==='Todas'||jobMode(job.workMode)===mode));
}
export function jobSource(job:JobPost):string|null {
  const link=safeWebLink(job.applyUrl);
  return link?new URL(link).hostname.replace(/^www\./,''):null;
}
export function jobDate(value?:string|null):string|null {
  if(!value)return null;
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return null;
  return date.toLocaleDateString('pt-BR',{day:'numeric',month:'short'}).replace('.','');
}

// Favoritos de visitante pertencem a este aparelho; nenhuma candidatura é enviada.
const SAVED_KEY='vel:jobs:saved:v1';
export function readSavedJobs():JobPost[] {
  try {
    const value:unknown=JSON.parse(localStorage.getItem(SAVED_KEY)||'[]');
    if(!Array.isArray(value))return [];
    const seen=new Set<string>();
    return value.filter((job):job is JobPost=>!!job&&typeof job.id==='string'&&typeof job.title==='string'
      &&job.status==='published'&&Array.isArray(job.tags)&&job.tags.every((tag:unknown)=>typeof tag==='string')
      &&[job.company,job.location,job.workMode,job.salary,job.description,job.applyUrl,job.publishedAt].every(item=>item==null||typeof item==='string')
      &&!seen.has(job.id)&&!!seen.add(job.id)).slice(0,100);
  }catch{return [];}
}
export function saveJobsOnDevice(jobs:JobPost[]):boolean {
  try{localStorage.setItem(SAVED_KEY,JSON.stringify(jobs.slice(0,100)));return true;}catch{return false;}
}
