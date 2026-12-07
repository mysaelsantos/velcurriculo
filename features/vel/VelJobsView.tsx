import React from 'react';
import {ArrowRight,ArrowUpRight,Bookmark,Briefcase as BriefcaseBusiness,ChevronRight,MapPin,Search,Wallet,X} from 'lucide-react';
import type {JobPost} from '../../types';
import {JOB_SOURCES} from '../../shared/jobSources';
import {jobDate,jobMode,jobSource} from './velJobs';
import {useVelJobsModel,type VelJobsModel} from './useVelJobsModel';
import VelJobsDock from './VelJobsDock';
import './velJobs.css';

type Props={active:boolean;top:number;suggestedRole?:string;onResume:()=>void;model?:VelJobsModel;standaloneDock?:boolean;loadJobs?:(signal?:AbortSignal)=>Promise<JobPost[]>};

function CompanyMark({name}:{name?:string|null}){
  const initials=((name||'Empresa').match(/[\p{L}\p{N}]+/gu)||['E']).slice(0,2).map(word=>word[0]).join('').toUpperCase();
  return <span className="vel-job-company-mark" aria-hidden="true">{initials}</span>;
}
function SaveButton({job,saved,onSave}:{job:JobPost;saved:boolean;onSave:()=>void}){
  return <button type="button" className="vel-job-save vel-hover-gray" aria-label={`${saved?'Remover dos salvos':'Salvar vaga'}: ${job.title}`} aria-pressed={saved} onClick={onSave}>
    <Bookmark size={18} strokeWidth={1.6} fill={saved?'currentColor':'none'}/>
  </button>;
}
export default function VelJobsView(props:Props){
  return props.model?<VelJobsContent {...props} model={props.model}/>:<StandaloneJobsView {...props}/>;
}
function StandaloneJobsView(props:Props){const model=useVelJobsModel(props);return <VelJobsContent {...props} model={model} standaloneDock/>;}
function VelJobsContent({active,top,suggestedRole,onResume,loadJobs,model,standaloneDock=false}:Props&{model:VelJobsModel;standaloneDock?:boolean}){
  const {jobs,status,query,search,mode,onlySaved,category,page,total,hasMore,listScroll,notice,filtering,results,savedIds,setPage,setQuery,setSearch,setMode,setCategory,setSelected,setRetry,save,reset,changePage,selected}=model;
  return <section className="vel-jobs-view vel-view-layer" data-active={active} aria-hidden={!active} aria-label="Vagas de emprego" {...(!active?{inert:''}:{})} style={{'--vel-jobs-top':`${top}px`} as React.CSSProperties}>
    <div ref={listScroll} className="vel-jobs-scroll">
    <div className="vel-jobs-content">
      <div className="vel-jobs-list-heading"><div><h1>Oportunidades</h1><span aria-live="polite">{status==='loading'&&!onlySaved?'Buscando oportunidades…':(status==='ready'||onlySaved)?`${(onlySaved||loadJobs?results.length:total).toLocaleString('pt-BR')} ${(!onlySaved&&!loadJobs?total:results.length)===1?`vaga ${onlySaved?'salva':'disponível'}`:`vagas ${onlySaved?'salvas':'disponíveis'}`}`:'Encontre sua próxima oportunidade'}</span></div></div>
      {filtering&&<div className="vel-jobs-applied" aria-label="Filtros aplicados">{search.query&&<button type="button" aria-label={`Remover busca: ${search.query}`} onClick={()=>{setQuery('');setSearch(value=>({...value,query:''}));setPage(1);}}>{search.query}<X size={12}/></button>}{search.location&&<button type="button" aria-label={`Remover localização: ${search.location}`} onClick={()=>{setSearch(value=>({...value,location:''}));setPage(1);}}><MapPin size={12}/>{search.location}<X size={12}/></button>}{mode!=='Todas'&&<button type="button" aria-label={`Remover modalidade: ${mode}`} onClick={()=>{setMode('Todas');setPage(1);}}>{mode}<X size={12}/></button>}{category!=='Todas as áreas'&&<button type="button" aria-label={`Remover área: ${category}`} onClick={()=>{setCategory('Todas as áreas');setPage(1);}}>{category}<X size={12}/></button>}<button type="button" className="vel-jobs-clear" onClick={reset}>Limpar tudo</button></div>}
      {!onlySaved&&status==='loading'&&<div className="vel-jobs-grid" role="status" aria-label="Carregando vagas">{[0,1,2,3].map(item=><div className="vel-job-skeleton" key={item}><span/><i/><i/><i/></div>)}</div>}
      {!onlySaved&&status==='error'?<div className="vel-jobs-empty" role="alert"><span className="vel-jobs-empty-icon"><BriefcaseBusiness size={25}/></span><h3>As vagas não carregaram.</h3><p>Vamos tentar mais uma vez?</p><button className="vel-job-secondary" type="button" onClick={()=>setRetry(value=>value+1)}>Tentar novamente<ArrowRight size={16}/></button></div>:((status==='ready'||onlySaved)&&!results.length)&&<div className="vel-jobs-empty"><span className="vel-jobs-empty-icon">{onlySaved?<Bookmark size={25}/>:<Search size={25}/>}</span><h3>{filtering?'Ainda não encontramos essa combinação.':onlySaved?'Guarde suas próximas possibilidades.':'Novas oportunidades estão a caminho.'}</h3><p>{filtering?'Experimente outro cargo, cidade ou modalidade.':onlySaved?'Toque no marcador de uma vaga para encontrá-la aqui. As salvas ficam neste aparelho.':'Assim que novas vagas forem publicadas, elas aparecerão aqui.'}</p>{filtering&&<button className="vel-job-secondary" type="button" onClick={reset}>Ver todas as vagas<ArrowRight size={16}/></button>}</div>}
      {(status==='ready'||onlySaved)&&!!results.length&&<div className="vel-jobs-grid">{results.map(job=>{
        const mode=jobMode(job.workMode),date=jobDate(job.publishedAt),checked=jobDate(job.fetchedAt);
        return <article className="vel-job-card" key={job.id}>
          <div className="vel-job-card-top"><CompanyMark name={job.company}/><div className="vel-job-card-company"><span>{job.company||'Empresa não informada'}</span><small>{job.sourceName||jobSource(job)||'Oportunidade de emprego'}</small></div><SaveButton job={job} saved={savedIds.has(job.id)} onSave={()=>save(job)}/></div>
          <button type="button" className="vel-job-card-title" onClick={()=>setSelected({...job})} aria-label={`Ver detalhes: ${job.title}`}><h3>{job.title}</h3></button>
          <p className="vel-job-location"><MapPin size={14}/>{job.location||'Localização não informada'}</p>
          {job.salary&&<p className="vel-job-salary"><Wallet size={14}/>{job.salary}</p>}
          <div className="vel-job-tags">{mode&&<span data-mode={mode}>{mode}</span>}{job.featured&&<span className="vel-job-featured">Em destaque</span>}{job.tags.filter(tag=>tag!==job.workMode).slice(0,2).map(tag=><span key={tag}>{tag}</span>)}</div>
          <div className="vel-job-card-bottom"><span>{date?`${job.publicationDateIsOriginal===false?'Na fonte em':'Publicada em'} ${date}`:checked?`Consultada em ${checked}`:'Confira os detalhes'}</span><button type="button" className="vel-hover-blue" onClick={()=>setSelected({...job})} aria-label={`Abrir vaga: ${job.title}`}><span>Ver vaga</span><ArrowUpRight size={16}/></button></div>
        </article>;
      })}</div>}
      {!onlySaved&&!loadJobs&&status==='ready'&&(page>1||hasMore)&&<nav className="vel-jobs-pagination" aria-label="Páginas de vagas"><button type="button" className="vel-job-secondary" disabled={page===1} onClick={()=>changePage(page-1)}>Anterior</button><span>Página {page} de {Math.max(1,Math.ceil(total/24))}</span><button type="button" className="vel-job-secondary" disabled={!hasMore} onClick={()=>changePage(page+1)}>Próxima<ArrowRight size={15}/></button></nav>}
      <button type="button" className="vel-jobs-resume vel-hover-soft" onClick={onResume}><span className="vel-jobs-resume-icon"><BriefcaseBusiness size={20} strokeWidth={1.6}/></span><span><strong>Uma boa oportunidade começa com você.</strong><small>Dê uma última olhada no seu currículo.</small></span><ChevronRight size={18}/></button>
      <p className="vel-jobs-footnote">Oportunidades das fontes integradas no Brasil. A busca consulta a seleção disponível. Fontes: {Object.values(JOB_SOURCES).map((source,index)=><React.Fragment key={source.name}>{index>0?' · ':''}<a href={source.url} target="_blank" rel="noopener noreferrer">{source.name}</a></React.Fragment>)}. Confira os detalhes antes de se candidatar.</p>
    </div>
    </div>
    {standaloneDock&&<VelJobsDock selectedJob={selected} availabilityConfirmed={!!selected&&jobs.some(job=>job.id===selected.id)} saved={!!selected&&savedIds.has(selected.id)} onSave={save} active={active} query={query} onQuery={setQuery} filters={{location:search.location,mode,category}} suggestedRole={suggestedRole} onSearch={filters=>{setMode(filters.mode);setCategory(filters.category);setSearch({query:query.trim(),location:filters.location});setSelected(null);setPage(1);listScroll.current?.scrollTo({top:0,left:0});}}/>}
    <div className="vel-jobs-notice" role="status" aria-live="polite" data-visible={!!notice}>{notice}</div>

  </section>;
}
