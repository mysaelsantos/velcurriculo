import React, { useMemo, useState } from 'react';
import { CalendarClock, CalendarPlus, CalendarX, CheckSquare, Image as ImageIcon, Loader2, Save, Upload, X } from 'lucide-react';
import type { PushAutomationConfig } from '../../types';
import { supabase } from '../../lib/supabase';
import { deleteImage, uploadImage } from '../../lib/storage';

interface Props {
  isDarkMode: boolean; textMain: string; textSub: string; bgCard: string;
  borderCol: string; shadowClass: string; inputCls: string; labelCls: string;
  automations: PushAutomationConfig[];
  setAutomations: React.Dispatch<React.SetStateAction<PushAutomationConfig[]>>;
  toast: { success: (t: string, m: string) => void; error: (t: string, m: string) => void };
  [k: string]: unknown;
}

const BARBER_AUTOMATIONS: Record<string, {
  title: string;
  desc: string;
  icon: React.ElementType;
  color: string;
  template: string;
  variables: string[];
}> = {
  barber_task_new: {
    title: 'Nova tarefa',
    desc: 'Envia push quando uma tarefa for atribuída ao profissional',
    icon: CheckSquare,
    color: '#22c55e',
    template: 'Nova tarefa: {tarefa}',
    variables: ['{tarefa}'],
  },
  barber_booking_new: {
    title: 'Novo agendamento',
    desc: 'Avisa o profissional quando um atendimento entrar na agenda',
    icon: CalendarPlus,
    color: '#3b82f6',
    template: '{cliente} agendou {servico} em {data} às {hora}',
    variables: ['{cliente}', '{servico}', '{data}', '{hora}'],
  },
  barber_booking_rescheduled: {
    title: 'Serviço remarcado',
    desc: 'Avisa quando data ou horário do atendimento mudar',
    icon: CalendarClock,
    color: '#f59e0b',
    template: '{cliente} remarcou {servico} para {data} às {hora}',
    variables: ['{cliente}', '{servico}', '{data}', '{hora}'],
  },
  barber_booking_cancelled: {
    title: 'Serviço cancelado',
    desc: 'Avisa quando um atendimento do profissional for cancelado',
    icon: CalendarX,
    color: '#ef4444',
    template: '{cliente} cancelou {servico} de {data} às {hora}',
    variables: ['{cliente}', '{servico}', '{data}', '{hora}'],
  },
};

