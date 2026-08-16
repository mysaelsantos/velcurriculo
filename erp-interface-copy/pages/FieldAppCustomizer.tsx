import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CalendarDays,
  Check,
  Copy,
  LayoutGrid,
  Loader2,
  Lock,
  Palette,
  Save,
  Smartphone,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useStoreCustomization, uploadStoreAsset } from '../hooks/useStoreCustomization';
import { CustomDropdown } from '../components/CustomDropdown';
import { ResponsivePhonePreview, RESPONSIVE_PHONE_IFRAME_STYLE } from '../components/ResponsivePhonePreview';
import { buildHashAppUrl, copyTextToClipboard } from '../lib/appLinks';
import { TeamMember } from '../types';
import {
  AdvancedFieldGroup,
  BackgroundBuilder,
  ChecklistItem,
  CustomizerControlDefinition,
  FeatureToggleCard,
  ImpactBadges,
  PresetAction,
  PresetPicker,
  SmartChecklist,
  TabManager,
} from '../components/customizer/PracticalControls';

type Category = 'overview' | 'appearance' | 'navigation' | 'agenda' | 'commissions' | 'smart' | 'pwa' | 'permissions';

const CATEGORIES: { key: Category; label: string; description: string; icon: React.ElementType }[] = [
  { key: 'overview', label: 'Pronto', description: 'Checklist, presets e próximos ajustes antes de publicar.', icon: Sparkles },
  { key: 'appearance', label: 'Aparência', description: 'Identidade visual, logo, cor e fundo da interface dos profissionais.', icon: Palette },
  { key: 'navigation', label: 'Navegação', description: 'Abas, ordem, nomes e comportamento do rodapé do app.', icon: LayoutGrid },
  { key: 'agenda', label: 'Agenda', description: 'Recursos de agendamento, folgas e exibição da rotina.', icon: CalendarDays },
  { key: 'commissions', label: 'Comissões', description: 'Exibição financeira, detalhes e adiantamentos.', icon: Sparkles },
  { key: 'smart', label: 'Inteligência', description: 'Alertas operacionais, próxima ação e privacidade.', icon: Bell },
  { key: 'pwa', label: 'PWA', description: 'Nome, ícone, cores e instalação do app.', icon: Smartphone },
  { key: 'permissions', label: 'Permissões', description: 'Limites de acesso por perfil e informações sensíveis.', icon: Lock },
];

const DEFAULTS: Record<string, string> = {
  'barber_app.pwa.name': 'App do Profissional',
  'barber_app.pwa.short_name': 'Profissional',
  'barber_app.pwa.theme_color': '#00BF62',
  'barber_app.pwa.background_color': '#0a0a0a',
  'barber_app.pwa.install_prompt_enabled': 'true',
  'barber_app.theme.primary': '#00BF62',
  'barber_app.theme.background': 'linear-gradient(180deg, #0a0a0a 0%, #111111 48%, #09090b 100%)',
  'barber_app.navbar.default_tab': 'today',
  'barber_app.navbar.show_labels': 'true',
  'barber_app.navbar.tab_today_visible': 'true',
  'barber_app.navbar.tab_agenda_visible': 'true',
  'barber_app.navbar.tab_tasks_visible': 'false',
  'barber_app.navbar.tab_goals_visible': 'false',
  'barber_app.navbar.tab_quotes_visible': 'true',
  'barber_app.navbar.tab_profile_visible': 'true',
  'barber_app.navbar.tab_today_label': 'Hoje',
  'barber_app.navbar.tab_agenda_label': 'Agenda',
  'barber_app.navbar.tab_tasks_label': 'Tarefas',
  'barber_app.navbar.tab_goals_label': 'Metas',
  'barber_app.navbar.tab_quotes_label': 'Orçamentos',
  'barber_app.navbar.tab_profile_label': 'Perfil',
  'barber_app.navbar.tab_order': '["today","agenda","quotes","profile"]',
  'barber_app.attendance.auto_create_comanda': 'true',
  'barber_app.agenda.allow_create_appointment': 'true',
  'barber_app.agenda.allow_breaks': 'true',
  'barber_app.agenda.default_range': 'day',
  'barber_app.agenda.show_free_slots': 'true',
  'barber_app.agenda.show_period_stats': 'true',
  'barber_app.commissions.enabled': 'true',
  'barber_app.commissions.show_details': 'true',
  'barber_app.commissions.allow_advance_request': 'false',
  'barber_app.permissions.show_financial_values': 'false',
  'barber_app.permissions.own_agenda_only': 'true',
  'barber_app.permissions.attendant_access': 'true',
  'barber_app.smart.next_action': 'true',
  'barber_app.smart.day_alerts': 'true',
  'barber_app.smart.return_suggestion': 'true',
  'barber_app.smart.privacy_mode': 'false',
};

