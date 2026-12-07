/** Local visual fixture only. Example jobs are never imported by the application. */
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import VelJobsView from '../features/vel/VelJobsView';
import VelViewToggle,{type VelView} from '../features/vel/VelViewToggle';
import {VelLogo} from '../features/vel/VelIntro';
import type {JobPost} from '../types';
import '../features/vel/vel.css';
import GradualBlur from '../features/vel/GradualBlur';
import {fetchVelJobs} from '../services/jobsApi';
import {useVelJobsModel} from '../features/vel/useVelJobsModel';
import VelHeaderActions from '../features/vel/VelHeaderActions';

const data:JobPost[]=[
  {id:'visual-1',title:'Assistente administrativo',company:'Empresa Horizonte',location:'Nova Serrana, MG',workMode:'Presencial',salary:'R$ 2.200 a R$ 2.800',tags:['CLT','Tempo integral'],featured:true},
  {id:'visual-2',title:'Designer de produto',company:'Estúdio Forma',location:'Brasil',workMode:'Remoto',salary:'',tags:['Design','Tecnologia'],featured:false},
  {id:'visual-3',title:'Analista de atendimento',company:'Conecta',location:'Belo Horizonte, MG',workMode:'Híbrido',salary:'R$ 3.000 a R$ 3.600',tags:['CLT','Atendimento'],featured:false},
  {id:'visual-4',title:'Auxiliar de logística',company:'Movimento',location:'São Paulo, SP',workMode:'Presencial',salary:'',tags:['Logística','Tempo integral'],featured:false},
].map(job=>({...job,status:'published',publishedAt:'2026-10-19T12:00:00Z',createdAt:'2026-10-19T12:00:00Z',applyUrl:'https://example.com/vagas/'+job.id,description:'Esta é uma vaga de demonstração para avaliar a interface.\n\nSobre a oportunidade\nBuscamos uma pessoa que goste de trabalhar em equipe, organizar o dia a dia e construir boas relações.\n\nO que você vai fazer\nAcompanhar as rotinas da área, colaborar com o time e ajudar a melhorar os processos.\n\nO que esperamos\nOrganização, atenção aos detalhes e interesse em aprender.\n\nBenefícios\nVale-alimentação, apoio ao desenvolvimento e um ambiente de colaboração.'}));
const loaders={live:fetchVelJobs,ready:async()=>data,empty:async()=>[],error:async()=>{throw new Error('Erro de demonstração');}};
function Preview(){
  const [view,setView]=useState<VelView>('jobs'),[state,setState]=useState<keyof typeof loaders>('live');
  const loadJobs=state==='live'?undefined:loaders[state],model=useVelJobsModel({active:view==='jobs',loadJobs});
  return <>
    <style>{`.vel-jobs-preview-header{position:absolute;top:16px;left:24px;right:24px;z-index:8;display:flex;align-items:center;justify-content:center;pointer-events:none}.vel-jobs-preview-header>svg{position:absolute;left:0}.vel-jobs-preview-header>div{pointer-events:auto}@media(max-width:767px){.vel-jobs-preview-header{top:12px;left:0;right:0;padding-top:52px}.vel-jobs-preview-header>svg{left:50%;top:8px;transform:translateX(-50%)}.vel-jobs-content{padding-top:150px}}`}</style>
    <main className="vel-root" data-active-view={view} style={{position:'fixed',inset:0,background:'#eef0f4'}}>
      <header className="vel-jobs-preview-header"><VelLogo/><div><VelViewToggle view={view} onSelect={setView}/></div><div style={{position:'absolute',right:10,top:0}}><VelHeaderActions jobs={view==='jobs'} downloadAvailable onlySaved={model.onlySaved} onDownload={()=>setView('cv')} onSaved={()=>{model.setOnlySaved(value=>!value);model.changePage(1);}} onNew={()=>setView('cv')}/></div></header>
      {view!=='jobs'&&<p style={{padding:160,textAlign:'center'}}>Prévia da navegação · {view==='cv'?'Currículo':'Conversa'}</p>}
      <VelJobsView key={state} active={view==='jobs'} top={112} onResume={()=>setView('cv')} model={model} standaloneDock loadJobs={loadJobs}/>
      <div aria-hidden="true" style={{position:'absolute',top:0,left:0,right:0,height:86,pointerEvents:'none',zIndex:4}}><GradualBlur target="parent" position="top" height="86px" strength={2} divCount={5} curve="bezier" exponential/></div>
    </main>
    <label style={{position:'fixed',bottom:6,right:10,zIndex:10,fontFamily:'Poppins,sans-serif',fontSize:9,color:'#8a94a6'}}>Prévia local <select aria-label="Estado da prévia" value={state} onChange={event=>setState(event.target.value as keyof typeof loaders)} style={{fontSize:9,border:0,color:'#8a94a6',background:'#eef0f4'}}><option value="live">Vagas reais · Jooble</option><option value="ready">Demonstração</option><option value="empty">Vazio</option><option value="error">Erro</option></select></label>
  </>;
}
createRoot(document.getElementById('root')!).render(<Preview/>);
