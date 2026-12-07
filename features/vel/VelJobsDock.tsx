import React,{useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {Check,ChevronDown,MapPin,Search,SlidersHorizontal,X} from 'lucide-react';
import {JOB_CATEGORIES,normalizeJobText} from '../../shared/jobCategories';
import {JOB_MODES,type JobMode} from './velJobs';
import {OptionList,StepTitle} from './VelSteps';
import VoiceInput from './VoiceInput';
import VelPanelSurface,{VelDockBlur,velPanelScrim,type VelPanelSurfaceProps} from './VelPanelSurface';
import {useVelPanelDrag,velPanelGeometry} from './useVelPanelDrag';
import type {JobPost} from '../../types';
import {useVelJobDetails,VelJobDetailContent,VelJobDetailActions} from './VelJobDetails';

export type JobFilters={location:string;mode:JobMode;category:string};
export type VelJobsDockProps={active:boolean;query:string;onQuery:(value:string)=>void;filters:JobFilters;onSearch:(filters:JobFilters)=>void;suggestedRole?:string;selectedJob:JobPost|null;availabilityConfirmed:boolean;saved:boolean;onSave:(job:JobPost)=>void};

function CategoryField({value,onChange,enabled}:{value:string;onChange:(value:string)=>void;enabled:boolean}){
  const id=useId(),box=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null);
  const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[active,setActive]=useState(0);
  const options=JOB_CATEGORIES.filter(item=>normalizeJobText(item).includes(normalizeJobText(query))).map(item=>({value:item,label:item}));
  const pick=(value:string)=>{onChange(value);setOpen(false);setQuery('');input.current?.focus();};
  useEffect(()=>{if(!enabled){setOpen(false);setQuery('');}},[enabled]);
  useEffect(()=>{
    const outside=(event:PointerEvent)=>{if(!box.current?.contains(event.target as Node))setOpen(false);};
    document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);
  },[]);
  return <div ref={box} className="vel-jobs-category-field" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node))setOpen(false);}}>
    <label htmlFor={id}>Área de atuação</label>
    <div className="vel-jobs-filter-input">
      <input ref={input} id={id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open?`${id}-list`:undefined} aria-activedescendant={open&&options[active]?`${id}-list-${active}`:undefined} value={open?query:value} placeholder={value} autoComplete="off" onClick={()=>{if(!open){setQuery('');setOpen(true);}}} onFocus={()=>{setQuery('');setActive(Math.max(0,JOB_CATEGORIES.indexOf(value as typeof JOB_CATEGORIES[number])));setOpen(true);}} onChange={event=>{setQuery(event.target.value);setActive(0);setOpen(true);}} onKeyDown={event=>{
        if(event.key==='Escape'&&open){event.preventDefault();event.stopPropagation();setOpen(false);}
        else if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();setOpen(true);setActive(index=>Math.max(0,Math.min(options.length-1,index+(event.key==='ArrowDown'?1:-1))));}
        else if(event.key==='Enter'&&open){event.preventDefault();if(options[active])pick(options[active].value);}
      }}/><ChevronDown size={17} aria-hidden="true"/>
    </div>
    {open&&<OptionList id={`${id}-list`} options={options} active={active} selected={value} onActive={setActive} onPick={pick} maxHeight={168} empty="Nenhuma área encontrada"/>}
  </div>;
}

