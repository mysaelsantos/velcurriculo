import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  AlertCircle,
  ArrowRight,
  BadgeDollarSign,
  Banknote,
  Bell,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  Menu,
  MessageCircle,
  Plus,
  PenTool,
  Search,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Star,
  Target,
  Trophy,
  TrendingUp,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { apiUrl } from '../lib/apiUrl';
import { authService, AuthUser } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { buildCommissionPreviewRows, createComandaFromAppointment, getBarberCommissionCoach, getSubscriptions, saveComandaItem, saveWithdrawal, syncCommissionsForClosedComandas } from '../lib/dataService';
import { getRealtimeRow, removeById, upsertById } from '../lib/realtimeSync';
import { safeParseJsonArray } from '../lib/utils';
import { calculateStudioCommission, normalizeBookingChannel, normalizeCompensationProfile } from '../lib/studioCommissionEngine';
import { uploadStoreAsset, useFieldAppSettings } from '../hooks/useStoreCustomization';
import { useQueryClient } from '@tanstack/react-query';
import {
  CashMovement,
  CashSession,
  CalendarEvent,
  Client,
  Commission,
  CommissionForecast,
  CommissionRule,
  CommissionRuleTarget,
  CommissionRuleTier,
  Comanda,
  ComandaItem,
  Goal,
  PersonalTask,
  PersonalTaskHistoryEntry,
  Service,
  Subscription,
  TattooProject,
  TattooProjectSession,
  TattooColorMode,
  TattooQuoteRequest,
  TeamMember,
  Unit,
  UnitMember,
  Withdrawal,
  WorkSchedule,
  WorkScheduleException,
} from '../types';
import { getEffectiveScheduleForDate } from '../lib/calendarAvailability';
import {
  MobileBottomNav,
  MobileInstallBanner,
  MobileSheetModal,
  MobileTab,
  MobileToast,
  useMobileModal,
  useMobileToast,
} from '../components/mobile/MobilePwaShell';
import { MeasuredChartFrame } from '../components/charts/MeasuredChartFrame';

type FieldView = 'today' | 'agenda' | 'tasks' | 'goals' | 'quotes' | 'cash' | 'profile';
type ProfileScreen = 'main' | 'professional' | 'commissions' | 'schedule' | 'payments';
type AgendaRange = 'day' | 'week' | 'month';
type AgendaPeriod = 'all' | 'morning' | 'afternoon' | 'evening';

type FieldGlassConfig = {
  background: string;
  opacity: number;
  blur: number;
  borderOpacity: number;
  highlightOpacity: number;
  shadowOpacity: number;
  indicator: string;
  indicatorOpacity: number;
};

const DEFAULT_FIELD_GLASS_CONFIG: FieldGlassConfig = {
  background: '#121212',
  opacity: 0.66,
  blur: 5,
  borderOpacity: 0.03,
  highlightOpacity: 0.3,
  shadowOpacity: 0.72,
  indicator: '#c79a13',
  indicatorOpacity: 0.19,
};

