import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Clock, CreditCard, Loader2, Pause, RefreshCw, Save, XCircle } from 'lucide-react';
import type { PushAutomationConfig } from '../../types';
import { supabase } from '../../lib/supabase';

interface Props {
  textMain: string;
  textSub: string;
  bgCard: string;
  borderCol: string;
  bgInput: string;
  shadowClass: string;
  inputCls: string;
  labelCls: string;
  automations: PushAutomationConfig[];
  setAutomations: React.Dispatch<React.SetStateAction<PushAutomationConfig[]>>;
  toast: { success: (t: string, m: string) => void; error: (t: string, m: string) => void };
  [k: string]: unknown;
}

type SubscriptionTemplateDef = {
  id: string;
  title: string;
  description: string;
  defaultTitle: string;
  defaultTemplate: string;
  icon: React.ElementType;
  color: string;
  critical?: boolean;
};

const VARIABLES = ['{plano}', '{valor}', '{vencimento}', '{metodo}', '{novoPlano}', '{dataAgendada}', '{assinaturaId}'];

const SUBSCRIPTION_TEMPLATES: SubscriptionTemplateDef[] = [
  {
    id: 'subscription_payment_received',
    title: 'Pagamento realizado',
    description: 'Confirma pagamento e mantém o cliente tranquilo sobre os benefícios.',
    defaultTitle: 'Pagamento realizado',
    defaultTemplate: 'Recebemos o pagamento do plano {plano}. Seus benefícios seguem ativos. Valor: {valor}. Método: {metodo}.',
    icon: Check,
    color: '#10b981',
  },
  {
    id: 'subscription_payment_awaiting',
    title: 'Aguardando pagamento',
    description: 'Assinatura criada ou cobrança aberta antes da liquidação.',
    defaultTitle: 'Aguardando pagamento',
    defaultTemplate: 'Sua assinatura do plano {plano} está aguardando confirmação de pagamento. Valor: {valor}. Vencimento: {vencimento}.',
    icon: Clock,
    color: '#06b6d4',
  },
  {
    id: 'subscription_payment_pending',
    title: 'Pagamento pendente',
    description: 'Cobrança já exige ação do cliente.',
    defaultTitle: 'Pagamento pendente',
    defaultTemplate: 'Existe uma cobrança pendente no plano {plano}. Regularize para evitar bloqueios nos benefícios. Valor: {valor}. Vencimento: {vencimento}.',
    icon: AlertTriangle,
    color: '#f59e0b',
    critical: true,
  },
  {
    id: 'subscription_overdue',
    title: 'Plano inadimplente',
    description: 'Status local entrou em atraso/inadimplência.',
    defaultTitle: 'Plano inadimplente',
    defaultTemplate: 'O pagamento do plano {plano} não foi identificado. Valor em aberto: {valor}. Regularize para voltar a usar os benefícios.',
    icon: AlertTriangle,
    color: '#f59e0b',
    critical: true,
  },
  {
    id: 'subscription_benefits_suspended',
    title: 'Benefícios suspensos',
    description: 'Primeiro atraso: avisa que os benefícios foram suspensos até regularização.',
    defaultTitle: 'Benefícios suspensos',
    defaultTemplate: 'Seu plano {plano} está com pagamento pendente. Seus benefícios ficam suspensos até a regularização. Valor: {valor}. Vencimento: {vencimento}.',
    icon: XCircle,
    color: '#f59e0b',
    critical: true,
  },
  {
    id: 'subscription_due_soon',
    title: 'Cobrança próxima',
    description: 'Aviso preventivo antes do vencimento.',
    defaultTitle: 'Cobrança próxima',
    defaultTemplate: 'A próxima cobrança do plano {plano} está chegando. Valor: {valor}. Vencimento: {vencimento}. Método: {metodo}.',
    icon: CreditCard,
    color: '#06b6d4',
  },
  {
    id: 'subscription_paused',
    title: 'Plano pausado',
    description: 'Confirma pausa solicitada pelo cliente.',
    defaultTitle: 'Plano pausado',
    defaultTemplate: 'Seu plano {plano} foi pausado. Benefícios disponíveis até {vencimento}.',
    icon: Pause,
    color: '#3b82f6',
  },
  {
    id: 'subscription_reactivated',
    title: 'Plano reativado',
    description: 'Confirma retomada dos benefícios.',
    defaultTitle: 'Plano reativado',
    defaultTemplate: 'Seu plano {plano} foi reativado. Seus benefícios estão disponíveis novamente.',
    icon: RefreshCw,
    color: '#10b981',
  },
  {
    id: 'subscription_cancelled',
    title: 'Plano cancelado',
    description: 'Confirma cancelamento e prazo final de benefícios quando existir.',
    defaultTitle: 'Plano cancelado',
    defaultTemplate: 'Seu plano {plano} foi cancelado. Benefícios disponíveis até {vencimento}.',
    icon: XCircle,
    color: '#6b7280',
  },
  {
    id: 'subscription_plan_change_scheduled',
    title: 'Troca de plano agendada',
    description: 'Confirma agendamento de upgrade/downgrade.',
    defaultTitle: 'Troca de plano agendada',
    defaultTemplate: 'A troca para o plano {novoPlano} foi agendada. Aplicação prevista em {dataAgendada}.',
    icon: Clock,
    color: '#06b6d4',
  },
  {
    id: 'subscription_plan_change_applied',
    title: 'Troca de plano aplicada',
    description: 'Avisa que os benefícios foram atualizados.',
    defaultTitle: 'Troca de plano aplicada',
    defaultTemplate: 'A troca para o plano {novoPlano} foi aplicada. Seus benefícios foram atualizados.',
    icon: Check,
    color: '#10b981',
  },
  {
    id: 'subscription_plan_change_cancelled',
    title: 'Troca de plano cancelada',
    description: 'Confirma cancelamento da troca pendente.',
    defaultTitle: 'Troca de plano cancelada',
    defaultTemplate: 'A troca de plano foi cancelada. Seu plano atual permanece sem alteração.',
    icon: XCircle,
    color: '#6b7280',
  },
  {
    id: 'subscription_refunded',
    title: 'Pagamento estornado',
    description: 'Avisa sobre estorno recebido do gateway.',
    defaultTitle: 'Pagamento estornado',
    defaultTemplate: 'Um pagamento do plano {plano} foi estornado. Valor: {valor}. Verifique sua assinatura para acompanhar o status dos benefícios.',
    icon: AlertTriangle,
    color: '#f59e0b',
    critical: true,
  },
  {
    id: 'subscription_chargeback',
    title: 'Contestação de pagamento',
    description: 'Avisa sobre contestação/chargeback.',
    defaultTitle: 'Contestação de pagamento',
    defaultTemplate: 'Identificamos uma contestação no pagamento do plano {plano}. Seus benefícios podem ficar suspensos até a regularização.',
    icon: AlertTriangle,
    color: '#f59e0b',
    critical: true,
  },
];