/** Filters and job details are cards in the same resume/conversation dock. */
type SharedDockRefs={layer:React.RefObject<HTMLDivElement>;panel:React.RefObject<HTMLDivElement>;content:React.RefObject<HTMLDivElement>;body:React.RefObject<HTMLDivElement>;text:React.RefObject<HTMLTextAreaElement>;top:number};
export function useVelJobsDock({active,query,onQuery,filters,onSearch,suggestedRole,selectedJob,availabilityConfirmed,saved,onSave}:VelJobsDockProps,shared?:SharedDockRefs){
  const [open,setOpen]=useState(false),[card,setCard]=useState<'filters'|'job'>('filters'),[draft,setDraft]=useState(filters),[size,setSize]=useState({full:400,natural:380,cap:380});
  const ownLayer=useRef<HTMLDivElement>(null),ownPanel=useRef<HTMLDivElement>(null),ownContent=useRef<HTMLDivElement>(null),ownBody=useRef<HTMLDivElement>(null),ownText=useRef<HTMLTextAreaElement>(null),filterButton=useRef<HTMLButtonElement>(null),wasOpen=useRef(false);
  const layer=shared?.layer??ownLayer,panel=shared?.panel??ownPanel,content=shared?.content??ownContent,body=shared?.body??ownBody,text=shared?.text??ownText;
  const id=useId(),formId=`${id}-filters`,count=Number(!!filters.location)+Number(filters.mode!=='Todas')+Number(filters.category!=='Todas as áreas');
  const {detail,retry}=useVelJobDetails(selectedJob,availabilityConfirmed),showJob=card==='job'&&!!detail;
  const prepare=()=>{if(!showJob)setDraft(filters);body.current?.scrollTo({top:0});};
  const gesture=useVelPanelDrag({open,disabled:!active,prepare,commit:setOpen,isolateMotion:true});
  const {height,progress}=velPanelGeometry(76,size.full,open,gesture.drag);
  const close=()=>{gesture.onDragCancel();setOpen(false);};
  const expand=()=>{setCard('filters');setDraft(filters);body.current?.scrollTo({top:0});text.current?.blur();setOpen(true);};
  useLayoutEffect(()=>{
    if(selectedJob){setCard('job');setOpen(true);body.current?.scrollTo({top:0});text.current?.blur();}
    else setCard('filters');
  },[selectedJob]);
  useEffect(()=>{if(!active){setOpen(false);gesture.onDragCancel();}},[active]);
  useEffect(()=>{
    if(open)panel.current?.querySelector<HTMLButtonElement>(showJob?'[data-close-job]':'[data-close-filters]')?.focus({preventScroll:true});
    else if(wasOpen.current&&active)filterButton.current?.focus({preventScroll:true});
    wasOpen.current=open;
  },[open,active,showJob,selectedJob]);
  useLayoutEffect(()=>{
    const host=layer.current,modal=content.current;if(!host||!modal)return;
    const measure=()=>{
      const top=shared?.top??(parseFloat(getComputedStyle(host).getPropertyValue('--vel-jobs-top'))||140);
      const cap=Math.max(240,host.clientHeight-top-14),natural=modal.offsetHeight+(shared?108:0);
      const full=20+Math.min(natural,cap);
      setSize(previous=>previous.full===full&&previous.natural===natural&&previous.cap===cap?previous:{full,natural,cap});
    };
    measure();const observer=new ResizeObserver(measure);observer.observe(host);observer.observe(modal);
    return()=>observer.disconnect();
  },[shared?.top]);
  const submit=()=>{onSearch(filters);text.current?.blur();};
  const surface:Omit<VelPanelSurfaceProps,'bar'>={motion:{source:gesture.motion,collapsed:76,full:size.full,open},open,height,progress,dragging:gesture.drag.on,barHeight:56,scrollable:size.natural>size.cap,footerVisible:true,barHidden:false,
    panelRef:panel,bodyRef:body,...(!shared?{contentRef:content}:{}),handle:gesture,barGesture:gesture,handleLabel:showJob?(open?'Recolher vaga':'Expandir vaga'):(open?'Recolher filtros':'Expandir filtros'),handleClick:gesture.onHandleClick,footerSpace:86,
    panelProps:{id,className:'vel-jobs-composer',role:open?(showJob?'region':'dialog'):undefined,'aria-label':open?(showJob?detail!.job.title:'Filtros de vagas'):undefined,'aria-modal':open&&!showJob?false:undefined,onKeyDown:event=>{if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();close();}}},
    contentProps:{className:showJob?'vel-jobs-detail-card':'vel-jobs-filter-card'},footerProps:{className:showJob?'vel-jobs-filter-footer vel-jobs-detail-footer':'vel-jobs-filter-footer'},barProps:{className:'vel-jobs-search-bar'},
    content:showJob?<div className="vel-job-details" onPointerDown={gesture.onTitlePointerDown} onPointerMove={gesture.onDragMove} onPointerUp={gesture.onTitlePointerUp} onPointerCancel={gesture.onDragCancel}>
          <VelJobDetailContent detail={detail!} onRetry={retry} onClose={close}/>
        </div>:<form id={formId} className="vel-jobs-filter-fields" onPointerDown={gesture.onTitlePointerDown} onPointerMove={gesture.onDragMove} onPointerUp={gesture.onTitlePointerUp} onPointerCancel={gesture.onDragCancel} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();close();}}} onSubmit={event=>{event.preventDefault();onSearch({...draft,location:draft.location.trim()});close();}}>
          <button data-close-filters type="button" className="vel-job-save vel-hover-gray vel-jobs-filter-close" aria-label="Recolher filtros" onClick={close}><X size={18}/></button>
          <StepTitle title="Filtrar vagas" meta={{sub:'Encontre o que combina com você',subColor:'#8a94a6'}}/>
          <label className="vel-jobs-filter-field"><span>Onde você quer trabalhar?</span><span className="vel-jobs-filter-input"><MapPin size={18}/><input className="vel-input" aria-label="Cidade ou estado" value={draft.location} placeholder="Cidade ou estado" onChange={event=>setDraft(value=>({...value,location:event.target.value}))}/></span></label>
          <fieldset className="vel-jobs-mode-field"><legend>Modalidade de trabalho</legend><div>{JOB_MODES.map(item=><button key={item} type="button" aria-pressed={draft.mode===item} onClick={()=>setDraft(value=>({...value,mode:item}))}>{draft.mode===item&&<Check size={14}/>} {item}</button>)}</div></fieldset>
          <CategoryField value={draft.category} enabled={open} onChange={category=>setDraft(value=>({...value,category}))}/>
        </form>,
    footer:<>
          <div aria-hidden="true" style={{position:'absolute',left:0,right:0,top:-28,bottom:0,zIndex:-1,pointerEvents:'none',...velPanelScrim('255,255,255','bottom')}}/>
          {showJob?<VelJobDetailActions detail={detail!} saved={saved} onSave={onSave}/>:<>
            <button type="button" className="vel-job-secondary vel-hover-soft" onClick={()=>setDraft({location:'',mode:'Todas',category:'Todas as áreas'})}>Limpar</button>
            <button type="submit" form={formId} className="vel-job-primary vel-hover-primary vel-press-sm">Mostrar vagas<Search size={17}/></button>
          </>}
        </>,
  };
  const bar=<form className="vel-jobs-search-form" aria-label="Buscar vagas" onSubmit={event=>{event.preventDefault();submit();}}>
          <button ref={filterButton} type="button" className="vel-jobs-filter-toggle vel-hover-gray" aria-label={count?`Filtros de vagas, ${count} ativos`:'Filtros de vagas'} aria-expanded={open} aria-controls={id} onClick={expand}><SlidersHorizontal size={20}/>{count>0&&<span>{count}</span>}</button>
          <textarea ref={text} className="vel-message-input" rows={1} wrap="off" aria-label="Cargo ou empresa" enterKeyHint="search" value={query} onChange={event=>onQuery(event.target.value.replace(/\n/g,' '))} placeholder="Buscar vagas" title={suggestedRole?`Experimente buscar por ${suggestedRole}`:undefined} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();submit();}}}/>
          <span className="vel-jobs-voice-slot">{active&&!open&&<VoiceInput value={query} onChange={onQuery} textareaRef={text} label="Ditar busca de vagas"/>}</span>
          <button type="submit" className="vel-jobs-search-submit vel-hover-gray" aria-label="Buscar vagas"><Search size={20}/></button>
        </form>;
  return {surface,bar,layer,open,showJob,close,expand,submit,count,id,filterButton,gesture};
}
/** Standalone preview adapter; the application supplies these slots to its persistent dock. */
export default function VelJobsDock(props:VelJobsDockProps){
 const dock=useVelJobsDock(props);
 return <div ref={dock.layer} className="vel-jobs-dock-layer" data-view-swipe-ignore data-open={dock.open}>
  {dock.open&&!dock.showJob&&<button type="button" className="vel-jobs-filter-backdrop" tabIndex={-1} aria-label="Fechar filtros" onClick={dock.close}/>}
  <div className="vel-jobs-dock">
   <VelDockBlur motion={dock.surface.motion} progress={dock.surface.progress} dragging={dock.surface.dragging} bandClass="vel-jobs-dock-blur" fillClass="vel-jobs-dock-blur-fill"/>
   <VelPanelSurface {...dock.surface} bar={dock.bar}/>
  </div>
 </div>;
}