function normalizeHexColor(value: string, fallback: string) {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function hexToRgba(hex: string, alpha: number) {
  const safeHex = normalizeHexColor(hex, '#121212');
  const numeric = parseInt(safeHex.slice(1), 16);
  const r = (numeric >> 16) & 255;
  const g = (numeric >> 8) & 255;
  const b = numeric & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function extractBackgroundColor(background: string, fallback = DEFAULT_FIELD_GLASS_CONFIG.background) {
  const hex = background.match(/#[0-9a-f]{6}\b/i)?.[0];
  if (hex) return normalizeHexColor(hex, fallback);

  const rgb = background.match(/rgba?\(([^)]+)\)/i)?.[1]
    ?.split(',')
    .slice(0, 3)
    .map((part) => clampNumber(part.trim(), 0, 255, 0));
  if (rgb?.length === 3) {
    return `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
  }

  return fallback;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number) {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, numeric));
}

function normalizeGlassConfig(value: unknown): FieldGlassConfig {
  const source = (value && typeof value === 'object' ? value : {}) as Partial<FieldGlassConfig>;
  return {
    background: normalizeHexColor(String(source.background || ''), DEFAULT_FIELD_GLASS_CONFIG.background),
    opacity: clampNumber(source.opacity, 0, 1, DEFAULT_FIELD_GLASS_CONFIG.opacity),
    blur: clampNumber(source.blur, 0, 28, DEFAULT_FIELD_GLASS_CONFIG.blur),
    borderOpacity: clampNumber(source.borderOpacity, 0, 0.5, DEFAULT_FIELD_GLASS_CONFIG.borderOpacity),
    highlightOpacity: clampNumber(source.highlightOpacity, 0, 1, DEFAULT_FIELD_GLASS_CONFIG.highlightOpacity),
    shadowOpacity: clampNumber(source.shadowOpacity, 0, 0.8, DEFAULT_FIELD_GLASS_CONFIG.shadowOpacity),
    indicator: normalizeHexColor(String(source.indicator || ''), DEFAULT_FIELD_GLASS_CONFIG.indicator),
    indicatorOpacity: clampNumber(source.indicatorOpacity, 0, 0.55, DEFAULT_FIELD_GLASS_CONFIG.indicatorOpacity),
  };
}

function safeParseJsonObject<T extends Record<string, unknown>>(value: unknown, fallback: T = {} as T): T {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as T;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as T;
    } catch { /* use fallback */ }
  }
  return fallback;
}

interface FreeSlot {
  id: string;
  dateKey: string;
  startTime: string;
  endTime: string;
}

type AgendaTimelineItem =
  | { id: string; kind: 'event'; startTime: string; endTime: string; event: CalendarEvent }
  | { id: string; kind: 'free'; startTime: string; endTime: string; slot: FreeSlot };

interface FieldData {
  members: TeamMember[];
  clients: Client[];
  services: Service[];
  events: CalendarEvent[];
  workSchedules: WorkSchedule[];
  workScheduleExceptions: WorkScheduleException[];
  comandas: Comanda[];
  commissions: Commission[];
  commissionRules: CommissionRule[];
  commissionRuleTiers: CommissionRuleTier[];
  commissionRuleTargets: CommissionRuleTarget[];
  withdrawals: Withdrawal[];
  goals: Goal[];
  tasks: PersonalTask[];
  FieldNotifications: FieldInboxNotification[];
  quoteRequests: TattooQuoteRequest[];
  tattooProjects: TattooProject[];
  tattooProjectSessions: TattooProjectSession[];
  cashSessions: CashSession[];
  cashMovements: CashMovement[];
  subscriptions: Subscription[];
  units: Unit[];
  unitMembers: UnitMember[];
  cashAvailable: boolean;
}

interface FieldBranding {
  name: string;
  logo: string;
  primaryColor: string;
}

interface FieldInboxNotification {
  id: string;
  recipientId: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  targetUrl?: string;
  imageUrl?: string;
  mediaUrl?: string;
  image?: string;
  sourceTable?: string;
  sourceId?: string;
  createdAt: string;
}

interface FieldNotification {
  id: string;
  category: 'all' | 'agenda' | 'caixa' | 'financeiro' | 'tarefas';
  title: string;
  description: string;
  details?: string;
  view?: FieldView;
  tone?: 'default' | 'warning' | 'success' | 'money';
  read?: boolean;
  imageUrl?: string;
}

const EMPTY_DATA: FieldData = {
  members: [],
  clients: [],
  services: [],
  events: [],
  workSchedules: [],
  workScheduleExceptions: [],
  comandas: [],
  commissions: [],
  commissionRules: [],
  commissionRuleTiers: [],
  commissionRuleTargets: [],
  withdrawals: [],
  goals: [],
  tasks: [],
  FieldNotifications: [],
  quoteRequests: [],
  tattooProjects: [],
  tattooProjectSessions: [],
  cashSessions: [],
  cashMovements: [],
  subscriptions: [],
  units: [],
  unitMembers: [],
  cashAvailable: true,
};

const DEFAULT_ADMIN_PRIMARY = '#00BF62';
const DEFAULT_ADMIN_BG = 'linear-gradient(180deg, #0a0a0a 0%, #111111 48%, #09090b 100%)';
const DEFAULT_COMPANY_LOGO = `${import.meta.env.VITE_SUPABASE_URL || ''}/storage/v1/object/public/avatars/public/company_logo_1770648773851`;
const FIELD_BOOT_LOADING_KEY = 'field_app_boot_loading_seen';
const FIELD_TASK_META_KEY = 'field_task_meta_v1';
const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY || '';

const statusMeta: Record<string, { label: string; color: string; bg: string }> = {
  confirmed: { label: 'Confirmado', color: '#60a5fa', bg: 'rgba(59,130,246,0.14)' },
  arrived: { label: 'Chegou', color: '#f59e0b', bg: 'rgba(245,158,11,0.14)' },
  in_service: { label: 'Em atendimento', color: '#8b5cf6', bg: 'rgba(139,92,246,0.16)' },
  completed: { label: 'Concluído', color: '#22c55e', bg: 'rgba(34,197,94,0.14)' },
  no_show: { label: 'Ausente', color: '#f97316', bg: 'rgba(249,115,22,0.14)' },
  cancelled: { label: 'Cancelado', color: '#ef4444', bg: 'rgba(239,68,68,0.14)' },
  blocked: { label: 'Bloqueio', color: '#a3a3a3', bg: 'rgba(163,163,163,0.12)' },
};
const WEEKDAYS_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS_PT = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

function toDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function money(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
}

function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number);
  if (!year || !month || !day) return new Date();
  return new Date(year, month - 1, day);
}

function formatDateKey(dateKey: string) {
  if (!dateKey) return 'Selecionar dia';
  return parseDateKey(dateKey).toLocaleDateString('pt-BR');
}

function formatMonthTitle(date: Date) {
  return date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

function shouldShowFieldBootLoading() {
  try {
    return sessionStorage.getItem(FIELD_BOOT_LOADING_KEY) !== '1';
  } catch {
    return true;
  }
}

function markFieldBootLoadingSeen() {
  try {
    sessionStorage.setItem(FIELD_BOOT_LOADING_KEY, '1');
  } catch {
    /* ignore storage restrictions */
  }
}

function normalizeTaskHistory(value: unknown): PersonalTaskHistoryEntry[] {
  const parsed = typeof value === 'string' ? safeParseJsonArray(value) : value;
  return Array.isArray(parsed)
    ? parsed
        .filter((item: any) => item?.text && item?.createdAt)
        .map((item: any) => ({
          id: String(item.id || crypto.randomUUID()),
          type: ['created', 'note', 'pending_reason', 'completed', 'reopened'].includes(item.type) ? item.type : 'note',
          text: String(item.text),
          createdAt: item.createdAt,
        }))
    : [];
}

function readTaskMeta(taskId: number | string) {
  if (typeof window === 'undefined') return {};
  try {
    const all = JSON.parse(localStorage.getItem(FIELD_TASK_META_KEY) || '{}');
    return all[String(taskId)] || {};
  } catch {
    return {};
  }
}

function writeTaskMeta(taskId: number | string, meta: Partial<PersonalTask>) {
  if (typeof window === 'undefined') return;
  try {
    const all = JSON.parse(localStorage.getItem(FIELD_TASK_META_KEY) || '{}');
    all[String(taskId)] = { ...(all[String(taskId)] || {}), ...meta };
    localStorage.setItem(FIELD_TASK_META_KEY, JSON.stringify(all));
  } catch {
    /* ignore storage restrictions */
  }
}

function normalizeFieldView(value: string | null | undefined): FieldView | null {
  if (value === 'create' || value === 'tasks' || value === 'cash') return 'today';
  if (value === 'goals') return 'profile';
  return value === 'today' || value === 'agenda' || value === 'quotes' || value === 'profile'
    ? value
    : null;
}

function getInitialFieldView(fallback: string): FieldView {
  const fromSettings = normalizeFieldView(fallback);
  if (typeof window === 'undefined') return fromSettings || 'today';
  const hash = window.location.hash || '';
  const queryIndex = hash.indexOf('?');
  if (queryIndex >= 0) {
    const params = new URLSearchParams(hash.slice(queryIndex + 1));
    return normalizeFieldView(params.get('view')) || fromSettings || 'today';
  }
  return fromSettings || 'today';
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

async function readPushApiError(response: Response) {
  const contentType = response.headers.get('content-type') || '';
  let detail = '';
  try {
    if (contentType.includes('application/json')) {
      const json = await response.json();
      detail = json?.detail || json?.error || '';
    } else {
      detail = await response.text();
    }
  } catch {
    detail = '';
  }

  if (response.status === 404) {
    return 'Endpoint /api/push não encontrado. No dev local, rode com Vercel Dev ou publique para testar push.';
  }
  if (detail.includes('SUPABASE_SERVICE_ROLE_KEY')) {
    return 'SUPABASE_SERVICE_ROLE_KEY não está configurada no servidor.';
  }
  if (/recipient(Type|Id)|schema cache|Could not find|column/i.test(detail)) {
    return 'Banco ainda sem colunas de destinatário. Execute a migração technician_push_notifications.sql.';
  }
  return detail || 'Não foi possível salvar este dispositivo.';
}

function minutesBetween(start: string, end: string) {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  return Math.max(15, (eh * 60 + em) - (sh * 60 + sm));
}

function addMinutes(time: string, minutes: number) {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function timeToMinutes(time = '00:00') {
  const [h, m] = time.split(':').map(Number);
  return (Number(h) || 0) * 60 + (Number(m) || 0);
}

function normalizeAgendaRange(value?: string | null): AgendaRange {
  return value === 'week' || value === 'month' ? value : 'day';
}

function normalizeAgendaPeriod(value?: string | null): AgendaPeriod {
  return value === 'morning' || value === 'afternoon' || value === 'evening' ? value : 'all';
}

function getEventDateKey(event: CalendarEvent) {
  return toDateKey(new Date(event.year, event.month, event.date));
}

function startOfWeek(date: Date) {
  const result = new Date(date);
  const day = result.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  result.setDate(result.getDate() + diff);
  result.setHours(0, 0, 0, 0);
  return result;
}

function getRangeBounds(range: AgendaRange, dateKey: string) {
  const selected = parseDateKey(dateKey);
  if (range === 'week') {
    const start = startOfWeek(selected);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return { startKey: toDateKey(start), endKey: toDateKey(end) };
  }
  if (range === 'month') {
    const start = new Date(selected.getFullYear(), selected.getMonth(), 1);
    const end = new Date(selected.getFullYear(), selected.getMonth() + 1, 0);
    return { startKey: toDateKey(start), endKey: toDateKey(end) };
  }
  return { startKey: dateKey, endKey: dateKey };
}

function getRangeLabel(range: AgendaRange, dateKey: string) {
  const { startKey, endKey } = getRangeBounds(range, dateKey);
  if (range === 'day') return 'Visão diária';
  if (range === 'month') return formatMonthTitle(parseDateKey(dateKey));
  return `${formatDateKey(startKey)} - ${formatDateKey(endKey)}`;
}

function getEventPeriod(event: CalendarEvent): AgendaPeriod {
  const minutes = timeToMinutes(event.startTime);
  if (minutes < 12 * 60) return 'morning';
  if (minutes < 18 * 60) return 'afternoon';
  return 'evening';
}

function periodLabel(period: AgendaPeriod) {
  return period === 'morning' ? 'Manhã' : period === 'afternoon' ? 'Tarde' : period === 'evening' ? 'Noite' : 'Todo dia';
}

function isBlockingForAvailability(event: CalendarEvent) {
  return event.status !== 'cancelled' && event.status !== 'no_show';
}

function getScheduleForDate(workSchedules: WorkSchedule[], dateKey: string, exceptions: WorkScheduleException[] = [], memberId?: string) {
  const date = parseDateKey(dateKey);
  const firstSchedule = workSchedules[0];
  return getEffectiveScheduleForDate({
    memberId: memberId || firstSchedule?.memberId,
    teamMemberId: firstSchedule?.teamMemberId,
    dateKey,
    dayOfWeek: date.getDay(),
    schedules: workSchedules,
    exceptions,
  });
}

function buildFreeSlots(dateKey: string, workSchedules: WorkSchedule[], events: CalendarEvent[], exceptions: WorkScheduleException[] = [], memberId?: string) {
  const todayKey = toDateKey();
  if (dateKey < todayKey) return [];
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const schedule = getScheduleForDate(workSchedules, dateKey, exceptions, memberId);
  if (!schedule) return [];

  const occupied = events
    .filter((event) => getEventDateKey(event) === dateKey && isBlockingForAvailability(event))
    .map((event) => ({ start: timeToMinutes(event.startTime), end: timeToMinutes(event.endTime) }));
  const breaks = schedule.breakStart && schedule.breakEnd
    ? [{ start: timeToMinutes(schedule.breakStart), end: timeToMinutes(schedule.breakEnd) }]
    : [];
  const start = timeToMinutes(schedule.startTime);
  const end = timeToMinutes(schedule.endTime);
  const slots: FreeSlot[] = [];

  for (let current = start; current + 30 <= end; current += 30) {
    const slotStart = `${String(Math.floor(current / 60)).padStart(2, '0')}:${String(current % 60).padStart(2, '0')}`;
    const slotEnd = addMinutes(slotStart, 30);
    const slotEndMinutes = current + 30;
    const hasBreak = breaks.some((item) => current < item.end && slotEndMinutes > item.start);
    const hasEvent = occupied.some((item) => current < item.end && slotEndMinutes > item.start);
    const isPastTodaySlot = dateKey === todayKey && current <= currentMinutes;
    if (!hasBreak && !hasEvent && !isPastTodaySlot) {
      slots.push({ id: `${dateKey}-${slotStart}`, dateKey, startTime: slotStart, endTime: slotEnd });
    }
  }
  return slots;
}

function buildBookingSlots(dateKey: string, workSchedules: WorkSchedule[], events: CalendarEvent[], duration = 30, interval = 30, exceptions: WorkScheduleException[] = [], memberId?: string) {
  const todayKey = toDateKey();
  if (dateKey < todayKey) return [];
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const schedule = getScheduleForDate(workSchedules, dateKey, exceptions, memberId);
  if (!schedule) return [];

  const occupied = events
    .filter((event) => getEventDateKey(event) === dateKey && isBlockingForAvailability(event))
    .map((event) => ({ start: timeToMinutes(event.startTime), end: timeToMinutes(event.endTime) }));
  const breaks = schedule.breakStart && schedule.breakEnd
    ? [{ start: timeToMinutes(schedule.breakStart), end: timeToMinutes(schedule.breakEnd) }]
    : [];
  const start = timeToMinutes(schedule.startTime);
  const end = timeToMinutes(schedule.endTime);
  const slots: { time: string; endTime: string }[] = [];

  for (let current = start; current + duration <= end; current += interval) {
    const time = `${String(Math.floor(current / 60)).padStart(2, '0')}:${String(current % 60).padStart(2, '0')}`;
    const slotEnd = current + duration;
    const hasBreak = breaks.some((item) => current < item.end && slotEnd > item.start);
    const hasEvent = occupied.some((item) => current < item.end && slotEnd > item.start);
    const isPastTodaySlot = dateKey === todayKey && current <= currentMinutes;
    if (!hasBreak && !hasEvent && !isPastTodaySlot) {
      slots.push({ time, endTime: addMinutes(time, duration) });
    }
  }
  return slots;
}

function isSubscriptionEligible(subscription: Subscription | undefined, eventDate = new Date(), technicianId?: string, unitId?: string) {
  if (!subscription?.plan) return false;
  const activeStatus = subscription.status === 'active';
  const softActive = (subscription.status === 'paused' || subscription.status === 'cancelled') &&
    !!subscription.endDate && new Date(subscription.endDate) > new Date();
  if (!activeStatus && !softActive) return false;

  const plan = subscription.plan;
  const allowedUnitIds = safeParseJsonArray<string>(plan.allowedUnitIds);
  const excludedProfessionals = safeParseJsonArray<string>(plan.excludedProfessionals);
  const disabledDays = safeParseJsonArray<number>(plan.disabledDays);
  const unitOk = plan.unitScope === 'all' || allowedUnitIds.length === 0 || !unitId || allowedUnitIds.includes(unitId);
  const technicianOk = excludedProfessionals.length === 0 || !technicianId || !excludedProfessionals.includes(technicianId);
  const dayOk = disabledDays.length === 0 || !disabledDays.includes(eventDate.getDay());
  const withinLimit = !plan.maxUsesPerMonth || (subscription.usesThisMonth || 0) < plan.maxUsesPerMonth;
  return unitOk && technicianOk && dayOk && withinLimit;
}

function getClientSubscription(
  subscriptions: Subscription[],
  clientId: string,
  eventDate = new Date(),
  technicianId?: string,
  unitId?: string
) {
  return subscriptions.find((subscription) =>
    subscription.clientId === clientId && isSubscriptionEligible(subscription, eventDate, technicianId, unitId)
  );
}

function isDateTimeInPast(dateKey: string, time: string) {
  const todayKey = toDateKey();
  if (dateKey < todayKey) return true;
  if (dateKey > todayKey) return false;
  const now = new Date();
  return timeToMinutes(time) <= now.getHours() * 60 + now.getMinutes();
}

function useLiveMinute() {
  const [, setTick] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setTick(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
}

function getServiceSubscriptionDiscount(subscription: Subscription | undefined, serviceId: string) {
  const rule = safeParseJsonArray<any>(subscription?.plan?.planServices)
    .find((item) => item?.serviceId === serviceId);
  return Math.max(0, Math.min(100, Number(rule?.discount) || 0));
}

function hasServiceSubscriptionRule(subscription: Subscription | undefined, serviceId: string) {
  return safeParseJsonArray<any>(subscription?.plan?.planServices)
    .some((item) => item?.serviceId === serviceId);
}

function itemUsesSubscription(item: Pick<ComandaItem, 'subscriptionDiscount'>) {
  return item.subscriptionDiscount !== undefined && item.subscriptionDiscount !== null;
}

function mapUserToMember(row: any): TeamMember {
  const tm = Array.isArray(row.team_members) ? row.team_members[0] : row.team_members;
  return {
    id: row.id,
    name: row.name || row.email?.split('@')[0] || 'Profissional',
    role: row.role === 'ADMIN' ? 'Admin' : row.role === 'MANAGER' ? 'Manager' : row.role === 'ATTENDANT' ? 'Attendant' : row.role === 'Technician' ? 'Technician' : 'Support',
    email: row.email || '',
    status: 'Active',
    phone: row.phone || tm?.phone || undefined,
    image: row.avatar || tm?.image || undefined,
    avatar: row.avatar || tm?.image || undefined,
    joinDate: (tm?.joinDate || row.createdAt || new Date().toISOString()).split('T')[0],
    salary: Number(tm?.baseSalary) || 0,
    baseSalary: Number(tm?.baseSalary) || 0,
    commissionRate: Number(tm?.commissionRate) || 0,
    subscriptionCommission: Number(tm?.subscriptionCommission) || 0,
    productCommission: Number(tm?.productCommission) || 0,
    compensationProfile: normalizeCompensationProfile(tm?.compensationProfile),
    guestRentalPeriod: tm?.guestRentalPeriod || undefined,
    guestRentalAmount: Number(tm?.guestRentalAmount || 0),
    specialCommissionEligible: Boolean(tm?.specialCommissionEligible),
    teamMemberId: tm?.id || undefined,
    specialties: tm?.specialties || undefined,
    station: tm?.station || undefined,
  };
}

function mapEvent(row: any): CalendarEvent {
  const dateObj = new Date(row.date);
  return {
    id: row.id,
    title: row.title,
    type: String(row.type || 'appointment').toLowerCase() as CalendarEvent['type'],
    startTime: row.startTime,
    endTime: row.endTime,
    date: dateObj.getDate(),
    month: dateObj.getMonth(),
    year: dateObj.getFullYear(),
    client: row.clientName || row.client || undefined,
    observation: row.observation || undefined,
    color: row.color || undefined,
    technicianId: row.technicianId || row.barberId || undefined,
    technicianName: row.technicianName || row.barberName || undefined,
    serviceId: row.serviceId || undefined,
    serviceName: row.serviceName || undefined,
    serviceIds: Array.isArray(row.serviceIds) ? row.serviceIds : safeParseJsonArray<string>(row.serviceIds),
    duration: Number(row.duration) || minutesBetween(row.startTime || '09:00', row.endTime || '09:30'),
    unitId: row.unitId || undefined,
    source: row.source || 'manual',
    status: row.status || 'confirmed',
    comandaId: row.comandaId || undefined,
    projectId: row.projectId || undefined,
    projectSessionId: row.projectSessionId || undefined,
    clientName: row.clientName || undefined,
    clientId: row.clientId || undefined,
    finalPrice: Number(row.finalPrice) || undefined,
    rating: Number(row.rating) || undefined,
    ratingComment: row.ratingComment || undefined,
    usedInPlan: !!row.usedInPlan,
    serviceSlots: Array.isArray(row.serviceSlots) ? row.serviceSlots : safeParseJsonArray(row.serviceSlots),
    bookingChannel: normalizeBookingChannel(row.bookingChannel),
  };
}

function mapComanda(row: any): Comanda {
  return {
    ...row,
    technicianId: row.technicianId || row.barberId || '',
    technicianName: row.technicianName || row.barberName || undefined,
    projectId: row.projectId || undefined,
    projectSessionId: row.projectSessionId || undefined,
    totalAmount: Number(row.totalAmount) || 0,
    discountAmount: Number(row.discountAmount) || 0,
    finalAmount: Number(row.finalAmount) || 0,
    bookingChannel: normalizeBookingChannel(row.bookingChannel),
    items: (row.items || row.comanda_items || []).map((item: any) => ({
      ...item,
      technicianId: item.technicianId || item.barberId || undefined,
      technicianName: item.technicianName || item.barberName || undefined,
      projectId: item.projectId || undefined,
      projectSessionId: item.projectSessionId || undefined,
      projectQuotaHours: item.projectQuotaHours != null ? Number(item.projectQuotaHours) : undefined,
    })),
  } as Comanda;
}

function mapClient(row: any): Client {
  return {
    id: row.id,
    name: row.name,
    company: row.company || '',
    email: row.email || '',
    phone: row.phone || '',
    status: row.status === 'ACTIVE' ? 'Active' : row.status === 'INACTIVE' ? 'Inactive' : row.status === 'CHURNED' ? 'Churned' : 'Lead',
    revenue: Number(row.totalValue) || 0,
    monthlyValue: Number(row.monthlyValue) || 0,
    setupValue: Number(row.setupValue) || 0,
    totalValue: Number(row.totalValue) || 0,
    monthsActive: Number(row.monthsActive) || 0,
    image: row.avatar || row.profilePic || undefined,
    avatar: row.avatar || row.profilePic || undefined,
    birthday: row.birthday?.split('T')[0],
    lastVisit: row.lastVisit,
    preferredTechnicianId: row.preferredTechnicianId,
    totalVisits: Number(row.totalVisits) || 0,
    unitId: row.unitId || undefined,
    cpfCnpj: row.cpfCnpj || undefined,
  };
}

function mapService(row: any): Service {
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    price: Number(row.price) || 0,
    cost: Number(row.cost) || 0,
    type: row.type || 'One-Time',
    active: row.active !== false,
    duration: Number(row.duration) || 30,
    category: row.category || undefined,
    commission: Number(row.commission) || 0,
    assistantCommission: Number(row.assistantCommission) || 0,
    returnForecast: row.returnForecast || undefined,
    allowsOnlineBooking: row.allowsOnlineBooking !== false,
    priceVaries: row.priceVaries === true,
    unitId: row.unitId || undefined,
    unitScope: row.unitScope || 'all',
    allowedUnitIds: Array.isArray(row.allowedUnitIds) ? row.allowedUnitIds : safeParseJsonArray(row.allowedUnitIds),
    bookingMode: row.bookingMode === 'quote' ? 'quote' : 'direct',
    quoteSettings: safeParseJsonObject(row.quoteSettings, {}),
  };
}

function mapTattooQuoteRequest(row: any): TattooQuoteRequest {
  return {
    ...row,
    status: row.status || 'pending',
    technicianId: row.technicianId || row.barberId || undefined,
    technicianName: row.technicianName || row.barberName || undefined,
    serviceIds: Array.isArray(row.serviceIds) ? row.serviceIds : safeParseJsonArray(row.serviceIds),
    serviceDetails: Array.isArray(row.serviceDetails) ? row.serviceDetails : safeParseJsonArray(row.serviceDetails),
    quotedServiceDetails: Array.isArray(row.quotedServiceDetails) ? row.quotedServiceDetails : safeParseJsonArray(row.quotedServiceDetails),
    sizeCm: row.sizeCm != null ? Number(row.sizeCm) : undefined,
    requestedDuration: row.requestedDuration != null ? Number(row.requestedDuration) : undefined,
    quotedPrice: row.quotedPrice != null ? Number(row.quotedPrice) : undefined,
    quotedDuration: row.quotedDuration != null ? Number(row.quotedDuration) : undefined,
    referenceImageUrls: Array.isArray(row.referenceImageUrls) ? row.referenceImageUrls : safeParseJsonArray(row.referenceImageUrls),
    referenceImagePaths: Array.isArray(row.referenceImagePaths) ? row.referenceImagePaths : safeParseJsonArray(row.referenceImagePaths),
  };
}

function sanitizeQuotePriceInput(value: string) {
  const normalized = value.replace(',', '.').replace(/[^\d.]/g, '');
  const [integer = '', ...decimalParts] = normalized.split('.');
  const decimal = decimalParts.join('').slice(0, 2);
  return decimalParts.length > 0 ? `${integer}.${decimal}` : integer;
}

function sanitizeQuoteIntegerInput(value: string, max?: number) {
  const digits = value.replace(/\D/g, '');
  if (!digits) return '';
  const numeric = Number(digits);
  if (!Number.isFinite(numeric)) return '';
  return String(max != null ? Math.min(numeric, max) : numeric);
}

function splitQuoteDuration(totalMinutes?: number | string | null) {
  const minutes = Math.max(0, Math.round(Number(totalMinutes) || 0));
  return {
    durationHours: minutes >= 60 ? String(Math.floor(minutes / 60)) : '',
    durationMinutes: minutes % 60 ? String(minutes % 60) : '',
  };
}

function getQuoteItemDuration(item: any) {
  const hours = Number(item.durationHours) || 0;
  const minutes = Number(item.durationMinutes) || 0;
  return hours * 60 + minutes;
}

function formatQuoteDuration(minutes?: number | string | null) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours && rest) return `${hours}h ${rest}min`;
  if (hours) return `${hours}h`;
  return `${rest || 0} min`;
}

function mapFieldNotification(row: any): FieldInboxNotification {
  return {
    id: row.id,
    recipientId: row.recipientId || row.recipient_id,
    type: row.type || 'info',
    title: row.title,
    body: row.body || '',
    read: !!row.read,
    targetUrl: row.targetUrl || row.target_url || undefined,
    imageUrl: row.imageUrl || row.image_url || row.image || row.mediaUrl || row.media_url || undefined,
    mediaUrl: row.mediaUrl || row.media_url || undefined,
    image: row.image || undefined,
    sourceTable: row.sourceTable || row.source_table || undefined,
    sourceId: row.sourceId || row.source_id || undefined,
    createdAt: row.createdAt || row.created_at || new Date().toISOString(),
  };
}

function sortFieldEvents(a: CalendarEvent, b: CalendarEvent) {
  const getTime = (event: CalendarEvent) => {
    const [hour = 0, minute = 0] = String(event.startTime || '00:00').split(':').map(Number);
    return new Date(event.year, event.month, event.date, hour, minute).getTime();
  };
  return getTime(a) - getTime(b);
}

async function fetchFieldData(user: AuthUser): Promise<FieldData> {
  try {
    const syncResult = await syncCommissionsForClosedComandas(user.id, 100);
    if (!syncResult.success) {
      console.warn('[FieldApp] Commission sync skipped:', syncResult.error);
    }
  } catch (error) {
    console.warn('[FieldApp] Commission sync failed:', error);
  }

  const [
    membersRes,
    clientsRes,
    servicesRes,
    eventsRes,
    workSchedulesRes,
    workScheduleExceptionsRes,
    comandasRes,
    commissionsRes,
    commissionRulesRes,
    commissionRuleTiersRes,
    commissionRuleTargetsRes,
    withdrawalsRes,
    tasksRes,
    unitMembersRes,
    unitsRes,
    subscriptions,
  ] = await Promise.all([
    supabase.from('users').select('*, team_members(*)'),
    supabase.from('clients').select('*').order('name', { ascending: true }).limit(500),
    supabase.from('services').select('*').eq('active', true).order('name', { ascending: true }),
    supabase.from('calendar_events').select('*').eq('barberId', user.id).order('date', { ascending: true }).limit(300),
    supabase.from('work_schedules').select('*').eq('memberId', user.id),
    supabase.from('work_schedule_exceptions').select('*').eq('memberId', user.id).eq('status', 'active'),
    supabase.from('comandas').select('*, comanda_items:comanda_items(*)').eq('barberId', user.id).order('openedAt', { ascending: false }).limit(100),
    supabase.from('commissions').select('*').eq('employeeId', user.id).order('createdAt', { ascending: false }).limit(300),
    supabase.from('commission_rules').select('*').eq('active', true),
    supabase.from('commission_rule_tiers').select('*'),
    supabase.from('commission_rule_targets').select('*'),
    supabase.from('withdrawals').select('*').eq('employeeId', user.id).order('date', { ascending: false }).limit(100),
    supabase.from('personal_tasks').select('*').eq('assigneeId', user.id).order('createdAt', { ascending: false }).limit(200),
    supabase.from('unit_members').select('*').eq('userId', user.id),
    supabase.from('units').select('*').neq('status', 'inactive'),
    getSubscriptions(),
  ]);

  let cashSessions: CashSession[] = [];
  let cashMovements: CashMovement[] = [];
  let FieldNotifications: FieldInboxNotification[] = [];
  let quoteRequests: TattooQuoteRequest[] = [];
  let tattooProjectSessions: TattooProjectSession[] = [];
  let tattooProjects: TattooProject[] = [];
  let goals: Goal[] = [];
  let cashAvailable = true;

  try {
    const { data: sessions, error: sessionsError } = await supabase
      .from('cash_sessions')
      .select('*')
      .eq('barberId', user.id)
      .order('openedAt', { ascending: false })
      .limit(20);
    if (sessionsError) throw sessionsError;
    cashSessions = sessions || [];
    const openSession = cashSessions.find((s) => s.status === 'open');
    if (openSession) {
      const { data: movements, error: movementsError } = await supabase
        .from('cash_movements')
        .select('*')
        .eq('sessionId', openSession.id)
        .order('createdAt', { ascending: false });
      if (movementsError) throw movementsError;
      cashMovements = movements || [];
    }
  } catch (error) {
    cashAvailable = false;
  }

  if (membersRes.error) throw membersRes.error;
  if (clientsRes.error) throw clientsRes.error;
  if (servicesRes.error) throw servicesRes.error;
  if (eventsRes.error) throw eventsRes.error;
  if (workSchedulesRes.error) throw workSchedulesRes.error;
  if (workScheduleExceptionsRes.error) console.warn('[FieldApp] work_schedule_exceptions unavailable.', workScheduleExceptionsRes.error);
  if (comandasRes.error) throw comandasRes.error;
  if (commissionsRes.error) throw commissionsRes.error;
  if (commissionRulesRes.error) console.warn('[FieldApp] commission_rules unavailable for preview.', commissionRulesRes.error);
  if (commissionRuleTiersRes.error) console.warn('[FieldApp] commission_rule_tiers unavailable for preview.', commissionRuleTiersRes.error);
  if (commissionRuleTargetsRes.error) console.warn('[FieldApp] commission_rule_targets unavailable for preview.', commissionRuleTargetsRes.error);
  if (withdrawalsRes.error) throw withdrawalsRes.error;
  if (tasksRes.error) throw tasksRes.error;
  if (unitMembersRes.error) console.warn('[FieldApp] unit_members unavailable for field booking.', unitMembersRes.error);
  if (unitsRes.error) console.warn('[FieldApp] units unavailable for field booking.', unitsRes.error);

  try {
    const { data: notificationsData, error: notificationsError } = await supabase
      .from('barber_notifications')
      .select('*')
      .eq('recipientId', user.id)
      .order('createdAt', { ascending: false })
      .limit(50);
    if (notificationsError) throw notificationsError;
    FieldNotifications = (notificationsData || []).map(mapFieldNotification);
  } catch (error) {
    console.warn('[FieldApp] barber_notifications unavailable. Apply technician push migration to enable persistent inbox.', error);
  }

  try {
    const { data: quoteData, error: quoteError } = await supabase
      .from('tattoo_quote_requests')
      .select('*')
      .eq('barberId', user.id)
      .order('createdAt', { ascending: false })
      .limit(100);
    if (quoteError) throw quoteError;
    quoteRequests = (quoteData || []).map(mapTattooQuoteRequest);
  } catch (error) {
    console.warn('[FieldApp] tattoo_quote_requests unavailable. Apply quote request migration to enable budgets.', error);
  }

  try {
    const { data: projectSessionData, error: projectSessionError } = await supabase
      .from('tattoo_project_sessions')
      .select('*')
      .eq('professionalId', user.id)
      .order('scheduledDate', { ascending: true })
      .limit(200);
    if (projectSessionError) throw projectSessionError;
    tattooProjectSessions = (projectSessionData || []).map((session: any) => ({
      ...session,
      plannedMinutes: Number(session.plannedMinutes) || 0,
      actualMinutes: Number(session.actualMinutes) || 0,
      quotaSessions: Number(session.quotaSessions) || 0,
      quotaHours: Number(session.quotaHours) || 0,
    }));
    const projectIds = Array.from(new Set(tattooProjectSessions.map((session) => session.projectId).filter(Boolean)));
    if (projectIds.length > 0) {
      const { data: projectData, error: projectError } = await supabase
        .from('tattoo_projects')
        .select('*')
        .in('id', projectIds);
      if (projectError) throw projectError;
      tattooProjects = (projectData || []).map((project: any) => ({
        ...project,
        approvedAmount: Number(project.approvedAmount) || 0,
        signalAmount: Number(project.signalAmount) || 0,
        paidAmount: Number(project.paidAmount) || 0,
        balanceAmount: Number(project.balanceAmount) || 0,
        plannedSessions: Number(project.plannedSessions) || 0,
        completedSessions: Number(project.completedSessions) || 0,
        remainingSessions: Number(project.remainingSessions) || 0,
        plannedHours: Number(project.plannedHours) || 0,
        completedHours: Number(project.completedHours) || 0,
        remainingHours: Number(project.remainingHours) || 0,
      }));
    }
  } catch (error) {
    console.warn('[FieldApp] tattoo project quota data unavailable.', error);
  }

  try {
    const { data: goalsData, error: goalsError } = await supabase
      .from('goals')
      .select('*')
      .order('createdAt', { ascending: false })
      .limit(100);
    if (goalsError) throw goalsError;
    goals = (goalsData || []).map((goal: any) => ({
      id: goal.id,
      type: goal.type,
      title: goal.title,
      targetValue: Number(goal.targetValue) || 0,
      currentValue: Number(goal.currentValue) || 0,
      period: goal.period,
      startDate: goal.startDate,
      endDate: goal.endDate,
      assignedTo: Array.isArray(goal.assignedTo) ? goal.assignedTo : safeParseJsonArray(goal.assignedTo),
      createdAt: goal.createdAt || new Date().toISOString(),
    }));
  } catch (error) {
    console.warn('[FieldApp] goals unavailable for technician view.', error);
  }

  return {
    members: (membersRes.data || []).map(mapUserToMember),
    clients: (clientsRes.data || []).map(mapClient),
    services: (servicesRes.data || []).map(mapService),
    events: (eventsRes.data || []).map(mapEvent),
    workSchedules: (workSchedulesRes.data || []) as WorkSchedule[],
    workScheduleExceptions: (workScheduleExceptionsRes.data || []).map((item: any) => ({ ...item, date: String(item.date).slice(0, 10) })) as WorkScheduleException[],
    comandas: (comandasRes.data || []).map(mapComanda),
    commissions: (commissionsRes.data || []).map((c: any) => ({ ...c, amount: Number(c.amount) || 0 })),
    commissionRules: (commissionRulesRes.data || []) as CommissionRule[],
    commissionRuleTiers: (commissionRuleTiersRes.data || []) as CommissionRuleTier[],
    commissionRuleTargets: (commissionRuleTargetsRes.data || []) as CommissionRuleTarget[],
    withdrawals: (withdrawalsRes.data || []).map((w: any) => ({ ...w, amount: Number(w.amount) || 0 })),
    goals,
    tasks: (tasksRes.data || []).map((task: any) => {
      const localMeta = readTaskMeta(task.id) as Partial<PersonalTask>;
      const remoteHistory = normalizeTaskHistory(task.history || task.taskHistory);
      const localHistory = normalizeTaskHistory(localMeta.history);
      return {
        id: task.id,
        text: task.text,
        scope: String(task.scope || 'day').toLowerCase() as PersonalTask['scope'],
        completed: !!task.completed,
        createdAt: task.createdAt,
        completedAt: task.completedAt || undefined,
        assigneeId: task.assigneeId,
        notes: task.notes ?? task.note ?? localMeta.notes ?? '',
        pendingReason: task.pendingReason ?? task.pending_reason ?? localMeta.pendingReason ?? '',
        history: remoteHistory.length ? remoteHistory : localHistory,
        updatedAt: task.updatedAt || localMeta.updatedAt,
      };
    }),
    FieldNotifications,
    quoteRequests,
    tattooProjects,
    tattooProjectSessions,
    subscriptions,
    cashSessions,
    cashMovements,
    cashAvailable,
    units: ((unitsRes as any).data || []) as Unit[],
    unitMembers: ((unitMembersRes as any).data || []) as UnitMember[],
  };
}

async function fetchAdminBranding(): Promise<FieldBranding> {
  const fallback: FieldBranding = { name: 'VINNX', logo: DEFAULT_COMPANY_LOGO, primaryColor: DEFAULT_ADMIN_PRIMARY };

  try {
    const [{ data: rpcData }, { data: settingsData }] = await Promise.all([
      supabase.rpc('get_company_branding'),
      supabase.from('app_settings').select('company').order('updatedAt', { ascending: false }).limit(1).maybeSingle(),
    ]);

    const rpcBranding = typeof rpcData === 'string' ? JSON.parse(rpcData) : rpcData;
    const company = (settingsData as any)?.company || {};

    return {
      name: company.name || rpcBranding?.name || fallback.name,
      logo: company.logo || rpcBranding?.logo || fallback.logo,
      primaryColor: company.primaryColor || fallback.primaryColor,
    };
  } catch {
    return fallback;
  }
}

async function upsertEvent(event: CalendarEvent) {
  const isoDate = new Date(event.year, event.month, event.date).toISOString();
  const { error } = await supabase.from('calendar_events').upsert({
    id: event.id,
    title: event.title,
    type: event.type.toUpperCase(),
    startTime: event.startTime,
    endTime: event.endTime,
    date: isoDate,
    clientName: event.clientName || event.client || null,
    clientId: event.clientId || null,
    observation: event.observation || null,
    technicianId: event.technicianId || null,
    technicianName: event.technicianName || null,
    serviceId: event.serviceId || null,
    serviceName: event.serviceName || null,
    serviceIds: event.serviceIds || [],
    serviceSlots: event.serviceSlots || null,
    duration: event.duration || minutesBetween(event.startTime, event.endTime),
    unitId: event.unitId || null,
    source: event.source || 'manual',
    status: event.status || 'confirmed',
    comandaId: event.comandaId || null,
    finalPrice: event.finalPrice ?? null,
    rating: event.rating ?? null,
    ratingComment: event.ratingComment || null,
    usedInPlan: event.usedInPlan ?? false,
    updatedAt: new Date().toISOString(),
  }, { onConflict: 'id' });
  if (error) throw error;
}

async function updateEventStatus(event: CalendarEvent, status: CalendarEvent['status'], comandaId?: string) {
  const { error } = await supabase
    .from('calendar_events')
    .update({ status, comandaId: comandaId || event.comandaId || null, updatedAt: new Date().toISOString() })
    .eq('id', event.id);
  if (error) throw error;
}

async function saveClientReview(event: CalendarEvent, rating: number, comment: string, tags: string[], technicianId?: string) {
  const now = new Date().toISOString();
  const cleanComment = comment.trim();
  const { error: eventError } = await supabase
    .from('calendar_events')
    .update({
      rating,
      ratingComment: cleanComment || null,
      updatedAt: now,
    })
    .eq('id', event.id);
  if (eventError) throw eventError;

  if (!event.clientId || !(technicianId || event.technicianId)) return;

  const { error: reviewError } = await supabase.from('client_reviews').insert({
    id: crypto.randomUUID(),
    clientId: event.clientId,
    technicianId: technicianId || event.technicianId,
    comandaId: event.comandaId || null,
    rating,
    comment: cleanComment || null,
    tags,
    createdAt: now,
  });
  if (reviewError) throw reviewError;
}

function getComandaItems(comanda?: Comanda | null): ComandaItem[] {
  if (!comanda) return [];
  return ((comanda.items || (comanda as any).comanda_items || []) as ComandaItem[]).map((item) => ({
    ...item,
    quantity: Number(item.quantity) || 1,
    unitPrice: Number(item.unitPrice) || 0,
    totalPrice: Number(item.totalPrice) || 0,
    originalPrice: item.originalPrice ? Number(item.originalPrice) : undefined,
    subscriptionDiscount: itemUsesSubscription(item) ? Number(item.subscriptionDiscount) : undefined,
  }));
}

function findEventComanda(comandas: Comanda[], event: CalendarEvent) {
  return comandas.find((comanda) => comanda.id === event.comandaId || comanda.appointmentId === event.id);
}

function getServiceIdsFromEvent(event: CalendarEvent) {
  return event.serviceIds && event.serviceIds.length ? event.serviceIds : event.serviceId ? [event.serviceId] : [];
}

type TechCommissionSummary = {
  total: number;
  rows: Array<{ name: string; base: number; rate: number; amount: number }>;
};

function calculateEventCommission(
  event: CalendarEvent,
  comanda: Comanda | undefined,
  services: Service[],
  member?: TeamMember | null,
  commissions: Commission[] = [],
  rules: CommissionRule[] = [],
  tiers: CommissionRuleTier[] = [],
  targets: CommissionRuleTarget[] = []
): TechCommissionSummary {
  const items = getComandaItems(comanda);
  if (comanda?.id && member?.id) {
    const persistedRows = commissions.filter((commission) =>
      commission.employeeId === member.id &&
      commission.comandaId === comanda.id &&
      ['pending', 'paid'].includes(commission.status || 'pending')
    );
    if (persistedRows.length > 0) {
      return persistedRows.reduce<TechCommissionSummary>((summary, commission) => {
        const item = items.find(candidate => candidate.id === commission.comandaItemId);
        const service = services.find(candidate => candidate.id === item?.itemId);
        const amount = Number(commission.amount || 0);
        const base = Number(commission.baseAmount ?? item?.totalPrice ?? 0);
        const rate = Number(commission.ratePercent ?? (base > 0 ? (amount / base) * 100 : 0));
        return {
          total: summary.total + amount,
          rows: [...summary.rows, {
            name: item?.name || service?.name || commission.source || 'Comissão',
            base,
            rate: Number(rate.toFixed(2)),
            amount,
          }],
        };
      }, { total: 0, rows: [] });
    }
  }

  if (comanda && member && rules.length > 0) {
    try {
      const previewRows = buildCommissionPreviewRows({
        comandas: [{
          ...comanda,
          status: 'closed',
          closedAt: comanda.closedAt || comanda.updatedAt || new Date(event.year, event.month, event.date).toISOString(),
          items,
        }],
        members: [member],
        services,
        rules,
        tiers,
        targets,
        filters: {
          professionalId: member.id,
          unitId: comanda.unitId,
        },
      });
      if (previewRows.length > 0) {
        return previewRows.reduce<TechCommissionSummary>((summary, row) => ({
          total: summary.total + Number(row.amount || 0),
          rows: [...summary.rows, {
            name: row.itemName || row.ruleName || 'Comissão',
            base: Number(row.baseAmount || 0),
            rate: Number(row.ratePercent || 0),
            amount: Number(row.amount || 0),
          }],
        }), { total: 0, rows: [] });
      }
    } catch (error) {
      console.warn('[FieldApp] Official commission preview failed:', error);
    }
  }

  const serviceItems = items.filter((item) => item.type === 'service');
  const baseItems = serviceItems.length
    ? serviceItems
    : getServiceIdsFromEvent(event).map((serviceId) => {
      const service = services.find((item) => item.id === serviceId);
      return service
        ? ({ itemId: service.id, name: service.name, type: 'service', totalPrice: service.price, subscriptionDiscount: 0 } as ComandaItem)
        : null;
    }).filter(Boolean) as ComandaItem[];

  return baseItems.reduce((summary, item) => {
    const service = services.find((candidate) => candidate.id === item.itemId);
    const usesSubscription = itemUsesSubscription(item);
    const base = usesSubscription && Number(item.originalPrice || 0) > 0
      ? Number(item.originalPrice || 0) * Number(item.quantity || 1)
      : Number(item.totalPrice || item.unitPrice || 0);
    const calculation = calculateStudioCommission({
      baseAmount: base,
      sourceType: usesSubscription ? 'subscription_service' : 'single_service',
      bookingChannel: comanda?.bookingChannel || event.bookingChannel || 'walk_in',
      unitId: comanda?.unitId || event.unitId,
      member,
      employeeId: member?.id || event.technicianId,
      rules,
      tiers,
    });
    return {
      total: summary.total + calculation.amount,
      rows: [...summary.rows, { name: item.name || service?.name || 'Sessão', base, rate: calculation.ratePercent, amount: calculation.amount }],
    };
  }, { total: 0, rows: [] as Array<{ name: string; base: number; rate: number; amount: number }> });
}

type ComandaPreviewItem = ComandaItem & {
  displayUnitPrice: number;
  displayTotalPrice: number;
  displayOriginalPrice?: number;
  displayDiscount?: number;
};

function buildComandaPreviewItems(
  event: CalendarEvent,
  comanda: Comanda | undefined,
  services: Service[],
  subscriptions: Subscription[]
): ComandaPreviewItem[] {
  const eventDate = new Date(event.year, event.month, event.date);
  const activeSubscription = event.clientId
    ? getClientSubscription(subscriptions || [], event.clientId, eventDate, event.technicianId, event.unitId)
    : undefined;
  const findService = (item?: Partial<ComandaItem>) => {
    if (!item) return undefined;
    return services.find((service) => service.id === item.itemId)
      || services.find((service) => service.name.trim().toLowerCase() === String(item.name || '').trim().toLowerCase());
  };
  const enrichItem = (item: ComandaItem): ComandaPreviewItem => {
    const service = item.type === 'service' ? findService(item) : undefined;
    const quantity = Number(item.quantity) || 1;
    const savedUnit = Number(item.unitPrice) || Number(item.totalPrice || 0) / quantity || 0;
    const savedTotal = Number(item.totalPrice) || savedUnit * quantity;
    const savedOriginal = Number(item.originalPrice || 0);
    const savedDiscount = Number(item.subscriptionDiscount || 0);
    const inferredDiscount = item.type === 'service' && service
      ? getServiceSubscriptionDiscount(activeSubscription, service.id)
      : 0;
    const displayDiscount = Math.max(savedDiscount, inferredDiscount);
    const originalUnit = savedOriginal || (displayDiscount > 0 && service ? Number(service.price || savedUnit) : savedUnit);
    const alreadyDiscounted = savedDiscount > 0 || savedOriginal > savedUnit;
    const displayUnitPrice = displayDiscount > 0 && !alreadyDiscounted
      ? Number((originalUnit * (1 - displayDiscount / 100)).toFixed(2))
      : savedUnit;
    const displayTotalPrice = alreadyDiscounted ? savedTotal : Number((displayUnitPrice * quantity).toFixed(2));

    return {
      ...item,
      itemId: item.itemId || service?.id || '',
      name: item.name || service?.name || 'Item',
      quantity,
      displayUnitPrice,
      displayTotalPrice,
      displayOriginalPrice: originalUnit > displayUnitPrice ? originalUnit : undefined,
      displayDiscount: displayDiscount || undefined,
    };
  };
  const items = getComandaItems(comanda);
  if (items.length) return items.map(enrichItem);

  return getServiceIdsFromEvent(event).map((serviceId) => {
    const service = services.find((item) => item.id === serviceId);
    if (!service) return null;
    return enrichItem({
      id: `${event.id}-${service.id}`,
      comandaId: comanda?.id || '',
      itemId: service.id,
      name: service.name,
      type: 'service',
      quantity: 1,
      unitPrice: service.price,
      totalPrice: service.price,
    });
  }).filter(Boolean) as ComandaPreviewItem[];
}

async function createComandaForEvent(event: CalendarEvent, service?: Service, user?: AuthUser) {
  const comandaId = crypto.randomUUID();
  const now = new Date().toISOString();
  const finalAmount = service?.price || event.finalPrice || 0;
  const { error: comandaError } = await supabase.from('comandas').insert({
    id: comandaId,
    clientId: event.clientId || null,
    clientName: event.clientName || event.client || null,
    technicianId: event.technicianId,
    technicianName: event.technicianName,
    status: 'in_progress',
    totalAmount: finalAmount,
    discountAmount: 0,
    finalAmount,
    openedAt: now,
    appointmentId: event.id,
    origin: 'agenda',
    openedBy: user?.id || event.technicianId,
    createdAt: now,
    updatedAt: now,
  });
  if (comandaError) throw comandaError;

  if (service) {
    const itemResult = await saveComandaItem({
      id: crypto.randomUUID(),
      comandaId,
      type: 'service',
      itemId: service.id,
      name: service.name,
      quantity: 1,
      unitPrice: service.price,
      totalPrice: service.price,
      technicianId: event.technicianId,
      technicianName: event.technicianName,
      createdAt: now,
    });
    if (!itemResult.success) throw new Error(itemResult.error || 'Erro ao criar item da comanda');
  }

  return comandaId;
}

export default function FieldApp() {
  const g = useFieldAppSettings();
  const queryClient = useQueryClient();
  const { toast, showToast } = useMobileToast();
  const modal = useMobileModal();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [data, setData] = useState<FieldData>(EMPTY_DATA);
  const [useBootLoading] = useState(() => shouldShowFieldBootLoading());
  const [loading, setLoading] = useState(true);
  const [showLoading, setShowLoading] = useState(useBootLoading);
  const [loadingFading, setLoadingFading] = useState(false);
  const [loadingMinElapsed, setLoadingMinElapsed] = useState(!useBootLoading);
  const [activeView, setActiveView] = useState<FieldView>(() => getInitialFieldView(g('navbar.default_tab', 'today')));
  const [profileScreenRequest, setProfileScreenRequest] = useState<{ screen: ProfileScreen; tick: number }>({ screen: 'main', tick: 0 });
  const [bookingRequest, setBookingRequest] = useState<{ date?: string; time?: string; tick: number } | null>(null);
  const [breakRequest, setBreakRequest] = useState<{ tick: number } | null>(null);
  const [privacy, setPrivacy] = useState(false);
  const [search, setSearch] = useState('');
  const [agendaDate, setAgendaDate] = useState(toDateKey());
  const [agendaRange, setAgendaRange] = useState<AgendaRange>(() => normalizeAgendaRange(g('agenda.default_range', 'day')));
  const [agendaStatus, setAgendaStatus] = useState('all');
  const [agendaPeriod, setAgendaPeriod] = useState<AgendaPeriod>('all');
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [dismissedNotificationIds, setDismissedNotificationIds] = useState<string[]>([]);
  const [pushSupported] = useState(() => typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [branding, setBranding] = useState<FieldBranding>({
    name: 'VINNX',
    logo: DEFAULT_COMPANY_LOGO,
    primaryColor: DEFAULT_ADMIN_PRIMARY,
  });
  const userRef = useRef<AuthUser | null>(null);
  const realtimeDebounceRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);

  const primary = g('theme.primary', '') || branding.primaryColor || DEFAULT_ADMIN_PRIMARY;
  const appName = g('pwa.name', 'App do Profissional');
  const companyName = g('branding.name', '') || branding.name || 'VINNX';
  const companyLogo = g('branding.logo', '') || branding.logo || DEFAULT_COMPANY_LOGO;
  const showLabels = g('navbar.show_labels', 'true') !== 'false';
  const allowCreateAppointment = g('agenda.allow_create_appointment', 'true') !== 'false';
  const allowCreateBreak = g('agenda.allow_breaks', 'true') !== 'false';
  const commissionsEnabled = g('commissions.enabled', 'true') !== 'false';
  const showCommissionDetails = commissionsEnabled && g('commissions.show_details', 'true') !== 'false';
  const allowAdvanceRequest = commissionsEnabled && g('commissions.allow_advance_request', 'false') === 'true';
  const showNextAction = g('smart.next_action', 'true') !== 'false';
  const showDayAlerts = g('smart.day_alerts', 'true') !== 'false';
  const suggestReturnAfterDone = g('smart.return_suggestion', 'true') !== 'false';
  const privacyModeByDefault = g('smart.privacy_mode', 'false') === 'true';
  const ownAgendaOnly = g('permissions.own_agenda_only', 'true') !== 'false';
  const attendantAccess = g('permissions.attendant_access', 'true') !== 'false';
  const loadingDuration = parseInt(g('loading.duration', '2000'), 10) || 2000;
  const defaultAgendaRange = normalizeAgendaRange(g('agenda.default_range', 'day'));
  const todayKey = toDateKey();
  const appBackground = g('theme.background', DEFAULT_ADMIN_BG);
  const appBackgroundColor = useMemo(() => extractBackgroundColor(appBackground), [appBackground]);
  const glassConfig = useMemo(() => ({
    ...DEFAULT_FIELD_GLASS_CONFIG,
    background: appBackgroundColor,
  }), [appBackgroundColor]);
  const glassCssVars = useMemo(() => ({
    '--technician-glass-bg': hexToRgba(glassConfig.background, glassConfig.opacity),
    '--technician-glass-blur': `${glassConfig.blur}px`,
    '--technician-glass-border': `rgba(255, 255, 255, ${glassConfig.borderOpacity})`,
    '--technician-glass-highlight': `rgba(255, 255, 255, ${Math.min(0.22, glassConfig.highlightOpacity * 0.18)})`,
    '--technician-glass-highlight-opacity': glassConfig.highlightOpacity,
    '--technician-glass-shadow': `rgba(0, 0, 0, ${glassConfig.shadowOpacity})`,
    '--technician-glass-indicator': hexToRgba(glassConfig.indicator, glassConfig.indicatorOpacity),
  }), [glassConfig]);

  useEffect(() => {
    document.getElementById('root')?.classList.add('app-ready');
  }, []);

  useEffect(() => {
    setAgendaRange(defaultAgendaRange);
  }, [defaultAgendaRange]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    if (!useBootLoading) {
      setLoadingMinElapsed(true);
      return;
    }
    const timer = window.setTimeout(() => setLoadingMinElapsed(true), loadingDuration);
    return () => window.clearTimeout(timer);
  }, [loadingDuration, useBootLoading]);

  useEffect(() => {
    if (!showLoading || authLoading || loading || !loadingMinElapsed) return;
    setLoadingFading(true);
    const timer = window.setTimeout(() => {
      markFieldBootLoadingSeen();
      setShowLoading(false);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [authLoading, loading, loadingMinElapsed, showLoading]);

  const refreshBranding = useCallback(async () => {
    const next = await fetchAdminBranding();
    setBranding(next);
  }, []);

  useEffect(() => {
    let mounted = true;
    fetchAdminBranding().then((next) => {
      if (mounted) setBranding(next);
    });
    return () => { mounted = false; };
  }, []);

  const currentMember = useMemo(
    () => data.members.find((member) => member.id === user?.id) || (user ? authService.toTeamMember(user) : null),
    [data.members, user]
  );
  const fieldUnitId = useMemo(() => {
    const primaryLink = data.unitMembers.find((item) => item.isPrimary) || data.unitMembers[0];
    return primaryLink?.unitId || data.events.find((event) => event.unitId)?.unitId || '';
  }, [data.events, data.unitMembers]);
  const openProfileScreen = useCallback((screen: ProfileScreen) => {
    setBookingRequest(null);
    setProfileScreenRequest((current) => ({ screen, tick: current.tick + 1 }));
    setActiveView('profile');
  }, []);

  const changeFieldView = useCallback((view: FieldView) => {
    setBookingRequest(null);
    const nextView = normalizeFieldView(view) || 'today';
    if (nextView === 'profile') {
      setProfileScreenRequest((current) => ({ screen: 'main', tick: current.tick + 1 }));
    }
    setActiveView(nextView);
  }, []);

  const tabs: MobileTab<FieldView>[] = useMemo(() => {
    const base: MobileTab<FieldView>[] = [
      { key: 'today', label: g('navbar.tab_today_label', 'Hoje'), icon: Sparkles, visible: g('navbar.tab_today_visible', 'true') !== 'false' },
      { key: 'agenda', label: g('navbar.tab_agenda_label', 'Agenda'), icon: CalendarDays, visible: g('navbar.tab_agenda_visible', 'true') !== 'false' },
      { key: 'quotes', label: g('navbar.tab_quotes_label', 'Orçamentos'), icon: MessageCircle, visible: g('navbar.tab_quotes_visible', 'true') !== 'false' },
      { key: 'profile', label: g('navbar.tab_profile_label', 'Perfil'), icon: User, visible: g('navbar.tab_profile_visible', 'true') !== 'false' },
    ];
    try {
      const order = (JSON.parse(g('navbar.tab_order', '[]')) as string[]).map((item) => item === 'create' ? 'tasks' : item) as FieldView[];
      if (Array.isArray(order) && order.length) {
        return [...base].sort((a, b) => {
          const ai = order.indexOf(a.key);
          const bi = order.indexOf(b.key);
          return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
        });
      }
    } catch { /* use default */ }
    return base;
  }, [g]);

  const visibleTabs = useMemo(() => tabs.filter((tab) => tab.visible !== false), [tabs]);

  useEffect(() => {
    if (!visibleTabs.length) return;
    if (!visibleTabs.some((tab) => tab.key === activeView)) {
      setActiveView(visibleTabs[0].key);
    }
  }, [activeView, visibleTabs]);

  const load = useCallback(async (authUser: AuthUser, options?: { silent?: boolean }) => {
    const silent = options?.silent === true;
    if (!silent) setLoading(true);
    try {
      const nextData = await fetchFieldData(authUser);
      setData(nextData);
    } catch (error: any) {
      if (silent) console.warn('[Realtime] FieldApp refresh failed:', error);
      else showToast(error?.message || 'Erro ao carregar dados do tatuador.', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [showToast]);

  const scheduleRealtimeRefresh = useCallback((source: string) => {
    if (realtimeDebounceRef.current) {
      window.clearTimeout(realtimeDebounceRef.current);
    }
    realtimeDebounceRef.current = window.setTimeout(() => {
      const current = userRef.current;
      if (!current) return;
      console.log(`[Realtime] FieldApp sync: ${source}`);
      load(current, { silent: true });
    }, 650);
  }, [load]);

  const applyFieldRealtimePayload = useCallback((table: string, payload: any) => {
    const row = getRealtimeRow(payload);
    const isDelete = payload?.eventType === 'DELETE';
    if (!row?.id) {
      scheduleRealtimeRefresh(`${table}:missing-row`);
      return;
    }

    switch (table) {
      case 'calendar_events':
        setData((current) => ({
          ...current,
          events: isDelete || String(row.technicianId || row.barberId || '') !== String(userRef.current?.id || '')
            ? removeById(current.events, row.id)
            : upsertById(current.events, mapEvent(row), sortFieldEvents).slice(0, 300),
        }));
        return;
      case 'clients':
        setData((current) => ({
          ...current,
          clients: isDelete
            ? removeById(current.clients, row.id)
            : upsertById(current.clients, mapClient(row), (a, b) => a.name.localeCompare(b.name)).slice(0, 500),
        }));
        return;
      case 'services':
        setData((current) => ({
          ...current,
          services: isDelete
            ? removeById(current.services, row.id)
            : upsertById(current.services, mapService(row), (a, b) => a.name.localeCompare(b.name)),
        }));
        return;
      case 'barber_notifications': {
        const recipientId = row.recipientId || row.recipient_id;
        if (String(recipientId || '') !== String(userRef.current?.id || '')) return;
        setData((current) => ({
          ...current,
          FieldNotifications: isDelete
            ? removeById(current.FieldNotifications, row.id)
            : upsertById(current.FieldNotifications, mapFieldNotification(row), (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()).slice(0, 50),
        }));
        return;
      }
      case 'tattoo_quote_requests':
        setData((current) => ({
          ...current,
          quoteRequests: isDelete || String(row.technicianId || row.barberId || '') !== String(userRef.current?.id || '')
            ? removeById(current.quoteRequests, row.id)
            : upsertById(current.quoteRequests, mapTattooQuoteRequest(row), (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()).slice(0, 100),
        }));
        return;
      default:
        scheduleRealtimeRefresh(`${table}:${payload?.eventType || '*'}`);
    }
  }, [scheduleRealtimeRefresh]);

  useEffect(() => {
    authService.getCurrentUser().then((current) => {
      setUser(current);
      setAuthLoading(false);
      if (current) load(current);
      else setLoading(false);
    });
    const { data: listener } = authService.onAuthStateChange((next) => {
      setUser(next);
      if (next) load(next);
    });
    return () => listener.subscription.unsubscribe();
  }, [load]);

  useEffect(() => {
    if (!user?.id) return;

    const refreshIfVisible = (source: string) => {
      if (document.visibilityState === 'visible') {
        scheduleRealtimeRefresh(source);
      }
    };

    const handleFocusRefresh = () => refreshIfVisible('focus');
    const handleOnlineRefresh = () => refreshIfVisible('online');
    const handleVisibilityRefresh = () => refreshIfVisible('visible');
    const reconciliationInterval = window.setInterval(
      () => refreshIfVisible('interval'),
      90_000
    );

    window.addEventListener('focus', handleFocusRefresh);
    window.addEventListener('online', handleOnlineRefresh);
    document.addEventListener('visibilitychange', handleVisibilityRefresh);

    return () => {
      window.clearInterval(reconciliationInterval);
      window.removeEventListener('focus', handleFocusRefresh);
      window.removeEventListener('online', handleOnlineRefresh);
      document.removeEventListener('visibilitychange', handleVisibilityRefresh);
    };
  }, [user?.id, scheduleRealtimeRefresh]);

  useEffect(() => {
    if (!user?.id) return;

    const dataSources = [
      { table: 'calendar_events' },
      { table: 'comandas', filter: `barberId=eq.${user.id}` },
      { table: 'comanda_items' },
      { table: 'cash_sessions', filter: `barberId=eq.${user.id}` },
      { table: 'cash_movements', filter: `barberId=eq.${user.id}` },
      { table: 'commissions', filter: `employeeId=eq.${user.id}` },
      { table: 'withdrawals', filter: `employeeId=eq.${user.id}` },
      { table: 'goals' },
      { table: 'personal_tasks', filter: `assigneeId=eq.${user.id}` },
      { table: 'barber_notifications', filter: `recipientId=eq.${user.id}` },
      { table: 'tattoo_quote_requests', filter: `barberId=eq.${user.id}` },
      { table: 'users', filter: `id=eq.${user.id}` },
      { table: 'team_members', filter: `userId=eq.${user.id}` },
      { table: 'work_schedules', filter: `memberId=eq.${user.id}` },
      { table: 'work_schedule_exceptions', filter: `memberId=eq.${user.id}` },
      { table: 'clients' },
      { table: 'services' },
    ];

    const channels = dataSources.map(({ table, filter }) => {
      const channel = supabase
        .channel(`technician-app-${table}-${user.id}`)
        .on(
          'postgres_changes' as any,
          { event: '*', schema: 'public', table, ...(filter ? { filter } : {}) },
          (payload: any) => applyFieldRealtimePayload(table, payload)
        )
        .subscribe((status) => {
          if (status === 'CHANNEL_ERROR') {
            console.warn(`[Realtime] FieldApp ${table} channel error. Check table publication/RLS.`);
            supabase.removeChannel(channel);
          }
        });
      return channel;
    });

    const settingsChannel = supabase
      .channel(`technician-app-store-settings-${user.id}`)
      .on(
        'postgres_changes' as any,
        { event: '*', schema: 'public', table: 'store_settings' },
        () => {
          queryClient.invalidateQueries({ queryKey: ['store-customization'] });
          queryClient.invalidateQueries({ queryKey: ['store-settings'] });
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR') {
          console.warn('[Realtime] FieldApp store_settings channel error. Check table publication/RLS.');
          supabase.removeChannel(settingsChannel);
        }
      });

    const brandingChannel = supabase
      .channel(`technician-app-branding-${user.id}`)
      .on(
        'postgres_changes' as any,
        { event: '*', schema: 'public', table: 'app_settings' },
        () => refreshBranding()
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR') {
          console.warn('[Realtime] FieldApp app_settings channel error. Check table publication/RLS.');
          supabase.removeChannel(brandingChannel);
        }
      });

    return () => {
      if (realtimeDebounceRef.current) {
        window.clearTimeout(realtimeDebounceRef.current);
        realtimeDebounceRef.current = null;
      }
      [...channels, settingsChannel, brandingChannel].forEach((channel) => {
        supabase.removeChannel(channel);
      });
    };
  }, [applyFieldRealtimePayload, queryClient, refreshBranding, user?.id]);

  useEffect(() => {
    document.title = appName;
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', g('pwa.theme_color', primary));
  }, [appName, g, primary]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const applyViewFromHash = () => {
      const hash = window.location.hash || '';
      const queryIndex = hash.indexOf('?');
      if (queryIndex < 0) return;
      const params = new URLSearchParams(hash.slice(queryIndex + 1));
      const nextView = normalizeFieldView(params.get('view'));
      if (nextView) setActiveView(nextView);
    };
    applyViewFromHash();
    window.addEventListener('hashchange', applyViewFromHash);
    return () => window.removeEventListener('hashchange', applyViewFromHash);
  }, []);

  useEffect(() => {
    if (!pushSupported || !user?.id) return;
    navigator.serviceWorker.ready.then(async (registration) => {
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        setPushSubscribed(true);
        if (Notification.permission === 'granted') {
          const payload = subscription.toJSON();
      await fetch(apiUrl('/api/push?action=subscribe'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              recipientType: 'Technician',
              recipientId: user.id,
              clientId: `technician:${user.id}`,
              authUserId: user.id,
              endpoint: payload.endpoint,
              keys: payload.keys,
              userAgent: navigator.userAgent,
            }),
          }).catch(() => {});
        }
      }
    }).catch(() => {});
  }, [pushSupported, user?.id]);

  useEffect(() => {
    if (!pushSupported) return;
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'notification-action') {
        const nextView = normalizeFieldView(event.data.view || event.data.action);
        if (nextView) setActiveView(nextView);
      }
      if (event.data?.type === 'push-subscription-expired') {
        setPushSubscribed(false);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handleMessage);
  }, [pushSupported]);

  const subscribeFieldPush = useCallback(async () => {
    if (!pushSupported || !user?.id) return;
    setPushBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        showToast('Notificações bloqueadas no navegador.', 'error');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (existing) await existing.unsubscribe();
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
      const payload = subscription.toJSON();
      const response = await fetch(apiUrl('/api/push?action=subscribe'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientType: 'Technician',
          recipientId: user.id,
          clientId: `technician:${user.id}`,
          authUserId: user.id,
          endpoint: payload.endpoint,
          keys: payload.keys,
          userAgent: navigator.userAgent,
        }),
      });
      if (!response.ok) throw new Error(await readPushApiError(response));
      setPushSubscribed(true);
      showToast('Notificações ativadas.');
    } catch (error: any) {
      showToast(error?.message || 'Erro ao ativar notificações.', 'error');
    } finally {
      setPushBusy(false);
    }
  }, [pushSupported, showToast, user?.id]);

  const myEvents = useMemo(() => {
    return data.events
      .filter((event) => !ownAgendaOnly || event.technicianId === user?.id)
      .sort((a, b) => {
        const dateOrder = new Date(a.year, a.month, a.date).getTime() - new Date(b.year, b.month, b.date).getTime();
        return dateOrder || a.startTime.localeCompare(b.startTime);
      });
  }, [data.events, ownAgendaOnly, user?.id]);

  const todayEvents = useMemo(() => myEvents.filter((event) => toDateKey(new Date(event.year, event.month, event.date)) === todayKey), [myEvents, todayKey]);
  const nextEvent = useMemo(() => {
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    return todayEvents.find((event) => {
      if (event.type === 'blocked' || event.status === 'completed' || event.status === 'cancelled') return false;
      const [h, m] = event.startTime.split(':').map(Number);
      return h * 60 + m >= currentMinutes - 20;
    }) || todayEvents.find((event) => event.type !== 'blocked' && event.status !== 'completed' && event.status !== 'cancelled');
  }, [todayEvents]);

  const openCashSession = data.cashSessions.find((session) => session.status === 'open');
  const cashTotal = openCashSession
    ? data.cashMovements.reduce((sum, movement) => {
        if (movement.type === 'withdrawal') return sum - movement.amount;
        if (movement.type === 'closing') return sum;
        return sum + movement.amount;
      }, 0)
    : 0;

  const commissionAvailable = data.commissions.filter((c) => c.status === 'pending').reduce((sum, c) => sum + c.amount, 0);
  const withdrawalsTotal = data.withdrawals.filter((w) => w.status !== 'compensated').reduce((sum, w) => sum + w.amount, 0);
  const monthRevenue = data.comandas
    .filter((c) => c.status === 'closed' && c.closedAt?.slice(0, 7) === todayKey.slice(0, 7))
    .reduce((sum, c) => sum + Number(c.finalAmount || 0), 0);

  const allNotifications = useMemo<FieldNotification[]>(() => {
    const items: FieldNotification[] = [];
    const activeService = todayEvents.find((event) => event.status === 'in_service');
    const confirmedCount = todayEvents.filter((event) => event.type !== 'blocked' && event.status === 'confirmed').length;
    const pendingTasks = data.tasks.filter((task) => !task.completed);

    data.FieldNotifications.forEach((notification) => {
      const viewMatch = notification.targetUrl?.match(/[?&]view=([^&]+)/);
      const view = normalizeFieldView(viewMatch?.[1]);
      const category = notification.type.includes('task')
        ? 'tarefas'
        : notification.type.includes('booking')
          ? 'agenda'
          : 'all';
      items.push({
        id: `inbox-${notification.id}`,
        category,
        title: notification.title,
        description: notification.body || '',
        details: notification.createdAt ? new Date(notification.createdAt).toLocaleString('pt-BR') : undefined,
        view: view || (notification.type.includes('task') ? 'tasks' : notification.type.includes('booking') ? 'agenda' : undefined),
        tone: notification.type.includes('cancel') ? 'warning' : 'default',
        read: notification.read,
        imageUrl: notification.imageUrl || notification.mediaUrl || notification.image,
      });
    });

    if (showNextAction && nextEvent) {
      items.push({
        id: `next-${nextEvent.id}`,
        category: 'agenda',
        title: 'Próximo atendimento',
        description: `${nextEvent.startTime} - ${nextEvent.clientName || nextEvent.client || 'Cliente'}`,
        details: nextEvent.serviceName || 'Sessão sem nome informado.',
        view: 'today',
        tone: 'default',
      });
    }

    if (confirmedCount > 0) {
      items.push({
        id: 'confirmed-today',
        category: 'agenda',
        title: 'Agenda confirmada',
        description: `${confirmedCount} atendimento${confirmedCount === 1 ? '' : 's'} confirmado${confirmedCount === 1 ? '' : 's'} hoje.`,
        details: 'Toque para revisar a agenda completa do dia.',
        view: 'agenda',
        tone: 'success',
      });
    }

    if (activeService) {
      items.push({
        id: `in-service-${activeService.id}`,
        category: 'tarefas',
        title: 'Atendimento em andamento',
        description: activeService.clientName || activeService.client || 'Cliente em atendimento',
        details: `${activeService.startTime} - ${activeService.endTime}`,
        view: 'today',
        tone: 'warning',
      });
    }

    pendingTasks
      .filter((task) => !data.FieldNotifications.some((notification) => notification.sourceTable === 'personal_tasks' && notification.sourceId === String(task.id)))
      .slice(0, 4)
      .forEach((task) => {
        items.push({
          id: `task-${task.id}`,
          category: 'tarefas',
          title: 'Tarefa pendente',
          description: task.text,
          details: `Criada em ${new Date(task.createdAt).toLocaleDateString('pt-BR')}`,
          view: 'tasks',
          tone: 'default',
        });
      });

    if (commissionsEnabled && commissionAvailable > 0) {
      items.push({
        id: 'commission-available',
        category: 'financeiro',
        title: 'Comissão disponível',
        description: money(commissionAvailable - withdrawalsTotal),
        details: 'Valores podem ser ocultados pelo modo privacidade nas configurações do app.',
        view: 'profile',
        tone: 'money',
      });
    }

    return items;
  }, [commissionAvailable, commissionsEnabled, data.FieldNotifications, data.tasks, nextEvent, openCashSession, showNextAction, todayEvents, withdrawalsTotal]);

  const notifications = useMemo<FieldNotification[]>(
    () => allNotifications.filter((item) => !item.read && !dismissedNotificationIds.includes(item.id)),
    [allNotifications, dismissedNotificationIds]
  );

  const refresh = useCallback((options?: { silent?: boolean }) => {
    return user ? load(user, options) : Promise.resolve();
  }, [load, user]);

  const saveTaskExtras = useCallback(async (task: PersonalTask, extras: Partial<PersonalTask>, options?: { silent?: boolean }) => {
    const nextExtras = {
      notes: extras.notes ?? task.notes ?? '',
      pendingReason: extras.pendingReason ?? task.pendingReason ?? '',
      history: normalizeTaskHistory(extras.history ?? task.history),
      updatedAt: extras.updatedAt || new Date().toISOString(),
    };
    writeTaskMeta(task.id, nextExtras);
    setData((current) => ({
      ...current,
      tasks: current.tasks.map((item) => item.id === task.id ? { ...item, ...nextExtras } : item),
    }));

    const payload = {
      notes: nextExtras.notes,
      pendingReason: nextExtras.pendingReason,
      history: nextExtras.history,
      updatedAt: nextExtras.updatedAt,
    };

    const { error } = await supabase
      .from('personal_tasks')
      .update(payload)
      .eq('id', task.id)
      .eq('assigneeId', user?.id || '');

    if (error && !/column|schema cache|Could not find|pendingReason|history|notes/i.test(error.message || '')) {
      showToast('Não foi possível salvar os detalhes da tarefa.', 'error');
      await refresh({ silent: true });
      return false;
    }
    if (!options?.silent) {
      showToast(error ? 'Detalhes salvos neste dispositivo. Aplique a migração para sincronizar.' : 'Detalhes da tarefa salvos.');
    }
    return true;
  }, [refresh, showToast, user?.id]);

  const toggleTaskComplete = useCallback(async (task: PersonalTask) => {
    const completed = !task.completed;
    const completedAt = completed ? new Date().toISOString() : null;
    const historyEntry: PersonalTaskHistoryEntry = {
      id: crypto.randomUUID(),
      type: completed ? 'completed' : 'reopened',
      text: completed ? 'Tarefa concluída.' : 'Tarefa reaberta como pendente.',
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...normalizeTaskHistory(task.history), historyEntry];
    setData((current) => ({
      ...current,
      tasks: current.tasks.map((item) => item.id === task.id ? { ...item, completed, completedAt: completedAt || undefined, history: nextHistory } : item),
    }));
    writeTaskMeta(task.id, { ...task, completed, completedAt: completedAt || undefined, history: nextHistory, updatedAt: new Date().toISOString() });
    const { error } = await supabase
      .from('personal_tasks')
      .update({ completed, completedAt })
      .eq('id', task.id)
      .eq('assigneeId', user?.id || '');
    if (error) {
      showToast('Não foi possível atualizar a tarefa.', 'error');
      await refresh({ silent: true });
      return;
    }
    await saveTaskExtras({ ...task, completed, completedAt: completedAt || undefined, history: nextHistory }, { history: nextHistory }, { silent: true });
    showToast(completed ? 'Tarefa concluída.' : 'Tarefa reaberta.');
  }, [refresh, saveTaskExtras, showToast, user?.id]);

  const openTaskDetailsSheet = useCallback((task: PersonalTask) => {
    modal.openModal(
      <TaskDetailsSheet
        task={task}
        primary={primary}
        onClose={() => modal.closeModal()}
        onToggle={async () => {
          await toggleTaskComplete(task);
          modal.closeModal();
        }}
        onSave={async ({ notes, pendingReason }: { notes: string; pendingReason: string }) => {
          const now = new Date().toISOString();
          const nextHistory = [...normalizeTaskHistory(task.history)];
          if (notes.trim() && notes.trim() !== (task.notes || '').trim()) {
            nextHistory.push({ id: crypto.randomUUID(), type: 'note', text: notes.trim(), createdAt: now });
          }
          if (pendingReason.trim() && pendingReason.trim() !== (task.pendingReason || '').trim()) {
            nextHistory.push({ id: crypto.randomUUID(), type: 'pending_reason', text: pendingReason.trim(), createdAt: now });
          }
          const saved = await saveTaskExtras(task, { notes: notes.trim(), pendingReason: pendingReason.trim(), history: nextHistory, updatedAt: now });
          if (saved) modal.closeModal();
        }}
      />
    );
  }, [modal, primary, saveTaskExtras, toggleTaskComplete]);

  const markFieldNotificationRead = useCallback(async (id: string) => {
    if (!id.startsWith('inbox-')) return;
    const notificationId = id.replace(/^inbox-/, '');
    setData((current) => ({
      ...current,
      FieldNotifications: current.FieldNotifications.map((item) =>
        item.id === notificationId ? { ...item, read: true } : item
      ),
    }));
    try {
      await supabase.from('barber_notifications').update({ read: true, readAt: new Date().toISOString() }).eq('id', notificationId);
    } catch {
      /* table may be unavailable before the migration */
    }
  }, []);

  const handleLogout = async () => {
    await authService.signOut();
    setUser(null);
    showToast('Sessão encerrada.', 'info');
  };

  const changeStatus = async (event: CalendarEvent, status: CalendarEvent['status']) => {
    try {
      let comandaId = event.comandaId;
      const existingComanda = findEventComanda(data.comandas, event);
      if (!comandaId && existingComanda?.id) {
        comandaId = existingComanda.id;
      }
      if (status === 'in_service' && !comandaId && g('attendance.auto_create_comanda', 'true') !== 'false') {
        const eventDate = new Date(event.year, event.month, event.date);
        const activeSubscription = event.clientId
          ? getClientSubscription(data.subscriptions, event.clientId, eventDate, event.technicianId, event.unitId)
          : undefined;
        const result = await createComandaFromAppointment(
          event,
          data.services,
          data.clients,
          user?.id || event.technicianId || '',
          activeSubscription,
          activeSubscription?.plan
        );
        if (!result.success || !result.comanda?.id) {
          throw new Error(result.error || 'Não foi possível criar a comanda do atendimento.');
        }
        comandaId = result.comanda.id;
      }
      await updateEventStatus(event, status, comandaId);
      showToast(status === 'in_service' ? 'Atendimento iniciado.' : 'Status atualizado.');
      await refresh({ silent: true });
      return { success: true, comandaId };
    } catch (error: any) {
      showToast(error?.message || 'Não foi possível atualizar o atendimento.', 'error');
      return { success: false, comandaId: event.comandaId };
    }
  };

  const openAppointmentDetailsSheet = (event: CalendarEvent) => {
    const comanda = findEventComanda(data.comandas, event);
    modal.openModal(
      <AppointmentDetailsSheet
        event={event}
        comanda={comanda}
        services={data.services}
        subscriptions={data.subscriptions}
        tattooProjects={data.tattooProjects}
        tattooProjectSessions={data.tattooProjectSessions}
        commissions={showCommissionDetails ? data.commissions : []}
        commissionRules={data.commissionRules}
        commissionRuleTiers={data.commissionRuleTiers}
        commissionRuleTargets={data.commissionRuleTargets}
        member={currentMember}
        primary={primary}
        showCommissionDetails={showCommissionDetails}
        onClose={() => modal.closeModal()}
      />
    );
  };

  const openClientReviewSheet = (event: CalendarEvent) => {
    modal.openModal(
      <ClientReviewSheet
        event={event}
        primary={primary}
        onClose={() => modal.closeModal()}
        onSave={async ({ rating, comment, tags }) => {
          try {
            await saveClientReview(event, rating, comment, tags, user?.id || event.technicianId);
            modal.closeModal();
            showToast('Avaliação registrada.');
            await refresh({ silent: true });
          } catch (error: any) {
            showToast(error?.message || 'Não foi possível salvar a avaliação.', 'error');
          }
        }}
      />
    );
  };

  const completeAppointment = async (event: CalendarEvent) => {
    const result = await changeStatus(event, 'completed');
    if (!result.success) return;
    if (suggestReturnAfterDone) {
      openClientReviewSheet({ ...event, status: 'completed', comandaId: result.comandaId || event.comandaId });
    }
  };

  const openAppointmentSheet = (initial?: { date?: string; time?: string }) => {
    if (!allowCreateAppointment) {
      showToast('Criação de agendamento desativada para este app.', 'error');
      return;
    }
    setBreakRequest(null);
    setBookingRequest((current) => ({ date: initial?.date, time: initial?.time, tick: (current?.tick || 0) + 1 }));
  };

  const saveAppointmentFromBookingFlow = async (payload: { clientId: string; serviceIds: string[]; date: string; time: string }) => {
    if (!user || !currentMember) return;
    try {
      const selectedDate = new Date(`${payload.date}T00:00:00`);
      const selectedServices = data.services.filter((service) => payload.serviceIds.includes(service.id));
      const client = data.clients.find((c) => c.id === payload.clientId);
      const start = payload.time;
      const duration = selectedServices.reduce((sum, service) => sum + (service.duration || 30), 0) || 30;
      const end = addMinutes(start, duration);
      if (!client || selectedServices.length === 0) {
        showToast('Selecione cliente e sessão para criar o agendamento.', 'error');
        return;
      }
      if (isDateTimeInPast(payload.date, start)) {
        showToast('Não é possível agendar em um horário que já passou.', 'error');
        return;
      }
      const availableSlots = buildBookingSlots(payload.date, data.workSchedules, data.events, duration, 30, data.workScheduleExceptions, user.id);
      if (!availableSlots.some((slot) => slot.time === start)) {
        showToast('Horário indisponível no expediente do tatuador.', 'error');
        return;
      }
      const activeSubscription = getClientSubscription(data.subscriptions, client.id, selectedDate, user.id, fieldUnitId);
      let usedInPlan = false;
      const finalPrice = selectedServices.reduce((sum, service) => {
        const discount = getServiceSubscriptionDiscount(activeSubscription, service.id);
        if (hasServiceSubscriptionRule(activeSubscription, service.id)) usedInPlan = true;
        return sum + service.price * (1 - discount / 100);
      }, 0);
      const collision = data.events.some((event) => {
        const sameDay = toDateKey(new Date(event.year, event.month, event.date)) === payload.date;
        if (!sameDay || event.technicianId !== user.id || event.status === 'cancelled' || event.status === 'no_show') return false;
        return start < event.endTime && end > event.startTime;
      });
      if (collision) {
        showToast('Horário em conflito com outro compromisso.', 'error');
        return;
      }
      let currentTime = start;
      const serviceSlots = selectedServices.length > 1
        ? selectedServices.map((service) => {
            const slotStart = currentTime;
            const slotEnd = addMinutes(slotStart, service.duration || 30);
            currentTime = slotEnd;
            return {
              serviceId: service.id,
              serviceName: service.name,
              technicianId: user.id,
              technicianName: currentMember.name,
              startTime: slotStart,
              endTime: slotEnd,
              duration: service.duration || 30,
              status: 'confirmed',
            };
          })
        : undefined;
      await upsertEvent({
        id: crypto.randomUUID(),
        title: `${client.name} - ${selectedServices.map((service) => service.name).join(' + ')}`,
        type: 'appointment',
        startTime: start,
        endTime: end,
        date: selectedDate.getDate(),
        month: selectedDate.getMonth(),
        year: selectedDate.getFullYear(),
        client: client.name,
        clientName: client.name,
        clientId: client.id,
        technicianId: user.id,
        technicianName: currentMember.name,
        serviceId: selectedServices[0]?.id,
        serviceName: selectedServices.map((service) => service.name).join(' + '),
        serviceIds: selectedServices.map((service) => service.id),
        serviceSlots,
        duration,
        unitId: fieldUnitId || undefined,
        finalPrice: Number(finalPrice.toFixed(2)),
        usedInPlan,
        source: 'manual',
        status: 'confirmed',
      });
      setBookingRequest(null);
      showToast('Agendamento criado.');
      await refresh({ silent: true });
    } catch (error: any) {
      showToast(error?.message || 'Erro ao criar agendamento.', 'error');
    }
  };

  const openBreakSheet = () => {
    if (!allowCreateBreak) {
      showToast('Criação de folga desativada para este app.', 'error');
      return;
    }
    setBookingRequest(null);
    setBreakRequest((current) => ({ tick: (current?.tick || 0) + 1 }));
  };

  const saveBreakFromFlow = async ({ date, time, times, duration, reason }: { date: string; time?: string; times?: string[]; duration?: number; reason?: string }) => {
    if (!user || !currentMember) return;
    try {
      const selectedDate = new Date(`${date}T00:00:00`);
      const selectedTimes = Array.isArray(times) && times.length ? times : time ? [time] : [];
      await Promise.all(selectedTimes.map((slotTime: string) => upsertEvent({
        id: crypto.randomUUID(),
        title: reason || 'Folga',
        type: 'blocked',
        startTime: slotTime,
        endTime: addMinutes(slotTime, duration || 30),
        date: selectedDate.getDate(),
        month: selectedDate.getMonth(),
        year: selectedDate.getFullYear(),
        technicianId: user.id,
        technicianName: currentMember.name,
        duration: duration || 30,
        unitId: fieldUnitId || undefined,
        source: 'manual',
        status: 'confirmed',
        observation: reason,
      })));
      setBreakRequest(null);
      showToast(selectedTimes.length > 1 ? 'Folgas criadas.' : 'Folga criada.');
      await refresh({ silent: true });
    } catch (error: any) {
      showToast(error?.message || 'Erro ao criar folga.', 'error');
    }
  };

  const requestCommissionAdvance = async (amount: number) => {
    if (!user || !currentMember || amount <= 0) return;
    try {
      const now = new Date().toISOString();
      const result = await saveWithdrawal({
        id: crypto.randomUUID(),
        employeeId: user.id,
        amount: Number(amount.toFixed(2)),
        reason: 'advance',
        description: 'Solicitação de adiantamento pelo app do tatuador',
        date: toDateKey(),
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      } as Withdrawal);
      if (!result.success) throw new Error(result.error || 'Não foi possível solicitar o adiantamento.');
      showToast('Solicitação de adiantamento enviada.');
      await refresh({ silent: true });
    } catch (error: any) {
      showToast(error?.message || 'Erro ao solicitar adiantamento.', 'error');
    }
  };

  const openCashSheet = (mode: 'open' | 'movement' | 'close') => {
    if (!data.cashAvailable) {
      showToast('A migração do caixa ainda precisa ser aplicada.', 'error');
      return;
    }
    modal.openModal(
      <CashSheet
        mode={mode}
        primary={primary}
        session={openCashSession}
        currentTotal={cashTotal}
        onClose={() => modal.closeModal()}
        onSave={async (payload) => {
          if (!user) return;
          try {
            const now = new Date().toISOString();
            if (mode === 'open') {
              const sessionId = crypto.randomUUID();
              await supabase.from('cash_sessions').insert({
                id: sessionId,
                technicianId: user.id,
                technicianName: user.name,
                openedBy: user.id,
                status: 'open',
                openingAmount: payload.amount,
                expectedAmount: payload.amount,
                openedAt: now,
                notes: payload.description,
                createdAt: now,
                updatedAt: now,
              });
              await supabase.from('cash_movements').insert({
                id: crypto.randomUUID(),
                sessionId,
                technicianId: user.id,
                type: 'opening',
                amount: payload.amount,
                description: 'Abertura de caixa',
                createdBy: user.id,
                createdAt: now,
              });
            } else if (mode === 'movement' && openCashSession) {
              await supabase.from('cash_movements').insert({
                id: crypto.randomUUID(),
                sessionId: openCashSession.id,
                technicianId: user.id,
                type: payload.type,
                amount: payload.amount,
          description: payload.description || (payload.type === 'withdrawal' ? 'Sangria' : 'Lançamento'),
                paymentMethod: payload.paymentMethod,
                createdBy: user.id,
                createdAt: now,
              });
            } else if (mode === 'close' && openCashSession) {
              const counted = payload.amount;
              await supabase.from('cash_sessions').update({
                status: 'closed',
                closedBy: user.id,
                countedAmount: counted,
                expectedAmount: cashTotal,
                differenceAmount: counted - cashTotal,
                closedAt: now,
                notes: payload.description,
                updatedAt: now,
              }).eq('id', openCashSession.id);
              await supabase.from('cash_movements').insert({
                id: crypto.randomUUID(),
                sessionId: openCashSession.id,
                technicianId: user.id,
                type: 'closing',
                amount: counted,
                description: 'Fechamento de caixa',
                createdBy: user.id,
                createdAt: now,
              });
            }
            modal.closeModal();
            showToast('Caixa atualizado.');
            await refresh({ silent: true });
          } catch (error: any) {
            showToast(error?.message || 'Erro ao atualizar caixa.', 'error');
          }
        }}
      />
    );
  };

  const saveBarberProfile = useCallback(async ({ name, email, password, avatar }: { name: string; email: string; password?: string; avatar?: string }) => {
    if (!user?.id) return;
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    if (!cleanName || !cleanEmail) {
      showToast('Nome e e-mail sao obrigatorios.', 'error');
      return;
    }

    try {
      const authPayload: any = { data: { name: cleanName, ...(avatar ? { avatar_url: avatar, avatar } : {}) } };
      if (cleanEmail !== user.email) authPayload.email = cleanEmail;
      if (password?.trim()) authPayload.password = password.trim();
      await supabase.auth.updateUser(authPayload);

      const { error } = await supabase
        .from('users')
        .update({ name: cleanName, email: cleanEmail, ...(avatar ? { avatar } : {}), updatedAt: new Date().toISOString() })
        .eq('id', user.id);
      if (error) throw error;

      setUser((current) => current ? { ...current, name: cleanName, email: cleanEmail, ...(avatar ? { avatar } : {}) } : current);
      showToast(cleanEmail !== user.email ? 'Perfil salvo. Confirme o novo e-mail se solicitado.' : 'Perfil salvo.');
      await refresh({ silent: true });
    } catch (error: any) {
      showToast(error?.message || 'Não foi possível salvar o perfil.', 'error');
      throw error;
    }
  }, [refresh, showToast, user?.email, user?.id]);

  const saveBarberSchedule = useCallback(async (rows: WorkSchedule[]) => {
    if (!user?.id) return;
    try {
      for (const row of rows) {
        const payload = {
          memberId: user.id,
          dayOfWeek: row.dayOfWeek,
          startTime: row.isOff ? null : row.startTime,
          endTime: row.isOff ? null : row.endTime,
          breakStart: row.isOff ? null : row.breakStart || null,
          breakEnd: row.isOff ? null : row.breakEnd || null,
          isOff: row.isOff,
          updatedAt: new Date().toISOString(),
        };
        if (row.id.startsWith('local-')) {
          const { error } = await supabase.from('work_schedules').insert({ id: crypto.randomUUID(), ...payload, createdAt: new Date().toISOString() });
          if (error) throw error;
        } else {
          const { error } = await supabase.from('work_schedules').update(payload).eq('id', row.id).eq('memberId', user.id);
          if (error) throw error;
        }
      }
      showToast('Expediente salvo.');
      await refresh({ silent: true });
    } catch (error: any) {
      showToast(error?.message || 'Não foi possível salvar o expediente.', 'error');
      throw error;
    }
  }, [refresh, showToast, user?.id]);

  if (useBootLoading && (showLoading || authLoading || loading)) {
    return <LoadingScreen appName={appName} brandName={companyName} logo={companyLogo} primary={primary} fading={loadingFading} />;
  }

  if (authLoading) {
    return null;
  }

  if (!user) {
    return <LoginScreen appName={appName} brandName={companyName} logo={companyLogo} primary={primary} onLogin={(next) => { setUser(next); load(next); }} />;
  }

  const isAttendant = /atendente|attendant/i.test(String(currentMember?.role || user.role || ''));
  if (isAttendant && !attendantAccess) {
    return (
      <div className="booking-app-container technician-mobile-app flex min-h-screen items-center justify-center bg-[#0a0a0a] p-6 text-center text-white">
        <div className="max-w-sm rounded-3xl border border-white/10 bg-white/[0.05] p-6">
          <Lock className="mx-auto h-8 w-8" style={{ color: primary }} />
          <h1 className="mt-4 text-xl font-black">Acesso indisponível</h1>
          <p className="mt-2 text-sm leading-6 text-neutral-400">O acesso de atendente ao app do tatuador está desativado nas configurações.</p>
        </div>
      </div>
    );
  }

  const canSeeFinancial = commissionsEnabled && g('permissions.show_financial_values', 'false') !== 'false' && !privacyModeByDefault;
  const financialPrivacy = privacy || !canSeeFinancial;
  const hideAppChrome = !!breakRequest;

  return (
    <div
      className="booking-app-container technician-mobile-app min-h-screen overflow-hidden text-neutral-100"
      style={{
        '--booking-primary': primary,
        '--booking-navbar-bg': g('navbar.bg_color', 'rgba(24,24,27,0.72)'),
        '--technician-app-bg': appBackground,
        '--public-bg': appBackground,
        ...glassCssVars,
        background: appBackground,
      } as React.CSSProperties}
    >
      <MobileToast toast={toast} />
      {!hideAppChrome && (
        <BarberMobileHeader
          brandName={companyName}
          logo={companyLogo}
          primary={primary}
          member={currentMember}
          user={user}
          notifications={notifications}
          historyNotifications={allNotifications}
          isNotificationsOpen={isNotifOpen}
          onMenu={() => openProfileScreen('main')}
          onLogo={() => { setBookingRequest(null); setBreakRequest(null); setActiveView('today'); }}
          onNotifications={() => setIsNotifOpen((open) => !open)}
          onCloseNotifications={() => setIsNotifOpen(false)}
          onDismissNotification={(id: string) => {
            markFieldNotificationRead(id);
            setDismissedNotificationIds((ids) => ids.includes(id) ? ids : [...ids, id]);
          }}
          onDismissAllNotifications={() => {
            notifications.forEach((item) => markFieldNotificationRead(item.id));
            setDismissedNotificationIds((ids) => [...new Set([...ids, ...notifications.map((item) => item.id)])]);
          }}
          onNotificationNavigate={(view: FieldView) => {
            setActiveView(normalizeFieldView(view) || 'today');
            setIsNotifOpen(false);
          }}
          onProfile={() => openProfileScreen('professional')}
        />
      )}
      <div className={breakRequest
        ? 'box-border h-[100dvh] overflow-hidden booking-hide-scrollbar'
        : bookingRequest
        ? 'box-border h-[100dvh] overflow-hidden booking-hide-scrollbar pb-[7.5rem] pt-[5.25rem]'
        : `h-full overflow-y-auto booking-hide-scrollbar pb-[7.5rem] pt-[5.25rem] ${modal.content ? 'booking-content-blur' : ''}`}
      >
        {!hideAppChrome && (
          <MobileInstallBanner
            enabled={g('pwa.install_prompt_enabled', 'true') !== 'false'}
            appName={appName}
            accent={primary}
            onToast={showToast}
          />
        )}

        {bookingRequest ? (
          <BarberBookingView
            primary={primary}
            technician={currentMember}
            unitId={fieldUnitId}
            clients={data.clients}
            services={data.services}
            workSchedules={data.workSchedules}
            workScheduleExceptions={data.workScheduleExceptions}
            events={myEvents}
            subscriptions={data.subscriptions}
            background={g('theme.background', DEFAULT_ADMIN_BG)}
            initialDate={bookingRequest.date}
            initialTime={bookingRequest.time}
            requestTick={bookingRequest.tick}
            onBack={() => setBookingRequest(null)}
            onSave={saveAppointmentFromBookingFlow}
          />
        ) : breakRequest ? (
          <BreakSheet
            primary={primary}
            memberId={user.id}
            workSchedules={data.workSchedules}
            workScheduleExceptions={data.workScheduleExceptions}
            events={myEvents}
            requestTick={breakRequest.tick}
            onClose={() => setBreakRequest(null)}
            onSave={saveBreakFromFlow}
          />
        ) : (
        <>
        {activeView === 'today' && (
          <TodayView
            primary={primary}
            events={todayEvents}
            allEvents={myEvents}
            member={currentMember}
            workSchedules={data.workSchedules}
            workScheduleExceptions={data.workScheduleExceptions}
            nextEvent={nextEvent}
            subscriptions={data.subscriptions}
            services={data.services}
            clients={data.clients}
            commissionAvailable={commissionAvailable}
            withdrawalsTotal={withdrawalsTotal}
            monthRevenue={monthRevenue}
            privacy={financialPrivacy}
            commissionsEnabled={commissionsEnabled}
            showNextAction={showNextAction}
            showDayAlerts={showDayAlerts}
            allowCreateAppointment={allowCreateAppointment}
            allowCreateBreak={allowCreateBreak}
            onStart={(event) => changeStatus(event, 'in_service')}
            onNoShow={(event) => changeStatus(event, 'no_show')}
            onDone={completeAppointment}
            onReview={openClientReviewSheet}
            onDetails={openAppointmentDetailsSheet}
            onCreateAppointment={openAppointmentSheet}
            onCreateBreak={openBreakSheet}
          />
        )}
        {activeView === 'agenda' && (
          <AgendaView
            events={myEvents}
            memberId={user.id}
            workSchedules={data.workSchedules}
            workScheduleExceptions={data.workScheduleExceptions}
            search={search}
            setSearch={setSearch}
            date={agendaDate}
            setDate={setAgendaDate}
            range={agendaRange}
            setRange={setAgendaRange}
            status={agendaStatus}
            setStatus={setAgendaStatus}
            period={agendaPeriod}
            setPeriod={setAgendaPeriod}
            primary={primary}
            showFreeSlots={g('agenda.show_free_slots', 'true') !== 'false'}
            showStats={g('agenda.show_period_stats', 'true') !== 'false'}
            allowCreateAppointment={allowCreateAppointment}
            onCreateAppointment={(dateKey: string, time: string) => openAppointmentSheet({ date: dateKey, time })}
            onStart={(event) => changeStatus(event, 'in_service')}
            onNoShow={(event) => changeStatus(event, 'no_show')}
            onDone={completeAppointment}
            onReview={openClientReviewSheet}
            onDetails={openAppointmentDetailsSheet}
          />
        )}
        {activeView === 'tasks' && (
          <TasksView
            primary={primary}
            tasks={data.tasks}
            pushSupported={pushSupported}
            pushSubscribed={pushSubscribed}
            pushBusy={pushBusy}
            onToggleTask={toggleTaskComplete}
            onTaskDetails={openTaskDetailsSheet}
            onEnablePush={subscribeFieldPush}
          />
        )}
        {activeView === 'goals' && (
          <GoalsView
            primary={primary}
            user={user}
            member={currentMember}
            goals={data.goals}
            events={myEvents}
            comandas={data.comandas}
            commissions={commissionsEnabled ? data.commissions : []}
            subscriptions={data.subscriptions}
            privacy={financialPrivacy || !commissionsEnabled}
          />
        )}
        {activeView === 'quotes' && (
          <QuotesView
            primary={primary}
            quotes={data.quoteRequests}
            onAnswered={(quote) => setData((current) => ({
              ...current,
              quoteRequests: upsertById(current.quoteRequests, quote, (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
            }))}
            showToast={showToast}
          />
        )}
        {activeView === 'profile' && (
          <ProfileView
            primary={primary}
            user={user}
            member={currentMember}
            services={data.services}
            workSchedules={data.workSchedules}
            commissions={data.commissions}
            withdrawals={data.withdrawals}
            privacy={financialPrivacy}
            commissionsEnabled={commissionsEnabled}
            showCommissionDetails={showCommissionDetails}
            allowAdvanceRequest={allowAdvanceRequest}
            profileScreenRequest={profileScreenRequest}
            onRequestAdvance={requestCommissionAdvance}
            onSaveProfile={saveBarberProfile}
            onSaveSchedule={saveBarberSchedule}
            onLogout={handleLogout}
          />
        )}
        </>
        )}
      </div>

      {!hideAppChrome && (
        <>
          <div className="booking-nav-fade technician-nav-fade" />
          <MobileBottomNav
            tabs={tabs}
            active={activeView}
            onChange={changeFieldView}
            activeColor={primary}
            showLabels={showLabels}
            blurred={!!modal.content}
          />
        </>
      )}
      <MobileSheetModal
        content={modal.content}
        position={modal.position}
        visible={modal.visible}
        exiting={modal.exiting}
        lockClose={modal.lockClose}
        onClose={modal.closeModal}
      />
    </div>
  );
}

type BarberBookingStep = 'client' | 'service' | 'datetime';

function BarberBookingView({
  primary,
  technician,
  unitId,
  clients,
  services,
  workSchedules,
  workScheduleExceptions,
  events,
  subscriptions,
  background,
  initialDate,
  initialTime,
  requestTick,
  onBack,
  onSave,
}: {
  primary: string;
  technician: TeamMember | null;
  unitId: string;
  clients: Client[];
  services: Service[];
  workSchedules: WorkSchedule[];
  workScheduleExceptions: WorkScheduleException[];
  events: CalendarEvent[];
  subscriptions: Subscription[];
  background: string;
  initialDate?: string;
  initialTime?: string;
  requestTick?: number;
  onBack: () => void;
  onSave: (payload: { clientId: string; serviceIds: string[]; date: string; time: string }) => Promise<void>;
}) {
  useLiveMinute();
  const todayKey = toDateKey();
  const [step, setStep] = useState<BarberBookingStep | null>(null);
  const [clientSearch, setClientSearch] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [selectedDate, setSelectedDate] = useState(initialDate || todayKey);
  const [selectedTime, setSelectedTime] = useState(initialTime || '');
  const [viewDate, setViewDate] = useState(() => parseDateKey(initialDate || todayKey));
  const [periodo, setPeriodo] = useState<'manha' | 'tarde'>('manha');
  const [saving, setSaving] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [modalExiting, setModalExiting] = useState(false);

  useEffect(() => {
    setStep(null);
    setClientSearch('');
    setSelectedClientId('');
    setSelectedServiceIds([]);
    setSelectedDate(initialDate || todayKey);
    setSelectedTime(initialTime || '');
    setViewDate(parseDateKey(initialDate || todayKey));
    setPeriodo('manha');
    setSaving(false);
    setModalVisible(false);
    setModalExiting(false);
  }, [initialDate, initialTime, requestTick, todayKey]);

  const selectedClient = clients.find((client) => client.id === selectedClientId);
  const selectedServices = services.filter((service) => selectedServiceIds.includes(service.id));
  const totalDuration = selectedServices.reduce((sum, service) => sum + (service.duration || 30), 0) || 30;
  const activeSubscription = selectedClient
    ? getClientSubscription(subscriptions, selectedClient.id, parseDateKey(selectedDate), technician?.id, unitId)
    : undefined;
  const grossTotal = selectedServices.reduce((sum, service) => sum + service.price, 0);
  const finalTotal = selectedServices.reduce((sum, service) => {
    const discount = getServiceSubscriptionDiscount(activeSubscription, service.id);
    return sum + service.price * (1 - discount / 100);
  }, 0);
  const hasDiscount = finalTotal < grossTotal;

  const normalizedClientSearch = clientSearch.trim().toLowerCase();
  const visibleClients = clients
    .filter((client) => !unitId || !client.unitId || client.unitId === unitId)
    .filter((client) => {
      if (!normalizedClientSearch) return true;
      return [client.name, client.email, client.phone].some((value) => (value || '').toLowerCase().includes(normalizedClientSearch));
    })
    .slice(0, 80);

  const visibleServices = services.filter((service) => {
    if (!unitId) return true;
    if (service.unitScope === 'specific') {
      const allowed = safeParseJsonArray<string>(service.allowedUnitIds);
      return service.unitId === unitId || allowed.includes(unitId);
    }
    return !service.unitId || service.unitId === unitId;
  });

  const selectedSlots = selectedServices.length
    ? buildBookingSlots(selectedDate, workSchedules, events, totalDuration, 30, workScheduleExceptions, technician?.id)
    : [];
  const morningSlots = selectedSlots.filter((slot) => timeToMinutes(slot.time) < 12 * 60);
  const afternoonSlots = selectedSlots.filter((slot) => timeToMinutes(slot.time) >= 12 * 60);
  const displaySlots = periodo === 'manha' ? morningSlots : afternoonSlots;
  const selectedTimeAvailable = selectedSlots.some((slot) => slot.time === selectedTime);
  const canSave = !!selectedClientId && selectedServiceIds.length > 0 && !!selectedDate && !!selectedTime && selectedTimeAvailable && !saving;

  const calendarMonth = viewDate.getMonth();
  const calendarYear = viewDate.getFullYear();
  const firstDay = new Date(calendarYear, calendarMonth, 1).getDay();
  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
  const calendarCells = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];

  const toggleService = (serviceId: string) => {
    setSelectedServiceIds((current) => {
      const next = current.includes(serviceId)
        ? current.filter((id) => id !== serviceId)
        : [...current, serviceId];
      setSelectedTime('');
      return next;
    });
  };

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await onSave({ clientId: selectedClientId, serviceIds: selectedServiceIds, date: selectedDate, time: selectedTime });
    } finally {
      setSaving(false);
    }
  };
  const openBookingStep = (nextStep: BarberBookingStep) => {
    setModalExiting(false);
    setStep(nextStep);
    setModalVisible(false);
    requestAnimationFrame(() => requestAnimationFrame(() => setModalVisible(true)));
  };
  const closeBookingStep = (callback?: () => void) => {
    setModalExiting(true);
    setModalVisible(false);
    window.setTimeout(() => {
      setModalExiting(false);
      setStep(null);
      if (callback) callback();
    }, 280);
  };
  const modalPosition = step === 'datetime' ? 'fullscreen' : 'bottom';

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden">
      <div className="absolute inset-0" style={{ background }} />

      <div className="relative z-10 flex min-h-0 flex-1 flex-col justify-end overflow-hidden px-6 pb-4 pt-4">
        <div className="text-center">
          {technician?.avatar || technician?.image ? (
            <img src={technician.avatar || technician.image} alt={technician.name} className="mx-auto mb-3 h-20 w-20 rounded-full border-2 object-cover" style={{ borderColor: primary }} />
          ) : (
            <div className="mx-auto mb-3 grid h-20 w-20 place-items-center rounded-full border border-white/15 bg-white/10">
              <PenTool className="h-8 w-8" style={{ color: primary }} />
            </div>
          )}
          <h1 className="booking-fade-in-delay text-2xl font-bold text-white">Criar agendamento</h1>
          <p className="booking-fade-in-delay text-sm text-gray-200">Monte o horário na sua agenda.</p>
        </div>
      </div>

      <div className="relative z-10 shrink-0 space-y-3 px-6 pt-0" style={{ paddingBottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }}>
        <BookingStepButton
          delay="100"
          icon={User}
          value={selectedClient?.name || 'Selecione cliente'}
          active={step === 'client'}
          done={!!selectedClient}
          primary={primary}
          onClick={() => openBookingStep('client')}
        />
        <BookingStepButton
          delay="200"
          icon={PenTool}
          value={selectedServices.length ? `${selectedServices.map((service) => service.name).join(' + ')} - ${money(finalTotal)}` : 'Selecionar sessão'}
          active={step === 'service'}
          done={selectedServices.length > 0}
          disabled={!selectedClient}
          primary={primary}
          onClick={() => openBookingStep('service')}
        />
        <BookingStepButton
          delay="300"
          icon={CalendarDays}
          value={selectedTime ? `${selectedTime} - ${formatDateKey(selectedDate)}` : 'Selecionar data e hora'}
          active={step === 'datetime'}
          done={!!selectedTime && selectedTimeAvailable}
          disabled={!selectedClient || selectedServices.length === 0}
          primary={primary}
          onClick={() => openBookingStep('datetime')}
        />
        <button
          onClick={handleSave}
          disabled={!canSave}
          className={`booking-slide-up booking-delay-500 mt-3 w-full rounded-xl py-3 text-sm font-bold tracking-wide ${canSave ? 'booking-btn-active' : 'booking-btn-inactive'}`}
          style={canSave ? { backgroundColor: primary, color: '#050505', boxShadow: `0 0 24px ${primary}40` } : undefined}
        >
          {saving ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : 'Agendar'}
        </button>
      </div>

      {step && createPortal(
        <div
          className={`fixed inset-0 z-[80] flex justify-center booking-modal-backdrop ${modalVisible ? 'backdrop-visible' : ''}`}
          style={{
            alignItems: modalPosition !== 'bottom' ? 'center' : 'flex-end',
            padding: modalPosition === 'fullscreen' ? 0 : 0,
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeBookingStep();
          }}
        >
          <div
            className={`w-full booking-modal-enter booking-hide-scrollbar ${modalVisible ? 'booking-modal-enter-active' : ''} ${modalExiting ? 'booking-modal-exit' : ''}`}
            style={{
              maxWidth: modalPosition === 'fullscreen' ? '100%' : 420,
              maxHeight: modalPosition === 'fullscreen' ? '100dvh' : '85vh',
              height: modalPosition === 'fullscreen' ? '100dvh' : undefined,
              overflowY: 'auto',
              ...(modalPosition === 'fullscreen'
                ? { backgroundColor: '#050505', borderRadius: 0, color: '#fff' }
                : { backgroundColor: '#1a1a1a', borderTopLeftRadius: '1.25rem', borderTopRightRadius: '1.25rem', color: '#fff', paddingBottom: 'env(safe-area-inset-bottom)' }),
            }}
          >
          <div className="booking-modal-sheet p-5 pb-6">
            {step === 'datetime' && (
              <button
                onClick={() => closeBookingStep()}
                className="mb-1 ml-auto grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white"
                aria-label="Fechar"
              >
                <X className="h-5 w-5" />
              </button>
            )}
            {step === 'client' && (
              <>
                <h3 className="booking-modal-title" style={{ color: primary }}>Selecione cliente</h3>
                <div className="mb-3 flex h-12 items-center gap-3 rounded-xl border border-white/10 bg-white/[0.06] px-4">
                  <Search className="h-4 w-4 text-neutral-500" />
                  <input
                    value={clientSearch}
                    onChange={(event) => setClientSearch(event.target.value)}
                    placeholder="Buscar cliente"
                    className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-white outline-none placeholder:text-neutral-500"
                  />
                </div>
                <div className="booking-scrollbar max-h-[48vh] space-y-3 overflow-y-auto px-1 pb-2">
                  {visibleClients.length === 0 ? (
                    <EmptyState text="Nenhum cliente encontrado." />
                  ) : visibleClients.map((client) => {
                    const active = selectedClientId === client.id;
                    return (
                      <button
                        key={client.id}
                        onClick={() => {
                          setSelectedClientId(client.id);
                          setSelectedServiceIds([]);
                          setSelectedTime('');
                          closeBookingStep();
                        }}
                        className={`booking-modal-item w-full ${active ? 'active' : ''}`}
                      >
                        {client.avatar || client.image ? (
                          <img src={client.avatar || client.image} alt={client.name} className="h-12 w-12 shrink-0 rounded-full object-cover" />
                        ) : (
                          <div className="booking-modal-avatar h-12 w-12 shrink-0 rounded-full"><User className="h-5 w-5 text-gray-500" /></div>
                        )}
                        <div className="min-w-0 flex-1 text-left">
                          <p className="truncate font-semibold text-white">{client.name}</p>
                          <p className="truncate text-xs text-gray-400">{client.phone || client.email || 'Cliente cadastrado'}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {step === 'service' && (
              <>
                <h3 className="booking-modal-title" style={{ color: primary }}>Escolha as sessões</h3>
                <div className="booking-scrollbar max-h-[48vh] space-y-3 overflow-y-auto px-1 pb-2">
                  {visibleServices.length === 0 ? (
                    <EmptyState text="Nenhuma sessão disponível para esta unidade." />
                  ) : visibleServices.map((service) => {
                    const checked = selectedServiceIds.includes(service.id);
                    const discount = getServiceSubscriptionDiscount(activeSubscription, service.id);
                    return (
                      <button
                        key={service.id}
                        onClick={() => toggleService(service.id)}
                        className={`booking-modal-item w-full ${checked ? 'active' : ''}`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded border-2" style={{ borderColor: checked ? primary : '#555', backgroundColor: checked ? primary : 'transparent' }}>
                            {checked && <Check className="h-3 w-3 text-black" />}
                          </div>
                          <div className="booking-modal-avatar h-12 w-12 shrink-0 rounded-lg">
                            <PenTool className="h-5 w-5" style={{ color: primary }} />
                          </div>
                          <div className="min-w-0 text-left">
                            <p className="truncate font-semibold text-white">{service.name}</p>
                            <p className="text-xs text-gray-400"><Clock className="mr-1 inline h-3 w-3" style={{ color: primary }} />{service.duration || 30} min{discount > 0 ? ` - ${discount}% pelo projeto` : ''}</p>
                          </div>
                        </div>
                        <span className="shrink-0 text-base font-bold" style={{ color: checked ? primary : '#888' }}>{money(service.price)}</span>
                      </button>
                    );
                  })}
                </div>
                {selectedServices.length > 0 && (
                  <div className="mt-4 border-t border-white/10 pt-4">
                    <div className="mb-3 flex justify-between text-sm">
                      <span className="text-gray-400">{selectedServices.length} sessão{selectedServices.length !== 1 ? 'ões' : ''} - {totalDuration} min</span>
                      <span className="font-bold" style={{ color: primary }}>{money(finalTotal)}</span>
                    </div>
                    <button onClick={() => closeBookingStep()} className="w-full rounded-lg py-3 text-sm font-bold" style={{ backgroundColor: primary, color: '#050505' }}>
                      Confirmar sessão{selectedServices.length !== 1 ? 'ões' : ''}
                    </button>
                  </div>
                )}
              </>
            )}

            {step === 'datetime' && (
              <>
                <div className="mx-auto flex min-h-[calc(100dvh-5rem)] w-full max-w-[400px] flex-col justify-center">
                  <h3 className="mb-3 text-center text-lg font-bold" style={{ color: primary }}>Data do agendamento</h3>

                  <div className="mb-3 flex items-center justify-between px-2">
                    <button
                      onClick={() => {
                        const previous = new Date(calendarYear, calendarMonth - 1, 1);
                        const currentMonth = new Date(parseDateKey(todayKey).getFullYear(), parseDateKey(todayKey).getMonth(), 1);
                        if (previous >= currentMonth) setViewDate(previous);
                      }}
                      className="p-1"
                      aria-label="Mês anterior"
                    >
                      <ChevronLeft className="h-5 w-5 text-white" />
                    </button>
                    <span className="text-base font-bold text-white">{MONTHS_PT[calendarMonth]} {calendarYear}</span>
                    <button
                      onClick={() => setViewDate(new Date(calendarYear, calendarMonth + 1, 1))}
                      className="p-1"
                      aria-label="Próximo mês"
                    >
                      <ChevronRight className="h-5 w-5 text-white" />
                    </button>
                  </div>

                  <div className="booking-calendar-grid mb-1">
                    {WEEKDAYS_PT.map((day) => <span key={day} className="text-xs font-semibold" style={{ color: primary }}>{day}</span>)}
                  </div>

                  <div className="booking-calendar-grid mb-4">
                    {Array.from({ length: firstDay }).map((_, index) => <span key={`empty-${index}`} />)}
                    {Array.from({ length: daysInMonth }).map((_, index) => {
                      const day = index + 1;
                      const dateKey = toDateKey(new Date(calendarYear, calendarMonth, day));
                      const available = dateKey >= todayKey && !!getScheduleForDate(workSchedules, dateKey, workScheduleExceptions, technician?.id);
                      const active = selectedDate === dateKey;
                      const isToday = dateKey === todayKey;
                      return (
                        <div
                          key={dateKey}
                          onClick={() => {
                            if (!available) return;
                            setSelectedDate(dateKey);
                            setSelectedTime('');
                            setPeriodo('manha');
                          }}
                          className={`booking-calendar-day ${available ? '' : 'unavailable'} ${isToday ? 'today' : ''}`}
                          style={{
                            backgroundColor: active ? primary : available ? '#374151' : 'transparent',
                            color: active ? '#111' : available ? '#fff' : '#6b7280',
                            fontWeight: active ? 700 : 500,
                            cursor: available ? 'pointer' : 'not-allowed',
                            borderColor: isToday && !active ? primary : 'transparent',
                            width: 34,
                            height: 34,
                            fontSize: '0.875rem',
                          }}
                        >
                          {day}
                        </div>
                      );
                    })}
                  </div>

                  <div className="mb-2 mt-1">
                    <h3 className="mb-1 text-center text-sm font-bold tracking-wide text-white">Escolha o melhor horário</h3>
                    {totalDuration > 30 && (
                      <p className="mb-3 flex items-center justify-center gap-1.5 text-center text-xs" style={{ color: primary }}>
                        <Clock className="h-3.5 w-3.5" /> Duração total: {totalDuration} min
                      </p>
                    )}

                    <div className="relative mb-4 flex overflow-hidden rounded-full" style={{ backgroundColor: 'rgba(255,255,255,0.06)', padding: 3, border: '1px solid rgba(255,255,255,0.08)' }}>
                      <div
                        className="absolute bottom-[3px] top-[3px] rounded-full transition-all duration-300"
                        style={{
                          width: 'calc(50% - 3px)',
                          left: periodo === 'manha' ? 3 : 'calc(50%)',
                          backgroundColor: primary,
                          boxShadow: `0 0 16px ${primary}44, 0 2px 8px rgba(0,0,0,0.3)`,
                          transitionTimingFunction: 'cubic-bezier(0.25, 0.8, 0.25, 1)',
                        }}
                      />
                      {(['manha', 'tarde'] as const).map((item) => (
                        <button
                          key={item}
                          onClick={() => setPeriodo(item)}
                          className="relative z-10 flex-1 rounded-full py-2 text-sm font-semibold transition-all duration-200"
                          style={{ color: periodo === item ? '#111' : 'rgba(255,255,255,0.45)', background: 'transparent' }}
                        >
                          {item === 'manha' ? 'Manhã' : 'Tarde'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="booking-scrollbar grid max-h-40 grid-cols-4 gap-2 overflow-y-auto" style={{ animation: 'slotsFadeIn 0.25s ease-out both' }}>
                    {displaySlots.length > 0 ? displaySlots.map((slot, index) => (
                      <div
                        key={slot.time}
                        onClick={() => { setSelectedTime(slot.time); closeBookingStep(); }}
                        className="booking-time-slot-elegant cursor-pointer rounded-xl p-2.5 text-center"
                        style={{ animationDelay: `${index * 30}ms` }}
                      >
                        <span className="text-sm font-medium">{slot.time}</span>
                      </div>
                    )) : (
                      <p className="col-span-4 py-4 text-center text-sm text-gray-500" style={{ fontStyle: 'italic' }}>Não há horários disponíveis para este período.</p>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

function BookingStepButton({ delay, icon: Icon, value, active, done, disabled, readOnly, primary, onClick }: any) {
  return (
    <div
      onClick={disabled || readOnly ? undefined : onClick}
      className={`booking-selection-item booking-slide-up booking-delay-${delay} flex items-center justify-between rounded-lg p-3.5 ${disabled ? 'disabled' : ''} ${active || done ? 'selected' : ''}`}
      style={disabled || readOnly ? { pointerEvents: 'none' } : undefined}
    >
      <div className="flex min-w-0 items-center gap-3">
        <Icon className="h-5 w-5 shrink-0" style={{ color: active || done ? primary : '#777' }} />
        <span className={`truncate ${active || done ? 'font-semibold text-white' : 'text-gray-400'}`}>{value}</span>
      </div>
      {readOnly ? <Check className="h-4 w-4 shrink-0" style={{ color: primary }} /> : <ChevronRight className="h-4 w-4 shrink-0 text-gray-500" />}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.025] px-4 py-8 text-center text-sm font-semibold text-neutral-500">
      {text}
    </div>
  );
}

function LoadingScreen({ appName, brandName, logo, primary, fading }: { appName: string; brandName: string; logo: string; primary: string; fading?: boolean }) {
  return (
    <div
      className={`fixed inset-0 z-[60] flex flex-col items-center justify-center p-8 ${fading ? 'booking-loading-fadeout' : ''}`}
      style={{ backgroundColor: '#000000' }}
      aria-label={`Carregando ${appName}`}
    >
      <div className="flex flex-col items-center text-center">
        {logo ? (
          <img src={logo} alt={brandName || 'Logo'} className="mb-16 h-32 w-32 object-contain booking-fade-in" />
        ) : (
          <div className="mb-16 flex h-32 w-32 items-center justify-center booking-fade-in">
            <PenTool size={52} style={{ color: primary }} />
          </div>
        )}

        <div className="mb-16 h-10 w-10 rounded-full border-4 booking-spin" style={{ borderColor: '#444', borderTopColor: primary }} />

        <div className="booking-fade-in-delay">
          <h1 className="text-lg font-bold text-white">Preparando sua experiência</h1>
          <p className="mx-auto mt-2 max-w-[220px] text-xs text-gray-400">Arte, cuidado e precisão em cada sessão.</p>
        </div>

        <div className="booking-vinnx-fast mt-24">
          <svg xmlns="http://www.w3.org/2000/svg" xmlSpace="preserve" viewBox="0 0 13929.2 2791.21" className="h-auto w-36" style={{ shapeRendering: 'geometricPrecision', fillRule: 'evenodd', clipRule: 'evenodd' }}>
            <g fill="white">
              <path className="svg-elem-1" d="M10575.96 2770.97c1.81,-67.93 -6.84,-759.75 0.71,-1074.33 -0.71,-312.44 187.28,-481.99 567.14,-481.99l0.12 -419.71c-284.82,0 -393.93,-2.07 -524.85,182.93 -6.84,-10.88 -90.08,-171.34 -95.66,-182.93l-406.52 0 0 1976.03 459.07 0z" />
              <path className="svg-elem-2" d="M986.96 822.41c538.09,0 974.29,436.2 974.29,974.28 0,538.09 -436.2,974.29 -974.29,974.29 -194.4,0 -363.1,-73.47 -515.13,-171.57 -268.78,-173.43 -459.15,-459.04 -459.15,-802.72 0,-538.08 436.2,-974.28 974.28,-974.28zm0 436.54c296.99,0 537.74,240.75 537.74,537.74 0,296.99 -240.75,537.74 -537.74,537.74 -296.99,0 -537.74,-240.75 -537.74,-537.74 0,-296.99 240.75,-537.74 537.74,-537.74z" />
              <path className="svg-elem-3" d="M3159.77 822.38c224.55,0 442.51,58.83 607.26,186.46 230.04,178.2 367.02,474.29 367.02,787.82 0,327.08 -181.77,618.34 -429,795.04 -159.5,113.97 -334.27,179.25 -545.29,179.25 -538.08,0 -974.28,-436.2 -974.28,-974.29 0,-538.08 436.2,-974.28 974.28,-974.28zm0 436.54c296.99,0 537.74,240.75 537.74,537.74 0,296.99 -240.75,537.74 -537.74,537.74 -296.99,0 -537.74,-240.75 -537.74,-537.74 0,-296.99 240.75,-537.74 537.74,-537.74z" />
              <path className="svg-elem-4" d="M-0 232.77l0 2539.65 445.84 -191.06 0.04 -2581.37c0,0 -437.87,229.95 -445.88,232.77z" />
              <path className="svg-elem-5" d="M4168.33 794.94l0 1975.96 -445.74 -192.01 0 -1462.39 0 -139.54c0,0 437.73,-184.83 445.74,-182.03z" />
              <path className="svg-elem-6" d="M4932.59 2770.97c1.81,-67.93 -6.84,-759.75 0.71,-1074.33 -0.71,-312.44 187.28,-481.99 567.14,-481.99l0.12 -419.71c-284.82,0 -393.93,-2.07 -524.85,182.93 -6.84,-10.88 -90.08,-171.34 -95.66,-182.93l-406.52 0 0 1976.03 459.07 0z" />
              <path className="svg-elem-7" d="M6694.19 822.41c538.08,0 974.28,436.2 974.28,974.28 0,538.09 -436.2,974.29 -974.28,974.29 -194.41,0 -363.11,-73.47 -515.14,-171.57 -268.78,-173.43 -459.15,-459.04 -459.15,-802.72 0,-538.08 436.2,-974.28 974.29,-974.28zm0 436.54c296.99,0 537.74,240.75 537.74,537.74 0,296.99 -240.75,537.74 -537.74,537.74 -296.99,0 -537.74,-240.75 -537.74,-537.74 0,-296.99 240.75,-537.74 537.74,-537.74z" />
              <path className="svg-elem-8" d="M5707.22 232.77l0 2539.65 445.84 -191.06 0.05 -2581.37c0,0 -437.87,229.95 -445.89,232.77z" />
              <path className="svg-elem-9" d="M8883.2 822.41c436.12,0 805.27,286.55 929.53,681.63 29.06,92.38 44.76,190.69 44.76,292.65 0,52.14 -4.14,103.3 -12.02,153.22l-1336.29 0.02c0,0 229.95,-437.87 232.76,-445.89l592.44 0c-95.88,-147.51 -262.12,-245.09 -451.18,-245.09 -296.99,0 -537.74,240.75 -537.74,537.74 0,296.99 240.75,537.74 537.74,537.74 205.64,0 384.29,-115.44 474.74,-285.05l322.19 307.78c-176.33,250.29 -467.49,413.82 -796.93,413.82 -194.4,0 -363.1,-73.47 -515.13,-171.57 -268.78,-173.43 -459.15,-459.04 -459.15,-802.72 0,-538.08 436.2,-974.28 974.28,-974.28z" />
              <path className="svg-elem-10" d="M12954.05 2473.8l-974.83 -1678.86 -369.05 0 1159.51 1996.27 184.37 -317.41zm-184.39 -953.1c140.47,-241.94 280.97,-483.86 421.46,-725.77l-842.93 0 421.47 725.77zm184.51 317.77c61.48,105.87 122.94,211.74 184.42,317.62l790.61 -1361.15 -369.08 0c-201.91,347.88 -403.96,695.69 -605.94,1043.53z" />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}

function LoginScreen({ appName, brandName, logo, primary, onLogin }: { appName: string; brandName: string; logo: string; primary: string; onLogin: (user: AuthUser) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    const result = await authService.signIn(email, password);
    setLoading(false);
    if (result.error || !result.user) {
      setError('E-mail ou senha invalido.');
      return;
    }
    if (!['Admin', 'Manager', 'Technician', 'Attendant'].includes(result.user.role)) {
      setError('Seu usuário não tem acesso ao app do tatuador.');
      await authService.signOut();
      return;
    }
    onLogin(result.user);
  };

  return (
    <div className="fixed inset-0 z-[9999] flex min-h-screen flex-col overflow-y-auto bg-[#0a0a0a] text-white">
      <div className="pointer-events-none fixed inset-0">
        <div
          className="absolute left-1/2 top-0 h-[400px] w-[600px] -translate-x-1/2 rounded-full blur-[120px]"
          style={{ background: `${primary}0a` }}
        />
        <div className="absolute bottom-0 left-1/2 h-[300px] w-[400px] -translate-x-1/2 rounded-full bg-white/[0.02] blur-[100px]" />
      </div>

      <div className="relative z-10 flex flex-1 items-center justify-center px-4 py-10">
        <div
          className="w-full max-w-[380px] transition-all duration-700 ease-out"
          style={{
            opacity: mounted ? 1 : 0,
            transform: mounted ? 'translateY(0)' : 'translateY(12px)',
          }}
        >
          <div className="mb-10 text-center">
            <div className="mx-auto mb-6 flex h-40 w-40 items-center justify-center">
              {logo ? (
                <img src={logo} alt={brandName} className="max-h-36 w-auto max-w-40 object-contain opacity-90" />
              ) : (
                <PenTool className="h-20 w-20 opacity-90" style={{ color: primary }} />
              )}
            </div>
            <p className="mt-1.5 text-sm text-neutral-500">Entre com suas credenciais para continuar</p>
          </div>

          <form onSubmit={submit} className="space-y-4">
            <div>
              <label htmlFor="technician-email" className="mb-2 block text-[13px] font-medium text-neutral-400">
                E-mail
              </label>
              <input
                id="technician-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="seu@email.com"
                required
                autoFocus
                autoComplete="username"
                className="h-11 w-full rounded-lg border border-[#262626] bg-[#141414] px-3.5 text-sm text-white outline-none transition-all duration-200 placeholder:text-neutral-600 hover:border-[#333] focus:border-neutral-500 focus:ring-1 focus:ring-neutral-500/20"
              />
            </div>

            <div>
              <label htmlFor="technician-password" className="mb-2 block text-[13px] font-medium text-neutral-400">
                Senha
              </label>
              <div className="relative">
                <input
                  id="technician-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Digite sua senha"
                  required
                  minLength={6}
                  autoComplete="current-password"
                  className="h-11 w-full rounded-lg border border-[#262626] bg-[#141414] px-3.5 pr-11 text-sm text-white outline-none transition-all duration-200 placeholder:text-neutral-600 hover:border-[#333] focus:border-neutral-500 focus:ring-1 focus:ring-neutral-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-600 transition-colors hover:text-neutral-400"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2.5 rounded-lg border border-red-500/20 bg-red-500/[0.08] p-3">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <p className="text-[13px] leading-snug text-red-400">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !email || !password}
              className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-lg text-sm font-medium text-white transition-all duration-200 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50"
              style={{ background: primary }}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  Continuar
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </form>
        </div>
      </div>

      <div
        className="relative z-10 pb-6 pt-4 text-center transition-all delay-300 duration-700"
        style={{ opacity: mounted ? 1 : 0 }}
      >
        <p className="text-[11px] leading-relaxed text-neutral-600">Acesso restrito. Contate um administrador para obter credenciais.</p>
        <p className="mt-1 text-[11px] text-neutral-700">&copy; 2026 Vinnx AI Solutions</p>
      </div>
    </div>
  );
}

function BarberMobileHeader({
  brandName,
  logo,
  primary,
  member,
  user,
  notifications,
  historyNotifications,
  isNotificationsOpen,
  onMenu,
  onLogo,
  onNotifications,
  onCloseNotifications,
  onDismissNotification,
  onDismissAllNotifications,
  onNotificationNavigate,
  onProfile,
}: any) {
  const initials = String(member?.name || user?.name || 'A')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  return (
    <>
      <svg className="technician-frosted-svg" aria-hidden="true" focusable="false">
        <filter id="technician-frosted" primitiveUnits="objectBoundingBox">
          <feImage
            href="https://i.ibb.co/bMvc7Zr6/Vibrant-Summer-Meadow-Watercolor.png"
            x="0"
            y="0"
            width="1"
            height="1"
            preserveAspectRatio="none"
            result="map"
          />
          <feGaussianBlur in="SourceGraphic" stdDeviation="0.02" result="blur" />
          <feDisplacementMap in="blur" in2="map" scale="1.38" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <div className="fixed left-0 top-0 z-20 h-24 w-full bg-gradient-to-b from-[#0b0c10] via-[#0b0c10]/80 to-transparent pointer-events-none" />
      <header
        className="fixed left-0 right-0 top-0 z-30 flex items-center justify-between px-4 pb-2 pt-3"
        style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))' }}
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onMenu}
            className="technician-header-glass flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors active:scale-95"
            aria-label="Menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={onLogo}
            className="technician-header-glass flex h-11 min-w-[100px] items-center justify-center rounded-full px-4 transition-colors active:scale-95"
            aria-label={brandName}
          >
            {logo ? (
              <img
                src={logo}
                alt={brandName}
                className="h-7 w-auto max-w-[4.8rem] object-contain"
              />
            ) : (
              <span className="text-sm font-semibold tracking-tight text-white">{brandName}</span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onNotifications}
            className="technician-header-glass technician-header-notification-button relative flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors active:scale-95"
            aria-label="Notificações"
          >
            <Bell className="h-5 w-5" strokeWidth={2.1} />
            {notifications.length > 0 && (
              <span
                className="technician-notification-badge flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-black leading-none text-white shadow-sm ring-2 ring-[#0b0c10]"
                style={{ background: primary }}
              >
                {notifications.length > 9 ? '9+' : notifications.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onProfile}
            className="technician-header-glass technician-header-glass-avatar flex h-11 w-11 items-center justify-center overflow-hidden rounded-full transition-transform active:scale-95"
            style={{ background: primary, '--technician-glass-accent': primary } as React.CSSProperties}
            aria-label="Perfil"
          >
            {member?.avatar || user?.avatar ? (
              <img src={member?.avatar || user?.avatar} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="text-xs font-bold text-white">{initials || 'A'}</span>
            )}
          </button>
        </div>

        {isNotificationsOpen && (
          <FieldNotificationsPanel
            notifications={notifications}
            historyNotifications={historyNotifications}
            primary={primary}
            onClose={onCloseNotifications}
            onDismiss={onDismissNotification}
            onDismissAll={onDismissAllNotifications}
            onNavigate={onNotificationNavigate}
          />
        )}
      </header>
    </>
  );
}

type FieldNotificationFilter = FieldNotification['category'] | 'history';

const notificationCategories: { id: FieldNotificationFilter; label: string; icon?: any }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'agenda', label: 'Agenda' },
  { id: 'tarefas', label: 'Tarefas' },
  { id: 'history', label: 'Histórico', icon: Clock },
];

function getNotificationStyle(item: FieldNotification) {
  if (item.tone === 'warning') return { icon: AlertTriangle, iconColor: 'text-amber-300', bg: 'bg-amber-400/10', border: 'border-amber-400/20' };
  if (item.tone === 'success') return { icon: Check, iconColor: 'text-emerald-300', bg: 'bg-emerald-400/10', border: 'border-emerald-400/20' };
  if (item.tone === 'money') return { icon: BadgeDollarSign, iconColor: 'text-green-300', bg: 'bg-green-400/10', border: 'border-green-400/20' };
  if (item.category === 'caixa') return { icon: Wallet, iconColor: 'text-neutral-300', bg: 'bg-white/5', border: 'border-white/10' };
  if (item.category === 'agenda') return { icon: CalendarDays, iconColor: 'text-sky-300', bg: 'bg-sky-400/10', border: 'border-sky-400/20' };
  return { icon: ClipboardList, iconColor: 'text-neutral-300', bg: 'bg-white/5', border: 'border-white/10' };
}

function FieldNotificationsPanel({ notifications, historyNotifications, primary, onClose, onDismiss, onDismissAll, onNavigate }: {
  notifications: FieldNotification[];
  historyNotifications: FieldNotification[];
  primary: string;
  onClose: () => void;
  onDismiss: (id: string) => void;
  onDismissAll: () => void;
  onNavigate: (view: FieldView) => void;
}) {
  const [categoryFilter, setCategoryFilter] = useState<FieldNotificationFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const filtered = categoryFilter === 'history'
    ? historyNotifications
    : categoryFilter === 'all'
      ? notifications
      : notifications.filter((item) => item.category === categoryFilter);
  const isHistoryView = categoryFilter === 'history';
  const emptyLabel = categoryFilter === 'history' ? 'Nenhuma notificação no histórico' : 'Nenhuma notificação';

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-50 flex h-[min(42rem,calc(100dvh-6rem))] w-[calc(100%-1.5rem)] max-w-[460px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#101114]/92 shadow-2xl shadow-black/30 ring-1 ring-white/5 backdrop-blur-2xl">
        <div className="shrink-0 border-b border-white/10 px-4 pb-4 pt-4">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold leading-tight text-white">Notificações</h3>
                  {notifications.length > 0 && (
                    <span className="rounded-full border border-red-500/20 bg-red-500/15 px-2 py-0.5 text-[11px] font-bold text-red-400">
                      {notifications.length}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {notifications.length > 0 && (
                <button onClick={onDismissAll} className="hidden items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium min-[380px]:flex" style={{ color: primary }}>
                  <CheckCheck className="h-3 w-3" />
                  Limpar
                </button>
              )}
              <button onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-neutral-400 transition-colors hover:bg-white/10 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {notifications.length > 0 && (
            <button onClick={onDismissAll} className="mb-3 flex items-center gap-1 rounded-full px-1 text-[11px] font-medium min-[380px]:hidden" style={{ color: primary }}>
              <CheckCheck className="h-3 w-3" />
              Limpar notificações
            </button>
          )}

          <div className="flex flex-wrap gap-2">
            {notificationCategories.map((cat) => {
              const count = cat.id === 'history'
                ? historyNotifications.length
                : cat.id === 'all'
                  ? notifications.length
                  : notifications.filter((item) => item.category === cat.id).length;
              const Icon = cat.icon;
              return (
                <button
                  key={cat.id}
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[11px] font-medium transition-colors ${
                    categoryFilter === cat.id ? 'text-black' : 'bg-white/5 text-neutral-400 hover:bg-white/10'
                  }`}
                  style={categoryFilter === cat.id ? { background: primary } : undefined}
                >
                  {Icon && <Icon className="h-3.5 w-3.5" />}
                  {cat.label}
                  {count > 0 && <span className="ml-1 opacity-70">{count}</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="booking-hide-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {filtered.length > 0 ? (
            <div className="space-y-3 p-4">
              {filtered.map((item) => {
                const style = getNotificationStyle(item);
                const Icon = style.icon;
                const isExpanded = expandedId === item.id;
                const hasExpandable = !!item.details;

                return (
                  <div key={item.id} className={`overflow-hidden rounded-2xl border ${style.bg} ${style.border}`}>
                    <div
                      className="flex cursor-pointer items-center gap-3 p-4 transition-all active:scale-[0.99]"
                      onClick={() => {
                        if (hasExpandable) setExpandedId(isExpanded ? null : item.id);
                        else if (item.view) onNavigate(item.view);
                      }}
                    >
                      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${style.bg}`}>
                        <Icon className={`h-[18px] w-[18px] ${style.iconColor}`} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold leading-5 text-white">{item.title}</p>
                        <p className="mt-0.5 text-xs leading-5 text-neutral-400">{item.description}</p>
                      </div>
                      <div className="flex shrink-0 items-center self-center">
                        {!isHistoryView && (
                          <button
                            onClick={(event) => { event.stopPropagation(); onDismiss(item.id); }}
                            className="grid h-8 w-8 place-items-center rounded-full text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
                            aria-label="Remover notificação"
                          >
                            <X className="h-[18px] w-[18px]" />
                          </button>
                        )}
                        {hasExpandable && (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setExpandedId(isExpanded ? null : item.id);
                            }}
                            className="grid h-8 w-8 place-items-center rounded-full text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
                            aria-label={isExpanded ? 'Recolher notificação' : 'Expandir notificação'}
                          >
                            {isExpanded ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}
                          </button>
                        )}
                      </div>
                    </div>

                    {item.imageUrl && (
                      <div className="px-4 pb-4">
                        <img
                          src={item.imageUrl}
                          alt=""
                          loading="lazy"
                          className="h-32 w-full rounded-xl border border-white/10 object-cover"
                        />
                      </div>
                    )}

                    {isExpanded && (
                      <div className="px-4 pb-4">
                        <p className="pl-12 text-xs leading-5 text-neutral-400">{item.details}</p>
                        {item.view && (
                          <button
                            onClick={(event) => { event.stopPropagation(); onNavigate(item.view!); }}
                            className="ml-12 mt-3 inline-flex items-center rounded-lg px-3 py-1.5 text-[11px] font-semibold"
                            style={{ background: `${primary}26`, color: primary }}
                          >
                            Abrir
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex h-full min-h-[18rem] flex-col items-center justify-center p-10 text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-white/5">
                <ClipboardList className="h-6 w-6 text-neutral-600" />
              </div>
              <p className="text-sm text-neutral-400">{emptyLabel}</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function MetricCard({ label, value, icon: Icon, primary, muted }: any) {
  return (
    <div className="technician-admin-card border border-white/10 bg-[#111111] p-4">
      <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] text-neutral-400">
        <Icon size={18} />
      </div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-1 text-lg font-black">{muted ? '••••' : value}</p>
    </div>
  );
}

function TodayView(props: any) {
  useLiveMinute();
  const {
    primary,
    events,
    allEvents = events,
    nextEvent,
    subscriptions = [],
    commissionAvailable,
    withdrawalsTotal,
    monthRevenue,
    privacy,
    commissionsEnabled = true,
    showNextAction = true,
    showDayAlerts = true,
    allowCreateAppointment = true,
    allowCreateBreak = true,
  } = props;
  const todayKey = toDateKey();
  const allTodayFreeSlots = buildFreeSlots(todayKey, props.workSchedules || [], events, props.workScheduleExceptions || [], props.member?.id);
  const analytics = useMemo(() => buildBarberTodayAnalytics(allEvents || [], subscriptions || [], todayKey), [allEvents, subscriptions, todayKey]);
  const alerts = [
    events.some((e: CalendarEvent) => e.status === 'in_service') ? 'Existe atendimento em andamento' : '',
    events.some((e: CalendarEvent) => e.type !== 'blocked' && e.status === 'confirmed') ? 'Agenda com clientes confirmados' : '',
  ].filter(Boolean);

  return (
    <main className="px-4 py-4">
      <BarberPageTitle eyebrow="Resumo" title="Hoje" subtitle={formatDateKey(todayKey)} />

      <div className="mt-4">
        <MetricStrip
          items={[
            { label: 'Agenda', value: `${events.filter((e: CalendarEvent) => e.type !== 'blocked').length}`, icon: CalendarDays },
            { label: 'Comissão', value: !commissionsEnabled ? 'Off' : privacy ? '••••' : money(commissionAvailable - withdrawalsTotal), icon: BadgeDollarSign, tone: primary },
            { label: 'Mês', value: privacy ? '••••' : money(monthRevenue), icon: Sparkles },
            { label: 'Livres', value: `${allTodayFreeSlots.length}`, icon: Clock, tone: primary },
          ]}
        />
      </div>

      <section className="mt-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-base font-black">Atalhos</h3>
          </div>
          {showNextAction && nextEvent && (
            <button
              type="button"
              onClick={() => props.onDetails?.(nextEvent)}
              className="rounded-full px-3 py-2 text-xs font-black"
              style={{ background: `${primary}22`, color: primary }}
            >
              {nextEvent.startTime}
            </button>
          )}
        </div>
        <div className="space-y-2">
          {allowCreateAppointment && (
            <ShortcutButton
              label="Novo agendamento"
              desc="Crie um agendamento rapidamente."
              icon={CalendarDays}
              onClick={props.onCreateAppointment}
              primary={primary}
            />
          )}
          {allowCreateBreak && (
            <ShortcutButton
              label="Criar folga"
              desc="Bloqueie sua agenda rapidamente."
              icon={Clock}
              onClick={props.onCreateBreak}
            />
          )}
          {!allowCreateAppointment && !allowCreateBreak && (
            <p className="rounded-3xl border border-white/10 bg-white/[0.05] p-4 text-sm text-slate-400">Ações rápidas desativadas nas configurações do app.</p>
          )}
        </div>
      </section>

      {showDayAlerts && (
      <section className="mt-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-black">Radar do dia</h3>
        </div>
        <div className="space-y-2">
          {alerts.map((alert: string) => (
            <div key={alert} className="flex items-center gap-3 rounded-3xl border border-white/10 bg-white/[0.05] p-4">
              <AlertTriangle size={18} className="text-amber-300" />
              <p className="text-sm text-slate-200">{alert}</p>
            </div>
          ))}
          {alerts.length === 0 && <p className="rounded-3xl border border-white/10 bg-white/[0.05] p-4 text-sm text-slate-400">Tudo certo para operar hoje.</p>}
        </div>
      </section>
      )}

      <BarberTodayAnalytics primary={primary} analytics={analytics} />
    </main>
  );
}

function ShortcutButton({ label, desc, icon: Icon, onClick, primary }: any) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="technician-admin-card flex w-full items-center gap-4 border border-white/10 bg-[#111111] p-4 text-left active:scale-[0.99]"
    >
      <span
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-neutral-300"
        style={primary ? { color: primary, background: `${primary}18` } : undefined}
      >
        <Icon size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-black">{label}</span>
        <span className="mt-1 block text-xs leading-5 text-slate-400">{desc}</span>
      </span>
      <ChevronRight size={18} className="text-slate-500" />
    </button>
  );
}

function buildBarberTodayAnalytics(events: CalendarEvent[], subscriptions: Subscription[], todayKey: string) {
  const monthFormatter = new Intl.DateTimeFormat('pt-BR', { month: 'short' });
  const monthStart = parseDateKey(`${todayKey.slice(0, 7)}-01`);
  const relevantEvents = events.filter((event) =>
    event.type !== 'blocked' &&
    event.status !== 'cancelled' &&
    event.status !== 'no_show'
  );
  const monthKeys = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(monthStart.getFullYear(), monthStart.getMonth() - (5 - index), 1);
    return {
      key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      label: monthFormatter.format(date).replace('.', ''),
      date,
    };
  });

  const monthly = monthKeys.map((month) => {
    const monthEvents = relevantEvents.filter((event) => toDateKey(new Date(event.year, event.month, event.date)).slice(0, 7) === month.key);
    const plan = monthEvents.filter((event) => event.clientId && getClientSubscription(subscriptions, event.clientId, new Date(event.year, event.month, event.date), event.technicianId, event.unitId)).length;
    const avulso = Math.max(0, monthEvents.length - plan);
    return {
      name: month.label.charAt(0).toUpperCase() + month.label.slice(1),
      atendimentos: monthEvents.length,
      plano: plan,
      avulso,
    };
  });

  const current = monthly[monthly.length - 1] || { atendimentos: 0, plano: 0, avulso: 0 };
  const previous = monthly[monthly.length - 2] || { atendimentos: 0, plano: 0, avulso: 0 };
  const delta = current.atendimentos - previous.atendimentos;
  const deltaPercent = previous.atendimentos > 0 ? Math.round((delta / previous.atendimentos) * 100) : current.atendimentos > 0 ? 100 : 0;
  const totalClientMix = current.plano + current.avulso;
  const planPercent = totalClientMix > 0 ? Math.round((current.plano / totalClientMix) * 100) : 0;
  const avulsoPercent = totalClientMix > 0 ? 100 - planPercent : 0;
  const leader = current.plano === current.avulso
    ? 'Equilibrado'
    : current.plano > current.avulso
      ? 'Projetos'
      : 'Sessões avulsas';

  return {
    monthly,
    current,
    previous,
    delta,
    deltaPercent,
    planPercent,
    avulsoPercent,
    leader,
  };
}

function BarberTodayAnalytics({ primary, analytics }: any) {
  const deltaPositive = analytics.delta >= 0;
  return (
    <section className="mt-5">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-base font-black">Indicadores</h3>
        <span className="text-xs font-bold text-neutral-500">Últimos 6 meses</span>
      </div>

      <div className="space-y-3">
        <BarberSurface className="p-4">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">Atendimentos</p>
              <h4 className="mt-1 text-xl font-black text-white">{analytics.current.atendimentos}</h4>
              <p className="mt-1 text-xs font-semibold text-neutral-500">
                Mês anterior: {analytics.previous.atendimentos}
              </p>
            </div>
            <span
              className="rounded-full px-2.5 py-1 text-[11px] font-black"
              style={{
                color: deltaPositive ? primary : '#ef4444',
                background: deltaPositive ? `${primary}1f` : 'rgba(239,68,68,0.14)',
              }}
            >
              {deltaPositive ? '+' : ''}{analytics.deltaPercent}%
            </span>
          </div>
          <MeasuredChartFrame height={128}>
            {({ width, height }) => (
              <AreaChart width={width} height={height} data={analytics.monthly} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="barberAttendanceArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={primary} stopOpacity={0.24} />
                    <stop offset="95%" stopColor={primary} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(255,255,255,0.08)" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#737373', fontSize: 10 }} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#737373', fontSize: 10 }} width={28} />
                <Tooltip
                  cursor={{ stroke: 'rgba(255,255,255,0.12)' }}
                  contentStyle={{ backgroundColor: '#111111', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, color: '#fff' }}
                  labelStyle={{ color: '#fff' }}
                />
                <Area type="monotone" dataKey="atendimentos" name="Atendimentos" stroke={primary} strokeWidth={2} fill="url(#barberAttendanceArea)" />
              </AreaChart>
            )}
          </MeasuredChartFrame>
        </BarberSurface>

        <BarberSurface className="p-4">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">Origem da sessão</p>
              <h4 className="mt-1 text-xl font-black text-white">{analytics.leader}</h4>
              <p className="mt-1 text-xs font-semibold text-neutral-500">Comparativo do mês atual</p>
            </div>
            <span className="rounded-full px-2.5 py-1 text-[11px] font-black" style={{ color: primary, background: `${primary}1f` }}>
              Projetos {analytics.planPercent}%
            </span>
          </div>

          <div className="overflow-hidden rounded-full bg-white/10">
            <div className="flex h-3 w-full">
              <div style={{ width: `${analytics.planPercent}%`, background: primary }} />
              <div style={{ width: `${analytics.avulsoPercent}%`, background: '#60a5fa' }} />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
              <p className="text-[10px] font-black uppercase text-neutral-500">Projetos</p>
              <p className="mt-1 text-lg font-black text-white">{analytics.current.plano}</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
              <p className="text-[10px] font-black uppercase text-neutral-500">Avulsas</p>
              <p className="mt-1 text-lg font-black text-white">{analytics.current.avulso}</p>
            </div>
          </div>
        </BarberSurface>
      </div>
    </section>
  );
}

type EventActionHandlers = {
  onStart?: (event: CalendarEvent) => void;
  onNoShow?: (event: CalendarEvent) => void;
  onDone?: (event: CalendarEvent) => void;
  onReview?: (event: CalendarEvent) => void;
  onDetails?: (event: CalendarEvent) => void;
};

function EventActions({ event, primary, onStart, onNoShow, onDone, onReview, onDetails }: { event: CalendarEvent; primary: string } & EventActionHandlers) {
  if (event.type === 'blocked' || event.status === 'cancelled' || event.status === 'no_show') return null;

  if (event.status === 'in_service') {
    return (
      <div className="mt-3">
        <button onClick={() => onDone?.(event)} className="w-full rounded-2xl bg-white/10 px-3 py-3 text-xs font-black text-white active:scale-[0.99]">Concluir</button>
      </div>
    );
  }

  if (event.status === 'completed') {
    return (
      <div className="mt-3">
        {event.rating ? (
          <button onClick={() => onDetails?.(event)} className="w-full rounded-2xl px-3 py-3 text-xs font-black text-slate-950 active:scale-[0.99]" style={{ background: primary }}>Ver detalhes</button>
        ) : (
          <button onClick={() => onReview?.(event)} className="w-full rounded-2xl px-3 py-3 text-xs font-black text-slate-950 active:scale-[0.99]" style={{ background: primary }}>Avaliar cliente</button>
        )}
      </div>
    );
  }

  return (
    <div className="mt-3 grid grid-cols-2 gap-2">
      <button onClick={() => onStart?.(event)} className="rounded-2xl px-3 py-3 text-xs font-black active:scale-[0.99]" style={{ background: `${primary}22`, color: primary }}>Iniciar</button>
      <button onClick={() => onNoShow?.(event)} className="rounded-2xl bg-white/10 px-3 py-3 text-xs font-black text-white active:scale-[0.99]">Ausente</button>
    </div>
  );
}

function EventList({ events, primary, onStart, onNoShow, onDone, onReview, onDetails }: { events: CalendarEvent[]; primary: string } & EventActionHandlers) {
  if (!events.length) {
    return <p className="rounded-3xl border border-white/10 bg-white/[0.05] p-5 text-sm text-slate-400">Nenhum item encontrado.</p>;
  }
  return (
    <div className="space-y-3">
      {events.map((event) => {
        const meta = statusMeta[event.status || 'confirmed'] || statusMeta.confirmed;
        return (
          <div key={event.id} className="rounded-3xl border border-white/10 bg-white/[0.06] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-black">{event.type === 'blocked' ? event.title : event.clientName || event.client || 'Cliente'}</p>
                <p className="mt-1 text-xs text-slate-400">{event.serviceName || (event.type === 'blocked' ? 'Bloqueio de agenda' : 'Sessão')}</p>
                {event.projectId && (
                  <span className="mt-2 inline-flex rounded-full px-2 py-1 text-[10px] font-black" style={{ background: `${primary}22`, color: primary }}>
                    Projeto vinculado
                  </span>
                )}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-black">{event.startTime} - {event.endTime}</p>
                <span className="mt-1 inline-block rounded-full px-2 py-1 text-[10px] font-bold" style={{ color: meta.color, background: meta.bg }}>{meta.label}</span>
              </div>
            </div>
            <EventActions event={event} primary={primary} onStart={onStart} onNoShow={onNoShow} onDone={onDone} onReview={onReview} onDetails={onDetails} />
          </div>
        );
      })}
    </div>
  );
}

function BarberSurface({ children, className = '' }: { children: React.ReactNode; className?: string; key?: React.Key }) {
  return <section className={`technician-admin-card border border-white/10 bg-[#111111] ${className}`}>{children}</section>;
}

function BarberPageTitle({ eyebrow, title, subtitle, action }: { eyebrow?: string; title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <p className="text-[11px] font-black uppercase text-neutral-500">{eyebrow}</p>}
        <h2 className="text-2xl font-black leading-tight text-white">{title}</h2>
        {subtitle && <p className="mt-1 truncate text-xs font-semibold text-neutral-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

function BarberMetricCard({ label, value, icon: Icon, tone = '#d4d4d4' }: { label: string; value: string; icon: React.ElementType; tone?: string }) {
  return (
    <div className="technician-admin-card border border-white/10 bg-[#111111] p-3">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="truncate text-[11px] font-bold uppercase text-neutral-500">{label}</p>
        <Icon size={15} style={{ color: tone }} />
      </div>
      <p className="text-lg font-black text-white">{value}</p>
    </div>
  );
}

function MetricStrip({ items }: { items: { label: string; value: string; icon: React.ElementType; tone?: string }[] }) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <div key={`${item.label}-${item.value}`} className="technician-admin-card min-w-0 border border-white/10 bg-[#111111] p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="truncate text-[10px] font-black uppercase text-neutral-500">{item.label}</p>
              <Icon size={13} style={{ color: item.tone || '#a3a3a3' }} />
            </div>
            <p className="min-w-0 break-words text-lg font-black leading-tight text-white">{item.value}</p>
          </div>
        );
      })}
    </div>
  );
}

function FilterChip({ label, active, onClick, primary }: { label: string; active: boolean; onClick: () => void; primary: string; key?: React.Key }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-black transition active:scale-[0.98] ${
        active ? 'border-transparent text-white' : 'border-white/10 bg-white/[0.04] text-neutral-400'
      }`}
      style={active ? { background: primary } : undefined}
    >
      {label}
    </button>
  );
}

function StatusPill({ status, type }: { status?: string; type?: CalendarEvent['type'] }) {
  const key = type === 'blocked' ? 'blocked' : status || 'confirmed';
  const meta = statusMeta[key] || statusMeta.confirmed;
  return (
    <span className="inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[10px] font-black" style={{ color: meta.color, background: meta.bg }}>
      {meta.label}
    </span>
  );
}

function AgendaEventCard({ event, primary, onStart, onNoShow, onDone, onReview, onDetails }: { event: CalendarEvent; primary: string; key?: React.Key } & EventActionHandlers) {
  return (
    <div className="technician-admin-card border border-white/10 bg-[#111111] p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="shrink-0 text-sm font-black text-white">{event.startTime}</p>
            <span className="h-px w-3 bg-white/15" />
            <p className="truncate text-xs font-bold text-neutral-500">{event.endTime}</p>
          </div>
          <p className="mt-2 truncate text-sm font-black text-white">
            {event.type === 'blocked' ? event.title || 'Bloqueio' : event.clientName || event.client || 'Cliente'}
          </p>
          <p className="mt-1 truncate text-xs font-semibold text-neutral-400">
            {event.serviceName || (event.type === 'blocked' ? event.observation || 'Agenda bloqueada' : 'Sessão não informada')}
          </p>
          {event.projectId && (
            <span className="mt-2 inline-flex rounded-full px-2 py-1 text-[10px] font-black" style={{ background: `${primary}22`, color: primary }}>
              Projeto
            </span>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <StatusPill status={event.status} type={event.type} />
          {event.finalPrice ? <span className="text-xs font-black text-neutral-300">{money(event.finalPrice)}</span> : null}
        </div>
      </div>
      <EventActions event={event} primary={primary} onStart={onStart} onNoShow={onNoShow} onDone={onDone} onReview={onReview} onDetails={onDetails} />
    </div>
  );
}

function AgendaDayGroup({ dateKey, events, primary, onStart, onNoShow, onDone, onReview, onDetails }: {
  dateKey: string;
  events: CalendarEvent[];
  primary: string;
  key?: React.Key;
} & EventActionHandlers) {
  const date = parseDateKey(dateKey);
  const revenue = events
    .filter((event) => event.type !== 'blocked' && event.status !== 'cancelled' && event.status !== 'no_show')
    .reduce((sum, event) => sum + Number(event.finalPrice || 0), 0);

  return (
    <section className="mt-4">
      <div className="mb-2 flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase text-neutral-500">
            {date.toLocaleDateString('pt-BR', { weekday: 'long' })}
          </p>
          <h3 className="text-base font-black text-white">{events.length} item{events.length === 1 ? '' : 's'}</h3>
        </div>
        <div className="text-right">
          {revenue > 0 && <p className="text-xs font-black" style={{ color: primary }}>{money(revenue)}</p>}
        </div>
      </div>
      <div className="space-y-2.5">
        {events.map((event) => (
          <AgendaEventCard key={event.id} event={event} primary={primary} onStart={onStart} onNoShow={onNoShow} onDone={onDone} onReview={onReview} onDetails={onDetails} />
        ))}
      </div>
    </section>
  );
}

function FreeSlotButton({ slot, primary, onCreateAppointment }: { slot: FreeSlot; primary: string; onCreateAppointment: (dateKey: string, time: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onCreateAppointment(slot.dateKey, slot.startTime)}
      className="flex w-full items-center justify-between gap-3 rounded-xl border border-dashed border-white/10 bg-white/[0.025] px-3.5 py-3 text-left active:scale-[0.99]"
    >
      <span>
        <span className="block text-sm font-black text-white">{slot.startTime} - {slot.endTime}</span>
        <span className="mt-0.5 block text-xs font-semibold text-neutral-500">Horário livre</span>
      </span>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ color: primary, background: `${primary}1f` }}>
        <Plus size={16} />
      </span>
    </button>
  );
}

function buildDayTimeline(events: CalendarEvent[], freeSlots: FreeSlot[]) {
  const items: AgendaTimelineItem[] = [
    ...events.map((event) => ({
      id: `event-${event.id}`,
      kind: 'event' as const,
      startTime: event.startTime,
      endTime: event.endTime,
      event,
    })),
    ...freeSlots.map((slot) => ({
      id: `free-${slot.id}`,
      kind: 'free' as const,
      startTime: slot.startTime,
      endTime: slot.endTime,
      slot,
    })),
  ];

  return items.sort((a, b) => {
    const timeOrder = a.startTime.localeCompare(b.startTime);
    if (timeOrder !== 0) return timeOrder;
    if (a.kind !== b.kind) return a.kind === 'event' ? -1 : 1;
    return a.endTime.localeCompare(b.endTime);
  });
}

function AgendaTimeline({
  items,
  primary,
  onCreateAppointment,
  onStart,
  onNoShow,
  onDone,
  onReview,
  onDetails,
}: {
  items: AgendaTimelineItem[];
  primary: string;
  onCreateAppointment: (dateKey: string, time: string) => void;
} & EventActionHandlers) {
  if (!items.length) {
    return (
      <p className="technician-admin-card border border-white/10 bg-[#111111] p-5 text-sm font-semibold text-neutral-500">
        Nenhum item encontrado para este dia.
      </p>
    );
  }

  return (
    <div className="space-y-1">
      {items.map((item, index) => {
        const isLast = index === items.length - 1;
        const isFree = item.kind === 'free';
        const event = item.kind === 'event' ? item.event : null;
        const meta = event ? (statusMeta[event.type === 'blocked' ? 'blocked' : event.status || 'confirmed'] || statusMeta.confirmed) : null;
        return (
          <div key={item.id} className="grid grid-cols-[3.25rem_1fr] gap-8">
            <div className="relative flex flex-col items-start pt-3">
              <p className="text-sm font-black text-white">{item.startTime}</p>
              <p className="mt-0.5 text-[11px] font-bold text-neutral-600">{item.endTime}</p>
              {!isLast && <span className="absolute right-[-1.08rem] top-10 h-[calc(100%-0.25rem)] w-px bg-white/10" />}
              <span
                className="absolute right-[-1.33rem] top-[1.05rem] h-2.5 w-2.5 rounded-full ring-4 ring-[#0a0a0a]"
                style={{ background: isFree ? 'rgba(255,255,255,0.28)' : meta?.color || primary }}
              />
            </div>

            {isFree ? (
              <button
                type="button"
                onClick={() => onCreateAppointment(item.slot.dateKey, item.slot.startTime)}
                className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-dashed border-white/10 bg-white/[0.025] px-3.5 py-3 text-left active:scale-[0.99]"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-black text-white">Horário livre</span>
                  <span className="mt-0.5 block text-xs font-semibold text-neutral-500">Criar agendamento neste horário</span>
                </span>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ color: primary, background: `${primary}1f` }}>
                  <Plus size={16} />
                </span>
              </button>
            ) : (
              <div className="mb-3 rounded-xl border border-white/10 bg-[#111111] p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black text-white">
                      {item.event.type === 'blocked' ? item.event.title || 'Bloqueio' : item.event.clientName || item.event.client || 'Cliente'}
                    </p>
                    <p className="mt-1 truncate text-xs font-semibold text-neutral-400">
                      {item.event.serviceName || (item.event.type === 'blocked' ? item.event.observation || 'Agenda bloqueada' : 'Sessão não informada')}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <StatusPill status={item.event.status} type={item.event.type} />
                    {item.event.finalPrice ? <span className="text-xs font-black text-neutral-300">{money(item.event.finalPrice)}</span> : null}
                  </div>
                </div>
                <EventActions event={item.event} primary={primary} onStart={onStart} onNoShow={onNoShow} onDone={onDone} onReview={onReview} onDetails={onDetails} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function AgendaFiltersSheet({
  open,
  primary,
  search,
  setSearch,
  status,
  setStatus,
  period,
  setPeriod,
  onClose,
}: {
  open: boolean;
  primary: string;
  search: string;
  setSearch: (value: string) => void;
  status: string;
  setStatus: (value: string) => void;
  period: AgendaPeriod;
  setPeriod: (value: AgendaPeriod) => void;
  onClose: () => void;
}) {
  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-end bg-black/60 px-3 pb-3 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full rounded-2xl border border-white/10 bg-[#0b0b0b] p-4 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-black uppercase text-neutral-500">Agenda</p>
            <h3 className="text-lg font-black text-white">Filtros</h3>
          </div>
          <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-neutral-300">
            <X size={17} />
          </button>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-[#171717] px-3 py-2.5">
          <Search size={17} className="text-neutral-500" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar cliente, sessão, horário..."
            className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-white outline-none placeholder:text-neutral-600"
          />
        </div>

        <section className="mt-4">
          <p className="mb-2 text-[11px] font-black uppercase text-neutral-500">Status</p>
          <div className="flex flex-wrap gap-2">
            {[
              ['all', 'Todos'],
              ['confirmed', 'Confirmado'],
              ['arrived', 'Chegou'],
              ['in_service', 'Atendimento'],
              ['completed', 'Concluído'],
              ['no_show', 'Ausente'],
              ['cancelled', 'Cancelado'],
              ['blocked', 'Bloqueio'],
            ].map(([key, label]) => (
              <FilterChip key={key} label={label} active={status === key} primary={primary} onClick={() => setStatus(key)} />
            ))}
          </div>
        </section>

        <section className="mt-4">
          <p className="mb-2 text-[11px] font-black uppercase text-neutral-500">Período</p>
          <div className="flex flex-wrap gap-2">
            {(['all', 'morning', 'afternoon', 'evening'] as AgendaPeriod[]).map((item) => (
              <FilterChip key={item} label={periodLabel(item)} active={period === item} primary={primary} onClick={() => setPeriod(item)} />
            ))}
          </div>
        </section>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-xl px-4 py-3 text-sm font-black text-white"
          style={{ background: primary }}
        >
          Aplicar
        </button>
      </div>
    </div>,
    document.body
  );
}

function AgendaView({
  events,
  memberId,
  workSchedules,
  workScheduleExceptions,
  search,
  setSearch,
  date,
  setDate,
  range,
  setRange,
  status,
  setStatus,
  period,
  setPeriod,
  primary,
  showFreeSlots,
  showStats,
  allowCreateAppointment = true,
  onCreateAppointment,
  onStart,
  onNoShow,
  onDone,
  onReview,
  onDetails,
}: {
  events: CalendarEvent[];
  memberId?: string;
  workSchedules: WorkSchedule[];
  workScheduleExceptions: WorkScheduleException[];
  search: string;
  setSearch: (value: string) => void;
  date: string;
  setDate: (value: string) => void;
  range: AgendaRange;
  setRange: (value: AgendaRange) => void;
  status: string;
  setStatus: (value: string) => void;
  period: AgendaPeriod;
  setPeriod: (value: AgendaPeriod) => void;
  primary: string;
  showFreeSlots: boolean;
  showStats: boolean;
  allowCreateAppointment?: boolean;
  onCreateAppointment: (dateKey: string, time: string) => void;
} & EventActionHandlers) {
  useLiveMinute();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const today = toDateKey();
  const tomorrow = toDateKey(new Date(new Date().setDate(new Date().getDate() + 1)));
  const { startKey, endKey } = getRangeBounds(range, date);
  const query = search.trim().toLowerCase();
  const rangeEvents = events.filter((event) => {
    const eventDate = getEventDateKey(event);
    return eventDate >= startKey && eventDate <= endKey;
  });
  const filtered = rangeEvents.filter((event) => {
    const statusKey = event.type === 'blocked' ? 'blocked' : event.status || 'confirmed';
    if (status !== 'all' && status !== statusKey) return false;
    if (period !== 'all' && getEventPeriod(event) !== period) return false;
    if (!query) return true;
    const meta = statusMeta[statusKey] || statusMeta.confirmed;
    return `${event.clientName || event.client || ''} ${event.serviceName || ''} ${event.title || ''} ${event.startTime} ${meta.label}`
      .toLowerCase()
      .includes(query);
  });
  const grouped = filtered.reduce<Record<string, CalendarEvent[]>>((acc, event) => {
    const key = getEventDateKey(event);
    acc[key] = [...(acc[key] || []), event];
    return acc;
  }, {});
  const groupKeys = Object.keys(grouped).sort();
  const estimatedRevenue = rangeEvents
    .filter((event) => event.type !== 'blocked' && event.status !== 'cancelled' && event.status !== 'no_show')
    .reduce((sum, event) => sum + Number(event.finalPrice || 0), 0);
  const stats = {
    total: rangeEvents.filter((event) => event.type !== 'blocked').length,
    confirmed: rangeEvents.filter((event) => event.type !== 'blocked' && event.status === 'confirmed').length,
    inService: rangeEvents.filter((event) => event.type !== 'blocked' && event.status === 'in_service').length,
    completed: rangeEvents.filter((event) => event.type !== 'blocked' && event.status === 'completed').length,
    noShow: rangeEvents.filter((event) => event.type !== 'blocked' && event.status === 'no_show').length,
    revenue: estimatedRevenue,
  };
  const freeSlots = showFreeSlots && range === 'day'
    ? buildFreeSlots(date, workSchedules, events, workScheduleExceptions, memberId).filter((slot) => {
        if (period === 'all') return true;
        return getEventPeriod({ startTime: slot.startTime } as CalendarEvent) === period;
      })
    : [];
  const timelineFreeSlots = allowCreateAppointment && status === 'all' && !query ? freeSlots : [];
  const dayTimeline = range === 'day'
    ? buildDayTimeline(
        filtered.sort((a, b) => a.startTime.localeCompare(b.startTime)),
        timelineFreeSlots
      )
    : [];
  const nextEvent = range === 'day'
    ? rangeEvents.find((event) => event.type !== 'blocked' && event.status !== 'completed' && event.status !== 'cancelled' && event.status !== 'no_show')
    : undefined;
  const activeFilters = (status !== 'all' ? 1 : 0) + (period !== 'all' ? 1 : 0) + (query ? 1 : 0);
  const metricItems = [
    { label: 'Total', value: String(stats.total), icon: CalendarDays },
    { label: 'Confirmados', value: String(stats.confirmed), icon: Check, tone: '#60a5fa' },
    { label: 'Atendimento', value: String(stats.inService), icon: PenTool, tone: '#8b5cf6' },
    { label: 'Concluídos', value: String(stats.completed), icon: CheckCheck, tone: '#22c55e' },
    { label: 'Ausentes', value: String(stats.noShow), icon: AlertTriangle, tone: '#f97316' },
    { label: 'Receita', value: money(stats.revenue), icon: BadgeDollarSign, tone: primary },
  ];

  return (
    <main className="px-4 py-4">
      <AgendaFiltersSheet
        open={filtersOpen}
        primary={primary}
        search={search}
        setSearch={setSearch}
        status={status}
        setStatus={setStatus}
        period={period}
        setPeriod={setPeriod}
        onClose={() => setFiltersOpen(false)}
      />
      <BarberPageTitle
        eyebrow="Operação"
        title="Agenda"
        subtitle={getRangeLabel(range, date)}
        action={
          allowCreateAppointment ? (
          <button
            type="button"
            onClick={() => onCreateAppointment(date, '09:00')}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white active:scale-95"
            style={{ background: primary }}
            aria-label="Novo agendamento"
          >
            <Plus size={18} />
          </button>
          ) : undefined
        }
      />

      <BarberSurface className="mt-4 p-2">
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <BarberDatePicker value={date} onChange={setDate} primary={primary} />
          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            className="relative flex h-[52px] w-[52px] items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-neutral-200"
            aria-label="Filtros da agenda"
          >
            <SlidersHorizontal size={18} />
            {activeFilters > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-black text-white" style={{ background: primary }}>
                {activeFilters}
              </span>
            )}
          </button>
        </div>
      </BarberSurface>

      <div className="mt-3 flex gap-2 overflow-x-auto booking-hide-scrollbar pb-1">
        <FilterChip label="Hoje" active={range === 'day' && date === today} primary={primary} onClick={() => { setDate(today); setRange('day'); }} />
        <FilterChip label="Amanhã" active={range === 'day' && date === tomorrow} primary={primary} onClick={() => { setDate(tomorrow); setRange('day'); }} />
        <FilterChip label="Semana" active={range === 'week'} primary={primary} onClick={() => setRange('week')} />
        <FilterChip label="Mês" active={range === 'month'} primary={primary} onClick={() => setRange('month')} />
      </div>

      {(activeFilters > 0 || query) && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2">
          <p className="min-w-0 truncate text-xs font-semibold text-neutral-400">
            {query ? `Busca: ${search}` : `${activeFilters} filtro${activeFilters === 1 ? '' : 's'} ativo${activeFilters === 1 ? '' : 's'}`}
          </p>
          <button
            type="button"
            onClick={() => { setSearch(''); setStatus('all'); setPeriod('all'); }}
            className="shrink-0 text-xs font-black"
            style={{ color: primary }}
          >
            Limpar
          </button>
        </div>
      )}

      {showStats && <div className="mt-4"><MetricStrip items={metricItems} /></div>}

      {range === 'day' && (
        <BarberSurface className="mt-4 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase text-neutral-500">Próximo atendimento</p>
              <h3 className="mt-1 truncate text-lg font-black text-white">
                {nextEvent ? nextEvent.clientName || nextEvent.client || 'Cliente' : 'Agenda livre'}
              </h3>
              <p className="mt-1 text-xs font-semibold text-neutral-500">
                {nextEvent ? `${nextEvent.startTime} - ${nextEvent.endTime} · ${nextEvent.serviceName || 'Sessão'}` : `${freeSlots.length} horário${freeSlots.length === 1 ? '' : 's'} livre${freeSlots.length === 1 ? '' : 's'} no período`}
              </p>
            </div>
            <div className="rounded-xl px-3 py-2 text-sm font-black" style={{ color: primary, background: `${primary}1f` }}>
              {nextEvent?.startTime || '--:--'}
            </div>
          </div>
          {nextEvent && <EventActions event={nextEvent} primary={primary} onStart={onStart} onNoShow={onNoShow} onDone={onDone} onReview={onReview} onDetails={onDetails} />}
        </BarberSurface>
      )}

      {range === 'day' ? (
        <section className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-black uppercase text-neutral-500">
                {parseDateKey(date).toLocaleDateString('pt-BR', { weekday: 'long' })}
              </p>
              <h3 className="text-base font-black text-white">Linha do dia</h3>
            </div>
            <p className="text-xs font-bold text-neutral-500">
              {filtered.length} compromisso{filtered.length === 1 ? '' : 's'}
              {timelineFreeSlots.length ? ` · ${timelineFreeSlots.length} livre${timelineFreeSlots.length === 1 ? '' : 's'}` : ''}
            </p>
          </div>
          <AgendaTimeline
            items={dayTimeline}
            primary={primary}
            onCreateAppointment={onCreateAppointment}
            onStart={onStart}
            onNoShow={onNoShow}
            onDone={onDone}
            onReview={onReview}
            onDetails={onDetails}
          />
        </section>
      ) : groupKeys.map((key) => (
        <AgendaDayGroup
          key={key}
          dateKey={key}
          events={grouped[key].sort((a, b) => a.startTime.localeCompare(b.startTime))}
          primary={primary}
          onStart={onStart}
          onNoShow={onNoShow}
          onDone={onDone}
          onReview={onReview}
          onDetails={onDetails}
        />
      ))}

      {range !== 'day' && !groupKeys.length && (
        <p className="mt-5 technician-admin-card border border-white/10 bg-[#111111] p-5 text-sm font-semibold text-neutral-500">Nenhum item encontrado para este filtro.</p>
      )}
    </main>
  );
}

function TasksView({ primary, tasks, pushSupported, pushSubscribed, pushBusy, onToggleTask, onTaskDetails, onEnablePush }: any) {
  const [scope, setScope] = useState<PersonalTask['scope']>('day');
  const [mode, setMode] = useState<'open' | 'history'>('open');
  const scopeLabels: Record<PersonalTask['scope'], string> = { day: 'Dia', week: 'Semana', month: 'Mês' };
  const modeLabel = mode === 'open' ? 'Pendentes' : 'Histórico';
  const scopeCounts = (Object.keys(scopeLabels) as PersonalTask['scope'][]).reduce((acc, item) => {
    acc[item] = (tasks as PersonalTask[]).filter((task) => task.scope === item && (mode === 'history' ? task.completed : !task.completed)).length;
    return acc;
  }, {} as Record<PersonalTask['scope'], number>);
  const scopedTasks = (tasks as PersonalTask[])
    .filter((task) => task.scope === scope)
    .filter((task) => mode === 'history' ? task.completed : !task.completed)
    .sort((a, b) => Number(a.completed) - Number(b.completed) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const pendingCount = (tasks as PersonalTask[]).filter((task) => !task.completed).length;
  const completedCount = (tasks as PersonalTask[]).filter((task) => task.completed).length;
  return (
    <main className="px-4 py-4">
      <BarberPageTitle
        eyebrow="Operação"
        title="Tarefas"
        subtitle={`${pendingCount} pendente${pendingCount === 1 ? '' : 's'}`}
      />

      {pushSupported && !pushSubscribed && (
        <BarberSurface className="mt-5 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-neutral-300">
              <Smartphone size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-black">Ativar notificações</p>
              <p className="mt-1 text-xs leading-5 text-slate-400">Receba tarefas e mudanças de agenda mesmo fora do app.</p>
            </div>
            <button onClick={onEnablePush} disabled={pushBusy} className="rounded-2xl px-3 py-2 text-xs font-black text-slate-950 disabled:opacity-50" style={{ background: primary }}>
              {pushBusy ? '...' : 'Ativar'}
            </button>
          </div>
        </BarberSurface>
      )}

      <section className="mt-5">
        <div className="grid grid-cols-2 gap-3">
          {[
            { key: 'open', label: 'Pendentes', count: pendingCount, icon: ClipboardList, desc: 'A fazer' },
            { key: 'history', label: 'Histórico', count: completedCount, icon: CheckCheck, desc: 'Concluídas' },
          ].map((item) => {
            const Icon = item.icon;
            const selected = mode === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setMode(item.key as 'open' | 'history')}
                className={`rounded-2xl border p-4 text-left transition active:scale-[0.99] ${selected ? 'bg-white/[0.08]' : 'bg-[#111111]'}`}
                style={selected ? { borderColor: primary } : { borderColor: 'rgba(255,255,255,0.10)' }}
              >
                <span className="flex items-center justify-between">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.06]" style={selected ? { color: primary } : undefined}>
                    <Icon size={18} />
                  </span>
                  <span className="text-2xl font-black text-white">{item.count}</span>
                </span>
                <span className="mt-3 block text-sm font-black text-white">{item.label}</span>
                <span className="mt-0.5 block text-[11px] font-semibold text-neutral-500">{item.desc}</span>
              </button>
            );
          })}
        </div>

        <div className="mb-3 mt-5 flex items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-black">{modeLabel}</h3>
            <p className="mt-0.5 text-xs font-semibold text-neutral-500">{scopeLabels[scope]} · {scopedTasks.length} item{scopedTasks.length === 1 ? '' : 's'}</p>
          </div>
          <div className="flex shrink-0 gap-1.5 rounded-full border border-white/10 bg-white/[0.04] p-1">
            {(Object.keys(scopeLabels) as PersonalTask['scope'][]).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setScope(item)}
              className={`min-w-10 rounded-full px-3 py-1.5 text-[11px] font-black transition ${scope === item ? 'text-slate-950' : 'text-slate-400'}`}
              style={scope === item ? { background: primary } : undefined}
            >
              {scopeLabels[item]}{scopeCounts[item] > 0 ? ` ${scopeCounts[item]}` : ''}
            </button>
          ))}
          </div>
        </div>

        <div className="space-y-3">
          {scopedTasks.map((task) => (
            <div
              key={task.id}
              className={`technician-admin-card flex w-full items-start gap-3 border p-4 text-left transition active:scale-[0.99] ${
                task.completed ? 'border-white/10 bg-[#111111] text-slate-500' : 'border-white/10 bg-[#111111] text-white'
              }`}
            >
              <button
                type="button"
                onClick={() => onToggleTask(task)}
                className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border"
                style={task.completed ? { background: primary, borderColor: primary, color: '#020617' } : { borderColor: 'rgba(255,255,255,0.18)' }}
                aria-label={task.completed ? 'Reabrir tarefa' : 'Concluir tarefa'}
              >
                {task.completed && <Check size={14} />}
              </button>
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span className={`block text-sm font-black leading-5 ${task.completed ? 'line-through' : ''}`}>{task.text}</span>
                  <span
                    className="shrink-0 rounded-full px-2 py-1 text-[10px] font-black"
                    style={task.completed ? { background: 'rgba(34,197,94,0.14)', color: '#22c55e' } : task.pendingReason ? { background: 'rgba(245,158,11,0.14)', color: '#f59e0b' } : { background: 'rgba(255,255,255,0.08)', color: '#d4d4d4' }}
                  >
                    {task.completed ? 'Concluída' : task.pendingReason ? 'Com motivo' : 'Pendente'}
                  </span>
                </span>
                <span className="mt-1 block text-xs leading-5 text-slate-500">
                  {task.completed ? `Concluída ${task.completedAt ? new Date(task.completedAt).toLocaleDateString('pt-BR') : ''}` : `Criada ${new Date(task.createdAt).toLocaleDateString('pt-BR')}`}
                </span>
                {task.pendingReason && !task.completed && (
                  <span className="mt-2 block rounded-xl border border-amber-400/15 bg-amber-400/10 px-3 py-2 text-xs leading-5 text-amber-100">
                    {task.pendingReason}
                  </span>
                )}
                {task.notes && (
                  <span className="mt-2 flex items-start gap-2 text-xs leading-5 text-slate-400">
                    <MessageCircle size={13} className="mt-1 shrink-0" /> {task.notes}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onTaskDetails(task)}
                  className="mt-3 rounded-full border border-white/10 px-3 py-2 text-xs font-black text-neutral-300 active:scale-95"
                >
                  Detalhes e histórico
                </button>
              </span>
            </div>
          ))}
          {!scopedTasks.length && (
            <p className="rounded-[1.75rem] border border-white/10 bg-white/[0.05] p-5 text-sm text-slate-400">
              {mode === 'history' ? 'Nenhuma tarefa concluída neste período.' : 'Nenhuma tarefa pendente neste período.'}
            </p>
          )}
        </div>
      </section>

    </main>
  );
}

function GoalsView({ primary, user, member, goals, events, comandas, commissions, subscriptions, privacy }: any) {
  const todayKey = toDateKey();
  const monthKey = todayKey.slice(0, 7);
  const currentMonthLabel = formatMonthKey(monthKey);
  const ids = [user?.id, member?.id, member?.teamMemberId].filter(Boolean);
  const monthEvents = (events as CalendarEvent[])
    .filter((event) => toDateKey(new Date(event.year, event.month, event.date)).slice(0, 7) === monthKey)
    .filter((event) => event.type !== 'blocked' && event.status !== 'cancelled' && event.status !== 'no_show');
  const completedEvents = monthEvents.filter((event) => event.status === 'completed');
  const monthComandas = (comandas as Comanda[]).filter((comanda) => {
    const date = comanda.closedAt || comanda.openedAt || comanda.createdAt || '';
    return date.slice(0, 7) === monthKey && comanda.status !== 'cancelled';
  });
  const monthCommissions = (commissions as Commission[]).filter((commission) => getCommissionMonthKey(commission) === monthKey);
  const monthRevenue = monthComandas.reduce((sum, comanda) => sum + Number(comanda.finalAmount || 0), 0);
  const monthCommission = monthCommissions.reduce((sum, commission) => sum + Number(commission.amount || 0), 0);
  const planClients = new Set(monthEvents
    .filter((event) => event.clientId && getClientSubscription(subscriptions || [], event.clientId, new Date(event.year, event.month, event.date), event.technicianId, event.unitId))
    .map((event) => event.clientId));
  const activeGoals = (goals as Goal[])
    .filter((goal) => {
      const assigned = goal.assignedTo || [];
      const assignedTotechnician = assigned.length === 0 || assigned.some((id) => ids.includes(id));
      const overlapsMonth = (!goal.startDate || goal.startDate.slice(0, 7) <= monthKey) && (!goal.endDate || goal.endDate.slice(0, 7) >= monthKey);
      return assignedTotechnician && overlapsMonth;
    })
    .sort((a, b) => new Date(a.endDate || '').getTime() - new Date(b.endDate || '').getTime());
  const calculatedCurrent = (goal: Goal) => {
    if (Number(goal.currentValue || 0) > 0) return Number(goal.currentValue || 0);
    if (goal.type === 'revenue') return monthRevenue;
    if (goal.type === 'clients') return completedEvents.length;
    return Number(goal.currentValue || 0);
  };
  const topGoal = activeGoals[0];
  const topGoalCurrent = topGoal ? calculatedCurrent(topGoal) : 0;
  const topGoalProgress = topGoal ? getProgressPercent(topGoalCurrent, topGoal.targetValue) : 0;

  return (
    <main className="px-4 py-4">
      <BarberPageTitle eyebrow="Desempenho" title="Metas" subtitle={currentMonthLabel} />

      <div className="mt-4">
        <MetricStrip
          items={[
            { label: 'Atendimentos', value: `${completedEvents.length}/${monthEvents.length}`, icon: PenTool, tone: primary },
            { label: 'Comissão', value: privacy ? '••••' : money(monthCommission), icon: BadgeDollarSign, tone: primary },
            { label: 'Receita', value: privacy ? '••••' : money(monthRevenue), icon: TrendingUp },
            { label: 'Clientes projeto', value: `${planClients.size}`, icon: Trophy },
          ]}
        />
      </div>

      <BarberSurface className="mt-5 overflow-hidden p-0">
        <div className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-black uppercase text-neutral-500">Meta principal</p>
              <h3 className="mt-1 text-xl font-black text-white">{topGoal?.title || 'Sem meta cadastrada'}</h3>
              <p className="mt-1 text-xs font-semibold leading-5 text-neutral-500">
                {topGoal ? `${formatGoalValue(topGoalCurrent, topGoal.type)} de ${formatGoalValue(topGoal.targetValue, topGoal.type)}` : 'Cadastre metas no painel admin para acompanhar o progresso aqui.'}
              </p>
            </div>
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/[0.06]" style={{ color: primary }}>
              <Target size={22} />
            </div>
          </div>
          <div className="mt-5">
            <GoalProgressBar progress={topGoalProgress} primary={primary} />
            <div className="mt-2 flex items-center justify-between text-xs font-bold text-neutral-500">
              <span>{topGoal ? `${Math.round(topGoalProgress)}% concluído` : 'Aguardando meta'}</span>
              {topGoal?.endDate && <span>Até {formatDateKey(topGoal.endDate)}</span>}
            </div>
          </div>
        </div>
      </BarberSurface>

      <section className="mt-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-black text-white">Metas cadastradas</h3>
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-black text-neutral-400">
            {activeGoals.length}
          </span>
        </div>
        <div className="space-y-3">
          {activeGoals.map((goal) => {
            const current = calculatedCurrent(goal);
            const progress = getProgressPercent(current, goal.targetValue);
            return (
              <GoalCard
                key={goal.id}
                goal={goal}
                current={current}
                progress={progress}
                primary={primary}
              />
            );
          })}
          {!activeGoals.length && (
            <BarberSurface className="p-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-neutral-400">
                  <Trophy size={18} />
                </div>
                <div>
                  <p className="text-sm font-black text-white">Nenhuma meta ativa</p>
                  <p className="mt-1 text-xs font-semibold leading-5 text-neutral-500">Quando o admin atribuir uma meta ao tatuador, ela aparece aqui com progresso e prazo.</p>
                </div>
              </div>
            </BarberSurface>
          )}
        </div>
      </section>

      <section className="mt-5">
        <h3 className="mb-3 text-base font-black text-white">Ritmo do mês</h3>
        <div className="space-y-3">
          <GoalInsight label="Agenda concluída" value={completedEvents.length} target={Math.max(monthEvents.length, 1)} suffix={`${monthEvents.length} agendado${monthEvents.length === 1 ? '' : 's'}`} primary={primary} />
          <GoalInsight label="Clientes projeto" value={planClients.size} target={Math.max(monthEvents.length, 1)} suffix="participação nos atendimentos" primary={primary} />
          <GoalInsight label="Comissão gerada" value={monthCommission} target={Math.max(monthCommission, monthRevenue * 0.25, 1)} suffix={privacy ? '••••' : money(monthCommission)} primary={primary} moneyValue privacy={privacy} />
        </div>
      </section>
    </main>
  );
}

function getProgressPercent(current: number, target: number) {
  if (!target || target <= 0) return 0;
  return Math.max(0, Math.min(100, (Number(current || 0) / Number(target)) * 100));
}

function formatGoalValue(value: number, type: Goal['type']) {
  if (type === 'revenue' || type === 'mrr') return money(value);
  return `${Math.round(value || 0)}`;
}

function GoalProgressBar({ progress, primary }: { progress: number; primary: string }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-white/[0.07]">
      <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(4, progress)}%`, background: primary }} />
    </div>
  );
}

function GoalCard({ goal, current, progress, primary }: { goal: Goal; current: number; progress: number; primary: string; key?: React.Key }) {
  const typeLabel: Record<Goal['type'], string> = {
    revenue: 'Receita',
    mrr: 'Recorrência',
    contracts: 'Contratos',
    clients: 'Clientes',
  };
  return (
    <BarberSurface className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-black uppercase text-neutral-500">{typeLabel[goal.type] || 'Meta'}</p>
          <h4 className="mt-1 truncate text-sm font-black text-white">{goal.title}</h4>
          <p className="mt-1 text-xs font-semibold text-neutral-500">
            {formatGoalValue(current, goal.type)} / {formatGoalValue(goal.targetValue, goal.type)}
          </p>
        </div>
        <span className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-black" style={{ color: primary, background: `${primary}1f` }}>
          {Math.round(progress)}%
        </span>
      </div>
      <div className="mt-4">
        <GoalProgressBar progress={progress} primary={primary} />
      </div>
      <div className="mt-3 flex items-center justify-between text-[11px] font-semibold text-neutral-500">
        <span className="capitalize">{goal.period === 'monthly' ? 'Mensal' : goal.period === 'quarterly' ? 'Trimestral' : 'Anual'}</span>
        <span>{goal.endDate ? `Até ${formatDateKey(goal.endDate)}` : 'Sem prazo'}</span>
      </div>
    </BarberSurface>
  );
}

function GoalInsight({ label, value, target, suffix, primary, moneyValue, privacy }: any) {
  const progress = getProgressPercent(value, target);
  return (
    <BarberSurface className="p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-black text-white">{label}</p>
          <p className="mt-1 text-xs font-semibold text-neutral-500">{suffix}</p>
        </div>
        <p className="shrink-0 text-sm font-black" style={{ color: primary }}>
          {moneyValue ? (privacy ? '••••' : money(value)) : `${Math.round(progress)}%`}
        </p>
      </div>
      <div className="mt-4">
        <GoalProgressBar progress={progress} primary={primary} />
      </div>
    </BarberSurface>
  );
}

function CashView({ primary, available, session, movements, total, privacy, onOpen, onMovement, onClose }: any) {
  return (
    <main className="px-4 py-4">
      <BarberPageTitle eyebrow="Financeiro" title="Caixa" subtitle={session ? 'Sessão aberta' : 'Fechado'} />
      {!available && (
        <div className="mt-4 rounded-3xl border border-amber-400/20 bg-amber-400/10 p-4 text-sm text-amber-100">
          A estrutura de caixa real ainda não foi migrada. A interface já está pronta para usar após aplicar o SQL.
        </div>
      )}
      <BarberSurface className="mt-5 p-5">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{session ? 'Caixa aberto' : 'Caixa fechado'}</p>
        <p className="mt-2 text-3xl font-black">{privacy ? '••••' : session ? money(total) : money(0)}</p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          {!session ? (
            <button onClick={onOpen} disabled={!available} className="col-span-2 rounded-2xl px-4 py-3 text-sm font-black text-slate-950 disabled:opacity-50" style={{ background: primary }}>Abrir caixa</button>
          ) : (
            <>
              <button onClick={onMovement} className="rounded-2xl px-4 py-3 text-sm font-black text-slate-950" style={{ background: primary }}>Lançamento</button>
              <button onClick={onClose} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-black text-white">Fechar</button>
            </>
          )}
        </div>
      </BarberSurface>
      <section className="mt-5">
        <h3 className="mb-3 text-base font-black">Movimentos</h3>
        <div className="space-y-2">
          {movements.map((movement: CashMovement) => (
            <div key={movement.id} className="technician-admin-card flex items-center justify-between border border-white/10 bg-[#111111] p-4">
              <div>
                <p className="text-sm font-bold">{movement.description}</p>
                <p className="mt-1 text-xs text-slate-400">{new Date(movement.createdAt).toLocaleString('pt-BR')}</p>
              </div>
              <p className="text-sm font-black">{privacy ? '••••' : money(movement.amount)}</p>
            </div>
          ))}
          {!movements.length && <p className="technician-admin-card border border-white/10 bg-[#111111] p-4 text-sm text-slate-400">Sem movimentos.</p>}
        </div>
      </section>
    </main>
  );
}

function QuotesView({ primary, quotes, onAnswered, showToast }: { primary: string; quotes: TattooQuoteRequest[]; onAnswered: (quote: TattooQuoteRequest) => void; showToast: (message: string, type?: 'success' | 'error') => void }) {
  const [filter, setFilter] = useState<'pending' | 'quoted' | 'accepted'>('pending');
  const [selected, setSelected] = useState<TattooQuoteRequest | null>(null);
  const [message, setMessage] = useState('');
  const [quoteItems, setQuoteItems] = useState<any[]>([]);
  const [proposalAdjustOpen, setProposalAdjustOpen] = useState(false);
  const [proposedDate, setProposedDate] = useState('');
  const [proposedTime, setProposedTime] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = quotes.filter((quote) => {
    if (filter === 'accepted') return quote.status === 'accepted';
    return quote.status === filter;
  });

  const quoteTotals = useMemo(() => {
    return quoteItems.reduce((acc, item) => {
      const priceValue = Number(String(item.quotedPrice || '').replace(',', '.'));
      const durationValue = getQuoteItemDuration(item);
      return {
        price: acc.price + (Number.isFinite(priceValue) ? priceValue : 0),
        duration: acc.duration + durationValue,
      };
    }, { price: 0, duration: 0 });
  }, [quoteItems]);

  const canSubmitQuote = useMemo(() => {
    if (!quoteItems.length) return false;
    if (proposalAdjustOpen && (!proposedDate || !proposedTime)) return false;
    return quoteItems.every((item) => {
      const priceValue = Number(String(item.quotedPrice || '').replace(',', '.'));
      return Number.isFinite(priceValue) && priceValue > 0 && getQuoteItemDuration(item) > 0;
    });
  }, [proposalAdjustOpen, proposedDate, proposedTime, quoteItems]);

  const openQuote = (quote: TattooQuoteRequest) => {
    const itemDefaults = (quote.quotedServiceDetails?.length
      ? quote.quotedServiceDetails
      : quote.serviceDetails?.length
        ? quote.serviceDetails
        : [{ serviceId: quote.serviceId, serviceName: quote.serviceName, adminDuration: quote.requestedDuration }])
      .map((item: any) => ({
        serviceId: item.serviceId || quote.serviceId,
        serviceName: item.serviceName || quote.serviceName || 'Tattoo',
        adminPrice: Number(item.adminPrice) || 0,
        adminDuration: Number(item.adminDuration || item.duration) || Math.max(Number(quote.requestedDuration) || 30, 30),
        bookingMode: item.bookingMode || 'quote',
        priceVaries: item.priceVaries === true,
        quotedPrice: item.quotedPrice != null ? sanitizeQuotePriceInput(String(item.quotedPrice)) : (item.adminPrice ? sanitizeQuotePriceInput(String(item.adminPrice)) : ''),
        ...splitQuoteDuration(item.quotedDuration != null ? item.quotedDuration : (item.adminDuration || item.duration || quote.requestedDuration)),
        artistNote: item.artistNote || '',
      }));
    setSelected(quote);
    setQuoteItems(itemDefaults);
    setMessage(quote.artistMessage || '');
    setProposedDate(quote.quotedDate || quote.preferredDate || '');
    setProposedTime(quote.quotedTime || quote.preferredTime || '');
    setProposalAdjustOpen(!!((quote.quotedDate && quote.quotedDate !== quote.preferredDate) || (quote.quotedTime && quote.quotedTime !== quote.preferredTime)));
  };

  const updateQuoteItem = (index: number, patch: Record<string, string>) => {
    setQuoteItems((current) => {
      return current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item);
    });
  };

  const colorLabel = (mode?: TattooColorMode | null) => {
    if (mode === 'color') return 'Colorida';
    if (mode === 'black_gray') return 'Preto e cinza';
    if (mode === 'not_sure') return 'Ainda não sei';
    return 'Não informado';
  };

  const statusLabel = (status: string) => {
    if (status === 'pending') return 'Pendente';
    if (status === 'quoted') return 'Respondido';
    if (status === 'accepted') return 'Aceito';
    if (status === 'declined') return 'Recusado';
    return status;
  };

  const submitQuote = async () => {
    if (!selected) return;
    const quotedServiceDetails = quoteItems.map((item) => ({
      serviceId: item.serviceId,
      serviceName: item.serviceName,
      adminPrice: Number(item.adminPrice) || 0,
      adminDuration: Number(item.adminDuration) || undefined,
      bookingMode: item.bookingMode || 'quote',
      priceVaries: item.priceVaries === true,
      quotedPrice: Number(String(item.quotedPrice).replace(',', '.')),
      quotedDuration: getQuoteItemDuration(item),
      artistNote: String(item.artistNote || '').trim() || undefined,
    }));
    const numericPrice = quotedServiceDetails.reduce((sum, item) => sum + (Number(item.quotedPrice) || 0), 0);
    const numericDuration = quotedServiceDetails.reduce((sum, item) => sum + (Number(item.quotedDuration) || 0), 0);
    if (!canSubmitQuote || !Number.isFinite(numericPrice) || numericPrice <= 0 || !Number.isFinite(numericDuration) || numericDuration <= 0) {
      showToast('Informe valor e duração válidos.', 'error');
      return;
    }
    if (quotedServiceDetails.some((item) => !Number.isFinite(item.quotedPrice) || item.quotedPrice <= 0 || !Number.isFinite(item.quotedDuration) || item.quotedDuration <= 0)) {
      showToast('Preencha valor e duração de cada serviço.', 'error');
      return;
    }
    setSaving(true);
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    try {
      const { data, error } = await supabase
        .from('tattoo_quote_requests')
        .update({
          status: 'quoted',
          quotedPrice: numericPrice,
          quotedDuration: numericDuration,
          quotedServiceDetails,
          quotedDate: proposalAdjustOpen ? proposedDate : null,
          quotedTime: proposalAdjustOpen ? proposedTime : null,
          artistMessage: message.trim() || null,
          quotedAt: now,
          expiresAt,
          updatedAt: now,
        })
        .eq('id', selected.id)
        .select('*')
        .single();
      if (error) throw error;
      const mapped = mapTattooQuoteRequest(data);
      await supabase.from('client_notifications').insert({
        recipientId: selected.clientId,
        type: 'quote_answer',
        title: 'Seu orçamento chegou',
        body: `O artista respondeu sua solicitação de ${selected.serviceName || 'tattoo'}.`,
        read: false,
        targetUrl: '/#/site?view=historico',
        sourceTable: 'tattoo_quote_requests',
        sourceId: selected.id,
        createdAt: now,
      });
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const accessToken = sessionData?.session?.access_token;
        if (accessToken) {
          await fetch(apiUrl('/api/push?action=send'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({
              clientId: selected.clientId,
              recipientType: 'client',
              recipientId: selected.clientId,
              title: 'Seu orçamento chegou',
              body: `O artista respondeu sua solicitação de ${selected.serviceName || 'tattoo'}.`,
              tag: `quote-${selected.id}`,
              url: '/#/site?view=historico',
              notificationType: 'quote_answer',
              sourceTable: 'tattoo_quote_requests',
              sourceId: selected.id,
              persistInbox: false,
            }),
          });
        }
      } catch (pushError) {
        console.warn('[Quotes] push response skipped:', pushError);
      }
      onAnswered(mapped);
      setSelected(null);
      setFilter('quoted');
      showToast('Orçamento enviado ao cliente.');
    } catch (error: any) {
      console.error('[Quotes] response failed:', error);
      showToast(error?.message || 'Não foi possível responder o orçamento.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full px-4 pb-28 pt-4 text-white">
      <div className="mb-5">
        <p className="text-xs uppercase tracking-[0.18em] text-neutral-500">Solicitações</p>
        <h1 className="text-2xl font-bold">Orçamentos</h1>
      </div>
      <div className="mb-5 grid grid-cols-3 gap-2">
        {[
          { key: 'pending', label: 'Pendentes' },
          { key: 'quoted', label: 'Respondidos' },
          { key: 'accepted', label: 'Aceitos' },
        ].map((item) => (
          <button key={item.key} onClick={() => setFilter(item.key as any)}
            className="rounded-xl border px-3 py-2 text-xs font-bold"
            style={{
              backgroundColor: filter === item.key ? primary : 'rgba(255,255,255,0.05)',
              color: filter === item.key ? '#050505' : '#d4d4d4',
              borderColor: filter === item.key ? primary : 'rgba(255,255,255,0.08)',
            }}>
            {item.label}
          </button>
        ))}
      </div>
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-8 text-center">
          <MessageCircle className="mx-auto mb-3 h-10 w-10 text-neutral-600" />
          <p className="text-sm text-neutral-400">Nenhum orçamento nesta categoria.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((quote) => (
            <button key={quote.id} onClick={() => openQuote(quote)} className="w-full rounded-2xl border border-white/10 bg-white/[0.055] p-4 text-left">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold text-white">{quote.clientName || 'Cliente'}</h2>
                  <p className="mt-1 text-sm text-neutral-400">{quote.serviceName || 'Tattoo'}</p>
                </div>
                <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ backgroundColor: `${primary}20`, color: primary }}>{statusLabel(quote.status)}</span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div><p className="text-neutral-500">Parte</p><p className="truncate text-neutral-100">{quote.bodyPlacement || 'Não informado'}</p></div>
                <div><p className="text-neutral-500">Preferência</p><p className="truncate text-neutral-100">{quote.preferredDate || 'A combinar'} {quote.preferredTime || ''}</p></div>
              </div>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-[80] flex items-end bg-black/70 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full overflow-hidden rounded-t-3xl border border-white/10 bg-[#111] shadow-2xl">
            <div className="booking-modal-sheet flex max-h-[92vh] flex-col overflow-hidden">
              <div className="shrink-0 px-5 pb-4 pt-5">
                <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-[0.18em] text-neutral-500">Orçamento</p>
                  <h2 className="booking-modal-title mb-0 truncate text-left" style={{ color: primary }}>{selected.clientName || 'Cliente'}</h2>
                </div>
                <button onClick={() => setSelected(null)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/5 text-neutral-300 transition-colors hover:bg-white/10" aria-label="Fechar orçamento">
                  <X className="h-5 w-5" />
                </button>
                </div>
              </div>
              <ScrollFadeList className="min-h-0 flex-1 space-y-4 overflow-y-auto booking-scrollbar px-5 pb-4 text-sm">
                <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <div><p className="text-neutral-500">Projeto</p><p className="font-semibold text-white">{selected.serviceName}</p></div>
                  <div><p className="text-neutral-500">Preferência</p><p className="font-semibold text-white">{selected.preferredDate || 'A combinar'} {selected.preferredTime || ''}</p></div>
                  <div><p className="text-neutral-500">Parte do corpo</p><p className="font-semibold text-white">{selected.bodyPlacement || 'Não informado'}</p></div>
                  <div><p className="text-neutral-500">Tamanho</p><p className="font-semibold text-white">{selected.sizeCm ? `${selected.sizeCm} cm` : 'Não informado'}</p></div>
                  <div><p className="text-neutral-500">Cor</p><p className="font-semibold text-white">{colorLabel(selected.colorMode)}</p></div>
                  <div><p className="text-neutral-500">Telefone</p><p className="font-semibold text-white">{selected.clientPhone || 'Não informado'}</p></div>
                </div>
                {selected.description && <div><p className="mb-2 text-neutral-500">Descrição</p><p className="rounded-xl bg-white/5 p-3 text-neutral-100">{selected.description}</p></div>}
                {selected.notes && <div><p className="mb-2 text-neutral-500">Observações</p><p className="rounded-xl bg-white/5 p-3 text-neutral-100">{selected.notes}</p></div>}
                <QuoteReferenceGrid quote={selected} />
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <p className="mb-3 text-xs font-bold uppercase tracking-[0.16em] text-neutral-500">Resposta ao cliente</p>
                <div className="space-y-3">
                  {quoteItems.map((item, index) => (
                    <div key={`${item.serviceId}-${index}`} className="rounded-xl border border-white/10 bg-black/20 p-3">
                      <p className="mb-2 text-sm font-bold text-white">{item.serviceName}</p>
                      <div className="grid grid-cols-2 gap-3">
                        <input value={item.quotedPrice || ''} onChange={(e) => updateQuoteItem(index, { quotedPrice: sanitizeQuotePriceInput(e.target.value) })} inputMode="decimal" placeholder="Valor"
                          className="rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-white outline-none transition-colors placeholder:text-neutral-500 focus:border-white/25" />
                        <div className="grid grid-cols-2 gap-2">
                          <input value={item.durationHours || ''} onChange={(e) => updateQuoteItem(index, { durationHours: sanitizeQuoteIntegerInput(e.target.value) })} inputMode="numeric" placeholder="Horas"
                            className="rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-white outline-none transition-colors placeholder:text-neutral-500 focus:border-white/25" />
                          <input value={item.durationMinutes || ''} onChange={(e) => updateQuoteItem(index, { durationMinutes: sanitizeQuoteIntegerInput(e.target.value, 59) })} inputMode="numeric" placeholder="Min"
                            className="rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-white outline-none transition-colors placeholder:text-neutral-500 focus:border-white/25" />
                        </div>
                      </div>
                      <input value={item.artistNote || ''} onChange={(e) => updateQuoteItem(index, { artistNote: e.target.value })} placeholder="Observação deste item"
                        className="mt-2 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-white outline-none transition-colors placeholder:text-neutral-500 focus:border-white/25" />
                    </div>
                  ))}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 text-xs text-neutral-400">
                  <div className="rounded-xl bg-white/5 p-3">Total: <strong className="text-white">{money(quoteTotals.price)}</strong></div>
                  <div className="rounded-xl bg-white/5 p-3">Duração: <strong className="text-white">{formatQuoteDuration(quoteTotals.duration)}</strong></div>
                </div>
                <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
                  <button
                    type="button"
                    onClick={() => setProposalAdjustOpen((open) => !open)}
                    className="flex w-full items-center justify-between gap-3 text-left text-sm font-bold text-white"
                  >
                    <span>Propor outro horário</span>
                    <CalendarDays className="h-4 w-4" style={{ color: proposalAdjustOpen ? primary : '#737373' }} />
                  </button>
                  {proposalAdjustOpen && (
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <input type="date" min={toDateKey()} value={proposedDate} onChange={(e) => setProposedDate(e.target.value)}
                        className="rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-white outline-none focus:border-white/25" />
                      <input type="time" value={proposedTime} onChange={(e) => setProposedTime(e.target.value)}
                        className="rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-white outline-none focus:border-white/25" />
                    </div>
                  )}
                </div>
                <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} placeholder="Mensagem para o cliente"
                  className="mt-3 w-full resize-none rounded-xl border border-white/10 bg-black/20 px-3 py-3 text-white outline-none transition-colors placeholder:text-neutral-500 focus:border-white/25" />
              </div>
              </ScrollFadeList>
              <div className="shrink-0 border-t border-white/10 px-5 pb-5 pt-4">
                <button onClick={submitQuote} disabled={saving || !canSubmitQuote} className="w-full rounded-xl py-3 font-bold transition disabled:cursor-not-allowed disabled:opacity-45" style={{ backgroundColor: primary, color: '#050505' }}>
                  {saving ? 'Enviando...' : 'Enviar orçamento'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function QuoteReferenceGrid({ quote }: { quote: TattooQuoteRequest }) {
  const [urls, setUrls] = useState<string[]>(quote.referenceImageUrls || []);

  useEffect(() => {
    let alive = true;
    const legacyUrls = quote.referenceImageUrls || [];
    const paths = quote.referenceImagePaths || [];
    if (!paths.length) {
      setUrls(legacyUrls);
      return;
    }
    supabase.storage
      .from('quote-reference-assets')
      .createSignedUrls(paths, 60 * 60)
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) {
          console.warn('[Quotes] signed references unavailable:', error.message);
          setUrls(legacyUrls);
          return;
        }
        setUrls([...(data || []).map((item: any) => item.signedUrl).filter(Boolean), ...legacyUrls]);
      });
    return () => { alive = false; };
  }, [quote.id, quote.referenceImagePaths, quote.referenceImageUrls]);

  if (!urls.length) return null;

  return (
    <div>
      <p className="mb-2 text-neutral-500">Referências</p>
      <div className="grid grid-cols-3 gap-2">
        {urls.map((url) => (
          <a key={url} href={url} target="_blank" rel="noopener noreferrer">
            <img src={url} alt="Referência" className="aspect-square w-full rounded-xl object-cover bg-black/30" />
          </a>
        ))}
      </div>
    </div>
  );
}

function ProfileView({
  primary,
  user,
  member,
  services,
  workSchedules,
  commissions,
  withdrawals,
  privacy,
  commissionsEnabled = true,
  showCommissionDetails = true,
  allowAdvanceRequest = false,
  profileScreenRequest,
  onRequestAdvance,
  onSaveProfile,
  onSaveSchedule,
  onLogout,
}: any) {
  const [screen, setScreen] = useState<ProfileScreen>(profileScreenRequest?.screen || 'main');
  const available = commissions.filter((c: Commission) => c.status === 'pending').reduce((sum: number, c: Commission) => sum + c.amount, 0);
  const advances = withdrawals.filter((w: Withdrawal) => w.status !== 'compensated').reduce((sum: number, w: Withdrawal) => sum + w.amount, 0);
  const monthCommissions = (commissions as Commission[]).filter(isCurrentMonthCommission);
  const singleClientMonthValue = monthCommissions
    .filter(isSingleClientCommission)
    .reduce((sum, commission) => sum + Number(commission.amount || 0), 0);
  const planClientMonthValue = monthCommissions
    .filter(isPlanClientCommission)
    .reduce((sum, commission) => sum + Number(commission.amount || 0), 0);

  useEffect(() => {
    if (profileScreenRequest?.screen) {
      setScreen(profileScreenRequest.screen);
    }
  }, [profileScreenRequest?.tick, profileScreenRequest?.screen]);

  if (screen === 'commissions') {
    if (!commissionsEnabled) {
      return (
        <main className="px-4 py-4">
          <BarberPageTitle eyebrow="Financeiro" title="Comissões desativadas" action={
            <button onClick={() => setScreen('main')} className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-neutral-200 active:scale-95" aria-label="Voltar para perfil">
              <ChevronLeft size={20} />
            </button>
          } />
          <p className="mt-4 rounded-3xl border border-white/10 bg-white/[0.05] p-5 text-sm text-neutral-400">A área de comissões foi desativada nas configurações do app.</p>
        </main>
      );
    }
    return (
      <CommissionReportView
        primary={primary}
        member={member}
        commissions={commissions}
        withdrawals={withdrawals}
        privacy={privacy}
        showDetails={showCommissionDetails}
        allowAdvanceRequest={allowAdvanceRequest}
        onRequestAdvance={onRequestAdvance}
        onBack={() => setScreen('main')}
      />
    );
  }

  if (screen === 'professional') {
    return (
      <ProfessionalProfileView
        primary={primary}
        user={user}
        member={member}
        onBack={() => setScreen('main')}
        onEdit={() => setScreen('main')}
        onSchedule={() => setScreen('schedule')}
        onSaveProfile={onSaveProfile}
      />
    );
  }

  if (screen === 'schedule') {
    return (
      <ProfessionalScheduleView
        primary={primary}
        workSchedules={workSchedules || []}
        onBack={() => setScreen('professional')}
        onSave={onSaveSchedule}
      />
    );
  }

  if (screen === 'payments') {
    return (
      <PaymentHistoryView
        primary={primary}
        commissions={commissions}
        withdrawals={withdrawals}
        privacy={privacy}
        onBack={() => setScreen('main')}
      />
    );
  }

  return (
    <main className="px-4 py-4">
      <BarberPageTitle eyebrow="Conta" title="Perfil" />
      {commissionsEnabled && (
      <section className="mt-5">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-white">Comissões do mês</h3>
            <p className="mt-0.5 text-xs font-semibold text-neutral-500">Valores acumulados em {formatMonthKey(toDateKey().slice(0, 7))}</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <MetricCard label="Sessões avulsas" value={money(singleClientMonthValue)} icon={User} primary={primary} muted={privacy} />
          <MetricCard label="Projetos" value={money(planClientMonthValue)} icon={BadgeDollarSign} primary={primary} muted={privacy} />
        </div>
        <button
          type="button"
          onClick={() => setScreen('payments')}
          className="mt-4 flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-left active:scale-[0.99]"
        >
          <span>
            <span className="block text-sm font-black text-white">Histórico de pagamentos</span>
            <span className="mt-0.5 block text-xs font-semibold text-neutral-500">Comissões, deduções e líquido</span>
          </span>
          <ChevronRight size={18} className="text-neutral-500" />
        </button>
        <button
          type="button"
          onClick={() => setScreen('commissions')}
          disabled={!showCommissionDetails}
          className="mt-4 flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-left active:scale-[0.99]"
        >
          <span>
            <span className="block text-sm font-black text-white">Relatório de comissões</span>
            <span className="mt-0.5 block text-xs font-semibold text-neutral-500">{showCommissionDetails ? 'Resumo, adiantamentos e detalhes' : 'Detalhes ocultos nas configurações'}</span>
          </span>
          <ChevronRight size={18} className="text-neutral-500" />
        </button>
      </section>
      )}
      <BarberSurface className="mt-5 p-5">
        <h3 className="font-black">Sessões ativas</h3>
        <div className="mt-3 space-y-2">
          {services.slice(0, 8).map((service: Service) => (
            <div key={service.id} className="flex items-center justify-between border-b border-white/10 py-3 last:border-0">
              <span className="text-sm">{service.name}</span>
              {showCommissionDetails && (
                <span className="text-sm font-bold" style={{ color: primary }}>
                  {calculateStudioCommission({ baseAmount: service.price, sourceType: 'single_service', bookingChannel: 'walk_in', member, employeeId: member?.id }).ratePercent}%
                </span>
              )}
            </div>
          ))}
        </div>
      </BarberSurface>
      <button onClick={onLogout} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm font-black">
        <LogOut size={18} /> Sair
      </button>
    </main>
  );
}

function ProfessionalProfileView({ primary, user, member, onBack, onSchedule, onSaveProfile }: any) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(member?.name || user.name || '');
  const [email, setEmail] = useState(user.email || member?.email || '');
  const [avatar, setAvatar] = useState(member?.avatar || user.avatar || '');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const save = async () => {
    setSaving(true);
    try {
      await onSaveProfile({ name, email, password, avatar });
      setPassword('');
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async (file?: File | null) => {
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadStoreAsset(file, `technician-profiles/${user.id}`);
      setAvatar(url);
      await onSaveProfile({ name, email, password: '', avatar: url });
    } finally {
      setUploading(false);
    }
  };

  const displayName = member?.name || user.name || 'Profissional';
  const firstName = displayName.split(' ').filter(Boolean)[0] || 'Profissional';
  const emailValue = user.email || member?.email || email;

  return (
    <main className="px-4 py-4">
      <BarberPageTitle
        eyebrow="Perfil"
        title="Profissional"
        subtitle={firstName}
        action={
          <button onClick={onBack} className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-neutral-200 active:scale-95" aria-label="Voltar">
            <ChevronLeft size={20} />
          </button>
        }
      />

      <section className="mt-5">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full border-2 bg-[#111111] shadow-sm active:scale-95"
            style={{ borderColor: primary }}
            aria-label="Editar foto de perfil"
          >
            {avatar ? (
              <img src={avatar} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-white/10"><User /></div>
            )}
            <span className="absolute inset-x-0 bottom-0 bg-black/70 py-1 text-[10px] font-black text-white">
              {uploading ? '...' : 'Editar'}
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => uploadAvatar(event.target.files?.[0])}
          />
          <div className="min-w-0">
            <p className="truncate text-2xl font-black text-white">{displayName}</p>
            <p className="mt-1 truncate text-sm font-semibold text-neutral-500">Conta profissional</p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={editing ? save : () => setEditing(true)}
            disabled={saving}
            className="flex min-h-[4.75rem] flex-col items-start justify-between rounded-xl border border-white/10 bg-[#111111] p-4 text-left active:scale-[0.99] disabled:opacity-60"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ background: `${primary}22`, color: primary }}>
              {editing ? <Check size={18} /> : <User size={18} />}
            </span>
            <span className="mt-3 text-sm font-black text-white">{saving ? 'Salvando...' : editing ? 'Salvar dados' : 'Editar dados'}</span>
          </button>
          <button
            type="button"
            onClick={onSchedule}
            className="flex min-h-[4.75rem] flex-col items-start justify-between rounded-xl border border-white/10 bg-[#111111] p-4 text-left active:scale-[0.99]"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] text-neutral-300">
              <Clock size={18} />
            </span>
            <span className="mt-3 flex w-full items-center justify-between gap-2 text-sm font-black text-white">
              Expediente
              <ChevronRight size={17} className="text-neutral-500" />
            </span>
          </button>
        </div>
      </section>

      <BarberSurface className="mt-5 p-4">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-black uppercase text-neutral-500">Dados</p>
            <h3 className="text-base font-black text-white">Informações da conta</h3>
          </div>
          {editing && (
            <button
              type="button"
              onClick={() => { setEditing(false); setPassword(''); }}
              className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-black text-neutral-300"
            >
              Cancelar
            </button>
          )}
        </div>

        <div className="space-y-2.5">
          <div className="rounded-xl border border-white/10 bg-white/[0.035] px-4 py-3">
            <p className="mb-1 text-[10px] font-black uppercase text-neutral-500">Nome</p>
            {editing ? (
              <input value={name} onChange={(event) => setName(event.target.value)} className="w-full bg-transparent text-base font-black text-white outline-none" />
            ) : (
              <p className="truncate text-base font-black text-white">{displayName}</p>
            )}
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.035] px-4 py-3">
            <p className="mb-1 text-[10px] font-black uppercase text-neutral-500">E-mail</p>
            {editing ? (
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="w-full bg-transparent text-base font-black text-white outline-none" />
            ) : (
              <p className="break-all text-base font-black text-white">{emailValue}</p>
            )}
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.035] px-4 py-3">
            <p className="mb-1 text-[10px] font-black uppercase text-neutral-500">{editing ? 'Nova senha' : 'Senha'}</p>
            {editing ? (
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Nova senha opcional" className="w-full bg-transparent text-base font-black text-white outline-none placeholder:text-neutral-600" />
            ) : (
              <p className="text-base font-black tracking-[0.16em] text-white">••••••••••••</p>
            )}
          </div>
        </div>
      </BarberSurface>
    </main>
  );
}

