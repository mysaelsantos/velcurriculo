import type { ResumeData } from '../../types';
import type { Flow } from './velFlowTypes';
import { periodFromExperience, stepsCoveredBy, type FormStep } from './velModel';
export type ExecutionFlow = Pick<Flow, 'done' | 'expIdx' | 'eduIdx' | 'bin' | 'period'>;
export type JournalExecutionFlow = ExecutionFlow & { selectedExpId?: string; selectedEduId?: string };
export function captureExecutionFlow(flow: ExecutionFlow): ExecutionFlow { return { done:[...flow.done],expIdx:flow.expIdx,eduIdx:flow.eduIdx,bin:flow.bin,period:structuredClone(flow.period) }; }
const steps: Record<string, FormStep[]> = { nome:['name'],cargo:['role'],'e-mail':['contact'],telefone:['contact'],WhatsApp:['contact'],endereço:['address'],idade:['age'],'estado civil':['marital'],CNH:['cnh'],LinkedIn:['contact'],resumo:['summary'],visual:['style'],habilidades:['skills'],idiomas:['langs'],cursos:['courses'],experiência:['bin','exp','period'],formação:['edu'],foto:['photo'] };
export function executionFlow(flow: ExecutionFlow, before: ResumeData, after: ResumeData, changed: string[]): ExecutionFlow {
  const touched = new Set(changed.flatMap(label => steps[label] || []));
  const oldCovered = stepsCoveredBy(before), covered = stepsCoveredBy(after);
  const index = (old: {id:string}[], next: {id:string}[], idx: number) => Math.max(0, next.findIndex(x => x.id === old[idx]?.id) >= 0 ? next.findIndex(x => x.id === old[idx]?.id) : Math.min(idx, next.length - 1));
  const expIdx = index(before.experiences, after.experiences, flow.expIdx);
  return { ...captureExecutionFlow(flow),
    done: [...new Set([...flow.done.filter(k => !touched.has(k) || !oldCovered.includes(k) || covered.includes(k)), ...covered.filter(k => touched.has(k))])],
    expIdx, eduIdx: index(before.education, after.education, flow.eduIdx),
    ...(touched.has('exp') ? { bin: after.experiences.length ? 'yes' : 'no', period: periodFromExperience(after.experiences[expIdx]) } : {}),
  };
}
export function restoreExecutionFlow(current: ExecutionFlow, before: ExecutionFlow, changed: string[]): ExecutionFlow {
  const touched = new Set(changed.flatMap(label => steps[label] || []));
  return { ...captureExecutionFlow(current), done: [...current.done.filter(k => !touched.has(k)), ...before.done.filter(k => touched.has(k))],
    ...(touched.has('exp') ? { expIdx:before.expIdx,bin:before.bin,period:before.period } : {}),
    ...(touched.has('edu') ? { eduIdx:before.eduIdx } : {}),
  };
}

/** Restore the flow alongside a validated journal undo. */
export function undoExecutionFlow(flow: ExecutionFlow, current: ResumeData, restored: ResumeData, changed: string[], request: { flowBefore: JournalExecutionFlow; flowAfter: JournalExecutionFlow }, manualSelection: {experiences?:boolean;education?:boolean} = {}): ExecutionFlow {
  const reconciled = executionFlow(flow, current, restored, changed);
  const state = restoreExecutionFlow(reconciled, request.flowBefore, changed);
  // Indices can stay equal after a manual reorder/replacement while the selected
  // item changes. Compare IDs, and restore only the sections actually undone.
  if (changed.includes('experiência')) {
    const selected = current.experiences[flow.expIdx];
    const periodEdited = JSON.stringify(flow.period) !== JSON.stringify(request.flowAfter.period);
    const unchangedSelection = !manualSelection.experiences && selected?.id === request.flowAfter.selectedExpId && !periodEdited;
    const previousIndex = restored.experiences.findIndex(x => x.id === request.flowBefore.selectedExpId);
    state.expIdx = unchangedSelection && previousIndex >= 0 ? previousIndex : reconciled.expIdx;
    const selectedAfter = restored.experiences[state.expIdx];
    const preserveDraft = periodEdited && selected?.id === selectedAfter?.id &&
      selected?.startDate === selectedAfter?.startDate && selected?.endDate === selectedAfter?.endDate;
    state.bin = restored.experiences.length ? 'yes' : request.flowBefore.bin;
    state.period = preserveDraft ? structuredClone(flow.period) : periodFromExperience(selectedAfter);
  }
  if (changed.includes('formação')) {
    const unchangedSelection = !manualSelection.education && current.education[flow.eduIdx]?.id === request.flowAfter.selectedEduId;
    const previousIndex = restored.education.findIndex(x => x.id === request.flowBefore.selectedEduId);
    state.eduIdx = unchangedSelection && previousIndex >= 0 ? previousIndex : reconciled.eduIdx;
  }
  return state;
}

