import React,{useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import VelPanelSurface,{VelDockBlur} from '../features/vel/VelPanelSurface';
import {VelPanelChatBody,VelPanelBottomScrim} from '../features/vel/VelPanelKinematics';
import {useVelPanelDrag,velPanelGeometry} from '../features/vel/useVelPanelDrag';
import '../features/vel/vel.css';

export function mountPanelGestureAuditFixture(){
 function Panel({disabled}:{disabled:boolean}){
  const [open,setOpen]=useState(false),[commits,setCommits]=useState(0);
  const renders=useRef(0);renders.current++;
  const gesture=useVelPanelDrag({open,disabled,isolateMotion:true,prepare:()=>{},commit:next=>{setCommits(n=>n+1);setOpen(next);}});
  const geometry=velPanelGeometry(76,400,open,gesture.drag),motion={source:gesture.motion,collapsed:76,full:400,open};
  return <div data-fixture-open={open} data-fixture-commits={commits} data-fixture-renders={renders.current}>
   <VelPanelChatBody motion={motion} bottomSpace={60} style={{position:'absolute',top:30}}>Histórico preservado</VelPanelChatBody>
   <VelPanelBottomScrim motion={motion} collapsed={false} style={{position:'absolute',bottom:0,pointerEvents:'none'}}/>
   <div style={{position:'absolute',bottom:20,left:12,right:12}}>
    <VelDockBlur motion={motion} progress={geometry.progress} dragging={gesture.drag.on}/>
    <VelPanelSurface motion={motion} open={open} height={geometry.height} progress={geometry.progress} dragging={gesture.drag.on} barHeight={56} scrollable={false} handle={gesture} barGesture={gesture} footerSpace={86}
     handleLabel={open?'Recolher card':'Expandir card'} handleClick={gesture.onHandleClick}
     content={<div onPointerDown={gesture.onTitlePointerDown} onPointerMove={gesture.onDragMove} onPointerUp={gesture.onTitlePointerUp} onPointerCancel={gesture.onDragCancel}><div className="vel-sticky-title">Editar currículo</div><input aria-label="Nome" defaultValue="Ana Silva"/></div>}
     footer={<button type="button">Salvar</button>}
     bar={<textarea className="vel-message-input" rows={1} aria-label="Mensagem" style={{height:42,overflow:'hidden',resize:'none'}} defaultValue="Rascunho preservado"/>}/>
   </div>
  </div>;
 }
 function Fixture(){
  const [disabled,setDisabled]=useState(false),[mounted,setMounted]=useState(true);
  return <main style={{position:'fixed',inset:0,background:'#eef0f4'}}><button id="toggle-disabled" aria-pressed={disabled} onClick={()=>setDisabled(value=>!value)}>Bloquear gesto</button><button id="toggle-mounted" onClick={()=>setMounted(value=>!value)}>Montar card</button>{mounted&&<Panel disabled={disabled}/>}</main>;
 }
 createRoot(document.body.appendChild(document.createElement('div'))).render(<React.StrictMode><Fixture/></React.StrictMode>);
}
