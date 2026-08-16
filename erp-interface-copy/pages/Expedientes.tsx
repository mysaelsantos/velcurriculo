import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CalendarCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Copy,
  FileCheck2,
  Filter,
  Lightbulb,
  Loader2,
  Moon,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
  Sun,
  Timer,
  UserCog,
  Users,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ScheduleChangeRequest,
  SchedulePublication,
  TeamMember,
  WorkSchedule,
  WorkScheduleException,
} from '../types';
import { CustomDropdown } from '../components/CustomDropdown';
import { MeasuredChartFrame } from '../components/charts/MeasuredChartFrame';
import { useToast } from '../components/Toast';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import {
  getScheduleChangeRequests,
  getSchedulePublications,
  getWorkScheduleExceptions,
  getWorkSchedules,
  saveScheduleChangeRequest,
  saveSchedulePublication,
  saveWorkSchedule,
  saveWorkScheduleException,
  saveWorkSchedulesBulk,
} from '../lib/dataService';
import { buildWorkScheduleMetrics, addDays, getMonday, toDateKey } from '../lib/workScheduleMetrics';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { usePermissions } from '../hooks/usePermissions';
import { supabase } from '../lib/supabase';

interface ExpedientesProps {
  currentUser: TeamMember;
}

type TabKey = 'scale' | 'coverage' | 'requests' | 'publication' | 'insights';
type EditModalState = { memberId: string; dayOfWeek: number } | null;

const DAYS = [
  { key: 1, label: 'Seg', full: 'Segunda' },
  { key: 2, label: 'Ter', full: 'Terça' },
  { key: 3, label: 'Qua', full: 'Quarta' },
  { key: 4, label: 'Qui', full: 'Quinta' },
  { key: 5, label: 'Sex', full: 'Sexta' },
  { key: 6, label: 'Sáb', full: 'Sábado' },
  { key: 0, label: 'Dom', full: 'Domingo' },
];

const TEMPLATES = [
  { name: 'Integral', icon: Sun, startTime: '09:00', endTime: '18:00', breakStart: '12:00', breakEnd: '13:00' },
  { name: 'Meio período', icon: Moon, startTime: '09:00', endTime: '13:00', breakStart: '', breakEnd: '' },
  { name: 'Noturno', icon: Moon, startTime: '14:00', endTime: '22:00', breakStart: '18:00', breakEnd: '19:00' },
];

const TIME_OPTIONS = Array.from({ length: 96 }, (_, index) => {
  const hours = String(Math.floor(index / 4)).padStart(2, '0');
  const minutes = String((index % 4) * 15).padStart(2, '0');
  const value = `${hours}:${minutes}`;
  return { value, label: value };
});

const tabs: { key: TabKey; label: string; icon: React.ElementType }[] = [
  { key: 'scale', label: 'Escala', icon: Calendar },
  { key: 'coverage', label: 'Cobertura', icon: Users },
  { key: 'requests', label: 'Solicitações', icon: FileCheck2 },
  { key: 'publication', label: 'Publicação', icon: CalendarCheck },
  { key: 'insights', label: 'Insights', icon: Sparkles },
];

const requestTypeLabels: Record<ScheduleChangeRequest['type'], string> = {
  day_off: 'Folga',
  shift_swap: 'Troca',
  special_hours: 'Horário especial',
};

const exceptionTypeLabels: Record<WorkScheduleException['type'], string> = {
  blocked: 'Bloqueio',
  day_off: 'Folga',
  special_hours: 'Horário especial',
};

const statusTones = {
  pending: 'border-yellow-500/25 bg-yellow-500/15 text-yellow-500',
  approved: 'border-emerald-500/25 bg-emerald-500/15 text-emerald-500',
  rejected: 'border-red-500/25 bg-red-500/15 text-red-500',
  published: 'border-emerald-500/25 bg-emerald-500/15 text-emerald-500',
  draft: 'border-blue-500/25 bg-blue-500/15 text-blue-500',
  archived: 'border-border bg-muted/20 text-muted-foreground',
};

const primaryButtonClass = 'h-10 rounded-full bg-primary px-4 text-sm font-bold text-white shadow-none transition-colors hover:bg-primary/90';
const secondaryButtonClass = 'h-10 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground shadow-none transition-colors hover:bg-muted';
const modalPrimaryButtonClass = 'h-11 flex-1 rounded-full bg-primary px-4 text-sm font-bold text-white shadow-none transition-colors hover:bg-primary/90';
const modalSecondaryButtonClass = 'h-11 flex-1 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground shadow-none transition-colors hover:bg-muted';
const formLabelClass = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground';
const modalIcon = (Icon: React.ElementType, tone = 'bg-primary/10 text-primary') => (
  <span className={`flex h-10 w-10 items-center justify-center rounded-full ${tone}`}>
    <Icon className="h-5 w-5" />
  </span>
);

type LocalButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'outline';
  size?: 'default' | 'icon';
};

