import assert from 'node:assert/strict';
import { isSinglePageLayoutRequest } from '../shared/velLayoutRequest';
import { resolveVelChatIntent } from '../shared/velChatIntents';
import { resolveSinglePageRequestPlan } from '../shared/velLayoutPlan';
import { adjustResumeToSinglePage } from '../services/resumePageAdjustment';
import { buildCanvasDocument } from '../services/canvaDocument';
import { hasSameCanvasContent, isSafeSinglePageCanvas } from '../services/canvaFitToPage';
import { ResumeJournal } from '../packages/intent-engine/src/journal';
import { PERFIS } from './resume-showcase-profiles';

const accepted=[
 'Deixar o currículo em uma página só.', 'Deixe meu currículo em uma única página',
 'Quero que meu currículo caiba em uma página', 'Quero que você deixe meu currículo em uma página',
 'Pode deixar em 1 página?', 'Faça caber tudo em uma folha', 'Faça meu currículo caber em uma página',
 'Ajuste para uma página', 'Ajuste meu currículo para caber em uma página',
 'Reduza o currículo para uma página', 'Compacte para caber em uma página',
 'Meu currículo precisa caber em uma página', 'Tem como deixar meu currículo em uma página?',
 'Por favor, deixar o currículo em uma página só, sem apagar nada.', 'Quero meu currículo em uma página',
 'Gostaria de deixar meu currículo numa página só, por favor.',
 'Poderia deixar meu currículo em uma página?', 'Preciso que caiba em uma página',
 'Não, deixe o currículo em uma página', 'Por gentileza, poderia deixar em uma página?',
];
const rejected=[
 'Não deixe meu currículo em uma página', 'Não quero deixar em uma página',
 'Quero que meu currículo não fique em uma página', 'Deixe em duas páginas',
 'Troque meu cargo para analista e deixe em uma página', 'Deixe em uma página e apague minhas experiências',
 'Meu cargo é analista de páginas', 'Trabalhei com uma página de notícias',
 'Explique como deixar em uma página', 'Quais informações devo remover para caber em uma página?',
 'Meu resumo é: deixar o currículo em uma página só',
];
const base=structuredClone(PERFIS[0].resume);
for(const text of accepted){assert(isSinglePageLayoutRequest(text),text);assert.equal(resolveVelChatIntent(text,base)?.kind,'fit-one-page',text);}
for(const text of rejected)assert.equal(isSinglePageLayoutRequest(text),false,text);
for(const [message,remainingMessage] of [
 ['Troque o cargo para Analista e deixe o currículo em uma página','Troque o cargo para Analista'],
 ['Deixe o currículo em uma página e troque o cargo para Analista','troque o cargo para Analista'],
 ['Troque o cargo para Analista. Deixe o currículo em uma página.','Troque o cargo para Analista'],
 ['Meu nome é Maria e Silva e deixe em uma página','Meu nome é Maria e Silva'],
 ['Meu resumo é "Atendi vendas e fiz relatórios" e deixe em uma página','Meu resumo é "Atendi vendas e fiz relatórios"'],
 ['Troque o cargo para Analista e deixe em uma página e mude minha idade para 30','Troque o cargo para Analista; mude minha idade para 30'],
 ['Por favor, deixe o currículo em uma página, por gentileza, e troque o cargo para Analista','troque o cargo para Analista'],
])assert.deepEqual(resolveSinglePageRequestPlan(message),{remainingMessage},message);
for(const message of [
 'Meu resumo é "Deixe em uma página e mude o cargo para Analista"',
 'Meu cargo é "Deixe o currículo em uma página"',
 'Não deixe o currículo em uma página',
])assert.equal(resolveSinglePageRequestPlan(message),null,message);
let adjusted=0;
for(const template of ['template-modern','template-classic','template-minimalist'] as const){
 const resume=structuredClone(base);resume.style.template=template;
 resume.experiences=Array.from({length:4},(_,i)=>({...base.experiences[0],id:`page-${i}`}));
 const before=structuredClone(resume),original=buildCanvasDocument(resume),result=adjustResumeToSinglePage(resume);
 assert.deepEqual(resume,before,'Does not mutate the input');
 if(result.status==='adjusted'){
  adjusted++;const document=buildCanvasDocument(result.resume);assert(isSafeSinglePageCanvas(document));assert(hasSameCanvasContent(original,document));
  assert.deepEqual({...result.resume,style:resume.style},resume,'Only the layout scales change');
  const journal=new ResumeJournal('page-test');journal.record('fit',[{before:resume,after:result.resume,changed:['ajuste de página']}],{},{});
  const changedColor={...result.resume,style:{...result.resume.style,color:'#123456'}};journal.track(result.resume,changedColor,'manual');
  const restored=journal.undo(changedColor,'fit');assert.deepEqual(restored.resume.style,{...resume.style,color:'#123456'},'Undo preserves later unrelated edits');
  assert.equal(adjustResumeToSinglePage(result.resume).status,'already-fits');
 }
}
assert(adjusted>0,'At least one real two-page fixture must be adjusted');
const small={...base,experiences:[base.experiences[0]]};const already=adjustResumeToSinglePage(small);assert.equal(already.status,'already-fits');assert.equal(already.resume,small);
const long={...base,experiences:Array.from({length:10},(_,i)=>({...base.experiences[0],id:`long-${i}`}))};const refused=adjustResumeToSinglePage(long);assert.equal(refused.status,'cannot-fit');assert.equal(refused.resume,long);
console.log(`PASS single-page requests: ${accepted.length} accepted, ${rejected.length} negatives/mixed requests preserved, safe layout/content checks, no-op, cannot-fit and scoped undo`);