const CONTROL_MAP: CustomizerControlDefinition[] = [
  { key: 'theme.primary', label: 'Cor principal', category: 'appearance', description: 'Afeta botões, navegação e destaques.', impact: ['agenda', 'perfil', 'pwa'], status: 'connected' },
  { key: 'theme.background', label: 'Fundo da interface', category: 'appearance', description: 'Afeta o app inteiro do profissional.', impact: ['app'], status: 'connected' },
  { key: 'navbar.tab_order', label: 'Ordem das abas', category: 'navigation', description: 'Controla a navegação inferior.', impact: ['rodapé'], status: 'connected' },
  { key: 'agenda.allow_create_appointment', label: 'Novo agendamento', category: 'agenda', description: 'Controla atalhos e criação manual.', impact: ['hoje', 'agenda'], status: 'connected' },
  { key: 'agenda.allow_breaks', label: 'Criar folga', category: 'agenda', description: 'Controla bloqueios de agenda pelo app.', impact: ['hoje'], status: 'connected' },
  { key: 'commissions.enabled', label: 'Comissões', category: 'commissions', description: 'Controla área financeira de comissões.', impact: ['perfil'], status: 'connected' },
  { key: 'smart.privacy_mode', label: 'Modo privacidade', category: 'smart', description: 'Mascara valores sensíveis no app.', impact: ['hoje', 'perfil'], status: 'connected' },
  { key: 'pwa.name', label: 'Nome do app', category: 'pwa', description: 'Aparece no banner de instalação e manifest.', impact: ['pwa'], status: 'connected' },
];

const TABS = [
  { key: 'today', defaultLabel: 'Hoje' },
  { key: 'agenda', defaultLabel: 'Agenda' },
  { key: 'quotes', defaultLabel: 'Orçamentos' },
  { key: 'profile', defaultLabel: 'Perfil' },
];