function ProfessionalScheduleView({ primary, workSchedules, onBack, onSave }: any) {
  const dayLabels = ['Domingo', 'Segunda', 'Terca', 'Quarta', 'Quinta', 'Sexta', 'Sabado'];
  const [rows, setRows] = useState<WorkSchedule[]>(() =>
    dayLabels.map((_, dayOfWeek) => {
      const existing = (workSchedules as WorkSchedule[]).find((item) => Number(item.dayOfWeek) === dayOfWeek);
      return existing || {
        id: `local-${dayOfWeek}`,
        memberId: '',
        dayOfWeek,
        startTime: '08:00',
        endTime: '19:00',
        breakStart: '12:00',
        breakEnd: '13:00',
        isOff: dayOfWeek === 0,
      };
    })
  );
  const [saving, setSaving] = useState(false);

  const updateRow = (dayOfWeek: number, patch: Partial<WorkSchedule>) => {
    setRows((current) => current.map((row) => row.dayOfWeek === dayOfWeek ? { ...row, ...patch } : row));
  };

  const save = async () => {
    setSaving(true);
    try {
      await onSave(rows);
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="px-4 py-4">
      <BarberPageTitle
        eyebrow="Profissional"
        title="Expediente"
        subtitle="Janelas de atendimento"
        action={
          <button onClick={onBack} className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-neutral-200 active:scale-95" aria-label="Voltar">
            <ChevronLeft size={20} />
          </button>
        }
      />

      <div className="mt-5 space-y-3">
        {rows.map((row) => (
          <BarberSurface key={row.dayOfWeek} className="p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-black text-white">{dayLabels[row.dayOfWeek]}</p>
                <p className="mt-0.5 text-xs font-semibold text-neutral-500">{row.isOff ? 'Sem expediente' : `${row.startTime} - ${row.endTime}`}</p>
              </div>
              <button
                type="button"
                onClick={() => updateRow(row.dayOfWeek, { isOff: !row.isOff })}
                className="rounded-lg px-3 py-2 text-xs font-black"
                style={row.isOff ? { background: 'rgba(255,255,255,0.08)', color: '#a3a3a3' } : { background: `${primary}22`, color: primary }}
              >
                {row.isOff ? 'Folga' : 'Ativo'}
              </button>
            </div>
            {!row.isOff && (
              <div className="grid grid-cols-2 gap-2">
                <label className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
                  <span className="block text-[10px] font-black uppercase text-neutral-500">Inicio</span>
                  <input type="time" value={row.startTime || '08:00'} onChange={(event) => updateRow(row.dayOfWeek, { startTime: event.target.value })} className="mt-1 w-full bg-transparent text-sm font-black text-white outline-none" />
                </label>
                <label className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
                  <span className="block text-[10px] font-black uppercase text-neutral-500">Fim</span>
                  <input type="time" value={row.endTime || '19:00'} onChange={(event) => updateRow(row.dayOfWeek, { endTime: event.target.value })} className="mt-1 w-full bg-transparent text-sm font-black text-white outline-none" />
                </label>
                <label className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
                  <span className="block text-[10px] font-black uppercase text-neutral-500">Pausa inicio</span>
                  <input type="time" value={row.breakStart || ''} onChange={(event) => updateRow(row.dayOfWeek, { breakStart: event.target.value })} className="mt-1 w-full bg-transparent text-sm font-black text-white outline-none" />
                </label>
                <label className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
                  <span className="block text-[10px] font-black uppercase text-neutral-500">Pausa fim</span>
                  <input type="time" value={row.breakEnd || ''} onChange={(event) => updateRow(row.dayOfWeek, { breakEnd: event.target.value })} className="mt-1 w-full bg-transparent text-sm font-black text-white outline-none" />
                </label>
              </div>
            )}
          </BarberSurface>
        ))}
      </div>

      <button
        type="button"
        onClick={save}
        disabled={saving}
        className="mt-5 w-full rounded-xl px-4 py-4 text-sm font-black text-white disabled:opacity-60"
        style={{ background: primary }}
      >
        {saving ? 'Salvando...' : 'Salvar expediente'}
      </button>
    </main>
  );
}

function isSubscriptionCommission(commission: Commission) {
  return isPlanClientCommission(commission);
}

function isPlanClientCommission(commission: Commission) {
  if (commission.sourceType === 'project_service' || commission.sourceType === 'project_payment') return true;
  if (commission.sourceType === 'subscription_service' || commission.sourceType === 'subscription_sale') return true;
  if (commission.sourceType) return false;
  return /projeto|cliente\s*plano|assin|subscription|plano|mensal/i.test(String(commission.source || ''));
}

function isSingleClientCommission(commission: Commission) {
  if (commission.sourceType === 'single_service') return true;
  if (commission.sourceType) return false;
  return /cliente\s*avuls/i.test(String(commission.source || ''));
}

function commissionTypeLabel(commission: Commission) {
  const source = String(commission.source || '');
  if (isPlanClientCommission(commission)) return 'Projeto';
  if (isSingleClientCommission(commission)) return 'Avulso';
  if (commission.sourceType === 'product_sale') return 'Produto';
  if (commission.sourceType === 'manual_adjustment') return 'Ajuste';
  if (/produto/i.test(source)) return 'Produto';
  return 'Comissão';
}

function isCurrentMonthCommission(commission: Commission) {
  const currentMonth = toDateKey().slice(0, 7);
  const period = String(commission.period || '');
  if (period.startsWith(currentMonth)) return true;
  return commission.createdAt?.slice(0, 7) === currentMonth;
}

function getCommissionMonthKey(commission: Commission) {
  const period = String(commission.period || '');
  if (/^\d{4}-\d{2}/.test(period)) return period.slice(0, 7);
  return (commission.createdAt || new Date().toISOString()).slice(0, 7);
}

function getWithdrawalMonthKey(withdrawal: Withdrawal) {
  return (withdrawal.date || withdrawal.createdAt || new Date().toISOString()).slice(0, 7);
}

function formatMonthKey(monthKey: string) {
  return formatMonthTitle(parseDateKey(`${monthKey}-01`));
}

type FinancePeriodOption = {
  value: string;
  label: string;
};

function buildFinancePeriodOptions(monthKeys: string[], selectedMonth: string) {
  const selectedYear = selectedMonth.split('-')[0] || String(new Date().getFullYear());
  const monthOptions = Array.from({ length: 12 }, (_, index) => {
    const value = String(index + 1).padStart(2, '0');
    return {
      value,
      label: parseDateKey(`2026-${value}-01`).toLocaleDateString('pt-BR', { month: 'long' }),
    };
  });
  const yearOptions = Array.from(new Set([
    ...monthKeys.map((item) => item.slice(0, 4)),
    selectedYear,
    String(new Date().getFullYear()),
  ]))
    .filter(Boolean)
    .sort((a, b) => Number(b) - Number(a))
    .map((year) => ({ value: year, label: year }));

  return { monthOptions, yearOptions };
}

function FinancePeriodDropdown({
  label,
  value,
  options,
  primary,
  onChange,
}: {
  label: string;
  value: string;
  options: FinancePeriodOption[];
  primary: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((option) => option.value === value) || options[0];

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  return (
    <div ref={wrapperRef} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={`flex min-h-[58px] w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition active:scale-[0.99] ${
          open ? 'border-white/20 bg-white/[0.07]' : 'border-white/10 bg-white/[0.04]'
        }`}
      >
        <span className="min-w-0">
          <span className="block text-[10px] font-black uppercase text-neutral-500">{label}</span>
          <span className="mt-1 block truncate text-sm font-black capitalize text-white">{selected?.label || '-'}</span>
        </span>
        <ChevronDown size={16} className={`shrink-0 text-neutral-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+0.45rem)] z-50 max-h-64 overflow-y-auto rounded-xl border border-white/10 bg-[#111111] p-1 shadow-2xl shadow-black/50">
          {options.map((option) => {
            const active = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-black capitalize transition ${
                  active ? 'bg-white/[0.08] text-white' : 'text-neutral-400 active:bg-white/[0.05]'
                }`}
              >
                <span className="truncate">{option.label}</span>
                {active && <Check size={15} style={{ color: primary }} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function FinancePeriodFilters({
  month,
  year,
  monthOptions,
  yearOptions,
  primary,
  onMonthChange,
  onYearChange,
}: {
  month: string;
  year: string;
  monthOptions: FinancePeriodOption[];
  yearOptions: FinancePeriodOption[];
  primary: string;
  onMonthChange: (month: string) => void;
  onYearChange: (year: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <FinancePeriodDropdown
        label="Mês"
        value={month}
        options={monthOptions}
        primary={primary}
        onChange={onMonthChange}
      />
      <FinancePeriodDropdown
        label="Ano"
        value={year}
        options={yearOptions}
        primary={primary}
        onChange={onYearChange}
      />
    </div>
  );
}

function CommissionReportView({
  primary,
  member,
  commissions,
  withdrawals,
  privacy,
  showDetails = true,
  allowAdvanceRequest = false,
  onRequestAdvance,
  onBack,
}: {
  primary: string;
  member?: TeamMember;
  commissions: Commission[];
  withdrawals: Withdrawal[];
  privacy: boolean;
  showDetails?: boolean;
  allowAdvanceRequest?: boolean;
  onRequestAdvance?: (amount: number) => void;
  onBack: () => void;
}) {
  const availableMonths = Array.from(new Set([
    ...commissions.map(getCommissionMonthKey),
    ...withdrawals.map(getWithdrawalMonthKey),
    toDateKey().slice(0, 7),
  ])).filter(Boolean).sort().reverse();
  const [selectedMonth, setSelectedMonth] = useState(availableMonths[0] || toDateKey().slice(0, 7));
  const [selectedYear, selectedMonthNumber] = selectedMonth.split('-');
  const { monthOptions, yearOptions } = buildFinancePeriodOptions(availableMonths, selectedMonth);
  const selectedCommissions = commissions.filter((commission) => getCommissionMonthKey(commission) === selectedMonth);
  const selectedWithdrawals = withdrawals.filter((withdrawal) => getWithdrawalMonthKey(withdrawal) === selectedMonth);
  const pending = selectedCommissions.filter((commission) => commission.status === 'pending');
  const paidTotal = selectedCommissions
    .filter((commission) => commission.status === 'paid')
    .reduce((sum, commission) => sum + Number(commission.amount || 0), 0);
  const advances = selectedWithdrawals.filter((withdrawal) => withdrawal.status !== 'compensated');
  const advancesTotal = advances.reduce((sum, withdrawal) => sum + Number(withdrawal.amount || 0), 0);
  const availableTotal = pending.reduce((sum, commission) => sum + Number(commission.amount || 0), 0) - advancesTotal;
  const subscriptionTotal = pending
    .filter(isSubscriptionCommission)
    .reduce((sum, commission) => sum + Number(commission.amount || 0), 0);
  const rows = [...selectedCommissions].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const [coach, setCoach] = useState<CommissionForecast | null>(null);

  useEffect(() => {
    let alive = true;
    if (!member?.id) {
      setCoach(null);
      return;
    }
    getBarberCommissionCoach(member.id, selectedMonth).then((forecast) => {
      if (alive) setCoach(forecast);
    });
    return () => { alive = false; };
  }, [member?.id, selectedMonth]);

  const displayMoney = (value: number) => privacy ? '••••' : money(value);

  return (
    <main className="px-4 py-4">
      <BarberPageTitle
        eyebrow="Financeiro"
        title="Comissões"
        subtitle={formatMonthKey(selectedMonth)}
        action={
          <button onClick={onBack} className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-neutral-200 active:scale-95" aria-label="Voltar para perfil">
            <ChevronLeft size={20} />
          </button>
        }
      />

      <div className="mt-4">
        <FinancePeriodFilters
          month={selectedMonthNumber}
          year={selectedYear}
          monthOptions={monthOptions}
          yearOptions={yearOptions}
          primary={primary}
          onMonthChange={(month) => setSelectedMonth(`${selectedYear}-${month}`)}
          onYearChange={(year) => setSelectedMonth(`${year}-${selectedMonthNumber}`)}
        />
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2.5">
        <div className="technician-admin-card min-w-0 border border-white/10 bg-[#111111] p-3">
          <p className="min-h-10 text-[10px] font-black uppercase leading-4 text-red-300">Adiantamentos</p>
          <p className="mt-4 break-words text-lg font-black text-white">{displayMoney(advancesTotal)}</p>
        </div>
        <div className="technician-admin-card min-w-0 border border-white/10 bg-[#111111] p-3">
          <p className="min-h-10 text-[10px] font-black uppercase leading-4" style={{ color: primary }}>Disponível</p>
          <p className="mt-4 break-words text-lg font-black text-white">{displayMoney(availableTotal)}</p>
        </div>
        <div className="technician-admin-card min-w-0 border border-white/10 bg-[#111111] p-3">
          <p className="min-h-10 text-[10px] font-black uppercase leading-4 text-emerald-300">Projetos</p>
          <p className="mt-4 break-words text-lg font-black text-white">{displayMoney(subscriptionTotal)}</p>
        </div>
      </div>

      {allowAdvanceRequest && availableTotal > 0 && (
        <button
          type="button"
          onClick={() => onRequestAdvance?.(availableTotal)}
          className="mt-4 flex w-full items-center justify-center rounded-2xl px-4 py-4 text-sm font-black text-slate-950 active:scale-[0.99]"
          style={{ background: primary }}
        >
          Solicitar adiantamento de {displayMoney(availableTotal)}
        </button>
      )}

      {showDetails && (
      <BarberSurface className="mt-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-black uppercase tracking-wide text-neutral-500">Coaching de comissão</p>
            <h3 className="mt-1 text-base font-black text-white">Previsão e próxima faixa</h3>
          </div>
          <Sparkles size={18} style={{ color: primary }} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-white/10 bg-white/[0.035] p-3">
            <p className="text-[10px] font-black uppercase text-neutral-500">Previsão do mês</p>
            <p className="mt-2 text-sm font-black text-white">{displayMoney(coach?.projectedAmount || availableTotal + paidTotal)}</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.035] p-3">
            <p className="text-[10px] font-black uppercase text-neutral-500">Atendimentos</p>
            <p className="mt-2 text-sm font-black text-white">{coach?.attendanceCount ?? rows.length}</p>
          </div>
        </div>
        {coach?.nextGoal ? (
          <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.04] p-3">
            <p className="text-xs font-black" style={{ color: primary }}>{coach.nextGoal.name}</p>
            <p className="mt-1 text-xs font-semibold text-neutral-400">
              {coach.nextGoal.metric === 'attendance'
                ? `Faltam ${Math.ceil(coach.nextGoal.remainingValue)} atendimento(s) para a próxima faixa.`
                : `Faltam ${displayMoney(coach.nextGoal.remainingValue)} para a próxima faixa.`}
            </p>
          </div>
        ) : (
          <p className="mt-3 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-xs font-semibold text-neutral-500">
            Nenhuma meta ativa encontrada para este período. Comissões pendentes dependem do fechamento/pagamento da folha.
          </p>
        )}
        {coach?.insights?.slice(0, 2).map(item => (
          <p key={item.id} className="mt-2 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-xs font-semibold text-neutral-400">{item.reason}</p>
        ))}
      </BarberSurface>
      )}

      {showDetails && (
      <BarberSurface className="mt-5 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ChevronDown size={17} className="text-neutral-500" />
            <h3 className="text-sm font-black uppercase text-neutral-400">Detalhes das comissões</h3>
          </div>
          <span className="text-xs font-black text-neutral-500">{rows.length}</span>
        </div>

        <div className="divide-y divide-white/10">
          {rows.map((commission) => (
            <div key={commission.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-black leading-5 text-white">{commission.source || 'Comissão'}</p>
                  <p className="mt-1 text-xs font-semibold text-neutral-500">
                    {commission.period || new Date(commission.createdAt).toLocaleDateString('pt-BR')}
                    {isSubscriptionCommission(commission) ? ' · Projeto' : ''}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-black text-white">{displayMoney(Number(commission.amount || 0))}</p>
              </div>
            </div>
          ))}
          {!rows.length && (
            <p className="py-8 text-center text-sm font-semibold text-neutral-500">Nenhuma comissão pendente encontrada.</p>
          )}
        </div>
      </BarberSurface>
      )}

      {showDetails && advances.length > 0 && (
        <BarberSurface className="mt-4 p-4">
          <h3 className="text-sm font-black uppercase text-neutral-400">Adiantamentos</h3>
          <div className="mt-2 divide-y divide-white/10">
            {advances.map((withdrawal) => (
              <div key={withdrawal.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-black text-white">{withdrawal.description || 'Adiantamento'}</p>
                  <p className="mt-1 text-xs font-semibold text-neutral-500">{new Date(withdrawal.date || withdrawal.createdAt).toLocaleDateString('pt-BR')}</p>
                </div>
                <p className="shrink-0 text-sm font-black text-red-300">-{displayMoney(Number(withdrawal.amount || 0))}</p>
              </div>
            ))}
          </div>
        </BarberSurface>
      )}
    </main>
  );
}

function PaymentHistoryView({
  primary,
  commissions,
  withdrawals,
  privacy,
  onBack,
}: {
  primary: string;
  commissions: Commission[];
  withdrawals: Withdrawal[];
  privacy: boolean;
  onBack: () => void;
}) {
  const monthKeys = Array.from(new Set([
    ...commissions.map(getCommissionMonthKey),
    ...withdrawals.map(getWithdrawalMonthKey),
    toDateKey().slice(0, 7),
  ])).filter(Boolean).sort().reverse();
  const [selectedMonth, setSelectedMonth] = useState(monthKeys[0] || toDateKey().slice(0, 7));
  const [selectedYear, selectedMonthNumber] = selectedMonth.split('-');
  const { monthOptions, yearOptions } = buildFinancePeriodOptions(monthKeys, selectedMonth);
  const displayMoney = (value: number) => privacy ? '••••' : money(value);

  const monthRows = [selectedMonth].map((monthKey) => {
    const monthCommissions = commissions.filter((commission) => getCommissionMonthKey(commission) === monthKey);
    const monthWithdrawals = withdrawals.filter((withdrawal) => getWithdrawalMonthKey(withdrawal) === monthKey);
    const gross = monthCommissions.reduce((sum, commission) => sum + Number(commission.amount || 0), 0);
    const deductions = monthWithdrawals
      .filter((withdrawal) => withdrawal.status !== 'compensated')
      .reduce((sum, withdrawal) => sum + Number(withdrawal.amount || 0), 0);
    return { monthKey, monthCommissions, monthWithdrawals, gross, deductions, net: gross - deductions };
  });

  return (
    <main className="px-4 py-4">
      <BarberPageTitle
        eyebrow="Financeiro"
        title="Pagamentos"
        subtitle={formatMonthKey(selectedMonth)}
        action={
          <button onClick={onBack} className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-neutral-200 active:scale-95" aria-label="Voltar para perfil">
            <ChevronLeft size={20} />
          </button>
        }
      />

      <div className="mt-4">
        <FinancePeriodFilters
          month={selectedMonthNumber}
          year={selectedYear}
          monthOptions={monthOptions}
          yearOptions={yearOptions}
          primary={primary}
          onMonthChange={(month) => setSelectedMonth(`${selectedYear}-${month}`)}
          onYearChange={(year) => setSelectedMonth(`${year}-${selectedMonthNumber}`)}
        />
      </div>

      <div className="mt-5 space-y-3">
        {monthRows.map((row) => {
          return (
            <BarberSurface key={row.monthKey} className="overflow-hidden p-0">
              <div
                className="flex w-full items-center justify-between gap-3 p-4 text-left"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-black capitalize text-white">{formatMonthKey(row.monthKey)}</span>
                  <span className="mt-1 block text-xs font-semibold text-neutral-500">
                    {row.monthCommissions.length} comissão{row.monthCommissions.length === 1 ? '' : 'ões'} · {row.monthWithdrawals.length} dedução{row.monthWithdrawals.length === 1 ? '' : 'ões'}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-sm font-black text-white">{displayMoney(row.net)}</span>
                </span>
              </div>

              <div className="border-t border-white/10 p-4 pt-3">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-white/10 bg-white/[0.035] p-3">
                      <p className="text-[10px] font-black uppercase text-neutral-500">Bruto</p>
                      <p className="mt-2 text-sm font-black text-white">{displayMoney(row.gross)}</p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.035] p-3">
                      <p className="text-[10px] font-black uppercase text-red-300">Deduções</p>
                      <p className="mt-2 text-sm font-black text-white">{displayMoney(row.deductions)}</p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.035] p-3">
                      <p className="text-[10px] font-black uppercase" style={{ color: primary }}>Líquido</p>
                      <p className="mt-2 text-sm font-black text-white">{displayMoney(row.net)}</p>
                    </div>
                  </div>

                  <section className="mt-4">
                    <h3 className="text-xs font-black uppercase text-neutral-500">Comissões</h3>
                    <div className="mt-2 divide-y divide-white/10">
                      {row.monthCommissions.map((commission) => (
                        <div key={commission.id} className="flex items-start justify-between gap-3 py-3">
                          <div className="min-w-0">
                            <p className="text-sm font-black text-white">{commission.source || 'Comissão'}</p>
                            <p className="mt-1 text-xs font-semibold text-neutral-500">
                              {commission.status === 'paid' ? 'Pago' : 'Pendente'}
                              {' · '}{commissionTypeLabel(commission)}
                            </p>
                          </div>
                          <p className="shrink-0 text-sm font-black text-white">{displayMoney(Number(commission.amount || 0))}</p>
                        </div>
                      ))}
                      {!row.monthCommissions.length && <p className="py-4 text-sm font-semibold text-neutral-500">Sem comissões neste mês.</p>}
                    </div>
                  </section>

                  <section className="mt-4">
                    <h3 className="text-xs font-black uppercase text-neutral-500">Deduções e adiantamentos</h3>
                    <div className="mt-2 divide-y divide-white/10">
                      {row.monthWithdrawals.map((withdrawal) => (
                        <div key={withdrawal.id} className="flex items-start justify-between gap-3 py-3">
                          <div className="min-w-0">
                            <p className="text-sm font-black text-white">{withdrawal.description || 'Dedução'}</p>
                            <p className="mt-1 text-xs font-semibold text-neutral-500">
                              {withdrawal.reason || 'advance'} · {withdrawal.status}
                            </p>
                          </div>
                          <p className="shrink-0 text-sm font-black text-red-300">-{displayMoney(Number(withdrawal.amount || 0))}</p>
                        </div>
                      ))}
                      {!row.monthWithdrawals.length && <p className="py-4 text-sm font-semibold text-neutral-500">Sem deduções neste mês.</p>}
                    </div>
                  </section>
              </div>
            </BarberSurface>
          );
        })}
      </div>
    </main>
  );
}

function ClientReviewSheet({ event, primary, onClose, onSave }: any) {
  const [rating, setRating] = useState(event.rating || 5);
  const [comment, setComment] = useState(event.ratingComment || '');
  const [tags, setTags] = useState<string[]>([]);
  const ratingLabels: Record<number, { label: string; tone: string }> = {
    1: { label: 'Ruim', tone: 'Exige atenção' },
    2: { label: 'Regular', tone: 'Teve ressalvas' },
    3: { label: 'Bom', tone: 'Atendimento normal' },
    4: { label: 'Ótimo', tone: 'Boa experiência' },
    5: { label: 'Excelente', tone: 'Cliente ideal' },
  };
  const tagOptions = [
    { label: 'Pontual', tone: 'good' },
    { label: 'Respeitoso', tone: 'good' },
    { label: 'Cliente fiel', tone: 'good' },
    { label: 'Sabe o que quer', tone: 'good' },
    { label: 'Atrasou', tone: 'warn' },
    { label: 'Preferências salvas', tone: 'info' },
  ];
  const selectedRating = ratingLabels[rating] || ratingLabels[5];
  const toggleTag = (tag: string) => {
    setTags((current) => current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]);
  };

  return (
    <div className="booking-modal-sheet">
      <StickySheetTitle title="Avaliar cliente" onClose={onClose} />
      <ScrollFadeList className="max-h-[calc(82vh-5.25rem)] overflow-y-auto booking-hide-scrollbar px-5 pb-8 pt-1">
        <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-black">{event.clientName || event.client || 'Cliente'}</p>
              <p className="mt-1 truncate text-xs font-semibold text-slate-400">{event.serviceName || 'Sessão'} · {event.startTime} - {event.endTime}</p>
            </div>
            <div className="shrink-0 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs font-black" style={{ color: primary }}>
              {selectedRating.label}
            </div>
          </div>
        </div>

        <FormField label="Nota">
          <div className="rounded-2xl border border-white/10 bg-[#111111] p-2">
            <div className="grid grid-cols-5 gap-1.5">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setRating(value)}
                className="flex h-12 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] transition active:scale-95"
                style={value <= rating ? { color: primary, background: `${primary}20`, borderColor: `${primary}66` } : undefined}
                aria-label={`${value} estrela${value === 1 ? '' : 's'}`}
              >
                <Star size={18} fill={value <= rating ? primary : 'none'} strokeWidth={2.5} />
              </button>
            ))}
            </div>
            <div className="mt-2 flex items-center justify-between px-1">
              <span className="text-xs font-black text-white">{selectedRating.label}</span>
              <span className="text-xs font-semibold text-neutral-500">{selectedRating.tone}</span>
            </div>
          </div>
        </FormField>

        <FormField label="Marcadores">
          <div className="flex flex-wrap gap-2">
            {tagOptions.map((tag) => {
              const selected = tags.includes(tag.label);
              const baseTone = tag.tone === 'warn'
                ? { borderColor: 'rgba(251,146,60,0.35)', color: '#fdba74', background: 'rgba(251,146,60,0.08)' }
                : tag.tone === 'info'
                  ? { borderColor: 'rgba(96,165,250,0.32)', color: '#93c5fd', background: 'rgba(96,165,250,0.08)' }
                  : { borderColor: 'rgba(255,255,255,0.12)', color: '#cbd5e1' };
              return (
                <button
                  key={tag.label}
                  type="button"
                  onClick={() => toggleTag(tag.label)}
                  className="inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-bold transition active:scale-95"
                  style={selected ? { borderColor: `${primary}66`, background: `${primary}20`, color: primary } : baseTone}
                >
                  {selected && <Check size={12} />}
                  {tag.label}
                </button>
              );
            })}
          </div>
        </FormField>

        <FormField label="Observação privada">
          <textarea
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            rows={4}
            placeholder="Ex: prefere traço fino, costuma atrasar 10 min, precisa de orientação de aftercare."
            className="min-h-28 w-full resize-none rounded-xl border border-white/10 bg-[#171717] px-4 py-3 text-sm font-semibold leading-6 text-white outline-none placeholder:text-neutral-500 focus:border-white/20"
          />
        </FormField>

        <button
          type="button"
          onClick={() => onSave({ rating, comment, tags })}
          className="mt-5 w-full rounded-2xl px-4 py-4 font-black text-slate-950"
          style={{ background: primary }}
        >
          Salvar avaliação
        </button>
      </ScrollFadeList>
    </div>
  );
}

