import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  BarChart3,
  Building2,
  CalendarClock,
  CalendarDays,
  CheckCircle,
  CircleDollarSign,
  CreditCard,
  DollarSign,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  MapPin,
  MapPinned,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  PenTool,
  Search,
  ShieldCheck,
  Star,
  Store,
  Target,
  Trash2,
  TrendingUp,
  UserMinus,
  Users,
} from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { CustomDropdown } from '../components/CustomDropdown';
import { useConfirm } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import { TeamMember, Unit } from '../types';
import { useAppData } from '../context/AppDataContext';
import {
  deleteUnit,
  deleteUnitMember,
  saveUnit,
  saveUnitMember,
} from '../lib/dataService';
import { supabase } from '../lib/supabase';
import { usePermissions } from '../hooks/usePermissions';

interface UnidadesProps {
  currentUser: TeamMember | null;
  [key: string]: unknown;
}

type PageTab = 'dashboard' | 'unidades' | 'equipe' | 'permissoes' | 'indicadores';
type UnitModalTab = 'dados' | 'operacao' | 'equipe' | 'inteligencia';
type DeleteMode = 'deactivate' | 'permanent';

const STATUS_CONFIG: Record<Unit['status'], { label: string; className: string; dot: string }> = {
  active: {
    label: 'Ativa',
    className: 'border-emerald-500/25 bg-emerald-500/15 text-emerald-500',
    dot: 'bg-emerald-500',
  },
  inactive: {
    label: 'Inativa',
    className: 'border-red-500/25 bg-red-500/15 text-red-500',
    dot: 'bg-red-500',
  },
  opening: {
    label: 'Em abertura',
    className: 'border-blue-500/25 bg-blue-500/15 text-blue-500',
    dot: 'bg-blue-500',
  },
};

const TABS: { key: PageTab; label: string; icon: React.ElementType }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: BarChart3 },
  { key: 'unidades', label: 'Unidades', icon: Building2 },
  { key: 'equipe', label: 'Equipe', icon: Users },
  { key: 'permissoes', label: 'Permissões', icon: ShieldCheck },
  { key: 'indicadores', label: 'Indicadores', icon: Activity },
];

const MODAL_TABS: { key: UnitModalTab; label: string; icon: React.ElementType }[] = [
  { key: 'dados', label: 'Dados', icon: FileText },
  { key: 'operacao', label: 'Operação', icon: Store },
  { key: 'equipe', label: 'Equipe', icon: Users },
  { key: 'inteligencia', label: 'Inteligência', icon: Activity },
];

const MEMBER_ROLE_OPTIONS = [
  { value: 'manager', label: 'Gerente local', description: 'Coordena equipe, agenda e rotina da unidade.' },
  { value: 'Technician', label: 'Profissional', description: 'Atende agenda, comandas e sessões.' },
  { value: 'attendant', label: 'Atendimento', description: 'Opera balcão, clientes, agenda e comandas.' },
  { value: 'viewer', label: 'Visualização', description: 'Acompanha indicadores sem alterar cadastros.' },
];

const UNIT_STATUS_OPTIONS = [
  { value: 'active', label: 'Ativa', dot: 'bg-emerald-500' },
  { value: 'opening', label: 'Em abertura', dot: 'bg-blue-500' },
  { value: 'inactive', label: 'Inativa', dot: 'bg-red-500' },
];

const inputClass = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
const labelClass = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground';
const primaryButtonClass = 'inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButtonClass = 'inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50';

const currencyFormatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

const formatCurrency = (value: number) => currencyFormatter.format(Number.isFinite(value) ? value : 0);

const toDateKey = (value?: string) => {
  if (!value) return '';
  return value.split('T')[0];
};

const getCalendarDate = (event: { year: number; month: number; date: number }) =>
  new Date(event.year, event.month, event.date);

const getInitials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase())
    .join('') || 'UN';

