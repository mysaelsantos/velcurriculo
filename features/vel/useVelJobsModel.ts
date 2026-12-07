import {useEffect,useMemo,useRef,useState} from 'react';
import type {JobPost} from '../../types';
import {fetchVelJobsPage} from '../../services/jobsApi';
import {jobCategory} from '../../shared/jobCategories';
import {filterJobs,readSavedJobs,saveJobsOnDevice,type JobMode} from './velJobs';
export type JobsModelOptions={active:boolean;loadJobs?:(signal?:AbortSignal)=>Promise<JobPost[]>};
/** Screen data and search drafts survive transitions of the shared dock. */
export function useVelJobsModel({active,loadJobs}:JobsModelOptions){
  const [jobs,setJobs]=useState<JobPost[]>([]),[status,setStatus]=useState<'idle'|'loading'|'ready'|'error'>('idle');
  const [query,setQuery]=useState(''),[search,setSearch]=useState({query:'',location:''});
  const [mode,setMode]=useState<JobMode>('Todas'),[onlySaved,setOnlySaved]=useState(false);
  const [category,setCategory]=useState('Todas as áreas'),[page,setPage]=useState(1),[total,setTotal]=useState(0),[hasMore,setHasMore]=useState(false);
  const revision=useRef(''),listScroll=useRef<HTMLDivElement>(null);
  const changePage=(value:number)=>{setPage(value);listScroll.current?.scrollTo({top:0,left:0});};
  const [saved,setSaved]=useState<JobPost[]>(readSavedJobs),[selected,setSelected]=useState<JobPost|null>(null);
  const [retry,setRetry]=useState(0),[notice,setNotice]=useState('');
  useEffect(()=>{
    if(!active||onlySaved)return;
    const request=new AbortController();setStatus('loading');
    if(loadJobs){loadJobs(request.signal).then(items=>{if(!request.signal.aborted){setJobs(items);setStatus('ready');}}).catch(()=>{if(!request.signal.aborted)setStatus('error');});}
    else fetchVelJobsPage({q:search.query,location:search.location,mode,category,page,revision:page>1?revision.current:undefined},request.signal)
      .then(data=>{if(!request.signal.aborted){setJobs(data.jobs);setTotal(data.total);setHasMore(data.hasMore);revision.current=data.revision;setStatus('ready');}})
      .catch(error=>{if(!request.signal.aborted){if(error.message==='catalog-updated'){revision.current='';setPage(1);setNotice('As vagas foram atualizadas. Exibindo a primeira página.');}else setStatus('error');}});
    return()=>request.abort();
  },[active,retry,loadJobs,search,mode,category,page,onlySaved]);
  useEffect(()=>{if(!active)setSelected(null);},[active]);
  useEffect(()=>{if(!notice)return;const timer=window.setTimeout(()=>setNotice(''),4000);return()=>clearTimeout(timer);},[notice]);
  const savedIds=useMemo(()=>new Set(saved.map(job=>job.id)),[saved]);
  const candidates=onlySaved?saved.map(job=>jobs.find(current=>current.id===job.id)||job):jobs;
  const results=useMemo(()=>onlySaved||loadJobs?filterJobs(candidates,search.query,search.location,mode).filter(job=>category==='Todas as áreas'||jobCategory(job)===category):jobs,[candidates,search,mode,category,jobs,onlySaved,loadJobs]);
  const filtering=!!search.query||!!search.location||mode!=='Todas'||category!=='Todas as áreas';
  const save=(job:JobPost)=>{
    const exists=savedIds.has(job.id),next=exists?saved.filter(item=>item.id!==job.id):[job,...saved].slice(0,100);
    if(!saveJobsOnDevice(next)){setNotice('Não foi possível salvar neste aparelho. Tente novamente.');return;}
    setSaved(next);setNotice(exists?'Vaga removida dos salvos.':'Vaga salva neste aparelho.');
  };
  const reset=()=>{setQuery('');setSearch({query:'',location:''});setMode('Todas');setCategory('Todas as áreas');setPage(1);};
  const searchJobs=(filters:{location:string;mode:JobMode;category:string})=>{setMode(filters.mode);setCategory(filters.category);setSearch({query:query.trim(),location:filters.location});setSelected(null);setPage(1);listScroll.current?.scrollTo({top:0,left:0});};
  return {jobs,status,query,search,mode,onlySaved,category,page,total,hasMore,listScroll,saved,notice,filtering,results,savedIds,setOnlySaved,setPage,setQuery,setSearch,setMode,setCategory,setSelected,setRetry,save,reset,changePage,selected,searchJobs};
}
export type VelJobsModel=ReturnType<typeof useVelJobsModel>;
