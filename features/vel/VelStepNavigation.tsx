import React, { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import type { VelFlow } from './useVelFlow';
import { QR_STEP_LABEL, STEP_LABEL, formatBRL, type FormStep, type StepKey } from './velModel';
import BranchedMenu, { type BranchedMenuSection } from './BranchedMenu';

const GROUPS: { title: string; steps: FormStep[] }[] = [
  { title: 'Dados pessoais', steps: ['name', 'role', 'contact', 'address', 'age', 'marital', 'cnh'] },
  { title: 'Experiência', steps: ['bin', 'exp', 'period'] },
  { title: 'Formação', steps: ['edu', 'courses'] },
  { title: 'Visual e complementos', steps: ['style', 'photo', 'langs', 'skills', 'summary'] },
];

/** Navegação do desktop: mantém o fluxo e a contagem das etapas, com menos ruído visual. */
export default function VelStepNavigation({ v }: { v: VelFlow }) {
  const { flow, order } = v;
  const currentGroup = GROUPS.findIndex(group => group.steps.some(step => step === flow.step)
    || (flow.step === 'qr' && group.title === 'Visual e complementos'));
  const [expanded, setExpanded] = useState<number[]>(() => currentGroup < 0 ? [] : [currentGroup]);
  useEffect(() => {
    if (currentGroup >= 0) setExpanded(previous => previous.includes(currentGroup) ? previous : [...previous, currentGroup]);
  }, [currentGroup]);
  const done = order.filter(step => flow.done.includes(step)).length;
  const next = order.find(step => !flow.done.includes(step));
  const items = useMemo<BranchedMenuSection[]>(() => GROUPS.map((group, index) => ({
    label: group.title,
    children: [
      ...group.steps.filter(step => order.includes(step)).map(step => {
        const complete = flow.done.includes(step);
        const status = complete ? 'done' : step === next ? 'next' : 'pending';
        return {
          value: step,
          label: STEP_LABEL[step],
          trailing: <>
            {complete && <span className="vel-branched-menu__verified"><Check size={15} strokeWidth={2.2} aria-hidden="true" /><span className="sr-only">Concluída</span></span>}
            <span className="vel-branched-menu__pill" data-state={status}>{complete ? 'Editar' : step === next ? 'Próxima' : 'Pendente'}</span>
          </>,
        };
      }),
      ...(index === GROUPS.length - 1 ? [{ value: 'qr', label: QR_STEP_LABEL, trailing: <span className="vel-branched-menu__pill" data-state="optional">Opcional</span> }] : []),
    ],
  })), [flow.done, order, next]);

  return (
    <div className="vel-steps-navigation">
      <div className="vel-steps-heading">Etapas do currículo<small>{done} de {order.length} concluídas</small></div>
      <div className="vel-steps-menu-slot">
        <BranchedMenu
          items={items}
          open={expanded}
          active={flow.list ? undefined : flow.step}
          onOpenChange={setExpanded}
          onToggle={index => setExpanded(previous => previous.includes(index) ? previous.filter(value => value !== index) : [...previous, index])}
          onSelect={value => { const step = value as StepKey; v.openStep(step, step === 'qr' || flow.done.includes(step as FormStep)); }}
        />
      </div>
      {done === order.length && (
        <button className="vel-steps-download" onClick={() => v.openStep(v.isPaid ? 'download' : 'pay')}>
          {v.isPaid ? 'Baixar currículo' : `Baixar currículo · ${formatBRL(v.price)}`}
        </button>
      )}
    </div>
  );
}