const PRESETS: PresetAction[] = [
  {
    id: 'recommended',
    label: 'Recomendado VINNX',
    description: 'Operação enxuta com hoje, agenda, orçamentos e comissão própria resumida.',
    values: {
      'theme.primary': '#00BF62',
      'theme.background': 'linear-gradient(180deg, #0a0a0a 0%, #111111 48%, #09090b 100%)',
      'navbar.tab_order': '["today","agenda","quotes","profile"]',
      'navbar.tab_tasks_visible': 'false',
      'navbar.tab_goals_visible': 'false',
      'navbar.tab_quotes_visible': 'true',
      'agenda.allow_create_appointment': 'true',
      'agenda.allow_breaks': 'true',
      'agenda.show_free_slots': 'true',
      'agenda.show_period_stats': 'true',
      'commissions.enabled': 'true',
      'commissions.show_details': 'true',
      'permissions.show_financial_values': 'false',
    },
  },
  {
    id: 'simple',
    label: 'Operação simples',
    description: 'Mostra rotina, agenda, orçamentos e perfil. Bom para equipes pequenas.',
    values: {
      'navbar.tab_order': '["today","agenda","quotes","profile"]',
      'navbar.tab_tasks_visible': 'false',
      'navbar.tab_goals_visible': 'false',
      'navbar.tab_quotes_visible': 'true',
      'agenda.show_period_stats': 'false',
      'commissions.show_details': 'false',
      'smart.day_alerts': 'true',
    },
  },
  {
    id: 'premium',
    label: 'Estúdio premium',
    description: 'Fundo mais sofisticado e fluxo completo de agenda, orçamento e perfil.',
    values: {
      'theme.primary': '#D4AF37',
      'pwa.theme_color': '#D4AF37',
      'theme.background': 'linear-gradient(180deg, #080808 0%, #15120b 48%, #080808 100%)',
      'navbar.tab_order': '["today","agenda","quotes","profile"]',
      'navbar.tab_tasks_visible': 'false',
      'navbar.tab_goals_visible': 'false',
      'navbar.tab_quotes_visible': 'true',
      'smart.next_action': 'true',
    },
  },
  {
    id: 'restricted',
    label: 'Financeiro restrito',
    description: 'Mantém operação ativa, mas oculta valores e detalhes financeiros.',
    values: {
      'permissions.show_financial_values': 'false',
      'commissions.show_details': 'false',
      'commissions.allow_advance_request': 'false',
      'smart.privacy_mode': 'true',
    },
  },
  {
    id: 'attendant',
    label: 'Atendente enxuto',
    description: 'Foco em agenda e orçamentos, sem comissões detalhadas.',
    values: {
      'permissions.attendant_access': 'true',
      'permissions.show_financial_values': 'false',
      'commissions.enabled': 'false',
      'navbar.tab_tasks_visible': 'false',
      'navbar.tab_goals_visible': 'false',
      'navbar.tab_quotes_visible': 'true',
    },
  },
];

const primaryButtonClass = 'inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50';

