import {createHash} from 'node:crypto';
import type {JobPost} from '../../types.js';
import type {PublicJob} from './registry.js';
import {jobCategory,JOB_CATEGORIES,normalizeJobText as normal} from '../../shared/jobCategories.js';
import {jobUrl,JOB_ID} from './publication.js';
import {RequestSecurityError} from '../http/requestSecurity.js';
import {salaryLabel} from './structuredMetadata.js';
export type JobSearch={q?:string;location?:string;mode?:string;category?:string;page?:number;pageSize?:number;ids?:string[];revision?:string};
/** Punctuation is presentation, not part of a city/state identity. */
export const normalizeJobPlace=(value:string)=>normal(value).replace(/[^a-z0-9]+/g,' ').trim();
export function parseJobSearch(query:Record<string,unknown>):JobSearch{
  const text=(key:string,max=120)=>typeof query[key]==='string'?(query[key] as string).trim().slice(0,max):'';
  const page=Number(text('page')||1),pageSize=Number(text('pageSize')||24),mode=text('mode')||'Todas',category=text('category')||'Todas as áreas';
  if(!Number.isSafeInteger(page)||page<1||page>1_000_000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100||!['Todas','Presencial','Híbrido','Remoto'].includes(mode)||!JOB_CATEGORIES.includes(category as typeof JOB_CATEGORIES[number]))throw new RequestSecurityError(400,'Filtros de vagas inválidos.');
  const ids=text('ids',4000).split(',').filter(Boolean);if(ids.length>100||ids.some(id=>!JOB_ID.test(id)))throw new RequestSecurityError(400,'Favoritos inválidos.');
  return {q:text('q'),location:text('location')||text('local'),mode,category,page,pageSize,ids:ids.length?ids:undefined,revision:text('revision',64)};
}
export function publicJobProjection(job:JobPost,summary=false):JobPost{
  const {sourceSnapshot:_,descriptionHash:__,googleJobsAllowed:___,...visible}=job;
  return {...visible,...(salaryLabel(job.baseSalary)?{salary:salaryLabel(job.baseSalary)}:{}),category:jobCategory(job),publicUrl:jobUrl(job),...(summary?{description:null,descriptionNeedsLoading:true}:{})};
}
export function searchJobs(entries:PublicJob[],search:JobSearch={}){
  const words=normal(search.q||'').split(/\s+/).filter(Boolean),place=normalizeJobPlace(search.location||''),ids=search.ids?new Set(search.ids):null;
  const jobs=entries.filter(entry=>entry.state==='open').map(entry=>entry.job).filter(job=>
    (!ids||ids.has(job.id))&&words.every(word=>normal([job.title,job.company,...job.tags,jobCategory(job)].filter(Boolean).join(' ')).includes(word))
    &&(!place||normalizeJobPlace([job.location,job.locationDetails?.addressLocality,job.locationDetails?.addressRegion].filter(Boolean).join(' ')).includes(place))
    &&(!search.mode||search.mode==='Todas'||job.workMode===search.mode)&&(!search.category||search.category==='Todas as áreas'||jobCategory(job)===search.category));
  jobs.sort((a,b)=>Number(b.featured)-Number(a.featured)||(Date.parse(b.publishedAt||b.updatedAt||b.fetchedAt||'')||0)-(Date.parse(a.publishedAt||a.updatedAt||a.fetchedAt||'')||0)||a.id.localeCompare(b.id));
  const revision=createHash('sha256').update(jobs.map(job=>job.id+':'+(job.updatedAt||job.fetchedAt||'')).join('|')).digest('hex').slice(0,24);
  if(search.revision&&search.revision!==revision)throw new RequestSecurityError(409,'As vagas foram atualizadas. Refaça a busca.');
  const page=search.page||1,pageSize=search.pageSize||24,start=(page-1)*pageSize;
  return {jobs:jobs.slice(start,start+pageSize).map(job=>publicJobProjection(job,true)),total:jobs.length,page,pageSize,hasMore:start+pageSize<jobs.length,nextPage:start+pageSize<jobs.length?page+1:null,revision};
}