export const BarberAutomationsTab: React.FC<Props> = ({
  textMain, textSub, bgCard, borderCol, shadowClass, inputCls, labelCls, automations, setAutomations, toast,
}) => {
  const [saving, setSaving] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);

  const rows = useMemo(() => {
    return Object.entries(BARBER_AUTOMATIONS).map(([id, meta]) => {
      const existing = automations.find((item) => item.id === id);
      return existing || {
        id,
        enabled: true,
        config: {},
        messageTemplate: meta.template,
      } as PushAutomationConfig;
    });
  }, [automations]);

  const updateLocal = (id: string, patch: Partial<PushAutomationConfig>) => {
    setAutomations((prev) => {
      const exists = prev.some((item) => item.id === id);
      if (exists) return prev.map((item) => item.id === id ? { ...item, ...patch } : item);
      return [...prev, { id, enabled: true, config: {}, messageTemplate: BARBER_AUTOMATIONS[id].template, ...patch }];
    });
  };

  const saveAutomation = async (automation: PushAutomationConfig) => {
    if (!automation.messageTemplate?.trim()) {
      toast.error('Erro', 'Preencha o template da mensagem');
      return;
    }
    setSaving(automation.id);
    const { error } = await supabase.from('push_automation_config').upsert({
      id: automation.id,
      enabled: automation.enabled,
      config: automation.config || {},
      messageTemplate: automation.messageTemplate,
      imageUrl: automation.imageUrl || null,
      updatedAt: new Date().toISOString(),
    }, { onConflict: 'id' });
    if (error) {
      toast.error('Erro', error.message);
      setSaving(null);
      return;
    }
    toast.success('Salvo', BARBER_AUTOMATIONS[automation.id]?.title || automation.id);
    setSaving(null);
  };

  const uploadAutomationImage = async (automationId: string, file?: File) => {
    if (!file) return;
    setUploading(automationId);
    const url = await uploadImage(file, 'push-images');
    if (url) {
      updateLocal(automationId, { imageUrl: url });
      toast.success('Upload', 'Imagem enviada');
    } else {
      toast.error('Upload', 'Falha ao enviar imagem');
    }
    setUploading(null);
  };

  const removeAutomationImage = async (automation: PushAutomationConfig) => {
    if (automation.imageUrl) await deleteImage(automation.imageUrl);
    updateLocal(automation.id, { imageUrl: undefined });
  };

  return (
    <div className="space-y-4">
      <p className={`text-sm ${textSub}`}>Configure notificações push operacionais para profissionais, separadas das campanhas e automações de clientes.</p>
      {rows.map((automation) => {
        const meta = BARBER_AUTOMATIONS[automation.id];
        const Icon = meta.icon;
        return (
          <div key={automation.id} className={`${bgCard} border ${borderCol} rounded-lg ${shadowClass} overflow-hidden`}>
            <div className={`px-5 py-4 flex items-center justify-between gap-4 border-b ${borderCol}`}>
              <div className="flex min-w-0 items-center gap-3">
                <Icon className="h-5 w-5 shrink-0" style={{ color: meta.color }} />
                <div className="min-w-0">
                  <h3 className={`text-sm font-semibold ${textMain}`}>{meta.title}</h3>
                  <p className={`text-[10px] ${textSub}`}>{meta.desc}</p>
                </div>
              </div>
              <button
                onClick={() => updateLocal(automation.id, { enabled: !automation.enabled })}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${automation.enabled ? 'bg-emerald-500' : 'bg-muted'}`}
              >
                <span className="absolute top-0.5 h-5 w-5 rounded-full border border-border bg-background shadow-sm transition-transform" style={{ transform: automation.enabled ? 'translateX(22px)' : 'translateX(2px)' }} />
              </button>
            </div>
            <div className="space-y-3 p-5">
              <label className={labelCls}>Template da mensagem</label>
              <textarea
                rows={2}
                value={automation.messageTemplate || ''}
                onChange={(event) => updateLocal(automation.id, { messageTemplate: event.target.value })}
                className={`${inputCls} resize-none`}
              />
              <div className="flex flex-wrap gap-1">
                {meta.variables.map((variable) => (
                  <button
                    key={variable}
                    onClick={() => updateLocal(automation.id, { messageTemplate: `${automation.messageTemplate || ''} ${variable}` })}
                    className={`rounded-full border ${borderCol} px-2 py-0.5 font-mono text-[10px] ${textSub} transition-colors hover:border-primary/50 hover:text-primary`}
                  >
                    {variable}
                  </button>
                ))}
              </div>
              <div className={`rounded-lg border ${borderCol} p-3`}>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <ImageIcon size={14} className={textSub} />
                    <span className={`text-xs font-medium ${textMain}`}>Imagem da notificação</span>
                  </div>
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-primary/30 px-3 text-[11px] font-semibold text-primary">
                    {uploading === automation.id ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                    Enviar
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(event) => uploadAutomationImage(automation.id, event.target.files?.[0])}
                    />
                  </label>
                </div>
                {automation.imageUrl ? (
                  <div className="relative">
                    <img src={automation.imageUrl} alt="" className={`h-24 w-full rounded-lg border ${borderCol} object-cover`} />
                    <button
                      type="button"
                      onClick={() => removeAutomationImage(automation)}
                      className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-black/70 text-white"
                      aria-label="Remover imagem"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ) : (
                  <p className={`text-[11px] ${textSub}`}>Opcional. Aparece no push e no histórico do app do profissional.</p>
                )}
              </div>
              <div className="flex items-center justify-between pt-2">
                <span className={`text-[10px] ${textSub}`}>{automation.enabled ? 'Ativo' : 'Desativado'}</span>
                <button
                  onClick={() => saveAutomation(automation)}
                  disabled={saving === automation.id}
                  className="flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
                >
                  {saving === automation.id ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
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
