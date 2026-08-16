import React, { useState, useEffect, useMemo } from 'react';
import {
  Building2, Save, Mail, Phone, MapPin, Globe, Users, Calendar,
  Clock, Briefcase, DollarSign, Bell,
  Plus, Trash2, X, Check, AlertCircle, Shield, Loader2,
  Upload, Image as ImageIcon, Eye,
  Palette, RefreshCw, MessageSquare
} from 'lucide-react';
import { CustomDropdown } from '../components/CustomDropdown';
import { Modal } from '../components/ui/Modal';
import { uploadImageFileToStorage } from '../lib/storage';
import { generateAndUploadPWAIcons } from '../lib/pwaIconGenerator';
import { CompanySettings, HRSettings, FinancialSettings, ProjectSettings, NotificationSettings, TeamMember, RolePermission, PermissionMatrix as StoredPermissionMatrix, TipCommissionPolicy } from '../types';
import { useAppData } from '../hooks/useAppData';
import { saveAppSettings, saveRolePermissions } from '../lib/dataService';
import { usePasswordConfirm } from '../components/PasswordConfirmModal';
import { useToast } from '../components/Toast';
import {
  PERMISSION_ACTIONS,
  PERMISSION_MODULES,
  PERMISSION_ROLES,
  ROLE_LABELS,
  createDefaultPermissionsByRole,
  hasPermission,
  normalizePermissionMatrix,
  normalizePermissionRole,
  type PermissionActionKey,
  type PermissionRole,
} from '../lib/permissions/catalog';
import {
  MOCK_HR_SETTINGS, MOCK_FINANCIAL_SETTINGS,
  MOCK_PROJECT_SETTINGS, MOCK_NOTIFICATION_SETTINGS
} from '../constants';

type SettingsTab = 'company' | 'hr' | 'financial' | 'projects' | 'notifications' | 'permissions' | 'customize';

interface SettingsProps {
  company: CompanySettings;
  setCompany: (c: CompanySettings) => void;
}

const TABS: { id: SettingsTab; label: string; icon: React.ElementType }[] = [
  { id: 'company', label: 'Empresa', icon: Building2 },
  { id: 'hr', label: 'RH', icon: Users },
  { id: 'financial', label: 'Financeiro', icon: DollarSign },
  { id: 'projects', label: 'Projetos', icon: Briefcase },
  { id: 'notifications', label: 'Notificações', icon: Bell },
  { id: 'permissions', label: 'Permissões', icon: Shield },
  { id: 'customize', label: 'Personalizar', icon: Palette },
];

const tipCommissionPolicyOptions: { value: TipCommissionPolicy; label: string }[] = [
  { value: 'exclude', label: 'Gorjeta fora da comissão' },
  { value: 'include_in_base', label: 'Gorjeta entra na base' },
  { value: 'artist_full', label: 'Gorjeta 100% tatuador' },
];

const COLOR_PRESETS: { name: string; hex: string; rgb: { DEFAULT: string; '50': string; '500': string; '600': string; '700': string } }[] = [
  { name: 'Verde', hex: '#00bf62', rgb: { DEFAULT: '0 191 98', '50': '230 249 239', '500': '0 191 98', '600': '0 168 86', '700': '0 143 73' } },
  { name: 'Azul', hex: '#3b82f6', rgb: { DEFAULT: '59 130 246', '50': '239 246 255', '500': '59 130 246', '600': '37 99 235', '700': '29 78 216' } },
  { name: 'Branco', hex: '#ffffff', rgb: { DEFAULT: '255 255 255', '50': '250 250 252', '500': '255 255 255', '600': '243 244 246', '700': '229 231 235' } },
  { name: 'Roxo', hex: '#8b5cf6', rgb: { DEFAULT: '139 92 246', '50': '245 243 255', '500': '139 92 246', '600': '124 58 237', '700': '109 40 217' } },
  { name: 'Rosa', hex: '#ec4899', rgb: { DEFAULT: '236 72 153', '50': '253 242 248', '500': '236 72 153', '600': '219 39 119', '700': '190 24 93' } },
  { name: 'Vermelho', hex: '#ef4444', rgb: { DEFAULT: '239 68 68', '50': '254 242 242', '500': '239 68 68', '600': '220 38 38', '700': '185 28 28' } },
  { name: 'Laranja', hex: '#f97316', rgb: { DEFAULT: '249 115 22', '50': '255 247 237', '500': '249 115 22', '600': '234 88 12', '700': '194 65 12' } },
  { name: 'Ambar', hex: '#f59e0b', rgb: { DEFAULT: '245 158 11', '50': '255 251 235', '500': '245 158 11', '600': '217 119 6', '700': '180 83 9' } },
  { name: 'Dourado', hex: '#f6c927', rgb: { DEFAULT: '246 201 39', '50': '255 251 235', '500': '246 201 39', '600': '220 175 20', '700': '180 140 10' } },
  { name: 'Teal', hex: '#14b8a6', rgb: { DEFAULT: '20 184 166', '50': '240 253 250', '500': '20 184 166', '600': '13 148 136', '700': '15 118 110' } },
];

type ListModalType = 'departments' | 'incomeCategories' | 'expenseCategories' | 'paymentMethods' | 'serviceTypes';

const LIST_MODAL_COPY: Record<ListModalType, { title: string; description: string; label: string; placeholder: string }> = {
  departments: {
    title: 'Adicionar departamento',
    description: 'Crie um departamento para organizar equipe, cargos e relatórios internos.',
    label: 'Nome do departamento',
    placeholder: 'Ex: Atendimento',
  },
  incomeCategories: {
    title: 'Adicionar receita',
    description: 'Crie uma categoria para classificar entradas financeiras.',
    label: 'Categoria de receita',
    placeholder: 'Ex: Sessões avulsas',
  },
  expenseCategories: {
    title: 'Adicionar despesa',
    description: 'Crie uma categoria para classificar custos e despesas.',
    label: 'Categoria de despesa',
    placeholder: 'Ex: Materiais de uso',
  },
  paymentMethods: {
    title: 'Adicionar pagamento',
    description: 'Cadastre uma forma aceita no caixa e nas rotinas financeiras.',
    label: 'Forma de pagamento',
    placeholder: 'Ex: Pix parcelado',
  },
  serviceTypes: {
    title: 'Adicionar tipo de sessão',
    description: 'Organize os tipos de sessão usados nos projetos de tatuagem.',
    label: 'Tipo de sessão',
    placeholder: 'Ex: Linha fina',
  },
};

function normalizeNotificationSettings(value?: Partial<NotificationSettings> | null): NotificationSettings {
  return {
    ...MOCK_NOTIFICATION_SETTINGS,
    ...(value || {}),
    emailAlerts: {
      ...MOCK_NOTIFICATION_SETTINGS.emailAlerts,
      ...(value?.emailAlerts || {}),
    },
    reminderDays: {
      ...MOCK_NOTIFICATION_SETTINGS.reminderDays,
      ...(value?.reminderDays || {}),
    },
    scheduledReports: {
      ...MOCK_NOTIFICATION_SETTINGS.scheduledReports,
      ...(value?.scheduledReports || {}),
      recipients: Array.isArray(value?.scheduledReports?.recipients)
        ? value.scheduledReports.recipients
        : MOCK_NOTIFICATION_SETTINGS.scheduledReports.recipients,
    },
  };
}