function AppointmentDetailsSheet({ event, comanda, services, subscriptions, tattooProjects = [], tattooProjectSessions = [], commissions, commissionRules, commissionRuleTiers, commissionRuleTargets, member, primary, showCommissionDetails = true, onClose }: any) {
  const [showComanda, setShowComanda] = useState(false);
  const items = getComandaItems(comanda);
  const commission = calculateEventCommission(event, comanda, services, member, commissions || [], commissionRules || [], commissionRuleTiers || [], commissionRuleTargets || []);
  const total = Number(comanda?.finalAmount ?? event.finalPrice ?? items.reduce((sum, item) => sum + item.totalPrice, 0));
  const originalTotal = items.reduce((sum, item) => sum + Number(item.originalPrice || item.totalPrice || 0), 0) || total;
  const discountTotal = Math.max(0, originalTotal - total + Number(comanda?.discountAmount || 0));
  const projectSession = tattooProjectSessions.find((session: TattooProjectSession) => session.id === event.projectSessionId || session.id === comanda?.projectSessionId);
  const project = tattooProjects.find((item: TattooProject) => item.id === event.projectId || item.id === comanda?.projectId || item.id === projectSession?.projectId);

  return (
    <div className="booking-modal-sheet">
      <StickySheetTitle title="Detalhes do atendimento" onClose={onClose} />
      {showComanda && createPortal(
        <ComandaPreviewModal
          event={event}
          comanda={comanda}
          services={services}
          subscriptions={subscriptions}
          commissions={commissions}
          commissionRules={commissionRules}
          commissionRuleTiers={commissionRuleTiers}
          commissionRuleTargets={commissionRuleTargets}
          member={member}
          primary={primary}
          onClose={() => setShowComanda(false)}
        />,
        document.body
      )}
      <ScrollFadeList className="max-h-[calc(82vh-5.25rem)] overflow-y-auto booking-hide-scrollbar px-5 pb-8 pt-1">
        <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-4">
          <p className="text-sm font-black">{event.clientName || event.client || 'Cliente'}</p>
          <p className="mt-1 text-xs font-semibold text-slate-400">{event.serviceName || 'Sessão'} · {event.startTime} - {event.endTime}</p>
          {project && (
            <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
              <p className="text-[10px] font-black uppercase tracking-wide" style={{ color: primary }}>Projeto</p>
              <p className="mt-1 text-sm font-bold text-white">{project.title}</p>
              <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-slate-300">
                <span>{Number(project.remainingSessions || 0).toFixed(1)} sessoes</span>
                <span>{Number(project.remainingHours || 0).toFixed(1)}h restantes</span>
                <span>{money(Number(project.balanceAmount || 0))}</span>
              </div>
            </div>
          )}
          {event.rating ? (
            <div className="mt-3 flex items-center gap-1.5 text-xs font-black" style={{ color: primary }}>
              <Star size={14} fill={primary} />
              {event.rating}/5
            </div>
          ) : null}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <MetricCard label="Total" value={money(total)} icon={Wallet} primary={primary} />
          {showCommissionDetails ? (
            <MetricCard label="Comissão" value={money(commission.total)} icon={BadgeDollarSign} primary={primary} />
          ) : (
            <MetricCard label="Comissão" value="Oculta" icon={BadgeDollarSign} primary={primary} muted />
          )}
        </div>

        {discountTotal > 0 && (
          <div className="mt-4 rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-4">
            <p className="text-xs font-black uppercase tracking-wide text-emerald-200">Cota reconhecida</p>
            <p className="mt-1 text-sm font-bold text-emerald-100">Benefício aplicado: {money(discountTotal)}</p>
          </div>
        )}

        {showCommissionDetails && (
        <section className="mt-5">
          <h4 className="text-sm font-black">Sessões e comissão</h4>
          <div className="mt-3 space-y-2">
            {commission.rows.map((row) => (
              <div key={`${row.name}-${row.rate}-${row.base}`} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-black">{row.name}</p>
                    <p className="mt-1 text-xs font-semibold text-slate-400">{money(row.base)} · {row.rate}%</p>
                  </div>
                  <p className="shrink-0 text-sm font-black">{money(row.amount)}</p>
                </div>
              </div>
            ))}
            {!commission.rows.length && (
              <p className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm text-slate-400">Comanda ainda sem itens vinculados.</p>
            )}
          </div>
        </section>
        )}

        {event.ratingComment && (
          <section className="mt-5 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <p className="text-xs font-black uppercase tracking-wide text-slate-400">Avaliação</p>
            <p className="mt-2 text-sm font-semibold leading-6 text-slate-200">{event.ratingComment}</p>
          </section>
        )}

        <button
          type="button"
          onClick={() => setShowComanda(true)}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-4 font-black text-slate-950"
          style={{ background: primary }}
        >
          Acessar comanda <ArrowRight size={18} />
        </button>
      </ScrollFadeList>
    </div>
  );
}