export function FieldAppCustomizer(_props: { currentUser?: TeamMember | null; [key: string]: unknown }) {
  const { settings, saveSettings, isSaving } = useStoreCustomization();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [active, setActive] = useState<Category>('overview');
  const [hasChanges, setHasChanges] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [uploading, setUploading] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    setDraft({ ...DEFAULTS, ...settings });
  }, [settings]);

  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage({ type: 'technician-customizer-preview', draft }, window.location.origin);
  }, [draft]);

  const previewSrc = useMemo(
    () => `${window.location.origin}${window.location.pathname}#/profissional?preview=1&as=technician`,
    [],
  );
  const appLink = useMemo(() => buildHashAppUrl('/profissional'), []);

  const get = (key: string, fallback = '') => draft[`barber_app.${key}`] ?? DEFAULTS[`barber_app.${key}`] ?? fallback;
  const set = (key: string, value: string) => {
    setDraft((prev) => ({ ...prev, [`barber_app.${key}`]: value }));
    setHasChanges(true);
  };
  const setMany = (values: Record<string, string>) => {
    setDraft((prev) => {
      const next = { ...prev };
      Object.entries(values).forEach(([key, value]) => {
        next[`barber_app.${key}`] = value;
      });
      return next;
    });
    setHasChanges(true);
  };

  const save = async () => {
    const entries = Object.entries(draft)
      .filter(([key]) => key.startsWith('barber_app.'))
      .map(([key, value]) => ({ key, value }));
    await saveSettings(entries);
    setHasChanges(false);
  };

  const copyAppLink = async () => {
    await copyTextToClipboard(appLink);
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 1800);
  };

  const uploadIcon = async (file?: File | null) => {
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadStoreAsset(file, 'technician-app');
      set('pwa.icon', url);
      set('branding.logo', url);
    } finally {
      setUploading(false);
    }
  };

  const orderedTabs = useMemo(() => {
    const fallbackOrder = TABS.map((tab) => tab.key);
    let order = fallbackOrder;
    try {
      const parsed = JSON.parse(get('navbar.tab_order', DEFAULTS['barber_app.navbar.tab_order']));
      if (Array.isArray(parsed) && parsed.length) order = parsed.map((item) => item === 'create' ? 'tasks' : String(item));
    } catch { /* use fallback */ }
    return [...TABS].sort((a, b) => {
      const ai = order.indexOf(a.key);
      const bi = order.indexOf(b.key);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });
  }, [draft]);

  const managedTabs = orderedTabs.map((tab) => ({
    key: tab.key,
    defaultLabel: tab.defaultLabel,
    label: get(`navbar.tab_${tab.key}_label`, tab.defaultLabel),
    visible: get(`navbar.tab_${tab.key}_visible`, 'true') !== 'false',
  }));

  useEffect(() => {
    const visible = managedTabs.filter((tab) => tab.visible);
    const defaultTab = get('navbar.default_tab', 'today');
    if (visible.length && !visible.some((tab) => tab.key === defaultTab)) {
      set('navbar.default_tab', visible[0].key);
    }
  }, [managedTabs]);

  const checklist: ChecklistItem[] = [
    {
      id: 'identity',
      label: 'Identidade pronta',
      description: get('pwa.name') && get('theme.primary') ? 'Nome e cor principal configurados.' : 'Defina nome e cor principal.',
      done: Boolean(get('pwa.name') && get('theme.primary')),
      actionLabel: 'Ajustar aparência',
      target: 'appearance',
    },
    {
      id: 'navigation',
      label: 'Navegação válida',
      description: managedTabs.filter((tab) => tab.visible).length >= 2 ? 'Rodapé tem abas suficientes.' : 'Mantenha pelo menos duas abas visíveis.',
      done: managedTabs.filter((tab) => tab.visible).length >= 2,
      actionLabel: 'Revisar abas',
      target: 'navigation',
    },
    {
      id: 'agenda',
      label: 'Agenda operacional',
      description: get('agenda.allow_create_appointment') !== 'false' || get('agenda.allow_breaks') !== 'false' ? 'Ações principais liberadas.' : 'Novo agendamento e folga estão bloqueados.',
      done: get('agenda.allow_create_appointment') !== 'false' || get('agenda.allow_breaks') !== 'false',
      actionLabel: 'Configurar agenda',
      target: 'agenda',
    },
    {
      id: 'commissions',
      label: 'Financeiro coerente',
      description: get('permissions.show_financial_values', 'false') === 'false' ? 'Financeiro amplo oculto por padrão.' : 'Valores financeiros amplos liberados por configuração.',
      done: get('permissions.show_financial_values', 'false') === 'false',
      actionLabel: 'Revisar comissões',
      target: 'commissions',
    },
    {
      id: 'pwa',
      label: 'PWA instalável',
      description: get('pwa.name') && get('pwa.short_name') ? 'Nome longo e curto preenchidos.' : 'Preencha nome e nome curto do app.',
      done: Boolean(get('pwa.name') && get('pwa.short_name')),
      actionLabel: 'Configurar PWA',
      target: 'pwa',
    },
    {
      id: 'permissions',
      label: 'Permissões revisadas',
      description: 'Financeiro, agenda própria e acesso de atendente têm controle explícito.',
      done: ['permissions.show_financial_values', 'permissions.own_agenda_only', 'permissions.attendant_access'].every((key) => get(key) !== ''),
      actionLabel: 'Revisar permissões',
      target: 'permissions',
    },
  ];

  const renderActivePanel = () => {
    const current = CATEGORIES.find((category) => category.key === active) ?? CATEGORIES[0];
    const CurrentIcon = current.icon;
    const controls = CONTROL_MAP.filter((control) => control.category === active);

    return (
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CurrentIcon className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-bold text-foreground">{current.label}</h3>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{current.description}</p>
          </div>
          <ImpactBadges items={controls.flatMap((control) => control.impact).slice(0, 4)} />
        </div>

        {active === 'overview' && (
          <div className="space-y-4">
            <SmartChecklist title="Checklist do app do profissional" items={checklist} onSelect={(target) => setActive(target as Category)} />
            <PresetPicker title="Presets da interface" presets={PRESETS} onApply={setMany} />
          </div>
        )}

        {active === 'appearance' && (
          <div className="space-y-4">
            <SectionSurface title="Identidade" defaultOpen>
              <TextControl label="Nome da interface" value={get('pwa.name', 'App do Profissional')} onChange={(v) => set('pwa.name', v)} impact={['pwa', 'banner']} />
              <ColorControl label="Cor principal" value={get('theme.primary', '#00BF62')} onChange={(v) => { set('theme.primary', v); set('pwa.theme_color', v); }} impact={['botões', 'agenda', 'perfil']} />
            </SectionSurface>
            <BackgroundBuilder value={get('theme.background', DEFAULTS['barber_app.theme.background'])} onChange={(v) => set('theme.background', v)} />
            <SectionSurface title="Logo / Ícone">
              <UploadControl value={get('branding.logo')} uploading={uploading} onUpload={uploadIcon} />
            </SectionSurface>
          </div>
        )}

        {active === 'navigation' && (
          <div className="space-y-4">
            <FeatureToggleCard
              label="Mostrar nomes nas abas"
              description="Exibe o texto abaixo dos ícones no rodapé do app."
              checked={get('navbar.show_labels', 'true') !== 'false'}
              onChange={(v) => set('navbar.show_labels', String(v))}
              impact={['rodapé']}
            />
            <TabManager
              tabs={managedTabs}
              defaultTab={get('navbar.default_tab', 'today')}
              onToggle={(key, visible) => set(`navbar.tab_${key}_visible`, String(visible))}
              onLabelChange={(key, label) => set(`navbar.tab_${key}_label`, label)}
              onDefaultChange={(key) => set('navbar.default_tab', key)}
              onMove={(from, to) => {
                const next = [...orderedTabs];
                const [moved] = next.splice(from, 1);
                next.splice(to, 0, moved);
                set('navbar.tab_order', JSON.stringify(next.map((tab) => tab.key)));
              }}
            />
          </div>
        )}

        {active === 'agenda' && (
          <div className="space-y-3">
            <FeatureToggleCard label="Permitir novo agendamento" description="Mostra os atalhos de criação manual no app do profissional." checked={get('agenda.allow_create_appointment', 'true') !== 'false'} onChange={(v) => set('agenda.allow_create_appointment', String(v))} impact={['hoje', 'agenda']} />
            <FeatureToggleCard label="Permitir criar folga" description="Libera o bloqueio rápido de horários pelo profissional." checked={get('agenda.allow_breaks', 'true') !== 'false'} onChange={(v) => set('agenda.allow_breaks', String(v))} impact={['hoje']} />
            <FeatureToggleCard label="Criar comanda ao iniciar" description="Ao iniciar um atendimento, cria a comanda automaticamente quando necessário." checked={get('attendance.auto_create_comanda', 'true') !== 'false'} onChange={(v) => set('attendance.auto_create_comanda', String(v))} impact={['atendimento', 'comanda']} />
            <SectionSurface title="Exibição da agenda">
              <SelectControl label="Período padrão" value={get('agenda.default_range', 'day')} onChange={(v) => set('agenda.default_range', v)} options={[['day', 'Dia'], ['week', 'Semana'], ['month', 'Mês']]} />
              <InlineToggle label="Mostrar horários livres" checked={get('agenda.show_free_slots', 'true') !== 'false'} onChange={(v) => set('agenda.show_free_slots', String(v))} />
              <InlineToggle label="Mostrar resumo do período" checked={get('agenda.show_period_stats', 'true') !== 'false'} onChange={(v) => set('agenda.show_period_stats', String(v))} />
            </SectionSurface>
          </div>
        )}

        {active === 'commissions' && (
          <div className="space-y-3">
            <FeatureToggleCard label="Mostrar área de comissões" description="Controla o menu financeiro e os números de comissão no app." checked={get('commissions.enabled', 'true') !== 'false'} onChange={(v) => set('commissions.enabled', String(v))} impact={['perfil']} />
            <FeatureToggleCard label="Mostrar detalhes por sessão" description="Permite abrir a lista detalhada de comissões, sessões e deduções." checked={get('commissions.show_details', 'true') !== 'false'} onChange={(v) => set('commissions.show_details', String(v))} impact={['perfil']} />
            <FeatureToggleCard label="Permitir solicitar adiantamento" description="Exibe a intenção de adiantamento quando a rotina financeira estiver habilitada." checked={get('commissions.allow_advance_request', 'false') === 'true'} onChange={(v) => set('commissions.allow_advance_request', String(v))} impact={['perfil']} />
          </div>
        )}

        {active === 'smart' && (
          <div className="space-y-3">
            <FeatureToggleCard label="Próxima melhor ação" description="Mostra o próximo atendimento ou ação importante no topo do dia." checked={get('smart.next_action', 'true') !== 'false'} onChange={(v) => set('smart.next_action', String(v))} impact={['hoje']} />
            <FeatureToggleCard label="Radar do dia" description="Exibe alertas operacionais como atendimento em andamento e agenda confirmada." checked={get('smart.day_alerts', 'true') !== 'false'} onChange={(v) => set('smart.day_alerts', String(v))} impact={['hoje']} />
            <FeatureToggleCard label="Sugerir retorno após concluir" description="Mantém o fluxo de avaliação/retorno ao finalizar um atendimento." checked={get('smart.return_suggestion', 'true') !== 'false'} onChange={(v) => set('smart.return_suggestion', String(v))} impact={['atendimento']} />
            <FeatureToggleCard label="Modo privacidade" description="Mascara valores financeiros por padrão mesmo quando o usuário tem permissão." checked={get('smart.privacy_mode', 'false') === 'true'} onChange={(v) => set('smart.privacy_mode', String(v))} impact={['hoje', 'perfil']} />
          </div>
        )}

        {active === 'pwa' && (
          <div className="space-y-3">
            <SectionSurface title="Identidade do app" defaultOpen>
              <TextControl label="Nome PWA" value={get('pwa.name', 'App do Profissional')} onChange={(v) => set('pwa.name', v)} impact={['instalação']} />
              <TextControl label="Nome curto" value={get('pwa.short_name', 'Profissional')} onChange={(v) => set('pwa.short_name', v)} impact={['ícone']} />
            </SectionSurface>
            <SectionSurface title="Cores e instalação">
              <ColorControl label="Cor do navegador" value={get('pwa.theme_color', '#00BF62')} onChange={(v) => set('pwa.theme_color', v)} impact={['pwa']} />
              <ColorControl label="Cor de fundo" value={get('pwa.background_color', '#0a0a0a')} onChange={(v) => set('pwa.background_color', v)} impact={['splash']} />
              <InlineToggle label="Banner de instalação" checked={get('pwa.install_prompt_enabled', 'true') !== 'false'} onChange={(v) => set('pwa.install_prompt_enabled', String(v))} />
            </SectionSurface>
          </div>
        )}

        {active === 'permissions' && (
          <div className="space-y-3">
            <FeatureToggleCard label="Mostrar valores financeiros" description="Quando desligado, comissões e valores aparecem mascarados." checked={get('permissions.show_financial_values', 'false') !== 'false'} onChange={(v) => set('permissions.show_financial_values', String(v))} impact={['hoje', 'perfil']} />
            <FeatureToggleCard label="Profissional vê somente própria agenda" description="Filtra a rotina para o profissional autenticado." checked={get('permissions.own_agenda_only', 'true') !== 'false'} onChange={(v) => set('permissions.own_agenda_only', String(v))} impact={['agenda']} />
            <FeatureToggleCard label="Atendente pode usar app" description="Permite acesso operacional para usuários de atendimento." checked={get('permissions.attendant_access', 'true') !== 'false'} onChange={(v) => set('permissions.attendant_access', String(v))} impact={['acesso']} />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Personalizar App do Profissional</h1>
          <p className="text-sm text-muted-foreground">Interface interna dos profissionais, permissões, preview e PWA.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasChanges && (
            <span className="inline-flex h-10 items-center gap-2 rounded-full border border-amber-500/25 bg-amber-500/15 px-3 text-xs font-bold text-amber-500">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Não salvo
            </span>
          )}
          <button
            type="button"
            onClick={copyAppLink}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted"
            title={appLink}
          >
            {linkCopied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
            {linkCopied ? 'Copiado' : 'Copiar link'}
          </button>
          <button type="button" onClick={save} disabled={!hasChanges || isSaving} className={primaryButtonClass}>
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {isSaving ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </div>

      <div className="grid min-h-0 gap-4 xl:grid-cols-[220px_minmax(0,1fr)_450px]">
        <aside className="rounded-lg border border-border bg-card p-2">
          <nav className="grid grid-cols-2 gap-1 sm:grid-cols-4 xl:flex xl:flex-col">
            {CATEGORIES.map((category) => {
              const Icon = category.icon;
              const selected = active === category.key;
              return (
                <button
                  key={category.key}
                  type="button"
                  onClick={() => setActive(category.key)}
                  className={`flex h-11 items-center justify-start gap-2.5 rounded-lg px-3 text-left text-sm font-bold transition-colors ${
                    selected ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${selected ? 'text-primary' : ''}`} />
                  <span className="truncate">{category.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <section className="min-w-0 rounded-lg border border-border bg-card p-3 sm:p-4">
          {renderActivePanel()}
        </section>

        <ResponsivePhonePreview>
          <iframe
            ref={iframeRef}
            src={previewSrc}
            className="block border-0 bg-background"
            style={RESPONSIVE_PHONE_IFRAME_STYLE}
            title="Preview App do Profissional"
            onLoad={() => iframeRef.current?.contentWindow?.postMessage({ type: 'technician-customizer-preview', draft }, window.location.origin)}
          />
        </ResponsivePhonePreview>
      </div>
    </div>
  );
}

function SectionSurface({ title, defaultOpen = false, children }: { title: string; defaultOpen?: boolean; children: React.ReactNode }) {
  return (
    <AdvancedFieldGroup title={title} defaultOpen={defaultOpen}>
      {children}
    </AdvancedFieldGroup>
  );
}

function UploadControl({ value, uploading, onUpload }: { value: string; uploading: boolean; onUpload: (file?: File | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="grid gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted-foreground">Arquivo da marca</p>
        <p className="mt-0.5 truncate text-[11px] text-muted-foreground/80">{value || 'Nenhum arquivo selecionado'}</p>
      </div>
      <div className="flex items-center gap-3">
        {value && <img src={value} className="h-10 w-10 rounded-md border border-border object-cover" alt="" />}
        <button type="button" onClick={() => inputRef.current?.click()} className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted">
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          {uploading ? 'Enviando...' : 'Escolher'}
        </button>
        <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={(event) => onUpload(event.target.files?.[0])} />
      </div>
    </div>
  );
}

function TextControl({ label, value, onChange, impact = [] }: { label: string; value: string; onChange: (value: string) => void; impact?: string[] }) {
  return (
    <label className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(180px,260px)] sm:items-center sm:gap-4">
      <span className="space-y-1">
        <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
        <ImpactBadges items={impact} />
      </span>
      <input value={value} onChange={(event) => onChange(event.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary" />
    </label>
  );
}

function ColorControl({ label, value, onChange, impact = [] }: { label: string; value: string; onChange: (value: string) => void; impact?: string[] }) {
  return (
    <label className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4">
      <span className="space-y-1">
        <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
        <ImpactBadges items={impact} />
      </span>
      <div className="flex items-center gap-2">
        <span className="font-mono text-[11px] text-muted-foreground">{value}</span>
        <input type="color" value={value} onChange={(event) => onChange(event.target.value)} className="h-10 w-12 rounded-md border border-input bg-background p-1" />
      </div>
    </label>
  );
}

function InlineToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <button type="button" aria-pressed={checked} onClick={() => onChange(!checked)} className={`relative h-7 w-12 rounded-full transition ${checked ? 'bg-primary' : 'bg-muted'}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition ${checked ? 'left-6' : 'left-1'}`} />
      </button>
    </div>
  );
}

function SelectControl({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: [string, string][] }) {
  return (
    <div className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(180px,260px)] sm:items-center sm:gap-4">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
      <CustomDropdown
        value={value}
        onChange={onChange}
        options={options.map(([optionValue, text]) => ({ value: optionValue, label: text }))}
      />
    </div>
  );
}
