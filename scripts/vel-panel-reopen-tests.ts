import assert from 'node:assert/strict';
import { panelOnReopen } from '../features/vel/velPanelReopen';
import { FORM_STEPS, periodFromExperience, type StepKey } from '../features/vel/velModel';
import type { Flow } from '../features/vel/velFlowTypes';

const base: Flow = {
  phase: 1, view: 'chat', step: 'start', open: false, list: false, edit: false, dir: 1,
  done: [], msgs: [], bin: null, period: periodFromExperience(undefined), rateShown: false, expIdx: 0, eduIdx: 0,
};
for (const step of ['start', 'ai', 'ctps', 'ctpsHelp', 'name', 'role'] as StepKey[]) {
  const flow = { ...base, step, edit: step === 'name' };
  assert.deepEqual(panelOnReopen(flow, true, false), flow, `Preserva ${step} na fase inicial`);
}
for (const step of ['attachments', 'ai', 'ctps', 'ctpsHelp', 'pix', 'download', 'rate', 'layout', 'coupon', 'couponTerms'] as StepKey[]) {
  const flow: Flow = { ...base, phase: 2, step, done: FORM_STEPS };
  assert.deepEqual(panelOnReopen(flow, false, false), flow, `Não substitui ${step} pelo pagamento`);
}
const editing: Flow = { ...base, phase: 2, step: 'name', edit: true, done: FORM_STEPS };
assert.deepEqual(panelOnReopen(editing, true, false), editing, 'Pendências mantêm a edição');
assert.deepEqual(panelOnReopen({ ...base, list: true }, true, false), base, 'Lista não substitui o início ao reabrir');
assert.deepEqual(panelOnReopen({ ...editing, list: true }, true, false), editing, 'Lista não substitui a edição pendente');
assert.equal(panelOnReopen({ ...editing, list: true }, false, false).step, 'pay', 'Depois da lista, pagamento só quando liberado');
assert.equal(panelOnReopen(editing, false, false).step, 'pay', 'Pagamento liberado após edição');
assert.equal(panelOnReopen(editing, false, false).edit, false);
assert.equal(panelOnReopen(editing, false, true).step, 'download', 'Currículo pago abre download');
assert.equal(editing.step, 'name', 'A preparação não modifica o estado anterior');
console.log('PASS: início, importação, ajuda CTPS, edição, lista, anexos, Pix, download e pagamento');
