import React,{useEffect,useState} from 'react';
import {Activity,Cpu,Download,Loader2,Sparkles} from 'lucide-react';
import {OptionCard,Toggle} from './VelSteps';
import './velIntentDiagnostics.css';
import {getProcessingMetrics} from '../../services/processingMetrics';
import {getIntentEngineStatus,prepareIntentEngine} from '../../services/velIntentEngine';
import {getAiSessionState,setAiSessionEnabled} from '../../services/velAiSession';
import {clearIntentTrials,exportIntentMeasurements,getIntentMeasurements,intentTestEnabled,intentTestFromUrl,intentUsage,intentTaskSummary,rateIntentTrial,saveIntentExample,exportIntentExamples,getIntentExamples,type IntentExample} from '../../services/velIntentTelemetry';
const ms=(value:number|undefined)=>value===undefined?'—':value<1000?`${Math.round(value)} ms`:`${(value/1000).toFixed(2)} s`;
const labels:Record<string,string>={name:'Nome',age:'Idade',jobTitle:'Cargo',phone:'Telefone',whatsappPhone:'WhatsApp',linkedin:'LinkedIn',email:'E-mail',address:'Endereço',cnh:'CNH',maritalStatus:'Estado civil',summary:'Resumo',experiences:'Experiência',education:'Formação',courses:'Cursos',languages:'Idiomas',skills:'Habilidades',style:'Visual',photo:'Foto',qr:'QR'};
Object.assign(labels,{'experiences.jobTitle':'Cargo da experiência','experiences.company':'Empresa','experiences.location':'Local de trabalho','experiences.startDate':'Início da experiência','experiences.endDate':'Fim da experiência','experiences.description':'Descrição da experiência','education.degree':'Grau de formação','education.institution':'Instituição de ensino','education.startDate':'Início da formação','education.endDate':'Conclusão da formação','courses.name':'Nome do curso','courses.institution':'Instituição do curso','courses.completionDate':'Conclusão do curso','languages.language':'Nome do idioma','languages.proficiency':'Nível do idioma','style.template':'Modelo do currículo','style.color':'Cor do currículo','style.showQRCode':'QR do WhatsApp','style.showLinkedinQr':'QR do LinkedIn','qr.platform':'Plataforma do QR','qr.url':'Link do QR'});
const taskLabels:Record<string,string>={completed:'Tarefa concluída',partial:'Concluída parcialmente',needs_information:'Preciso de mais informação',unrecognized:'Pedido não compreendido',rejected:'Edição rejeitada',cancelled:'Pedido cancelado',failed:'Falha ao responder',conversation:'Conversa'};
function UsageBar({name,percent,count,total,local}:{name:string;percent:number;count:number;total:number;local?:boolean}){
 return <div className="vel-intent-usage-row" data-path={local?'local':'ai'}>
  <div className="vel-intent-usage-title"><span>{local?<Cpu size={16}/>:<Sparkles size={16}/>} {name}</span><strong>{percent}%</strong></div>
  <progress aria-label={local?'Uso do motor local':'Uso de IA'} aria-valuetext={`${count} de ${total} pedidos`} value={percent} max={100}/>
  <small>{total?`${count} de ${total} pedidos`:'Nenhum pedido ainda'}</small>
 </div>;
}
export default function VelIntentDiagnostics({embedded=false,disabled=false,onContinue}:{embedded?:boolean;disabled?:boolean;onContinue?:()=>void}={}){
 const [open,setOpen]=useState(()=>!intentTestFromUrl()),[measurements,setMeasurements]=useState(getIntentMeasurements),[engine,setEngine]=useState(getIntentEngineStatus),[ai,setAi]=useState(getAiSessionState),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [review,setReview]=useState<number|null>(null),[phrase,setPhrase]=useState(''),[expected,setExpected]=useState(''),[category,setCategory]=useState<IntentExample['category']>('other'),[saved,setSaved]=useState(false);
 useEffect(()=>{if(disabled||!measurements.trials.some(t=>t.id===review)){setReview(null);setPhrase('');setExpected('');setSaved(false);}},[disabled,measurements.trials,review]);
 useEffect(()=>{const update=()=>{setMeasurements(getIntentMeasurements());setEngine(getIntentEngineStatus());setAi(getAiSessionState());};const events=['vel:intent-measurements','vel:intent-status','vel:ai-session','vel:processing-metrics'];events.forEach(event=>window.addEventListener(event,update));return()=>events.forEach(event=>window.removeEventListener(event,update));},[]);
 if(!intentTestEnabled())return null;
 const load=measurements.loading,latest=measurements.trials.at(-1),rated=measurements.trials.filter(t=>t.rating),correct=rated.filter(t=>t.rating==='correct').length,usage=intentUsage(measurements.trials);
 const preparing=busy||load.state==='loading';
 const tasks=intentTaskSummary(measurements.trials);
 const processing=getProcessingMetrics().slice(-3).reverse();
 const prepareTitle=preparing?'Carregando…':engine.state==='ready'?'Verificar modelo carregado':'Preparar modelo';
 const prepare=async()=>{setBusy(true);setError('');try{await prepareIntentEngine();}catch(e){setError(e instanceof Error?e.message:'Falha no carregamento.');}finally{setBusy(false);}};
 const downloadJson=(value:unknown,name:string)=>{const blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const download=()=>downloadJson({...exportIntentMeasurements(),aiAllowed:ai.enabled},'vel-teste-interpretacao.json');
 const path=latest?.providerBlocked?'IA bloqueada':latest?.source==='semantic'?'Motor local · Modelo no aparelho':latest?.source==='provider'?'IA · DeepSeek':latest?.source==='mixed'?'IA + motor local':latest?.source==='pending'?'Interpretando…':'Motor local · Regras';
 return <aside data-intent-diagnostics className={`vel-intent-diagnostics ${embedded?'vel-intent-embedded':'vel-intent-floating'}`}>
  {!embedded&&<button type="button" className="vel-intent-trigger vel-press-sm" aria-expanded={open} onClick={()=>setOpen(!open)}><Activity size={16}/>{open?'Teste de interpretação · Fechar':'Teste de interpretação'}</button>}
  {(open||embedded)&&<section aria-label="Medições de interpretação" className="vel-intent-panel">
   <header><span className="vel-intent-icon"><Activity size={22}/></span><div><strong>Teste de interpretação</strong><p>Veja quem atendeu seus pedidos.</p></div></header>
   <div className="vel-intent-usage">
    <UsageBar name="IA externa" percent={usage.aiPercent} count={usage.ai} total={usage.total}/>
    <UsageBar name="Motor local" percent={usage.localPercent} count={usage.local} total={usage.total} local/>
    <p>Barras mostram uso no chat, não chance de acerto. Pedidos mistos contam nas duas.</p>
   </div>
   <div data-intent-task-summary className="vel-intent-tasks"><strong>Resultado das tarefas</strong><dl>{[['Concluídas',tasks.completed],['Aguardando informação',tasks.needsInformation],['Não compreendidas',tasks.unrecognized],['Edições marcadas como erradas',tasks.incorrectEdits],['Rejeitadas',tasks.rejected],['Concluídas parcialmente',tasks.partial]].map(([label,count])=><div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl><p>Uma pergunta e sua resposta contam como uma tarefa. Acertos são avaliados por você. O painel guarda os últimos 100 pedidos.</p></div>
   <Toggle label="IA externa nesta sessão" sub={ai.enabled?'Permitir conversa e geração de textos':'Bloqueada · motor local continua ativo'} on={ai.enabled} disabled={disabled} onChange={setAiSessionEnabled}/>
   {ai.inFlight>0&&<p className="vel-intent-live"><Loader2 size={14} className="vel-intent-spinner"/>Aguardando IA…</p>}
   <OptionCard ariaLabel={prepareTitle} title={prepareTitle} subtitle={engine.state==='ready'?'Disponível neste aparelho':'Carregar o modelo no seu aparelho'} icon={preparing?<Loader2 size={22} className="vel-intent-spinner"/>:<Cpu size={22}/>} onClick={()=>void prepare()} disabled={preparing||disabled}/>
   <p role="status" className="vel-intent-model-status">{load.state==='ready'?<><strong>Modelo pronto</strong>{` · preparado${load.trigger==='automatic'?' automaticamente':''} em ${ms(load.readyMs)}${load.cached?' · cache':''}`}</>:load.state==='loading'?`Preparando${load.trigger==='automatic'?' automaticamente em segundo plano':''}${load.totalBytes?` · ${Math.floor(load.loadedBytes/load.totalBytes*100)}%`:''}`:load.state==='error'?'Carregamento falhou; tente novamente.':'As regras locais já funcionam. O modelo será preparado em segundo plano; com economia de dados, prepare quando precisar.'}</p>
   {(error||engine.error)&&<p role="alert" className="vel-intent-error">{error||engine.error}</p>}
   {latest&&<div data-intent-trial className="vel-intent-latest">
    <div className="vel-intent-latest-title"><strong>Pedido {latest.id}</strong><span className="vel-intent-path" data-source={latest.providerBlocked?'blocked':latest.source}>{path}</span></div>
    <p>{latest.targets.map(t=>labels[t]||t).join(', ')||'Sem campo identificado'} · {latest.cancelled?'Pedido cancelado':taskLabels[latest.taskStatus||'']||(latest.outcome==='pending'?'Aguardando esclarecimento':latest.changed?'Currículo alterado':'Sem alteração')}</p>
    {!!latest.undoConflicts?.length&&<p role="status">{latest.undoConflicts.join(' ')}</p>}
    <strong className="vel-intent-response">{latest.visibleMs!==undefined?`Resposta em ${ms(latest.visibleMs)}`:latest.processingMs!==undefined?'Aguardando a resposta aparecer':'Processando pedido…'}</strong>
    <div className="vel-intent-actions"><button disabled={disabled||latest.processingMs===undefined||latest.cancelled} aria-pressed={latest.rating==='correct'} onClick={()=>rateIntentTrial(latest.id,'correct')}>Acertou</button><button disabled={disabled||latest.processingMs===undefined||latest.cancelled} aria-pressed={latest.rating==='incorrect'} onClick={()=>{rateIntentTrial(latest.id,'incorrect');setReview(latest.id);setSaved(false);}}>Errou</button></div>
   </div>}
   {review!==null&&<fieldset className="vel-intent-feedback"><legend>Revisar exemplo (opcional)</legend><p>Você escolhe o texto que deseja guardar nesta aba.</p><label>Frase testada<textarea maxLength={4000} value={phrase} onChange={e=>setPhrase(e.target.value)}/></label><label>O que deveria acontecer?<textarea maxLength={500} value={expected} onChange={e=>setExpected(e.target.value)}/></label><label>Tipo de erro<select value={category} onChange={e=>setCategory(e.target.value as IntentExample['category'])}><option value="field">Campo</option><option value="value">Valor</option><option value="target">Item escolhido</option><option value="negation">Negação ou condição</option><option value="undo">Desfazer</option><option value="other">Outro</option></select></label><div className="vel-intent-actions"><button disabled={disabled||!phrase.trim()||!expected.trim()} onClick={()=>{setSaved(saveIntentExample({trial:review,phrase,expected,category}));}}>Guardar exemplo revisado</button><button onClick={()=>{setReview(null);setPhrase('');setExpected('');}}>Fechar</button></div>{saved&&<p role="status">Exemplo guardado nesta aba.</p>}</fieldset>}
   <p className="vel-intent-ratings">{rated.length?`${correct} acertos em ${rated.length} pedidos avaliados (${Math.round(correct/rated.length*100)}%).`:'Confira o currículo e marque Acertou ou Errou após cada pedido.'}{rated.length?' A avaliação é manual.':''}</p>
   <details className="vel-intent-details"><summary>Ver tempos e detalhes</summary>
    <dl><dt>Preparação</dt><dd>{load.trigger==='automatic'?'Automática':load.trigger==='manual'?'Pelo botão':load.trigger==='request'?'Pelo pedido':'—'}</dd><dt>Início após abrir a página</dt><dd>{ms(load.startAfterPageMs)}</dd><dt>Até solicitar o arquivo</dt><dd>{load.cached?'Cache':ms(load.firstRequestMs)}</dd><dt>Até receber dados</dt><dd>{load.cached?'Cache':ms(load.firstByteMs)}</dd><dt>Transferência do modelo</dt><dd>{load.cached?'Cache':ms(load.downloadMs)}</dd><dt>Até ficar pronto</dt><dd>{ms(load.readyMs)}</dd>
     {latest&&<><dt>Interpretação</dt><dd>{ms(latest.interpretationMs)}</dd><dt>Execução do modelo</dt><dd>{ms(latest.inferenceMs)}</dd><dt>Processamento total</dt><dd>{ms(latest.processingMs)}</dd><dt>Resposta na conversa</dt><dd>{ms(latest.visibleMs)}</dd><dt>Chamadas de IA</dt><dd>{latest.providerCalls||0}</dd></>}
     {latest&&<><dt>Catálogo / consulta</dt><dd>{latest.catalogVersion||'—'} / v{latest.queryVersion||'—'}</dd></>}
    </dl><p>Transferência mede apenas o ONNX. Preparação total inclui tokenizer, runtime WASM e inicialização. Cache indica leitura sem novo pedido de rede do modelo. Para medir sem cache, use uma janela anônima nova.</p>
   </details>
   <details className="vel-intent-details" data-processing-diagnostics><summary>Voz e arquivos</summary>
    {!processing.length&&<p>Faça uma transcrição ou importe um arquivo para medir.</p>}
    {processing.map(item=><div key={item.id}><strong>{item.task==='voice'?'Voz':item.kind==='pdf'?'PDF':item.kind==='docx'?'Word':'Imagem'} · {item.outcome==='ok'?'Concluído':item.outcome==='aborted'?'Cancelado':'Falhou'}</strong><dl><dt>Tempo total</dt><dd>{ms(item.totalMs)}</dd><dt>Preparação no aparelho</dt><dd>{ms(item.phases.prepare)}</dd><dt>Até resposta do servidor</dt><dd>{ms(item.phases.request)}</dd>{item.phases.server_ocr!==undefined&&<><dt>OCR no servidor</dt><dd>{ms(item.phases.server_ocr)}</dd></>}{item.phases.server_extract!==undefined&&<><dt>Extração dos dados</dt><dd>{ms(item.phases.server_extract)}</dd></>}{item.phases.server_provider!==undefined&&<><dt>Transcrição no servidor</dt><dd>{ms(item.phases.server_provider)}</dd></>}<dt>Tentativas de envio</dt><dd>{item.attempts}</dd></dl></div>)}
    <p>Tempos do servidor fazem parte da espera pela resposta; não devem ser somados a ela. Voz mede a frase encerrada, sem incluir o tempo falando ou a pausa. As últimas 50 medições ficam somente nesta aba e entram na exportação.</p>
   </details>
   <div className="vel-intent-actions"><button disabled={disabled} onClick={download}><Download size={14}/>Exportar medições</button><button disabled={disabled||ai.inFlight>0} onClick={clearIntentTrials}>Limpar teste</button></div>
   <button disabled={disabled||!getIntentExamples().length} onClick={()=>downloadJson(exportIntentExamples(),'vel-exemplos-revisados.json')}>Exportar exemplos revisados</button>
   {embedded&&<button type="button" className="vel-intent-primary" onClick={onContinue}>Ir para a conversa</button>}
   <p className="vel-intent-note">Dados ficam nesta aba. O relatório não inclui mensagens nem dados do currículo.</p>
  </section>}
 </aside>;
}
