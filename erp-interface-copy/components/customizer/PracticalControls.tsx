import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Eye,
  GripVertical,
  Info,
  Search,
  Share2,
  Sparkles,
} from 'lucide-react';
import { CustomDropdown } from '../CustomDropdown';

export type CustomizerControlDefinition = {
  key: string;
  label: string;
  category: string;
  description: string;
  impact: string[];
  status: 'connected' | 'advanced' | 'needs-review';
  validate?: (value: string, allSettings: Record<string, string>) => string | null;
};

export type ChecklistItem = {
  id: string;
  label: string;
  description: string;
  done: boolean;
  actionLabel?: string;
  target?: string;
};

export function getChecklistScore(items: ChecklistItem[]) {
  if (!items.length) return 0;
  return Math.round((items.filter((item) => item.done).length / items.length) * 100);
}

export function SmartChecklist({
  title,
  items,
  onSelect,
}: {
  title: string;
  items: ChecklistItem[];
  onSelect?: (target: string) => void;
}) {
  const score = getChecklistScore(items);
  const pending = items.filter((item) => !item.done);

  return (
    <section className="rounded-lg border border-border bg-muted/20 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-bold text-foreground">{title}</h3>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {pending.length ? `${pending.length} ajuste(s) para deixar pronto.` : 'Tudo essencial está configurado.'}
          </p>
        </div>
        <div className="min-w-[116px]">
          <div className="mb-1 flex items-center justify-between text-[11px] font-bold text-muted-foreground">
            <span>Pronto</span>
            <span>{score}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-background">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${score}%` }} />
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-2 md:grid-cols-2">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => item.target && onSelect?.(item.target)}
            className="flex min-h-[74px] items-start gap-3 rounded-md border border-border/70 bg-background/50 p-3 text-left transition-colors hover:border-primary/40 hover:bg-muted/30"
          >
            <span
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                item.done ? 'border-primary bg-primary text-primary-foreground' : 'border-amber-500/50 text-amber-400'
              }`}
            >
              {item.done ? <Check className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold text-foreground">{item.label}</span>
              <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{item.description}</span>
              {!item.done && item.actionLabel && (
                <span className="mt-2 inline-flex text-[11px] font-bold text-primary">{item.actionLabel}</span>
              )}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function ImpactBadge({ children }: { children: React.ReactNode; key?: React.Key }) {
  return (
    <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">
      {children}
    </span>
  );
}

export function ImpactBadges({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((item) => <ImpactBadge key={item}>{item}</ImpactBadge>)}
    </div>
  );
}

export type PresetAction = {
  id: string;
  label: string;
  description: string;
  values: Record<string, string>;
};

export function PresetPicker({
  title = 'Presets',
  presets,
  onApply,
}: {
  title?: string;
  presets: PresetAction[];
  onApply: (values: Record<string, string>) => void;
}) {
  return (
    <section className="rounded-lg border border-border bg-muted/20 p-4">
      <div className="mb-3 flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-bold text-foreground">{title}</h3>
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => onApply(preset.values)}
            className="rounded-md border border-border/70 bg-background/50 p-3 text-left transition-colors hover:border-primary/40 hover:bg-muted/30"
          >
            <span className="block text-xs font-bold text-foreground">{preset.label}</span>
            <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{preset.description}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function FeatureToggleCard({
  label,
  description,
  checked,
  onChange,
  impact = [],
  disabled,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  impact?: string[];
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`flex w-full items-start justify-between gap-4 rounded-md border p-3 text-left transition-colors ${
        checked ? 'border-primary/40 bg-primary/10' : 'border-border bg-background/50 hover:bg-muted/30'
      } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
    >
      <span className="min-w-0">
        <span className="block text-sm font-bold text-foreground">{label}</span>
        <span className="mt-1 block text-xs leading-5 text-muted-foreground">{description}</span>
        <span className="mt-2 block">
          <ImpactBadges items={impact} />
        </span>
      </span>
      <span className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition ${checked ? 'bg-primary' : 'bg-muted'}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition ${checked ? 'left-6' : 'left-1'}`} />
      </span>
    </button>
  );
}

export function AdvancedFieldGroup({
  title = 'Avançado',
  description,
  children,
  defaultOpen = false,
}: {
  title?: string;
  description?: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-muted/10">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30"
      >
        <span>
          <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{title}</span>
          {description && <span className="mt-1 block text-[11px] text-muted-foreground/80">{description}</span>}
        </span>
        <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${open ? '' : '-rotate-90'}`} />
      </button>
      {open && <div className="divide-y divide-border/60 border-t border-border/70">{children}</div>}
    </section>
  );
}