/** Three-way undo: restore only values still equal to the assistant's result. */
export function undoExecutionResume(current: ResumeData, before: ResumeData, after: ResumeData) {
  const same = (a: unknown,b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const merge = (now:any, old:any, applied:any):any => {
    if (same(old,applied)) return now;
    if (same(now,applied)) return structuredClone(old);
    if (Array.isArray(now) && Array.isArray(old) && Array.isArray(applied)) {
      if ([...now,...old,...applied].every(item => typeof item === 'string')) {
        const key = (value:string) => value.toLocaleLowerCase('pt-BR');
        const prior = new Set(old.map(key)), result = new Set(applied.map(key));
        const items:string[] = now.filter(item => prior.has(key(item)) || !result.has(key(item)));
        for (const item of old) if (!result.has(key(item)) && !items.some(next => key(next) === key(item))) items.push(item);
        return items;
      }
      if (![...now,...old,...applied].every(item => item && typeof item.id === 'string')) return now;
      const prior = new Map(old.map(item => [item.id,item])), result = new Map(applied.map(item => [item.id,item]));
      const items = now.flatMap(item => {
        if (!prior.has(item.id) && result.has(item.id) && same(item,result.get(item.id))) return [];
        return [prior.has(item.id) && result.has(item.id) ? merge(item,prior.get(item.id),result.get(item.id)) : item];
      });
      for (const item of old) if (!result.has(item.id) && !items.some(next => next.id === item.id)) items.push(structuredClone(item));
      // Keep a later manual reorder. Otherwise recover the original order by ID.
      if (same(now.map(item=>item.id),applied.map(item=>item.id))) {
        const order = new Map(old.map((item,index)=>[item.id,index]));
        items.sort((a,b)=>(order.get(a.id) ?? old.length)-(order.get(b.id) ?? old.length));
      }
      return items;
    }
    if (now && old && applied && typeof now==='object' && typeof old==='object' && typeof applied==='object' && !Array.isArray(now)) {
      const merged = {...now};
      for (const key of new Set([...Object.keys(old),...Object.keys(applied)])) {
        const value = merge(now[key],old[key],applied[key]);
        if (value===undefined) delete merged[key]; else merged[key]=value;
      }
      return merged;
    }
    return now;
  };
  const resume:ResumeData = merge(current,before,after);
  const personal:Record<string,string> = { name:'nome',jobTitle:'cargo',email:'e-mail',phone:'telefone',whatsappPhone:'WhatsApp',address:'endereço',age:'idade',maritalStatus:'estado civil',cnh:'CNH',linkedin:'LinkedIn',profilePicture:'foto' };
  const changed = Object.entries(personal).filter(([key])=>!same((current.personalInfo as any)[key],(resume.personalInfo as any)[key])).map(([,label])=>label);
  for (const [key,label] of Object.entries({summary:'resumo',style:'visual',experiences:'experiência',education:'formação',courses:'cursos',languages:'idiomas',skills:'habilidades',qrLinks:'QR Codes'})) if (!same((current as any)[key],(resume as any)[key])) changed.push(label);
  return {resume,changed};
}