export const SubscriptionAutomationsTab: React.FC<Props> = ({ textMain, textSub, bgCard, borderCol, bgInput, shadowClass, inputCls, labelCls, automations, setAutomations, toast }) => {
  const [saving, setSaving] = useState<string | null>(null);

  const rows = useMemo(() => SUBSCRIPTION_TEMPLATES.map((def) => {
    const saved = automations.find((item) => item.id === def.id);
    return {
      ...def,
      enabled: saved?.enabled ?? true,
      config: saved?.config || { title: def.defaultTitle },
      messageTemplate: saved?.messageTemplate || def.defaultTemplate,
      updatedAt: saved?.updatedAt,
    };
  }), [automations]);

  const updateLocal = (id: string, patch: Partial<PushAutomationConfig>) => {
    setAutomations((prev) => {
      const existing = prev.find((item) => item.id === id);
      if (existing) return prev.map((item) => item.id === id ? { ...item, ...patch } : item);
      const def = SUBSCRIPTION_TEMPLATES.find((item) => item.id === id);
      if (!def) return prev;
      return [...prev, {
        id,
        enabled: patch.enabled ?? true,
        config: patch.config || { title: def.defaultTitle },
        messageTemplate: patch.messageTemplate || def.defaultTemplate,
        ...patch,
      }];
    });
  };

  const saveTemplate = async (item: (typeof rows)[number]) => {
    const title = String((item.config as any)?.title || '').trim();
    const body = String(item.messageTemplate || '').trim();
    if (!title || !body) {
      toast.error('Erro', 'Preencha o título e a mensagem.');
      return;
    }
    setSaving(item.id);
    const { error } = await supabase.from('push_automation_config').upsert({
      id: item.id,
      enabled: item.enabled,
      config: { ...item.config, title },
      messageTemplate: body,
      imageUrl: null,
      updatedAt: new Date().toISOString(),
    }, { onConflict: 'id' });
    if (error) {
      toast.error('Erro', error.message);
      setSaving(null);
      return;
    }
    updateLocal(item.id, { enabled: item.enabled, config: { ...item.config, title }, messageTemplate: body, updatedAt: new Date().toISOString() });
    toast.success('Salvo', item.title);
    setSaving(null);
  };

  const insertVariable = (id: string, variable: string) => {
    const item = rows.find((row) => row.id === id);
    if (!item) return;
    updateLocal(id, { messageTemplate: `${item.messageTemplate || ''} ${variable}`.trim() });
  };

  return (
    <div className="space-y-4">
      <div className={`${bgCard} border ${borderCol} rounded-lg p-4 ${shadowClass}`}>
        <div className="flex items-start gap-3">
          <CreditCard className="mt-0.5 h-5 w-5 text-primary" />
          <div>
            <h3 className={`text-sm font-semibold ${textMain}`}>Textos automáticos de planos</h3>
            <p className={`mt-1 text-sm ${textSub}`}>Edite os títulos e mensagens que o cliente recebe no push e no modal de notificações.</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {VARIABLES.map((variable) => (
                <span key={variable} className={`rounded-full border ${borderCol} bg-muted/20 px-2 py-0.5 font-mono text-[10px] ${textSub}`}>{variable}</span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {rows.map((item) => {
        const Icon = item.icon;
        const titleValue = String((item.config as any)?.title || item.defaultTitle);
        return (
          <div key={item.id} className={`${bgCard} border ${borderCol} rounded-lg ${shadowClass} overflow-hidden`}>
            <div className={`flex items-center justify-between gap-4 border-b ${borderCol} px-5 py-4`}>
              <div className="flex min-w-0 items-center gap-3">
                <Icon className="h-5 w-5 shrink-0" style={{ color: item.color }} />
                <div className="min-w-0">
                  <h3 className={`truncate text-sm font-semibold ${textMain}`}>{item.title}</h3>
                  <p className={`text-[10px] ${textSub}`}>{item.description}</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {item.critical && <span className="hidden rounded-full border border-amber-500/25 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-400 sm:inline-flex">Crítico</span>}
                <button
                  type="button"
                  onClick={() => updateLocal(item.id, { enabled: !item.enabled })}
                  className={`relative h-6 w-11 rounded-full transition-colors ${item.enabled ? 'bg-emerald-500' : 'bg-muted'}`}
                  aria-label={item.enabled ? 'Desativar automação' : 'Ativar automação'}
                >
                  <span className="absolute top-0.5 h-5 w-5 rounded-full border border-border bg-background shadow-sm transition-transform" style={{ transform: item.enabled ? 'translateX(22px)' : 'translateX(2px)' }} />
                </button>
              </div>
            </div>

            <div className="space-y-4 p-5">
              <div>
                <label className={labelCls}>Título da notificação</label>
                <input
                  value={titleValue}
                  onChange={(event) => updateLocal(item.id, { config: { ...item.config, title: event.target.value } })}
                  className={inputCls}
                  maxLength={80}
                />
              </div>

              <div>
                <label className={labelCls}>Mensagem</label>
                <textarea
                  value={item.messageTemplate}
                  onChange={(event) => updateLocal(item.id, { messageTemplate: event.target.value })}
                  rows={3}
                  className={`${inputCls} min-h-[88px] resize-none`}
                />
                <div className="mt-2 flex flex-wrap gap-1">
                  {VARIABLES.map((variable) => (
                    <button
                      key={variable}
                      type="button"
                      onClick={() => insertVariable(item.id, variable)}
                      className={`rounded-full border ${borderCol} px-2 py-0.5 font-mono text-[10px] ${textSub} transition-colors hover:border-primary/50 hover:text-primary`}
                    >
                      {variable}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className={`text-[10px] font-semibold uppercase tracking-wider ${textSub}`}>Prévia</p>
                <p className={`mt-2 text-sm font-semibold ${textMain}`}>{titleValue || item.defaultTitle}</p>
                <p className={`mt-1 text-sm ${textSub}`}>
                  {item.messageTemplate
                    .replaceAll('{plano}', 'Sessão mensal')
                    .replaceAll('{valor}', 'R$ 119,90')
                    .replaceAll('{vencimento}', '20/05/2026')
                    .replaceAll('{metodo}', 'cartão de crédito')
                    .replaceAll('{novoPlano}', 'Premium')
                    .replaceAll('{dataAgendada}', '20/06/2026')
                    .replaceAll('{assinaturaId}', 'sub_123')}
                </p>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className={`text-[10px] ${textSub}`}>{item.updatedAt ? `Última alteração: ${new Date(item.updatedAt).toLocaleString('pt-BR')}` : 'Usando texto padrão'}</span>
                <button
                  type="button"
                  onClick={() => saveTemplate(item)}
                  disabled={saving === item.id}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
                >
                  {saving === item.id ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                  Salvar
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
