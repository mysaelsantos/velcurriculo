import type {ChatMessage,FormStep,Period,StepKey} from './velModel';

export type Bin = 'yes' | 'no' | null;

/** Pure flow data shared by the UI and its state-transition checks. */
export type Flow = {
  phase: 1 | 2;
  view: 'chat' | 'cv';
  step: StepKey;
  open: boolean;
  list: boolean;
  edit: boolean;
  dir: 1 | -1;
  done: FormStep[];
  msgs: ChatMessage[];
  bin: Bin;
  period: Period;
  rateShown: boolean;
  /** Experiência e formação em edição (as etapas editam uma de cada vez). */
  expIdx: number;
  eduIdx: number;
  /** Etapa para onde voltar ao confirmar (ex.: o período aberto pelo card da experiência). */
  returnStep?: StepKey;
};