export const Settings: React.FC<SettingsProps> = ({ company, setCompany }) => {
  const { settings, permissions, loading, setAppSettings, setPermissions } = useAppData();
  const [activeTab, setActiveTab] = useState<SettingsTab>('company');
  const toast = useToast();
  const passwordConfirm = usePasswordConfirm();
  const [isSaving, setIsSaving] = useState(false);
  const [cnpjLoading, setCnpjLoading] = useState(false);
  const [cnpjStatus, setCnpjStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [listModal, setListModal] = useState<ListModalType | null>(null);
  const [newListValue, setNewListValue] = useState('');
  const lastLookedUpCnpj = React.useRef('');

  // Local state for editing - initialize from context if available, else use mocks
  const [hrSettings, setHrSettings] = useState<HRSettings>(() => settings?.hr || MOCK_HR_SETTINGS);
  const [finSettings, setFinSettings] = useState<FinancialSettings>(() => settings?.financial || MOCK_FINANCIAL_SETTINGS);
  const [projSettings, setProjSettings] = useState<ProjectSettings>(() => settings?.projects || MOCK_PROJECT_SETTINGS);
  const [notifSettings, setNotifSettings] = useState<NotificationSettings>(() => normalizeNotificationSettings(settings?.notifications));

  // Store initial settings to detect changes
  const initialSettingsRef = React.useRef<{
    company: CompanySettings | null;
    hr: HRSettings | null;
    fin: FinancialSettings | null;
    proj: ProjectSettings | null;
    notif: NotificationSettings | null;
  }>({ company: null, hr: null, fin: null, proj: null, notif: null });

  // Check if any settings have changed
  const hasChanges = useMemo(() => {
    const initial = initialSettingsRef.current;
    if (!initial.company) return false; // Not initialized yet
    return JSON.stringify(company) !== JSON.stringify(initial.company) ||
      JSON.stringify(hrSettings) !== JSON.stringify(initial.hr) ||
      JSON.stringify(finSettings) !== JSON.stringify(initial.fin) ||
      JSON.stringify(projSettings) !== JSON.stringify(initial.proj) ||
      JSON.stringify(notifSettings) !== JSON.stringify(initial.notif);
  }, [company, hrSettings, finSettings, projSettings, notifSettings]);

  type PermissionMatrixByRole = Record<PermissionRole, StoredPermissionMatrix>;
  const DEFAULT_PERMISSIONS = useMemo(() => createDefaultPermissionsByRole(), []);
  const [permissionsMatrix, setPermissionsMatrix] = useState<PermissionMatrixByRole>(() => createDefaultPermissionsByRole());
  const initialPermissionsRef = React.useRef<PermissionMatrixByRole | null>(null);
  const permissionsHaveChanges = useMemo(() => (
    initialPermissionsRef.current ? JSON.stringify(permissionsMatrix) !== JSON.stringify(initialPermissionsRef.current) : false
  ), [permissionsMatrix]);
  const hasAnyChanges = hasChanges || permissionsHaveChanges;

  // Track if initial sync has happened
  const hasInitializedRef = React.useRef(false);

  // Sync state with context when loaded - handles async loading
  useEffect(() => {
    // Only sync once, and only after loading is complete with valid data
    if (!loading && settings && !hasInitializedRef.current) {
      hasInitializedRef.current = true;

      // Sync company to parent via setCompany
      if (settings.company && settings.company.name) {
        setCompany(settings.company);
      }

      // Sync other settings to local state
      if (settings.hr) setHrSettings(settings.hr);
      if (settings.financial) setFinSettings(settings.financial);
      if (settings.projects) setProjSettings(settings.projects);
      setNotifSettings(normalizeNotificationSettings(settings.notifications));

      // Store initial settings for dirty detection
      initialSettingsRef.current = {
        company: settings.company || company,
        hr: settings.hr || hrSettings,
        fin: settings.financial || finSettings,
        proj: settings.projects || projSettings,
        notif: normalizeNotificationSettings(settings.notifications || notifSettings)
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, settings]);

  useEffect(() => {
    if (permissions && permissions.length > 0) {
      const newMatrix: PermissionMatrixByRole = createDefaultPermissionsByRole();
      permissions.forEach(p => {
        if (p.role && p.permissions) {
          const roleKey = normalizePermissionRole(p.role);
          newMatrix[roleKey] = normalizePermissionMatrix(roleKey, p.permissions);
        }
      });
      setPermissionsMatrix(newMatrix);
      initialPermissionsRef.current = newMatrix;
    }
  }, [permissions]);

  // Get current user
  const currentUser = React.useMemo(() => {
    const userData = localStorage.getItem('erp_current_user');
    if (userData) {
      try {
        return JSON.parse(userData) as TeamMember;
      } catch {
        return null;
      }
    }
    return null;
  }, []);
  const canManagePermissions = normalizePermissionRole(currentUser?.role) === 'ADMIN';

  // Theme — semantic tokens only (dark mode is handled by CSS variables)
  const textMain = 'text-foreground';
  const textSub = 'text-muted-foreground';
  const inputClass = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
  const labelClass = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground';
  const sectionClass = 'rounded-lg border border-border bg-card p-3 sm:p-4';
  const sectionHeaderClass = 'mb-3 flex items-center gap-2 text-sm font-bold text-foreground';
  const secondaryButtonClass = 'inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50';
  const iconButtonClass = 'inline-flex h-10 w-10 items-center justify-center rounded-full border border-input bg-card text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50';

  const activePermissionCount = useMemo(() => (
    PERMISSION_ROLES.reduce((total, role) => {
      if (role === 'ADMIN') return total;
      return total + PERMISSION_MODULES.filter(module => hasPermission(permissionsMatrix[role], module.key, 'view')).length;
    }, 0)
  ), [permissionsMatrix]);

  const enabledNotificationCount = useMemo(() => {
    const normalized = normalizeNotificationSettings(notifSettings);
    return Object.values(normalized.emailAlerts).filter(Boolean).length +
      (normalized.scheduledReports.daily ? 1 : 0) +
      (normalized.scheduledReports.weekly ? 1 : 0) +
      (normalized.scheduledReports.monthly ? 1 : 0);
  }, [notifSettings]);
  const safeNotifSettings = useMemo(() => normalizeNotificationSettings(notifSettings), [notifSettings]);

  const employerChargePercent = useMemo(() => (
    ((finSettings.taxes.inssEmployer || 0) + (finSettings.taxes.fgts || 0) + (finSettings.taxes.rat || 0) + (finSettings.taxes.terceiros || 0)) * 100
  ), [finSettings]);

  const openListModal = (type: ListModalType) => {
    setListModal(type);
    setNewListValue('');
  };

  const closeListModal = () => {
    setListModal(null);
    setNewListValue('');
  };

  const addListItem = () => {
    if (!listModal) return;
    const value = newListValue.trim();
    if (!value) {
      toast.error('Informe um nome antes de adicionar.');
      return;
    }

    const hasDuplicate = (items: string[]) => items.some(item => item.trim().toLowerCase() === value.toLowerCase());

    if (listModal === 'departments') {
      if (hasDuplicate(hrSettings.departments)) return toast.warning('Item duplicado', 'Esse departamento já existe.');
      setHrSettings({ ...hrSettings, departments: [...hrSettings.departments, value] });
    }
    if (listModal === 'incomeCategories') {
      if (hasDuplicate(finSettings.incomeCategories)) return toast.warning('Item duplicado', 'Essa categoria já existe.');
      setFinSettings({ ...finSettings, incomeCategories: [...finSettings.incomeCategories, value] });
    }
    if (listModal === 'expenseCategories') {
      if (hasDuplicate(finSettings.expenseCategories)) return toast.warning('Item duplicado', 'Essa categoria já existe.');
      setFinSettings({ ...finSettings, expenseCategories: [...finSettings.expenseCategories, value] });
    }
    if (listModal === 'paymentMethods') {
      if (hasDuplicate(finSettings.paymentMethods)) return toast.warning('Item duplicado', 'Essa forma de pagamento já existe.');
      setFinSettings({ ...finSettings, paymentMethods: [...finSettings.paymentMethods, value] });
    }
    if (listModal === 'serviceTypes') {
      if (hasDuplicate(projSettings.serviceTypes)) return toast.warning('Item duplicado', 'Esse tipo de sessão já existe.');
      setProjSettings({ ...projSettings, serviceTypes: [...projSettings.serviceTypes, value] });
    }

    closeListModal();
  };

  const renderKpi = (label: string, value: string, description: string, Icon: React.ElementType) => (
    <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
      <div className="mb-2 flex items-start justify-between gap-3">
        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
        <Icon className="h-4 w-4 text-primary" />
      </div>
      <p className="text-2xl font-bold text-foreground">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
    </div>
  );

  const renderToggleRow = (checked: boolean, onChange: (checked: boolean) => void, title: string, description?: string) => (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-border bg-muted/20 p-3 transition-colors hover:bg-muted/40">
      <span className="min-w-0">
        <span className="block text-sm font-bold text-foreground">{title}</span>
        {description && <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>}
      </span>
      <span className="relative shrink-0">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={event => onChange(event.target.checked)} />
        <span className="block h-6 w-11 rounded-full bg-muted transition-colors peer-checked:bg-primary" />
        <span className="absolute left-1 top-1 h-4 w-4 rounded-full bg-white transition-transform peer-checked:translate-x-5" />
      </span>
    </label>
  );

  const renderTagList = (items: string[], emptyText: string, onRemove: (index: number) => void, onAdd: () => void) => (
    <div className="flex flex-wrap gap-2">
      {items.length === 0 && (
        <div className="w-full rounded-lg border border-dashed border-border bg-muted/20 p-4 text-sm text-muted-foreground">
          {emptyText}
        </div>
      )}
      {items.map((item, index) => (
        <span key={`${item}-${index}`} className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border bg-muted/20 px-3 text-xs font-bold text-foreground">
          {item}
          <button type="button" onClick={() => onRemove(index)} className="text-muted-foreground transition-colors hover:text-red-500" aria-label={`Remover ${item}`}>
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      ))}
      <button type="button" onClick={onAdd} className={secondaryButtonClass}>
        <Plus className="h-4 w-4" />
        Adicionar
      </button>
    </div>
  );

  const formatCnpjInput = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 14);
    if (digits.length <= 2) return digits;
    if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
    if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
    if (digits.length <= 12) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
  };

  const cleanCnpj = (value: string) => value.replace(/\D/g, '');

  const handleCnpjLookup = React.useCallback(async (rawValue: string, force = false) => {
    const digits = cleanCnpj(rawValue);
    if (digits.length !== 14 || (!force && digits === lastLookedUpCnpj.current)) return;

    lastLookedUpCnpj.current = digits;
    setCnpjLoading(true);
    setCnpjStatus('idle');

    try {
      const response = await fetch(`https://open.cnpja.com/office/${digits}`);
      if (!response.ok) throw new Error('CNPJ não encontrado');

      const data = await response.json();
      const address = data.address;
      const street = address?.street ? `${address.street}${address.number ? `, ${address.number}` : ''}` : '';
      const district = address?.district || '';
      const cityState = [address?.city, address?.state].filter(Boolean).join(' - ');
      const zip = address?.zip ? address.zip.replace(/(\d{5})(\d{3})/, '$1-$2') : '';
      const phone = data.phones?.[0]?.number
        ? `${data.phones[0].area ? `(${data.phones[0].area}) ` : ''}${data.phones[0].number}`
        : '';

      setCompany({
        ...company,
        cnpj: formatCnpjInput(digits),
        name: data.company?.name || company.name,
        tradeName: data.alias || data.company?.name || company.tradeName,
        address: [street, district, cityState, zip].filter(Boolean).join(' - ') || company.address,
        phone: phone || company.phone,
        email: data.emails?.[0]?.address || company.email,
        businessSector: data.mainActivity?.text || company.businessSector,
      });
      setCnpjStatus('success');
      toast.success('CNPJ localizado', 'Dados da empresa preenchidos automaticamente.');
    } catch {
      lastLookedUpCnpj.current = '';
      setCnpjStatus('error');
      toast.error('CNPJ não encontrado', 'Confira o número informado e tente novamente.');
    } finally {
      setCnpjLoading(false);
    }
  }, [company, setCompany, toast]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      // 1. Save App Settings
      const results = await Promise.all([
        saveAppSettings('company', company),
        saveAppSettings('hr', hrSettings),
        saveAppSettings('financial', finSettings),
        saveAppSettings('projects', projSettings),
        saveAppSettings('notifications', notifSettings),
      ]);

      const errors = results.filter(r => !r.success);
      if (errors.length > 0) {
        throw new Error(errors[0].error || 'Erro ao salvar configurações');
      }

      // 2. Save Permissions
      // Convert matrix back to RolePermission[]
      const permissionsToSave: RolePermission[] = Object.entries(permissionsMatrix).map(([role, perms]) => ({
        id: permissions.find(p => normalizePermissionRole(p.role) === role)?.id || '', // Maintain ID if possible, though upsert handles it
        role: role as any,
        permissions: perms as RolePermission['permissions'],
        updatedAt: new Date().toISOString()
      }));

      for (const p of permissionsToSave) {
        const res = await saveRolePermissions(p);
        if (!res.success) throw new Error(res.error || `Erro ao salvar permissões de ${p.role} `);
      }

      // 3. Update Context (Optimistic or wait for refresh)
      setAppSettings({
        company,
        hr: hrSettings,
        financial: finSettings,
        projects: projSettings,
        notifications: notifSettings,
        agenda: (settings as any)?.agenda || {} as any,
      });

      initialSettingsRef.current = {
        company,
        hr: hrSettings,
        fin: finSettings,
        proj: projSettings,
        notif: notifSettings
      };
      initialPermissionsRef.current = permissionsMatrix;

      // Update permissions context
      setPermissions(permissionsToSave);

      toast.success('Todas as configurações foram salvas com sucesso!');
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || 'Erro ao salvar configurações');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCompanyChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    if (e.target.name === 'cnpj') {
      const formatted = formatCnpjInput(e.target.value);
      const digits = cleanCnpj(formatted);
      setCompany({ ...company, cnpj: formatted });
      setCnpjStatus('idle');

      if (digits.length < 14) {
        lastLookedUpCnpj.current = '';
      }

      if (digits.length === 14) {
        handleCnpjLookup(formatted);
      }
      return;
    }

    setCompany({ ...company, [e.target.name]: e.target.value });
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        toast.error('Arquivo muito grande', 'A imagem deve ter no máximo 5MB.');
        e.target.value = '';
        return;
      }

      try {
        const uploaded = await uploadImageFileToStorage(file, {
          folder: 'public',
          fileName: `company_logo_${Date.now()}_${file.name}`,
          contentType: file.type || (file.name.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : undefined),
        });

        const publicUrl = uploaded?.publicUrl;
        if (!publicUrl) {
          toast.error('Erro no upload', 'Não foi possível salvar a logo no storage.');
          return;
        }

        const updatedCompany = { ...company, logo: publicUrl };
        setCompany(updatedCompany);

        // Auto-save to database so logo persists across refreshes
        const saveResult = await saveAppSettings('company', updatedCompany);
        if (saveResult.success) {
          setAppSettings({
            company: updatedCompany,
            hr: hrSettings,
            financial: finSettings,
            projects: projSettings,
            notifications: notifSettings,
            agenda: (settings as any)?.agenda || {} as any,
          });
          toast.success('Logo atualizada', 'A logo da empresa foi salva com sucesso.');
        } else {
          toast.warning('Logo visível', 'A imagem foi carregada, mas houve erro ao salvar no banco.');
        }

        // Generate PWA icons in the background (non-blocking)
        generateAndUploadPWAIcons(publicUrl).then(result => {
          if (result) {
            toast.success('Ícones PWA atualizados', 'Os ícones do aplicativo móvel foram gerados automaticamente.');
          }
        }).catch(err => {
          console.warn('[PWA Icons] Background generation failed:', err);
        });
      } catch (error) {
        console.error('Logo upload error:', error);
        toast.error('Erro no upload', 'Falha ao carregar a imagem.');
      } finally {
        e.target.value = '';
      }
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const renderCompanyTab = () => (
    <div className="space-y-4">
      <section className={sectionClass}>
        <div className={sectionHeaderClass}>
          <Building2 className="h-4 w-4 text-primary" />
          Dados da empresa
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[160px_1fr]">
          <div className="flex justify-center lg:justify-start">
            <div className="group relative h-32 w-32 overflow-hidden rounded-lg border border-dashed border-border bg-muted/20">
              {company.logo ? (
                <img src={company.logo} alt="Logo da empresa" className="h-full w-full object-contain" />
              ) : (
                <div className="flex h-full flex-col items-center justify-center p-4 text-center">
                  <ImageIcon className="mb-2 h-6 w-6 text-muted-foreground" />
                  <span className="text-xs text-muted-foreground">Adicionar logo</span>
                </div>
              )}
              <label className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100">
                <Upload className="h-5 w-5" />
                <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className={labelClass}>Razão social</label>
              <input type="text" name="name" value={company.name} onChange={handleCompanyChange} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Nome fantasia</label>
              <input type="text" name="tradeName" value={company.tradeName || ''} onChange={handleCompanyChange} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>CNPJ</label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <input
                    type="text"
                    name="cnpj"
                    value={company.cnpj}
                    onChange={handleCompanyChange}
                    className={`${inputClass} pr-10 font-mono`}
                    placeholder="00.000.000/0000-00"
                    maxLength={18}
                    autoComplete="off"
                    data-lpignore="true"
                    data-form-type="other"
                  />
                  {cnpjLoading && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-primary" />}
                  {cnpjStatus === 'success' && !cnpjLoading && <Check className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-500" />}
                  {cnpjStatus === 'error' && !cnpjLoading && <AlertCircle className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-red-500" />}
                </div>
                <button type="button" onClick={() => handleCnpjLookup(company.cnpj, true)} disabled={cnpjLoading || cleanCnpj(company.cnpj).length !== 14} className={secondaryButtonClass}>
                  {cnpjLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  Buscar
                </button>
              </div>
              {cnpjStatus === 'error' && <p className="mt-1 text-xs text-red-500">CNPJ não encontrado.</p>}
            </div>
            <div>
              <label className={labelClass}>Inscrição estadual</label>
              <input type="text" name="stateRegistration" value={company.stateRegistration || ''} onChange={handleCompanyChange} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Regime tributário</label>
              <CustomDropdown
                value={company.taxRegime || ''}
                onChange={v => setCompany({ ...company, taxRegime: v as CompanySettings['taxRegime'] })}
                options={[
                  { value: '', label: 'Selecione...' },
                  { value: 'mei', label: 'MEI' },
                  { value: 'simples', label: 'Simples Nacional' },
                  { value: 'lucro_presumido', label: 'Lucro Presumido' },
                  { value: 'lucro_real', label: 'Lucro Real' }
                ]}
              />
            </div>
            <div>
              <label className={labelClass}>Ramo de atividade</label>
              <input type="text" name="businessSector" value={company.businessSector || ''} onChange={handleCompanyChange} className={inputClass} />
            </div>
          </div>
        </div>
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>
          <Mail className="h-4 w-4 text-primary" />
          Contato e presença digital
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className={labelClass}>E-mail</label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input type="email" name="email" value={company.email} onChange={handleCompanyChange} className={`${inputClass} pl-9`} />
            </div>
          </div>
          <div>
            <label className={labelClass}>Telefone</label>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input type="text" name="phone" value={company.phone} onChange={handleCompanyChange} className={`${inputClass} pl-9`} />
            </div>
          </div>
          <div className="md:col-span-2">
            <label className={labelClass}>Endereço</label>
            <div className="relative">
              <MapPin className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input type="text" name="address" value={company.address} onChange={handleCompanyChange} className={`${inputClass} pl-9`} />
            </div>
          </div>
          <div>
            <label className={labelClass}>Website</label>
            <div className="relative">
              <Globe className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input type="url" name="website" value={company.website || ''} onChange={handleCompanyChange} className={`${inputClass} pl-9`} placeholder="https://" />
            </div>
          </div>
        </div>
      </section>
    </div>
  );

  const renderHRTab = () => (
    <div className="space-y-4">
      <section className={sectionClass}>
        <div className={sectionHeaderClass}>
          <Clock className="h-4 w-4 text-primary" />
          Jornada de trabalho
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className={labelClass}>Horas por dia</label>
            <input type="number" value={hrSettings.workdayHours} onChange={e => setHrSettings({ ...hrSettings, workdayHours: +e.target.value })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Horas por semana</label>
            <input type="number" value={hrSettings.weeklyHours} onChange={e => setHrSettings({ ...hrSettings, weeklyHours: +e.target.value })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Intervalo em minutos</label>
            <input type="number" value={hrSettings.lunchBreakMinutes} onChange={e => setHrSettings({ ...hrSettings, lunchBreakMinutes: +e.target.value })} className={inputClass} />
          </div>
        </div>
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>
          <Calendar className="h-4 w-4 text-primary" />
          Banco de horas
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="md:col-span-2">
            {renderToggleRow(
              hrSettings.timeBank.enabled,
              checked => setHrSettings({ ...hrSettings, timeBank: { ...hrSettings.timeBank, enabled: checked } }),
              'Banco de horas ativo',
              'Controla saldo, tolerância e regra de horas extras.'
            )}
          </div>
          <div>
            <label className={labelClass}>Máximo acumulado em horas</label>
            <input type="number" value={hrSettings.timeBank.maxAccumulatedHours} onChange={e => setHrSettings({ ...hrSettings, timeBank: { ...hrSettings.timeBank, maxAccumulatedHours: +e.target.value } })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Período de compensação</label>
            <CustomDropdown
              value={hrSettings.timeBank.compensationPeriod}
              onChange={v => setHrSettings({ ...hrSettings, timeBank: { ...hrSettings.timeBank, compensationPeriod: v as HRSettings['timeBank']['compensationPeriod'] } })}
              options={[
                { value: 'monthly', label: 'Mensal' },
                { value: 'quarterly', label: 'Trimestral' },
                { value: 'semester', label: 'Semestral' },
                { value: 'annual', label: 'Anual' }
              ]}
            />
          </div>
          <div>
            <label className={labelClass}>Tolerância de atraso em minutos</label>
            <input type="number" value={hrSettings.timeBank.toleranceMinutes} onChange={e => setHrSettings({ ...hrSettings, timeBank: { ...hrSettings.timeBank, toleranceMinutes: +e.target.value } })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Tratamento de hora extra</label>
            <CustomDropdown
              value={hrSettings.timeBank.overtimeAction}
              onChange={v => setHrSettings({ ...hrSettings, timeBank: { ...hrSettings.timeBank, overtimeAction: v as HRSettings['timeBank']['overtimeAction'] } })}
              options={[
                { value: 'compensate', label: 'Compensar em folga' },
                { value: 'pay', label: 'Pagar em folha' },
                { value: 'choose', label: 'Escolher por caso' }
              ]}
            />
          </div>
        </div>
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>
          <Calendar className="h-4 w-4 text-primary" />
          Férias
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className={labelClass}>Acúmulo mensal em dias</label>
            <input type="number" step="0.5" value={hrSettings.vacation.monthlyAccrual} onChange={e => setHrSettings({ ...hrSettings, vacation: { ...hrSettings.vacation, monthlyAccrual: +e.target.value } })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Máximo anual em dias</label>
            <input type="number" value={hrSettings.vacation.maxDays} onChange={e => setHrSettings({ ...hrSettings, vacation: { ...hrSettings.vacation, maxDays: +e.target.value } })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Antecedência mínima em dias</label>
            <input type="number" value={hrSettings.vacation.minAdvanceRequestDays} onChange={e => setHrSettings({ ...hrSettings, vacation: { ...hrSettings.vacation, minAdvanceRequestDays: +e.target.value } })} className={inputClass} />
          </div>
          <div className="md:col-span-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {renderToggleRow(
              hrSettings.vacation.allowSplit,
              checked => setHrSettings({ ...hrSettings, vacation: { ...hrSettings.vacation, allowSplit: checked } }),
              'Permitir fracionamento',
              'Libera divisão das férias em partes.'
            )}
            {renderToggleRow(
              hrSettings.vacation.allowSellDays,
              checked => setHrSettings({ ...hrSettings, vacation: { ...hrSettings.vacation, allowSellDays: checked } }),
              'Permitir abono pecuniário',
              'Permite venda de dias de férias.'
            )}
          </div>
          {hrSettings.vacation.allowSellDays && (
            <div>
              <label className={labelClass}>Máximo de dias para venda</label>
              <input type="number" value={hrSettings.vacation.maxSellDays} onChange={e => setHrSettings({ ...hrSettings, vacation: { ...hrSettings.vacation, maxSellDays: +e.target.value } })} className={inputClass} />
            </div>
          )}
        </div>
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>
          <Users className="h-4 w-4 text-primary" />
          Departamentos
        </div>
        {renderTagList(
          hrSettings.departments,
          'Nenhum departamento cadastrado.',
          index => setHrSettings({ ...hrSettings, departments: hrSettings.departments.filter((_, itemIndex) => itemIndex !== index) }),
          () => openListModal('departments')
        )}
      </section>
    </div>
  );

  const renderFinancialTab = () => (
    <div className="space-y-4">
      <section className={sectionClass}>
        <div className={sectionHeaderClass}>
          <DollarSign className="h-4 w-4 text-primary" />
          Encargos do empregador
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div>
            <label className={labelClass}>INSS patronal (%)</label>
            <input type="number" step="0.01" value={(finSettings.taxes.inssEmployer * 100).toFixed(1)} onChange={e => setFinSettings({ ...finSettings, taxes: { ...finSettings.taxes, inssEmployer: +e.target.value / 100 } })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>FGTS (%)</label>
            <input type="number" step="0.01" value={(finSettings.taxes.fgts * 100).toFixed(1)} onChange={e => setFinSettings({ ...finSettings, taxes: { ...finSettings.taxes, fgts: +e.target.value / 100 } })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>RAT (%)</label>
            <input type="number" step="0.01" value={(finSettings.taxes.rat * 100).toFixed(1)} onChange={e => setFinSettings({ ...finSettings, taxes: { ...finSettings.taxes, rat: +e.target.value / 100 } })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Terceiros (%)</label>
            <input type="number" step="0.01" value={(finSettings.taxes.terceiros * 100).toFixed(1)} onChange={e => setFinSettings({ ...finSettings, taxes: { ...finSettings.taxes, terceiros: +e.target.value / 100 } })} className={inputClass} />
          </div>
        </div>
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>Comissões e gorjetas</div>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className={labelClass}>Gorjeta no repasse</label>
            <CustomDropdown
              value={finSettings.tipCommissionPolicy || 'exclude'}
              onChange={value => setFinSettings({ ...finSettings, tipCommissionPolicy: value as TipCommissionPolicy })}
              options={tipCommissionPolicyOptions}
            />
          </div>
        </div>
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>Categorias de receita</div>
        {renderTagList(
          finSettings.incomeCategories,
          'Nenhuma categoria de receita cadastrada.',
          index => setFinSettings({ ...finSettings, incomeCategories: finSettings.incomeCategories.filter((_, itemIndex) => itemIndex !== index) }),
          () => openListModal('incomeCategories')
        )}
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>Categorias de despesa</div>
        {renderTagList(
          finSettings.expenseCategories,
          'Nenhuma categoria de despesa cadastrada.',
          index => setFinSettings({ ...finSettings, expenseCategories: finSettings.expenseCategories.filter((_, itemIndex) => itemIndex !== index) }),
          () => openListModal('expenseCategories')
        )}
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>Formas de pagamento</div>
        {renderTagList(
          finSettings.paymentMethods,
          'Nenhuma forma de pagamento cadastrada.',
          index => setFinSettings({ ...finSettings, paymentMethods: finSettings.paymentMethods.filter((_, itemIndex) => itemIndex !== index) }),
          () => openListModal('paymentMethods')
        )}
      </section>
    </div>
  );

  const renderProjectsTab = () => (
    <div className="space-y-4">
      <section className={sectionClass}>
        <div className={sectionHeaderClass}>
          <Briefcase className="h-4 w-4 text-primary" />
          Status de projeto
        </div>
        <div className="space-y-2">
          {projSettings.projectStatuses.map((status, i) => (
            <div key={status.id} className="flex items-center gap-3 rounded-lg border border-border bg-muted/20 p-2">
              <input type="color" aria-label={`Cor de ${status.label}`} value={status.color} onChange={e => {
                const updated = [...projSettings.projectStatuses];
                updated[i] = { ...status, color: e.target.value };
                setProjSettings({ ...projSettings, projectStatuses: updated });
              }} className="h-9 w-9 cursor-pointer rounded-md border border-input bg-background" />
              <input type="text" value={status.label} onChange={e => {
                const updated = [...projSettings.projectStatuses];
                updated[i] = { ...status, label: e.target.value };
                setProjSettings({ ...projSettings, projectStatuses: updated });
              }} className={inputClass} />
              <button onClick={() => setProjSettings({ ...projSettings, projectStatuses: projSettings.projectStatuses.filter((_, idx) => idx !== i) })}
                className={iconButtonClass} aria-label={`Remover ${status.label}`}>
                <Trash2 className="h-4 w-4 text-red-500" />
              </button>
            </div>
          ))}
          <button onClick={() => setProjSettings({ ...projSettings, projectStatuses: [...projSettings.projectStatuses, { id: Date.now().toString(), label: 'Novo Status', color: '#6366f1' }] })}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-full border border-dashed border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted">
            <Plus className="h-4 w-4" /> Adicionar status
          </button>
        </div>
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>Tipos de sessão</div>
        {renderTagList(
          projSettings.serviceTypes,
          'Nenhum tipo de sessão cadastrado.',
          index => setProjSettings({ ...projSettings, serviceTypes: projSettings.serviceTypes.filter((_, itemIndex) => itemIndex !== index) }),
          () => openListModal('serviceTypes')
        )}
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>
          <Clock className="h-4 w-4 text-primary" />
          SLA de orçamento e projeto
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className={labelClass}>Resposta ao orçamento em horas</label>
            <input type="number" value={projSettings.defaultSLA.responseTimeHours}
              onChange={e => setProjSettings({ ...projSettings, defaultSLA: { ...projSettings.defaultSLA, responseTimeHours: +e.target.value } })}
              className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Revisão do projeto em horas</label>
            <input type="number" value={projSettings.defaultSLA.resolutionTimeHours}
              onChange={e => setProjSettings({ ...projSettings, defaultSLA: { ...projSettings.defaultSLA, resolutionTimeHours: +e.target.value } })}
              className={inputClass} />
          </div>
        </div>
      </section>
    </div>
  );

  const renderNotificationsTab = () => (
    <div className="space-y-4">
      <section className={sectionClass}>
        <div className={sectionHeaderClass}>
          <Bell className="h-4 w-4 text-primary" />
          Alertas por e-mail
        </div>
        <div className="space-y-3">
          {[
            { key: 'contractExpiring', label: 'Contrato expirando' },
            { key: 'paymentDue', label: 'Pagamento pendente' },
            { key: 'vacationRequest', label: 'Solicitação de férias' },
            { key: 'evaluationDue', label: 'Avaliação pendente' },
            { key: 'goalProgress', label: 'Progresso de metas' },
          ].map(item => (
            <React.Fragment key={item.key}>
              {renderToggleRow(
                Boolean(safeNotifSettings.emailAlerts[item.key as keyof typeof safeNotifSettings.emailAlerts]),
                checked => setNotifSettings({
                  ...safeNotifSettings,
                  emailAlerts: { ...safeNotifSettings.emailAlerts, [item.key]: checked },
                }),
                item.label
              )}
            </React.Fragment>
          ))}
        </div>
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>Dias de antecedência para lembretes</div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className={labelClass}>Contrato expirando</label>
            <input type="number" value={safeNotifSettings.reminderDays.contractExpiring}
              onChange={e => setNotifSettings({
                ...safeNotifSettings,
                reminderDays: { ...safeNotifSettings.reminderDays, contractExpiring: +e.target.value },
              })}
              className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Pagamento pendente</label>
            <input type="number" value={safeNotifSettings.reminderDays.paymentDue}
              onChange={e => setNotifSettings({
                ...safeNotifSettings,
                reminderDays: { ...safeNotifSettings.reminderDays, paymentDue: +e.target.value },
              })}
              className={inputClass} />
          </div>
        </div>
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>Relatórios agendados</div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {[
            { key: 'daily', label: 'Diário' },
            { key: 'weekly', label: 'Semanal' },
            { key: 'monthly', label: 'Mensal' },
          ].map(item => (
            <React.Fragment key={item.key}>
              {renderToggleRow(
                Boolean(safeNotifSettings.scheduledReports[item.key as keyof Pick<typeof safeNotifSettings.scheduledReports, 'daily' | 'weekly' | 'monthly'>]),
                checked => setNotifSettings({
                  ...safeNotifSettings,
                  scheduledReports: { ...safeNotifSettings.scheduledReports, [item.key]: checked },
                }),
                item.label
              )}
            </React.Fragment>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-border bg-muted/20 p-4">
        <div className="flex items-start gap-3">
          <MessageSquare className="mt-0.5 h-4 w-4 text-primary" />
          <p className="text-sm text-muted-foreground">
            As notificações push agora são gerenciadas em <strong className="font-bold text-foreground">Comercial → Notificações</strong>.
          </p>
        </div>
      </section>
    </div>
  );

  const togglePermission = (role: PermissionRole, moduleKey: string, action: PermissionActionKey) => {
    // Admin sempre tem acesso total, não pode ser alterado
    if (role === 'ADMIN') return;
    if (!canManagePermissions) {
      toast.error('Acesso negado', 'Apenas Admin pode alterar a matriz de permissões.');
      return;
    }

    setPermissionsMatrix(prev => {
      const module = PERMISSION_MODULES.find(item => item.key === moduleKey);
      const currentModule = (prev[role][moduleKey] && typeof prev[role][moduleKey] === 'object')
        ? prev[role][moduleKey] as Record<string, boolean>
        : {};
      const nextValue = !hasPermission(prev[role], moduleKey, action);
      let nextModule = { ...currentModule, [action]: nextValue };

      if (module && action === 'view' && !nextValue) {
        nextModule = Object.fromEntries(module.actions.map(moduleAction => [moduleAction, false]));
      }
      if (action !== 'view' && nextValue) {
        nextModule.view = true;
      }

      return {
        ...prev,
        [role]: {
          ...prev[role],
          [moduleKey]: nextModule
        }
      };
    });
  };

  const toggleAllForRole = async (role: PermissionRole, value: boolean) => {
    if (role === 'ADMIN') return;
    if (!canManagePermissions) {
      toast.error('Acesso negado', 'Apenas Admin pode alterar a matriz de permissões.');
      return;
    }

    if (!currentUser || !currentUser.password) {
      toast.error('Usuário não autenticado.');
      return;
    }

    const action = value ? 'Conceder acesso total' : 'Revogar todos os acessos';
    const ok = await passwordConfirm({
      title: `${action} - ${ROLE_LABELS[role]}`,
      message: `Esta ação irá ${value ? 'conceder acesso a todas as ações' : 'revogar acesso a todas as ações'} para o cargo "${ROLE_LABELS[role]}".`,
      action: 'Confirmar',
      currentUserPassword: currentUser.password
    });

    if (ok) {
      setPermissionsMatrix(prev => ({
        ...prev,
        [role]: Object.fromEntries(PERMISSION_MODULES.map(module => [
          module.key,
          Object.fromEntries(module.actions.map(permissionAction => [permissionAction, value]))
        ]))
      }));
    }
  };

  const resetPermissions = async () => {
    if (!canManagePermissions) {
      toast.error('Acesso negado', 'Apenas Admin pode restaurar a matriz de permissões.');
      return;
    }

    if (!currentUser || !currentUser.password) {
      toast.error('Usuário não autenticado.');
      return;
    }

    const ok = await passwordConfirm({
      title: 'Restaurar permissões padrão',
      message: 'Esta ação irá sobrescrever todas as permissões customizadas e restaurar aos valores padrão do sistema.',
      action: 'Confirmar',
      currentUserPassword: currentUser.password
    });

    if (ok) {
      setPermissionsMatrix(DEFAULT_PERMISSIONS);
    }
  };

  // --- Customize Tab ---
  const [activeColor, setActiveColor] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('erp_primary_color');
      if (saved) {
        const parsed = JSON.parse(saved);
        const match = COLOR_PRESETS.find(p => p.rgb.DEFAULT === parsed.DEFAULT);
        return match?.hex || '#00bf62';
      }
    } catch { }
    return '#00bf62';
  });

  const applyColor = (preset: typeof COLOR_PRESETS[number]) => {
    const root = document.documentElement.style;
    root.setProperty('--primary', preset.rgb.DEFAULT);
    root.setProperty('--primary-50', preset.rgb['50']);
    root.setProperty('--primary-500', preset.rgb['500']);
    root.setProperty('--primary-600', preset.rgb['600']);
    root.setProperty('--primary-700', preset.rgb['700']);
    localStorage.setItem('erp_primary_color', JSON.stringify(preset.rgb));
    setActiveColor(preset.hex);
  };

  const renderCustomizeTab = () => (
    <div className="space-y-4">
      <section className={sectionClass}>
        <div className={sectionHeaderClass}>
          <Palette className="h-4 w-4 text-primary" />
          Cor primária
        </div>
        <p className="mb-4 text-xs text-muted-foreground">
          Escolha a cor que será aplicada em todo o sistema: ícones, botões, indicadores e destaques.
        </p>
        <div className="grid grid-cols-5 gap-4 sm:grid-cols-10">
          {COLOR_PRESETS.map(preset => {
            const isActive = activeColor === preset.hex;
            return (
              <button
                key={preset.hex}
                onClick={() => applyColor(preset)}
                className="flex flex-col items-center gap-1.5 group"
                title={preset.name}
              >
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-full border-2 transition-all duration-200
                    ${isActive
                      ? 'scale-110 border-background ring-2 ring-offset-2 ring-offset-background'
                      : 'border-transparent group-hover:scale-105'
                    }`}
                  style={{
                    backgroundColor: preset.hex,
                    ['--tw-ring-color' as any]: isActive ? preset.hex : undefined,
                  }}
                >
                  {isActive && <Check size={18} className="text-white" strokeWidth={3} />}
                </div>
                <span className={`text-[10px] font-bold ${isActive ? textMain : textSub} transition-colors`}>
                  {preset.name}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className={sectionClass}>
        <div className={sectionHeaderClass}>Preview</div>
        <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
              <Palette size={20} className="text-primary" />
            </div>
            <div>
              <p className="text-sm font-bold text-foreground">Cor primária aplicada</p>
              <p className="text-xs text-muted-foreground">Veja como os elementos ficam com a cor selecionada</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="px-3 py-1.5 bg-primary text-white rounded-full text-xs font-bold">Botão Primário</span>
            <span className="px-3 py-1.5 bg-primary/10 text-primary border border-primary/30 rounded-full text-xs font-bold">Botão Secundário</span>
            <span className="rounded-full border border-border px-3 py-1.5 text-xs font-bold text-muted-foreground">Botão Neutro</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-2 flex-1 rounded-full bg-primary/20">
              <div className="h-full w-3/4 rounded-full bg-primary transition-all" />
            </div>
            <span className="text-xs font-bold text-primary">75%</span>
          </div>
        </div>
      </section>
    </div>
  );

  const renderPermissionsTab = () => {
    const sections = [...new Set(PERMISSION_MODULES.map(p => p.section))];

    return (
      <div className="space-y-4">
        <section className={sectionClass}>
          <div className={sectionHeaderClass}>
            <Eye className="h-4 w-4 text-primary" />
            Escopo de dados
          </div>
          <p className="mb-4 text-xs text-muted-foreground">
            Defina se vendedores e suporte podem ver todos os dados ou apenas os próprios registros.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${company.dataScoping === 'own_only' || !company.dataScoping ? 'border-primary bg-primary/5' : 'border-border bg-muted/20 hover:bg-muted/40'}`}>
              <input
                type="radio"
                name="dataScoping"
                value="own_only"
                checked={!company.dataScoping || company.dataScoping === 'own_only'}
                onChange={() => setCompany({ ...company, dataScoping: 'own_only' })}
                className="mt-1 text-primary focus:ring-primary"
              />
              <div>
                <span className="block text-sm font-bold text-foreground">Apenas próprios</span>
                <span className="text-xs text-muted-foreground">Vê apenas leads e clientes atribuídos a ele.</span>
              </div>
            </label>

            <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${company.dataScoping === 'view_all_edit_own' ? 'border-primary bg-primary/5' : 'border-border bg-muted/20 hover:bg-muted/40'}`}>
              <input
                type="radio"
                name="dataScoping"
                value="view_all_edit_own"
                checked={company.dataScoping === 'view_all_edit_own'}
                onChange={() => setCompany({ ...company, dataScoping: 'view_all_edit_own' })}
                className="mt-1 text-primary focus:ring-primary"
              />
              <div>
                <span className="block text-sm font-bold text-foreground">Ver tudo / editar próprios</span>
                <span className="text-xs text-muted-foreground">Consulta todos os leads, mas edita apenas os próprios.</span>
              </div>
            </label>
          </div>
        </section>

        <section className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="flex items-center gap-2 text-amber-500 text-sm">
            <AlertCircle size={16} />
            <span className="font-medium">Admin gerencia permissões. Manager pode editar configurações operacionais, mas não altera esta matriz.</span>
          </div>
        </section>

        <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div>
            <h3 className="text-sm font-bold text-foreground">Matriz de permissões</h3>
            <p className="text-xs text-muted-foreground">{activePermissionCount} acessos ativos fora do perfil Admin.</p>
          </div>
          <button type="button" onClick={resetPermissions} disabled={!canManagePermissions} className={secondaryButtonClass}>
            <RefreshCw className="h-4 w-4" />
            Restaurar padrões
          </button>
        </div>

        <div className="hidden overflow-hidden rounded-lg border border-border bg-card lg:block">
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/20">
                  <th className="sticky left-0 z-10 bg-muted/20 px-4 py-3 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Módulo / ação</th>
                  {PERMISSION_ROLES.map(role => (
                    <th key={role} className="min-w-[120px] px-4 py-3 text-center text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <div className="flex flex-col items-center gap-1">
                        <span>{ROLE_LABELS[role]}</span>
                        {role !== 'ADMIN' && (
                          <div className="flex gap-1">
                            <button onClick={() => toggleAllForRole(role, true)} disabled={!canManagePermissions}
                              className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-600 hover:bg-emerald-500/25">
                              Todos
                            </button>
                            <button onClick={() => toggleAllForRole(role, false)} disabled={!canManagePermissions}
                              className="rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-bold text-red-500 hover:bg-red-500/25">
                              Nenhum
                            </button>
                          </div>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sections.map(section => (
                  <React.Fragment key={section}>
                    <tr className="bg-muted/20">
                      <td colSpan={PERMISSION_ROLES.length + 1} className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {section}
                      </td>
                    </tr>
                    {PERMISSION_MODULES.filter(p => p.section === section).flatMap(module => (
                      module.actions.map((action, actionIndex) => (
                        <tr key={`${module.key}-${action}`} className="border-b border-border transition-colors hover:bg-muted/20">
                          <td className="sticky left-0 bg-card px-4 py-3">
                            <div className={actionIndex === 0 ? 'font-bold text-foreground' : 'pl-4 text-sm text-muted-foreground'}>
                              {actionIndex === 0 ? module.label : PERMISSION_ACTIONS[action].label}
                            </div>
                            {actionIndex === 0 ? (
                              <p className="text-xs font-normal text-muted-foreground">{module.path}</p>
                            ) : (
                              <p className="pl-4 text-xs text-muted-foreground">{PERMISSION_ACTIONS[action].description}</p>
                            )}
                          </td>
                          {PERMISSION_ROLES.map(role => (
                            <td key={role} className="px-4 py-3 text-center">
                              <div className="flex justify-center">
                                {role === 'ADMIN' ? (
                                  <Check size={18} className="text-emerald-500" />
                                ) : (
                                  <input
                                    type="checkbox"
                                    disabled={!canManagePermissions}
                                    checked={hasPermission(permissionsMatrix[role], module.key, action)}
                                    onChange={() => togglePermission(role, module.key, action)}
                                    className="h-4 w-4 cursor-pointer rounded text-primary"
                                  />
                                )}
                              </div>
                            </td>
                          ))}
                        </tr>
                      ))
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-3 lg:hidden">
          {PERMISSION_ROLES.map(role => (
            <section key={role} className={sectionClass}>
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-foreground">{ROLE_LABELS[role]}</h3>
                  <p className="text-xs text-muted-foreground">
                    {role === 'ADMIN'
                      ? 'Acesso total fixo.'
                      : `${PERMISSION_MODULES.filter(module => hasPermission(permissionsMatrix[role], module.key, 'view')).length} de ${PERMISSION_MODULES.length} módulos liberados.`}
                  </p>
                </div>
                {role !== 'ADMIN' && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => toggleAllForRole(role, true)} disabled={!canManagePermissions} className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-600">
                      Todos
                    </button>
                    <button type="button" onClick={() => toggleAllForRole(role, false)} disabled={!canManagePermissions} className="rounded-full bg-red-500/15 px-3 py-1 text-xs font-bold text-red-500">
                      Nenhum
                    </button>
                  </div>
                )}
              </div>
              <div className="space-y-3">
                {sections.map(section => (
                  <div key={`${role}-${section}`} className="rounded-lg border border-border bg-muted/20 p-3">
                    <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{section}</p>
                    <div className="space-y-2">
                      {PERMISSION_MODULES.filter(module => module.section === section).map(module => (
                        <div key={`${role}-${module.key}`} className="rounded-lg bg-card px-3 py-2">
                          <div className="mb-2 flex items-center justify-between gap-3">
                            <span className="text-sm font-bold text-foreground">{module.label}</span>
                            {role === 'ADMIN' ? (
                              <Check className="h-4 w-4 text-emerald-500" />
                            ) : (
                              <label className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                                Ver
                                <input
                                  type="checkbox"
                                  disabled={!canManagePermissions}
                                  checked={hasPermission(permissionsMatrix[role], module.key, 'view')}
                                  onChange={() => togglePermission(role, module.key, 'view')}
                                  className="h-4 w-4 cursor-pointer rounded text-primary"
                                />
                              </label>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {module.actions.filter(action => action !== 'view').map(action => (
                              <label key={`${role}-${module.key}-${action}`} className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-1 text-[10px] font-bold text-muted-foreground">
                                {PERMISSION_ACTIONS[action].label}
                                {role === 'ADMIN' ? (
                                  <Check className="h-3 w-3 text-emerald-500" />
                                ) : (
                                  <input
                                    type="checkbox"
                                    disabled={!canManagePermissions}
                                    checked={hasPermission(permissionsMatrix[role], module.key, action)}
                                    onChange={() => togglePermission(role, module.key, action)}
                                    className="h-3 w-3 cursor-pointer rounded text-primary"
                                  />
                                )}
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Configurações</h1>
          <p className="text-sm text-muted-foreground">Empresa, RH, financeiro, notificações e personalização</p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving || !hasAnyChanges}
          className={`inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${
            isSaving || !hasAnyChanges
              ? 'cursor-not-allowed bg-muted text-muted-foreground'
              : 'bg-primary text-white hover:bg-primary/90'
          }`}
        >
          {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {isSaving ? 'Salvando...' : 'Salvar'}
        </button>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {renderKpi('Empresa', company.cnpj ? 'CNPJ ok' : 'Pendente', company.tradeName || company.name || 'Cadastro principal', Building2)}
        {renderKpi('Permissões', String(activePermissionCount), 'Acessos ativos fora do Admin', Shield)}
        {renderKpi('Notificações', String(enabledNotificationCount), 'Alertas e relatórios ativos', Bell)}
        {renderKpi('Encargos', `${employerChargePercent.toFixed(1)}%`, 'Soma dos encargos patronais', DollarSign)}
      </div>

      <div className="mb-4 max-w-full overflow-x-auto">
        <nav className="inline-flex min-w-max rounded-full border border-input bg-muted/20 p-1">
          {TABS.map(tab => {
            const TabIcon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-bold transition-colors ${
                  isActive
                    ? 'bg-primary text-white'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <TabIcon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-0 md:pr-1">
        <div className="space-y-5">
          {activeTab === 'company' && renderCompanyTab()}
          {activeTab === 'hr' && renderHRTab()}
          {activeTab === 'financial' && renderFinancialTab()}
          {activeTab === 'projects' && renderProjectsTab()}
          {activeTab === 'notifications' && renderNotificationsTab()}
          {activeTab === 'permissions' && renderPermissionsTab()}
          {activeTab === 'customize' && renderCustomizeTab()}
        </div>
      </div>

      <Modal
        open={Boolean(listModal)}
        onClose={closeListModal}
        title={listModal ? LIST_MODAL_COPY[listModal].title : 'Adicionar item'}
        description={listModal ? LIST_MODAL_COPY[listModal].description : undefined}
        icon={<div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Plus className="h-5 w-5" /></div>}
        size="sm"
        footer={
          <>
            <button type="button" onClick={closeListModal} className="h-11 flex-1 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted">
              Cancelar
            </button>
            <button type="button" onClick={addListItem} className="h-11 flex-1 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90">
              Adicionar
            </button>
          </>
        }
      >
        {listModal && (
          <div>
            <label className={labelClass}>{LIST_MODAL_COPY[listModal].label}</label>
            <input
              value={newListValue}
              onChange={event => setNewListValue(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') addListItem();
              }}
              className={inputClass}
              placeholder={LIST_MODAL_COPY[listModal].placeholder}
              autoFocus
            />
          </div>
        )}
      </Modal>
    </div>
  );
};
