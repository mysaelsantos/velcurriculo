import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Briefcase,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileClock,
  FileText,
  Filter,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MoreHorizontal,
  Percent,
  Phone,
  Plus,
  Search,
  Shield,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  Trash2,
  TrendingUp,
  Upload,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { CustomDropdown } from '../components/CustomDropdown';
import { usePasswordConfirm } from '../components/PasswordConfirmModal';
import { useToast } from '../components/Toast';
import { Modal } from '../components/ui/Modal';
import { usePermissions } from '../hooks/usePermissions';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { useSelectedUnit } from '../context/UnitContext';
import { uploadBase64Image, isBase64 } from '../lib/storage';
import {
  AuditLogEntry,
  deleteMember,
  deleteMemberPermissionOverride,
  getAuditLogsForRecord,
  getMemberPermissionOverrides,
  removeUnitMemberByUser,
  saveMember,
  saveMemberPermissionOverride,
  saveRolePermissions,
  saveUnitMember,
  saveUnitMembersBulk,
} from '../lib/dataService';
import { authService } from '../lib/auth';
import { IndicatorsTab } from '../components/team/IndicatorsTab';
import { ReviewsTab } from '../components/team/ReviewsTab';
import { buildWorkScheduleMetrics, getMonday } from '../lib/workScheduleMetrics';
import {
  PERMISSION_MODULES,
  createDefaultPermissionMatrix,
  getPermissionModuleByPath,
  getStoredPermissionValue,
  normalizePermissionRole,
  type PermissionRole,
} from '../lib/permissions/catalog';
import type { MemberPermissionOverride, PermissionMatrix, RolePermission, TeamMember, Client, Contract, Unit } from '../types';
import {
  COMPENSATION_PROFILE_LABELS,
  GUEST_RENTAL_PERIOD_LABELS,
  normalizeCompensationProfile,
} from '../lib/studioCommissionEngine';

interface TeamProps {
  members: TeamMember[];
  setMembers: (valueOrFn: TeamMember[] | ((prev: TeamMember[]) => TeamMember[])) => void;
  clients: Client[];
  contracts: Contract[];
  currentUser: TeamMember;
  [key: string]: unknown;
}

type ModalTab = 'profile' | 'access' | 'units' | 'hr' | 'financial' | 'operation' | 'indicators' | 'reviews' | 'audit';
type TeamFilter = 'all' | 'active' | 'inactive' | 'technicians' | 'attendants' | 'admins' | 'risk' | 'overrides';
type TeamSort = 'name' | 'role' | 'revenue' | 'rating' | 'tenure';
type TeamView = 'cards' | 'list';

const roleLabels: Record<TeamMember['role'], string> = {
  Admin: 'Administrador',
  Manager: 'Gerente',
  'Sales Executive': 'Vendas',
  Support: 'Suporte',
  Technician: 'T\u00e9cnico',
  Attendant: 'Atendente',
};

const roleOptions = [
  { value: 'Admin', label: 'Administrador', icon: <Shield className="h-3 w-3" /> },
  { value: 'Technician', label: 'Técnico / Profissional' },
  { value: 'Attendant', label: 'Atendente' },
  { value: 'Sales Executive', label: 'Vendas' },
  { value: 'Manager', label: 'Gerente' },
  { value: 'Support', label: 'Suporte' },
];

const statusOptions = [
  { value: 'Active', label: 'Ativo', dot: 'bg-emerald-500' },
  { value: 'Inactive', label: 'Inativo', dot: 'bg-muted-foreground' },
];

const routeGroups = PERMISSION_MODULES.reduce<Array<{ section: string; items: Array<{ path: string; label: string }> }>>((groups, module) => {
  const item = { path: module.path, label: module.label };
  const existingGroup = groups.find(group => group.section === module.section);
  if (existingGroup) {
    existingGroup.items.push(item);
    return groups;
  }
  return [...groups, { section: module.section, items: [item] }];
}, []);

const inputCls = 'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';
const noAutofillProps = {
  autoComplete: 'off',
  autoCorrect: 'off',
  autoCapitalize: 'off',
  spellCheck: false,
  'data-lpignore': 'true',
  'data-1p-ignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
} as const;
const labelCls = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground';
const primaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const secondaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60';
const iconBtn = 'inline-flex h-10 w-10 items-center justify-center rounded-full border border-input bg-card text-foreground transition-colors hover:bg-muted';
const footerPrimaryBtn = 'h-11 flex-1 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const footerSecondaryBtn = 'h-11 flex-1 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted';

const normalizeRole = (role?: string): PermissionRole => normalizePermissionRole(role);

const roleFromKey = (key: string): TeamMember['role'] => {
  if (key === 'ADMIN') return 'Admin';
  if (key === 'MANAGER') return 'Manager';
  if (key === 'SALES') return 'Sales Executive';
  if (key === 'Technician') return 'Technician';
  if (key === 'ATTENDANT') return 'Attendant';
  return 'Support';
};

const getPermissionValue = (matrix: PermissionMatrix | undefined, path: string): boolean | undefined => {
  if (!matrix) return undefined;
  const module = getPermissionModuleByPath(path);
  if (module) return getStoredPermissionValue(matrix, module.key, 'view');
  const direct = matrix[path];
  if (typeof direct === 'boolean') return direct;
  const pages = matrix.pages;
  if (pages && typeof pages === 'object' && !Array.isArray(pages)) {
    const pageValue = (pages as Record<string, boolean | undefined>)[path];
    if (typeof pageValue === 'boolean') return pageValue;
  }
  return undefined;
};

const setPermissionValue = (matrix: PermissionMatrix, path: string, allowed: boolean | null): PermissionMatrix => {
  const next = { ...matrix };
  const module = getPermissionModuleByPath(path);
  delete next.pages;
  if (module) delete next[module.key];
  if (allowed === null) {
    delete next[path];
    return next;
  }
  return { ...next, [path]: allowed };
};

const isEmptyMatrix = (matrix: PermissionMatrix) => Object.keys(matrix).length === 0;

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);

const compactCurrency = (value: number) =>
  new Intl.NumberFormat('pt-BR', { notation: 'compact', compactDisplay: 'short', style: 'currency', currency: 'BRL' }).format(value || 0);

const getInitials = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?';

const toDateInput = (value?: string) => value ? String(value).split('T')[0] : '';

const getRoleBadgeColor = (role: TeamMember['role']) => {
  if (role === 'Admin') return 'bg-violet-500/15 text-violet-400 border-violet-500/25';
  if (role === 'Manager') return 'bg-blue-500/15 text-blue-400 border-blue-500/25';
  if (role === 'Technician') return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25';
  if (role === 'Attendant') return 'bg-amber-500/15 text-amber-400 border-amber-500/25';
  if (role === 'Sales Executive') return 'bg-primary/10 text-primary border-primary/20';
  return 'bg-muted text-muted-foreground border-border';
};