export const Unidades: React.FC<UnidadesProps> = ({ currentUser }) => {
  const {
    units,
    unitMembers,
    members,
    comandas,
    transactions,
    clients,
    calendarEvents,
    subscriptions,
    services,
    products,
    permissions: contextPermissions,
    refresh,
  } = useAppData();

  const confirm = useConfirm();
  const toast = useToast();
  const { canCreate, canEdit, canDelete, canAccess } = usePermissions(currentUser, contextPermissions);
  const canCreateUnit = canCreate('/unidades');
  const canEditUnit = canEdit('/unidades');
  const canDeleteUnit = canDelete('/unidades');

  const [activeTab, setActiveTab] = useState<PageTab>('dashboard');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Unit['status']>('all');
  const [showModal, setShowModal] = useState(false);
  const [modalTab, setModalTab] = useState<UnitModalTab>('dados');
  const [editingUnit, setEditingUnit] = useState<Unit | null>(null);
  const [form, setForm] = useState<Partial<Unit>>({});
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [primaryMemberId, setPrimaryMemberId] = useState('');
  const [memberRoles, setMemberRoles] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [cnpjLoading, setCnpjLoading] = useState(false);
  const [cnpjStatus, setCnpjStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleteMode, setDeleteMode] = useState<DeleteMode>('deactivate');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const profileInputRef = useRef<HTMLInputElement>(null);
  const initialSnapshotRef = useRef('');
  const lastLookedUpCnpj = useRef('');

  const defaultForm: Partial<Unit> = {
    name: '',
    tradeName: '',
    cnpj: '',
    address: '',
    city: '',
    state: 'SP',
    zip: '',
    phone: '',
    email: '',
    managerId: '',
    managerName: '',
    status: 'active',
    maxCapacity: 6,
    operatingHours: '09:00 - 20:00',
    openingDate: '',
    notes: '',
  };

  const unitMetrics = useMemo(() => {
    const today = new Date();
    const todayKey = today.toISOString().split('T')[0];
    const nextWeek = new Date(today);
    nextWeek.setDate(today.getDate() + 7);

    return units.map(unit => {
      const closedComandas = comandas.filter(item => item.unitId === unit.id && item.status === 'closed');
      const unitTransactions = transactions.filter(item => item.unitId === unit.id);
      const unitClients = clients.filter(item => item.unitId === unit.id);
      const unitCalendar = calendarEvents.filter(item => item.unitId === unit.id);
      const unitSubscriptions = subscriptions.filter(item => item.unitId === unit.id);
      const unitLinks = unitMembers.filter(item => item.unitId === unit.id);
      const unitServices = services.filter(item =>
        item.unitId === unit.id || item.allowedUnitIds?.includes(unit.id)
      );
      const globalServices = services.filter(item => item.unitScope === 'all' || (!item.unitId && !item.unitScope));
      const unitProducts = products.filter(item => item.unitId === unit.id || !item.unitId);
      const lowStock = unitProducts.filter(item => item.active && Number(item.stock) <= Number(item.minStock || 0)).length;

      const comandaRevenue = closedComandas.reduce((sum, item) => sum + (Number(item.finalAmount) || 0), 0);
      const financialIncome = unitTransactions
        .filter(item => item.type === 'income' && item.status === 'Completed')
        .reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const expenses = unitTransactions
        .filter(item => item.type === 'expense' || item.type === 'commission')
        .reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const revenue = comandaRevenue + financialIncome;
      const profit = revenue - expenses;
      const margin = revenue > 0 ? (profit / revenue) * 100 : 0;
      const ticket = closedComandas.length > 0 ? comandaRevenue / closedComandas.length : 0;
      const uniqueComandaClients = new Set(closedComandas.map(item => item.clientId).filter(Boolean)).size;
      const professionals = unitLinks.length || new Set(closedComandas.map(item => item.technicianId).filter(Boolean)).size;
      const todayAppointments = unitCalendar.filter(item => {
        const dateKey = getCalendarDate(item).toISOString().split('T')[0];
        return dateKey === todayKey && item.status !== 'cancelled';
      }).length;
      const upcomingAppointments = unitCalendar.filter(item => {
        const eventDate = getCalendarDate(item);
        return eventDate >= today && eventDate <= nextWeek && item.status !== 'cancelled';
      }).length;
      const activeSubscriptions = unitSubscriptions.filter(item => item.status === 'active' || item.status === 'pending_payment').length;
      const overdueSubscriptions = unitSubscriptions.filter(item => item.status === 'overdue').length;
      const capacity = Math.max(Number(unit.maxCapacity) || 1, 1);
      const occupancy = Math.min(100, Math.round((todayAppointments / capacity) * 100));
      const onlineServices = [...unitServices, ...globalServices].filter(item => item.active && item.allowsOnlineBooking).length;

      const alerts: Array<{ type: 'critical' | 'warning' | 'info'; text: string }> = [];
      if (!unit.managerId && !unit.managerName) alerts.push({ type: 'warning', text: 'Sem gerente responsável definido.' });
      if (unit.status === 'active' && professionals === 0) alerts.push({ type: 'critical', text: 'Nenhum membro vinculado à unidade.' });
      if (unit.status === 'active' && margin > 0 && margin < 15) alerts.push({ type: 'warning', text: 'Margem operacional abaixo de 15%.' });
      if (unit.status === 'opening' && !unit.openingDate) alerts.push({ type: 'info', text: 'Abertura sem data prevista.' });
      if (unit.status === 'inactive' && upcomingAppointments > 0) alerts.push({ type: 'critical', text: 'Unidade inativa com agenda futura.' });
      if (unit.status === 'active' && onlineServices === 0) alerts.push({ type: 'warning', text: 'Sem sessões disponíveis para agendamento online.' });
      if (lowStock > 0) alerts.push({ type: 'info', text: `${lowStock} produto${lowStock > 1 ? 's' : ''} com estoque baixo.` });
      if (overdueSubscriptions > 0) alerts.push({ type: 'warning', text: `${overdueSubscriptions} assinatura${overdueSubscriptions > 1 ? 's' : ''} em atraso.` });

      return {
        unit,
        revenue,
        comandaRevenue,
        financialIncome,
        expenses,
        profit,
        margin,
        ticket,
        atendimentos: closedComandas.length,
        customers: Math.max(unitClients.length, uniqueComandaClients),
        professionals,
        todayAppointments,
        upcomingAppointments,
        activeSubscriptions,
        overdueSubscriptions,
        services: unitServices.length,
        onlineServices,
        products: unitProducts.length,
        lowStock,
        occupancy,
        alerts,
        healthScore: Math.max(0, Math.min(100, 100 - alerts.reduce((sum, alert) => sum + (alert.type === 'critical' ? 30 : alert.type === 'warning' ? 15 : 8), 0))),
      };
    });
  }, [calendarEvents, clients, comandas, products, services, subscriptions, transactions, unitMembers, units]);

  const networkMetrics = useMemo(() => {
    const active = unitMetrics.filter(item => item.unit.status === 'active');
    const totalRevenue = active.reduce((sum, item) => sum + item.revenue, 0);
    const totalExpenses = active.reduce((sum, item) => sum + item.expenses, 0);
    const totalAtendimentos = active.reduce((sum, item) => sum + item.atendimentos, 0);
    const totalCustomers = active.reduce((sum, item) => sum + item.customers, 0);
    const totalProfessionals = active.reduce((sum, item) => sum + item.professionals, 0);
    const totalSubscriptions = active.reduce((sum, item) => sum + item.activeSubscriptions, 0);
    const margin = totalRevenue > 0 ? ((totalRevenue - totalExpenses) / totalRevenue) * 100 : 0;
    const ticket = totalAtendimentos > 0 ? totalRevenue / totalAtendimentos : 0;
    const averageHealth = active.length > 0
      ? Math.round(active.reduce((sum, item) => sum + item.healthScore, 0) / active.length)
      : 0;
    const alertCount = unitMetrics.reduce((sum, item) => sum + item.alerts.length, 0);
    const bestUnit = [...active].sort((a, b) => b.revenue - a.revenue)[0];

    return {
      activeCount: active.length,
      totalRevenue,
      totalExpenses,
      totalAtendimentos,
      totalCustomers,
      totalProfessionals,
      totalSubscriptions,
      profit: totalRevenue - totalExpenses,
      margin,
      ticket,
      averageHealth,
      alertCount,
      bestUnit,
    };
  }, [unitMetrics]);

  const filteredUnitMetrics = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return unitMetrics.filter(item => {
      if (statusFilter !== 'all' && item.unit.status !== statusFilter) return false;
      if (!normalized) return true;
      return [
        item.unit.name,
        item.unit.tradeName,
        item.unit.city,
        item.unit.state,
        item.unit.cnpj,
        item.unit.managerName,
      ].some(value => String(value || '').toLowerCase().includes(normalized));
    });
  }, [query, statusFilter, unitMetrics]);

  const teamRows = useMemo(() => {
    return members.map(member => {
      const links = unitMembers.filter(link => link.userId === member.id);
      const primary = links.find(link => link.isPrimary);
      return {
        member,
        links,
        primaryUnit: primary ? units.find(unit => unit.id === primary.unitId) : null,
        unitNames: links
          .map(link => units.find(unit => unit.id === link.unitId))
          .filter(Boolean)
          .map(unit => unit!.tradeName || unit!.name),
      };
    });
  }, [members, unitMembers, units]);

  const permissionRows = useMemo(() => {
    return unitMetrics.map(item => {
      const localLinks = unitMembers.filter(link => link.unitId === item.unit.id);
      const managers = localLinks.filter(link => link.role === 'manager' || link.isPrimary).length;
      const operators = localLinks.filter(link => link.role === 'attendant' || link.role === 'member').length;
      const viewers = localLinks.filter(link => link.role === 'viewer').length;
      return { ...item, managers, operators, viewers };
    });
  }, [unitMembers, unitMetrics]);

  const mapSrc = useMemo(() => {
    const parts = [form.address, form.city, form.state].filter(Boolean);
    if (parts.length < 2) return null;
    const q = encodeURIComponent(`${parts.join(', ')}, Brasil`);
    return `https://maps.google.com/maps?q=${q}&output=embed&z=16`;
  }, [form.address, form.city, form.state]);

  const modalSnapshot = useMemo(() => JSON.stringify({ form, selectedMembers, primaryMemberId, memberRoles }), [form, memberRoles, primaryMemberId, selectedMembers]);
  const isDirty = modalSnapshot !== initialSnapshotRef.current;
  const canSaveForm = Boolean(form.name?.trim() && form.address?.trim() && form.city?.trim() && form.phone?.trim()) && isDirty;

  const formatCnpjInput = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 14);
    if (digits.length <= 2) return digits;
    if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
    if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
    if (digits.length <= 12) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
  };

  const cleanCnpj = (value: string) => value.replace(/\D/g, '');

  const handleCnpjLookup = useCallback(async (rawValue: string) => {
    const digits = cleanCnpj(rawValue);
    if (digits.length !== 14 || digits === lastLookedUpCnpj.current) return;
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
      setForm(prev => ({
        ...prev,
        name: data.company?.name || prev.name,
        tradeName: data.alias || data.company?.name || prev.tradeName,
        address: [street, district].filter(Boolean).join(' - ') || prev.address,
        city: address?.city || prev.city,
        state: address?.state || prev.state,
        zip: address?.zip ? String(address.zip).replace(/(\d{5})(\d{3})/, '$1-$2') : prev.zip,
        phone: data.phones?.[0]?.number ? `${data.phones[0].area}${data.phones[0].number}` : prev.phone,
        email: data.emails?.[0]?.address || prev.email,
      }));
      setCnpjStatus('success');
      toast.success('Dados do CNPJ preenchidos.');
    } catch {
      setCnpjStatus('error');
    } finally {
      setCnpjLoading(false);
    }
  }, [toast]);

  const handleCnpjChange = (value: string) => {
    const formatted = formatCnpjInput(value);
    setForm(prev => ({ ...prev, cnpj: formatted }));
    setCnpjStatus('idle');
    if (cleanCnpj(formatted).length === 14) {
      handleCnpjLookup(formatted);
    }
  };

  const compressImage = (file: File, maxWidth: number, maxHeight: number, quality = 0.7): Promise<string> =>
    new Promise(resolve => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = image;
        if (width > maxWidth) {
          height *= maxWidth / width;
          width = maxWidth;
        }
        if (height > maxHeight) {
          width *= maxHeight / height;
          height = maxHeight;
        }
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d')?.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = URL.createObjectURL(file);
    });

  const handleImageUpload = async (file: File, field: 'coverImage' | 'profileImage') => {
    if (!file.type.startsWith('image/')) return;
    const value = await compressImage(file, field === 'profileImage' ? 220 : 900, field === 'profileImage' ? 220 : 360);
    setForm(prev => ({ ...prev, [field]: value }));
  };

  const buildSnapshot = (nextForm: Partial<Unit>, nextMembers: string[], nextPrimary: string, nextRoles: Record<string, string>) =>
    JSON.stringify({ form: nextForm, selectedMembers: nextMembers, primaryMemberId: nextPrimary, memberRoles: nextRoles });

  const openUnitModal = (unit?: Unit) => {
    const nextForm = unit ? { ...unit, openingDate: toDateKey(unit.openingDate) } : { ...defaultForm };
    const links = unit ? unitMembers.filter(link => link.unitId === unit.id) : [];
    const nextMembers = links.map(link => link.userId);
    const nextPrimary = links.find(link => link.isPrimary)?.userId || '';
    const nextRoles = links.reduce<Record<string, string>>((acc, link) => {
      acc[link.userId] = link.role || 'member';
      return acc;
    }, {});

    setEditingUnit(unit || null);
    setForm(nextForm);
    setSelectedMembers(nextMembers);
    setPrimaryMemberId(nextPrimary);
    setMemberRoles(nextRoles);
    setModalTab('dados');
    setCnpjStatus('idle');
    lastLookedUpCnpj.current = '';
    initialSnapshotRef.current = buildSnapshot(nextForm, nextMembers, nextPrimary, nextRoles);
    setShowModal(true);
  };

  const closeUnitModal = async () => {
    if (isDirty) {
      const ok = await confirm({
        title: 'Descartar alterações?',
        message: 'Existem alterações não salvas nesta unidade.',
      });
      if (!ok) return;
    }
    setShowModal(false);
  };

  const toggleMember = (memberId: string) => {
    setSelectedMembers(prev => {
      const exists = prev.includes(memberId);
      if (exists) {
        if (primaryMemberId === memberId) setPrimaryMemberId('');
        setMemberRoles(current => {
          const next = { ...current };
          delete next[memberId];
          return next;
        });
        return prev.filter(id => id !== memberId);
      }
      setMemberRoles(current => ({ ...current, [memberId]: current[memberId] || 'member' }));
      return [...prev, memberId];
    });
  };

  const syncUnitMembers = async (unitId: string) => {
    const currentLinks = unitMembers.filter(link => link.unitId === unitId);
    const selectedSet = new Set(selectedMembers);
    await Promise.all(currentLinks
      .filter(link => !selectedSet.has(link.userId))
      .map(link => deleteUnitMember(link.id)));

    await Promise.all(selectedMembers.map(memberId => {
      const existing = currentLinks.find(link => link.userId === memberId);
      return saveUnitMember({
        id: existing?.id || '',
        unitId,
        userId: memberId,
        role: memberRoles[memberId] || 'member',
        isPrimary: primaryMemberId === memberId,
        createdAt: existing?.createdAt,
      });
    }));
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSaveForm) return;
    setSaving(true);

    try {
      const manager = form.managerId ? members.find(member => member.id === form.managerId) : null;
      const unitId = editingUnit?.id || crypto.randomUUID();
      const unitData: Unit = {
        id: unitId,
        name: form.name?.trim() || '',
        tradeName: form.tradeName?.trim() || undefined,
        cnpj: form.cnpj?.trim() || undefined,
        address: form.address?.trim() || '',
        city: form.city?.trim() || '',
        state: (form.state || 'SP').trim().toUpperCase(),
        zip: form.zip?.trim() || undefined,
        phone: form.phone?.trim() || '',
        email: form.email?.trim() || undefined,
        managerId: form.managerId || undefined,
        managerName: manager?.name || form.managerName?.trim() || undefined,
        status: (form.status as Unit['status']) || 'active',
        image: form.image,
        coverImage: form.coverImage,
        profileImage: form.profileImage,
        openingDate: form.openingDate || undefined,
        maxCapacity: Number(form.maxCapacity) || 1,
        operatingHours: form.operatingHours?.trim() || '09:00 - 20:00',
        notes: form.notes?.trim() || undefined,
        createdAt: editingUnit?.createdAt,
        updatedAt: editingUnit?.updatedAt,
        deletedAt: editingUnit?.deletedAt,
      };

      const result = await saveUnit(unitData);
      if (!result.success) {
        toast.error(result.error || 'Erro ao salvar unidade.');
        return;
      }

      await syncUnitMembers(unitId);
      await refresh(true);
      toast.success(editingUnit ? 'Unidade atualizada.' : 'Unidade criada.');
      setShowModal(false);
    } catch (error: any) {
      toast.error(error?.message || 'Erro ao salvar unidade.');
    } finally {
      setSaving(false);
    }
  };

  const openDeleteModal = (unitId: string) => {
    setDeleteTargetId(unitId);
    setDeleteMode('deactivate');
    setDeletePassword('');
  };

  const confirmDelete = async () => {
    if (!deleteTargetId || !deletePassword) return;
    setDeleteLoading(true);
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (!authData.user?.email) throw new Error('Usuário autenticado não encontrado.');
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: authData.user.email,
        password: deletePassword,
      });
      if (authError) {
        toast.error('Senha incorreta.');
        return;
      }

      if (deleteMode === 'permanent') {
        await Promise.all(unitMembers
          .filter(link => link.unitId === deleteTargetId)
          .map(link => deleteUnitMember(link.id)));
        const result = await deleteUnit(deleteTargetId);
        if (!result.success) throw new Error(result.error);
        toast.success('Unidade excluída permanentemente.');
      } else {
        const now = new Date().toISOString();
        const first = await supabase
          .from('units')
          .update({ status: 'inactive', deletedAt: now, updatedAt: now })
          .eq('id', deleteTargetId);

        if (first.error) {
          const fallback = await supabase
            .from('units')
            .update({ status: 'inactive', updatedAt: now })
            .eq('id', deleteTargetId);
          if (fallback.error) throw fallback.error;
        }
        toast.success('Unidade desativada.');
      }

      await refresh(true);
      setDeleteTargetId(null);
    } catch (error: any) {
      toast.error(error?.message || 'Erro ao processar unidade.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const renderKpi = (label: string, value: string, icon: React.ElementType, helper?: string) => {
    const Icon = icon;
    return (
      <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
          <Icon className="h-4 w-4 shrink-0 text-primary" />
        </div>
        <p className="text-2xl font-bold text-foreground">{value}</p>
        {helper && <p className="mt-1 text-xs text-muted-foreground">{helper}</p>}
      </div>
    );
  };

  const renderHealthBadge = (score: number) => (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
      score >= 80
        ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-500'
        : score >= 55
          ? 'border-amber-500/25 bg-amber-500/15 text-amber-500'
          : 'border-red-500/25 bg-red-500/15 text-red-500'
    }`}>
      <Activity className="h-3 w-3" />
      {score}%
    </span>
  );

  const renderUnitCard = (item: typeof unitMetrics[number]) => {
    const status = STATUS_CONFIG[item.unit.status];
    const revenueShare = networkMetrics.totalRevenue > 0 ? (item.revenue / networkMetrics.totalRevenue) * 100 : 0;

    return (
      <article key={item.unit.id} className="rounded-lg border border-border bg-card">
        {item.unit.coverImage && (
          <div className="h-24 overflow-hidden rounded-t-lg bg-muted/20">
            <img src={item.unit.coverImage} alt="" className="h-full w-full object-cover" />
          </div>
        )}

        <div className="p-4">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted/20 text-xs font-bold text-primary">
                {item.unit.profileImage ? (
                  <img src={item.unit.profileImage} alt="" className="h-full w-full object-cover" />
                ) : (
                  getInitials(item.unit.tradeName || item.unit.name)
                )}
              </div>
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-foreground">{item.unit.tradeName || item.unit.name}</h3>
                <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPin className="h-3 w-3" />
                  {item.unit.city}/{item.unit.state}
                </p>
              </div>
            </div>
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${status.className}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
              {status.label}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <p className="text-xs font-bold text-emerald-500">{formatCurrency(item.revenue)}</p>
              <p className="text-[10px] text-muted-foreground">Receita</p>
            </div>
            <div>
              <p className="text-xs font-bold text-foreground">{item.atendimentos}</p>
              <p className="text-[10px] text-muted-foreground">Atendimentos</p>
            </div>
            <div>
              <p className={`text-xs font-bold ${item.margin >= 25 ? 'text-emerald-500' : item.margin >= 10 ? 'text-amber-500' : 'text-red-500'}`}>
                {item.revenue > 0 ? `${item.margin.toFixed(0)}%` : '-'}
              </p>
              <p className="text-[10px] text-muted-foreground">Margem</p>
            </div>
          </div>

          <div className="mt-4">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[10px] text-muted-foreground">Participação na rede</span>
              <span className="text-[10px] font-bold text-foreground">{revenueShare.toFixed(1)}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-muted/40">
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(revenueShare, 100)}%` }} />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-[10px] text-muted-foreground">Equipe</p>
              <p className="text-sm font-bold text-foreground">{item.professionals} membro{item.professionals !== 1 ? 's' : ''}</p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-[10px] text-muted-foreground">Agenda hoje</p>
              <p className="text-sm font-bold text-foreground">{item.todayAppointments} / {item.unit.maxCapacity || 1}</p>
            </div>
          </div>

          {item.alerts.length > 0 && (
            <div className="mt-4 space-y-2">
              {item.alerts.slice(0, 2).map(alert => (
                <div key={alert.text} className={`flex items-start gap-2 rounded-lg border p-2 text-xs ${
                  alert.type === 'critical'
                    ? 'border-red-500/25 bg-red-500/10 text-red-500'
                    : alert.type === 'warning'
                      ? 'border-amber-500/25 bg-amber-500/10 text-amber-500'
                      : 'border-blue-500/25 bg-blue-500/10 text-blue-500'
                }`}>
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{alert.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-muted/20 px-4 py-3">
          <div className="flex items-center gap-2">
            {renderHealthBadge(item.healthScore)}
            <span className="text-[10px] text-muted-foreground">{item.activeSubscriptions} assinatura{item.activeSubscriptions !== 1 ? 's' : ''}</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => openUnitModal(item.unit)} className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-input bg-card text-foreground transition-colors hover:bg-muted" disabled={!canEditUnit}>
              <Pencil className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => openDeleteModal(item.unit.id)} className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-red-500/25 bg-card text-red-500 transition-colors hover:bg-red-500/10" disabled={!canDeleteUnit}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      </article>
    );
  };

  const renderDashboard = () => {
    const sortedByRevenue = [...unitMetrics].sort((a, b) => b.revenue - a.revenue).slice(0, 5);
    const alertUnits = unitMetrics.filter(item => item.alerts.length > 0);

    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {renderKpi('Faturamento da rede', formatCurrency(networkMetrics.totalRevenue), DollarSign, `${networkMetrics.activeCount} unidade${networkMetrics.activeCount !== 1 ? 's' : ''} ativa${networkMetrics.activeCount !== 1 ? 's' : ''}`)}
          {renderKpi('Lucro operacional', formatCurrency(networkMetrics.profit), TrendingUp, `${networkMetrics.margin.toFixed(1)}% de margem`)}
          {renderKpi('Ticket médio', formatCurrency(networkMetrics.ticket), CircleDollarSign, `${networkMetrics.totalAtendimentos} atendimento${networkMetrics.totalAtendimentos !== 1 ? 's' : ''}`)}
          {renderKpi('Saúde da rede', `${networkMetrics.averageHealth}%`, Activity, `${networkMetrics.alertCount} alerta${networkMetrics.alertCount !== 1 ? 's' : ''} ativo${networkMetrics.alertCount !== 1 ? 's' : ''}`)}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <section className="rounded-lg border border-border bg-card p-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-foreground">Comparativo de unidades</h2>
                <p className="text-xs text-muted-foreground">Receita, margem e participação por unidade ativa.</p>
              </div>
              <BarChart3 className="h-4 w-4 text-primary" />
            </div>

            <div className="space-y-3">
              {sortedByRevenue.length === 0 && (
                <div className="rounded-lg border border-border bg-muted/20 p-4 text-sm text-muted-foreground">Nenhuma unidade com movimentação ainda.</div>
              )}
              {sortedByRevenue.map(item => {
                const share = networkMetrics.totalRevenue > 0 ? (item.revenue / networkMetrics.totalRevenue) * 100 : 0;
                return (
                  <div key={item.unit.id} className="rounded-lg border border-border bg-muted/20 p-3">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-foreground">{item.unit.tradeName || item.unit.name}</p>
                        <p className="text-xs text-muted-foreground">{item.atendimentos} atendimentos · {item.customers} clientes</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-emerald-500">{formatCurrency(item.revenue)}</p>
                        <p className="text-[10px] text-muted-foreground">{item.margin.toFixed(1)}% margem</p>
                      </div>
                    </div>
                    <div className="h-2 rounded-full bg-background">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(share, 100)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-lg border border-border bg-card p-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-foreground">Alertas inteligentes</h2>
                <p className="text-xs text-muted-foreground">Sinais que pedem revisão antes de virar problema.</p>
              </div>
              <AlertTriangle className="h-4 w-4 text-amber-500" />
            </div>

            <div className="space-y-3">
              {alertUnits.length === 0 && (
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-4 text-sm text-emerald-500">
                  Nenhum alerta operacional no momento.
                </div>
              )}
              {alertUnits.slice(0, 6).map(item => (
                <button
                  key={item.unit.id}
                  type="button"
                  onClick={() => openUnitModal(item.unit)}
                  className="w-full rounded-lg border border-border bg-muted/20 p-3 text-left transition-colors hover:bg-muted/40"
                >
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <p className="truncate text-sm font-bold text-foreground">{item.unit.tradeName || item.unit.name}</p>
                    {renderHealthBadge(item.healthScore)}
                  </div>
                  <p className="text-xs text-muted-foreground">{item.alerts[0]?.text}</p>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  };

  const renderUnits = () => (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={event => setQuery(event.target.value)}
              className={`${inputClass} pl-9`}
              placeholder="Buscar por unidade, cidade, CNPJ ou gerente"
            />
          </div>
          <div className="inline-flex overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
            {(['all', 'active', 'opening', 'inactive'] as const).map(status => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`inline-flex h-10 items-center justify-center whitespace-nowrap rounded-full px-4 text-sm font-bold transition-colors ${
                  statusFilter === status
                    ? 'bg-primary text-white'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {status === 'all' ? 'Todas' : STATUS_CONFIG[status].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filteredUnitMetrics.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-8 text-center">
          <Building2 className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
          <h3 className="text-sm font-bold text-foreground">Nenhuma unidade encontrada</h3>
          <p className="mt-1 text-sm text-muted-foreground">Ajuste os filtros ou cadastre uma nova unidade.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredUnitMetrics.map(renderUnitCard)}
        </div>
      )}
    </div>
  );

  const renderTeam = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {renderKpi('Membros vinculados', String(teamRows.filter(row => row.links.length > 0).length), Users)}
        {renderKpi('Sem unidade', String(teamRows.filter(row => row.links.length === 0 && row.member.role !== 'Admin').length), UserMinus)}
        {renderKpi('Gerentes locais', String(unitMembers.filter(link => link.role === 'manager' || link.isPrimary).length), ShieldCheck)}
        {renderKpi('Profissionais', String(members.filter(member => member.role === 'Technician').length), PenTool)}
      </div>

      <div className="hidden overflow-hidden rounded-lg border border-border bg-card md:block">
        <table className="w-full text-sm">
          <thead className="bg-muted/20 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-3 text-left">Membro</th>
              <th className="px-4 py-3 text-left">Função</th>
              <th className="px-4 py-3 text-left">Unidade principal</th>
              <th className="px-4 py-3 text-left">Vínculos</th>
            </tr>
          </thead>
          <tbody>
            {teamRows.map(row => (
              <tr key={row.member.id} className="border-b border-border last:border-0 hover:bg-muted/20">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted/20 text-[10px] font-bold text-primary">
                      {getInitials(row.member.name)}
                    </div>
                    <div>
                      <p className="text-sm font-bold text-foreground">{row.member.name}</p>
                      <p className="text-xs text-muted-foreground">{row.member.email}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-muted-foreground">{row.member.role}</td>
                <td className="px-4 py-3 text-xs text-foreground">{row.primaryUnit?.tradeName || row.primaryUnit?.name || '-'}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {row.unitNames.length === 0 ? (
                      <span className="rounded-full border border-amber-500/25 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-500">Sem vínculo</span>
                    ) : row.unitNames.map(name => (
                      <span key={name} className="rounded-full border border-border bg-muted/20 px-2 py-0.5 text-[10px] font-bold text-muted-foreground">{name}</span>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 md:hidden">
        {teamRows.map(row => (
          <div key={row.member.id} className="rounded-lg border border-border bg-card p-4">
            <div className="mb-3 flex items-start gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-muted/20 text-[10px] font-bold text-primary">
                {getInitials(row.member.name)}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-foreground">{row.member.name}</p>
                <p className="text-xs text-muted-foreground">{row.member.role}</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Principal: <span className="font-bold text-foreground">{row.primaryUnit?.tradeName || row.primaryUnit?.name || '-'}</span></p>
            <p className="mt-1 text-xs text-muted-foreground">Vínculos: {row.unitNames.join(', ') || 'sem unidade'}</p>
          </div>
        ))}
      </div>
    </div>
  );

  const renderPermissions = () => (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-foreground">Permissões por unidade</h2>
            <p className="text-xs text-muted-foreground">
              Esta visão cruza vínculos locais com o controle global de acesso. A edição fina de páginas continua respeitando as permissões do sistema.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {permissionRows.map(row => (
          <div key={row.unit.id} className="rounded-lg border border-border bg-card p-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">{row.unit.tradeName || row.unit.name}</h3>
                <p className="text-xs text-muted-foreground">{row.unit.city}/{row.unit.state} · {row.professionals} membro{row.professionals !== 1 ? 's' : ''}</p>
              </div>
              {renderHealthBadge(row.healthScore)}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-[10px] text-muted-foreground">Gerência</p>
                <p className="text-lg font-bold text-foreground">{row.managers}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-[10px] text-muted-foreground">Operação</p>
                <p className="text-lg font-bold text-foreground">{row.operators}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-[10px] text-muted-foreground">Leitura</p>
                <p className="text-lg font-bold text-foreground">{row.viewers}</p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center gap-2 rounded-lg border border-border bg-background p-2 text-muted-foreground">
                <CheckCircle className={`h-3.5 w-3.5 ${canAccess('/agenda') ? 'text-emerald-500' : 'text-muted-foreground'}`} />
                Agenda
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-border bg-background p-2 text-muted-foreground">
                <CheckCircle className={`h-3.5 w-3.5 ${canAccess('/finance') ? 'text-emerald-500' : 'text-muted-foreground'}`} />
                Financeiro
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-border bg-background p-2 text-muted-foreground">
                <CheckCircle className={`h-3.5 w-3.5 ${canAccess('/comanda') ? 'text-emerald-500' : 'text-muted-foreground'}`} />
                Comandas
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-border bg-background p-2 text-muted-foreground">
                <CheckCircle className={`h-3.5 w-3.5 ${canAccess('/settings') ? 'text-emerald-500' : 'text-muted-foreground'}`} />
                Configurações
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const renderIndicators = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {renderKpi('Assinaturas ativas', String(networkMetrics.totalSubscriptions), CreditCard)}
        {renderKpi('Clientes únicos', String(networkMetrics.totalCustomers), Users)}
        {renderKpi('Profissionais', String(networkMetrics.totalProfessionals), PenTool)}
        {renderKpi('Alertas ativos', String(networkMetrics.alertCount), AlertTriangle)}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {unitMetrics.map(item => (
          <div key={item.unit.id} className="rounded-lg border border-border bg-card p-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">{item.unit.tradeName || item.unit.name}</h3>
                <p className="text-xs text-muted-foreground">Indicadores conectados ao fluxo da unidade.</p>
              </div>
              <button type="button" onClick={() => openUnitModal(item.unit)} className="inline-flex h-9 items-center gap-2 rounded-full border border-input bg-card px-3 text-xs font-bold text-foreground hover:bg-muted">
                <ArrowUpRight className="h-3.5 w-3.5" />
                Revisar
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <CalendarDays className="mb-2 h-4 w-4 text-primary" />
                <p className="text-lg font-bold text-foreground">{item.upcomingAppointments}</p>
                <p className="text-[10px] text-muted-foreground">Próximos 7 dias</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <CreditCard className="mb-2 h-4 w-4 text-primary" />
                <p className="text-lg font-bold text-foreground">{item.activeSubscriptions}</p>
                <p className="text-[10px] text-muted-foreground">Assinaturas</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <Package className="mb-2 h-4 w-4 text-primary" />
                <p className="text-lg font-bold text-foreground">{item.lowStock}</p>
                <p className="text-[10px] text-muted-foreground">Estoque baixo</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <Target className="mb-2 h-4 w-4 text-primary" />
                <p className="text-lg font-bold text-foreground">{item.occupancy}%</p>
                <p className="text-[10px] text-muted-foreground">Ocupação hoje</p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  const selectedUnitMetric = editingUnit ? unitMetrics.find(item => item.unit.id === editingUnit.id) : null;
  const deleteTarget = deleteTargetId ? unitMetrics.find(item => item.unit.id === deleteTargetId) : null;

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Unidades</h1>
          <p className="text-sm text-muted-foreground">
            Gestão multiunidade com operação, equipe, permissões e indicadores da rede.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => refresh(true)} className={secondaryButtonClass}>
            <RefreshCw className="h-4 w-4" />
            Atualizar
          </button>
          <button type="button" onClick={() => openUnitModal()} className={primaryButtonClass} disabled={!canCreateUnit}>
            <Plus className="h-4 w-4" />
            Nova unidade
          </button>
        </div>
      </div>

      <div className="mb-5 flex max-w-full gap-1 overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
        {TABS.map(tab => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-bold transition-colors ${
                activeTab === tab.key
                  ? 'bg-primary text-white'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'dashboard' && renderDashboard()}
      {activeTab === 'unidades' && renderUnits()}
      {activeTab === 'equipe' && renderTeam()}
      {activeTab === 'permissoes' && renderPermissions()}
      {activeTab === 'indicadores' && renderIndicators()}

      {units.length === 0 && (
        <div className="mt-5 rounded-lg border border-border bg-card p-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Building2 className="h-6 w-6" />
          </div>
          <h2 className="text-sm font-bold text-foreground">Nenhuma unidade cadastrada</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Cadastre a primeira unidade para separar agenda, comandas, equipe, assinaturas e indicadores por local.
          </p>
          <button type="button" onClick={() => openUnitModal()} className={`${primaryButtonClass} mt-5`} disabled={!canCreateUnit}>
            <Plus className="h-4 w-4" />
            Criar primeira unidade
          </button>
        </div>
      )}

      <Modal
        open={showModal}
        onClose={closeUnitModal}
        title={editingUnit ? 'Editar unidade' : 'Nova unidade'}
        description="Configure cadastro, operação, equipe e sinais inteligentes da unidade."
        size="xl"
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Building2 className="h-5 w-5" /></span>}
        footer={(
          <>
            <button type="button" onClick={closeUnitModal} className="h-11 flex-1 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted">
              Cancelar
            </button>
            <button type="submit" form="unit-form" disabled={saving || !canSaveForm} className="h-11 flex-1 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : editingUnit ? 'Salvar alterações' : 'Criar unidade'}
            </button>
          </>
        )}
      >
        <div className="flex max-w-full gap-1 overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
          {MODAL_TABS.map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setModalTab(tab.key)}
                className={`inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-bold transition-colors ${
                  modalTab === tab.key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <form id="unit-form" onSubmit={handleSave} className="space-y-4">
          {modalTab === 'dados' && (
            <>
              <section className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="mb-3 flex items-center gap-2">
                  <BadgeCheck className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-bold text-foreground">Identificação</h3>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelClass}>CNPJ</label>
                    <div className="relative">
                      <input value={form.cnpj || ''} onChange={event => handleCnpjChange(event.target.value)} className={`${inputClass} pr-10 font-mono`} placeholder="00.000.000/0000-00" maxLength={18} />
                      {cnpjLoading && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-primary" />}
                      {cnpjStatus === 'success' && <CheckCircle className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-500" />}
                    </div>
                    {cnpjStatus === 'error' && <p className="mt-1 text-xs text-red-500">CNPJ não encontrado.</p>}
                  </div>
                  <div>
                    <label className={labelClass}>Status</label>
                    <CustomDropdown
                      value={form.status || 'active'}
                      onChange={value => setForm(prev => ({ ...prev, status: value as Unit['status'] }))}
                      options={UNIT_STATUS_OPTIONS}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Razão social *</label>
                    <input value={form.name || ''} onChange={event => setForm(prev => ({ ...prev, name: event.target.value }))} className={inputClass} placeholder="VINNX Tattoo LTDA" />
                  </div>
                  <div>
                    <label className={labelClass}>Nome fantasia</label>
                    <input value={form.tradeName || ''} onChange={event => setForm(prev => ({ ...prev, tradeName: event.target.value }))} className={inputClass} placeholder="VINNX Centro" />
                  </div>
                </div>
              </section>

              <section className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="mb-3 flex items-center gap-2">
                  <MapPinned className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-bold text-foreground">Endereço e contato</h3>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className={labelClass}>Logradouro *</label>
                    <input value={form.address || ''} onChange={event => setForm(prev => ({ ...prev, address: event.target.value }))} className={inputClass} placeholder="Rua, número - bairro" />
                  </div>
                  <div>
                    <label className={labelClass}>Cidade *</label>
                    <input value={form.city || ''} onChange={event => setForm(prev => ({ ...prev, city: event.target.value }))} className={inputClass} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelClass}>UF</label>
                      <input value={form.state || ''} onChange={event => setForm(prev => ({ ...prev, state: event.target.value.toUpperCase().slice(0, 2) }))} className={inputClass} maxLength={2} />
                    </div>
                    <div>
                      <label className={labelClass}>CEP</label>
                      <input value={form.zip || ''} onChange={event => setForm(prev => ({ ...prev, zip: event.target.value }))} className={inputClass} />
                    </div>
                  </div>
                  <div>
                    <label className={labelClass}>Telefone *</label>
                    <input value={form.phone || ''} onChange={event => setForm(prev => ({ ...prev, phone: event.target.value }))} className={inputClass} placeholder="(11) 99999-0000" />
                  </div>
                  <div>
                    <label className={labelClass}>Email</label>
                    <input value={form.email || ''} onChange={event => setForm(prev => ({ ...prev, email: event.target.value }))} className={inputClass} type="email" />
                  </div>
                </div>
                {mapSrc && (
                  <iframe title="Mapa da unidade" className="mt-3 h-40 w-full rounded-lg border border-border" src={mapSrc} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                )}
              </section>
            </>
          )}

          {modalTab === 'operacao' && (
            <>
              <section className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="mb-3 flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-bold text-foreground">Operação</h3>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className={labelClass}>Capacidade diária</label>
                    <input value={form.maxCapacity || ''} onChange={event => setForm(prev => ({ ...prev, maxCapacity: Number(event.target.value) || 0 }))} className={inputClass} type="number" min={1} />
                  </div>
                  <div>
                    <label className={labelClass}>Horário</label>
                    <input value={form.operatingHours || ''} onChange={event => setForm(prev => ({ ...prev, operatingHours: event.target.value }))} className={inputClass} placeholder="09:00 - 20:00" />
                  </div>
                  <div>
                    <label className={labelClass}>Abertura prevista</label>
                    <input value={toDateKey(form.openingDate)} onChange={event => setForm(prev => ({ ...prev, openingDate: event.target.value }))} className={inputClass} type="date" />
                  </div>
                  <div className="sm:col-span-3">
                    <label className={labelClass}>Gerente responsável</label>
                    <CustomDropdown
                      value={form.managerId || ''}
                      onChange={value => setForm(prev => ({ ...prev, managerId: value }))}
                      placeholder="Selecionar gerente"
                      searchable
                      options={[
                        { value: '', label: 'Sem gerente definido' },
                        ...members.map(member => ({
                          value: member.id,
                          label: `${member.name} · ${member.role}`,
                        })),
                      ]}
                    />
                  </div>
                </div>
              </section>

              <section className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="mb-3 flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-bold text-foreground">Imagens da unidade</h3>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button type="button" onClick={() => coverInputRef.current?.click()} className="min-h-32 rounded-lg border border-dashed border-input bg-background p-4 text-left transition-colors hover:bg-muted/20">
                    <ImageIcon className="mb-3 h-5 w-5 text-primary" />
                    <p className="text-sm font-bold text-foreground">Imagem de capa</p>
                    <p className="text-xs text-muted-foreground">Usada no cartão e em experiências públicas.</p>
                    {form.coverImage && <img src={form.coverImage} alt="" className="mt-3 h-20 w-full rounded-md object-cover" />}
                  </button>
                  <button type="button" onClick={() => profileInputRef.current?.click()} className="min-h-32 rounded-lg border border-dashed border-input bg-background p-4 text-left transition-colors hover:bg-muted/20">
                    <Store className="mb-3 h-5 w-5 text-primary" />
                    <p className="text-sm font-bold text-foreground">Logo ou perfil</p>
                    <p className="text-xs text-muted-foreground">Ajuda a identificar a unidade rapidamente.</p>
                    {form.profileImage && <img src={form.profileImage} alt="" className="mt-3 h-16 w-16 rounded-full object-cover" />}
                  </button>
                  <input ref={coverInputRef} type="file" accept="image/*" className="hidden" onChange={event => event.target.files?.[0] && handleImageUpload(event.target.files[0], 'coverImage')} />
                  <input ref={profileInputRef} type="file" accept="image/*" className="hidden" onChange={event => event.target.files?.[0] && handleImageUpload(event.target.files[0], 'profileImage')} />
                </div>
              </section>

              <section className="rounded-lg border border-border bg-muted/20 p-4">
                <label className={labelClass}>Observações internas</label>
                <textarea value={form.notes || ''} onChange={event => setForm(prev => ({ ...prev, notes: event.target.value }))} className={`${inputClass} min-h-24 py-3`} placeholder="Acordos locais, particularidades da operação, referências comerciais..." />
              </section>
            </>
          )}

          {modalTab === 'equipe' && (
            <section className="rounded-lg border border-border bg-muted/20 p-4">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-foreground">Equipe vinculada</h3>
                  <p className="text-xs text-muted-foreground">Defina quem trabalha nesta unidade e qual papel local cada pessoa exerce.</p>
                </div>
                <span className="rounded-full border border-border bg-card px-3 py-1 text-[10px] font-bold text-muted-foreground">
                  {selectedMembers.length} selecionado{selectedMembers.length !== 1 ? 's' : ''}
                </span>
              </div>

              <div className="space-y-2">
                {members.map(member => {
                  const selected = selectedMembers.includes(member.id);
                  return (
                    <div key={member.id} className={`rounded-lg border p-3 ${selected ? 'border-primary/40 bg-primary/5' : 'border-border bg-card'}`}>
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <button type="button" onClick={() => toggleMember(member.id)} className="flex min-w-0 items-center gap-3 text-left">
                          <span className={`flex h-9 w-9 items-center justify-center rounded-full text-[10px] font-bold ${selected ? 'bg-primary text-white' : 'bg-muted/30 text-muted-foreground'}`}>
                            {selected ? <CheckCircle className="h-4 w-4" /> : getInitials(member.name)}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-bold text-foreground">{member.name}</span>
                            <span className="block text-xs text-muted-foreground">{member.role}</span>
                          </span>
                        </button>

                        {selected && (
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                            <CustomDropdown
                              value={memberRoles[member.id] || 'member'}
                              onChange={value => setMemberRoles(prev => ({ ...prev, [member.id]: value }))}
                              options={MEMBER_ROLE_OPTIONS.map(option => ({
                                value: option.value,
                                label: option.label,
                              }))}
                              className="sm:w-44"
                            />
                            <button
                              type="button"
                              onClick={() => setPrimaryMemberId(primaryMemberId === member.id ? '' : member.id)}
                              className={`inline-flex h-10 items-center justify-center gap-2 rounded-full border px-3 text-xs font-bold transition-colors ${
                                primaryMemberId === member.id
                                  ? 'border-primary bg-primary text-white'
                                  : 'border-input bg-card text-foreground hover:bg-muted'
                              }`}
                            >
                              <Star className="h-3.5 w-3.5" />
                              Principal
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {modalTab === 'inteligencia' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {renderKpi('Receita', formatCurrency(selectedUnitMetric?.revenue || 0), DollarSign)}
                {renderKpi('Margem', selectedUnitMetric?.revenue ? `${(selectedUnitMetric.margin).toFixed(1)}%` : '-', Target)}
                {renderKpi('Agenda 7 dias', String(selectedUnitMetric?.upcomingAppointments || 0), CalendarDays)}
                {renderKpi('Saúde', `${selectedUnitMetric?.healthScore || 0}%`, Activity)}
              </div>

              <section className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="mb-3 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-bold text-foreground">Sinais da unidade</h3>
                </div>
                <div className="space-y-2">
                  {!selectedUnitMetric && (
                    <p className="text-sm text-muted-foreground">Salve a unidade para gerar indicadores conectados aos dados reais.</p>
                  )}
                  {selectedUnitMetric?.alerts.length === 0 && (
                    <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-3 text-sm text-emerald-500">Nenhum alerta ativo para esta unidade.</div>
                  )}
                  {selectedUnitMetric?.alerts.map(alert => (
                    <div key={alert.text} className="rounded-lg border border-border bg-card p-3">
                      <p className="text-sm font-bold text-foreground">{alert.type === 'critical' ? 'Ação necessária' : alert.type === 'warning' ? 'Atenção' : 'Oportunidade'}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{alert.text}</p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTargetId)}
        onClose={() => setDeleteTargetId(null)}
        title="Revisar unidade"
        description="Escolha entre desativar a operação ou excluir o cadastro permanentemente."
        size="md"
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-red-500/10 text-red-500"><Trash2 className="h-5 w-5" /></span>}
        footer={(
          <>
            <button type="button" onClick={() => setDeleteTargetId(null)} className="h-11 flex-1 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted">
              Cancelar
            </button>
            <button type="button" onClick={confirmDelete} disabled={!deletePassword || deleteLoading} className={`h-11 flex-1 rounded-full px-4 text-sm font-bold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${deleteMode === 'permanent' ? 'bg-red-500 hover:bg-red-600' : 'bg-amber-500 hover:bg-amber-600'}`}>
              {deleteLoading ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : deleteMode === 'permanent' ? 'Excluir' : 'Desativar'}
            </button>
          </>
        )}
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/20 p-4">
              <h3 className="text-sm font-bold text-foreground">{deleteTarget.unit.tradeName || deleteTarget.unit.name}</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                {deleteTarget.atendimentos} atendimentos · {deleteTarget.activeSubscriptions} assinaturas · {deleteTarget.upcomingAppointments} agendas futuras
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button type="button" onClick={() => setDeleteMode('deactivate')} className={`rounded-lg border p-4 text-left transition-colors ${deleteMode === 'deactivate' ? 'border-amber-500 bg-amber-500/10' : 'border-border bg-card hover:bg-muted/20'}`}>
                <p className="text-sm font-bold text-foreground">Desativar</p>
                <p className="mt-1 text-xs text-muted-foreground">Preserva dados e oculta a unidade da operação ativa.</p>
              </button>
              <button type="button" onClick={() => setDeleteMode('permanent')} className={`rounded-lg border p-4 text-left transition-colors ${deleteMode === 'permanent' ? 'border-red-500 bg-red-500/10' : 'border-border bg-card hover:bg-muted/20'}`}>
                <p className="text-sm font-bold text-foreground">Excluir permanentemente</p>
                <p className="mt-1 text-xs text-muted-foreground">Remove cadastro e vínculos. Esta ação não pode ser desfeita.</p>
              </button>
            </div>

            <div>
              <label className={labelClass}>Senha para confirmar</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input value={deletePassword} onChange={event => setDeletePassword(event.target.value)} onKeyDown={event => event.key === 'Enter' && confirmDelete()} className={`${inputClass} pl-9`} placeholder="Sua senha" type="password" />
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