const BACKGROUND_PRESETS = [
  {
    id: 'classic',
    label: 'Escuro clássico',
    description: 'Fundo preto limpo, ideal para operação diária.',
    value: 'linear-gradient(180deg, #0a0a0a 0%, #111111 48%, #09090b 100%)',
  },
  {
    id: 'premium',
    label: 'Premium',
    description: 'Base escura com profundidade e destaque elegante.',
    value: 'linear-gradient(180deg, #080808 0%, #15120b 48%, #080808 100%)',
  },
  {
    id: 'neutral',
    label: 'Neutro limpo',
    description: 'Menos contraste, bom para leitura prolongada.',
    value: 'linear-gradient(180deg, #111113 0%, #18181b 52%, #0f0f10 100%)',
  },
  {
    id: 'contrast',
    label: 'Alto contraste',
    description: 'Mais legível em telas com brilho baixo.',
    value: 'linear-gradient(180deg, #000000 0%, #0f172a 52%, #020617 100%)',
  },
];

export function BackgroundBuilder({
  value,
  onChange,
  advancedLabel = 'CSS livre do fundo',
}: {
  value: string;
  onChange: (value: string) => void;
  advancedLabel?: string;
}) {
  const [base, setBase] = useState('#0a0a0a');
  const [accent, setAccent] = useState('#111111');

  const applyBuilder = (nextBase = base, nextAccent = accent) => {
    onChange(`linear-gradient(180deg, ${nextBase} 0%, ${nextAccent} 52%, ${nextBase} 100%)`);
  };

  return (
    <div className="space-y-3">
      <section className="rounded-lg border border-border bg-muted/20 p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground">Fundo da interface</h3>
            <p className="mt-1 text-xs text-muted-foreground">Escolha um preset ou monte o fundo sem escrever CSS.</p>
          </div>
          <div className="h-10 w-16 rounded-md border border-border" style={{ background: value }} />
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          {BACKGROUND_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChange(preset.value)}
              className="rounded-md border border-border/70 bg-background/50 p-3 text-left transition-colors hover:border-primary/40 hover:bg-muted/30"
            >
              <span className="flex items-center gap-2">
                <span className="h-5 w-8 rounded border border-border" style={{ background: preset.value }} />
                <span className="text-xs font-bold text-foreground">{preset.label}</span>
              </span>
              <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{preset.description}</span>
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <label className="rounded-md border border-border bg-background/50 p-3">
            <span className="block text-[11px] font-bold uppercase text-muted-foreground">Cor base</span>
            <div className="mt-2 flex items-center gap-2">
              <input
                type="color"
                value={base}
                onChange={(event) => {
                  setBase(event.target.value);
                  applyBuilder(event.target.value, accent);
                }}
                className="h-9 w-11 bg-transparent"
              />
              <span className="font-mono text-xs text-muted-foreground">{base}</span>
            </div>
          </label>
          <label className="rounded-md border border-border bg-background/50 p-3">
            <span className="block text-[11px] font-bold uppercase text-muted-foreground">Profundidade</span>
            <div className="mt-2 flex items-center gap-2">
              <input
                type="color"
                value={accent}
                onChange={(event) => {
                  setAccent(event.target.value);
                  applyBuilder(base, event.target.value);
                }}
                className="h-9 w-11 bg-transparent"
              />
              <span className="font-mono text-xs text-muted-foreground">{accent}</span>
            </div>
          </label>
        </div>
      </section>

      <AdvancedFieldGroup title="Avançado" description="Use apenas se precisar colar um CSS específico.">
        <label className="block px-4 py-3">
          <span className="mb-1.5 block text-xs font-medium text-muted-foreground">{advancedLabel}</span>
          <textarea
            value={value}
            onChange={(event) => onChange(event.target.value)}
            rows={3}
            className="w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-xs text-foreground outline-none transition-colors focus:border-primary"
          />
        </label>
      </AdvancedFieldGroup>
    </div>
  );
}

export type ManagedTab = {
  key: string;
  label: string;
  defaultLabel: string;
  visible: boolean;
};