function ComandaPreviewModal({ event, comanda, services, subscriptions, commissions, commissionRules, commissionRuleTiers, commissionRuleTargets, member, primary, onClose }: any) {
  const items = buildComandaPreviewItems(event, comanda, services || [], subscriptions || []);
  const commission = calculateEventCommission(event, comanda, services || [], member, commissions || [], commissionRules || [], commissionRuleTiers || [], commissionRuleTargets || []);
  const subtotal = items.reduce((sum, item) => {
    const originalUnit = Number(item.displayOriginalPrice || item.displayUnitPrice || 0);
    return sum + originalUnit * (Number(item.quantity) || 1);
  }, 0);
  const itemsTotal = items.reduce((sum, item) => sum + Number(item.displayTotalPrice || 0), 0);
  const explicitDiscount = Number(comanda?.discountAmount || 0);
  const hasPlanDiscount = items.some((item) => Number(item.displayDiscount || 0) > 0);
  const storedTotal = Number(comanda?.finalAmount || 0);
  const eventTotal = Number(event.finalPrice || 0);
  const total = hasPlanDiscount
    ? Math.max(0, itemsTotal - explicitDiscount)
    : storedTotal || eventTotal || Math.max(0, itemsTotal - explicitDiscount);
  const discount = Math.max(0, (subtotal || itemsTotal) - total);
  const statusLabel = comanda?.status === 'closed'
    ? 'Finalizada'
    : comanda?.status === 'in_progress'
      ? 'Em atendimento'
      : comanda?.status === 'cancelled'
        ? 'Cancelada'
        : 'Aberta';

  return (
    <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/70 px-3 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] pt-10 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="w-full max-w-[420px] overflow-hidden rounded-2xl border border-white/10 bg-[#0b0b0b] text-white shadow-2xl shadow-black/60">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <p className="text-lg font-black">Comanda</p>
            <p className="mt-1 truncate text-xs font-semibold text-neutral-500">
              {comanda?.id ? `#${String(comanda.id).slice(0, 8)}` : 'Comanda ainda não vinculada'}
            </p>
          </div>
          <button onClick={onClose} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-neutral-300 active:scale-95">
            <X size={18} />
          </button>
        </div>

        <div className="max-h-[72vh] overflow-y-auto booking-hide-scrollbar px-5 pb-8 pt-4">
          <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-black">{comanda?.clientName || event.clientName || event.client || 'Cliente'}</p>
                <p className="mt-1 truncate text-xs font-semibold text-neutral-500">{event.serviceName || 'Sessão'} · {event.startTime} - {event.endTime}</p>
              </div>
              <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[10px] font-black" style={{ color: primary }}>
                {statusLabel}
              </span>
            </div>
          </div>

          <section className="mt-4">
            <h4 className="mb-3 text-sm font-black">Itens da comanda</h4>
            <div className="space-y-2">
              {items.map((item, index) => {
                const commissionRow = commission.rows.find((row) => row.name === item.name) || commission.rows[index];
                return (
                <div key={item.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black">{item.name}</p>
                      <p className="mt-1 text-xs font-semibold text-neutral-500">
                        Valor cobrado · {item.quantity || 1}x {money(item.displayUnitPrice)}
                        {item.displayDiscount ? ` · Cota -${item.displayDiscount}%` : ''}
                      </p>
                      {commissionRow && (
                        <p className="mt-2 text-xs font-black" style={{ color: primary }}>
                          Comissão: {money(commissionRow.amount)}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      {item.displayOriginalPrice && item.displayOriginalPrice > item.displayUnitPrice && (
                        <p className="text-[11px] font-semibold text-neutral-600 line-through">{money(item.displayOriginalPrice)}</p>
                      )}
                      <p className="text-sm font-black">{money(item.displayTotalPrice)}</p>
                    </div>
                  </div>
                </div>
                );
              })}
              {!items.length && (
                <p className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm text-neutral-400">
                  Nenhum item registrado nesta comanda.
                </p>
              )}
            </div>
          </section>

          <section className="mt-4 rounded-2xl border border-white/10 bg-white/[0.05] p-4">
            <div className="flex items-center justify-between text-sm">
              <span className="font-semibold text-neutral-400">Subtotal</span>
              <span className="font-bold">{money(subtotal || total)}</span>
            </div>
            {discount > 0 && (
              <div className="mt-2 flex items-center justify-between text-sm">
                <span className="font-semibold text-emerald-300">Descontos</span>
                <span className="font-bold text-emerald-300">- {money(discount)}</span>
              </div>
            )}
            {commission.total > 0 && (
              <div className="mt-2 flex items-center justify-between text-sm">
                <span className="font-semibold text-neutral-400">Comissão do tatuador</span>
                <span className="font-bold">{money(commission.total)}</span>
              </div>
            )}
            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
              <span className="text-sm font-black">Total cobrado</span>
              <span className="text-lg font-black" style={{ color: primary }}>{money(total)}</span>
            </div>
          </section>

          {comanda?.notes && (
            <section className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <p className="text-xs font-black uppercase tracking-wide text-neutral-500">Observação</p>
              <p className="mt-2 text-sm font-semibold leading-6 text-neutral-200">{comanda.notes}</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function AppointmentSheet({ technician, clients, services, subscriptions, primary, initialDate, initialTime, onClose, onSave }: any) {
  const [date, setDate] = useState(initialDate || toDateKey());
  const [time, setTime] = useState(initialTime || '09:00');
  const [clientId, setClientId] = useState(clients[0]?.id || '');
  const [serviceIds, setServiceIds] = useState<string[]>(services[0]?.id ? [services[0].id] : []);
  const [serviceQuery, setServiceQuery] = useState('');
  const clientOptions = clients.map((client: Client) => ({ value: client.id, label: client.name }));
  const selectedDate = new Date(`${date}T00:00:00`);
  const activeSubscription = getClientSubscription(subscriptions || [], clientId, selectedDate, technician?.id);
  const selectedServices = services.filter((service: Service) => serviceIds.includes(service.id));
  const subtotal = selectedServices.reduce((sum: number, service: Service) => sum + service.price, 0);
  const finalTotal = selectedServices.reduce((sum: number, service: Service) => {
    const discount = getServiceSubscriptionDiscount(activeSubscription, service.id);
    return sum + service.price * (1 - discount / 100);
  }, 0);
  const totalDuration = selectedServices.reduce((sum: number, service: Service) => sum + (service.duration || 30), 0);
  const discountedServices = selectedServices.filter((service: Service) =>
    getServiceSubscriptionDiscount(activeSubscription, service.id) > 0
  );
  const filteredServices = serviceQuery.trim()
    ? services.filter((service: Service) => `${service.name} ${service.category || ''}`.toLowerCase().includes(serviceQuery.trim().toLowerCase()))
    : services;
  const toggleService = (serviceId: string) => {
    setServiceIds((current) => current.includes(serviceId)
      ? current.filter((id) => id !== serviceId)
      : [...current, serviceId]);
  };
  return (
    <div className="booking-modal-sheet">
      <StickySheetTitle title="Novo agendamento" onClose={onClose} />
      <ScrollFadeList className="max-h-[calc(86vh-5.25rem)] overflow-y-auto booking-hide-scrollbar px-5 pb-8 pt-1">
        <FormField label="Dia"><BarberDatePicker value={date} onChange={setDate} primary={primary} /></FormField>
        <FormField label="Horário"><input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></FormField>
        <FormField label="Cliente">
          <SearchableDropdown
            value={clientId}
            options={clientOptions}
            onChange={setClientId}
            placeholder="Selecionar cliente"
            searchPlaceholder="Buscar cliente..."
            primary={primary}
          />
        </FormField>
        <FormField label="Sessões">
          <div className="space-y-3">
            {activeSubscription && (
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-2.5">
                <p className="text-xs font-black text-emerald-200">Cota ativa: {activeSubscription.plan?.name || 'Projeto ativo'}</p>
                <p className="mt-1 text-[11px] font-semibold text-emerald-100/75">
                  {discountedServices.length
                    ? `${discountedServices.length} sessão${discountedServices.length > 1 ? 'ões' : ''} com desconto reconhecido.`
                    : 'Cota ativa, sem benefício nas sessões selecionadas.'}
                </p>
              </div>
            )}
            <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#171717] px-3 py-2.5">
              <Search size={16} className="shrink-0 text-neutral-500" />
              <input
                value={serviceQuery}
                onChange={(event) => setServiceQuery(event.target.value)}
                placeholder="Buscar sessão..."
                className="technician-dropdown-search-input min-w-0 flex-1 border-0 bg-transparent p-0 text-sm font-semibold text-white outline-none placeholder:text-neutral-500"
              />
            </div>
            {selectedServices.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {selectedServices.map((service: Service) => (
                  <button
                    key={service.id}
                    type="button"
                    onClick={() => toggleService(service.id)}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <span className="truncate">{service.name}</span>
                    <X size={12} className="shrink-0 text-neutral-400" />
                  </button>
                ))}
              </div>
            )}
            <div className="max-h-64 overflow-y-auto booking-hide-scrollbar rounded-xl border border-white/10 bg-[#111111] p-1">
              {filteredServices.map((service: Service) => {
                const selected = serviceIds.includes(service.id);
                const discount = getServiceSubscriptionDiscount(activeSubscription, service.id);
                const finalPrice = service.price * (1 - discount / 100);
                return (
                  <button
                    key={service.id}
                    type="button"
                    onClick={() => toggleService(service.id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left transition-colors ${selected ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'}`}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border"
                      style={{ borderColor: selected ? primary : 'rgba(255,255,255,0.14)', background: selected ? `${primary}22` : 'transparent', color: selected ? primary : '#737373' }}
                    >
                      {selected && <Check size={15} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-black text-white">{service.name}</span>
                      <span className="mt-1 block text-xs font-semibold text-neutral-400">
                        {service.duration || 30} min
                        {discount > 0 ? ` · Cota -${discount}%` : ''}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-xs font-black text-white">
                      {discount > 0 && <span className="block text-[11px] font-semibold text-neutral-500 line-through">{money(service.price)}</span>}
                      {money(finalPrice)}
                    </span>
                  </button>
                );
              })}
              {!filteredServices.length && (
                <div className="px-4 py-6 text-center text-sm font-semibold text-neutral-500">
                  Nenhuma sessão encontrada.
                </div>
              )}
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.05] px-4 py-3">
              <div className="flex items-center justify-between text-xs font-bold text-neutral-400">
                <span>{serviceIds.length} sessão{serviceIds.length === 1 ? '' : 'ões'} · {totalDuration || 0} min</span>
                <span>{subtotal > finalTotal ? <span className="mr-2 text-neutral-500 line-through">{money(subtotal)}</span> : null}{money(finalTotal)}</span>
              </div>
            </div>
          </div>
        </FormField>
        <button onClick={() => onSave({ date, time, clientId, serviceIds })} disabled={!date || !clientId || serviceIds.length === 0} className="mt-5 w-full rounded-2xl px-4 py-4 font-black text-slate-950 disabled:opacity-40" style={{ background: primary }}>Salvar agendamento</button>
      </ScrollFadeList>
    </div>
  );
}

function BreakSheet({ primary, memberId, workSchedules = [], workScheduleExceptions = [], events = [], requestTick, onClose, onSave }: any) {
  const todayKey = toDateKey();
  const [date, setDate] = useState(todayKey);
  const [viewDate, setViewDate] = useState(() => parseDateKey(todayKey));
  const [periodo, setPeriodo] = useState<'manha' | 'tarde'>('manha');
  const [selectedTimes, setSelectedTimes] = useState<string[]>([]);
  const [reason, setReason] = useState('Folga');
  const [saving, setSaving] = useState(false);
  const calendarMonth = viewDate.getMonth();
  const calendarYear = viewDate.getFullYear();
  const firstDay = new Date(calendarYear, calendarMonth, 1).getDay();
  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
  const availableSlots = buildBookingSlots(date, workSchedules, events, 30, 30, workScheduleExceptions, memberId);
  const displaySlots = availableSlots.filter((slot) => periodo === 'manha' ? timeToMinutes(slot.time) < 12 * 60 : timeToMinutes(slot.time) >= 12 * 60);
  const canSave = selectedTimes.length > 0 && !saving;

  useEffect(() => {
    setDate(todayKey);
    setViewDate(parseDateKey(todayKey));
    setPeriodo('manha');
    setSelectedTimes([]);
    setReason('Folga');
    setSaving(false);
  }, [requestTick, todayKey]);

  const toggleTime = (slotTime: string) => {
    setSelectedTimes((current) => current.includes(slotTime)
      ? current.filter((item) => item !== slotTime)
      : [...current, slotTime].sort((a, b) => timeToMinutes(a) - timeToMinutes(b)));
  };

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await onSave({ date, times: selectedTimes, duration: 30, reason: reason.trim() || 'Folga' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto booking-hide-scrollbar px-5 pb-6">
        <div className="mx-auto flex min-h-full w-full max-w-[400px] flex-col justify-center py-5">
          <div className="mb-3 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/10 text-white active:scale-95"
              aria-label="Fechar"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <h3 className="mb-3 text-center text-lg font-bold" style={{ color: primary }}>Data da folga</h3>
        <div className="mb-3 flex items-center justify-between px-2">
          <button
            onClick={() => {
              const previous = new Date(calendarYear, calendarMonth - 1, 1);
              const currentMonth = new Date(parseDateKey(todayKey).getFullYear(), parseDateKey(todayKey).getMonth(), 1);
              if (previous >= currentMonth) setViewDate(previous);
            }}
            className="p-1"
            aria-label="Mês anterior"
          >
            <ChevronLeft className="h-5 w-5 text-white" />
          </button>
          <span className="text-base font-bold text-white">{MONTHS_PT[calendarMonth]} {calendarYear}</span>
          <button onClick={() => setViewDate(new Date(calendarYear, calendarMonth + 1, 1))} className="p-1" aria-label="Próximo mês">
            <ChevronRight className="h-5 w-5 text-white" />
          </button>
        </div>

        <div className="booking-calendar-grid mb-1">
          {WEEKDAYS_PT.map((day) => <span key={day} className="text-xs font-semibold" style={{ color: primary }}>{day}</span>)}
        </div>

        <div className="booking-calendar-grid mb-4">
          {Array.from({ length: firstDay }).map((_, index) => <span key={`empty-${index}`} />)}
          {Array.from({ length: daysInMonth }).map((_, index) => {
            const day = index + 1;
            const dateKey = toDateKey(new Date(calendarYear, calendarMonth, day));
            const available = dateKey >= todayKey && !!getScheduleForDate(workSchedules, dateKey, workScheduleExceptions, memberId);
            const active = date === dateKey;
            const isToday = dateKey === todayKey;
            return (
              <div
                key={dateKey}
                onClick={() => {
                  if (!available) return;
                  setDate(dateKey);
                  setSelectedTimes([]);
                  setPeriodo('manha');
                }}
                className={`booking-calendar-day ${available ? '' : 'unavailable'} ${isToday ? 'today' : ''}`}
                style={{
                  backgroundColor: active ? primary : available ? '#374151' : 'transparent',
                  color: active ? '#111' : available ? '#fff' : '#6b7280',
                  fontWeight: active ? 700 : 500,
                  cursor: available ? 'pointer' : 'not-allowed',
                  borderColor: isToday && !active ? primary : 'transparent',
                  width: 34,
                  height: 34,
                  fontSize: '0.875rem',
                }}
              >
                {day}
              </div>
            );
          })}
        </div>

        <h3 className="mb-1 text-center text-sm font-bold tracking-wide text-white">Escolha os horários de bloqueio</h3>
        <p className="mb-3 text-center text-xs font-semibold text-neutral-500">Toque em mais de um horário para bloquear vários períodos.</p>
        <div className="relative mb-4 flex overflow-hidden rounded-full" style={{ backgroundColor: 'rgba(255,255,255,0.06)', padding: 3, border: '1px solid rgba(255,255,255,0.08)' }}>
          <div
            className="absolute bottom-[3px] top-[3px] rounded-full transition-all duration-300"
            style={{
              width: 'calc(50% - 3px)',
              left: periodo === 'manha' ? 3 : 'calc(50%)',
              backgroundColor: primary,
              boxShadow: `0 0 16px ${primary}44, 0 2px 8px rgba(0,0,0,0.3)`,
              transitionTimingFunction: 'cubic-bezier(0.25, 0.8, 0.25, 1)',
            }}
          />
          {(['manha', 'tarde'] as const).map((item) => (
            <button
              key={item}
              onClick={() => setPeriodo(item)}
              className="relative z-10 flex-1 rounded-full py-2 text-sm font-semibold transition-all duration-200"
              style={{ color: periodo === item ? '#111' : 'rgba(255,255,255,0.45)', background: 'transparent' }}
            >
              {item === 'manha' ? 'Manhã' : 'Tarde'}
            </button>
          ))}
        </div>

        <div className="booking-scrollbar grid max-h-40 grid-cols-4 gap-2 overflow-y-auto" style={{ animation: 'slotsFadeIn 0.25s ease-out both' }}>
          {displaySlots.length > 0 ? displaySlots.map((slot, index) => {
            const selected = selectedTimes.includes(slot.time);
            return (
              <button
                key={slot.time}
                onClick={() => toggleTime(slot.time)}
                className="booking-time-slot-elegant cursor-pointer rounded-xl p-2.5 text-center"
                style={{
                  animationDelay: `${index * 30}ms`,
                  border: selected ? `1px solid ${primary}` : undefined,
                  background: selected ? `${primary}26` : undefined,
                  color: selected ? primary : undefined,
                }}
              >
                <span className="text-sm font-medium">{slot.time}</span>
              </button>
            );
          }) : (
            <p className="col-span-4 py-4 text-center text-sm text-gray-500" style={{ fontStyle: 'italic' }}>Não há horários livres para este período.</p>
          )}
        </div>
        {selectedTimes.length > 0 && (
          <p className="mt-3 text-center text-xs font-bold" style={{ color: primary }}>
            {selectedTimes.length} horário{selectedTimes.length === 1 ? '' : 's'} selecionado{selectedTimes.length === 1 ? '' : 's'}
          </p>
        )}

          <label className="mt-5 block">
            <span className="mb-2 block text-xs font-black uppercase tracking-wide text-neutral-500">Motivo</span>
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Ex.: compromisso pessoal, intervalo, manutenção..."
              className="h-12 w-full min-w-0 rounded-2xl border border-white/10 bg-white/[0.06] px-4 text-sm font-semibold text-white outline-none transition placeholder:text-neutral-600 focus:border-white/20"
            />
          </label>

          <button
            onClick={handleSave}
            disabled={!canSave}
            className="mt-5 w-full rounded-2xl px-4 py-4 font-black text-slate-950 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-neutral-600"
            style={canSave ? { background: primary, boxShadow: `0 0 24px ${primary}40` } : undefined}
          >
            {saving ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : 'Criar folga'}
          </button>
        </div>
      </div>
    </div>
  );
}

function TaskDetailsSheet({ task, primary, onClose, onSave, onToggle }: any) {
  const [notes, setNotes] = useState(task.notes || '');
  const [pendingReason, setPendingReason] = useState(task.pendingReason || '');
  const history = normalizeTaskHistory(task.history);
  const systemHistory: PersonalTaskHistoryEntry[] = [
    { id: `created-${task.id}`, type: 'created', text: 'Tarefa criada.', createdAt: task.createdAt },
    ...(task.completedAt ? [{ id: `completed-${task.id}`, type: 'completed' as const, text: 'Tarefa concluída.', createdAt: task.completedAt }] : []),
  ];
  const mergedHistory = [...history, ...systemHistory]
    .filter((entry, index, list) => list.findIndex((item) => item.type === entry.type && item.text === entry.text && item.createdAt === entry.createdAt) === index)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return (
    <div className="p-5">
      <SheetTitle title="Detalhes da tarefa" onClose={onClose} />
      <div className="mb-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">{task.completed ? 'Concluída' : 'Pendente'}</p>
        <h3 className="mt-1 text-base font-black leading-6 text-white">{task.text}</h3>
        <p className="mt-1 text-xs text-neutral-500">Criada em {new Date(task.createdAt).toLocaleDateString('pt-BR')}</p>
      </div>

      <FormField label="Observação">
        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={3}
          placeholder="Ex: cliente pediu para confirmar antes, falta produto, combinar com recepção..."
          className="min-h-24 w-full resize-none rounded-xl border border-white/10 bg-[#171717] px-4 py-3 text-sm font-semibold leading-6 text-white outline-none placeholder:text-neutral-500 focus:border-white/20"
        />
      </FormField>

      <FormField label="Motivo para manter pendente">
        <textarea
          value={pendingReason}
          onChange={(event) => setPendingReason(event.target.value)}
          rows={3}
          placeholder="Ex: aguardando resposta do cliente, falta confirmar pagamento, depende do admin..."
          className="min-h-24 w-full resize-none rounded-xl border border-white/10 bg-[#171717] px-4 py-3 text-sm font-semibold leading-6 text-white outline-none placeholder:text-neutral-500 focus:border-white/20"
        />
      </FormField>

      <div className="mt-4">
        <p className="mb-3 text-xs font-bold uppercase tracking-wide text-neutral-500">Histórico</p>
        <div className="space-y-2">
          {mergedHistory.map((entry) => (
            <div key={entry.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
              <p className="text-sm font-bold leading-5 text-neutral-100">{entry.text}</p>
              <p className="mt-1 text-[11px] font-semibold text-neutral-500">{new Date(entry.createdAt).toLocaleString('pt-BR')}</p>
            </div>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onSave({ notes, pendingReason })}
        className="mt-5 w-full rounded-2xl px-4 py-4 font-black text-slate-950"
        style={{ background: primary }}
      >
        Salvar detalhes
      </button>
      <button
        type="button"
        onClick={onToggle}
        className="mt-3 w-full rounded-2xl bg-white/10 px-4 py-4 font-black text-white"
      >
        {task.completed ? 'Reabrir como pendente' : 'Concluir tarefa'}
      </button>
    </div>
  );
}

function CashSheet({ mode, primary, session, currentTotal, onClose, onSave }: any) {
  const [amount, setAmount] = useState(mode === 'close' ? currentTotal : 0);
  const [type, setType] = useState<'deposit' | 'withdrawal' | 'adjustment'>('deposit');
  const [description, setDescription] = useState('');
  const title = mode === 'open' ? 'Abrir caixa' : mode === 'close' ? 'Fechar caixa' : 'Movimentar caixa';
  const movementTypeOptions = [
    { value: 'deposit', label: 'Lançamento' },
    { value: 'withdrawal', label: 'Sangria' },
    { value: 'adjustment', label: 'Ajuste' },
  ];
  return (
    <div className="p-5">
      <SheetTitle title={title} onClose={onClose} />
      {mode === 'movement' && (
        <FormField label="Tipo">
          <SearchableDropdown
            value={type}
            options={movementTypeOptions}
            onChange={(value) => setType(value as any)}
            placeholder="Selecionar tipo"
            searchPlaceholder="Buscar tipo..."
            primary={primary}
          />
        </FormField>
      )}
      <FormField label={mode === 'close' ? 'Valor contado' : 'Valor'}>
        <input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
      </FormField>
      <FormField label="Observação">
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder={mode === 'movement' ? 'Motivo do lançamento' : 'Opcional'} />
      </FormField>
      {session && <p className="mt-2 text-sm text-slate-400">Esperado agora: {money(currentTotal)}</p>}
      <button onClick={() => onSave({ amount, type, description })} className="mt-5 w-full rounded-2xl px-4 py-4 font-black text-slate-950" style={{ background: primary }}>{title}</button>
    </div>
  );
}

// Same scroll-aware fade strategy used by the public booking app modals.
function ScrollFadeList({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [mask, setMask] = useState('none');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const update = () => {
      const { scrollTop, scrollHeight, clientHeight } = el;
      const canScroll = scrollHeight > clientHeight + 2;
      if (!canScroll) {
        setMask('none');
        return;
      }

      const top = scrollTop > 4;
      const bottom = scrollTop + clientHeight < scrollHeight - 4;
      if (top && bottom) setMask('linear-gradient(to bottom, transparent, black 32px, black calc(100% - 32px), transparent)');
      else if (top) setMask('linear-gradient(to bottom, transparent, black 32px)');
      else if (bottom) setMask('linear-gradient(to bottom, black calc(100% - 32px), transparent)');
      else setMask('none');
    };

    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, [children]);

  return (
    <div
      ref={ref}
      className={className}
      style={{ WebkitMaskImage: mask, maskImage: mask }}
    >
      {children}
    </div>
  );
}

type SearchableDropdownOption = {
  value: string;
  label: string;
  meta?: string;
};

type FloatingDropdownRect = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'top' | 'bottom';
};

function cssLengthToPixels(value: string) {
  const numeric = parseFloat(value);
  if (!Number.isFinite(numeric)) return 256;
  if (value.endsWith('rem')) {
    const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    return numeric * rootFontSize;
  }
  return numeric;
}

type FloatingPanelRect = {
  top: number;
  left: number;
  width: number;
  placement: 'top' | 'bottom';
};

function BarberDatePicker({
  value,
  onChange,
  primary,
}: {
  value: string;
  onChange: (value: string) => void;
  primary: string;
}) {
  const [open, setOpen] = useState(false);
  const [viewDate, setViewDate] = useState(() => parseDateKey(value || toDateKey()));
  const [floatingRect, setFloatingRect] = useState<FloatingPanelRect | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const selected = value ? parseDateKey(value) : null;
  const todayKey = toDateKey();
  const selectedKey = value;
  const monthStart = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1);
  const startDate = new Date(monthStart);
  startDate.setDate(monthStart.getDate() - monthStart.getDay());
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = new Date(startDate);
    day.setDate(startDate.getDate() + index);
    return day;
  });

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 12;
    const gap = 16;
    const width = Math.min(rect.width, window.innerWidth - viewportPadding * 2);
    const left = Math.min(Math.max(viewportPadding, rect.left), window.innerWidth - width - viewportPadding);
    const panelHeight = 404;
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
    const spaceAbove = rect.top - viewportPadding;
    const placement: FloatingPanelRect['placement'] = spaceBelow < panelHeight && spaceAbove > spaceBelow ? 'top' : 'bottom';
    const top = placement === 'top'
      ? Math.max(viewportPadding, rect.top - panelHeight - gap)
      : Math.min(rect.bottom + gap, window.innerHeight - panelHeight - viewportPadding);
    setFloatingRect({ top, left, width, placement });
  }, []);

  useEffect(() => {
    if (!value) return;
    setViewDate(parseDateKey(value));
  }, [value]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  const chooseDate = (date: Date) => {
    onChange(toDateKey(date));
    setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          updatePosition();
          setOpen((current) => !current);
        }}
        className="flex w-full items-center justify-between gap-3 rounded-[10px] border border-white/10 bg-[#171717] px-4 py-3.5 text-left text-[0.95rem] font-bold text-[#f5f5f5] outline-none transition-colors active:bg-white/[0.06]"
        aria-expanded={open}
      >
        <span className="min-w-0 flex-1 truncate">{formatDateKey(value)}</span>
        <CalendarDays size={18} className="shrink-0 text-neutral-400" />
      </button>

      {open && floatingRect && createPortal(
        <div
          ref={panelRef}
          className={`technician-calendar-panel fixed z-[95] overflow-hidden rounded-2xl border border-white/10 bg-[#101010] p-3 shadow-2xl shadow-black/50 ring-1 ring-white/5 ${floatingRect.placement === 'top' ? 'technician-calendar-panel-up' : ''}`}
          style={{ top: floatingRect.top, left: floatingRect.left, width: floatingRect.width } as React.CSSProperties}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1))}
              className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.06] text-neutral-300 active:bg-white/[0.1]"
              aria-label="Mês anterior"
            >
              <ChevronLeft size={18} />
            </button>
            <div className="min-w-0 flex-1 text-center">
              <p className="truncate text-sm font-black capitalize text-white">{formatMonthTitle(viewDate)}</p>
              {selected && <p className="mt-0.5 text-[11px] font-semibold text-neutral-500">{selected.toLocaleDateString('pt-BR', { weekday: 'long' })}</p>}
            </div>
            <button
              type="button"
              onClick={() => setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1))}
              className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.06] text-neutral-300 active:bg-white/[0.1]"
              aria-label="Próximo mês"
            >
              <ChevronRight size={18} />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-black uppercase text-neutral-500">
            {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((weekday, index) => (
              <span key={`${weekday}-${index}`} className="py-1">{weekday}</span>
            ))}
          </div>

          <div className="mt-1.5 grid grid-cols-7 gap-1.5">
            {days.map((day) => {
              const key = toDateKey(day);
              const isSelected = key === selectedKey;
              const isToday = key === todayKey;
              const inCurrentMonth = day.getMonth() === viewDate.getMonth();
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => chooseDate(day)}
                  className={`relative flex h-10 items-center justify-center rounded-lg text-sm font-black transition-colors active:scale-95 ${
                    inCurrentMonth ? 'text-white' : 'text-neutral-600'
                  } ${isSelected ? 'text-slate-950' : 'hover:bg-white/[0.07]'}`}
                  style={isSelected ? { background: primary } : undefined}
                >
                  {day.getDate()}
                  {isToday && !isSelected && (
                    <span className="absolute bottom-1 h-1 w-1 rounded-full" style={{ background: primary }} />
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={() => onChange('')}
              className="rounded-lg px-3 py-2 text-xs font-black text-neutral-400 active:bg-white/[0.06]"
            >
              Limpar
            </button>
            <button
              type="button"
              onClick={() => chooseDate(new Date())}
              className="rounded-lg px-3 py-2 text-xs font-black"
              style={{ color: primary }}
            >
              Hoje
            </button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

function SearchableDropdown({
  value,
  options,
  onChange,
  placeholder,
  searchPlaceholder,
  primary,
  listMaxHeight = '16rem',
}: {
  value: string;
  options: SearchableDropdownOption[];
  onChange: (value: string) => void;
  placeholder: string;
  searchPlaceholder: string;
  primary: string;
  listMaxHeight?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [floatingRect, setFloatingRect] = useState<FloatingDropdownRect | null>(null);
  const selected = options.find((option) => option.value === value);
  const normalizedQuery = query.trim().toLowerCase();
  const filteredOptions = normalizedQuery
    ? options.filter((option) => `${option.label} ${option.meta || ''}`.toLowerCase().includes(normalizedQuery))
    : options;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const viewportPadding = 12;
    const gap = 8;
    const searchAreaHeight = 68;
    const rect = trigger.getBoundingClientRect();
    const availableWidth = window.innerWidth - viewportPadding * 2;
    const width = Math.min(rect.width, availableWidth);
    const left = Math.min(Math.max(viewportPadding, rect.left), window.innerWidth - width - viewportPadding);
    const preferredHeight = cssLengthToPixels(listMaxHeight) + searchAreaHeight;
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
    const spaceAbove = rect.top - viewportPadding;
    const placement: FloatingDropdownRect['placement'] = spaceBelow < preferredHeight && spaceAbove > spaceBelow ? 'top' : 'bottom';
    const availableHeight = placement === 'top' ? spaceAbove - gap : spaceBelow - gap;
    const maxHeight = Math.max(160, Math.min(preferredHeight, availableHeight));
    const top = placement === 'top'
      ? Math.max(viewportPadding, rect.top - maxHeight - gap)
      : Math.min(rect.bottom + gap, window.innerHeight - maxHeight - viewportPadding);

    setFloatingRect({ top, left, width, maxHeight, placement });
  }, [listMaxHeight]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    updatePosition();

    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          if (!open) updatePosition();
          setOpen((current) => !current);
        }}
        className="flex w-full items-center justify-between gap-3 rounded-[10px] border border-white/10 bg-[#171717] px-4 py-3.5 text-left text-[0.95rem] font-bold text-[#f5f5f5] outline-none transition-colors active:bg-white/[0.06]"
        aria-expanded={open}
      >
        <span className={`min-w-0 flex-1 truncate ${selected ? 'text-[#f5f5f5]' : 'text-neutral-500'}`}>
          {selected ? selected.label : placeholder}
          {selected?.meta && <span className="ml-2 font-semibold text-neutral-400">{selected.meta}</span>}
        </span>
        <ChevronDown size={18} className={`shrink-0 text-neutral-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && floatingRect && createPortal(
        <div
          ref={panelRef}
          className={`technician-dropdown-panel fixed z-[90] overflow-hidden rounded-xl border border-white/10 bg-[#111111] shadow-2xl shadow-black/50 ring-1 ring-white/5 ${floatingRect.placement === 'top' ? 'technician-dropdown-panel-up' : ''}`}
          style={{
            top: floatingRect.top,
            left: floatingRect.left,
            width: floatingRect.width,
            maxHeight: floatingRect.maxHeight,
            '--technician-dropdown-list-height': `${Math.max(96, floatingRect.maxHeight - 68)}px`,
          } as React.CSSProperties}
        >
          <div className="border-b border-white/10 p-2">
            <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#171717] px-3 py-2.5">
              <Search size={16} className="shrink-0 text-neutral-500" />
              <input
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={searchPlaceholder}
                className="technician-dropdown-search-input min-w-0 flex-1 border-0 bg-transparent p-0 text-sm font-semibold text-white outline-none placeholder:text-neutral-500"
              />
            </div>
          </div>
          <div className="overflow-y-auto py-1 booking-hide-scrollbar" style={{ maxHeight: listMaxHeight }}>
            {filteredOptions.map((option) => {
              const active = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-bold text-white transition-colors hover:bg-white/[0.06] active:bg-white/[0.08]"
                  style={active ? { background: `${primary}18` } : undefined}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{option.label}</span>
                    {option.meta && <span className="mt-0.5 block text-xs font-semibold text-neutral-400">{option.meta}</span>}
                  </span>
                  {active && <Check size={16} className="shrink-0" style={{ color: primary }} />}
                </button>
              );
            })}
            {!filteredOptions.length && (
              <div className="px-4 py-6 text-center text-sm font-semibold text-neutral-500">
                Nenhum item encontrado.
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

function SheetTitle({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="mb-5 flex items-center justify-between">
      <h3 className="text-xl font-black">{title}</h3>
      <button onClick={onClose} className="rounded-full bg-white/10 p-2 text-slate-300"><X size={18} /></button>
    </div>
  );
}

function StickySheetTitle({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="sticky top-0 z-20 flex items-center justify-between px-5 pb-4 pt-5">
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[calc(100%+2rem)] bg-gradient-to-b from-[#0a0a0a] via-[#0a0a0a]/95 to-transparent" />
      <h3 className="text-xl font-black">{title}</h3>
      <button onClick={onClose} className="rounded-full bg-white/10 p-2 text-slate-300"><X size={18} /></button>
    </div>
  );
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-3 block">
      <span className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-400">{label}</span>
      <div className="technician-form-field">{children}</div>
    </div>
  );
}
