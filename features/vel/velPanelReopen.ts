import type { Flow } from './velFlowTypes';
import { FORM_STEPS, type FormStep } from './velModel';

/** Recolher não avança etapas. O pagamento só substitui um formulário já concluído. */
export function panelOnReopen(flow: Flow, hasPending: boolean, isPaid: boolean): Flow {
  // A lista abre pelo botão; o gesto retoma o card do fluxo.
  if (flow.list) flow = { ...flow, list: false };
  if (flow.phase === 1 || hasPending) return flow;
  if (flow.step !== 'pay' && flow.step !== 'qr' && !FORM_STEPS.includes(flow.step as FormStep)) return flow;
  return { ...flow, edit: false, step: isPaid ? 'download' : 'pay' };
}