export function TabManager({
  tabs,
  defaultTab,
  onToggle,
  onLabelChange,
  onDefaultChange,
  onMove,
}: {
  tabs: ManagedTab[];
  defaultTab: string;
  onToggle: (key: string, visible: boolean) => void;
  onLabelChange: (key: string, label: string) => void;
  onDefaultChange: (key: string) => void;
  onMove: (from: number, to: number) => void;
}) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const visibleTabs = tabs.filter((tab) => tab.visible);

  return (
    <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
      <div>
        <h3 className="text-sm font-bold text-foreground">Abas da navegação</h3>
        <p className="mt-1 text-xs text-muted-foreground">Reordene, renomeie e escolha o que aparece no rodapé do app.</p>
      </div>
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Aba inicial</span>
        <CustomDropdown
          value={visibleTabs.some((tab) => tab.key === defaultTab) ? defaultTab : visibleTabs[0]?.key || defaultTab}
          onChange={onDefaultChange}
          options={visibleTabs.map((tab) => ({ value: tab.key, label: tab.label || tab.defaultLabel }))}
        />
      </label>

      <div className="space-y-2">
        {tabs.map((tab, index) => {
          const canHide = tab.visible ? visibleTabs.length > 2 && tab.key !== defaultTab : true;
          return (
            <div
              key={tab.key}
              draggable
              onDragStart={() => setDragFrom(index)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => {
                if (dragFrom !== null && dragFrom !== index) onMove(dragFrom, index);
                setDragFrom(null);
              }}
              onDragEnd={() => setDragFrom(null)}
              className="grid gap-2 rounded-md border border-border bg-background/50 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center"
            >
              <GripVertical className="hidden h-4 w-4 text-muted-foreground sm:block" />
              <label className="min-w-0">
                <span className="mb-1 block text-[11px] font-bold uppercase text-muted-foreground">{tab.defaultLabel}</span>
                <input
                  value={tab.label}
                  onChange={(event) => onLabelChange(tab.key, event.target.value)}
                  placeholder={tab.defaultLabel}
                  className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm text-foreground outline-none transition-colors focus:border-primary"
                />
              </label>
              <button
                type="button"
                disabled={!canHide}
                onClick={() => canHide && onToggle(tab.key, !tab.visible)}
                className={`rounded-md px-3 py-2 text-xs font-bold transition-colors ${
                  tab.visible ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
                } ${!canHide ? 'cursor-not-allowed opacity-50' : ''}`}
              >
                {tab.visible ? 'Visível' : 'Oculta'}
              </button>
            </div>
          );
        })}
      </div>
      <p className="flex items-start gap-2 text-[11px] leading-4 text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        O painel mantém pelo menos duas abas visíveis e não deixa a aba inicial ser ocultada.
      </p>
    </section>
  );
}

export function SeoPreview({
  title,
  description,
  url,
}: {
  title: string;
  description: string;
  url: string;
}) {
  const titleOk = title.length >= 50 && title.length <= 60;
  const descOk = description.length >= 120 && description.length <= 155;
  return (
    <section className="rounded-lg border border-border bg-muted/20 p-4">
      <div className="mb-3 flex items-center gap-2">
        <Search className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-bold text-foreground">Preview no Google</h3>
      </div>
      <div className="rounded-md border border-border bg-background/60 p-4">
        <p className="truncate text-[11px] text-emerald-400">{url}</p>
        <p className="mt-1 text-sm font-semibold text-blue-400">{title || 'Título da página'}</p>
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{description || 'Descrição que aparecerá nos resultados de busca.'}</p>
      </div>
      <div className="mt-3 grid gap-2 text-[11px] text-muted-foreground sm:grid-cols-2">
        <span className={titleOk ? 'text-emerald-400' : 'text-amber-400'}>{title.length}/60 no título</span>
        <span className={descOk ? 'text-emerald-400' : 'text-amber-400'}>{description.length}/155 na descrição</span>
      </div>
    </section>
  );
}

export function SharePreview({
  title,
  description,
  image,
}: {
  title: string;
  description: string;
  image?: string;
}) {
  return (
    <section className="rounded-lg border border-border bg-muted/20 p-4">
      <div className="mb-3 flex items-center gap-2">
        <Share2 className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-bold text-foreground">Preview de compartilhamento</h3>
      </div>
      <div className="overflow-hidden rounded-md border border-border bg-background/60">
        <div className="flex aspect-[1.91/1] items-center justify-center bg-muted">
          {image ? <img src={image} alt="" className="h-full w-full object-cover" /> : <Eye className="h-7 w-7 text-muted-foreground" />}
        </div>
        <div className="p-3">
          <p className="line-clamp-1 text-sm font-bold text-foreground">{title || 'Título de compartilhamento'}</p>
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{description || 'Descrição que aparece no WhatsApp e redes sociais.'}</p>
        </div>
      </div>
    </section>
  );
}
