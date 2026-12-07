import React, {useEffect,useId,useRef,useState,type CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {Download,MoreHorizontal,Pencil,Trash2} from 'lucide-react';

/** Shared surface used by the Vel option lists and anchored action menus. */
export const VEL_DROPDOWN_SURFACE:CSSProperties={background:'#fff',borderRadius:22,padding:4,boxShadow:'0 0 0 1px #eceff3, 0 10px 24px rgba(15,23,41,.08)',animation:'vin .18s ease both'};
export type ResumeMenuAction='download'|'edit'|'delete';
const actions=[{value:'download',label:'Baixar',Icon:Download},{value:'edit',label:'Editar',Icon:Pencil},{value:'delete',label:'Excluir',Icon:Trash2}] as const;

export default function VelResumeActions({name,enabled,onAction}:{name:string;enabled:boolean;onAction:(action:ResumeMenuAction)=>void}){
  const id=useId(),trigger=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null);
  const [position,setPosition]=useState<{top:number;left:number}|null>(null);
  const isOpen=!!position;
  const initialFocus=useRef(0);
  const close=(focus=false)=>{setPosition(null);if(focus)trigger.current?.focus();};
  const show=(index=0)=>{
    const rect=trigger.current?.getBoundingClientRect();if(!rect||!enabled)return;
    initialFocus.current=index;
    setPosition({left:Math.max(8,Math.min(rect.right-192,innerWidth-200)),top:rect.bottom+146<=innerHeight?rect.bottom+6:Math.max(8,rect.top-146)});
  };
  useEffect(()=>{if(!enabled)setPosition(null);},[enabled]);
  useEffect(()=>{
    if(!isOpen)return;
    menu.current?.querySelectorAll<HTMLButtonElement>('button')[initialFocus.current]?.focus();
    const outside=(event:PointerEvent)=>{if(!menu.current?.contains(event.target as Node)&&!trigger.current?.contains(event.target as Node))close();};
    const align=()=>{
      const rect=trigger.current?.getBoundingClientRect(),clip=trigger.current?.closest('.vel-resume-row')?.parentElement?.getBoundingClientRect();
      if(!rect||rect.bottom<0||rect.top>innerHeight||(clip&&(rect.bottom<clip.top||rect.top>clip.bottom))){close();return;}
      setPosition(current=>current?{left:Math.max(8,Math.min(rect.right-192,innerWidth-200)),top:rect.bottom+146<=innerHeight?rect.bottom+6:Math.max(8,rect.top-146)}:null);
    };
    document.addEventListener('pointerdown',outside);document.addEventListener('scroll',align,true);window.addEventListener('resize',align);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('scroll',align,true);window.removeEventListener('resize',align);};
  },[isOpen]);
  return <>
    <button ref={trigger} type="button" aria-label={`Opções do currículo de ${name}`} aria-haspopup="menu" aria-expanded={!!position} aria-controls={position?id:undefined} className="vel-resume-more vel-hover-gray" onClick={()=>position?close():show()} onKeyDown={event=>{if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();show(event.key==='ArrowUp'?2:0);}}}>
      <MoreHorizontal size={19} strokeWidth={1.8} aria-hidden="true" />
    </button>
    {position&&enabled&&createPortal(<div ref={menu} id={id} role="menu" aria-label={`Ações do currículo de ${name}`} className="vel-root vel-resume-actions-menu" style={{...VEL_DROPDOWN_SURFACE,position:'fixed',...position,width:192,zIndex:40,boxSizing:'border-box'}} onKeyDown={event=>{
      const buttons=Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button')||[]),current=buttons.indexOf(document.activeElement as HTMLButtonElement);
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true);}
      else if(event.key==='Tab')close(true);
      else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:(current+(event.key==='ArrowDown'?1:buttons.length-1))%buttons.length]?.focus();}
    }}>{actions.map(({value,label,Icon})=><button key={value} type="button" role="menuitem" className="vel-resume-action" data-destructive={value==='delete'} onClick={()=>{close();onAction(value);}}><Icon size={17} strokeWidth={1.8} aria-hidden="true"/><span>{label}</span></button>)}</div>,document.body)}
  </>;
}
