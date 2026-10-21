import type {JobPost} from '../types';
import {safeWebLink} from '../shared/webLinks';

export type JobsPage={jobs:JobPost[];total:number;page:number;pageSize:number;hasMore:boolean;revision:string};
export type JobsFilters={q?:string;location?:string;mode?:string;category?:string;page?:number;revision?:string;ids?:string[]};
const validJob=(job:JobPost)=>job&&typeof job.id==='string'&&typeof job.title==='string'&&job.status==='published'&&Array.isArray(job.tags)&&job.tags.every(tag=>typeof tag==='string')&&!!safeWebLink(job.applyUrl);
export async function fetchVelJobsPage(filters:JobsFilters={},signal?:AbortSignal):Promise<JobsPage>{
  const params=new URLSearchParams();
  for(const [key,value] of Object.entries(filters))if(value!==undefined&&value!=='')params.set(key,Array.isArray(value)?value.join(','):String(value));
  const response=await fetch('/api/jobs?'+params,{signal});
  const data=await response.json().catch(()=>null);
  if(response.status===409)throw new Error('catalog-updated');
  if(!response.ok||!Array.isArray(data?.jobs))throw new Error('Não foi possível carregar as vagas.');
  return {...data,jobs:data.jobs.filter(validJob)};
}
export async function fetchVelJobs(signal?:AbortSignal):Promise<JobPost[]>{return (await fetchVelJobsPage({},signal)).jobs;}
export async function fetchVelJobDetail(id:string,signal?:AbortSignal):Promise<{job:JobPost;state:string}>{
  if(!/^[a-f0-9-]{36}$/i.test(id))throw new Error('Vaga inválida.');
  const response=await fetch('/api/jobs/'+encodeURIComponent(id),{signal}),data=await response.json().catch(()=>null);
  if(!response.ok||!validJob(data?.job)||!['open','closed','unverified'].includes(data.state))throw new Error('Descrição indisponível.');
  return data;
}
