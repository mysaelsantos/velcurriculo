import React,{useEffect,useRef,useState} from 'react';
import './velWorkspace.css';
import {FileText,FileImage,FileJson,Download,Loader2,Link,Activity,QrCode,Mic} from 'lucide-react';
import {OptionCard,StepTitle} from './VelSteps';
import type {ResumeData} from '../../types';
import {exportWorkspace,saveWorkspaceFiles,shareWorkspaceResume,workspaceSessionExpired,type WorkspaceEntry} from '../../services/workspaceTools';
import VelIntentDiagnostics from './VelIntentDiagnostics';
import VoiceTestPanel from './VoiceTestPanel';
import {enableWorkspaceIntentTest} from '../../services/velIntentTelemetry';

const formats=[{key:'pdf',label:'PDF',detail:'Pronto para enviar',Icon:FileText},{key:'docx',label:'Word',detail:'Arquivo editável',Icon:FileText},{key:'png',label:'PNG',detail:'Imagem das páginas',Icon:FileImage},{key:'json',label:'Copiar JSON',detail:'Dados do currículo',Icon:FileJson}] as const;
export default function VelWorkspaceCard({access,resume,onClose,onStartPixMock}:{access:WorkspaceEntry;resume:ResumeData;onClose:()=>void;onStartPixMock?:()=>void}){
 const card=useRef<HTMLElement>(null),controller=useRef<AbortController|null>(null),fallback=useRef<HTMLTextAreaElement>(null);
 const [expired,setExpired]=useState(access.expiresAt<=Date.now());
 const [tool,setTool]=useState<'tools'|'intent'|'voice'>('tools');
 const [busy,setBusy]=useState<string|null>(null),[feedback,setFeedback]=useState(''),[failure,setFailure]=useState(false),[jsonFallback,setJsonFallback]=useState(''),[linkFallback,setLinkFallback]=useState('');
 const linkInput=useRef<HTMLInputElement>(null);
 const close=useRef(onClose);close.current=onClose;
 useEffect(()=>{
  const expire=()=>{setExpired(true);setFailure(true);setFeedback('Esse acesso venceu. Feche o card e envie o código novamente.');};
  const remaining=access.expiresAt-Date.now();
  if(remaining<=0){expire();return;}
  setExpired(false);const timer=window.setTimeout(expire,remaining);
  return()=>clearTimeout(timer);
 },[access.expiresAt]);
 useEffect(()=>{
  const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
  card.current?.querySelector<HTMLElement>('input,button')?.focus({preventScroll:true});
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();close.current();}};
  window.addEventListener('keydown',escape);
  return()=>{controller.current?.abort();window.removeEventListener('keydown',escape);if(previous?.isConnected)previous.focus({preventScroll:true});};
 },[]);
 const run=async(kind:string,operation:(signal:AbortSignal)=>Promise<void>)=>{
  if(controller.current)return;const active=new AbortController();controller.current=active;setBusy(kind);setFeedback('');setJsonFallback('');setLinkFallback('');setFailure(false);
  try{await operation(active.signal);}catch(error){if(!active.signal.aborted){setFailure(true);if(workspaceSessionExpired(error)){setExpired(true);setFeedback('Esse acesso venceu. Feche o card e envie o código novamente.');}else setFeedback(error instanceof Error?error.message:'Não foi possível concluir.');}}
  finally{if(!active.signal.aborted){controller.current=null;setBusy(null);}}
 };
 const download=(format:typeof formats[number]['key'])=>run(format,async signal=>{
  const result=await exportWorkspace(resume,format,signal);signal.throwIfAborted();
  if(format==='json'){
   if(typeof result.json!=='string')throw new Error('JSON indisponível.');
   try{await navigator.clipboard.writeText(result.json);if(!signal.aborted)setFeedback('JSON copiado.');}
   catch{if(!signal.aborted){setJsonFallback(result.json);setFeedback('Selecione o JSON abaixo para copiar.');}}
  }else{await saveWorkspaceFiles(result.files!,signal);if(!signal.aborted)setFeedback('Download iniciado.');}
 });
 const copyLink=()=>run('link',async signal=>{
  const result=await shareWorkspaceResume(resume,signal);signal.throwIfAborted();
  const deadline=new Date(result.expiresAt).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
  try{await navigator.clipboard.writeText(result.url);if(!signal.aborted)setFeedback('Link copiado. Válido até '+deadline+'.');}
  catch{if(!signal.aborted){setLinkFallback(result.url);setFeedback('Selecione o link abaixo para copiar. Válido até '+deadline+'.');}}
 });
 return <section ref={card} className="vel-workspace-card" aria-label="Modo desenvolvedor">
  <StepTitle title="Modo desenvolvedor" meta={{sub:'Arquivos, links e testes no seu aparelho',subColor:'#8a94a6'}}/>
  {tool==='tools'&&<>
  <div className="vel-workspace-options">{formats.map(({key,label,detail,Icon})=><OptionCard key={key} disabled={!!busy||expired} onClick={()=>void download(key)} icon={busy===key?<Loader2 size={22} color="#0056d6" className="vel-workspace-spinner"/>:<Icon size={22} color="#0056d6"/>} title={label} subtitle={detail} right={key!=='json'?<Download size={16} color="#8a94a6"/>:undefined}/>)}</div>
  <OptionCard disabled={!!busy||expired} title="Copiar link" subtitle="Enviar ao cliente para revisar e editar" icon={busy==='link'?<Loader2 size={22} color="#0056d6" className="vel-workspace-spinner"/>:<Link size={22} color="#0056d6"/>} onClick={()=>void copyLink()}/>
  <OptionCard disabled={!!busy||expired} title="Teste de interpretação" subtitle="Medir download, respostas e acertos" icon={<Activity size={22} color="#0056d6"/>} onClick={()=>{enableWorkspaceIntentTest(access.expiresAt);setTool('intent');}}/>
  <OptionCard disabled={!!busy||expired} title="Teste de voz" subtitle="Comparar Tiny FP16 e Groq, medir tempos" icon={<Mic size={22} color="#0056d6"/>} onClick={()=>setTool('voice')}/>
  {onStartPixMock&&<OptionCard disabled={!!busy||expired} title="Simular Pix" subtitle="Gerar, expirar, pagar e testar o download" icon={<QrCode size={22} color="#0056d6"/>} onClick={onStartPixMock}/>}
  </>}
  {tool!=='tools'&&<button type="button" className="vel-workspace-back" onClick={()=>setTool('tools')}>Voltar às ferramentas</button>}
  {tool==='intent'&&<VelIntentDiagnostics embedded disabled={expired} onContinue={onClose}/>}
  {tool==='voice'&&<VoiceTestPanel disabled={expired} onContinue={onClose}/>}
  {feedback&&<div role={failure?'alert':'status'} className="vel-workspace-feedback" data-error={failure}>{feedback}</div>}
  {jsonFallback&&<div className="vel-workspace-json"><textarea ref={fallback} aria-label="JSON do currículo" readOnly value={jsonFallback}/><button type="button" onClick={()=>{fallback.current?.focus();fallback.current?.select();}}>Selecionar JSON</button></div>}
  {linkFallback&&<div className="vel-workspace-link"><input ref={linkInput} aria-label="Link para o cliente" readOnly value={linkFallback}/><button type="button" onClick={()=>{linkInput.current?.focus();linkInput.current?.select();}}>Selecionar link</button></div>}
 </section>;
}
