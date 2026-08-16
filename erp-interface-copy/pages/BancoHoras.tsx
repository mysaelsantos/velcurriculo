import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  Filter,
  MinusCircle,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Square,
  Timer,
  Trash2,
  TrendingDown,
  TrendingUp,
  User,
  Users,
  X,
} from 'lucide-react';
import { CustomDropdown } from '../components/CustomDropdown';
import { useConfirm } from '../components/ConfirmModal';
import { Modal } from '../components/ui/Modal';
import { useToast } from '../components/Toast';
import { useAppData } from '../hooks/useAppData';
import { useFilteredData } from '../hooks/useFilteredData';
import { usePermissions } from '../hooks/usePermissions';
import { deleteTimeEntry, saveTimeEntry } from '../lib/dataService';
import type { HRSettings, TeamMember, TimeEntry } from '../types';

type PageTab = 'dashboard' | 'members' | 'history';
type PeriodFilter = 'current' | 'previous' | 'quarter' | 'all';
type EntryFilter = 'all' | 'positive' | 'negative' | 'open' | 'clt';
type ManualMode = 'regular' | 'overtime' | 'compensation' | 'sick';

interface BancoHorasProps {
  members?: TeamMember[];
  currentUser: TeamMember | null;
  [key: string]: unknown;
}

type TimeEntryWithTeamMember = TimeEntry & { teamMemberId?: string };

const DEFAULT_HR_SETTINGS: HRSettings = {
  workdayHours: 8,
  weeklyHours: 44,
  lunchBreakMinutes: 60,
  timeBank: {
    enabled: true,
    maxAccumulatedHours: 40,
    compensationPeriod: 'semester',
    toleranceMinutes: 10,
    overtimeAction: 'compensate',
  },
  vacation: {
    monthlyAccrual: 2.5,
    maxDays: 30,
    minAdvanceRequestDays: 30,
    allowSplit: true,
    maxSplitParts: 3,
    allowSellDays: true,
    maxSellDays: 10,
  },
  holidays: [],
  positions: [],
  departments: [],
};

const normalizeHrSettings = (value?: Partial<HRSettings> | null): HRSettings => ({
  ...DEFAULT_HR_SETTINGS,
  ...(value || {}),
  timeBank: {
    ...DEFAULT_HR_SETTINGS.timeBank,
    ...(value?.timeBank || {}),
  },
  vacation: {
    ...DEFAULT_HR_SETTINGS.vacation,
    ...(value?.vacation || {}),
  },
  holidays: Array.isArray(value?.holidays) ? value.holidays : DEFAULT_HR_SETTINGS.holidays,
  positions: Array.isArray(value?.positions) ? value.positions : DEFAULT_HR_SETTINGS.positions,
  departments: Array.isArray(value?.departments) ? value.departments : DEFAULT_HR_SETTINGS.departments,
});

const inputCls = 'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';
const labelCls = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground';
const primaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const secondaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60';
const iconBtn = 'inline-flex h-10 w-10 items-center justify-center rounded-full border border-input bg-card text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60';
const footerPrimaryBtn = 'inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const footerSecondaryBtn = 'inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted';

const getMemberKeys = (member?: TeamMember | null) =>
  [member?.id, member?.teamMemberId].filter(Boolean).map(String);

const entryBelongsToMember = (entry: TimeEntryWithTeamMember, member?: TeamMember | null) =>
  [entry.employeeId, entry.teamMemberId].filter(Boolean).some(key => getMemberKeys(member).includes(String(key)));

const todayKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const monthKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

const previousMonthKey = () => {
  const date = new Date();
  date.setMonth(date.getMonth() - 1);
  return monthKey(date);
};

