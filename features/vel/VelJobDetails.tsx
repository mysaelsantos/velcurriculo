import React,{useEffect,useState} from 'react';
import {ArrowUpRight,Bookmark,Briefcase,MapPin,Wallet,X} from 'lucide-react';
import type {JobPost} from '../../types';
import {fetchVelJobDetail} from '../../services/jobsApi';
import {JOB_SOURCES} from '../../shared/jobSources';
import {jobApplyLink,jobMode,jobPublicLink,jobSource} from './velJobs';
import {StepTitle} from './VelSteps';

type Detail={job:JobPost;confirmed:boolean;status:'loading'|'ready'|'error'};
const initialDetail=(job:JobPost,confirmed:boolean):Detail=>({job,confirmed:confirmed&&!job.descriptionNeedsLoading,status:job.descriptionNeedsLoading||!confirmed?'loading':'ready'});

export function useVelJobDetails(selected:JobPost|null,confirmed:boolean){
  const [loaded,setLoaded]=useState<(Detail&{selected:JobPost})|null>(null),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    if(!selected){setLoaded(null);return;}
    if(!selected.descriptionNeedsLoading&&confirmed){setLoaded({...initialDetail(selected,true),selected});return;}
    const request=new AbortController();setLoaded({...initialDetail(selected,false),selected});
    fetchVelJobDetail(selected.id,request.signal).then(data=>{
      if(!request.signal.aborted)setLoaded({selected,job:data.job,confirmed:data.state==='open',status:'ready'});
    }).catch(()=>{if(!request.signal.aborted)setLoaded({selected,job:selected,confirmed:false,status:'error'});});
    return()=>request.abort();
  },[selected,confirmed,attempt]);
  return {detail:selected?(loaded?.selected===selected?loaded:initialDetail(selected,confirmed)):null,retry:()=>setAttempt(value=>value+1)};
}

export function VelJobDetailContent({detail,onRetry,onClose}:{detail:Detail;onRetry:()=>void;onClose:()=>void}){
  const {job,status,confirmed}=detail,mode=jobMode(job.workMode),link=jobApplyLink(job,confirmed),source=jobSource(job),publicLink=jobPublicLink(job),attribution=JOB_SOURCES[job.sourceName||''];
  return <>
    <button data-close-job type="button" className="vel-job-save vel-hover-gray vel-jobs-filter-close" aria-label="Recolher detalhes da vaga" onClick={onClose}><X size={18}/></button>
    <StepTitle title={job.title} meta={{sub:job.company||'Empresa não informada',subColor:'#8a94a6'}}/>
    <div className="vel-job-facts">
      <div><MapPin size={17}/><span>{job.location||'Localização não informada'}</span></div>
      {mode&&<div><Briefcase size={17}/><span>{mode}</span></div>}
      <div><Wallet size={17}/><span>{job.salary||'Salário não informado'}</span></div>
    </div>
    <div className="vel-job-description"><h3>{job.descriptionIsSnippet?'Resumo da oportunidade':'Conheça a vaga'}</h3>{status==='loading'?<p role="status">Carregando os detalhes da oportunidade…</p>:status==='error'?<div role="alert"><p>Não foi possível carregar os detalhes.</p><button type="button" className="vel-job-secondary" onClick={onRetry}>Tentar novamente</button></div>:<p>{job.description||'A descrição completa está disponível na página de candidatura.'}</p>}{job.descriptionIsSnippet&&<p style={{marginTop:14}}>Confira a descrição completa e os requisitos no site de candidatura.</p>}</div>
    {!link&&<p className="vel-job-attribution">Confira a disponibilidade atual na página da vaga antes de se candidatar.</p>}
    {!!job.tags.length&&<div className="vel-job-tags">{job.tags.map(tag=><span key={tag}>{tag}</span>)}</div>}
    <div className="vel-job-source"><ArrowUpRight size={17}/><p>{source?<>Candidatura em <strong>{source}</strong>.</>:'O endereço de candidatura ainda não está disponível.'} {link&&'Você continuará no site responsável pela vaga.'}</p></div>
    {attribution&&<p className="vel-job-attribution">Fonte: <a href={attribution.url} target="_blank" rel="noopener noreferrer">{attribution.name}</a>{job.originName?` · origem: ${job.originName}`:''}.</p>}
    {publicLink&&<p className="vel-job-attribution"><a href={publicLink} target="_blank" rel="noopener noreferrer">Abrir página desta vaga ↗</a></p>}
  </>;
}

export function VelJobDetailActions({detail,saved,onSave}:{detail:Detail;saved:boolean;onSave:(job:JobPost)=>void}){
  const {job,confirmed}=detail,link=jobApplyLink(job,confirmed),publicLink=jobPublicLink(job);
  return <>
    <button type="button" className="vel-job-secondary" aria-pressed={saved} onClick={()=>onSave(job)}><Bookmark size={18} fill={saved?'currentColor':'none'}/>{saved?'Salva':'Salvar'}</button>
    {link?<a className="vel-job-primary vel-hover-primary vel-press-sm" href={link} target="_blank" rel="noopener noreferrer">Ver candidatura<ArrowUpRight size={18}/></a>:publicLink?<a className="vel-job-primary vel-hover-primary vel-press-sm" href={publicLink} target="_blank" rel="noopener noreferrer">Consultar vaga<ArrowUpRight size={18}/></a>:<button className="vel-job-primary" disabled>Candidatura indisponível</button>}
  </>;
}
