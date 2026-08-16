import React, { useMemo, useState, useRef } from 'react';
import { Clock, Star, UserPlus, Gift, UserMinus, Loader2, Upload, X, Image as ImageIcon, Save, ChevronUp, ChevronDown, MessageSquare } from 'lucide-react';
import type { PushAutomationConfig } from '../../types';
import { supabase } from '../../lib/supabase';
import { uploadImage, deleteImage } from '../../lib/storage';

interface Props {
  textMain: string; textSub: string; bgCard: string;
  borderCol: string; bgInput: string; shadowClass: string; inputCls: string; labelCls: string;
  automations: PushAutomationConfig[];
  setAutomations: React.Dispatch<React.SetStateAction<PushAutomationConfig[]>>;
  toast: { success: (t: string, m: string) => void; error: (t: string, m: string) => void };
  [k: string]: unknown;
}

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

type FieldDef = { key: string; label: string; type: 'number' | 'duration'; min: number; max: number; unit?: string };

const AUTO_META: Record<string, {
  title: string; desc: string; icon: React.ElementType; color: string;
  fields: FieldDef[];
  variables: string[];
}> = {
  reminder: {
    title: 'Lembrete de agendamento', desc: 'Notifica antes do horário agendado', icon: Clock, color: '#3b82f6',
    fields: [{ key: 'reminderMinutes', label: 'Antecedência', type: 'duration', min: 5, max: 1440 }],
    variables: ['{servico}', '{hora}'],
  },
  review: {
    title: 'Avaliação pós-atendimento', desc: 'Notifica ao fim do horário agendado. Alternativa: solicita avaliação após conclusão manual.', icon: Star, color: '#f59e0b',
    fields: [{ key: 'reviewDelayMinutes', label: 'Tempo após conclusão (fallback)', type: 'duration', min: 5, max: 2880 }],
    variables: ['{servico}'],
  },
  incomplete: {
    title: 'Cadastro incompleto', desc: 'Incentiva clientes a completar o perfil', icon: UserPlus, color: '#8b5cf6',
    fields: [
      { key: 'intervalDays', label: 'Intervalo entre envios', type: 'number', min: 1, max: 30, unit: 'dias' },
      { key: 'maxAttempts', label: 'Máx. tentativas', type: 'number', min: 1, max: 10, unit: '' },
    ],
    variables: [],
  },
  birthday: {
    title: 'Aniversário', desc: 'Parabéns + oferta especial no dia', icon: Gift, color: '#ec4899',
    fields: [{ key: 'discountPercent', label: 'Desconto (%)', type: 'number', min: 0, max: 100, unit: '%' }],
    variables: ['{nome}', '{desconto}'],
  },
  inactive: {
    title: 'Clientes inativos', desc: 'Reengajamento de clientes que não visitam há muito', icon: UserMinus, color: '#ef4444',
    fields: [
      { key: 'inactiveDays', label: 'Dias de inatividade', type: 'number', min: 15, max: 90, unit: 'dias' },
      { key: 'maxNudgesPerMonth', label: 'Máx. nudges/mês', type: 'number', min: 1, max: 5, unit: '' },
    ],
    variables: [],
  },
};

const DEFAULT_AUTOMATIONS: PushAutomationConfig[] = [
  {
    id: 'reminder',
    enabled: false,
    config: { reminderMinutes: 120 },
    messageTemplate: 'Oi, {nome}! Passando para lembrar da sua sessão/consulta {servico} às {hora}.',
  },
  {
    id: 'review',
    enabled: false,
    config: { reviewDelayMinutes: 180 },
    messageTemplate: 'Oi, {nome}! Como foi sua experiência no estúdio? Sua avaliação ajuda muito nosso trabalho.',
  },
  {
    id: 'incomplete',
    enabled: false,
    config: { intervalDays: 3, maxAttempts: 3 },
    messageTemplate: 'Oi, {nome}! Complete seu cadastro para agilizar seus próximos agendamentos no estúdio.',
  },
  {
    id: 'birthday',
    enabled: false,
    config: { discountPercent: 10 },
    messageTemplate: 'Feliz aniversário, {nome}! Temos uma condição especial de {desconto}% para seu próximo projeto.',
  },
  {
    id: 'inactive',
    enabled: false,
    config: { inactiveDays: 45, maxNudgesPerMonth: 2 },
    messageTemplate: 'Oi, {nome}! Faz um tempo que nao te vemos por aqui. Quer conversar sobre sua proxima tattoo?',
  },
];


