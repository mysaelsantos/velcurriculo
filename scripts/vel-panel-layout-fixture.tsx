import React,{useLayoutEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import VelPanelSurface from '../features/vel/VelPanelSurface';
import {useVelPanelDrag,velPanelGeometry} from '../features/vel/useVelPanelDrag';
import '../features/vel/vel.css';

export function mountPanelLayoutFixture(){
 function Fixture(){
  const [size,setSize]=useState(120),[open,setOpen]=useState(true),[natural,setNatural]=useState(0);
  const content=useRef<HTMLDivElement>(null),body=useRef<HTMLDivElement>(null);
  const drag=useVelPanelDrag({open,prepare:()=>{},commit:setOpen,isolateMotion:true});
  const full=Math.min(innerHeight-80,natural+108),geometry=velPanelGeometry(76,Math.max(180,full),open,drag.drag);
  useLayoutEffect(()=>{const node=content.current;if(!node)return;const measure=()=>setNatural(node.offsetHeight);measure();const observer=new ResizeObserver(measure);observer.observe(node);return()=>observer.disconnect();},[]);
  return <main className="vel-root" style={{position:'fixed',inset:0,background:'#eef0f4'}}>
   <div style={{position:'absolute',top:20,left:20,right:20,display:'flex',gap:12}}>
    <button onClick={()=>setSize(340)}>Aumentar conteúdo</button><button onClick={()=>setSize(120)}>Diminuir conteúdo</button><button onClick={()=>setSize(1000)}>Conteúdo longo</button>
   </div>
   <div style={{position:'absolute',bottom:20,left:12,right:12,maxWidth:520,marginInline:'auto'}}>
    <VelPanelSurface motion={{source:drag.motion,collapsed:76,full:Math.max(180,full),open}} open={open} height={geometry.height} progress={geometry.progress} dragging={drag.drag.on} barHeight={56} scrollable={natural+108>full} bodyRef={body} handle={drag} barGesture={drag} footerSpace={86}
     content={<div ref={content} style={{display:'flex',flexDirection:'column',gap:12}}><h2 style={{margin:0,fontSize:17}}>Editar currículo</h2><p style={{margin:0}}>O conteúdo muda dentro do mesmo card.</p><div style={{height:size,flex:'none',background:'#f7f8fa',borderRadius:20}}>Campos do formulário</div><label>Último campo<input aria-label="Último campo" style={{display:'block',width:'100%',height:42,boxSizing:'border-box'}}/></label></div>}
     footer={<button type="button" onClick={()=>{document.body.dataset.actionClicked='true';}} style={{width:'100%',height:50,border:0,borderRadius:999,background:'#0056d6',color:'white'}}>Salvar alterações</button>}
     bar={<span>Peça um ajuste</span>}/>
   </div>
  </main>;
 }
 createRoot(document.body.appendChild(document.createElement('div'))).render(<React.StrictMode><Fixture/></React.StrictMode>);
}