const Button = React.forwardRef<HTMLButtonElement, LocalButtonProps>(
  ({ className = '', type = 'button', variant: _variant, size: _size, ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 ${className}`}
      {...props}
    />
  )
);
Button.displayName = 'ExpedientesButton';

const formatDate = (dateKey: string) => {
  const date = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(date.getTime())) return dateKey;
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
};

const getInitials = (name: string) => name.split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase();

const memberMatchesId = (member: TeamMember, id?: string) => {
  return !!id && (id === member.id || id === member.teamMemberId);
};

const getRoleLabel = (role: TeamMember['role']) => {
  if (role === 'Technician') return 'T\u00e9cnico';
  if (role === 'Manager') return 'Gerente';
  if (role === 'Admin') return 'Admin';
  if (role === 'Attendant') return 'Atendente';
  return role;
};

const Badge: React.FC<{ children: React.ReactNode; tone?: keyof typeof statusTones | 'muted' }> = ({ children, tone = 'muted' }) => {
  const className = tone === 'muted' ? 'border-border bg-muted/20 text-muted-foreground' : statusTones[tone];
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-bold ${className}`}>{children}</span>;
};

const KpiCard: React.FC<{ icon: React.ElementType; label: string; value: string; helper: string; tone?: string }> = ({
  icon: Icon,
  label,
  value,
  helper,
  tone = 'text-primary',
}) => (
  <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
    <div className="mb-2 flex items-center gap-2 text-muted-foreground">
      <Icon className={`h-4 w-4 ${tone}`} />
      <span className="text-[10px] font-bold uppercase tracking-wider">{label}</span>
    </div>
    <div>
      <p className="text-2xl font-bold text-foreground">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{helper}</p>
    </div>
  </div>
);

const TimeDropdown: React.FC<{
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  optional?: boolean;
}> = ({ value, onChange, placeholder = 'Selecionar horário', optional = false }) => (
  <CustomDropdown
    value={value}
    onChange={onChange}
    placeholder={placeholder}
    icon={<Clock className="h-4 w-4" />}
    options={optional ? [{ value: '', label: '--:--' }, ...TIME_OPTIONS] : TIME_OPTIONS}
    searchable
  />
);

export const Expedientes: React.FC<ExpedientesProps> = ({ currentUser }) => {
  const {
    permissions: contextPermissions,
    vacations,
    timeEntries,
    workScheduleExceptions: contextExceptions,
    scheduleChangeRequests: contextRequests,
    schedulePublications: contextPublications,
    setWorkScheduleExceptions,
    setScheduleChangeRequests,
    setSchedulePublications,
  } = useAppData();
  const {
    filteredMembers: members,
    filteredCalendarEvents: calendarEvents,
    selectedUnitId,
  } = useFilteredData();
  const { canCreate, isAdminOrManager } = usePermissions(currentUser, contextPermissions);
  const canManage = isAdminOrManager || canCreate('/expedientes');
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<TabKey>('scale');
  const [weekStart, setWeekStart] = useState(() => getMonday(new Date()));
  const [schedules, setSchedules] = useState<WorkSchedule[]>([]);
  const [exceptions, setExceptions] = useState<WorkScheduleException[]>(contextExceptions || []);
  const [requests, setRequests] = useState<ScheduleChangeRequest[]>(contextRequests || []);
  const [publications, setPublications] = useState<SchedulePublication[]>(contextPublications || []);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [memberFilter, setMemberFilter] = useState('all');
  const [requestStatusFilter, setRequestStatusFilter] = useState('all');

  const [editModal, setEditModal] = useState<EditModalState>(null);
  const [exceptionModalOpen, setExceptionModalOpen] = useState(false);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [copyFrom, setCopyFrom] = useState('');
  const [copyTo, setCopyTo] = useState('');
  const [publicationNotes, setPublicationNotes] = useState('');

  const [editForm, setEditForm] = useState({
    startTime: '09:00',
    endTime: '18:00',
    breakStart: '12:00',
    breakEnd: '13:00',
    isOff: false,
  });
  const [exceptionForm, setExceptionForm] = useState({
    memberId: '',
    date: toDateKey(new Date()),
    type: 'day_off' as WorkScheduleException['type'],
    startTime: '09:00',
    endTime: '18:00',
    breakStart: '',
    breakEnd: '',
    reason: '',
  });
  const [requestForm, setRequestForm] = useState({
    memberId: currentUser.id,
    type: 'day_off' as ScheduleChangeRequest['type'],
    date: toDateKey(new Date()),
    targetMemberId: '',
    startTime: '09:00',
    endTime: '18:00',
    breakStart: '',
    breakEnd: '',
    reason: '',
  });

  const technicians = useMemo(() => {
    return members.filter(member => member.status === 'Active' && ['Technician', 'Admin', 'Manager'].includes(member.role));
  }, [members]);

  const visibleBarbers = useMemo(() => {
    if (memberFilter === 'all') return technicians;
    return technicians.filter(member => member.id === memberFilter);
  }, [technicians, memberFilter]);

  const selectedWeekKey = toDateKey(weekStart);
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, index) => toDateKey(addDays(weekStart, index))), [weekStart]);

  const memberOptions = useMemo(() => [
    { value: 'all', label: 'Todos os profissionais' },
    ...technicians.map(member => ({ value: member.id, label: member.name })),
  ], [technicians]);

  const reloadModuleData = async () => {
    setLoading(true);
    const [scheduleData, exceptionData, requestData, publicationData] = await Promise.all([
      getWorkSchedules(),
      getWorkScheduleExceptions(),
      getScheduleChangeRequests(),
      getSchedulePublications(),
    ]);
    setSchedules(scheduleData);
    setExceptions(exceptionData);
    setRequests(requestData);
    setPublications(publicationData);
    setWorkScheduleExceptions(exceptionData);
    setScheduleChangeRequests(requestData);
    setSchedulePublications(publicationData);
    setLoading(false);
  };

  useEffect(() => {
    reloadModuleData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const channel = supabase
      .channel('admin-expedientes-work-schedules-hot')
      .on(
        'postgres_changes' as any,
        { event: '*', schema: 'public', table: 'work_schedules' },
        () => getWorkSchedules().then(setSchedules).catch(() => {})
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR') {
          console.warn('[Realtime] Expedientes work_schedules channel unavailable.');
          supabase.removeChannel(channel);
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    setExceptions(contextExceptions || []);
  }, [contextExceptions]);

  useEffect(() => {
    setRequests(contextRequests || []);
  }, [contextRequests]);

  useEffect(() => {
    setPublications(contextPublications || []);
  }, [contextPublications]);

  const metrics = useMemo(() => buildWorkScheduleMetrics({
    members: visibleBarbers,
    schedules,
    exceptions,
    requests,
    publications,
    calendarEvents,
    vacations,
    timeEntries,
    weekStart,
    selectedUnitId,
  }), [visibleBarbers, schedules, exceptions, requests, publications, calendarEvents, vacations, timeEntries, weekStart, selectedUnitId]);

  useEffect(() => {
    setPublicationNotes(metrics.publication?.notes || '');
  }, [metrics.publication?.id, metrics.publication?.notes]);

  const getMemberByAnyId = (memberId?: string) => technicians.find(member => memberMatchesId(member, memberId));

  const recordBelongsToMember = (record: { memberId: string; teamMemberId?: string }, memberId: string) => {
    const member = getMemberByAnyId(memberId);
    if (record.memberId === memberId || record.teamMemberId === memberId) return true;
    return !!member && (memberMatchesId(member, record.memberId) || memberMatchesId(member, record.teamMemberId));
  };

  const getSchedule = (memberId: string, dayOfWeek: number) => {
    return schedules.find(schedule => {
      if (schedule.dayOfWeek !== dayOfWeek) return false;
      return recordBelongsToMember(schedule, memberId);
    });
  };

  const getExceptionForDay = (memberId: string, date: string) => {
    return exceptions.find(item => {
      if (item.date !== date || item.status !== 'active') return false;
      return recordBelongsToMember(item, memberId);
    });
  };

  const openEdit = (memberId: string, dayOfWeek: number) => {
    const existing = getSchedule(memberId, dayOfWeek);
    setEditForm({
      startTime: existing?.startTime || '09:00',
      endTime: existing?.endTime || '18:00',
      breakStart: existing?.breakStart || '',
      breakEnd: existing?.breakEnd || '',
      isOff: existing?.isOff ?? false,
    });
    setEditModal({ memberId, dayOfWeek });
  };

  const openException = (memberId = memberFilter === 'all' ? technicians[0]?.id || '' : memberFilter, date = weekDays[0]) => {
    setExceptionForm({
      memberId,
      date,
      type: 'day_off',
      startTime: '09:00',
      endTime: '18:00',
      breakStart: '',
      breakEnd: '',
      reason: '',
    });
    setExceptionModalOpen(true);
  };

  const handleSaveSchedule = async () => {
    if (!editModal) return;
    const member = getMemberByAnyId(editModal.memberId);
    const existing = getSchedule(editModal.memberId, editModal.dayOfWeek);
    const schedule: WorkSchedule = {
      id: existing?.id || crypto.randomUUID(),
      memberId: member?.id || editModal.memberId,
      teamMemberId: member?.teamMemberId,
      dayOfWeek: editModal.dayOfWeek,
      startTime: editForm.isOff ? undefined : editForm.startTime,
      endTime: editForm.isOff ? undefined : editForm.endTime,
      breakStart: editForm.isOff ? undefined : editForm.breakStart || undefined,
      breakEnd: editForm.isOff ? undefined : editForm.breakEnd || undefined,
      isOff: editForm.isOff,
      templateName: editForm.isOff ? 'Folga' : 'Personalizado',
    };
    setSaving(true);
    const result = await saveWorkSchedule(schedule);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao salvar horário', result.error || 'Erro desconhecido');
      return;
    }
    setSchedules(prev => {
      const others = prev.filter(item => item.id !== schedule.id && !(recordBelongsToMember(item, schedule.memberId) && item.dayOfWeek === schedule.dayOfWeek));
      return [...others, schedule];
    });
    setEditModal(null);
    toast.success('Turno recorrente salvo');
  };

  const applyTemplate = async (memberId: string, template: typeof TEMPLATES[0]) => {
    const member = getMemberByAnyId(memberId);
    const weekSchedules: WorkSchedule[] = DAYS.map(day => {
      const existing = getSchedule(memberId, day.key);
      const isSunday = day.key === 0;
      return {
        id: existing?.id || crypto.randomUUID(),
        memberId: member?.id || memberId,
        teamMemberId: member?.teamMemberId,
        dayOfWeek: day.key,
        startTime: isSunday ? undefined : template.startTime,
        endTime: isSunday ? undefined : template.endTime,
        breakStart: isSunday ? undefined : template.breakStart || undefined,
        breakEnd: isSunday ? undefined : template.breakEnd || undefined,
        isOff: isSunday,
        templateName: template.name,
      };
    });
    setSaving(true);
    const result = await saveWorkSchedulesBulk(weekSchedules);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao aplicar modelo', result.error || 'Erro desconhecido');
      return;
    }
    setSchedules(prev => [...prev.filter(item => !recordBelongsToMember(item, memberId)), ...weekSchedules]);
    toast.success(`Modelo "${template.name}" aplicado`);
  };

  const copySchedule = async (fromId: string, toId: string) => {
    const targetMember = getMemberByAnyId(toId);
    const source = schedules.filter(schedule => recordBelongsToMember(schedule, fromId));
    if (!toId || toId === fromId) {
      toast.error('Destino inválido', 'Selecione outro profissional para copiar.');
      return;
    }
    if (source.length === 0) {
      toast.error('Sem escala', 'O profissional de origem não tem horários definidos.');
      return;
    }
    const copies = source.map(schedule => {
      const existing = getSchedule(toId, schedule.dayOfWeek);
      return { ...schedule, id: existing?.id || crypto.randomUUID(), memberId: targetMember?.id || toId, teamMemberId: targetMember?.teamMemberId };
    });
    setSaving(true);
    const result = await saveWorkSchedulesBulk(copies);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao copiar', result.error || 'Erro desconhecido');
      return;
    }
    setSchedules(prev => [...prev.filter(item => !recordBelongsToMember(item, toId)), ...copies]);
    toast.success('Escala copiada');
  };

  const handleSaveException = async () => {
    if (!exceptionForm.memberId || !exceptionForm.date) {
      toast.error('Campos obrigatórios', 'Selecione profissional e data.');
      return;
    }
    const member = getMemberByAnyId(exceptionForm.memberId);
    const exception: WorkScheduleException = {
      id: crypto.randomUUID(),
      memberId: member?.id || exceptionForm.memberId,
      teamMemberId: member?.teamMemberId,
      date: exceptionForm.date,
      type: exceptionForm.type,
      startTime: exceptionForm.type === 'special_hours' ? exceptionForm.startTime : undefined,
      endTime: exceptionForm.type === 'special_hours' ? exceptionForm.endTime : undefined,
      breakStart: exceptionForm.type === 'special_hours' ? exceptionForm.breakStart || undefined : undefined,
      breakEnd: exceptionForm.type === 'special_hours' ? exceptionForm.breakEnd || undefined : undefined,
      reason: exceptionForm.reason || undefined,
      status: 'active',
      source: 'manual',
      createdBy: currentUser.id,
    };
    setSaving(true);
    const result = await saveWorkScheduleException(exception);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao salvar exceção', result.error || 'Erro desconhecido');
      return;
    }
    setExceptions(prev => [exception, ...prev]);
    setWorkScheduleExceptions(prev => [exception, ...prev]);
    setExceptionModalOpen(false);
    toast.success('Exceção adicionada');
  };

  const handleCreateRequest = async () => {
    if (!requestForm.memberId || !requestForm.date || !requestForm.reason.trim()) {
      toast.error('Campos obrigatórios', 'Informe profissional, data e motivo.');
      return;
    }
    const member = getMemberByAnyId(requestForm.memberId);
    const request: ScheduleChangeRequest = {
      id: crypto.randomUUID(),
      memberId: member?.id || requestForm.memberId,
      teamMemberId: member?.teamMemberId,
      requestedBy: currentUser.id,
      type: requestForm.type,
      status: 'pending',
      date: requestForm.date,
      targetMemberId: requestForm.type === 'shift_swap' ? requestForm.targetMemberId || undefined : undefined,
      startTime: requestForm.type === 'special_hours' ? requestForm.startTime : undefined,
      endTime: requestForm.type === 'special_hours' ? requestForm.endTime : undefined,
      breakStart: requestForm.type === 'special_hours' ? requestForm.breakStart || undefined : undefined,
      breakEnd: requestForm.type === 'special_hours' ? requestForm.breakEnd || undefined : undefined,
      reason: requestForm.reason,
    };
    setSaving(true);
    const result = await saveScheduleChangeRequest(request);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao criar solicitação', result.error || 'Erro desconhecido');
      return;
    }
    setRequests(prev => [request, ...prev]);
    setScheduleChangeRequests(prev => [request, ...prev]);
    setRequestModalOpen(false);
    toast.success('Solicitação enviada');
  };

  const reviewRequest = async (request: ScheduleChangeRequest, status: 'approved' | 'rejected') => {
    const reviewed: ScheduleChangeRequest = {
      ...request,
      status,
      reviewedBy: currentUser.id,
      reviewedAt: new Date().toISOString(),
    };
    setSaving(true);
    const result = await saveScheduleChangeRequest(reviewed);
    if (!result.success) {
      setSaving(false);
      toast.error('Erro ao revisar solicitação', result.error || 'Erro desconhecido');
      return;
    }

    if (status === 'approved') {
      const member = getMemberByAnyId(request.memberId) || getMemberByAnyId(request.teamMemberId);
      const exception: WorkScheduleException = {
        id: crypto.randomUUID(),
        memberId: member?.id || request.memberId,
        teamMemberId: request.teamMemberId || member?.teamMemberId,
        date: request.date,
        type: request.type === 'special_hours' ? 'special_hours' : 'day_off',
        startTime: request.type === 'special_hours' ? request.startTime : undefined,
        endTime: request.type === 'special_hours' ? request.endTime : undefined,
        breakStart: request.breakStart,
        breakEnd: request.breakEnd,
        reason: request.reason,
        status: 'active',
        source: 'request',
        requestId: request.id,
        approvedBy: currentUser.id,
      };
      const exceptionResult = await saveWorkScheduleException(exception);
      if (!exceptionResult.success) {
        const rollback: ScheduleChangeRequest = {
          ...request,
          status: 'pending',
          reviewedBy: undefined,
          reviewedAt: undefined,
        };
        await saveScheduleChangeRequest(rollback);
        setSaving(false);
        toast.error('Erro ao aplicar ajuste na escala', exceptionResult.error || 'A exceção automática falhou e a solicitação voltou para pendente.');
        return;
      }
      setExceptions(prev => [exception, ...prev]);
      setWorkScheduleExceptions(prev => [exception, ...prev]);
    }

    setSaving(false);
    setRequests(prev => prev.map(item => item.id === request.id ? reviewed : item));
    setScheduleChangeRequests(prev => prev.map(item => item.id === request.id ? reviewed : item));
    toast.success(status === 'approved' ? 'Solicitação aprovada' : 'Solicitação rejeitada');
  };

  const publishWeek = async () => {
    const publication: SchedulePublication = {
      id: metrics.publication?.id || crypto.randomUUID(),
      weekStart: selectedWeekKey,
      unitId: selectedUnitId === 'all' ? undefined : selectedUnitId,
      status: 'published',
      publishedBy: currentUser.id,
      publishedAt: new Date().toISOString(),
      notes: publicationNotes || undefined,
    };
    setSaving(true);
    const result = await saveSchedulePublication(publication);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao publicar escala', result.error || 'Erro desconhecido');
      return;
    }
    setPublications(prev => [publication, ...prev.filter(item => item.id !== publication.id)]);
    setSchedulePublications(prev => [publication, ...prev.filter(item => item.id !== publication.id)]);
    toast.success('Escala publicada');
  };

  const filteredRequests = requests.filter(request => {
    const inWeek = weekDays.includes(request.date);
    const statusMatch = requestStatusFilter === 'all' || request.status === requestStatusFilter;
    const memberMatch = memberFilter === 'all' || recordBelongsToMember(request, memberFilter);
    return inWeek && statusMatch && memberMatch;
  });

  const editMember = editModal ? getMemberByAnyId(editModal.memberId) : null;
  const editDay = editModal ? DAYS.find(day => day.key === editModal.dayOfWeek) : null;

  const chartColors = ['#f97316', '#10b981', '#3b82f6', '#a855f7', '#f59e0b', '#ef4444'];

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Expedientes</h1>
          <p className="text-sm text-muted-foreground">Escalas, exceções, cobertura e alertas inteligentes da equipe.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button
            type="button"
            variant="outline"
            className={secondaryButtonClass}
            onClick={() => openException()}
            disabled={!canManage || technicians.length === 0}
          >
            <Plus className="h-4 w-4" /> Exceção
          </Button>
          <Button
            type="button"
            className={primaryButtonClass}
            onClick={() => setRequestModalOpen(true)}
            disabled={technicians.length === 0}
          >
            <FileCheck2 className="h-4 w-4" /> Solicitar ajuste
          </Button>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiCard icon={Clock} label="Horas planejadas" value={`${metrics.totals.plannedHours}h`} helper="Semana selecionada" />
        <KpiCard icon={Timer} label="Horas agendadas" value={`${metrics.totals.bookedHours}h`} helper={`${metrics.totals.occupancy}% de ocupação`} tone="text-emerald-500" />
        <KpiCard icon={Users} label="Profissionais" value={String(metrics.totals.activeMembers)} helper="Ativos na escala" tone="text-blue-500" />
        <KpiCard icon={ShieldAlert} label="Alertas" value={String(metrics.totals.conflicts)} helper="Antes de publicar" tone={metrics.totals.conflicts > 0 ? 'text-red-500' : 'text-emerald-500'} />
        <KpiCard icon={FileCheck2} label="Pendências" value={String(metrics.pendingRequests.length)} helper="Solicitações abertas" tone="text-yellow-500" />
        <KpiCard icon={CalendarCheck} label="Publicação" value={metrics.publication?.status === 'published' ? 'OK' : 'Rascunho'} helper={metrics.publication?.publishedAt ? formatDate(metrics.publication.weekStart) : 'Não publicada'} tone="text-violet-500" />
      </div>

      <div className="mb-4 rounded-lg border border-border bg-card p-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="icon" className="h-10 w-10 rounded-full border border-input bg-card text-foreground shadow-none hover:bg-muted" onClick={() => setWeekStart(prev => addDays(prev, -7))}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Semana</p>
              <p className="text-sm font-bold text-foreground">{formatDate(weekDays[0])} - {formatDate(weekDays[6])}</p>
            </div>
            <Button type="button" variant="outline" size="icon" className="h-10 w-10 rounded-full border border-input bg-card text-foreground shadow-none hover:bg-muted" onClick={() => setWeekStart(prev => addDays(prev, 7))}>
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button type="button" variant="outline" className={`hidden sm:inline-flex ${secondaryButtonClass}`} onClick={() => setWeekStart(getMonday(new Date()))}>
              <RotateCcw className="h-4 w-4" /> Hoje
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:w-[520px]">
            <CustomDropdown
              value={memberFilter}
              onChange={setMemberFilter}
              options={memberOptions}
              icon={<Filter className="h-4 w-4" />}
              className="[&>button]:rounded-full"
              searchable
            />
            <CustomDropdown
              value={requestStatusFilter}
              onChange={setRequestStatusFilter}
              options={[
                { value: 'all', label: 'Todos os status' },
                { value: 'pending', label: 'Pendentes' },
                { value: 'approved', label: 'Aprovadas' },
                { value: 'rejected', label: 'Rejeitadas' },
              ]}
              className="[&>button]:rounded-full"
            />
          </div>
        </div>
      </div>

      <div className="mb-4 overflow-x-auto">
        <div className="inline-flex min-w-full rounded-full border border-input bg-muted/20 p-1">
          {tabs.map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${active ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="flex h-56 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Carregando expedientes...
        </div>
      ) : (
        <>
          {activeTab === 'scale' && (
            <div className="space-y-4">
              {canManage && technicians.length > 1 && (
                <div className="rounded-lg border border-border bg-card p-4">
                  <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <Copy className="h-4 w-4 text-primary" />
                        <h3 className="text-sm font-bold text-foreground">Copiar escala recorrente</h3>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">Replica a semana padrão de um profissional para outro sem alterar exceções pontuais.</p>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,220px)_minmax(0,220px)_auto]">
                      <CustomDropdown
                        value={copyFrom}
                        onChange={setCopyFrom}
                        placeholder="Origem"
                        options={technicians.map(member => ({ value: member.id, label: member.name }))}
                        className="[&>button]:rounded-full"
                        searchable
                      />
                      <CustomDropdown
                        value={copyTo}
                        onChange={setCopyTo}
                        placeholder="Destino"
                        options={technicians.filter(member => member.id !== copyFrom).map(member => ({ value: member.id, label: member.name }))}
                        className="[&>button]:rounded-full"
                        searchable
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className={secondaryButtonClass}
                        onClick={() => copySchedule(copyFrom, copyTo)}
                        disabled={saving || !copyFrom || !copyTo}
                      >
                        <Copy className="h-4 w-4" /> Copiar
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              <div className="hidden rounded-lg border border-border bg-card lg:block">
                <div className="grid grid-cols-[220px_repeat(7,minmax(92px,1fr))_160px] border-b border-border bg-muted/20 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <div className="px-4 py-3">Profissional</div>
                  {weekDays.map(date => (
                    <div key={date} className="px-2 py-3 text-center">{formatDate(date)}</div>
                  ))}
                  <div className="px-4 py-3 text-center">Ações</div>
                </div>
                {visibleBarbers.length === 0 ? (
                  <div className="px-6 py-12 text-center text-sm text-muted-foreground">
                    <UserCog className="mx-auto mb-2 h-8 w-8 opacity-40" /> Nenhum profissional ativo encontrado.
                  </div>
                ) : visibleBarbers.map(member => (
                  <div key={member.id} className="grid grid-cols-[220px_repeat(7,minmax(92px,1fr))_160px] border-b border-border/70 last:border-b-0 hover:bg-muted/20">
                    <div className="flex items-center gap-3 px-4 py-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-muted-foreground">
                        {getInitials(member.name)}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-foreground">{member.name}</p>
                        <p className="text-[10px] text-muted-foreground">{getRoleLabel(member.role)}</p>
                      </div>
                    </div>
                    {weekDays.map(date => {
                      const dayOfWeek = new Date(`${date}T12:00:00`).getDay();
                      const schedule = getSchedule(member.id, dayOfWeek);
                      const exception = getExceptionForDay(member.id, date);
                      const isOff = exception ? exception.type !== 'special_hours' : schedule?.isOff;
                      const start = exception?.startTime || schedule?.startTime;
                      const end = exception?.endTime || schedule?.endTime;
                      return (
                        <div key={`${member.id}-${date}`} className="px-1.5 py-2">
                          <button
                            type="button"
                            onClick={() => openEdit(member.id, dayOfWeek)}
                            className={`min-h-16 w-full rounded-lg border px-2 py-2 text-center text-[11px] transition-colors ${isOff
                              ? 'border-red-500/25 bg-red-500/10 text-red-500'
                              : start && end
                                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-500'
                                : 'border-dashed border-input text-muted-foreground hover:border-primary/50'
                              }`}
                          >
                            {isOff ? (
                              <span className="font-bold">{exception ? exceptionTypeLabels[exception.type] : 'Folga'}</span>
                            ) : start && end ? (
                              <>
                                <span className="block font-bold">{start}</span>
                                <span className="block opacity-80">{end}</span>
                              </>
                            ) : (
                              <span>Sem escala</span>
                            )}
                            {exception && <span className="mt-1 block text-[10px] font-semibold text-primary">Exceção</span>}
                          </button>
                        </div>
                      );
                    })}
                    <div className="flex flex-col gap-1 px-3 py-2">
                      {TEMPLATES.slice(0, 2).map(template => (
                        <button
                          key={template.name}
                          type="button"
                          onClick={() => applyTemplate(member.id, template)}
                          disabled={!canManage || saving}
                          className="inline-flex h-10 items-center justify-center rounded-full border border-input bg-card px-3 text-xs font-semibold text-foreground shadow-none transition-colors hover:bg-muted disabled:opacity-50"
                        >
                          <template.icon className="mr-1.5 h-3.5 w-3.5" /> {template.name}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-3 lg:hidden">
                {visibleBarbers.map(member => (
                  <div key={member.id} className="rounded-lg border border-border bg-card p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-xs font-bold text-muted-foreground">{getInitials(member.name)}</div>
                        <div>
                          <p className="text-sm font-bold text-foreground">{member.name}</p>
                          <p className="text-xs text-muted-foreground">{getRoleLabel(member.role)}</p>
                        </div>
                      </div>
                      <Button type="button" variant="outline" className={secondaryButtonClass} onClick={() => openException(member.id, weekDays[0])}>
                        <Plus className="h-4 w-4" /> Exceção
                      </Button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {weekDays.map(date => {
                        const dayOfWeek = new Date(`${date}T12:00:00`).getDay();
                        const schedule = getSchedule(member.id, dayOfWeek);
                        const exception = getExceptionForDay(member.id, date);
                        const isOff = exception ? exception.type !== 'special_hours' : schedule?.isOff;
                        return (
                          <button
                            key={`${member.id}-mobile-${date}`}
                            type="button"
                            onClick={() => openEdit(member.id, dayOfWeek)}
                            className="rounded-lg border border-border bg-muted/20 p-3 text-left transition-colors hover:bg-muted/40 active:bg-muted/40"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-muted-foreground">{formatDate(date)}</span>
                              {exception && <Badge tone="draft">Exceção</Badge>}
                            </div>
                            <p className={`mt-2 text-sm font-bold ${isOff ? 'text-red-500' : 'text-foreground'}`}>
                              {isOff ? 'Folga' : schedule?.startTime && schedule?.endTime ? `${schedule.startTime} - ${schedule.endTime}` : 'Sem escala'}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'coverage' && (
            <div className="grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
              <div className="rounded-lg border border-border bg-card p-4">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-foreground">Planejado vs. agendado</h3>
                    <p className="text-xs text-muted-foreground">Comparação diária da capacidade real.</p>
                  </div>
                  <Clock className="h-4 w-4 text-primary" />
                </div>
                <MeasuredChartFrame height={288}>
                  {({ width, height }) => (
                    <BarChart width={width} height={height} data={metrics.dailyCoverage}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="label" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8 }} />
                      <Bar dataKey="plannedHours" name="Planejado" radius={[6, 6, 0, 0]} fill="#f97316" />
                      <Bar dataKey="bookedHours" name="Agendado" radius={[6, 6, 0, 0]} fill="#10b981" />
                    </BarChart>
                  )}
                </MeasuredChartFrame>
              </div>
              <div className="rounded-lg border border-border bg-card p-4">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-foreground">Utilização por profissional</h3>
                    <p className="text-xs text-muted-foreground">Ranking de ocupação semanal.</p>
                  </div>
                  <Users className="h-4 w-4 text-primary" />
                </div>
                <div className="space-y-3">
                  {metrics.memberUtilization.map((member, index) => (
                    <div key={member.memberId} className="rounded-lg border border-border bg-muted/20 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-bold text-foreground">{member.name}</p>
                        <Badge tone={member.occupancy > 85 ? 'pending' : member.occupancy < 20 ? 'draft' : 'approved'}>{member.occupancy}%</Badge>
                      </div>
                      <div className="mt-3 h-2 rounded-full bg-muted">
                        <div className="h-2 rounded-full" style={{ width: `${Math.min(100, member.occupancy)}%`, backgroundColor: chartColors[index % chartColors.length] }} />
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">{member.bookedHours}h agendadas de {member.plannedHours}h planejadas</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'requests' && (
            <div className="rounded-lg border border-border bg-card">
              <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-bold text-foreground">Solicitações da semana</h3>
                  <p className="text-xs text-muted-foreground">Folgas, trocas e horários especiais pendentes de revisão.</p>
                </div>
                <Button type="button" className={primaryButtonClass} onClick={() => setRequestModalOpen(true)}>
                  <Plus className="h-4 w-4" /> Nova solicitação
                </Button>
              </div>
              <div className="divide-y divide-border">
                {filteredRequests.length === 0 ? (
                  <div className="px-6 py-12 text-center text-sm text-muted-foreground">Nenhuma solicitação encontrada para os filtros atuais.</div>
                ) : filteredRequests.map(request => {
                  const member = getMemberByAnyId(request.memberId) || getMemberByAnyId(request.teamMemberId);
                  return (
                    <div key={request.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
                      <div className="min-w-0">
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <p className="font-bold text-foreground">{member?.name || 'Profissional'}</p>
                          <Badge tone={request.status}>{request.status === 'pending' ? 'Pendente' : request.status === 'approved' ? 'Aprovada' : 'Rejeitada'}</Badge>
                          <Badge>{requestTypeLabels[request.type]}</Badge>
                        </div>
                        <p className="text-sm text-muted-foreground">{formatDate(request.date)} - {request.reason || 'Sem motivo informado'}</p>
                      </div>
                      {canManage && request.status === 'pending' && (
                        <div className="flex gap-2">
                          <Button type="button" variant="outline" className={secondaryButtonClass} onClick={() => reviewRequest(request, 'rejected')} disabled={saving}>
                            <XCircle className="h-4 w-4" /> Rejeitar
                          </Button>
                          <Button type="button" className={primaryButtonClass} onClick={() => reviewRequest(request, 'approved')} disabled={saving}>
                            <Check className="h-4 w-4" /> Aprovar
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'publication' && (
            <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
              <div className="rounded-lg border border-border bg-card p-4">
                <div className="mb-4 flex items-start justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-foreground">Publicação semanal</h3>
                    <p className="text-xs text-muted-foreground">Registra a escala oficial visível para a equipe.</p>
                  </div>
                  <Badge tone={metrics.publication?.status === 'published' ? 'published' : 'draft'}>{metrics.publication?.status === 'published' ? 'Publicado' : 'Rascunho'}</Badge>
                </div>
                <label className={formLabelClass}>Observações</label>
                <textarea
                  value={publicationNotes}
                  onChange={event => setPublicationNotes(event.target.value)}
                  className="min-h-28 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Ex: semana com reforço no sábado e folga compensada na terça."
                />
                <Button type="button" className={`mt-3 w-full ${primaryButtonClass}`} onClick={publishWeek} disabled={!canManage || saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarCheck className="h-4 w-4" />} Publicar escala
                </Button>
              </div>
              <div className="rounded-lg border border-border bg-card p-4">
                <h3 className="text-sm font-bold text-foreground">Checklist antes de publicar</h3>
                <div className="mt-4 space-y-3">
                  {[
                    { ok: metrics.totals.conflicts === 0, label: 'Sem alertas críticos de cobertura' },
                    { ok: metrics.pendingRequests.length === 0, label: 'Sem solicitações pendentes' },
                    { ok: metrics.totals.plannedHours > 0, label: 'Horas planejadas preenchidas' },
                  ].map(item => (
                    <div key={item.label} className="flex items-center gap-3 rounded-lg border border-border bg-muted/20 p-3">
                      {item.ok ? <Check className="h-4 w-4 text-emerald-500" /> : <AlertCircle className="h-4 w-4 text-yellow-500" />}
                      <span className="text-sm font-bold text-foreground">{item.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'insights' && (
            <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
              <div className="rounded-lg border border-border bg-card p-4">
                <div className="mb-4 flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-bold text-foreground">Alertas inteligentes</h3>
                </div>
                <div className="space-y-3">
                  {metrics.conflicts.length === 0 ? (
                    <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-4 text-sm font-semibold text-emerald-500">Nenhum conflito detectado nesta semana.</div>
                  ) : metrics.conflicts.map(alert => (
                    <div key={alert.id} className="rounded-lg border border-border bg-muted/20 p-3">
                      <div className="flex items-start gap-2">
                        <AlertCircle className={`mt-0.5 h-4 w-4 ${alert.tone === 'red' ? 'text-red-500' : alert.tone === 'amber' ? 'text-yellow-500' : 'text-blue-500'}`} />
                        <div>
                          <p className="text-sm font-bold text-foreground">{alert.title}</p>
                          <p className="text-xs text-muted-foreground">{alert.description}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-card p-4">
                <div className="mb-4 flex items-center gap-2">
                  <Lightbulb className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-bold text-foreground">Recomendações acionáveis</h3>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {metrics.recommendations.map(recommendation => (
                    <div key={recommendation.id} className="rounded-lg border border-border bg-muted/20 p-4">
                      <p className="text-sm font-bold text-foreground">{recommendation.title}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{recommendation.description}</p>
                      <Button
                        type="button"
                        variant="outline"
                        className={`mt-3 ${secondaryButtonClass}`}
                        onClick={() => recommendation.action === 'extend_day' && recommendation.date ? openException(memberFilter === 'all' ? technicians[0]?.id : memberFilter, recommendation.date) : setActiveTab(recommendation.action === 'resolve_conflict' ? 'insights' : 'publication')}
                      >
                        Revisar
                      </Button>
                    </div>
                  ))}
                </div>
                <MeasuredChartFrame height={256} className="mt-4 w-full">
                  {({ width, height }) => (
                    <LineChart width={width} height={height} data={metrics.dailyCoverage}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="label" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8 }} />
                      <Line type="monotone" dataKey="occupancy" name="Ocupação %" stroke="#f97316" strokeWidth={3} dot={{ r: 4 }} />
                    </LineChart>
                  )}
                </MeasuredChartFrame>
              </div>
            </div>
          )}
        </>
      )}

      <Modal
        open={!!editModal}
        onClose={() => setEditModal(null)}
        title="Editar turno recorrente"
        description={`${editMember?.name || 'Profissional'} - ${editDay?.full || ''}`}
        icon={modalIcon(Clock)}
        size="md"
        footer={(
          <>
            <Button type="button" variant="outline" className={modalSecondaryButtonClass} onClick={() => setEditModal(null)}>Cancelar</Button>
            <Button type="button" className={modalPrimaryButtonClass} onClick={handleSaveSchedule} disabled={saving || !canManage}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Salvar turno
            </Button>
          </>
        )}
      >
        <div>
          <label className="mb-2 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Modelo rápido</label>
          <div className="grid grid-cols-3 gap-2">
            {TEMPLATES.map(template => (
              <button
                key={template.name}
                type="button"
                onClick={() => setEditForm({ startTime: template.startTime, endTime: template.endTime, breakStart: template.breakStart, breakEnd: template.breakEnd, isOff: false })}
                className="min-h-[72px] rounded-lg border border-border bg-card p-3 text-center text-xs font-bold text-foreground shadow-none transition-colors hover:border-primary/40 hover:bg-muted/30"
              >
                <template.icon className="mx-auto mb-1 h-4 w-4 text-primary" />
                {template.name}
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-3 rounded-lg bg-muted/20 p-3 text-xs font-semibold text-foreground">
          <input type="checkbox" checked={editForm.isOff} onChange={event => setEditForm(prev => ({ ...prev, isOff: event.target.checked }))} className="h-4 w-4 accent-primary" />
          Folga / dia sem atendimento
        </label>
        {!editForm.isOff && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><Clock className="h-3 w-3" /> Entrada</label>
              <TimeDropdown value={editForm.startTime} onChange={value => setEditForm(prev => ({ ...prev, startTime: value }))} />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><Clock className="h-3 w-3" /> Saída</label>
              <TimeDropdown value={editForm.endTime} onChange={value => setEditForm(prev => ({ ...prev, endTime: value }))} />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><Coffee className="h-3 w-3" /> Início do intervalo</label>
              <TimeDropdown value={editForm.breakStart} onChange={value => setEditForm(prev => ({ ...prev, breakStart: value }))} optional />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><Coffee className="h-3 w-3" /> Fim do intervalo</label>
              <TimeDropdown value={editForm.breakEnd} onChange={value => setEditForm(prev => ({ ...prev, breakEnd: value }))} optional />
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={exceptionModalOpen}
        onClose={() => setExceptionModalOpen(false)}
        title="Nova exceção"
        description="Crie folgas pontuais, bloqueios ou horários especiais."
        icon={modalIcon(Calendar)}
        size="md"
        footer={(
          <>
            <Button type="button" variant="outline" className={modalSecondaryButtonClass} onClick={() => setExceptionModalOpen(false)}>Cancelar</Button>
            <Button type="button" className={modalPrimaryButtonClass} onClick={handleSaveException} disabled={saving || !canManage}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Salvar exceção
            </Button>
          </>
        )}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={formLabelClass}>Profissional</label>
            <CustomDropdown value={exceptionForm.memberId} onChange={value => setExceptionForm(prev => ({ ...prev, memberId: value }))} options={technicians.map(member => ({ value: member.id, label: member.name }))} searchable />
          </div>
          <div>
            <label className={formLabelClass}>Data</label>
            <Input type="date" className="h-10 bg-background" value={exceptionForm.date} onChange={event => setExceptionForm(prev => ({ ...prev, date: event.target.value }))} />
          </div>
          <div className="sm:col-span-2">
            <label className={formLabelClass}>Tipo</label>
            <CustomDropdown
              value={exceptionForm.type}
              onChange={value => setExceptionForm(prev => ({ ...prev, type: value as WorkScheduleException['type'] }))}
              options={[
                { value: 'day_off', label: 'Folga pontual' },
                { value: 'blocked', label: 'Bloqueio operacional' },
                { value: 'special_hours', label: 'Horário especial' },
              ]}
            />
          </div>
          {exceptionForm.type === 'special_hours' && (
            <>
              <div>
                <label className={formLabelClass}>Entrada</label>
                <TimeDropdown value={exceptionForm.startTime} onChange={value => setExceptionForm(prev => ({ ...prev, startTime: value }))} />
              </div>
              <div>
                <label className={formLabelClass}>Saída</label>
                <TimeDropdown value={exceptionForm.endTime} onChange={value => setExceptionForm(prev => ({ ...prev, endTime: value }))} />
              </div>
            </>
          )}
          <div className="sm:col-span-2">
            <label className={formLabelClass}>Motivo</label>
            <Input className="h-10 bg-background" value={exceptionForm.reason} onChange={event => setExceptionForm(prev => ({ ...prev, reason: event.target.value }))} placeholder="Ex: folga compensatória, manutenção, evento externo..." />
          </div>
        </div>
      </Modal>

      <Modal
        open={requestModalOpen}
        onClose={() => setRequestModalOpen(false)}
        title="Solicitar ajuste"
        description="A aprovação gera uma exceção automática na escala."
        icon={modalIcon(FileCheck2)}
        size="md"
        footer={(
          <>
            <Button type="button" variant="outline" className={modalSecondaryButtonClass} onClick={() => setRequestModalOpen(false)}>Cancelar</Button>
            <Button type="button" className={modalPrimaryButtonClass} onClick={handleCreateRequest} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />} Enviar
            </Button>
          </>
        )}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={formLabelClass}>Profissional</label>
            <CustomDropdown value={requestForm.memberId} onChange={value => setRequestForm(prev => ({ ...prev, memberId: value }))} options={technicians.map(member => ({ value: member.id, label: member.name }))} searchable />
          </div>
          <div>
            <label className={formLabelClass}>Data</label>
            <Input type="date" className="h-10 bg-background" value={requestForm.date} onChange={event => setRequestForm(prev => ({ ...prev, date: event.target.value }))} />
          </div>
          <div className="sm:col-span-2">
            <label className={formLabelClass}>Tipo</label>
            <CustomDropdown
              value={requestForm.type}
              onChange={value => setRequestForm(prev => ({ ...prev, type: value as ScheduleChangeRequest['type'] }))}
              options={[
                { value: 'day_off', label: 'Folga' },
                { value: 'shift_swap', label: 'Troca de turno' },
                { value: 'special_hours', label: 'Horário especial' },
              ]}
            />
          </div>
          {requestForm.type === 'shift_swap' && (
            <div className="sm:col-span-2">
              <label className={formLabelClass}>Trocar com</label>
              <CustomDropdown value={requestForm.targetMemberId} onChange={value => setRequestForm(prev => ({ ...prev, targetMemberId: value }))} options={technicians.filter(member => member.id !== requestForm.memberId).map(member => ({ value: member.id, label: member.name }))} searchable />
            </div>
          )}
          {requestForm.type === 'special_hours' && (
            <>
              <div>
                <label className={formLabelClass}>Entrada</label>
                <TimeDropdown value={requestForm.startTime} onChange={value => setRequestForm(prev => ({ ...prev, startTime: value }))} />
              </div>
              <div>
                <label className={formLabelClass}>Saída</label>
                <TimeDropdown value={requestForm.endTime} onChange={value => setRequestForm(prev => ({ ...prev, endTime: value }))} />
              </div>
            </>
          )}
          <div className="sm:col-span-2">
            <label className={formLabelClass}>Motivo</label>
            <Input className="h-10 bg-background" value={requestForm.reason} onChange={event => setRequestForm(prev => ({ ...prev, reason: event.target.value }))} placeholder="Descreva o motivo do ajuste" />
          </div>
        </div>
      </Modal>
    </div>
  );
};