export const AutomationsTab: React.FC<Props> = ({ textMain, textSub, bgCard, borderCol, bgInput, shadowClass, inputCls, labelCls, automations, setAutomations, toast }) => {
  const [saving, setSaving] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const fileRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const rows = useMemo(() => DEFAULT_AUTOMATIONS.map((base) => {
    const saved = automations.find((item) => item.id === base.id);
    return saved ? { ...base, ...saved, config: { ...base.config, ...(saved.config || {}) } } : base;
  }), [automations]);

  const updateLocal = (id: string, patch: Partial<PushAutomationConfig>) => {
    setAutomations(prev => {
      const existing = prev.find(a => a.id === id);
      if (existing) return prev.map(a => a.id === id ? { ...a, ...patch } : a);
      const base = DEFAULT_AUTOMATIONS.find(a => a.id === id);
      if (!base) return prev;
      return [...prev, { ...base, ...patch, config: { ...base.config, ...(patch.config || {}) } }];
    });
  };

  const toggleEnabled = async (id: string, enabled: boolean) => {
    setSaving(id);
    const base = rows.find((item) => item.id === id);
    const { error } = await supabase.from('push_automation_config').upsert({
      id,
      enabled,
      config: base?.config || {},
      messageTemplate: base?.messageTemplate || '',
      imageUrl: base?.imageUrl || null,
      updatedAt: new Date().toISOString(),
    });
    if (error) { toast.error('Erro', error.message); setSaving(null); return; }
    updateLocal(id, { enabled });
    toast.success(enabled ? 'Ativado' : 'Desativado', AUTO_META[id]?.title || id);
    setSaving(null);
  };

  const saveAutomation = async (a: PushAutomationConfig) => {
    if (!a.messageTemplate?.trim()) { toast.error('Erro', 'Preencha o template de mensagem'); return; }
    setSaving(a.id);
    const { error } = await supabase.from('push_automation_config').upsert({
      id: a.id,
      enabled: a.enabled,
      config: a.config,
      messageTemplate: a.messageTemplate,
      imageUrl: a.imageUrl || null,
      updatedAt: new Date().toISOString(),
    });
    if (error) { toast.error('Erro', error.message); setSaving(null); return; }
    updateLocal(a.id, { ...a, updatedAt: new Date().toISOString() });
    toast.success('Salvo', `${AUTO_META[a.id]?.title || a.id} atualizado`);
    setSaving(null);
  };

  const handleImageUpload = async (autoId: string, file: File) => {
    if (!ALLOWED_TYPES.includes(file.type)) { toast.error('Upload', 'Formato inválido'); return; }
    if (file.size > MAX_FILE_SIZE) { toast.error('Upload', 'Arquivo muito grande (máx. 2 MB)'); return; }
    setUploading(autoId);
    const url = await uploadImage(file, 'push-images');
    if (url) { updateLocal(autoId, { imageUrl: url }); toast.success('Upload', 'Imagem enviada'); }
    else { toast.error('Upload', 'Falha'); }
    setUploading(null);
  };

  const removeImage = async (autoId: string, url: string) => {
    await deleteImage(url);
    updateLocal(autoId, { imageUrl: undefined });
  };

  return (
    <div className="space-y-4">
      <p className={`text-sm ${textSub} mb-2`}>Configure automações de push para engajar clientes automaticamente.</p>
      {rows.map(a => {
        const meta = AUTO_META[a.id];
        if (!meta) return null;
        const Icon = meta.icon;
        const config = (a.config || {}) as Record<string, unknown>;

        return (
          <div key={a.id} className={`${bgCard} border ${borderCol} rounded-lg ${shadowClass} overflow-hidden`}>
            {/* Header */}
            <div className={`px-5 py-4 flex items-center justify-between border-b ${borderCol}`}>
              <div className="flex items-center gap-3">
                <Icon className="h-5 w-5 shrink-0" style={{ color: meta.color }} />
                <div>
                  <h3 className={`text-sm font-semibold ${textMain}`}>{meta.title}</h3>
                  <p className={`text-[10px] ${textSub}`}>{meta.desc}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  a.enabled ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' : 'bg-muted text-muted-foreground border-border'
                }`}>{a.enabled ? 'Ativo' : 'Desativado'}</span>
                <button onClick={() => toggleEnabled(a.id, !a.enabled)} disabled={saving === a.id}
                  className={`relative w-11 h-6 rounded-full transition-colors ${a.enabled ? 'bg-emerald-500' : 'bg-muted'}`}>
                  <div className="absolute top-0.5 w-5 h-5 rounded-full border border-border bg-background shadow-sm transition-transform"
                    style={{ transform: a.enabled ? 'translateX(22px)' : 'translateX(2px)' }} />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              {/* Config Fields */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {meta.fields.map(f => (
                  <div key={f.key}>
                    <label className={labelCls}>
                      {f.label}
                      {f.type === 'number' && f.unit && <span className={`text-[10px] ${textSub}`}>({f.unit})</span>}
                    </label>
                    {f.type === 'duration' ? (() => {
                      const total = (config[f.key] as number) || 0;
                      const dH = Math.floor(total / 60);
                      const dM = total % 60;
                      const setDuration = (h: number, m: number) => {
                        const clamped = Math.max(0, Math.min(f.max, h * 60 + m));
                        updateLocal(a.id, { config: { ...config, [f.key]: clamped } });
                      };
                      const stepH = (dir: number) => setDuration(Math.max(0, dH + dir), dM);
                      const stepM = (dir: number) => {
                        let newM = dM + dir * 5;
                        let newH = dH;
                        if (newM >= 60) { newM = 0; newH++; }
                        if (newM < 0) { newM = 55; newH = Math.max(0, newH - 1); }
                        setDuration(newH, newM);
                      };
                      const chevronCls = 'p-0.5 rounded transition-colors text-muted-foreground hover:bg-muted/50 hover:text-foreground';
                      const boxCls = `flex items-center gap-1 px-3 py-2 rounded-lg border ${borderCol} ${bgInput}`;
                      return (
                        <div className="flex items-center gap-2">
                          {/* Hours */}
                          <div className={boxCls}>
                            <span className={`text-2xl font-bold tabular-nums ${textMain}`} style={{ minWidth: '2ch', textAlign: 'center' }}>
                              {String(dH).padStart(2, '0')}
                            </span>
                            <div className="flex flex-col">
                              <button type="button" onClick={() => stepH(1)} className={chevronCls}><ChevronUp size={14} /></button>
                              <button type="button" onClick={() => stepH(-1)} className={chevronCls}><ChevronDown size={14} /></button>
                            </div>
                            <span className={`text-[10px] font-medium ${textSub}`}>h</span>
                          </div>
                          <span className={`text-xl font-bold ${textSub}`}>:</span>
                          {/* Minutes */}
                          <div className={boxCls}>
                            <span className={`text-2xl font-bold tabular-nums ${textMain}`} style={{ minWidth: '2ch', textAlign: 'center' }}>
                              {String(dM).padStart(2, '0')}
                            </span>
                            <div className="flex flex-col">
                              <button type="button" onClick={() => stepM(1)} className={chevronCls}><ChevronUp size={14} /></button>
                              <button type="button" onClick={() => stepM(-1)} className={chevronCls}><ChevronDown size={14} /></button>
                            </div>
                            <span className={`text-[10px] font-medium ${textSub}`}>min</span>
                          </div>
                        </div>
                      );
                    })() : (
                      <input type="number" value={(config[f.key] as number) || f.min}
                        onChange={e => updateLocal(a.id, { config: { ...config, [f.key]: parseInt(e.target.value) || f.min } })}
                        min={f.min} max={f.max} className={inputCls} />
                    )}
                  </div>
                ))}
              </div>

              {/* Message Template */}
              <div>
                <label className={labelCls}><MessageSquare size={12} /> Template da mensagem</label>
                <textarea value={a.messageTemplate || ''} rows={2}
                  onChange={e => updateLocal(a.id, { messageTemplate: e.target.value })}
                  className={`${inputCls} resize-none`} placeholder="Ex: Olá! Seu horário é amanhã às {hora}" />
                {meta.variables.length > 0 && (
                  <div className="flex gap-1 mt-1 flex-wrap">
                    {meta.variables.map(v => (
                      <button key={v} onClick={() => updateLocal(a.id, { messageTemplate: (a.messageTemplate || '') + ' ' + v })}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${borderCol} ${textSub} hover:text-primary hover:border-primary/50 transition-colors`}>
                        {v}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Image */}
              <div>
                <label className={labelCls}><ImageIcon size={12} /> Imagem (opcional)</label>
                {a.imageUrl ? (
                  <div className="relative inline-block">
                    <img src={a.imageUrl} alt="" className={`h-16 rounded-lg border ${borderCol} object-cover`} />
                    <button onClick={() => removeImage(a.id, a.imageUrl!)} className="absolute -top-2 -right-2 p-1 bg-red-500 text-white rounded-full"><X size={10} /></button>
                  </div>
                ) : (
                  <button onClick={() => fileRefs.current[a.id]?.click()} disabled={uploading === a.id}
                    className={`flex h-9 items-center gap-1.5 rounded-full border ${borderCol} px-3 text-xs font-semibold ${textSub} hover:border-primary/50 transition-colors`}>
                    {uploading === a.id ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Upload
                  </button>
                )}
                <input ref={el => { fileRefs.current[a.id] = el; }} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                  onChange={e => { const f = e.target.files?.[0]; if (f) handleImageUpload(a.id, f); e.target.value = ''; }} />
              </div>

              {/* Save */}
              <div className="flex items-center justify-between pt-2">
                <span className={`text-[10px] ${textSub}`}>{a.updatedAt ? `Última alteração: ${new Date(a.updatedAt).toLocaleString('pt-BR')}` : ''}</span>
                <button onClick={() => saveAutomation(a)} disabled={saving === a.id}
                  className="flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-white transition-colors hover:bg-primary/90 disabled:opacity-60">
                  {saving === a.id ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Salvar
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