export const Team: React.FC<TeamProps> = ({ members, setMembers, clients, contracts, currentUser }) => {
  const passwordConfirm = usePasswordConfirm();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const {
    permissions: contextPermissions,
    setPermissions,
    units,
    unitMembers,
    setUnitMembers,
    subscriptions,
    clientReviews,
    timeEntries,
    vacations,
    workScheduleExceptions,
    scheduleChangeRequests,
    schedulePublications,
  } = useAppData();
  const { filteredComandas: comandas, filteredCalendarEvents: calendarEvents, selectedUnitId } = useFilteredData();
  const { selectedUnitId: unitContextId } = useSelectedUnit();
  const activeSelectedUnitId = selectedUnitId || unitContextId;
  const isFilteringUnit = activeSelectedUnitId !== 'all';
  const selectedUnit = units.find(unit => unit.id === activeSelectedUnitId);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<TeamFilter>('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [sortBy, setSortBy] = useState<TeamSort>('name');
  const [viewMode, setViewMode] = useState<TeamView>('cards');
  const [showAddDropdown, setShowAddDropdown] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ModalTab>('profile');
  const [showPassword, setShowPassword] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [importSearch, setImportSearch] = useState('');
  const [importSelected, setImportSelected] = useState<Set<string>>(new Set());
  const [importLoading, setImportLoading] = useState(false);
  const [memberOverrides, setMemberOverrides] = useState<MemberPermissionOverride[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [accessReason, setAccessReason] = useState('');

  const { canCreate, canEdit, canDelete, isAdminOrManager, isAdmin } = usePermissions(currentUser, contextPermissions, undefined, memberOverrides);
  const canAddMember = canCreate('/team');
  const canEditMember = canEdit('/team');
  const canDeleteMember = canDelete('/team');
  const canEditProtectedFields = isAdminOrManager;

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    role: 'Technician' as TeamMember['role'],
    phone: '',
    cpf: '',
    birthday: '',
    salary: 0,
    status: 'Active' as TeamMember['status'],
    image: '',
    joinDate: new Date().toISOString().split('T')[0],
    contractType: 'CLT' as NonNullable<TeamMember['contractType']>,
    paymentPreference: 'Mensal' as 'Mensal' | 'Quinzenal',
    pixKey: '',
    bankInfo: {
      bank: '',
      agency: '',
      account: '',
      accountType: 'Corrente' as 'Corrente' | 'Poupança',
    },
    commissionRate: 0,
    subscriptionCommission: 0,
    productCommission: 0,
    compensationProfile: 'commission' as TeamMember['compensationProfile'],
    guestRentalPeriod: 'weekly' as TeamMember['guestRentalPeriod'],
    guestRentalAmount: 0,
    specialCommissionEligible: false,
    admissionDate: '',
    station: '',
    specialties: [] as string[],
  });
  const [initialFormData, setInitialFormData] = useState<typeof formData | null>(null);

  const allMembers = useAppData().members;
  const editingMember = useMemo(() => members.find(member => member.id === editingId) || allMembers.find(member => member.id === editingId) || null, [members, allMembers, editingId]);
  const selectedOverride = useMemo(() => editingId ? memberOverrides.find(item => item.userId === editingId) : undefined, [editingId, memberOverrides]);
  const accessSource = selectedOverride ? 'Override' : 'Cargo';

  useEffect(() => {
    getMemberPermissionOverrides().then(setMemberOverrides);
  }, []);

  useEffect(() => {
    if (!editingMember || activeTab !== 'audit') return;
    const ids = [editingMember.id, editingMember.teamMemberId].filter(Boolean) as string[];
    setAuditLoading(true);
    getAuditLogsForRecord('team_members', ids)
      .then(setAuditLogs)
      .finally(() => setAuditLoading(false));
  }, [activeTab, editingMember]);

  const rolePermission = useCallback((role: TeamMember['role']) => {
    const key = normalizeRole(role);
    return contextPermissions.find(permission => normalizeRole(permission.role) === key);
  }, [contextPermissions]);

  const getRolePermission = useCallback((role: TeamMember['role'], path: string) => {
    const key = normalizeRole(role);
    const value = getPermissionValue(rolePermission(role)?.permissions, path);
    if (typeof value === 'boolean') return value;
    const module = getPermissionModuleByPath(path);
    return module ? getStoredPermissionValue(createDefaultPermissionMatrix(key), module.key, 'view') === true : false;
  }, [rolePermission]);

  const getEffectivePermission = useCallback((member: TeamMember, path: string) => {
    const override = memberOverrides.find(item => item.userId === member.id);
    const overrideValue = getPermissionValue(override?.permissions, path);
    if (typeof overrideValue === 'boolean') return { allowed: overrideValue, source: 'Override' as const };
    return { allowed: getRolePermission(member.role, path), source: 'Cargo' as const };
  }, [memberOverrides, getRolePermission]);

  const calculateTenureMonths = (dateString?: string) => {
    if (!dateString) return 0;
    const start = new Date(dateString);
    if (Number.isNaN(start.getTime())) return 0;
    const now = new Date();
    return Math.max(0, (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth());
  };

  const formatTenure = (dateString?: string) => {
    const months = calculateTenureMonths(dateString);
    const years = Math.floor(months / 12);
    const rest = months % 12;
    if (years > 0) return `${years} ano${years > 1 ? 's' : ''}${rest > 0 ? ` e ${rest} m` : ''}`;
    return `${months} mês${months !== 1 ? 'es' : ''}`;
  };

  const memberUnitList = useCallback((member: TeamMember) => {
    if (member.role === 'Admin' || member.role === 'Manager') return units.filter(unit => unit.status === 'active');
    return unitMembers
      .filter(link => link.userId === member.id)
      .map(link => units.find(unit => unit.id === link.unitId))
      .filter(Boolean) as Unit[];
  }, [unitMembers, units]);

  const getMemberMetrics = useCallback((member: TeamMember) => {
    const closedComandas = comandas.filter(comanda => comanda.technicianId === member.id && comanda.status === 'closed');
    const revenue = closedComandas.reduce((sum, comanda) => sum + Number(comanda.finalAmount || comanda.totalAmount || 0), 0);
    const productRevenue = closedComandas.reduce((sum, comanda) => sum + (comanda.items || []).filter(item => item.type === 'product').reduce((itemSum, item) => itemSum + Number(item.totalPrice || 0), 0), 0);
    const memberReviews = clientReviews.filter(review => review.technicianId === member.id);
    const rating = memberReviews.length ? memberReviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / memberReviews.length : 0;
    const soldPlans = subscriptions.filter(subscription => subscription.soldBy === member.id);
    const activePlans = soldPlans.filter(subscription => ['active', 'pending_payment'].includes(String(subscription.status).toLowerCase()));
    const memberContracts = contracts.filter(contract => contract.salesExecutiveId === member.id && (contract.status === 'Active' || contract.status === 'Ended'));
    const commission = memberContracts.reduce((sum, contract) => sum + ((contract.setupValue || 0) * 0.3) + ((contract.monthlyValue || 0) * (contract.contractDuration || 0) * 0.2), 0);
    const chairClients = clients.filter(client => client.preferredTechnicianId === member.id).length;
    return {
      closedComandas: closedComandas.length,
      revenue,
      productRevenue,
      rating,
      reviews: memberReviews.length,
      soldPlans: soldPlans.length,
      activePlans: activePlans.length,
      commission,
      chairClients,
    };
  }, [clientReviews, clients, comandas, contracts, subscriptions]);

  const workMetrics = useMemo(() => buildWorkScheduleMetrics({
    members,
    schedules: [],
    exceptions: workScheduleExceptions,
    requests: scheduleChangeRequests,
    publications: schedulePublications,
    calendarEvents,
    vacations,
    timeEntries,
    weekStart: getMonday(new Date()),
    selectedUnitId: activeSelectedUnitId,
  }), [activeSelectedUnitId, calendarEvents, members, scheduleChangeRequests, schedulePublications, timeEntries, vacations, workScheduleExceptions]);

  const teamStats = useMemo(() => {
    const active = members.filter(member => member.status === 'Active').length;
    const inactive = members.length - active;
    const technicians = members.filter(member => member.role === 'Technician').length;
    const attendants = members.filter(member => member.role === 'Attendant').length;
    const noUnit = members.filter(member => !['Admin', 'Manager'].includes(member.role) && memberUnitList(member).length === 0).length;
    const withOverrides = members.filter(member => memberOverrides.some(item => item.userId === member.id)).length;
    const totalRevenue = members.reduce((sum, member) => sum + getMemberMetrics(member).revenue, 0);
    const reviews = members.flatMap(member => clientReviews.filter(review => review.technicianId === member.id));
    const avgRating = reviews.length ? reviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / reviews.length : 0;
    return { active, inactive, technicians, attendants, noUnit, withOverrides, totalRevenue, avgRating };
  }, [clientReviews, getMemberMetrics, memberOverrides, memberUnitList, members]);

  const hasAccessRisk = useCallback((member: TeamMember) => {
    if (member.status === 'Inactive' && getEffectivePermission(member, '/agenda').allowed) return true;
    if (!['Admin', 'Manager'].includes(member.role) && memberUnitList(member).length === 0) return true;
    if (memberOverrides.some(item => item.userId === member.id)) return true;
    return false;
  }, [getEffectivePermission, memberOverrides, memberUnitList]);

  const filteredMembers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return members
      .filter(member => {
        if (query && ![member.name, member.email, member.phone, roleLabels[member.role]].some(value => String(value || '').toLowerCase().includes(query))) return false;
        if (roleFilter !== 'all' && member.role !== roleFilter) return false;
        if (activeFilter === 'active' && member.status !== 'Active') return false;
        if (activeFilter === 'inactive' && member.status !== 'Inactive') return false;
        if (activeFilter === 'technicians' && member.role !== 'Technician') return false;
        if (activeFilter === 'attendants' && member.role !== 'Attendant') return false;
        if (activeFilter === 'admins' && !['Admin', 'Manager'].includes(member.role)) return false;
        if (activeFilter === 'risk' && !hasAccessRisk(member)) return false;
        if (activeFilter === 'overrides' && !memberOverrides.some(item => item.userId === member.id)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'role') return roleLabels[a.role].localeCompare(roleLabels[b.role]);
        if (sortBy === 'revenue') return getMemberMetrics(b).revenue - getMemberMetrics(a).revenue;
        if (sortBy === 'rating') return getMemberMetrics(b).rating - getMemberMetrics(a).rating;
        if (sortBy === 'tenure') return calculateTenureMonths(b.joinDate) - calculateTenureMonths(a.joinDate);
        return a.name.localeCompare(b.name);
      });
  }, [activeFilter, getMemberMetrics, hasAccessRisk, memberOverrides, members, roleFilter, searchQuery, sortBy]);

  const isFormValid = useMemo(() => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    const nameOk = formData.name.trim().length >= 3;
    const emailOk = emailRegex.test(formData.email.trim());
    const phoneOk = !formData.phone || formData.phone.replace(/\D/g, '').length >= 10;
    const passwordOk = editingId ? true : formData.password.length >= 6;
    return nameOk && emailOk && phoneOk && passwordOk;
  }, [editingId, formData.email, formData.name, formData.password, formData.phone]);

  const hasChanges = useMemo(() => !initialFormData || JSON.stringify(formData) !== JSON.stringify(initialFormData), [formData, initialFormData]);

  const openModal = (member?: TeamMember) => {
    setShowPassword(false);
    setAccessReason('');
    setAuditLogs([]);
    setActiveTab('profile');
    if (member) {
      setEditingId(member.id);
      const next = {
        name: member.name,
        email: member.email,
        password: '',
        role: member.role,
        phone: member.phone || '',
        cpf: member.cpf || '',
        birthday: toDateInput(member.birthday),
        salary: member.salary || member.baseSalary || 0,
        status: member.status,
        image: member.image || member.avatar || '',
        joinDate: toDateInput(member.joinDate) || new Date().toISOString().split('T')[0],
        contractType: member.contractType || 'CLT',
        paymentPreference: member.paymentPreference || 'Mensal',
        pixKey: member.pixKey || '',
        bankInfo: member.bankInfo || { bank: '', agency: '', account: '', accountType: 'Corrente' as const },
        commissionRate: member.commissionRate || 0,
        subscriptionCommission: member.subscriptionCommission || 0,
        productCommission: member.productCommission || 0,
        compensationProfile: normalizeCompensationProfile(member.compensationProfile),
        guestRentalPeriod: member.guestRentalPeriod || 'weekly',
        guestRentalAmount: member.guestRentalAmount || 0,
        specialCommissionEligible: Boolean(member.specialCommissionEligible),
        admissionDate: toDateInput(member.admissionDate) || toDateInput(member.joinDate),
        station: member.station || '',
        specialties: member.specialties || [],
      };
      setFormData(next);
      setInitialFormData(next);
    } else {
      const next = {
        name: '',
        email: '',
        password: '',
        role: 'Technician' as TeamMember['role'],
        phone: '',
        cpf: '',
        birthday: '',
        salary: 0,
        status: 'Active' as TeamMember['status'],
        image: '',
        joinDate: new Date().toISOString().split('T')[0],
        contractType: 'CLT' as const,
        paymentPreference: 'Mensal' as const,
        pixKey: '',
        bankInfo: { bank: '', agency: '', account: '', accountType: 'Corrente' as const },
        commissionRate: 0,
        subscriptionCommission: 0,
        productCommission: 0,
        compensationProfile: 'commission' as TeamMember['compensationProfile'],
        guestRentalPeriod: 'weekly' as TeamMember['guestRentalPeriod'],
        guestRentalAmount: 0,
        specialCommissionEligible: false,
        admissionDate: '',
        station: '',
        specialties: [] as string[],
      };
      setEditingId(null);
      setFormData(next);
      setInitialFormData(null);
    }
    setIsModalOpen(true);
  };

  const handleSave = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!isFormValid || isSaving) return;
    setIsSaving(true);
    try {
      let imageUrl = formData.image;
      if (formData.image && isBase64(formData.image)) {
        const uploadedUrl = await uploadBase64Image(formData.image, 'team', `${Date.now()}_${formData.name.replace(/[^a-zA-Z0-9]/g, '_')}`);
        imageUrl = uploadedUrl || '';
        if (!uploadedUrl) toast.warning('Foto não salva', 'O membro será salvo sem imagem.');
      }

      const existing = editingId ? allMembers.find(member => member.id === editingId) : null;
      const nextMember: TeamMember = {
        id: editingId || crypto.randomUUID(),
        name: formData.name.trim(),
        email: formData.email.trim(),
        password: formData.password,
        role: canEditProtectedFields ? formData.role : (existing?.role || formData.role),
        phone: formData.phone,
        cpf: formData.cpf,
        birthday: formData.birthday,
        salary: canEditProtectedFields ? formData.salary : (existing?.salary || formData.salary),
        status: canEditProtectedFields ? formData.status : (existing?.status || formData.status),
        image: imageUrl,
        joinDate: formData.joinDate,
        contractType: canEditProtectedFields ? formData.contractType : (existing?.contractType || formData.contractType),
        paymentPreference: canEditProtectedFields ? formData.paymentPreference : (existing?.paymentPreference || formData.paymentPreference),
        pixKey: formData.pixKey,
        bankInfo: formData.bankInfo,
        commissionRate: canEditProtectedFields ? formData.commissionRate : (existing?.commissionRate || formData.commissionRate),
        subscriptionCommission: canEditProtectedFields ? formData.subscriptionCommission : (existing?.subscriptionCommission || formData.subscriptionCommission),
        productCommission: canEditProtectedFields ? formData.productCommission : (existing?.productCommission || formData.productCommission),
        compensationProfile: canEditProtectedFields ? normalizeCompensationProfile(formData.compensationProfile) : (existing?.compensationProfile || formData.compensationProfile),
        guestRentalPeriod: canEditProtectedFields ? formData.guestRentalPeriod : (existing?.guestRentalPeriod || formData.guestRentalPeriod),
        guestRentalAmount: canEditProtectedFields ? formData.guestRentalAmount : (existing?.guestRentalAmount || formData.guestRentalAmount),
        specialCommissionEligible: canEditProtectedFields ? formData.specialCommissionEligible : Boolean(existing?.specialCommissionEligible || formData.specialCommissionEligible),
        admissionDate: canEditProtectedFields ? formData.admissionDate : (existing?.admissionDate || formData.admissionDate),
        station: formData.role === 'Technician' ? formData.station : undefined,
        specialties: formData.role === 'Technician' ? formData.specialties : undefined,
        teamMemberId: existing?.teamMemberId,
      };

      const result = await saveMember(nextMember);
      if (!result.success) {
        toast.error('Erro ao salvar', result.error || 'Não foi possível salvar o membro.');
        return;
      }

      if (editingId) {
        setMembers(prev => prev.map(member => member.id === editingId ? nextMember : member));
        toast.success('Membro atualizado', `${nextMember.name} foi atualizado.`);
      } else {
        setMembers(prev => [nextMember, ...prev]);
        toast.success('Membro criado', `${nextMember.name} foi adicionado à equipe.`);
        if (isFilteringUnit && !['Admin', 'Manager'].includes(nextMember.role)) {
          await saveUnitMember({ id: `temp_${Date.now()}`, unitId: activeSelectedUnitId, userId: nextMember.id, role: 'member', isPrimary: true });
          setUnitMembers(prev => [...prev, { id: `local_${Date.now()}`, unitId: activeSelectedUnitId, userId: nextMember.id, role: 'member', isPrimary: true, createdAt: new Date().toISOString() }]);
        }
      }
      setIsModalOpen(false);
    } catch (err) {
      console.error('Erro ao salvar membro:', err);
      toast.error('Erro', 'Ocorreu um erro ao salvar o membro.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const member = allMembers.find(item => item.id === id);
    if (!isAdmin) {
      toast.error('Sem permissão', 'Apenas administradores podem excluir membros.');
      return;
    }
    if (id === currentUser.id) {
      toast.error('Ação bloqueada', 'Você não pode excluir o próprio usuário enquanto está logado.');
      return;
    }
    const confirmed = await passwordConfirm({
      title: 'Excluir membro',
      message: `Para remover "${member?.name || 'este membro'}", confirme sua senha. Esta ação não pode ser desfeita.`,
      action: 'Confirmar exclusão',
      onValidate: async (password: string) => {
        const { error } = await authService.signIn(currentUser.email, password);
        return !error;
      },
    });
    if (!confirmed) return;
    const result = await deleteMember(id);
    if (!result.success) {
      toast.error('Erro ao excluir', result.error || 'Não foi possível excluir o membro.');
      return;
    }
    setMembers(prev => prev.filter(item => item.id !== id));
    setUnitMembers(prev => prev.filter(link => link.userId !== id));
    setIsModalOpen(false);
    toast.success('Membro removido', `${member?.name || 'Membro'} foi removido da equipe.`);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => setFormData(prev => ({ ...prev, image: reader.result as string }));
    reader.readAsDataURL(file);
  };

  const handleImportMembers = async () => {
    if (importSelected.size === 0 || importLoading) return;
    setImportLoading(true);
    try {
      const result = await saveUnitMembersBulk(activeSelectedUnitId, Array.from(importSelected));
      if (!result.success) {
        toast.error('Erro', result.error || 'Falha ao importar membros.');
        return;
      }
      const now = new Date().toISOString();
      const newLinks = Array.from(importSelected).map(userId => ({ id: `local_${Date.now()}_${userId}`, unitId: activeSelectedUnitId, userId, role: 'member', isPrimary: false, createdAt: now }));
      setUnitMembers(prev => [...prev, ...newLinks]);
      toast.success('Membros importados', `${importSelected.size} membro(s) vinculado(s) a ${selectedUnit?.tradeName || selectedUnit?.name || 'esta unidade'}.`);
      setIsImportModalOpen(false);
      setImportSelected(new Set());
      setImportSearch('');
    } catch {
      toast.error('Erro', 'Falha ao importar membros.');
    } finally {
      setImportLoading(false);
    }
  };

  const updateRolePermission = async (role: TeamMember['role'], path: string, allowed: boolean) => {
    const key = normalizeRole(role) as RolePermission['role'];
    const existing = rolePermission(role);
    const nextPermission: RolePermission = {
      id: existing?.id || '',
      role: key,
      permissions: setPermissionValue(existing?.permissions || {}, path, allowed),
      updatedAt: new Date().toISOString(),
    };
    const result = await saveRolePermissions(nextPermission);
    if (!result.success) {
      toast.error('Erro', result.error || 'Não foi possível salvar a permissão do cargo.');
      return;
    }
    setPermissions(prev => {
      const withoutRole = prev.filter(item => normalizeRole(item.role) !== key);
      return [...withoutRole, nextPermission];
    });
    toast.success('Permissão atualizada', `Cargo ${roleLabels[role]} atualizado.`);
  };

  const updateMemberOverride = async (path: string, allowed: boolean | null) => {
    if (!editingId) return;
    const current = memberOverrides.find(item => item.userId === editingId);
    const nextMatrix = setPermissionValue(current?.permissions || {}, path, allowed);
    if (isEmptyMatrix(nextMatrix)) {
      const result = await deleteMemberPermissionOverride(editingId);
      if (!result.success) {
        toast.error('Erro', result.error || 'Não foi possível remover o override.');
        return;
      }
      setMemberOverrides(prev => prev.filter(item => item.userId !== editingId));
      toast.success('Permissão herdada', 'O membro voltou a herdar as permissões do cargo.');
      return;
    }
    const result = await saveMemberPermissionOverride({
      id: current?.id,
      userId: editingId,
      permissions: nextMatrix,
      reason: accessReason || current?.reason || 'Ajuste individual pela tela Membros',
      updatedBy: currentUser.id,
    });
    if (!result.success || !result.data) {
      toast.error('Erro', result.error || 'Não foi possível salvar o override.');
      return;
    }
    setMemberOverrides(prev => [...prev.filter(item => item.userId !== editingId), result.data!]);
    toast.success('Permissão individual salva', 'O override deste membro foi atualizado.');
  };

  const resetMemberOverride = async () => {
    if (!editingId) return;
    const result = await deleteMemberPermissionOverride(editingId);
    if (!result.success) {
      toast.error('Erro', result.error || 'Não foi possível remover o override.');
      return;
    }
    setMemberOverrides(prev => prev.filter(item => item.userId !== editingId));
    toast.success('Permissões herdadas', 'O membro voltou a usar apenas as permissões do cargo.');
  };

  const toggleUnit = async (unitId: string, linked: boolean) => {
    if (!editingId) return;
    try {
      if (linked) {
        await removeUnitMemberByUser(unitId, editingId);
        setUnitMembers(prev => prev.filter(link => !(link.unitId === unitId && link.userId === editingId)));
        toast.success('Unidade removida', 'Membro desvinculado da unidade.');
      } else {
        await saveUnitMember({ id: `temp_${Date.now()}`, unitId, userId: editingId, role: 'member', isPrimary: false });
        setUnitMembers(prev => [...prev, { id: `local_${Date.now()}`, unitId, userId: editingId, role: 'member', isPrimary: false, createdAt: new Date().toISOString() }]);
        toast.success('Unidade vinculada', 'Membro vinculado à unidade.');
      }
    } catch {
      toast.error('Erro', 'Falha ao atualizar vínculo com unidade.');
    }
  };

  const renderAvatar = (member: TeamMember, size = 'h-11 w-11') => (
    <div className={`${size} shrink-0 overflow-hidden rounded-full border border-border bg-muted flex items-center justify-center`}>
      {member.image || member.avatar ? (
        <img src={member.image || member.avatar} alt={member.name} className="h-full w-full object-cover" />
      ) : (
        <span className="text-xs font-bold text-muted-foreground">{getInitials(member.name)}</span>
      )}
    </div>
  );

  const renderMemberCard = (member: TeamMember) => {
    const metrics = getMemberMetrics(member);
    const unitsForMember = memberUnitList(member);
    const risk = hasAccessRisk(member);
    return (
      <div key={member.id} className="rounded-lg border border-border bg-card p-4 transition-colors hover:bg-muted/20">
        <div className="flex items-start gap-3">
          {renderAvatar(member, 'h-12 w-12')}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-foreground">{member.name}</h3>
                <p className="truncate text-xs text-muted-foreground">{member.email}</p>
              </div>
              {risk && <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${getRoleBadgeColor(member.role)}`}>
                {member.role === 'Admin' ? <Shield className="h-3 w-3" /> : <Briefcase className="h-3 w-3" />}
                {roleLabels[member.role]}
              </span>
              <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${member.status === 'Active' ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-400' : 'border-border bg-muted text-muted-foreground'}`}>
                {member.status === 'Active' ? 'Ativo' : 'Inativo'}
              </span>
              {memberOverrides.some(item => item.userId === member.id) && (
                <span className="inline-flex rounded-full border border-blue-500/25 bg-blue-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-400">Override</span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-border bg-muted/20 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Receita</p>
            <p className="mt-1 text-sm font-bold text-foreground">{compactCurrency(metrics.revenue)}</p>
          </div>
          <div className="rounded-lg border border-border bg-muted/20 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Avaliação</p>
            <p className="mt-1 flex items-center gap-1 text-sm font-bold text-foreground"><Star className="h-3.5 w-3.5 text-amber-400" /> {metrics.rating ? metrics.rating.toFixed(1) : 'Sem dados'}</p>
          </div>
        </div>

        <div className="mt-4 space-y-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-2"><CalendarClock className="h-3.5 w-3.5" /> {formatTenure(member.joinDate)} de casa</div>
          <div className="flex items-center gap-2"><MapPin className="h-3.5 w-3.5" /> {['Admin', 'Manager'].includes(member.role) ? 'Todas as unidades' : (unitsForMember.length ? unitsForMember.map(unit => unit.tradeName || unit.name).join(', ') : 'Sem unidade')}</div>
          {member.phone && <div className="flex items-center gap-2"><Phone className="h-3.5 w-3.5" /> {member.phone}</div>}
        </div>

        <button
          type="button"
          onClick={() => openModal(member)}
          disabled={!canEditMember && member.id !== currentUser.id}
          className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
        >
          <MoreHorizontal className="h-4 w-4" />
          {canEditMember || member.id === currentUser.id ? 'Detalhes e acesso' : 'Sem permissão'}
        </button>
      </div>
    );
  };

  const renderList = () => (
    <div className="hidden overflow-hidden rounded-lg border border-border bg-card lg:block">
      <div className="grid grid-cols-[minmax(260px,1.5fr)_120px_150px_120px_120px_120px] bg-muted/20 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        <span>Membro</span>
        <span>Cargo</span>
        <span>Unidades</span>
        <span>Receita</span>
        <span>Avaliação</span>
        <span className="text-right">Ações</span>
      </div>
      {filteredMembers.map(member => {
        const metrics = getMemberMetrics(member);
        const unitsForMember = memberUnitList(member);
        return (
          <div key={member.id} className="grid grid-cols-[minmax(260px,1.5fr)_120px_150px_120px_120px_120px] items-center border-b border-border px-4 py-3 last:border-0 hover:bg-muted/20">
            <div className="flex min-w-0 items-center gap-3">
              {renderAvatar(member)}
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-foreground">{member.name}</p>
                <p className="truncate text-xs text-muted-foreground">{member.email}</p>
              </div>
            </div>
            <span className={`w-fit rounded-full border px-2 py-1 text-[10px] font-bold uppercase tracking-wider ${getRoleBadgeColor(member.role)}`}>{roleLabels[member.role]}</span>
            <span className="truncate text-xs text-muted-foreground">{['Admin', 'Manager'].includes(member.role) ? 'Todas' : unitsForMember.length || 'Sem unidade'}</span>
            <span className="text-sm font-bold text-foreground">{compactCurrency(metrics.revenue)}</span>
            <span className="text-sm font-bold text-foreground">{metrics.rating ? metrics.rating.toFixed(1) : '-'}</span>
            <div className="flex justify-end">
              <button type="button" onClick={() => openModal(member)} className={iconBtn} aria-label={`Abrir ${member.name}`}>
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderProfileTab = () => (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-muted/20 p-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-background">
            {formData.image ? <img src={formData.image} alt="Prévia" className="h-full w-full object-cover" /> : <ImageIcon className="h-8 w-8 text-muted-foreground" />}
          </div>
          <div className="flex-1">
            <p className="text-sm font-bold text-foreground">Foto de perfil</p>
            <p className="text-xs text-muted-foreground">Imagem usada em agenda, comandas e indicadores.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
              <button type="button" onClick={() => fileInputRef.current?.click()} className={secondaryBtn}><Upload className="h-4 w-4" /> Carregar</button>
              {formData.image && <button type="button" onClick={() => setFormData(prev => ({ ...prev, image: '' }))} className={secondaryBtn}><Trash2 className="h-4 w-4 text-red-500" /> Remover</button>}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Nome completo</label>
          <input {...noAutofillProps} value={formData.name} onChange={event => setFormData(prev => ({ ...prev, name: event.target.value }))} className={inputCls} placeholder="Ex: Maria Silva" />
        </div>
        <div>
          <label className={labelCls}>Telefone / WhatsApp</label>
          <input {...noAutofillProps} value={formData.phone} onChange={event => setFormData(prev => ({ ...prev, phone: event.target.value }))} className={inputCls} placeholder="(00) 00000-0000" />
        </div>
        <div>
          <label className={labelCls}>Email de login</label>
            <input {...noAutofillProps} value={formData.email} onChange={event => setFormData(prev => ({ ...prev, email: event.target.value }))} className={inputCls} placeholder="nome@empresa.com" />
        </div>
        <div>
          <label className={labelCls}>Senha {editingId ? 'opcional' : 'inicial'}</label>
          <div className="relative">
            <input {...noAutofillProps} value={formData.password} type={showPassword ? 'text' : 'password'} onChange={event => setFormData(prev => ({ ...prev, password: event.target.value }))} className={`${inputCls} pr-10`} placeholder={editingId ? 'Manter senha atual' : 'Mínimo 6 caracteres'} />
            <button type="button" onClick={() => setShowPassword(prev => !prev)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Alternar senha">
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <div>
          <label className={labelCls}>CPF</label>
          <input {...noAutofillProps} value={formData.cpf} onChange={event => setFormData(prev => ({ ...prev, cpf: event.target.value }))} disabled={!canEditProtectedFields} className={inputCls} placeholder="000.000.000-00" />
        </div>
        <div>
          <label className={labelCls}>Data de nascimento</label>
          <input {...noAutofillProps} type="date" value={formData.birthday} onChange={event => setFormData(prev => ({ ...prev, birthday: event.target.value }))} className={inputCls} />
        </div>
      </div>
    </div>
  );

  const renderAccessTab = () => {
    if (!editingMember && !editingId) {
      return (
        <div className="rounded-lg border border-border bg-muted/20 p-4 text-sm text-muted-foreground">
          Salve o membro antes de configurar permissões individuais.
        </div>
      );
    }
    const memberForAccess = editingMember || ({ ...formData, id: editingId || 'new', joinDate: formData.joinDate } as TeamMember);
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls}>Cargo</label>
            <CustomDropdown value={formData.role} onChange={value => setFormData(prev => ({ ...prev, role: value as TeamMember['role'] }))} options={roleOptions} disabled={!canEditProtectedFields} />
          </div>
          <div>
            <label className={labelCls}>Status</label>
            <CustomDropdown value={formData.status} onChange={value => setFormData(prev => ({ ...prev, status: value as TeamMember['status'] }))} options={statusOptions} disabled={!canEditProtectedFields} />
          </div>
        </div>

        <div className="rounded-lg border border-border bg-muted/20 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-sm font-bold text-foreground">Permissões efetivas</p>
              <p className="text-xs text-muted-foreground">Origem atual: {accessSource}. Overrides individuais vencem a permissão do cargo.</p>
            </div>
            {selectedOverride && (
              <button type="button" onClick={resetMemberOverride} className={secondaryBtn}>
                <X className="h-4 w-4" /> Herdar cargo
              </button>
            )}
          </div>
          <div className="mt-3">
            <label className={labelCls}>Motivo do override</label>
            <input {...noAutofillProps} value={accessReason} onChange={event => setAccessReason(event.target.value)} className={inputCls} placeholder={selectedOverride?.reason || 'Ex: cobertura temporária de caixa'} />
          </div>
        </div>

        <div className="space-y-3">
          {routeGroups.map(group => (
            <div key={group.section} className="rounded-lg border border-border bg-card">
              <div className="border-b border-border bg-muted/20 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{group.section}</div>
              <div className="divide-y divide-border">
                {group.items.map(route => {
                  const effective = getEffectivePermission(memberForAccess, route.path);
                  const roleAllowed = getRolePermission(formData.role, route.path);
                  const overrideValue = getPermissionValue(selectedOverride?.permissions, route.path);
                  return (
                    <div key={route.path} className="grid gap-3 px-4 py-3 sm:grid-cols-[1fr_120px_220px_220px] sm:items-center">
                      <div>
                        <p className="text-sm font-bold text-foreground">{route.label}</p>
                        <p className="text-xs text-muted-foreground">{route.path}</p>
                      </div>
                      <span className={`w-fit rounded-full border px-2 py-1 text-[10px] font-bold uppercase tracking-wider ${effective.allowed ? 'border-emerald-500/25 bg-emerald-500/15 text-emerald-400' : 'border-red-500/25 bg-red-500/15 text-red-400'}`}>
                        {effective.allowed ? 'Permitido' : 'Bloqueado'}
                      </span>
                      <div className="flex gap-1">
                        <button type="button" disabled={!isAdmin} onClick={() => updateRolePermission(formData.role, route.path, true)} className={`h-8 rounded-full px-3 text-xs font-bold ${roleAllowed ? 'bg-primary text-white' : 'border border-input bg-card text-muted-foreground hover:text-foreground'}`}>Cargo permite</button>
                        <button type="button" disabled={!isAdmin} onClick={() => updateRolePermission(formData.role, route.path, false)} className={`h-8 rounded-full px-3 text-xs font-bold ${!roleAllowed ? 'bg-red-500 text-white' : 'border border-input bg-card text-muted-foreground hover:text-foreground'}`}>Cargo bloqueia</button>
                      </div>
                      <div className="flex gap-1">
                        <button type="button" onClick={() => updateMemberOverride(route.path, null)} className={`h-8 rounded-full px-3 text-xs font-bold ${overrideValue === undefined ? 'bg-muted text-foreground' : 'border border-input bg-card text-muted-foreground hover:text-foreground'}`}>Herdar</button>
                        <button type="button" onClick={() => updateMemberOverride(route.path, true)} className={`h-8 rounded-full px-3 text-xs font-bold ${overrideValue === true ? 'bg-primary text-white' : 'border border-input bg-card text-muted-foreground hover:text-foreground'}`}>Permitir</button>
                        <button type="button" onClick={() => updateMemberOverride(route.path, false)} className={`h-8 rounded-full px-3 text-xs font-bold ${overrideValue === false ? 'bg-red-500 text-white' : 'border border-input bg-card text-muted-foreground hover:text-foreground'}`}>Bloquear</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderUnitsTab = () => {
    if (!editingMember || !editingId) return <div className="rounded-lg border border-border bg-muted/20 p-4 text-sm text-muted-foreground">Salve o membro antes de vincular unidades.</div>;
    const isGlobalRole = ['Admin', 'Manager'].includes(editingMember.role);
    const linkedIds = new Set(unitMembers.filter(link => link.userId === editingId).map(link => link.unitId));
    return (
      <div className="space-y-4">
        <div className={`rounded-lg border p-4 ${isGlobalRole ? 'border-violet-500/25 bg-violet-500/10' : 'border-blue-500/25 bg-blue-500/10'}`}>
          <div className="flex gap-3">
            {isGlobalRole ? <Shield className="h-5 w-5 text-violet-400" /> : <Building2 className="h-5 w-5 text-blue-400" />}
            <div>
              <p className="text-sm font-bold text-foreground">{isGlobalRole ? 'Acesso global' : 'Vínculo por unidade'}</p>
              <p className="text-xs text-muted-foreground">{isGlobalRole ? 'Administradores e gerentes aparecem em todas as unidades.' : 'Membros operacionais aparecem somente nas unidades marcadas.'}</p>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3">
          {units.filter(unit => unit.status === 'active').map(unit => {
            const linked = isGlobalRole || linkedIds.has(unit.id);
            return (
              <button key={unit.id} type="button" disabled={isGlobalRole} onClick={() => toggleUnit(unit.id, linked)} className={`flex items-start gap-3 rounded-lg border p-4 text-left transition-colors ${linked ? 'border-primary/30 bg-primary/5' : 'border-border bg-card hover:bg-muted/20'} ${isGlobalRole ? 'cursor-default opacity-80' : ''}`}>
                <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 ${linked ? 'border-primary bg-primary text-white' : 'border-border'}`}>{linked && <Check className="h-3.5 w-3.5" />}</span>
                <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-foreground">{unit.tradeName || unit.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{unit.address ? `${unit.address} - ${unit.city}/${unit.state}` : 'Sem endereço cadastrado'}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderHrTab = () => (
    <div className="space-y-4">
      {!canEditProtectedFields && (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-4 text-sm text-amber-500">
          Campos de RH são protegidos e só podem ser alterados por administrador ou gerente.
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Regime de contratação</label>
                                    <CustomDropdown value={formData.contractType} onChange={value => setFormData(prev => ({ ...prev, contractType: value as any }))} disabled={!canEditProtectedFields} options={[{ value: 'CLT', label: 'CLT' }, { value: 'PJ', label: 'PJ' }, { value: 'MEI', label: 'MEI' }, { value: 'Estágio', label: 'Estágio' }, { value: 'Informal', label: 'Informal / Freelance' }]} />
        </div>
        <div>
          <label className={labelCls}>Data de admissão</label>
          <input {...noAutofillProps} type="date" value={formData.admissionDate} onChange={event => setFormData(prev => ({ ...prev, admissionDate: event.target.value }))} disabled={!canEditProtectedFields} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Data de entrada no sistema</label>
          <input {...noAutofillProps} type="date" value={formData.joinDate} onChange={event => setFormData(prev => ({ ...prev, joinDate: event.target.value }))} disabled={!canEditProtectedFields} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Frequência de pagamento</label>
          <CustomDropdown value={formData.paymentPreference} onChange={value => setFormData(prev => ({ ...prev, paymentPreference: value as any }))} disabled={!canEditProtectedFields} options={[{ value: 'Mensal', label: 'Mensal' }, { value: 'Quinzenal', label: 'Quinzenal' }]} />
        </div>
      </div>

      {formData.role === 'Technician' && (
        <div className="rounded-lg border border-border bg-muted/20 p-4">
          <p className="text-sm font-bold text-foreground">Operação do profissional</p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Bancada / estação</label>
              <input {...noAutofillProps} value={formData.station} onChange={event => setFormData(prev => ({ ...prev, station: event.target.value }))} className={inputCls} placeholder="Ex: Bancada 1" />
            </div>
            <div>
              <label className={labelCls}>Especialidades</label>
              <input {...noAutofillProps} value={formData.specialties.join(', ')} onChange={event => setFormData(prev => ({ ...prev, specialties: event.target.value.split(',').map(item => item.trim()).filter(Boolean) }))} className={inputCls} placeholder="Blackwork, Fine line, Realismo" />
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const renderFinancialTab = () => (
    <div className="space-y-4">
      {!canEditProtectedFields && (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-4 text-sm text-amber-500">
          Dados financeiros são visíveis apenas para gestores autorizados.
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className={labelCls}>Salário base</label>
          <input {...noAutofillProps} type="number" value={formData.salary} onChange={event => setFormData(prev => ({ ...prev, salary: Number(event.target.value) || 0 }))} disabled={!canEditProtectedFields} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Modelo de repasse</label>
          <CustomDropdown
            value={formData.compensationProfile || 'commission'}
            onChange={value => setFormData(prev => ({ ...prev, compensationProfile: normalizeCompensationProfile(value) }))}
            disabled={!canEditProtectedFields}
            options={Object.entries(COMPENSATION_PROFILE_LABELS).map(([value, label]) => ({ value, label }))}
          />
        </div>
        <label className="flex min-h-10 items-center gap-2 rounded-md border border-input bg-background px-3 text-sm text-foreground">
          <input
            type="checkbox"
            checked={formData.specialCommissionEligible}
            onChange={event => setFormData(prev => ({ ...prev, specialCommissionEligible: event.target.checked }))}
            disabled={!canEditProtectedFields}
            className="h-4 w-4 accent-primary"
          />
          Agendamento especial
        </label>
        {formData.compensationProfile === 'guest_rental' && (
          <>
            <div>
              <label className={labelCls}>Aluguel</label>
              <CustomDropdown
                value={formData.guestRentalPeriod || 'weekly'}
                onChange={value => setFormData(prev => ({ ...prev, guestRentalPeriod: value as any }))}
                disabled={!canEditProtectedFields}
                options={Object.entries(GUEST_RENTAL_PERIOD_LABELS).map(([value, label]) => ({ value, label }))}
              />
            </div>
            <div>
              <label className={labelCls}>Valor do aluguel</label>
              <input {...noAutofillProps} type="number" value={formData.guestRentalAmount} onChange={event => setFormData(prev => ({ ...prev, guestRentalAmount: Number(event.target.value) || 0 }))} disabled={!canEditProtectedFields} className={inputCls} />
            </div>
          </>
        )}
      </div>

      <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-600">
        Os percentuais abaixo são legado e não entram no novo cálculo. O repasse atual usa canal da agenda/projeto/comanda e regras em Comissões.
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className={labelCls}>Comissão sessão (%) · legado</label>
          <input {...noAutofillProps} type="number" value={formData.commissionRate} onChange={event => setFormData(prev => ({ ...prev, commissionRate: Number(event.target.value) || 0 }))} disabled={!canEditProtectedFields} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Comissão produto (%) · legado</label>
          <input {...noAutofillProps} type="number" value={formData.productCommission} onChange={event => setFormData(prev => ({ ...prev, productCommission: Number(event.target.value) || 0 }))} disabled={!canEditProtectedFields} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Comissão assinante (%) · legado</label>
          <input {...noAutofillProps} type="number" value={formData.subscriptionCommission} onChange={event => setFormData(prev => ({ ...prev, subscriptionCommission: Number(event.target.value) || 0 }))} disabled={!canEditProtectedFields} className={inputCls} />
        </div>
        <div className="sm:col-span-2">
          <label className={labelCls}>Chave PIX</label>
          <input {...noAutofillProps} value={formData.pixKey} onChange={event => setFormData(prev => ({ ...prev, pixKey: event.target.value }))} className={inputCls} placeholder="CPF, email, telefone ou chave aleatória" />
        </div>
      </div>
      <div className="rounded-lg border border-border bg-muted/20 p-4">
        <p className="text-sm font-bold text-foreground">Dados bancários</p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input {...noAutofillProps} value={formData.bankInfo.bank} onChange={event => setFormData(prev => ({ ...prev, bankInfo: { ...prev.bankInfo, bank: event.target.value } }))} className={inputCls} placeholder="Banco" />
          <input {...noAutofillProps} value={formData.bankInfo.agency} onChange={event => setFormData(prev => ({ ...prev, bankInfo: { ...prev.bankInfo, agency: event.target.value } }))} className={inputCls} placeholder="Agência" />
          <input {...noAutofillProps} value={formData.bankInfo.account} onChange={event => setFormData(prev => ({ ...prev, bankInfo: { ...prev.bankInfo, account: event.target.value } }))} className={inputCls} placeholder="Conta" />
          <CustomDropdown value={formData.bankInfo.accountType} onChange={value => setFormData(prev => ({ ...prev, bankInfo: { ...prev.bankInfo, accountType: value as any } }))} options={[{ value: 'Corrente', label: 'Conta corrente' }, { value: 'Poupança', label: 'Conta poupança' }]} />
        </div>
      </div>
    </div>
  );

  const renderOperationTab = () => {
    if (!editingMember) return <div className="rounded-lg border border-border bg-muted/20 p-4 text-sm text-muted-foreground">Salve o membro para ver dados operacionais.</div>;
    const utilization = workMetrics.memberUtilization.find(item => item.memberId === editingMember.id);
    const memberAlerts = workMetrics.conflicts.filter(item => item.memberId === editingMember.id);
    const metrics = getMemberMetrics(editingMember);
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Ocupação', value: `${utilization?.occupancy || 0}%`, icon: BarChart3 },
            { label: 'Agendamentos', value: utilization?.appointments || 0, icon: CalendarClock },
            { label: 'Horas registradas', value: `${utilization?.recordedHours || 0}h`, icon: FileClock },
            { label: 'Alertas', value: memberAlerts.length, icon: AlertTriangle },
          ].map(card => (
            <div key={card.label} className="rounded-lg border border-border bg-card p-3">
              <card.icon className="h-4 w-4 text-primary" />
              <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{card.label}</p>
              <p className="text-2xl font-bold text-foreground">{card.value}</p>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-bold text-foreground">Resumo comercial</p>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-muted/20 p-3"><p className="text-xs text-muted-foreground">Comandas fechadas</p><p className="text-lg font-bold text-foreground">{metrics.closedComandas}</p></div>
            <div className="rounded-lg border border-border bg-muted/20 p-3"><p className="text-xs text-muted-foreground">Clientes da cadeira</p><p className="text-lg font-bold text-foreground">{metrics.chairClients}</p></div>
            <div className="rounded-lg border border-border bg-muted/20 p-3"><p className="text-xs text-muted-foreground">Planos ativos/vendidos</p><p className="text-lg font-bold text-foreground">{metrics.activePlans}/{metrics.soldPlans}</p></div>
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-bold text-foreground">Alertas inteligentes</p>
          {memberAlerts.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Nenhum conflito de escala para este membro na semana.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {memberAlerts.map(alert => (
                <div key={alert.id} className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3">
                  <p className="text-sm font-bold text-foreground">{alert.title}</p>
                  <p className="text-xs text-muted-foreground">{alert.description}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderAuditTab = () => (
    <div className="space-y-3">
      {auditLoading ? (
        <div className="flex items-center justify-center rounded-lg border border-border bg-card p-10 text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando auditoria...
        </div>
      ) : auditLogs.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-6 text-center">
          <FileClock className="mx-auto h-10 w-10 text-muted-foreground" />
          <p className="mt-3 text-sm font-bold text-foreground">Sem eventos de auditoria</p>
          <p className="mt-1 text-xs text-muted-foreground">Os eventos aparecem aqui quando a tabela `audit_logs` e os gatilhos estiverem aplicados no Supabase.</p>
        </div>
      ) : auditLogs.map(log => (
        <div key={log.id} className="rounded-lg border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-bold text-foreground">{log.action}</p>
            <span className="text-xs text-muted-foreground">{new Date(log.createdAt).toLocaleString('pt-BR')}</span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Registro: {log.recordId}</p>
        </div>
      ))}
    </div>
  );

  const modalTabs: { key: ModalTab; label: string; icon: React.ElementType; hidden?: boolean }[] = [
    { key: 'profile', label: 'Perfil', icon: User },
    { key: 'access', label: 'Acesso', icon: Shield },
    { key: 'units', label: 'Unidades', icon: Building2, hidden: !editingId },
    { key: 'hr', label: 'RH', icon: Briefcase },
    { key: 'financial', label: 'Financeiro', icon: CreditCard, hidden: !isAdminOrManager },
    { key: 'operation', label: 'Operação', icon: SlidersHorizontal, hidden: !editingId },
    { key: 'indicators', label: 'Indicadores', icon: BarChart3, hidden: !editingId },
    { key: 'reviews', label: 'Avaliações', icon: Star, hidden: !editingId },
    { key: 'audit', label: 'Auditoria', icon: FileClock, hidden: !editingId },
  ];

  const renderActiveModalTab = () => {
    if (activeTab === 'profile') return renderProfileTab();
    if (activeTab === 'access') return renderAccessTab();
    if (activeTab === 'units') return renderUnitsTab();
    if (activeTab === 'hr') return renderHrTab();
    if (activeTab === 'financial') return renderFinancialTab();
    if (activeTab === 'operation') return renderOperationTab();
    if (activeTab === 'indicators' && editingId) return <IndicatorsTab memberId={editingId} />;
    if (activeTab === 'reviews' && editingId) return <ReviewsTab memberId={editingId} />;
    if (activeTab === 'audit') return renderAuditTab();
    return null;
  };

  const currentUnitMemberIds = new Set(unitMembers.filter(link => link.unitId === activeSelectedUnitId).map(link => link.userId));
  const importableMembers = allMembers.filter(member => !['Admin', 'Manager'].includes(member.role) && !currentUnitMemberIds.has(member.id));
  const filteredImportableMembers = importableMembers.filter(member => {
    const query = importSearch.toLowerCase();
    return member.name.toLowerCase().includes(query) || member.email.toLowerCase().includes(query) || roleLabels[member.role].toLowerCase().includes(query);
  });

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <Modal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingId ? 'Editar membro' : 'Novo membro'}
        description={editingId ? 'Perfil, acesso, unidades e indicadores do membro.' : 'Cadastre o acesso e dados iniciais do membro.'}
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><User className="h-5 w-5" /></span>}
        size="xl"
        footer={
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
            {editingId && canDeleteMember && editingId !== currentUser.id && (
              <button type="button" onClick={() => handleDelete(editingId)} className="h-11 rounded-full border border-red-500/30 bg-red-500/10 px-4 text-sm font-bold text-red-500 transition-colors hover:bg-red-500/20">
                <Trash2 className="mr-2 inline h-4 w-4" /> Excluir
              </button>
            )}
            <div className="hidden flex-1 sm:block" />
            <button type="button" onClick={() => setIsModalOpen(false)} className={footerSecondaryBtn}>Cancelar</button>
            <button type="button" onClick={() => handleSave()} disabled={!isFormValid || !hasChanges || isSaving} className={footerPrimaryBtn}>
              {isSaving ? <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> : null}
              {editingId ? 'Salvar alterações' : 'Criar membro'}
            </button>
          </div>
        }
      >
        <form onSubmit={handleSave} autoComplete="off" className="space-y-4">
          <div className="flex max-w-full gap-1 overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
            {modalTabs.filter(tab => !tab.hidden).map(tab => {
              const Icon = tab.icon;
              return (
                <button key={tab.key} type="button" onClick={() => setActiveTab(tab.key)} className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${activeTab === tab.key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
                  <Icon className="h-4 w-4" /> {tab.label}
                </button>
              );
            })}
          </div>
          {renderActiveModalTab()}
        </form>
      </Modal>

      <Modal
        open={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        title="Importar membros"
        description={`Vincule membros existentes a ${selectedUnit?.tradeName || selectedUnit?.name || 'esta unidade'}.`}
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Download className="h-5 w-5" /></span>}
        size="md"
        footer={
          <div className="flex w-full gap-2">
            <button type="button" onClick={() => setIsImportModalOpen(false)} className={footerSecondaryBtn}>Cancelar</button>
            <button type="button" onClick={handleImportMembers} disabled={importSelected.size === 0 || importLoading} className={footerPrimaryBtn}>
              {importLoading ? <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> : <Download className="mr-2 inline h-4 w-4" />}
              Importar {importSelected.size ? `(${importSelected.size})` : ''}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input {...noAutofillProps} value={importSearch} onChange={event => setImportSearch(event.target.value)} className={`${inputCls} pl-9`} placeholder="Buscar por nome, email ou cargo..." />
          </div>
          {filteredImportableMembers.length > 0 && (
            <button type="button" onClick={() => setImportSelected(importSelected.size === filteredImportableMembers.length ? new Set() : new Set(filteredImportableMembers.map(member => member.id)))} className="text-xs font-bold text-primary">
              {importSelected.size === filteredImportableMembers.length ? 'Desmarcar todos' : `Selecionar todos (${filteredImportableMembers.length})`}
            </button>
          )}
          <div className="max-h-[50vh] space-y-2 overflow-y-auto">
            {filteredImportableMembers.length === 0 ? (
              <div className="rounded-lg border border-border bg-card p-6 text-center">
                <Users className="mx-auto h-10 w-10 text-muted-foreground" />
                <p className="mt-3 text-sm font-bold text-foreground">Nenhum membro disponível</p>
                <p className="text-xs text-muted-foreground">Todos os membros elegíveis já estão vinculados a esta unidade.</p>
              </div>
            ) : filteredImportableMembers.map(member => {
              const selected = importSelected.has(member.id);
              return (
                <button key={member.id} type="button" onClick={() => {
                  const next = new Set(importSelected);
                  if (next.has(member.id)) next.delete(member.id);
                  else next.add(member.id);
                  setImportSelected(next);
                }} className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors ${selected ? 'border-primary/30 bg-primary/10' : 'border-border bg-card hover:bg-muted/20'}`}>
                  <span className={`flex h-5 w-5 items-center justify-center rounded border-2 ${selected ? 'border-primary bg-primary text-white' : 'border-border'}`}>{selected && <Check className="h-3.5 w-3.5" />}</span>
                  {renderAvatar(member, 'h-9 w-9')}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-foreground">{member.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{roleLabels[member.role]} - {member.email}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </Modal>

      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Membros</h1>
          <p className="text-sm text-muted-foreground">Equipe, permissões, unidades e indicadores operacionais.</p>
        </div>
        {canAddMember && (
          <div className="relative">
            <div className="flex">
              <button type="button" onClick={() => openModal()} className="inline-flex h-10 items-center justify-center gap-2 rounded-l-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90">
                <Plus className="h-4 w-4" /> Novo membro
              </button>
              <button type="button" onClick={() => setShowAddDropdown(prev => !prev)} className="inline-flex h-10 w-10 items-center justify-center rounded-r-full border-l border-white/20 bg-primary text-white transition-colors hover:bg-primary/90" aria-label="Mais opções">
                <ChevronDown className="h-4 w-4" />
              </button>
            </div>
            {showAddDropdown && (
              <div className="absolute right-0 top-full z-30 mt-2 min-w-56 overflow-hidden rounded-lg border border-border bg-card shadow-lg">
                <button type="button" onClick={() => { setShowAddDropdown(false); openModal(); }} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-bold text-foreground hover:bg-muted/40">
                  <Plus className="h-4 w-4 text-primary" /> Criar novo membro
                </button>
                {isFilteringUnit && (
                  <button type="button" onClick={() => { setShowAddDropdown(false); setIsImportModalOpen(true); setImportSearch(''); setImportSelected(new Set()); }} className="flex w-full items-center gap-2 border-t border-border px-4 py-3 text-left text-sm font-bold text-foreground hover:bg-muted/40">
                    <Download className="h-4 w-4 text-primary" /> Importar para unidade
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Membros ativos', value: teamStats.active, icon: UserCheck },
          { label: 'T\u00e9cnicos', value: teamStats.technicians, icon: Users },
          { label: 'Receita equipe', value: compactCurrency(teamStats.totalRevenue), icon: TrendingUp },
          { label: 'Alertas', value: teamStats.noUnit + workMetrics.totals.conflicts, icon: AlertTriangle },
        ].map(card => (
          <div key={card.label} className="rounded-lg border border-border bg-card p-3 sm:p-4">
            <card.icon className="h-4 w-4 text-primary" />
            <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{card.label}</p>
            <p className="text-2xl font-bold text-foreground">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-[1.3fr_0.7fr]">
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-foreground">Saúde operacional</p>
              <p className="text-xs text-muted-foreground">Cobertura, ocupação e riscos de acesso da semana.</p>
            </div>
            <BarChart3 className="h-5 w-5 text-primary" />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div><p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Ocupação</p><p className="text-lg font-bold text-foreground">{workMetrics.totals.occupancy}%</p></div>
            <div><p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Horas planejadas</p><p className="text-lg font-bold text-foreground">{workMetrics.totals.plannedHours}h</p></div>
            <div><p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Sem unidade</p><p className="text-lg font-bold text-foreground">{teamStats.noUnit}</p></div>
            <div><p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Overrides</p><p className="text-lg font-bold text-foreground">{teamStats.withOverrides}</p></div>
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-bold text-foreground">Recomendações</p>
          <div className="mt-3 space-y-2">
            {workMetrics.recommendations.slice(0, 3).length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma recomendação crítica agora.</p>
            ) : workMetrics.recommendations.slice(0, 3).map(item => (
              <div key={item.id} className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs font-bold text-foreground">{item.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mb-4 rounded-lg border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input {...noAutofillProps} value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className={`${inputCls} pl-9`} placeholder="Buscar por nome, email, telefone ou cargo..." />
          </div>
          <div className="flex max-w-full gap-2 overflow-x-auto">
            <CustomDropdown value={roleFilter} onChange={setRoleFilter} className="min-w-44 [&>button]:rounded-full" options={[{ value: 'all', label: 'Todos os cargos' }, ...roleOptions]} />
            <CustomDropdown value={sortBy} onChange={value => setSortBy(value as TeamSort)} className="min-w-44 [&>button]:rounded-full" options={[{ value: 'name', label: 'Ordenar por nome' }, { value: 'role', label: 'Ordenar por cargo' }, { value: 'revenue', label: 'Maior receita' }, { value: 'rating', label: 'Melhor avaliação' }, { value: 'tenure', label: 'Mais tempo de casa' }]} />
            <button type="button" onClick={() => setViewMode(viewMode === 'cards' ? 'list' : 'cards')} className={iconBtn} aria-label="Alternar visualização">
              {viewMode === 'cards' ? <List className="h-4 w-4" /> : <LayoutGrid className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <div className="mt-3 flex max-w-full gap-1 overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
          {[
            ['all', 'Todos', Users],
            ['active', 'Ativos', CheckCircle2],
            ['technicians', 'T\u00e9cnicos', User],
            ['attendants', 'Atendentes', UserCheck],
            ['admins', 'Gestão', Shield],
            ['risk', 'Alertas', AlertTriangle],
            ['overrides', 'Overrides', Lock],
          ].map(([key, label, Icon]) => (
            <button key={String(key)} type="button" onClick={() => setActiveFilter(key as TeamFilter)} className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${activeFilter === key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
              {React.createElement(Icon as React.ElementType, { className: 'h-4 w-4' })} {String(label)}
            </button>
          ))}
        </div>
      </div>

      {filteredMembers.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-8 text-center">
          <Filter className="mx-auto h-10 w-10 text-muted-foreground" />
          <p className="mt-3 text-sm font-bold text-foreground">Nenhum membro encontrado</p>
          <p className="mt-1 text-xs text-muted-foreground">{searchQuery || activeFilter !== 'all' || roleFilter !== 'all' ? 'Ajuste a busca ou limpe os filtros para ver a equipe.' : 'Crie ou importe membros para começar.'}</p>
          <div className="mt-4 flex justify-center gap-2">
            {(searchQuery || activeFilter !== 'all' || roleFilter !== 'all') && <button type="button" onClick={() => { setSearchQuery(''); setActiveFilter('all'); setRoleFilter('all'); }} className={secondaryBtn}>Limpar filtros</button>}
            {isFilteringUnit && canAddMember && <button type="button" onClick={() => setIsImportModalOpen(true)} className={primaryBtn}>Importar membros</button>}
          </div>
        </div>
      ) : viewMode === 'list' ? (
        <>
          {renderList()}
          <div className="grid grid-cols-1 gap-3 lg:hidden">{filteredMembers.map(renderMemberCard)}</div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{filteredMembers.map(renderMemberCard)}</div>
      )}
    </div>
  );
};