const parseClock = (value?: string) => {
  if (!value || !/^\d{2}:\d{2}$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};

const calculateNetMinutes = (clockIn?: string, clockOut?: string, breakMinutes = 0) => {
  const start = parseClock(clockIn);
  const end = parseClock(clockOut);
  if (start === null || end === null) return 0;
  const gross = end >= start ? end - start : end + 24 * 60 - start;
  return Math.max(0, gross - Math.max(0, breakMinutes));
};

const formatDuration = (minutes: number) => {
  const abs = Math.abs(Math.round(minutes));
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
};

const formatSigned = (minutes: number) => {
  if (Math.round(minutes) === 0) return '0h 00m';
  return `${minutes < 0 ? '-' : '+'}${formatDuration(minutes)}`;
};

const formatDate = (value?: string) => {
  if (!value) return 'Sem data';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? 'Sem data' : date.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
};

const normalizeType = (type?: string) => String(type || 'regular').toLowerCase();

const typeLabel = (entry: TimeEntryWithTeamMember) => {
  if (entry.notes?.toLowerCase().includes('folga compensatória')) return 'Folga compensatória';
  const labels: Record<string, string> = {
    regular: 'Regular',
    overtime: 'Hora extra',
    vacation: 'Férias',
    sick: 'Atestado',
  };
  return labels[normalizeType(entry.type)] || 'Regular';
};

const getPeriodEnd = (period: HRSettings['timeBank']['compensationPeriod']) => {
  const now = new Date();
  if (period === 'monthly') return new Date(now.getFullYear(), now.getMonth() + 1, 0);
  if (period === 'quarterly') {
    const quarterEndMonth = Math.floor(now.getMonth() / 3) * 3 + 2;
    return new Date(now.getFullYear(), quarterEndMonth + 1, 0);
  }
  if (period === 'annual') return new Date(now.getFullYear(), 11, 31);
  const semesterEndMonth = now.getMonth() < 6 ? 5 : 11;
  return new Date(now.getFullYear(), semesterEndMonth + 1, 0);
};

const periodLabels: Record<HRSettings['timeBank']['compensationPeriod'], string> = {
  monthly: 'Mensal',
  quarterly: 'Trimestral',
  semester: 'Semestral',
  annual: 'Anual',
};

export const BancoHoras: React.FC<BancoHorasProps> = ({ members: propMembers = [], currentUser }) => {
  const { timeEntries, settings, permissions: contextPermissions, refresh, loading } = useAppData();
  const { filteredMembers } = useFilteredData();
  const { canCreate, canDelete, isAdminOrManager } = usePermissions(currentUser, contextPermissions);
  const confirm = useConfirm();
  const toast = useToast();

  const members = filteredMembers.length ? filteredMembers : propMembers;
  const hrSettings = normalizeHrSettings(settings?.hr);
  const workdayMinutes = (hrSettings.workdayHours || 8) * 60;
  const toleranceMinutes = hrSettings.timeBank?.toleranceMinutes ?? 10;
  const maxBalanceMinutes = (hrSettings.timeBank?.maxAccumulatedHours || 40) * 60;
  const compensationEnd = getPeriodEnd(hrSettings.timeBank?.compensationPeriod || 'semester');
  const daysToClose = Math.ceil((compensationEnd.getTime() - new Date().getTime()) / 86400000);

  const [now, setNow] = useState(new Date());
  const [activeTab, setActiveTab] = useState<PageTab>('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('current');
  const [entryFilter, setEntryFilter] = useState<EntryFilter>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [manualMode, setManualMode] = useState<ManualMode>('regular');
  const [manualDate, setManualDate] = useState(todayKey());
  const [manualClockIn, setManualClockIn] = useState('09:00');
  const [manualClockOut, setManualClockOut] = useState('18:00');
  const [manualBreak, setManualBreak] = useState(String(hrSettings.lunchBreakMinutes || 0));
  const [manualNotes, setManualNotes] = useState('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(currentUser?.id || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const currentUserId = currentUser?.id || '';
  const currentUserEmail = currentUser?.email || '';

  const currentMember = useMemo(() => {
    if (!currentUser) return null;
    return members.find(member => member.id === currentUserId)
      || members.find(member => currentUserEmail && member.email === currentUserEmail)
      || null;
  }, [currentUser, currentUserEmail, currentUserId, members]);

  const visibleMembers = useMemo(() => {
    if (isAdminOrManager) return members;
    if (currentMember) return members.filter(member => member.id === currentMember.id);
    return members.filter(member => member.id === currentUserId);
  }, [currentMember, currentUserId, isAdminOrManager, members]);

  const visibleEntries = useMemo(() => {
    if (isAdminOrManager) return timeEntries as TimeEntryWithTeamMember[];
    return (timeEntries as TimeEntryWithTeamMember[]).filter(entry => entryBelongsToMember(entry, currentMember || currentUser));
  }, [currentMember, currentUser, isAdminOrManager, timeEntries]);

  const selectedMember = useMemo(() =>
    visibleMembers.find(member => member.id === selectedEmployeeId) || currentMember,
  [currentMember, selectedEmployeeId, visibleMembers]);

  useEffect(() => {
    if (!selectedEmployeeId && currentMember) setSelectedEmployeeId(currentMember.id);
  }, [currentMember, selectedEmployeeId]);

  const canCreateEntry = canCreate('/banco-horas');
  const canDeleteEntry = canDelete('/banco-horas');

  const entryBalance = (entry: TimeEntryWithTeamMember) => {
    const normalized = normalizeType(entry.type);
    if (normalized === 'vacation' || normalized === 'sick') return 0;
    if (!entry.clockOut && entry.clockIn) return 0;
    if (entry.totalMinutes === undefined || entry.totalMinutes === null) return 0;
    const diff = Number(entry.totalMinutes || 0) - workdayMinutes;
    return Math.abs(diff) <= toleranceMinutes ? 0 : diff;
  };

  const memberEntries = (member: TeamMember) =>
    (timeEntries as TimeEntryWithTeamMember[]).filter(entry => entryBelongsToMember(entry, member));

  const memberRows = useMemo(() => visibleMembers.map(member => {
    const entries = memberEntries(member);
    const closedEntries = entries.filter(entry => entry.clockOut || entry.totalMinutes !== undefined);
    const balance = closedEntries.reduce((sum, entry) => sum + entryBalance(entry), 0);
    const monthEntries = closedEntries.filter(entry => entry.date?.startsWith(monthKey()));
    const monthMinutes = monthEntries.reduce((sum, entry) => sum + Number(entry.totalMinutes || 0), 0);
    const openEntries = entries.filter(entry => entry.clockIn && !entry.clockOut).length;
    const clt = (member.contractType || 'CLT') === 'CLT';
    const dailyLimitAlerts = closedEntries.filter(entry => Number(entry.totalMinutes || 0) > 10 * 60).length;
    const overtimeLimitAlerts = closedEntries.filter(entry => entryBalance(entry) > 2 * 60).length;
    const alerts = [
      clt && Math.abs(balance) > maxBalanceMinutes ? 'Saldo acima do limite configurado' : '',
      clt && balance > 0 && daysToClose <= 15 ? 'Saldo positivo próximo do fechamento' : '',
      dailyLimitAlerts > 0 ? 'Há jornada acima de 10h líquidas' : '',
      overtimeLimitAlerts > 0 ? 'Há dia com mais de 2h extras' : '',
      openEntries > 0 ? 'Registro em andamento' : '',
    ].filter(Boolean);
    return {
      member,
      entries,
      closedEntries,
      balance,
      monthMinutes,
      openEntries,
      clt,
      alerts,
      dailyLimitAlerts,
      overtimeLimitAlerts,
    };
  }), [daysToClose, maxBalanceMinutes, timeEntries, visibleMembers, workdayMinutes, toleranceMinutes]);

  const stats = useMemo(() => {
    const totalBalance = memberRows.reduce((sum, row) => sum + row.balance, 0);
    const positive = memberRows.reduce((sum, row) => sum + Math.max(0, row.balance), 0);
    const negative = memberRows.reduce((sum, row) => sum + Math.min(0, row.balance), 0);
    return {
      totalBalance,
      positive,
      negative,
      cltMembers: memberRows.filter(row => row.clt).length,
      riskMembers: memberRows.filter(row => row.alerts.length > 0).length,
      openEntries: memberRows.reduce((sum, row) => sum + row.openEntries, 0),
    };
  }, [memberRows]);

  const activeEntry = useMemo(() => {
    const owner = currentMember || currentUser;
    return visibleEntries.find(entry => entryBelongsToMember(entry, owner) && entry.date === todayKey() && entry.clockIn && !entry.clockOut) || null;
  }, [currentMember, currentUser, visibleEntries]);

  const memberOptions = useMemo(() => [
    { value: 'all', label: 'Todos os membros' },
    ...visibleMembers.map(member => ({ value: member.id, label: member.name, icon: <User className="h-3 w-3" /> })),
  ], [visibleMembers]);

  const filteredEntries = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return visibleEntries
      .filter(entry => {
        const member = members.find(item => entryBelongsToMember(entry, item));
        const balance = entryBalance(entry);
        if (memberFilter !== 'all') {
          const selected = members.find(item => item.id === memberFilter);
          if (!entryBelongsToMember(entry, selected)) return false;
        }
        if (periodFilter === 'current' && !entry.date?.startsWith(monthKey())) return false;
        if (periodFilter === 'previous' && !entry.date?.startsWith(previousMonthKey())) return false;
        if (periodFilter === 'quarter') {
          const date = new Date(`${entry.date || '2000-01-01'}T00:00:00`);
          const limit = new Date();
          limit.setMonth(limit.getMonth() - 3);
          if (Number.isNaN(date.getTime()) || date < new Date(limit.getFullYear(), limit.getMonth(), limit.getDate())) return false;
        }
        if (entryFilter === 'positive' && balance <= 0) return false;
        if (entryFilter === 'negative' && balance >= 0) return false;
        if (entryFilter === 'open' && !(entry.clockIn && !entry.clockOut)) return false;
        if (entryFilter === 'clt' && (member?.contractType || 'CLT') !== 'CLT') return false;
        if (query && ![member?.name, member?.email, entry.date, entry.clockIn, entry.clockOut, entry.notes, typeLabel(entry)]
          .some(value => String(value || '').toLowerCase().includes(query))) return false;
        return true;
      })
      .sort((a, b) => `${b.date || ''}${b.clockIn || ''}`.localeCompare(`${a.date || ''}${a.clockIn || ''}`));
  }, [entryFilter, memberFilter, members, periodFilter, searchQuery, visibleEntries]);

  const hasActiveFilters = Boolean(searchQuery || memberFilter !== 'all' || periodFilter !== 'current' || entryFilter !== 'all');
  const manualNetMinutes = manualMode === 'compensation' ? 0 : calculateNetMinutes(manualClockIn, manualClockOut, Number(manualBreak || 0));
  const manualBalance = manualMode === 'sick' ? 0 : manualNetMinutes - workdayMinutes;
  const isManualValid = Boolean(selectedMember && manualDate && (manualMode === 'compensation' || (parseClock(manualClockIn) !== null && parseClock(manualClockOut) !== null)));

  const openEntryModal = (member?: TeamMember, mode: ManualMode = 'regular') => {
    setSelectedEmployeeId(member?.id || currentMember?.id || currentUserId);
    setManualMode(mode);
    setManualDate(todayKey());
    setManualClockIn('09:00');
    setManualClockOut('18:00');
    setManualBreak(String(hrSettings.lunchBreakMinutes || 0));
    setManualNotes('');
    setIsModalOpen(true);
  };

  const closeEntryModal = () => {
    setIsModalOpen(false);
    setManualNotes('');
    setSaving(false);
  };

  const handleClockIn = async () => {
    const member = currentMember || currentUser;
    if (!member) return;
    const startedAt = new Date();
    const newEntry: TimeEntryWithTeamMember = {
      id: crypto.randomUUID(),
      employeeId: member.id,
      teamMemberId: member.teamMemberId,
      date: todayKey(),
      clockIn: startedAt.toTimeString().slice(0, 5),
      type: 'regular',
      notes: 'Registro iniciado pelo painel.',
      createdAt: startedAt.toISOString(),
    };
    const result = await saveTimeEntry(newEntry);
    if (!result.success) {
      toast.error('Erro ao registrar entrada', result.error || 'Não foi possível iniciar o registro.');
      return;
    }
    await refresh();
    toast.success('Entrada registrada');
  };

  const handleClockOut = async () => {
    if (!activeEntry) return;
    const endedAt = new Date();
    const clockOut = endedAt.toTimeString().slice(0, 5);
    const totalMinutes = calculateNetMinutes(activeEntry.clockIn, clockOut, hrSettings.lunchBreakMinutes || 0);
    const result = await saveTimeEntry({
      ...activeEntry,
      clockOut,
      breakMinutes: hrSettings.lunchBreakMinutes || 0,
      totalMinutes,
      updatedAt: endedAt.toISOString(),
    });
    if (!result.success) {
      toast.error('Erro ao registrar saída', result.error || 'Não foi possível encerrar o registro.');
      return;
    }
    await refresh();
    toast.success('Saída registrada');
  };

  const handleManualEntry = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedMember || !isManualValid) return;
    setSaving(true);
    const modeNotes: Record<ManualMode, string> = {
      regular: 'Ajuste manual',
      overtime: 'Hora extra lançada manualmente',
      compensation: 'Folga compensatória lançada manualmente',
      sick: 'Ausência justificada por atestado',
    };
    const entryType: TimeEntry['type'] = manualMode === 'sick' ? 'sick' : manualMode === 'overtime' ? 'overtime' : 'regular';
    const newEntry: TimeEntryWithTeamMember = {
      id: crypto.randomUUID(),
      employeeId: selectedMember.id,
      teamMemberId: selectedMember.teamMemberId,
      date: manualDate,
      clockIn: manualMode === 'compensation' ? undefined : manualClockIn,
      clockOut: manualMode === 'compensation' ? undefined : manualClockOut,
      breakMinutes: manualMode === 'compensation' ? 0 : Number(manualBreak || 0),
      totalMinutes: manualMode === 'compensation' ? 0 : manualNetMinutes,
      type: entryType,
      notes: [modeNotes[manualMode], manualNotes.trim()].filter(Boolean).join(' - '),
      createdAt: new Date().toISOString(),
    };
    const result = await saveTimeEntry(newEntry);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao salvar registro', result.error || 'Não foi possível salvar o lançamento.');
      return;
    }
    await refresh();
    closeEntryModal();
    toast.success('Registro salvo');
  };

  const handleDelete = async (entry: TimeEntryWithTeamMember) => {
    const ok = await confirm({
      title: 'Excluir registro',
      message: 'Este lançamento sairá do extrato de banco de horas.',
      variant: 'danger',
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
    });
    if (!ok) return;
    const result = await deleteTimeEntry(entry.id);
    if (!result.success) {
      toast.error('Erro ao excluir', result.error || 'Não foi possível excluir o registro.');
      return;
    }
    await refresh();
    toast.success('Registro excluído');
  };

  const clearFilters = () => {
    setSearchQuery('');
    setMemberFilter('all');
    setPeriodFilter('current');
    setEntryFilter('all');
  };

  const balanceBadge = (minutes: number) => {
    const tone = minutes > 0
      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
      : minutes < 0
        ? 'border-red-500/25 bg-red-500/10 text-red-400'
        : 'border-border bg-muted/20 text-muted-foreground';
    return <span className={`inline-flex items-center rounded-full border px-2 py-1 text-xs font-bold ${tone}`}>{formatSigned(minutes)}</span>;
  };

  const renderEmptyState = (title: string, description: string) => (
    <div className="rounded-lg border border-border bg-card p-8 text-center">
      <Clock className="mx-auto h-10 w-10 text-muted-foreground" />
      <p className="mt-3 text-sm font-bold text-foreground">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
    </div>
  );

  const renderEntryCard = (entry: TimeEntryWithTeamMember) => {
    const member = members.find(item => entryBelongsToMember(entry, item));
    const balance = entryBalance(entry);
    return (
      <div key={entry.id} className="rounded-lg border border-border bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-foreground">{formatDate(entry.date)}</p>
            <p className="text-xs text-muted-foreground">{member?.name || 'Membro não vinculado'} · {typeLabel(entry)}</p>
          </div>
          {balanceBadge(balance)}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-lg border border-border bg-muted/20 p-2">
            <p className="font-bold text-foreground">{entry.clockIn || '-'}</p>
            <p className="text-muted-foreground">Entrada</p>
          </div>
          <div className="rounded-lg border border-border bg-muted/20 p-2">
            <p className="font-bold text-foreground">{entry.clockOut || 'Aberto'}</p>
            <p className="text-muted-foreground">Saída</p>
          </div>
          <div className="rounded-lg border border-border bg-muted/20 p-2">
            <p className="font-bold text-foreground">{formatDuration(Number(entry.totalMinutes || 0))}</p>
            <p className="text-muted-foreground">Líquido</p>
          </div>
        </div>
        {entry.notes && <p className="mt-3 text-xs text-muted-foreground">{entry.notes}</p>}
        {canDeleteEntry && (
          <div className="mt-3 flex justify-end">
            <button type="button" onClick={() => handleDelete(entry)} className={secondaryBtn}>
              <Trash2 className="h-4 w-4" /> Excluir
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderDashboard = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.3fr_0.7fr]">
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-foreground">Controle CLT e fechamento</p>
              <p className="text-xs text-muted-foreground">Acompanhe limites configurados, ciclo de compensação e saldos que pedem ação.</p>
            </div>
            <ShieldCheck className="h-5 w-5 text-primary" />
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Ciclo</p>
              <p className="text-lg font-bold text-foreground">{periodLabels[hrSettings.timeBank.compensationPeriod]}</p>
              <p className="text-xs text-muted-foreground">Fecha em {compensationEnd.toLocaleDateString('pt-BR')}</p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Limite interno</p>
              <p className="text-lg font-bold text-foreground">{hrSettings.timeBank.maxAccumulatedHours}h</p>
              <p className="text-xs text-muted-foreground">Tolerância de {toleranceMinutes} min</p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Referência CLT</p>
              <p className="text-lg font-bold text-foreground">{hrSettings.workdayHours}h/dia</p>
              <p className="text-xs text-muted-foreground">{hrSettings.weeklyHours}h semanais</p>
            </div>
          </div>
          <div className="mt-4 rounded-lg border border-amber-500/25 bg-amber-500/10 p-3">
            <p className="text-sm font-bold text-foreground">Pontos de atenção</p>
            <p className="mt-1 text-xs text-muted-foreground">Banco de horas depende do enquadramento e do acordo aplicável. O painel sinaliza jornada acima de 10h, mais de 2h extras no dia, saldo acima do limite interno e saldo positivo perto do fechamento.</p>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-bold text-foreground">Relógio de ponto</p>
          <p className="text-xs text-muted-foreground">Hoje, {now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <p className="mt-3 text-3xl font-bold text-foreground">{now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>
          {activeEntry ? (
            <div className="mt-4 space-y-3">
              <div className="rounded-lg border border-border bg-muted/20 p-3 text-sm text-muted-foreground">Entrada registrada às <strong className="text-foreground">{activeEntry.clockIn}</strong>.</div>
              <button type="button" onClick={handleClockOut} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-red-500 px-4 text-sm font-bold text-white transition-colors hover:bg-red-600">
                <Square className="h-4 w-4 fill-current" /> Registrar saída
              </button>
            </div>
          ) : (
            <button type="button" onClick={handleClockIn} disabled={!canCreateEntry} className={`${primaryBtn} mt-4 h-12 w-full`}>
              <Play className="h-4 w-4 fill-current" /> Registrar entrada
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-bold text-foreground">Membros em atenção</p>
          <div className="mt-3 space-y-2">
            {memberRows.filter(row => row.alerts.length > 0).slice(0, 5).map(row => (
              <div key={row.member.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3">
                <div>
                  <p className="text-sm font-bold text-foreground">{row.member.name}</p>
                  <p className="text-xs text-muted-foreground">{row.alerts[0]}</p>
                </div>
                {balanceBadge(row.balance)}
              </div>
            ))}
            {memberRows.filter(row => row.alerts.length > 0).length === 0 && renderEmptyState('Sem alertas críticos', 'Nenhum saldo ou registro aberto exige ação agora.')}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-bold text-foreground">Últimos lançamentos</p>
          <div className="mt-3 space-y-2">
            {filteredEntries.slice(0, 4).map(renderEntryCard)}
            {filteredEntries.length === 0 && renderEmptyState('Sem registros no período', 'Registre entrada, saída ou ajuste manual para iniciar o extrato.')}
          </div>
        </div>
      </div>
    </div>
  );

  const renderMembers = () => (
    <div className="space-y-3">
      <div className="hidden overflow-hidden rounded-lg border border-border bg-card lg:block">
        <div className="grid grid-cols-[1.4fr_0.8fr_0.8fr_0.8fr_1.2fr_0.6fr] bg-muted/20 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          <span>Membro</span>
          <span>Contrato</span>
          <span>Saldo</span>
          <span>Mês atual</span>
          <span>Alertas</span>
          <span className="text-right">Ações</span>
        </div>
        {memberRows.map(row => (
          <div key={row.member.id} className="grid grid-cols-[1.4fr_0.8fr_0.8fr_0.8fr_1.2fr_0.6fr] items-center border-t border-border px-4 py-3 text-sm hover:bg-muted/20">
            <div>
              <p className="font-bold text-foreground">{row.member.name}</p>
              <p className="text-xs text-muted-foreground">{row.member.email}</p>
            </div>
            <span className="text-muted-foreground">{row.member.contractType || 'CLT'}</span>
            <span>{balanceBadge(row.balance)}</span>
            <span className="font-bold text-foreground">{formatDuration(row.monthMinutes)}</span>
            <span className="text-xs text-muted-foreground">{row.alerts[0] || 'Sem alerta'}</span>
            <div className="flex justify-end gap-2">
              {canCreateEntry && (
                <button type="button" onClick={() => openEntryModal(row.member)} className={iconBtn} aria-label="Adicionar lançamento">
                  <Plus className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-3 lg:hidden">
        {memberRows.map(row => (
          <div key={row.member.id} className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-foreground">{row.member.name}</p>
                <p className="text-xs text-muted-foreground">{row.member.contractType || 'CLT'} · {row.closedEntries.length} registros</p>
              </div>
              {balanceBadge(row.balance)}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-border bg-muted/20 p-2">
                <p className="text-sm font-bold text-foreground">{formatDuration(row.monthMinutes)}</p>
                <p className="text-xs text-muted-foreground">Mês atual</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-2">
                <p className="text-sm font-bold text-foreground">{row.alerts.length}</p>
                <p className="text-xs text-muted-foreground">Alertas</p>
              </div>
            </div>
            {row.alerts[0] && <p className="mt-3 text-xs text-muted-foreground">{row.alerts[0]}</p>}
            {canCreateEntry && (
              <button type="button" onClick={() => openEntryModal(row.member)} className={`${secondaryBtn} mt-3 w-full`}>
                <Plus className="h-4 w-4" /> Lançar ajuste
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  const renderHistory = () => (
    <div className="space-y-3">
      <div className="hidden overflow-hidden rounded-lg border border-border bg-card lg:block">
        <div className="grid grid-cols-[1fr_1.2fr_0.7fr_0.7fr_0.8fr_0.8fr_1.2fr_0.5fr] bg-muted/20 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          <span>Data</span>
          <span>Membro</span>
          <span>Entrada</span>
          <span>Saída</span>
          <span>Líquido</span>
          <span>Saldo</span>
          <span>Observações</span>
          <span className="text-right">Ações</span>
        </div>
        {filteredEntries.map(entry => {
          const member = members.find(item => entryBelongsToMember(entry, item));
          return (
            <div key={entry.id} className="grid grid-cols-[1fr_1.2fr_0.7fr_0.7fr_0.8fr_0.8fr_1.2fr_0.5fr] items-center border-t border-border px-4 py-3 text-sm hover:bg-muted/20">
              <span className="font-bold text-foreground">{formatDate(entry.date)}</span>
              <span className="text-muted-foreground">{member?.name || 'Membro não vinculado'}</span>
              <span className="text-foreground">{entry.clockIn || '-'}</span>
              <span className="text-foreground">{entry.clockOut || <span className="text-amber-400">Aberto</span>}</span>
              <span className="font-bold text-foreground">{formatDuration(Number(entry.totalMinutes || 0))}</span>
              <span>{balanceBadge(entryBalance(entry))}</span>
              <span className="truncate text-xs text-muted-foreground">{entry.notes || typeLabel(entry)}</span>
              <span className="flex justify-end">
                {canDeleteEntry && (
                  <button type="button" onClick={() => handleDelete(entry)} className={iconBtn} aria-label="Excluir registro">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </div>

      <div className="space-y-3 lg:hidden">
        {filteredEntries.map(renderEntryCard)}
      </div>

      {filteredEntries.length === 0 && renderEmptyState(hasActiveFilters ? 'Nenhum resultado para os filtros' : 'Nenhum registro encontrado', hasActiveFilters ? 'Ajuste a busca, membro, período ou situação para continuar.' : 'Crie o primeiro lançamento de banco de horas.')}
    </div>
  );

  if (!currentUser || loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <Modal
        open={isModalOpen}
        onClose={closeEntryModal}
        title="Novo lançamento"
        description="Registre ponto, ajuste manual, hora extra ou folga compensatória."
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Clock className="h-5 w-5" /></span>}
        size="lg"
        footer={
          <div className="flex w-full gap-2">
            <button type="button" onClick={closeEntryModal} className={footerSecondaryBtn}>Cancelar</button>
            <button type="submit" form="time-entry-form" disabled={!isManualValid || saving} className={footerPrimaryBtn}>{saving ? 'Salvando...' : 'Salvar lançamento'}</button>
          </div>
        }
      >
        <form id="time-entry-form" onSubmit={handleManualEntry} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Funcionário</label>
              <CustomDropdown value={selectedEmployeeId} onChange={setSelectedEmployeeId} options={visibleMembers.map(member => ({ value: member.id, label: member.name, icon: <User className="h-3 w-3" /> }))} searchable placeholder="Selecione" />
            </div>
            <div>
              <label className={labelCls}>Tipo</label>
              <CustomDropdown
                value={manualMode}
                onChange={value => setManualMode(value as ManualMode)}
                options={[
                  { value: 'regular', label: 'Jornada regular' },
                  { value: 'overtime', label: 'Hora extra' },
                  { value: 'compensation', label: 'Folga compensatória' },
                  { value: 'sick', label: 'Atestado' },
                ]}
              />
            </div>
            <div>
              <label className={labelCls}>Data</label>
              <input type="date" value={manualDate} onChange={event => setManualDate(event.target.value)} className={inputCls} required />
            </div>
            <div>
              <label className={labelCls}>Intervalo em minutos</label>
              <input type="number" min="0" step="5" value={manualBreak} onChange={event => setManualBreak(event.target.value)} className={inputCls} disabled={manualMode === 'compensation'} />
            </div>
          </div>

          {manualMode !== 'compensation' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Entrada</label>
                <input type="text" inputMode="numeric" placeholder="09:00" value={manualClockIn} onChange={event => setManualClockIn(event.target.value)} className={inputCls} required />
              </div>
              <div>
                <label className={labelCls}>Saída</label>
                <input type="text" inputMode="numeric" placeholder="18:00" value={manualClockOut} onChange={event => setManualClockOut(event.target.value)} className={inputCls} required />
              </div>
            </div>
          )}

          <div className="rounded-lg border border-border bg-muted/20 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-foreground">Prévia do lançamento</p>
                <p className="text-xs text-muted-foreground">{manualMode === 'compensation' ? 'Será lançado como dia sem horas trabalhadas para compensação.' : `${formatDuration(manualNetMinutes)} líquidos após intervalo.`}</p>
              </div>
              {balanceBadge(manualMode === 'sick' ? 0 : manualBalance)}
            </div>
          </div>

          <div>
            <label className={labelCls}>Observações</label>
            <textarea value={manualNotes} onChange={event => setManualNotes(event.target.value)} className={`${inputCls} min-h-24 resize-none`} placeholder="Motivo, aprovação, acordo ou contexto do ajuste..." />
          </div>
        </form>
      </Modal>

      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Banco de Horas</h1>
          <p className="text-sm text-muted-foreground">Controle de ponto, saldos, compensações e alertas CLT.</p>
        </div>
        {canCreateEntry && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={() => openEntryModal(undefined, 'compensation')} className={secondaryBtn}>
              <MinusCircle className="h-4 w-4" /> Folga compensatória
            </button>
            <button type="button" onClick={() => openEntryModal()} className={primaryBtn}>
              <Plus className="h-4 w-4" /> Novo lançamento
            </button>
          </div>
        )}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
        {[
          { label: 'Saldo geral', value: formatSigned(stats.totalBalance), icon: Timer },
          { label: 'Horas positivas', value: formatDuration(stats.positive), icon: TrendingUp },
          { label: 'Horas negativas', value: formatSigned(stats.negative), icon: TrendingDown },
          { label: 'Funcionários CLT', value: stats.cltMembers, icon: ShieldCheck },
          { label: 'Em alerta', value: stats.riskMembers, icon: AlertTriangle },
          { label: 'Registros abertos', value: stats.openEntries, icon: Clock },
        ].map(card => (
          <div key={card.label} className="rounded-lg border border-border bg-card p-3 sm:p-4">
            <card.icon className="h-4 w-4 text-primary" />
            <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{card.label}</p>
            <p className="text-2xl font-bold text-foreground">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="mb-4 rounded-lg border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className={`${inputCls} pl-9`} placeholder="Buscar por funcionário, data, tipo ou observação..." />
          </div>
          <div className="flex max-w-full gap-2 overflow-x-auto">
            <CustomDropdown value={memberFilter} onChange={setMemberFilter} options={memberOptions} className="min-w-44 [&>button]:rounded-full" searchable />
            <CustomDropdown value={periodFilter} onChange={value => setPeriodFilter(value as PeriodFilter)} className="min-w-40 [&>button]:rounded-full" options={[{ value: 'current', label: 'Mês atual' }, { value: 'previous', label: 'Mês anterior' }, { value: 'quarter', label: 'Últimos 3 meses' }, { value: 'all', label: 'Todo o histórico' }]} />
            <CustomDropdown value={entryFilter} onChange={value => setEntryFilter(value as EntryFilter)} className="min-w-40 [&>button]:rounded-full" options={[{ value: 'all', label: 'Todas situações' }, { value: 'positive', label: 'Saldo positivo' }, { value: 'negative', label: 'Saldo negativo' }, { value: 'open', label: 'Em andamento' }, { value: 'clt', label: 'Apenas CLT' }]} />
            {hasActiveFilters && (
              <button type="button" onClick={clearFilters} className={iconBtn} aria-label="Limpar filtros">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        <div className="mt-3 flex max-w-full gap-1 overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
          {[
            ['dashboard', 'Dashboard', CalendarClock],
            ['members', 'Funcionários', Users],
            ['history', 'Extrato', FileText],
          ].map(([key, label, Icon]) => (
            <button key={String(key)} type="button" onClick={() => setActiveTab(key as PageTab)} className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${activeTab === key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
              {React.createElement(Icon as React.ElementType, { className: 'h-4 w-4' })} {String(label)}
            </button>
          ))}
        </div>
      </div>

      {!hrSettings.timeBank.enabled && (
        <div className="mb-4 rounded-lg border border-amber-500/25 bg-amber-500/10 p-4 text-sm text-muted-foreground">
          Banco de horas está desativado nas configurações de RH. Os lançamentos continuam visíveis para conferência.
        </div>
      )}

      {activeTab === 'dashboard' && renderDashboard()}
      {activeTab === 'members' && renderMembers()}
      {activeTab === 'history' && renderHistory()}
    </div>
  );
};
