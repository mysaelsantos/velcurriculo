import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  ChevronLeft, ChevronRight, Calendar as CalendarIcon, Clock, Plus, X, Lock,
  User, Trash2, History, PenTool, GripVertical, AlertCircle,
  Users, Settings2, Loader2, CheckCircle2, DollarSign,
  Repeat, Mail, Phone, Gift, UserPlus, Search, PanelLeftClose, PanelLeft,
  Bell, Palette, Eye, MessageCircle, Zap, Globe, Shield, LayoutGrid, Timer,
  Crown, Tag, BadgePercent
} from 'lucide-react';
import { CalendarEvent, CalendarRescheduleRequest, EventType, TeamMember, Service, WorkSchedule, AgendaSettings, Client, Subscription, PlanServiceRule } from '../types';
import { safeParseJsonArray } from '../lib/utils';
import { BOOKING_CHANNEL_LABELS, normalizeBookingChannel } from '../lib/studioCommissionEngine';
import { useConfirm } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import { saveCalendarEvent, deleteCalendarEvent, getWorkSchedules, saveAppSettings, saveClient, createComandaFromAppointment, saveComanda, deleteSubscriptionUsageLogByItem, incrementSubscriptionUses, splitServiceFromEvent, mergeGroupedEvents, addServiceToEvent } from '../lib/dataService';
import { supabase } from '../lib/supabase';
import { getRealtimeRow, removeById, upsertById } from '../lib/realtimeSync';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { useSelectedUnit } from '../context/UnitContext';
import { usePermissions } from '../hooks/usePermissions';
import { HistoryModal, eventToHistoryItem } from '../components/HistoryModal';
import { CustomDropdown } from '../components/CustomDropdown';
import {
  DndContext, DragOverlay, useSensor, useSensors, PointerSensor,
  type DragStartEvent, type DragEndEvent
} from '@dnd-kit/core';
import {
  AgendaEventContextMenu, DraggableCard, DroppableSlot, DraggableServiceSlot,
  SLOT_INTERVAL, monthNames, weekDays, STATUS_OPTIONS,
  buildTimeOptions, buildHourLabels, getMinutes, addMinutes, formatNavDate, isSameDay
} from '../components/agenda';
import type { AgendaEventContextMenuPosition } from '../components/agenda';

// â”€â”€ Types â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
type ViewMode = 'day' | 'week' | 'month';

interface AgendaProps {
  currentUser: TeamMember | null;
}

const mapRealtimeCalendarEvent = (row: any): CalendarEvent => {
  const eventDate = row.date ? new Date(row.date) : new Date();
  return {
    id: row.id,
    title: row.title,
    type: String(row.type || 'appointment').toLowerCase() as CalendarEvent['type'],
    startTime: row.startTime,
    endTime: row.endTime,
    date: eventDate.getDate(),
    month: eventDate.getMonth(),
    year: eventDate.getFullYear(),
    client: row.clientName || row.client || undefined,
    observation: row.observation || undefined,
    color: row.color || undefined,
    technicianId: row.technicianId || row.barberId || undefined,
    technicianName: row.technicianName || row.barberName || undefined,
    serviceId: row.serviceId || undefined,
    serviceName: row.serviceName || undefined,
    serviceIds: Array.isArray(row.serviceIds) ? row.serviceIds : safeParseJsonArray<string>(row.serviceIds),
    serviceSlots: row.serviceSlots ? (Array.isArray(row.serviceSlots) ? row.serviceSlots : safeParseJsonArray(row.serviceSlots)) : undefined,
    duration: row.duration ? Number(row.duration) : undefined,
    unitId: row.unitId || undefined,
    source: row.source || 'manual',
    status: row.status || 'confirmed',
    groupId: row.groupId || undefined,
    originalStartTime: row.originalStartTime || undefined,
    originalEndTime: row.originalEndTime || undefined,
    lastModifiedBy: row.lastModifiedBy || undefined,
    lastModifiedByName: row.lastModifiedByName || undefined,
    comandaId: row.comandaId || undefined,
    clientId: row.clientId || undefined,
    clientName: row.clientName || undefined,
    finalPrice: row.finalPrice != null ? Number(row.finalPrice) : undefined,
    rating: row.rating != null ? Number(row.rating) : undefined,
    ratingComment: row.ratingComment || undefined,
    usedReferralCredit: row.usedReferralCredit || false,
    projectId: row.projectId || undefined,
    projectSessionId: row.projectSessionId || undefined,
    bookingChannel: normalizeBookingChannel(row.bookingChannel),
  };
};

const toAgendaDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const mapCalendarRescheduleRequest = (row: any): CalendarRescheduleRequest => ({
  ...row,
  requestedServiceSlots: Array.isArray(row.requestedServiceSlots) ? row.requestedServiceSlots : safeParseJsonArray(row.requestedServiceSlots),
  status: row.status || 'pending',
  createdAt: row.createdAt || new Date().toISOString(),
});

const sortAgendaEvents = (a: CalendarEvent, b: CalendarEvent) => {
  const toTime = (event: CalendarEvent) => {
    const [hour = 0, minute = 0] = String(event.startTime || '00:00').split(':').map(Number);
    return new Date(event.year, event.month, event.date, hour, minute).getTime();
  };
  return toTime(b) - toTime(a);
};


// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// â–ˆâ–ˆ  AGENDA COMPONENT  â–ˆâ–ˆ
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
export const Agenda: React.FC<AgendaProps> = ({ currentUser }) => {
  const {
    setCalendarEvents, refresh,
    permissions: contextPermissions, setComandas
  } = useAppData();
  const {
    filteredCalendarEvents: events, filteredClients: contextClients,
    filteredMembers: members, filteredServices: services,
    filteredComandas: comandas, selectedUnitId,
    filteredSubscriptions: subscriptions
  } = useFilteredData();



  // â”€â”€ Subscriber Map (O(1) lookup by clientId) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const subscriberMap = useMemo(() => {
    const map: Record<string, Subscription> = {};
    const now = new Date();
    subscriptions.forEach(s => {
      // Active subscriptions always qualify
      // Cancelled/paused subscriptions still qualify if endDate is in the future (soft cancel — paid period still active)
      const isActive = s.status === 'active';
      const isSoftCancel = (s.status === 'cancelled' || s.status === 'paused') && s.endDate && new Date(s.endDate) > now;
      if (isActive || isSoftCancel) {
        // Prefer active over cancelled if client has multiple
        if (!map[s.clientId] || (isActive && map[s.clientId].status !== 'active')) {
          map[s.clientId] = s;
        }
      }
    });
    return map;
  }, [subscriptions]);
  const [inlineClients, setInlineClients] = useState<Client[]>([]);
  const clients = useMemo(() => [...contextClients, ...inlineClients], [contextClients, inlineClients]);
  const { isAdminOrManager } = usePermissions(currentUser, contextPermissions);
  const isAdmin = isAdminOrManager;

  // â”€â”€ State â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const [view, setView] = useState<ViewMode>('day');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [splitMode, setSplitMode] = useState(false);
  const [workSchedules, setWorkSchedules] = useState<WorkSchedule[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [rescheduleRequests, setRescheduleRequests] = useState<CalendarRescheduleRequest[]>([]);
  const [reviewingRescheduleId, setReviewingRescheduleId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const timeColRef = useRef<HTMLDivElement>(null);
  const gridBodyRef = useRef<HTMLDivElement>(null);
  const [timeSpacerH, setTimeSpacerH] = useState(0);

  // Zoom state (50-200%, persisted in sessionStorage)
  const [zoomLevel, setZoomLevel] = useState<number>(() => {
    try { return Number(sessionStorage.getItem('agenda_zoom')) || 100; } catch { return 100; }
  });
  const handleZoom = useCallback((delta: number) => {
    setZoomLevel(prev => {
      const next = Math.min(200, Math.max(50, prev + delta));
      try { sessionStorage.setItem('agenda_zoom', String(next)); } catch {}
      return next;
    });
  }, []);

  // Sidebar state
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarCalDate, setSidebarCalDate] = useState(new Date());
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarContextMenu, setSidebarContextMenu] = useState<{ event: CalendarEvent; position: AgendaEventContextMenuPosition } | null>(null);

  // â”€â”€ Agenda Settings (from appSettings or defaults) â”€â”€â”€â”€â”€â”€â”€â”€
  const { settings: systemSettings } = useAppData();
  const defaultAgendaSettings: AgendaSettings = {
    startHour: 7, endHour: 21, slotInterval: 30, bufferMinutes: 0,
    allowOverbooking: false, autoAssignTechnician: false,
    requireService: true, requireClient: false,
    showBreakTime: true, showOffDays: true, weekStartsOnMonday: false,
    defaultDuration: 30, reminderMinutes: 0, autoConfirmOnline: false,
    colorByStatus: false, compactView: false, whatsappReminder: false,
    onlineBooking: { enabled: false, leadTimeMinutes: 60, maxAdvanceDays: 30, cancellationMinutes: 120, requireDeposit: false },
  };
  const [agendaSettings, setAgendaSettings] = useState<AgendaSettings>(() => ({
    ...defaultAgendaSettings,
    ...((systemSettings as any)?.agenda || {}),
  }));

  // ——— Dynamic Grid Constants (react to agendaSettings + zoom) ————————————————
  const START_HOUR = agendaSettings.startHour;
  const END_HOUR = agendaSettings.endHour;
  const BASE_SLOT_HEIGHT = agendaSettings.compactView ? 40 : 56;
  const SLOT_HEIGHT = Math.round(BASE_SLOT_HEIGHT * (zoomLevel / 100));
  const HOUR_HEIGHT = SLOT_HEIGHT * (60 / SLOT_INTERVAL);
  const TIME_OPTIONS = useMemo(() => buildTimeOptions(START_HOUR, END_HOUR), [START_HOUR, END_HOUR]);
  const HOUR_LABELS = useMemo(() => buildHourLabels(START_HOUR, END_HOUR), [START_HOUR, END_HOUR]);

  // Fetch work schedules on mount
  useEffect(() => {
    getWorkSchedules().then(setWorkSchedules).catch(() => { });
  }, []);

  useEffect(() => {
    const calendarChannel = supabase
      .channel('admin-agenda-calendar-events-hot')
      .on(
        'postgres_changes' as any,
        { event: '*', schema: 'public', table: 'calendar_events' },
        (payload: any) => {
          const row = getRealtimeRow(payload);
          if (!row?.id) {
            refresh(true);
            return;
          }

          setCalendarEvents((current) => (
            payload?.eventType === 'DELETE'
              ? removeById(current, row.id)
              : upsertById(current, mapRealtimeCalendarEvent(row), sortAgendaEvents)
          ));
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR') {
          console.warn('[Realtime] Agenda calendar_events channel unavailable.');
          supabase.removeChannel(calendarChannel);
        }
      });

    const schedulesChannel = supabase
      .channel('admin-agenda-work-schedules-hot')
      .on(
        'postgres_changes' as any,
        { event: '*', schema: 'public', table: 'work_schedules' },
        () => getWorkSchedules().then(setWorkSchedules).catch(() => {})
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR') {
          console.warn('[Realtime] Agenda work_schedules channel unavailable.');
          supabase.removeChannel(schedulesChannel);
        }
      });

    return () => {
      supabase.removeChannel(calendarChannel);
      supabase.removeChannel(schedulesChannel);
    };
  }, [refresh, setCalendarEvents]);

  const confirm = useConfirm();
  const toast = useToast();

  const loadRescheduleRequests = useCallback(async () => {
    const { data, error } = await supabase
      .from('calendar_reschedule_requests')
      .select('*')
      .eq('status', 'pending')
      .order('createdAt', { ascending: true })
      .limit(20);
    if (error) {
      if (!/schema cache|Could not find|relation .* does not exist/i.test(error.message || '')) {
        console.warn('[Agenda] calendar_reschedule_requests unavailable:', error);
      }
      setRescheduleRequests([]);
      return;
    }
    setRescheduleRequests((data || []).map(mapCalendarRescheduleRequest));
  }, []);

  useEffect(() => {
    loadRescheduleRequests();
    const channel = supabase
      .channel('admin-agenda-reschedule-requests')
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'calendar_reschedule_requests' }, loadRescheduleRequests)
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR') {
          console.warn('[Realtime] Agenda calendar_reschedule_requests channel unavailable.');
          supabase.removeChannel(channel);
        }
      });
    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadRescheduleRequests]);

  // Current time for live indicator
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  // Scroll to 8am on mount
  useEffect(() => {
    if (scrollRef.current && view !== 'month') {
      const scrollToMin = Math.max(0, (8 - START_HOUR) * HOUR_HEIGHT - 16);
      scrollRef.current.scrollTop = scrollToMin;
      // Also sync time column
      const timeBody = timeColRef.current?.lastElementChild as HTMLElement | null;
      if (timeBody) timeBody.scrollTop = scrollToMin;
    }
  }, [view]);

  // Sync time column vertical scroll with main grid + compute spacer
  useEffect(() => {
    const grid = scrollRef.current;
    const timeCol = timeColRef.current;
    const gridBody = gridBodyRef.current;
    if (!grid || !timeCol || view !== 'day') return;
    const timeBody = timeCol.lastElementChild as HTMLElement | null;
    if (!timeBody) return;

    // Compute spacer: both columns share the same CSS grid row, so timeCol.top ≈ gridColumn.top.
    // gridBody visual Y = grid.top + gridBody.offsetTop (inside scroll content)
    // timeLabel visual Y = timeCol.top + timeHeaderH + spacer
    // For alignment: grid.top + gridBody.offsetTop = timeCol.top + timeHeaderH + spacer
    // spacer = (grid.top - timeCol.top) + gridBody.offsetTop - timeHeaderH
    const computeSpacer = () => {
      if (!gridBody) return;
      const gridTop = grid.getBoundingClientRect().top;
      const timeColTop = timeCol.getBoundingClientRect().top;
      const timeHeaderH = (timeCol.firstElementChild as HTMLElement)?.offsetHeight ?? 33;
      const spacer = (gridTop - timeColTop) + gridBody.offsetTop - timeHeaderH;
      setTimeSpacerH(Math.max(0, spacer));
    };

    // Compute on first frame after render
    requestAnimationFrame(computeSpacer);

    // Re-compute when DOM changes (technicians loading, etc.) or window resizes
    const observer = new MutationObserver(() => requestAnimationFrame(computeSpacer));
    observer.observe(grid, { childList: true, subtree: true });
    const resizeObserver = new ResizeObserver(() => requestAnimationFrame(computeSpacer));
    resizeObserver.observe(grid);
    resizeObserver.observe(timeCol);

    const syncTimeCol = () => {
      timeBody.scrollTop = grid.scrollTop;
    };
    grid.addEventListener('scroll', syncTimeCol, { passive: true });
    return () => {
      grid.removeEventListener('scroll', syncTimeCol);
      observer.disconnect();
      resizeObserver.disconnect();
    };
  }, [view]);


  // Ctrl+Scroll zoom on the grid
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || view === 'month') return;
    const handler = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 10 : -10;
      handleZoom(delta);
    };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, [view, handleZoom]);

  // ——— Theme Tokens (semantic — no isDarkMode ternaries) —————————————————————

  // ——— Active technicians (role = technician, status = Active) ————————————————————————
  const activeTechnicians = useMemo(() =>
    members.filter(m => m.status === 'Active' && m.role === 'Technician'),
    [members]);

  const displayedBarbers = activeTechnicians;


  // ——— Form State —————————————————————————————————————————————————————————————
  const [formData, setFormData] = useState({
    title: '',
    type: 'appointment' as EventType,
    date: '',
    startTime: '09:00',
    endTime: '09:30',
    client: '',
    clientId: '',        // FK clients.id — source of truth for client resolution
    observation: '',
    technicianId: '',
    serviceId: '',       // backward compat — primary service
    selectedServices: [] as string[],  // multi-service IDs
    status: 'confirmed' as string,
    bookingChannel: 'walk_in',
  });

  const startTimeOptions = useMemo(() => (
    formData.startTime && !TIME_OPTIONS.includes(formData.startTime)
      ? [...TIME_OPTIONS, formData.startTime].sort((a, b) => getMinutes(a) - getMinutes(b))
      : TIME_OPTIONS
  ), [TIME_OPTIONS, formData.startTime]);
  const endTimeOptions = useMemo(() => (
    formData.endTime && !TIME_OPTIONS.includes(formData.endTime)
      ? [...TIME_OPTIONS, formData.endTime].sort((a, b) => getMinutes(a) - getMinutes(b))
      : TIME_OPTIONS
  ), [TIME_OPTIONS, formData.endTime]);

  // Inline new-client (only for Novo Agendamento)
  const [showNewClient, setShowNewClient] = useState(false);
  const [newClientData, setNewClientData] = useState({
    name: '', email: '', phone: '', birthday: '', gender: '' as string,
  });

  // Repeat booking (only for Novo Agendamento)
  const [repeatEnabled, setRepeatEnabled] = useState(false);
  const [repeatConfig, setRepeatConfig] = useState({
    frequency: 'weekly' as 'weekly' | 'biweekly' | 'monthly',
    count: 4,
  });

  // ── Intelligent Plan Discount Info ──────────────────────────────
  const clientPlanInfo = useMemo(() => {
    if (!formData.clientId) return null;
    const sub = subscriberMap[formData.clientId];
    if (!sub?.plan) return null;
    // subscriberMap already filters: active OR soft-cancelled with future endDate
    const plan = sub.plan;

    const planServices: PlanServiceRule[] = safeParseJsonArray(plan.planServices);
    const excludedProfessionals: string[] = safeParseJsonArray(plan.excludedProfessionals);
    const disabledDays: number[] = safeParseJsonArray(plan.disabledDays);
    const allowedUnitIds: string[] = safeParseJsonArray(plan.allowedUnitIds);

    // Restriction checks
    const technicianExcluded = formData.technicianId ? excludedProfessionals.includes(formData.technicianId) : false;
    const techName = technicianExcluded ? members.find(m => m.id === formData.technicianId)?.name : undefined;

    let dayDisabled = false;
    if (formData.date) {
      const d = new Date(formData.date + 'T12:00');
      dayDisabled = disabledDays.includes(d.getDay());
    }

    const unitOk = plan.unitScope === 'all' || allowedUnitIds.length === 0 ||
      allowedUnitIds.includes(selectedUnitId !== 'all' ? selectedUnitId : '');

    const usesThisMonth = sub.usesThisMonth || 0;
    const maxUses = plan.maxUsesPerMonth;
    const usesRemaining = maxUses ? Math.max(0, maxUses - usesThisMonth) : null;
    const nearLimit = usesRemaining !== null && usesRemaining <= 3 && usesRemaining > 0;
    const atLimit = usesRemaining !== null && usesRemaining === 0;

    // Build discount map: serviceId → discount%
    const discountMap: Record<string, number> = {};
    const discountBlocked = technicianExcluded || dayDisabled || !unitOk || atLimit;
    if (!discountBlocked) {
      for (const rule of planServices) {
        if (rule.serviceId && Number(rule.discount) > 0) {
          discountMap[rule.serviceId] = Number(rule.discount);
        }
      }
    }

    return {
      planName: plan.name,
      discountMap,
      technicianExcluded,
      technicianName: techName,
      dayDisabled,
      unitOk,
      usesThisMonth,
      maxUses,
      usesRemaining,
      nearLimit,
      atLimit,
      isBlocked: discountBlocked,
    };
  }, [formData.clientId, formData.technicianId, formData.date, subscriberMap, members, selectedUnitId]);

  // Computed: total duration and price from selected services (plan-aware)
  const selectedServiceDetails = useMemo(() => {
    const editingEvent = editingEventId ? events.find(ev => ev.id === editingEventId) : null;
    const quoteSlots = editingEvent?.serviceSlots && editingEvent.serviceSlots.length > 0 ? editingEvent.serviceSlots : null;
    if (editingEvent && quoteSlots) {
      const perService = quoteSlots
        .filter((slot: any) => !formData.selectedServices.length || formData.selectedServices.includes(slot.serviceId))
        .map((slot: any, index: number) => {
          const svc = services.find(s => s.id === slot.serviceId);
          const onlySlotPrice = quoteSlots.length === 1 && editingEvent.finalPrice != null ? Number(editingEvent.finalPrice) : undefined;
          const originalPrice = Number(slot.quotedPrice ?? onlySlotPrice ?? slot.adminPrice ?? svc?.price ?? 0);
          return {
            id: slot.serviceId || `${editingEvent.id}-${index}`,
            name: slot.serviceName || svc?.name || editingEvent.serviceName || 'Sessão',
            duration: Number(slot.duration) || Math.max(getMinutes(slot.endTime || editingEvent.endTime) - getMinutes(slot.startTime || editingEvent.startTime), 0) || 30,
            originalPrice,
            discountedPrice: originalPrice,
            discountPct: 0,
            lockedFromQuote: true,
          };
        });
      const slotDuration = perService.reduce((sum, item) => sum + item.duration, 0);
      const eventDuration = Number(editingEvent.duration) || Math.max(getMinutes(editingEvent.endTime) - getMinutes(editingEvent.startTime), 0) || slotDuration;
      const slotTotal = perService.reduce((sum, item) => sum + item.discountedPrice, 0);
      const eventTotal = editingEvent.finalPrice != null ? Number(editingEvent.finalPrice) : slotTotal;
      return {
        svcs: formData.selectedServices.map(id => services.find(s => s.id === id)).filter(Boolean) as typeof services,
        totalDuration: eventDuration || slotDuration,
        totalPrice: eventTotal,
        perService,
        totalDiscounted: eventTotal,
        totalSavings: 0,
        hasDiscount: false,
        lockedFromQuote: true,
      };
    }

    const svcs = formData.selectedServices.map(id => services.find(s => s.id === id)).filter(Boolean) as typeof services;
    const totalDuration = svcs.reduce((sum, s) => sum + (s.duration || 30), 0) + (agendaSettings.bufferMinutes || 0);
    const totalPrice = svcs.reduce((sum, s) => sum + (s.price || 0), 0);

    // Per-service discount info
    const perService = svcs.map(svc => {
      const discPct = clientPlanInfo?.discountMap[svc.id] || 0;
      const discountedPrice = discPct > 0 ? +(svc.price * (1 - discPct / 100)).toFixed(2) : svc.price;
      return { id: svc.id, name: svc.name, duration: svc.duration || 30, originalPrice: svc.price, discountedPrice, discountPct: discPct };
    });

    const totalDiscounted = perService.reduce((sum, s) => sum + s.discountedPrice, 0);
    const totalSavings = totalPrice - totalDiscounted;
    const hasDiscount = totalSavings > 0;

    return { svcs, totalDuration, totalPrice, perService, totalDiscounted, totalSavings, hasDiscount };
  }, [agendaSettings.bufferMinutes, clientPlanInfo, editingEventId, events, formData.selectedServices, services]);

  const isFormValid = useMemo(() => {
    if (!formData.date || !formData.startTime || !formData.endTime) return false;
    if (formData.type === 'blocked') return true;
    if (agendaSettings.requireService && formData.selectedServices.length === 0) return false;
    const hasClient = showNewClient ? !!newClientData.name.trim() : !!formData.client.trim();
    if (agendaSettings.requireClient && !hasClient) return false;
    return formData.title.trim() !== '' || formData.selectedServices.length > 0;
  }, [formData, agendaSettings.requireService, agendaSettings.requireClient, showNewClient, newClientData.name]);

  // Auto-fill endTime when services change
  useEffect(() => {
    const editingEvent = editingEventId ? events.find(ev => ev.id === editingEventId) : null;
    if (editingEvent?.serviceSlots?.length || editingEvent?.finalPrice != null) return;
    if (formData.selectedServices.length > 0) {
      const totalDur = selectedServiceDetails.totalDuration;
      const firstSvc = services.find(s => s.id === formData.selectedServices[0]);
      setFormData(prev => ({
        ...prev,
        title: prev.title || firstSvc?.name || '',
        endTime: addMinutes(prev.startTime, totalDur),
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData.selectedServices.length, services, editingEventId, events]);

  // ——— Validation: form end > start ———————————————————————————————————————————
  const isTimeValid = getMinutes(formData.endTime) > getMinutes(formData.startTime);

  // ——— Conflict Detection —————————————————————————————————————————————————————
  const conflictingEvents = useMemo(() => {
    if (!formData.technicianId || !formData.date || !formData.startTime || !formData.endTime) return [];
    const [y, m, d] = formData.date.split('-').map(Number);
    const formStart = getMinutes(formData.startTime);
    const formEnd = getMinutes(formData.endTime);
    return events.filter(ev => {
      if (editingEventId && ev.id === editingEventId) return false;
      if (ev.technicianId !== formData.technicianId) return false;
      if (ev.year !== y || ev.month !== m - 1 || ev.date !== d) return false;
      if (ev.status === 'cancelled' || ev.status === 'no_show') return false;
      const evStart = getMinutes(ev.startTime);
      const evEnd = getMinutes(ev.endTime);
      return formStart < evEnd && formEnd > evStart;
    });
  }, [formData.technicianId, formData.date, formData.startTime, formData.endTime, events, editingEventId]);

  // ——— Navigation —————————————————————————————————————————————————————————————
  const handlePrev = () => {
    const nd = new Date(currentDate);
    if (view === 'month') nd.setMonth(nd.getMonth() - 1);
    else if (view === 'week') nd.setDate(nd.getDate() - 7);
    else nd.setDate(nd.getDate() - 1);
    setCurrentDate(nd);
  };
  const handleNext = () => {
    const nd = new Date(currentDate);
    if (view === 'month') nd.setMonth(nd.getMonth() + 1);
    else if (view === 'week') nd.setDate(nd.getDate() + 7);
    else nd.setDate(nd.getDate() + 1);
    setCurrentDate(nd);
  };
  const handleReset = () => setCurrentDate(new Date());

  // ——— Modal Open —————————————————————————————————————————————————————————————
  const handleOpenModal = useCallback((event?: CalendarEvent, slotDate?: Date, slotTime?: string, barberId?: string) => {
    setShowNewClient(false);
    setRepeatEnabled(false);
    setRepeatConfig({ frequency: 'weekly', count: 4 });
    setNewClientData({ name: '', email: '', phone: '', birthday: '', gender: '' });

    if (event) {
      setEditingEventId(event.id);
      const year = event.year || new Date().getFullYear();
      const dateStr = new Date(year, event.month, event.date).toISOString().split('T')[0];
      setFormData({
        title: event.title,
        type: event.type,
        date: dateStr,
        startTime: event.startTime,
        endTime: event.endTime,
        client: event.client || '',
        clientId: event.clientId || (event.client ? (clients.find(c => c.name === event.client)?.id || '') : ''),
        observation: event.observation || '',
        technicianId: event.technicianId || '',
        serviceId: event.serviceId || '',
        selectedServices: event.serviceIds && event.serviceIds.length > 0 ? event.serviceIds : (event.serviceId ? [event.serviceId] : []),
        status: event.status || 'confirmed',
        bookingChannel: normalizeBookingChannel(event.bookingChannel),
      });
    } else {
      setEditingEventId(null);
      let dateStr = new Date().toISOString().split('T')[0];
      if (slotDate) {
        const y = slotDate.getFullYear();
        const m = String(slotDate.getMonth() + 1).padStart(2, '0');
        const d = String(slotDate.getDate()).padStart(2, '0');
        dateStr = `${y}-${m}-${d}`;
      }
      const start = slotTime || '09:00';
      setFormData({
        title: '',
        type: 'appointment',
        date: dateStr,
        startTime: start,
        endTime: addMinutes(start, agendaSettings.defaultDuration || 30),
        client: '',
        clientId: '',
        observation: '',
        technicianId: barberId || '',
        serviceId: '',
        selectedServices: [],
        status: 'confirmed',
        bookingChannel: 'walk_in',
      });
    }
    setIsModalOpen(true);
  }, [agendaSettings.defaultDuration, clients]);

  // ——— Delete —————————————————————————————————————————————————————————————————
  const handleDelete = async (id: string) => {
    const ok = await confirm({
      title: 'Excluir agendamento',
      message: 'Tem certeza que deseja excluir este agendamento?',
      variant: 'danger',
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar'
    });
    if (ok) {
      const result = await deleteCalendarEvent(id);
      if (!result.success) {
        toast.error('Erro ao excluir', result.error || 'Erro desconhecido');
        return;
      }
      // Optimistic local update — no refresh/reload
      setCalendarEvents(prev => prev.filter(ev => ev.id !== id));
      toast.success('Agendamento excluído');
      setIsModalOpen(false);
    }
  };

  // ——— Save (supports multi-service + repeat) —————————————————————————————————
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const [y, m, d] = formData.date.split('-').map(Number);

    if (formData.type === 'blocked' && !isAdmin) {
      toast.error('Sem permissão', 'Apenas administradores podem bloquear horários.');
      return;
    }

    if (conflictingEvents.length > 0) {
      const hasBlocking = conflictingEvents.some(ev => ev.type === 'blocked');
      const ok = await confirm({
        title: hasBlocking ? 'Confirmar sobre bloqueio' : 'Confirmar conflito de horário',
        message: hasBlocking
          ? 'Este horário cruza com um bloqueio da agenda. Deseja salvar mesmo assim?'
          : `Este horário cruza com ${conflictingEvents.length} agendamento(s). Deseja salvar mesmo assim?`,
        variant: 'warning',
        confirmLabel: 'Salvar mesmo assim',
        cancelLabel: 'Cancelar',
      });
      if (!ok) return;
    }

    let resolvedClientName = formData.client;
    let resolvedClientId = formData.clientId;

    // If creating a new client inline
    if (showNewClient && newClientData.name.trim() && !editingEventId) {
      const newClient: Client = {
        id: crypto.randomUUID(),
        name: newClientData.name.trim(),
        email: newClientData.email.trim(),
        phone: newClientData.phone.trim(),
        birthday: newClientData.birthday || undefined,
        gender: (newClientData.gender || undefined) as any,
        company: '',
        status: 'Active',
        revenue: 0,
        monthlyValue: 0,
        setupValue: 0,
        totalValue: 0,
        monthsActive: 0,
      };
      const clientResult = await saveClient(newClient);
      if (!clientResult.success) {
        toast.error('Erro ao criar cliente', clientResult.error || '');
        return;
      }
      resolvedClientName = newClient.name;
      resolvedClientId = newClient.id;
      // Add to local inline state
      setInlineClients(prev => [...prev, newClient]);
    }

    const technician = members.find(mb => mb.id === formData.technicianId);
    const primarySvc = formData.selectedServices.length > 0
      ? services.find(s => s.id === formData.selectedServices[0])
      : services.find(s => s.id === formData.serviceId);

    const buildEvent = (dateObj: Date, id?: string): CalendarEvent => ({
      id: id || crypto.randomUUID(),
      title: formData.title || primarySvc?.name || (formData.type === 'blocked' ? 'Bloqueado' : 'Agendamento'),
      type: formData.type,
      startTime: formData.startTime,
      endTime: formData.endTime,
      date: dateObj.getDate(),
      month: dateObj.getMonth(),
      year: dateObj.getFullYear(),
      color: '',
      client: resolvedClientName,
      clientId: resolvedClientId || (editingEventId ? events.find(ev => ev.id === editingEventId)?.clientId : undefined),
      observation: formData.observation,
      technicianId: formData.technicianId || undefined,
      technicianName: technician?.name || undefined,
      serviceId: formData.selectedServices[0] || formData.serviceId || undefined,
      serviceName: primarySvc?.name || undefined,
      serviceIds: formData.selectedServices.length > 0 ? formData.selectedServices : undefined,
      duration: getMinutes(formData.endTime) - getMinutes(formData.startTime),
      unitId: selectedUnitId !== 'all' ? selectedUnitId : undefined,
      source: editingEventId ? (events.find(ev => ev.id === editingEventId)?.source || 'manual') : 'manual',
      status: formData.status as any,
      bookingChannel: normalizeBookingChannel(formData.bookingChannel),
      comandaId: editingEventId ? (events.find(ev => ev.id === editingEventId)?.comandaId || undefined) : undefined,
    });


    const baseDate = new Date(y, m - 1, d);

    if (editingEventId) {
      // Update existing
      const originalEvent = events.find(ev => ev.id === editingEventId);
      const formBuilt = buildEvent(baseDate, editingEventId);

      // Merge: preserve existing fields from originalEvent that buildEvent doesn't include
      // (serviceSlots, groupId, tracking fields, rating, etc.)
      const updated: CalendarEvent = {
        ...(originalEvent || {}),  // Preserve all existing DB fields
        ...formBuilt,              // Override with form data
      };

      // Registrar troca de horário se mudou
      if (originalEvent && (originalEvent.startTime !== updated.startTime || originalEvent.endTime !== updated.endTime)) {
        updated.originalStartTime = originalEvent.startTime;
        updated.originalEndTime = originalEvent.endTime;
        updated.lastModifiedBy = currentUser?.id || 'unknown';
        updated.lastModifiedByName = currentUser?.name || 'Desconhecido';
      }

      const result = await saveCalendarEvent(updated);
      if (!result.success) {
        toast.error('Erro ao salvar', result.error || 'Erro desconhecido');
        return;
      }
      setCalendarEvents(prev => prev.map(ev => ev.id === editingEventId ? updated : ev));
      toast.success('Agendamento atualizado');

      // ——— AUTO-COMANDA: if status changed to in_service, create comanda —————
      if (formData.status === 'in_service' && originalEvent?.status !== 'in_service') {
        const existingComanda = comandas.find(c => c.appointmentId === editingEventId && c.status !== 'cancelled');
        if (!existingComanda) {
          const userId = currentUser?.id || '';
          const clientSub = updated.clientId ? subscriberMap[updated.clientId] : undefined;
          const createResult = await createComandaFromAppointment(updated, services, clients, userId, clientSub, clientSub?.plan);
          if (createResult.success && createResult.comanda) {
            setComandas(prev => [createResult.comanda!, ...prev]);
            setCalendarEvents(prev => prev.map(ev =>
              ev.id === editingEventId ? { ...ev, comandaId: createResult.comanda!.id } : ev
            ));
            toast.success('Comanda criada', 'Comanda gerada automaticamente a partir do agendamento.');
          } else {
            console.warn('Failed to create comanda from modal:', createResult.error);
            toast.error('Erro ao criar comanda', createResult.error || '');
          }
        } else {
          toast.success('Comanda já existe', `Comanda #${existingComanda.id.slice(0, 6)} já vinculada`);
        }
      }

      // ——— CANCEL PROPAGATION —————————————————————————————————————————————
      if (formData.status === 'cancelled' && originalEvent?.comandaId) {
        const linkedComanda = comandas.find(c => c.id === originalEvent.comandaId && c.status !== 'closed');
        if (linkedComanda) {
          const cancelledComanda = { ...linkedComanda, status: 'cancelled' as const };
          await saveComanda(cancelledComanda);
          setComandas(prev => prev.map(c => c.id === linkedComanda.id ? cancelledComanda : c));

          // Reverse subscription usage for discounted items
          if (linkedComanda.items) {
            const discountedItems = linkedComanda.items.filter(i => i.subscriptionDiscount);
            for (const item of discountedItems) {
              await deleteSubscriptionUsageLogByItem(item.id);
            }
            if (discountedItems.length > 0 && originalEvent.clientId) {
              const clientSub = subscriberMap[originalEvent.clientId];
              if (clientSub) {
                await incrementSubscriptionUses(clientSub.id, -discountedItems.length);
              }
            }
          }
        }
      }
    } else {
      // Create new (possibly repeated)
      const dates: Date[] = [baseDate];
      if (repeatEnabled && repeatConfig.count > 1) {
        for (let i = 1; i < repeatConfig.count; i++) {
          const nextDate = new Date(baseDate);
          if (repeatConfig.frequency === 'weekly') nextDate.setDate(baseDate.getDate() + 7 * i);
          else if (repeatConfig.frequency === 'biweekly') nextDate.setDate(baseDate.getDate() + 14 * i);
          else nextDate.setMonth(baseDate.getMonth() + i);
          dates.push(nextDate);
        }
      }

      const newEvents: CalendarEvent[] = [];
      let saveError: string | undefined;
      for (const dt of dates) {
        const ev = buildEvent(dt);
        const result = await saveCalendarEvent(ev);
        if (!result.success) {
          saveError = result.error || 'Erro desconhecido';
          toast.error('Erro ao salvar', saveError);
          break;
        }
        newEvents.push(ev);
      }
      if (saveError) {
        if (newEvents.length > 0) {
          setCalendarEvents(prev => [...prev, ...newEvents]);
        }
        return;
      }
      setCalendarEvents(prev => [...prev, ...newEvents]);
      toast.success(newEvents.length > 1 ? `${newEvents.length} agendamentos criados` : 'Agendamento criado');
    }
    setIsModalOpen(false);
  };

  // ——— Quick Status Change (from card dropdown) ——————————————————————————————
  const handleStatusChange = async (eventId: string, newStatus: string) => {
    const event = events.find(ev => ev.id === eventId);
    if (!event) return;
    const updated = { ...event, status: newStatus as any };
    // Optimistic local update
    setCalendarEvents(prev => prev.map(ev => ev.id === eventId ? updated : ev));
    // Persist to DB
    const result = await saveCalendarEvent(updated);
    if (!result.success) {
      // Revert on error
      setCalendarEvents(prev => prev.map(ev => ev.id === eventId ? event : ev));
      toast.error('Erro ao atualizar status', result.error || '');
      return;
    }

    // Push notification is handled by DB trigger (trg_push_on_calendar_event)

    // ——— AUTO-COMANDA: create comanda when entering "in_service" ——————————————
    if (newStatus === 'in_service') {
      // Check if comanda already exists for this appointment
      const existingComanda = comandas.find(c => c.appointmentId === eventId && c.status !== 'cancelled');
      if (existingComanda) {
        toast.success('Comanda já existe', `Comanda #${existingComanda.id.slice(0, 6)} já vinculada`);
      } else {
        const userId = currentUser?.id || '';
        const clientSub = event.clientId ? subscriberMap[event.clientId] : undefined;
        const createResult = await createComandaFromAppointment(event, services, clients, userId, clientSub, clientSub?.plan);
        if (createResult.success && createResult.comanda) {
          // Update local state with new comanda
          setComandas(prev => [createResult.comanda!, ...prev]);
          // Update event with comandaId
          setCalendarEvents(prev => prev.map(ev =>
            ev.id === eventId ? { ...ev, comandaId: createResult.comanda!.id, status: newStatus as any } : ev
          ));
          toast.success('Comanda criada', `Comanda #${createResult.comanda.id.slice(0, 6)} gerada automaticamente`);
        } else {
          console.warn('Failed to create comanda:', createResult.error);
          toast.error('Erro ao criar comanda', createResult.error || '');
        }
      }
    }

    // ——— CANCEL PROPAGATION: cancel linked comanda when cancelling appointment —
    if (newStatus === 'cancelled' && event.comandaId) {
      const linkedComanda = comandas.find(c => c.id === event.comandaId && c.status !== 'closed');
      if (linkedComanda) {
        const cancelledComanda = { ...linkedComanda, status: 'cancelled' as const };
        await saveComanda(cancelledComanda);
        setComandas(prev => prev.map(c => c.id === linkedComanda.id ? cancelledComanda : c));

        // Reverse subscription usage for discounted items
        if (linkedComanda.items) {
          const discountedItems = linkedComanda.items.filter(i => i.subscriptionDiscount);
          for (const item of discountedItems) {
            await deleteSubscriptionUsageLogByItem(item.id);
          }
          if (discountedItems.length > 0 && event.clientId) {
            const clientSub = subscriberMap[event.clientId];
            if (clientSub) {
              await incrementSubscriptionUses(clientSub.id, -discountedItems.length);
            }
          }
        }
      }
    }
  };

  const notifyClientAboutReschedule = async (request: CalendarRescheduleRequest, approved: boolean) => {
    if (!request.clientId) return;
    try {
      await supabase.from('client_notifications').insert({
        recipientId: request.clientId,
        type: approved ? 'reschedule_approved' : 'reschedule_rejected',
        title: approved ? 'Remarcação aprovada' : 'Remarcação recusada',
        body: approved
          ? `Sua sessão foi remarcada para ${request.requestedDate} às ${request.requestedStartTime}.`
          : 'A equipe revisou sua solicitação de remarcação. Fale com o estúdio para combinar outro horário.',
        read: false,
        targetUrl: '/#/site?view=historico',
        sourceTable: 'calendar_reschedule_requests',
        sourceId: request.id,
        createdAt: new Date().toISOString(),
      });
    } catch (error) {
      console.warn('[Agenda] client reschedule notification skipped:', error);
    }
  };

  const handleApproveReschedule = async (request: CalendarRescheduleRequest) => {
    const ok = await confirm({
      title: 'Aprovar remarcação?',
      message: `Mover a sessão de ${request.clientName || 'cliente'} para ${request.requestedDate} às ${request.requestedStartTime}.`,
      confirmLabel: 'Aprovar',
      variant: 'info',
    });
    if (!ok) return;

    setReviewingRescheduleId(request.id);
    try {
      const serviceSlots = request.requestedServiceSlots?.length ? request.requestedServiceSlots : null;
      const { data, error } = await supabase.rpc('reschedule_calendar_booking_atomic', {
        p_event_id: request.eventId,
        p_date_key: request.requestedDate,
        p_start_time: request.requestedStartTime,
        p_group_id: request.groupId || null,
        p_service_slots: serviceSlots,
      });
      if (error || data?.success === false) {
        throw new Error(error?.message || data?.message || 'Horário indisponível.');
      }

      const nowIso = new Date().toISOString();
      const { error: updateError } = await supabase
        .from('calendar_reschedule_requests')
        .update({
          status: 'approved',
          reviewedBy: currentUser?.id || null,
          reviewedByName: currentUser?.name || null,
          reviewedAt: nowIso,
          updatedAt: nowIso,
        })
        .eq('id', request.id);
      if (updateError) throw updateError;

      await notifyClientAboutReschedule(request, true);
      setRescheduleRequests(prev => prev.filter(item => item.id !== request.id));
      await refresh(true);
      toast.success('Remarcação aprovada', 'A agenda foi atualizada e o cliente será avisado.');
    } catch (error: any) {
      toast.error('Erro ao aprovar remarcação', error?.message || 'Não foi possível aprovar a solicitação.');
    } finally {
      setReviewingRescheduleId(null);
    }
  };

  const handleRejectReschedule = async (request: CalendarRescheduleRequest) => {
    const ok = await confirm({
      title: 'Recusar remarcação?',
      message: `A agenda permanece no horário atual de ${request.clientName || 'cliente'}.`,
      confirmLabel: 'Recusar',
      variant: 'warning',
    });
    if (!ok) return;

    setReviewingRescheduleId(request.id);
    try {
      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from('calendar_reschedule_requests')
        .update({
          status: 'rejected',
          reviewedBy: currentUser?.id || null,
          reviewedByName: currentUser?.name || null,
          reviewedAt: nowIso,
          updatedAt: nowIso,
        })
        .eq('id', request.id);
      if (error) throw error;

      await notifyClientAboutReschedule(request, false);
      setRescheduleRequests(prev => prev.filter(item => item.id !== request.id));
      toast.success('Remarcação recusada', 'A agenda foi mantida no horário atual.');
    } catch (error: any) {
      toast.error('Erro ao recusar remarcação', error?.message || 'Não foi possível recusar a solicitação.');
    } finally {
      setReviewingRescheduleId(null);
    }
  };

  // ——— Drag & Drop (Day view only) ————————————————————————————————————————————
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  );

  const handleDragStart = (e: DragStartEvent) => {
    setActiveDragId(String(e.active.id));
  };

  const buildLocalSplitEvents = (
    sourceEvent: CalendarEvent,
    slotIndex: number,
    newTechnicianId: string,
    newTechnicianName: string,
    newEventId: string
  ) => {
    const slots = sourceEvent.serviceSlots || [];
    const movedSlot = slots[slotIndex];
    if (!movedSlot) return null;

    const groupId = sourceEvent.groupId || crypto.randomUUID();
    const remainingSlots = slots.filter((_, i) => i !== slotIndex);
    const remainingServiceIds = remainingSlots.map(slot => slot.serviceId);
    const remainingServiceNames = remainingSlots.map(slot => slot.serviceName).join(' + ');
    const remainingDuration = remainingSlots.reduce((sum, slot) => sum + (slot.duration || 30), 0);
    const updatedSource: CalendarEvent = {
      ...sourceEvent,
      serviceSlots: remainingSlots,
      serviceIds: remainingServiceIds,
      serviceId: remainingServiceIds[0],
      serviceName: remainingServiceNames,
      duration: remainingDuration,
      endTime: remainingSlots[remainingSlots.length - 1]?.endTime || sourceEvent.endTime,
      title: `${sourceEvent.client || sourceEvent.clientName || 'Cliente'} - ${remainingServiceNames}`,
      groupId,
    };

    const splitSlot = { ...movedSlot, technicianId: newTechnicianId, technicianName: newTechnicianName };
    const newEvent: CalendarEvent = {
      ...sourceEvent,
      id: newEventId,
      title: `${sourceEvent.client || sourceEvent.clientName || 'Cliente'} - ${movedSlot.serviceName}`,
      startTime: movedSlot.startTime,
      endTime: movedSlot.endTime,
      technicianId: newTechnicianId,
      technicianName: newTechnicianName,
      serviceId: movedSlot.serviceId,
      serviceName: movedSlot.serviceName,
      serviceIds: [movedSlot.serviceId],
      serviceSlots: [splitSlot],
      duration: movedSlot.duration,
      status: (movedSlot.status as CalendarEvent['status']) || sourceEvent.status || 'confirmed',
      source: sourceEvent.source || 'manual',
      finalPrice: undefined,
      groupId,
    };

    return { updatedSource, newEvent };
  };

  const applyLocalSplit = (
    sourceEvent: CalendarEvent,
    slotIndex: number,
    newTechnicianId: string,
    newTechnicianName: string,
    newEventId: string
  ) => {
    const splitEvents = buildLocalSplitEvents(sourceEvent, slotIndex, newTechnicianId, newTechnicianName, newEventId);
    if (!splitEvents) return false;

    setCalendarEvents(prev => [
      ...prev.map(ev => ev.id === sourceEvent.id ? splitEvents.updatedSource : ev),
      splitEvents.newEvent,
    ]);
    return true;
  };

  const applyLocalMerge = (groupId: string) => {
    const groupEvents = events
      .filter(ev => ev.groupId === groupId)
      .sort((a, b) => getMinutes(a.startTime) - getMinutes(b.startTime));
    if (groupEvents.length < 2) return false;

    const primary = groupEvents[0];
    const allSlots = groupEvents
      .flatMap(ev => ev.serviceSlots || [])
      .sort((a, b) => getMinutes(a.startTime) - getMinutes(b.startTime));
    const totalDuration = allSlots.reduce((sum, slot) => sum + (slot.duration || 30), 0);
    const serviceIds = allSlots.map(slot => slot.serviceId);
    const serviceName = allSlots.map(slot => slot.serviceName).join(' + ');

    let nextStart = primary.startTime;
    const mergedSlots = allSlots.map(slot => {
      const startTime = nextStart;
      const endTime = addMinutes(startTime, slot.duration || 30);
      nextStart = endTime;
      return {
        ...slot,
        technicianId: primary.technicianId || '',
        technicianName: primary.technicianName || '',
        startTime,
        endTime,
      };
    });

    const mergedEvent: CalendarEvent = {
      ...primary,
      serviceSlots: mergedSlots,
      serviceIds,
      serviceId: serviceIds[0],
      serviceName,
      duration: totalDuration,
      endTime: addMinutes(primary.startTime, totalDuration),
      title: `${primary.client || primary.clientName || 'Cliente'} - ${serviceName}`,
      groupId: undefined,
    };

    setCalendarEvents(prev => prev
      .filter(ev => ev.groupId !== groupId || ev.id === primary.id)
      .map(ev => ev.id === primary.id ? mergedEvent : ev));
    return true;
  };

  const handleMerge = async (groupId: string) => {
    const result = await mergeGroupedEvents(groupId);
    if (result.success) {
      toast.success('Sessões reagrupadas!');
      applyLocalMerge(groupId);
    } else {
      toast.error('Erro ao reagrupar', result.error || '');
    }
  };

  const handleDragEnd = async (e: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = e;
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);
    if (!overId.startsWith('slot_')) return;

    const parts = overId.split('_');
    const newTechnicianId = parts[1];
    const newStartTime = parts.slice(2).join(':'); // Handle HH:MM

    // ──── SERVICE-LEVEL DRAG (split / merge) ────────────────────
    if (activeId.startsWith('service_')) {
      const serviceParts = activeId.split('_');
      const sourceEventId = serviceParts[1];
      const slotIndex = parseInt(serviceParts[2], 10);
      const sourceEvent = events.find(ev => ev.id === sourceEventId);
      if (!sourceEvent) return;

      // Same technician? No-op
      if (sourceEvent.technicianId === newTechnicianId) return;

      // Check: does the target technician already have an event from the same group?
      const sourceGroupId = sourceEvent.groupId;
      if (sourceGroupId) {
        const targetGroupEvent = dayEvents.find(ev =>
          ev.technicianId === newTechnicianId &&
          ev.groupId === sourceGroupId &&
          ev.id !== sourceEventId
        );
        if (targetGroupEvent) {
          // AUTO-MERGE: dragging back to a technician that has the grouped event
          const result = await mergeGroupedEvents(sourceGroupId);
          if (result.success) {
            toast.success('Sessões reagrupadas com sucesso!');
            applyLocalMerge(sourceGroupId);
          } else {
            toast.error('Erro ao reagrupar', result.error || '');
          }
          return;
        }
      }

      // SPLIT: move this service to a new technician
      const newBarber = members.find(mb => mb.id === newTechnicianId);
      if (!newBarber) return;
      const movedSlot = sourceEvent.serviceSlots?.[slotIndex];
      const movedStart = movedSlot?.startTime || sourceEvent.startTime;
      const movedEnd = movedSlot?.endTime || sourceEvent.endTime;
      const movedStartMin = getMinutes(movedStart);
      const movedEndMin = getMinutes(movedEnd);
      const splitConflicts = dayEvents.filter(ev => {
        if (ev.id === sourceEventId) return false;
        if (ev.technicianId !== newTechnicianId) return false;
        if (ev.status === 'cancelled' || ev.status === 'no_show') return false;
        const evStart = getMinutes(ev.startTime);
        const evEnd = getMinutes(ev.endTime);
        return movedStartMin < evEnd && movedEndMin > evStart;
      });
      if (splitConflicts.length > 0) {
        const hasBlocking = splitConflicts.some(ev => ev.type === 'blocked');
        const ok = await confirm({
          title: hasBlocking ? 'Mover sobre bloqueio?' : 'Mover para horário com conflito?',
          message: hasBlocking
            ? `A sessão cruza com um bloqueio de ${newBarber.name}. Deseja mover mesmo assim?`
            : `A sessão cruza com ${splitConflicts.length} agendamento(s) de ${newBarber.name}. Deseja mover mesmo assim?`,
          variant: 'warning',
          confirmLabel: 'Mover mesmo assim',
          cancelLabel: 'Cancelar',
        });
        if (!ok) return;
      }
      const result = await splitServiceFromEvent(sourceEventId, slotIndex, newTechnicianId, newBarber.name || newTechnicianId);
      if (result.success) {
        toast.success(`Sessão movida para ${newBarber.name}`);
        applyLocalSplit(sourceEvent, slotIndex, newTechnicianId, newBarber.name || newTechnicianId, result.newEventId || crypto.randomUUID());
      } else {
        toast.error('Erro ao mover sessão', result.error || '');
      }
      return;
    }

    // ──── FULL EVENT DRAG (move entire appointment) ─────────────
    const eventId = activeId;
    const event = events.find(ev => ev.id === eventId);
    if (!event || event.type === 'blocked') return;

    const duration = getMinutes(event.endTime) - getMinutes(event.startTime);
    const newEndTime = addMinutes(newStartTime, duration);

    // Only update if something changed
    if (event.technicianId === newTechnicianId && event.startTime === newStartTime) return;

    // Check for conflicts at destination
    const conflictsAtDest = dayEvents.filter(ev => {
      if (ev.id === eventId) return false;
      if (ev.technicianId !== newTechnicianId) return false;
      if (ev.status === 'cancelled' || ev.status === 'no_show') return false;
      const evStart = getMinutes(ev.startTime);
      const evEnd = getMinutes(ev.endTime);
      const nStart = getMinutes(newStartTime);
      const nEnd = getMinutes(newEndTime);
      return nStart < evEnd && nEnd > evStart;
    });

    const technician = members.find(mb => mb.id === newTechnicianId);
    if (conflictsAtDest.length > 0) {
      const hasBlocking = conflictsAtDest.some(ev => ev.type === 'blocked');
      const ok = await confirm({
        title: hasBlocking ? 'Mover sobre bloqueio?' : 'Mover para horário com conflito?',
        message: hasBlocking
          ? `O destino cruza com um bloqueio de ${technician?.name || 'profissional'}. Deseja mover mesmo assim?`
          : `O destino cruza com ${conflictsAtDest.length} agendamento(s). Deseja mover mesmo assim?`,
        variant: 'warning',
        confirmLabel: 'Mover mesmo assim',
        cancelLabel: 'Cancelar',
      });
      if (!ok) return;
    }
    const updated: CalendarEvent = {
      ...event,
      technicianId: newTechnicianId,
      technicianName: technician?.name || event.technicianName,
      startTime: newStartTime,
      endTime: newEndTime,
      // Registrar troca de horário por drag-drop (só se o horário mudou)
      ...(event.startTime !== newStartTime || event.endTime !== newEndTime ? {
        originalStartTime: event.startTime,
        originalEndTime: event.endTime,
        lastModifiedBy: currentUser?.id || 'unknown',
        lastModifiedByName: currentUser?.name || 'Desconhecido',
      } : {}),
    };

    const result = await saveCalendarEvent(updated);
    if (!result.success) {
      toast.error('Erro ao mover', result.error || 'Erro desconhecido');
      return;
    }
    // Optimistic local update — no refresh/reload
    setCalendarEvents(prev => prev.map(ev => ev.id === event.id ? updated : ev));
    if (conflictsAtDest.length > 0) {
      toast.warning(
        `Movido para ${technician?.name || 'profissional'} às ${newStartTime}`,
        `Conflito com: ${conflictsAtDest.map(c => c.title).join(', ')}`
      );
    } else {
      toast.success(`Movido para ${technician?.name || 'profissional'} às ${newStartTime}`);
    }
  };

  const draggedEvent = activeDragId ? events.find(ev => ev.id === activeDragId) : null;
  // Service-level drag: parse the service slot info for overlay
  const draggedServiceInfo = activeDragId?.startsWith('service_') ? (() => {
    const parts = activeDragId.split('_');
    const evId = parts[1];
    const idx = parseInt(parts[2], 10);
    const ev = events.find(e => e.id === evId);
    if (!ev?.serviceSlots?.[idx]) return null;
    return { event: ev, slot: ev.serviceSlots[idx], slotIndex: idx };
  })() : null;

  // ——— Today Events for Day View —————————————————————————————————————————————
  const dayEvents = useMemo(() =>
    events.filter(ev =>
      ev.date === currentDate.getDate() &&
      ev.month === currentDate.getMonth() &&
      ev.year === currentDate.getFullYear()
    ), [events, currentDate]);

  // ——— Mini Calendar Builder ——————————————————————————————————————————————————
  const buildMiniCalendar = useMemo(() => {
    const year = sidebarCalDate.getFullYear();
    const month = sidebarCalDate.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();
    const cells: { day: number; inMonth: boolean; date: Date }[] = [];
    // Previous month trailing days
    for (let i = firstDay - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      cells.push({ day: d, inMonth: false, date: new Date(year, month - 1, d) });
    }
    // Current month
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, inMonth: true, date: new Date(year, month, d) });
    }
    // Fill remaining (up to 42 cells for 6 rows)
    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
      cells.push({ day: d, inMonth: false, date: new Date(year, month + 1, d) });
    }
    return cells;
  }, [sidebarCalDate]);

  // Events count per day (for mini calendar dots)
  const eventCountByDay = useMemo(() => {
    const map: Record<string, number> = {};
    events.forEach(ev => {
      const key = `${ev.year}-${ev.month}-${ev.date}`;
      map[key] = (map[key] || 0) + 1;
    });
    return map;
  }, [events]);

  const sidebarAgendaEvents = useMemo(() =>
    [...dayEvents].sort((a, b) => getMinutes(a.startTime) - getMinutes(b.startTime)),
    [dayEvents]
  );
  const statusBadgeStyles: Record<string, string> = {
    confirmed: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500',
    arrived: 'border-amber-500/40 bg-amber-500/10 text-amber-500',
    in_service: 'border-blue-500/40 bg-blue-500/10 text-blue-500',
    completed: 'border-slate-400/40 bg-slate-400/10 text-slate-400',
    no_show: 'border-red-500/40 bg-red-500/10 text-red-500',
    cancelled: 'border-slate-300/40 bg-slate-300/10 text-slate-400',
  };

  // ═════════════════════════════════════════════════════════════════════════════
  // ██  DAY VIEW — Columns per Professional  ██
  // ═════════════════════════════════════════════════════════════════════════════
  const renderDayView = () => {
    const isToday = isSameDay(currentDate, now);
    const currentTotalMin = now.getHours() * 60 + now.getMinutes();
    const dayStartMin = START_HOUR * 60;
    const timeIndicatorTop = ((currentTotalMin - dayStartMin) / 60) * HOUR_HEIGHT;
    const totalHeight = (END_HOUR - START_HOUR) * HOUR_HEIGHT;

    return (
      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        <div className="flex flex-col h-full overflow-hidden">
          {/* technician Grid */}
          <div ref={scrollRef} className="flex-1 overflow-auto custom-scrollbar relative">
            {(() => {
              const colCount = displayedBarbers.length || 1;
              const barberColumnMinWidth = 160;
              const minWidth = `${colCount * barberColumnMinWidth}px`;

              return (
                <>
                  {/* ——— Sticky Column Headers ————————————————————————————————— */}
                  <div className="sticky top-0 z-20 bg-card border-b border-border" style={{ minWidth }}>
                    <div className="flex h-12">
                      {displayedBarbers.length > 0 ? displayedBarbers.map(technician => {
                        const barberDayEvents = dayEvents.filter(ev => ev.technicianId === technician.id && ev.type !== 'blocked');
                        const totalSlots = (END_HOUR - START_HOUR) * (60 / SLOT_INTERVAL);
                        const usedSlots = barberDayEvents.reduce((sum, ev) => sum + Math.ceil((getMinutes(ev.endTime) - getMinutes(ev.startTime)) / SLOT_INTERVAL), 0);
                        const occupancy = Math.round((usedSlots / totalSlots) * 100);
                        const occColor = occupancy > 80 ? 'bg-red-500' : occupancy > 50 ? 'bg-amber-500' : 'bg-emerald-500';
                        const occTextColor = occupancy > 80 ? 'text-red-500' : occupancy > 50 ? 'text-amber-500' : 'text-emerald-500';

                        return (
                          <div key={technician.id} className="flex min-w-[160px] flex-1 items-center border-r border-border px-3 py-2 last:border-r-0">
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              {technician.image ? (
                                <img src={technician.image} alt="" className="h-7 w-7 rounded-full border border-primary/20 object-cover" />
                              ) : (
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-[11px] font-bold text-muted-foreground">
                                  {technician.name.charAt(0)}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex min-w-0 items-center justify-between gap-2">
                                  <span className="truncate text-xs font-bold leading-tight text-foreground">{technician.name.split(' ')[0]}</span>
                                  <span className={`shrink-0 text-[10px] font-semibold ${occTextColor}`}>{barberDayEvents.length} atend.</span>
                                </div>
                                {technician.station && <div className="mt-0.5 truncate text-[10px] leading-none text-muted-foreground">Estação {technician.station}</div>}
                                <div className="mt-1 h-0.5 overflow-hidden rounded-full bg-muted">
                                  <div className={`h-full rounded-full transition-all duration-500 ${occColor}`} style={{ width: `${Math.min(occupancy, 100)}%` }} />
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      }) : (
                        <div className="flex flex-1 items-center justify-center px-3 text-sm text-muted-foreground">Nenhum profissional ativo</div>
                      )}
                    </div>
                  </div>

                  {/* â”€â”€ Unassigned Events Banner â”€â”€ */}
                  {(() => {
                    const unassigned = dayEvents.filter(ev => !ev.technicianId && ev.type !== 'blocked');
                    if (unassigned.length === 0) return null;
                    return (
                      <div className="sticky top-12 z-10 flex items-center gap-2 px-4 py-2 border-b border-border bg-amber-500/10" style={{ minWidth }}>
                        <AlertCircle size={14} className="text-amber-400 shrink-0" />
                        <span className="text-xs font-medium text-amber-400">{unassigned.length} sem profissional:</span>
                        <div className="flex items-center gap-1.5 overflow-x-auto">
                          {unassigned.map(ev => (
                            <button key={ev.id} onClick={() => handleOpenModal(ev)} className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold shrink-0 transition-colors border bg-card border-border text-foreground hover:border-primary hover:text-primary">
                              <PenTool size={10} />{ev.title} <span className="opacity-50">{ev.startTime}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* â”€â”€ Grid Body â”€â”€ */}
                  <div ref={gridBodyRef} className="flex relative overflow-hidden" style={{ height: `${totalHeight}px`, minWidth }}>
                    {displayedBarbers.map(technician => {
                      const barberEvents = dayEvents.filter(ev => ev.technicianId === technician.id);
                      const dayOfWeek = currentDate.getDay();
                      const schedule = workSchedules.find(ws => ws.memberId === technician.id && ws.dayOfWeek === dayOfWeek);
                      const isOff = schedule?.isOff || false;
                      const offBlocks: { startMin: number; endMin: number }[] = [];
                      if (schedule && !isOff && schedule.startTime && schedule.endTime) {
                        const schedStart = getMinutes(schedule.startTime);
                        const schedEnd = getMinutes(schedule.endTime);
                        if (schedStart > START_HOUR * 60) offBlocks.push({ startMin: START_HOUR * 60, endMin: schedStart });
                        if (schedEnd < END_HOUR * 60) offBlocks.push({ startMin: schedEnd, endMin: END_HOUR * 60 });
                        if (schedule.breakStart && schedule.breakEnd) offBlocks.push({ startMin: getMinutes(schedule.breakStart), endMin: getMinutes(schedule.breakEnd) });
                      }

                      return (
                        <div key={technician.id} className="relative min-w-[160px] flex-1 border-r border-border bg-card last:border-r-0" style={{ height: `${totalHeight + SLOT_HEIGHT}px` }}>
                          {HOUR_LABELS.map((_, i) => (<div key={i} className="absolute left-0 right-0 border-t border-border/40" style={{ top: `${i * HOUR_HEIGHT}px` }} />))}
                          {HOUR_LABELS.map((_, i) => (<div key={`half-${i}`} className="absolute left-0 right-0 border-t border-border/20" style={{ top: `${i * HOUR_HEIGHT + HOUR_HEIGHT / 2}px` }} />))}
                          {/* Bottom border for last slot */}
                          <div className="absolute left-0 right-0 border-t border-border/40" style={{ top: `${(END_HOUR - START_HOUR) * HOUR_HEIGHT}px` }} />

                          {isOff ? (
                            <div className="absolute inset-0 flex items-center justify-center z-5 bg-muted/40" style={{ backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 8px, rgba(128,128,128,0.06) 8px, rgba(128,128,128,0.06) 9px)' }}>
                              <div className="px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider bg-card/80 text-muted-foreground border border-border">Folga</div>
                            </div>
                          ) : offBlocks.map((block, idx) => {
                            const topPx = ((block.startMin - START_HOUR * 60) / 60) * HOUR_HEIGHT;
                            const heightPx = ((block.endMin - block.startMin) / 60) * HOUR_HEIGHT;
                            return <div key={`off-${idx}`} className="absolute left-0 right-0 pointer-events-none z-5" style={{ top: `${topPx}px`, height: `${heightPx}px`, backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 6px, rgba(128,128,128,0.05) 6px, rgba(128,128,128,0.05) 7px)', backgroundColor: 'hsl(var(--muted) / 0.3)' }} />;
                          })}

                          {TIME_OPTIONS.filter(time => getMinutes(time) < END_HOUR * 60).map(time => (
                            <DroppableSlot key={`slot_${technician.id}_${time}`} id={`slot_${technician.id}_${time}`} time={time} onClick={() => handleOpenModal(undefined, currentDate, time, technician.id)} startHour={START_HOUR} slotHeight={SLOT_HEIGHT} hourHeight={HOUR_HEIGHT} />
                          ))}

                          {barberEvents.map(ev => (
                            <DraggableCard key={ev.id} event={ev} slotStartMin={dayStartMin} onClick={() => handleOpenModal(ev)} onStatusChange={handleStatusChange} onEdit={() => handleOpenModal(ev)} onDelete={(id) => handleDelete(id)} onMerge={handleMerge} onAddService={async (evId, svcId) => { const svc = services.find(s => s.id === svcId); if (!svc) return; const r = await addServiceToEvent(evId, svcId, svc.name, svc.duration || 30, svc.price); if (r.success) { toast.success(`${svc.name} adicionada!`); refresh(); } else { toast.error('Erro ao adicionar sessão', r.error || ''); } }} services={services} slotHeight={SLOT_HEIGHT} hourHeight={HOUR_HEIGHT} isSubscriber={!!ev.clientId && !!subscriberMap[ev.clientId]} planName={ev.clientId && subscriberMap[ev.clientId]?.plan?.name} />
                          ))}
                        </div>
                      );
                    })}

                    {/* Current time line (red line across grid) */}
                    {isToday && currentTotalMin >= dayStartMin && currentTotalMin <= END_HOUR * 60 && (
                      <div className="absolute left-0 right-0 z-10 pointer-events-none" style={{ top: `${timeIndicatorTop}px` }}>
                        <div className="h-[2px] bg-red-500 relative">
                          <div className="absolute -top-[3px] -left-[1px] w-2 h-2 rounded-full bg-red-500" />
                        </div>
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>

        {/* Drag Overlay */}
        <DragOverlay>
          {draggedServiceInfo ? (
            /* Service-level drag overlay */
            <div className="rounded-md border px-3 py-2 shadow-lg bg-card border-primary/50 text-primary text-[11px] font-semibold min-w-[120px]">
              <div className="flex items-center gap-1.5">
                <PenTool size={10} />
                <span className="truncate">{draggedServiceInfo.slot.serviceName}</span>
              </div>
              <div className="text-[10px] opacity-60 mt-0.5">
                {draggedServiceInfo.slot.startTime} - {draggedServiceInfo.slot.endTime} · {draggedServiceInfo.slot.duration} min
              </div>
              <div className="text-[9px] opacity-40 mt-0.5">Arraste para outro profissional</div>
            </div>
          ) : draggedEvent ? (
            /* Full event drag overlay */
            <div className={`rounded-md border px-3 py-2 shadow-lg bg-card border-emerald-500/50 text-emerald-400 text-[11px] font-semibold min-w-[120px]`}>
              <div className="flex items-center gap-1.5">
                <GripVertical size={10} />
                <span className="truncate font-bold">
                  {draggedEvent.client || draggedEvent.title}
                </span>
              </div>
              <div className="text-[10px] opacity-60 mt-0.5">{draggedEvent.startTime} - {draggedEvent.endTime}</div>
              {draggedEvent.client && draggedEvent.serviceName && (
                <div className="text-[10px] opacity-50 flex items-center gap-1 mt-0.5">
                  <PenTool size={8} />{draggedEvent.serviceName}
                </div>
              )}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    );
  };

  // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
  // â–ˆâ–ˆ  WEEK VIEW  â–ˆâ–ˆ
  // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
  const renderWeekView = () => {
    const startOfWeek = new Date(currentDate);
    startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());
    const weekDates: Date[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(startOfWeek);
      d.setDate(startOfWeek.getDate() + i);
      weekDates.push(d);
    }

    const timeSlots = HOUR_LABELS;

    return (
      <div className="flex flex-col h-full overflow-hidden">
        <div className="flex border-b border-border shrink-0">
          <div className="p-2 border-r border-border bg-muted" />
          {weekDates.map((date, i) => {
            const isToday = isSameDay(date, now);
            return (
              <div key={i} className={`p-2 text-center border-r border-border last:border-r-0 ${isToday ? 'bg-primary/5' : ''}`}>
                <div className="text-[10px] font-bold uppercase text-muted-foreground">{weekDays[i]}</div>
                <div
                  className={`text-lg font-bold cursor-pointer transition-colors ${isToday ? 'text-primary' : 'text-foreground'} hover:text-primary`}
                  onClick={() => { setCurrentDate(date); setView('day'); }}
                >
                  {date.getDate()}
                </div>
              </div>
            );
          })}
        </div>

        <div ref={scrollRef} className="flex-1 overflow-y-auto custom-scrollbar">
          {timeSlots.map(time => {
            const slotStart = getMinutes(time);
            const slotEnd = slotStart + 60;

            return (
              <div key={time} className={`grid grid-cols-8 border-b border-border`} style={{ height: `${HOUR_HEIGHT}px` }}>
                <div className="p-2 text-[10px] text-muted-foreground border-r border-border text-right pt-1 font-medium">
                  {time}
                </div>
                {weekDates.map((date, dayIndex) => {
                  const slotEvents = events.filter(ev =>
                    ev.date === date.getDate() &&
                    ev.month === date.getMonth() &&
                    ev.year === date.getFullYear() &&
                    getMinutes(ev.startTime) >= slotStart &&
                    getMinutes(ev.startTime) < slotEnd
                  );

                  return (
                    <div
                      key={dayIndex}
                      className={`border-r border-border last:border-r-0 relative cursor-pointer group transition-colors hover:bg-muted/30`}
                      onClick={() => handleOpenModal(undefined, date, time)}
                    >
                      <div className="hidden group-hover:flex absolute inset-0 items-center justify-center pointer-events-none z-0">
                        <Plus size={12} className="text-primary opacity-40" />
                      </div>
                      {slotEvents.map(ev => {
                        const startM = getMinutes(ev.startTime);
                        const dur = getMinutes(ev.endTime) - startM;
                        const offset = startM - slotStart;
                        const isBlocked = ev.type === 'blocked';

                        return (
                          <div
                            key={ev.id}
                            onClick={(e) => { e.stopPropagation(); handleOpenModal(ev); }}
                            style={{
                              position: 'absolute',
                              top: `${(offset / 60) * 100}%`,
                              height: `${(dur / 60) * 100}%`,
                              left: '1px', right: '1px',
                              zIndex: 10,
                            }}
                            className={`
                              rounded px-1.5 py-0.5 text-[10px] border truncate cursor-pointer shadow-sm transition-all
                              ${isBlocked
                                ? 'bg-transparent border-dashed border-border text-muted-foreground'
                                : ev.type === 'appointment'
                                  ? 'bg-primary/10 text-primary border-primary/30'
                                  : 'bg-blue-500/10 text-blue-500 border-blue-500/30'
                              }
                              hover:z-50
                            `}
                          >
                            <div className="font-bold flex items-center gap-0.5 leading-tight">
                              {isBlocked && <Lock size={8} />}
                              {ev.title}
                            </div>
                            {dur >= 45 && !isBlocked && (
                              <div className="opacity-60">{ev.startTime} - {ev.endTime}</div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
  // â–ˆâ–ˆ  MONTH VIEW  â–ˆâ–ˆ
  // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
  const renderMonthView = () => {
    const totalDays = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate();
    const startDay = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1).getDay();
    const weeks = Math.ceil((totalDays + startDay) / 7);
    const cells = [];

    for (let i = 0; i < startDay; i++) {
      cells.push(<div key={`e-${i}`} className="border border-border bg-muted/30" />);
    }

    for (let d = 1; d <= totalDays; d++) {
      const dayEvs = events.filter(e => e.date === d && e.month === currentDate.getMonth() && e.year === currentDate.getFullYear());
      const isToday = d === now.getDate() && currentDate.getMonth() === now.getMonth() && currentDate.getFullYear() === now.getFullYear();
      const appointmentCount = dayEvs.filter(e => e.type === 'appointment').length;

      cells.push(
        <div
          key={d}
          onClick={() => {
            const clickDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), d);
            if (dayEvs.length === 0) {
              // Empty day â€” open modal directly for faster scheduling
              handleOpenModal(undefined, clickDate, '09:00');
            } else {
              setCurrentDate(clickDate);
              setView('day');
            }
          }}
          className={`border border-border p-1.5 relative group cursor-pointer transition-colors flex flex-col hover:bg-muted/30 ${isToday ? 'bg-primary/5' : ''}`}
        >
          <div className="flex justify-between items-start mb-1">
            <span className={`text-xs font-semibold ${isToday ? 'bg-primary text-white w-5 h-5 rounded-full flex items-center justify-center text-[10px]' : 'text-muted-foreground'}`}>
              {d}
            </span>
            {appointmentCount > 0 && (
              <span className="text-[9px] bg-primary/10 text-primary px-1.5 py-0.5 rounded-full font-bold">
                {appointmentCount}
              </span>
            )}
          </div>
          <div className="flex-1 space-y-0.5 overflow-hidden">
            {dayEvs.slice(0, 3).map(ev => (
              <div
                key={ev.id}
                onClick={(e) => { e.stopPropagation(); handleOpenModal(ev); }}
                className={`text-[9px] px-1 py-0.5 rounded truncate leading-tight transition-all hover:opacity-80
                  ${ev.type === 'blocked'
                    ? 'bg-transparent border border-dashed border-border text-muted-foreground'
                    : ev.type === 'appointment'
                      ? 'bg-primary/10 text-primary'
                      : 'bg-blue-500/10 text-blue-500'
                  }`}
              >
                <span className="font-bold">{ev.startTime}</span> {ev.title}
              </div>
            ))}
            {dayEvs.length > 3 && (
              <div className="text-[9px] text-center text-muted-foreground">+ {dayEvs.length - 3}</div>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col h-full">
        <div className="grid grid-cols-7 border-b border-border shrink-0">
          {weekDays.map(day => (
            <div key={day} className="py-2 text-center text-[10px] font-bold uppercase text-muted-foreground bg-muted">
              {day}
            </div>
          ))}
        </div>
        <div className="flex-1" style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, 1fr)',
          gridTemplateRows: `repeat(${weeks}, 1fr)`,
          height: '100%',
        }}>
          {cells}
        </div>
      </div>
    );
  };

  // â”€â”€ Day view stats â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const todayStats = useMemo(() => {
    const appointments = dayEvents.filter(e => e.type === 'appointment');
    const blocked = dayEvents.filter(e => e.type === 'blocked');
    const unassigned = dayEvents.filter(e => !e.technicianId && e.type !== 'blocked');
    // Estimated revenue: sum service prices, applying subscriber discounts
    const revenue = appointments.reduce((sum, ev) => {
      const svcIds = (ev.serviceIds && ev.serviceIds.length > 0) ? ev.serviceIds : ev.serviceId ? [ev.serviceId] : [];
      let evTotal = 0;
      for (const svcId of svcIds) {
        const svc = services.find(s => s.id === svcId);
        if (!svc) continue;
        let price = svc.price;
        // Apply subscriber discount if applicable
        if (ev.clientId && subscriberMap[ev.clientId]?.plan) {
          const plan = subscriberMap[ev.clientId].plan!;
          const planSvcs: PlanServiceRule[] = safeParseJsonArray(plan.planServices);
          const rule = planSvcs.find(r => r.serviceId === svcId);
          if (rule && Number(rule.discount) > 0) {
            price = +(price * (1 - Number(rule.discount) / 100)).toFixed(2);
          }
        }
        evTotal += price;
      }
      return sum + evTotal;
    }, 0);
    return {
      total: appointments.length,
      blocked: blocked.length,
      unassigned: unassigned.length,
      technicians: displayedBarbers.length,
      revenue,
    };
  }, [dayEvents, displayedBarbers, services, subscriberMap]);

  // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
  // â–ˆâ–ˆ  RENDER  â–ˆâ–ˆ
  // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
  const desktopGridColumns = sidebarCollapsed
    ? (view === 'day' ? '56px minmax(0,1fr)' : 'minmax(0,1fr)')
    : (view === 'day' ? '320px 56px minmax(0,1fr)' : '320px minmax(0,1fr)');
  const timeColumn = sidebarCollapsed ? '1' : '2';
  const contentColumn = sidebarCollapsed ? (view === 'day' ? '2' : '1') : (view === 'day' ? '3' : '2');

  return (
    <div
      className="grid h-[calc(100vh-8rem)] grid-cols-1 gap-3 pb-16 animate-in fade-in duration-300 lg:[grid-template-columns:var(--agenda-desktop-cols)] lg:pb-0"
      style={{
        gridTemplateRows: 'auto auto 1fr',
        ['--agenda-desktop-cols' as any]: desktopGridColumns,
        ['--agenda-content-col' as any]: contentColumn,
      }}
    >

      {/* â”€â”€ Appointment Modal (Enterprise 2-Column) â”€â”€ */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-background border border-border sm:rounded-lg shadow-md w-full max-w-3xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col h-[85vh] p-0">
            {/* Header â€” Negrita pattern */}
            <div className="flex-shrink-0 px-6 pb-2 pt-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-base font-semibold text-foreground">
                  {formData.type === 'blocked' ? <Lock className="w-5 h-5 text-muted-foreground" /> : <CalendarIcon className="w-5 h-5 text-primary" />}
                  {editingEventId ? 'Editar agendamento' : 'Novo agendamento'}
                </div>
                <button onClick={() => setIsModalOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                  <X size={16} />
                </button>
              </div>
              <p className="text-sm text-muted-foreground">
                {editingEventId ? 'Edite os detalhes do agendamento' : 'Preencha os dados para criar um novo agendamento'}
              </p>
            </div>

            {/* Form Body â€” Single Column (Negrita pattern) */}
            <form onSubmit={handleSave} className="flex flex-col flex-1 overflow-hidden">
              <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5 custom-scrollbar">

                  {/* Type Switcher */}
                  {isAdmin && (
                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted/20 p-1">
                      <button
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, type: 'appointment' }))}
                        className={`flex h-9 items-center justify-center gap-1.5 rounded-md px-3 text-center text-xs font-bold transition-colors
                          ${formData.type === 'appointment' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'}`}
                      >
                        <PenTool size={13} /> Agendamento
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, type: 'blocked' }))}
                        className={`flex h-9 items-center justify-center gap-1.5 rounded-md px-3 text-center text-xs font-bold transition-colors
                          ${formData.type === 'blocked' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'}`}
                      >
                        <Lock size={13} /> Bloquear horário
                      </button>
                    </div>
                  )}

                  {/* Multi-Service Selection */}
                  {formData.type !== 'blocked' && (
                    <div>
                      <label className="text-xs text-muted-foreground mb-1 block flex items-center gap-1">
                        <PenTool size={12} /> Sessões
                      </label>
                      <CustomDropdown
                        value=""
                        onChange={(v) => {
                          if (v && !formData.selectedServices.includes(v)) {
                            const svc = services.find(s => s.id === v);
                            setFormData(prev => ({
                              ...prev,
                              selectedServices: [...prev.selectedServices, v],
                              serviceId: prev.selectedServices.length === 0 ? v : prev.serviceId,
                              title: prev.title || svc?.name || '',
                            }));
                          }
                        }}
                        options={[
                          { value: '', label: 'Adicionar sessão...' },
                          ...services.filter(s => s.active && !formData.selectedServices.includes(s.id)).map(s => {
                            const disc = clientPlanInfo?.discountMap[s.id] || 0;
                            const priceLabel = disc > 0
                              ? `${s.name} (${s.duration || 30} min) — R$ ${(s.price * (1 - disc / 100)).toFixed(2)} (${disc === 100 ? 'Grátis' : `-${disc}%`})`
                              : `${s.name} ${s.duration ? `(${s.duration} min)` : ''} - R$ ${s.price.toFixed(2)}`;
                            return {
                              value: s.id,
                              label: priceLabel,
                              icon: disc > 0 ? <Tag size={12} className="text-emerald-400" /> : <PenTool size={12} />,
                            };
                          })
                        ]}
                      />

                      {/* Service Chips */}
                      {formData.selectedServices.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {formData.selectedServices.map(svcId => {
                            const svc = services.find(s => s.id === svcId);
                            const info = selectedServiceDetails.perService.find(p => p.id === svcId);
                            if (!svc && !info) return null;
                            const hasDisc = info && info.discountPct > 0;
                            const lockedFromQuote = !!(info as any)?.lockedFromQuote;
                            return (
                              <div
                                key={svcId}
                                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${hasDisc ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-primary/10 border-primary/20 text-primary'}`}
                              >
                                {hasDisc ? <Tag size={10} /> : <PenTool size={10} />}
                                <span>{info?.name || svc?.name || 'Sessão'}</span>
                                <span className="text-muted-foreground text-[10px]">{info?.duration || svc?.duration || 30} min</span>
                                {hasDisc ? (
                                  <>
                                    <span className="text-muted-foreground text-[10px] line-through opacity-50">R${Number(info.originalPrice || 0).toFixed(0)}</span>
                                    <span className="text-emerald-400 text-[10px] font-bold">
                                      {info.discountPct === 100 ? 'Grátis' : `R$${info.discountedPrice.toFixed(0)}`}
                                    </span>
                                  </>
                                ) : lockedFromQuote ? (
                                  <span className="text-muted-foreground text-[10px]">R${Number(info?.originalPrice || 0).toFixed(0)}</span>
                                ) : (
                                  <span className="text-muted-foreground text-[10px]">R${Number(svc?.price || 0).toFixed(0)}</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setFormData(prev => ({
                                    ...prev,
                                    selectedServices: prev.selectedServices.filter(id => id !== svcId),
                                    serviceId: prev.selectedServices.filter(id => id !== svcId)[0] || '',
                                  }))}
                                  className="ml-0.5 opacity-50 hover:opacity-100 transition-opacity"
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            );
                          })}
                          <div className="flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-bold bg-muted text-muted-foreground">
                            <Clock size={10} /> {selectedServiceDetails.totalDuration} min
                            <DollarSign size={10} />
                            {selectedServiceDetails.hasDiscount ? (
                              <>
                                <span className="line-through opacity-50">R$ {selectedServiceDetails.totalPrice.toFixed(2)}</span>
                                <span className="text-emerald-400 font-black">R$ {selectedServiceDetails.totalDiscounted.toFixed(2)}</span>
                              </>
                            ) : (
                              <span>R$ {selectedServiceDetails.totalPrice.toFixed(2)}</span>
                            )}
                          </div>
                          {selectedServiceDetails.hasDiscount && (
                            <div className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              <BadgePercent size={10} /> Economia do plano: R$ {selectedServiceDetails.totalSavings.toFixed(2)}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Title */}
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block flex items-center gap-1">
                      <CalendarIcon size={12} /> {formData.type === 'blocked' ? 'Motivo do bloqueio' : 'Título'}
                    </label>
                    <input
                      type="text"
                      value={formData.title}
                      onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))}
                      className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring transition-all"
                      placeholder={formData.type === 'blocked' ? 'Ex: Almoço, Reunião...' : 'Preenchido automaticamente pela sessão'}
                    />
                  </div>

                  {/* Professional */}
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block flex items-center gap-1">
                      <User size={12} /> Profissional
                    </label>
                    <CustomDropdown
                      value={formData.technicianId}
                      onChange={v => setFormData(prev => ({ ...prev, technicianId: v }))}
                      options={[
                        { value: '', label: 'Selecione um profissional...' },
                        ...activeTechnicians.map(b => ({ value: b.id, label: `${b.name}${b.station ? ` (Estação ${b.station})` : ''}`, icon: <User size={12} /> }))
                      ]}
                    />
                  </div>

                  {/* Client */}
                  {formData.type !== 'blocked' && (
                    <div>
                      <label className="text-xs text-muted-foreground mb-1 block flex items-center gap-1">
                        <Users size={12} /> Cliente
                      </label>
                      <CustomDropdown
                        value={formData.clientId}
                        onChange={v => {
                          const selectedClient = clients.find(c => c.id === v);
                          setFormData(prev => ({ ...prev, clientId: v, client: selectedClient?.name || '' }));
                          if (v) setShowNewClient(false);
                        }}
                        options={[
                          { value: '', label: 'Cliente avulso' },
                          ...clients.map(c => ({ value: c.id, label: `${c.name}${c.phone ? ` - ${c.phone}` : ''}`, icon: <Users size={12} /> }))
                        ]}
                      />

                      {!showNewClient && !formData.clientId && (
                        <div className="mt-2">
                          <label className="text-[10px] text-muted-foreground mb-0.5 block flex items-center gap-1">
                            <User size={10} /> Nome do cliente avulso{agendaSettings.requireClient ? ' *' : ''}
                          </label>
                          <input
                            type="text"
                            value={formData.client}
                            onChange={(e) => setFormData(prev => ({ ...prev, client: e.target.value, clientId: '' }))}
                            className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            placeholder="Digite o nome do cliente"
                          />
                        </div>
                      )}

                      {/* 🧠 Intelligent Subscriber Banner */}
                      {clientPlanInfo && (
                        <div className={`mt-2 p-2.5 rounded-lg text-[11px] space-y-1.5 ring-1 ring-inset ${
                          clientPlanInfo.isBlocked
                            ? 'bg-amber-500/5 ring-amber-500/30'
                            : 'bg-emerald-500/5 ring-emerald-500/30'
                        }`}>
                          <div className="flex items-center gap-1.5 font-bold">
                            <Crown size={12} className="text-amber-400" />
                            <span className="text-foreground">{clientPlanInfo.planName}</span>
                            {clientPlanInfo.maxUses && (
                              <span className={`ml-auto text-[10px] font-medium px-1.5 py-0.5 rounded-full ${
                                clientPlanInfo.atLimit ? 'bg-red-500/10 text-red-400' :
                                clientPlanInfo.nearLimit ? 'bg-amber-500/10 text-amber-400' :
                                'bg-muted text-muted-foreground'
                              }`}>
                                {clientPlanInfo.usesThisMonth}/{clientPlanInfo.maxUses} usos
                              </span>
                            )}
                          </div>
                          {/* Per-service discounts */}
                          {Object.keys(clientPlanInfo.discountMap).length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {Object.entries(clientPlanInfo.discountMap).map(([svcId, disc]) => {
                                const svc = services.find(s => s.id === svcId);
                                if (!svc) return null;
                                return (
                                  <span key={svcId} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 text-[9px] font-semibold">
                                    <Tag size={8} /> {svc.name}: {disc === 100 ? 'Grátis' : `-${disc}%`}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                          {/* Warnings */}
                          {clientPlanInfo.technicianExcluded && (
                            <div className="flex items-center gap-1 text-amber-400 text-[10px]">
                              <AlertCircle size={10} /> Desconto não válido com {clientPlanInfo.technicianName || 'este profissional'}
                            </div>
                          )}
                          {clientPlanInfo.dayDisabled && (
                            <div className="flex items-center gap-1 text-amber-400 text-[10px]">
                              <AlertCircle size={10} /> Desconto não válido neste dia da semana
                            </div>
                          )}
                          {clientPlanInfo.atLimit && (
                            <div className="flex items-center gap-1 text-red-400 text-[10px]">
                              <AlertCircle size={10} /> Limite de usos do mês atingido
                            </div>
                          )}
                          {clientPlanInfo.nearLimit && !clientPlanInfo.atLimit && (
                            <div className="flex items-center gap-1 text-amber-400 text-[10px]">
                              <AlertCircle size={10} /> Apenas {clientPlanInfo.usesRemaining} usos restantes este mês
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline New Client (only in New mode) */}
                      {!editingEventId && (
                        <>
                          <button
                            type="button"
                            onClick={() => setShowNewClient(prev => !prev)}
                            className={`mt-2 text-xs font-medium flex items-center gap-1 transition-colors ${showNewClient ? 'text-primary' : 'text-muted-foreground hover:text-primary'}`}
                          >
                            <UserPlus size={12} /> {showNewClient ? 'Cancelar cadastro' : 'Cadastrar novo cliente'}
                          </button>

                          {showNewClient && (
                            <div className="mt-2 p-3 rounded-lg border space-y-2.5 bg-muted/20 border-border">
                              <div>
                                <label className="text-[10px] text-muted-foreground mb-0.5 block flex items-center gap-1">
                                  <User size={10} /> Nome *
                                </label>
                                <input
                                  type="text"
                                  value={newClientData.name}
                                  onChange={(e) => setNewClientData(prev => ({ ...prev, name: e.target.value }))}
                                  className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                  placeholder="Nome completo"
                                />
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="text-[10px] text-muted-foreground mb-0.5 block flex items-center gap-1">
                                    <Mail size={10} /> E-mail
                                  </label>
                                  <input
                                    type="email"
                                    value={newClientData.email}
                                    onChange={(e) => setNewClientData(prev => ({ ...prev, email: e.target.value }))}
                                    className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                    placeholder="email@exemplo.com"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-muted-foreground mb-0.5 block flex items-center gap-1">
                                    <Phone size={10} /> Contato
                                  </label>
                                  <input
                                    type="tel"
                                    value={newClientData.phone}
                                    onChange={(e) => setNewClientData(prev => ({ ...prev, phone: e.target.value }))}
                                    className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                    placeholder="(11) 99999-9999"
                                  />
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="text-[10px] text-muted-foreground mb-0.5 block flex items-center gap-1">
                                    <Gift size={10} /> Aniversário
                                  </label>
                                  <input
                                    type="date"
                                    value={newClientData.birthday}
                                    onChange={(e) => setNewClientData(prev => ({ ...prev, birthday: e.target.value }))}
                                    className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring [color-scheme:dark]"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] text-muted-foreground mb-0.5 block flex items-center gap-1">
                                    <User size={10} /> Gênero
                                  </label>
                                  <CustomDropdown
                                    value={newClientData.gender}
                                    onChange={v => setNewClientData(prev => ({ ...prev, gender: v }))}
                                    options={[
                                      { value: '', label: 'Selecionar...' },
                                      { value: 'M', label: 'Masculino' },
                                      { value: 'F', label: 'Feminino' },
                                      { value: 'O', label: 'Outro' }
                                    ]}
                                  />
                                </div>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {formData.type !== 'blocked' && (
                    <div>
                      <label className="text-xs text-muted-foreground mb-1 block flex items-center gap-1">
                        <BadgePercent size={12} /> Canal da comissão
                      </label>
                      <CustomDropdown
                        value={formData.bookingChannel}
                        onChange={v => setFormData(prev => ({ ...prev, bookingChannel: normalizeBookingChannel(v) }))}
                        options={Object.entries(BOOKING_CHANNEL_LABELS).map(([value, label]) => ({ value, label }))}
                      />
                    </div>
                  )}

                  {/* Date + Time */}
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs text-muted-foreground mb-1 block flex items-center gap-1">
                        <CalendarIcon size={12} /> Data
                      </label>
                      <input
                        type="date"
                        value={formData.date}
                        onChange={(e) => setFormData(prev => ({ ...prev, date: e.target.value }))}
                        className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring [color-scheme:dark]"
                        required
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground mb-1 block flex items-center gap-1">
                        <Clock size={12} /> Início
                      </label>
                      <CustomDropdown
                        value={formData.startTime}
                        onChange={v => {
                          const totalDur = selectedServiceDetails.totalDuration || 30;
                          setFormData(prev => ({
                            ...prev,
                            startTime: v,
                            endTime: formData.selectedServices.length > 0 ? addMinutes(v, totalDur) : prev.endTime,
                          }));
                        }}
                        options={startTimeOptions.map(t => ({ value: t, label: t }))}
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground mb-1 block flex items-center gap-1">
                        <Clock size={12} /> Fim
                      </label>
                      <CustomDropdown
                        value={formData.endTime}
                        onChange={v => setFormData(prev => ({ ...prev, endTime: v }))}
                        options={endTimeOptions.map(t => ({ value: t, label: t }))}
                      />
                    </div>
                  </div>

                  {/* Warnings */}
                  {!isTimeValid && formData.startTime && formData.endTime && (
                    <div className="flex items-center gap-2 text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                      <AlertCircle size={14} />
                      O horário de término deve ser posterior ao de início.
                    </div>
                  )}
                  {conflictingEvents.length > 0 && (
                    <div className="flex items-start gap-2 text-xs rounded-lg px-3 py-2.5 border bg-amber-500/15 text-amber-400 border-amber-500/25">
                      <AlertCircle size={14} className="shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">Conflito de horário detectado</div>
                        <div className="mt-0.5 opacity-80">
                          {conflictingEvents.map(ev => (
                            <span key={ev.id} className="block">{ev.title} ({ev.startTime}-{ev.endTime})</span>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                  {/* Separator */}
                  <div className="border-t border-border" />

                  {/* Live Summary Card */}
                  <div className="rounded-lg border border-border bg-muted/20 p-4">
                    <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-1.5">
                      <CalendarIcon size={12} className="text-primary" /> Resumo
                    </h4>
                    <div className="space-y-2">
                      {formData.date && (
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Data</span>
                          <span className="font-medium text-foreground">
                            {new Date(formData.date + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' })}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Horário</span>
                        <span className="font-medium text-foreground">{formData.startTime} - {formData.endTime}</span>
                      </div>
                      {formData.type !== 'blocked' && (
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Canal</span>
                          <span className="font-medium text-foreground">{BOOKING_CHANNEL_LABELS[normalizeBookingChannel(formData.bookingChannel)]}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Duração</span>
                        <span className="font-medium text-foreground">{getMinutes(formData.endTime) - getMinutes(formData.startTime)} min</span>
                      </div>
                      {formData.selectedServices.length > 0 && (
                        <>
                          <div className="border-t border-border my-1" />
                          {selectedServiceDetails.perService.map(info => (
                            <div key={info.id} className="flex items-center justify-between text-xs">
                              <span className="text-muted-foreground">{info.name}</span>
                              {info.discountPct > 0 ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-muted-foreground line-through opacity-50 text-[10px]">R$ {info.originalPrice.toFixed(2)}</span>
                                  <span className="font-medium text-emerald-400">
                                    {info.discountPct === 100 ? 'Grátis' : `R$ ${info.discountedPrice.toFixed(2)}`}
                                  </span>
                                </div>
                              ) : (
                                <span className="font-medium text-foreground">R$ {info.originalPrice.toFixed(2)}</span>
                              )}
                            </div>
                          ))}
                          {selectedServiceDetails.hasDiscount && (
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-emerald-400 flex items-center gap-1"><BadgePercent size={10} /> Economia</span>
                              <span className="font-bold text-emerald-400">- R$ {selectedServiceDetails.totalSavings.toFixed(2)}</span>
                            </div>
                          )}
                          <div className="border-t border-border my-1" />
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-foreground">Total</span>
                            <span className={`font-bold ${selectedServiceDetails.hasDiscount ? 'text-emerald-400' : 'text-primary'}`}>
                              R$ {selectedServiceDetails.totalDiscounted.toFixed(2)}
                            </span>
                          </div>
                        </>
                      )}
                      {formData.technicianId && (
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Profissional</span>
                          <span className="font-medium text-foreground">
                            {activeTechnicians.find(b => b.id === formData.technicianId)?.name || '-'}
                          </span>
                        </div>
                      )}
                      {formData.client && (
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Cliente</span>
                          <span className="font-medium text-foreground">{formData.client}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Observations */}
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Observações</label>
                    <textarea
                      value={formData.observation}
                      onChange={(e) => setFormData(prev => ({ ...prev, observation: e.target.value }))}
                      className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none"
                      rows={3}
                      placeholder="Anotações internas..."
                    />
                  </div>

                  {/* Status (edit only) */}
                  {editingEventId && formData.type !== 'blocked' && (
                    <div>
                      <label className="text-xs text-muted-foreground mb-1 block flex items-center gap-1">
                        <CheckCircle2 size={12} /> Status
                      </label>
                      <CustomDropdown
                        value={formData.status}
                        onChange={v => setFormData(prev => ({ ...prev, status: v }))}
                        options={STATUS_OPTIONS.map(opt => ({ value: opt.value, label: opt.label, dot: opt.color }))}
                      />
                    </div>
                  )}

                  {/* Repeat Booking (new only) */}
                  {!editingEventId && formData.type !== 'blocked' && (
                    <div className="rounded-lg border border-border bg-muted/20 p-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                          <Repeat size={12} className="text-primary" /> Repetir agendamento
                        </label>
                        <button
                          type="button"
                          onClick={() => setRepeatEnabled(prev => !prev)}
                          className={`w-9 h-5 rounded-full transition-colors relative ${repeatEnabled ? 'bg-primary' : 'bg-muted'}`}
                        >
                          <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${repeatEnabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                        </button>
                      </div>
                      {repeatEnabled && (
                        <div className="mt-3 space-y-2">
                          <div>
                            <label className="text-[10px] text-muted-foreground mb-0.5 block">Frequência</label>
                            <CustomDropdown
                              value={repeatConfig.frequency}
                              onChange={v => setRepeatConfig(prev => ({ ...prev, frequency: v as any }))}
                              options={[
                                { value: 'weekly', label: 'Semanal' },
                                { value: 'biweekly', label: 'Quinzenal' },
                                { value: 'monthly', label: 'Mensal' }
                              ]}
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-muted-foreground mb-0.5 block">Quantidade</label>
                            <CustomDropdown
                              value={String(repeatConfig.count)}
                              onChange={v => setRepeatConfig(prev => ({ ...prev, count: Number(v) }))}
                              options={[2, 4, 8, 12].map(n => ({ value: String(n), label: `${n} vezes` }))}
                            />
                          </div>
                          <p className="text-[10px] text-muted-foreground">
                            Serão criados {repeatConfig.count} agendamentos no total
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* F3: Desmembrar compound event */}
                  {editingEventId && formData.type !== 'blocked' && (() => {
                    const editEv = events.find(ev => ev.id === editingEventId);
                    if (!editEv?.serviceSlots || editEv.serviceSlots.length < 2) return null;
                    return (
                      <div className="rounded-lg border border-border bg-muted/20 p-3">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                            <PenTool size={12} className="text-primary" /> Desmembrar sessões
                          </label>
                          <button
                            type="button"
                            onClick={() => setSplitMode(prev => !prev)}
                            className={`w-9 h-5 rounded-full transition-colors relative ${splitMode ? 'bg-primary' : 'bg-muted'}`}
                          >
                            <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${splitMode ? 'translate-x-4' : 'translate-x-0.5'}`} />
                          </button>
                        </div>
                        {splitMode && (
                          <div className="mt-3 space-y-2">
                            <p className="text-[10px] text-muted-foreground">Mova uma sub-sessão para outro profissional:</p>
                            {editEv.serviceSlots.map((ss: any, idx: number) => (
                              <div key={idx} className="flex items-center justify-between p-2 rounded-lg border border-border">
                                <div>
                                  <p className="text-xs font-semibold text-foreground">{ss.serviceName}</p>
                                  <p className="text-[10px] text-muted-foreground">{ss.startTime} - {ss.endTime} · {ss.duration} min</p>
                                </div>
                                <select
                                  className="text-[10px] bg-muted border border-border rounded px-1.5 py-1 text-foreground"
                                  defaultValue=""
                                  onChange={async (e) => {
                                    const newTechnicianId = e.target.value;
                                    if (!newTechnicianId) return;
                                    const newBarber = members.find(tm => tm.id === newTechnicianId);
                                    if (!newBarber) return;
                                    const result = await splitServiceFromEvent(editingEventId!, idx, newTechnicianId, newBarber.name || newBarber.id);
                                    if (result.success) {
                                      toast.success('Sessão movida com sucesso!');
                                      applyLocalSplit(editEv, idx, newTechnicianId, newBarber.name || newBarber.id, result.newEventId || crypto.randomUUID());
                                      setSplitMode(false);
                                    } else {
                                      toast.error('Erro ao desmembrar', result.error || '');
                                    }
                                  }}
                                >
                                  <option value="">Mover para...</option>
                                  {members
                                    .filter(tm => tm.id !== editEv.technicianId && tm.active !== false)
                                    .map(tm => (
                                      <option key={tm.id} value={tm.id}>{tm.name || tm.id}</option>
                                    ))}
                                </select>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}

              </div>

              {/* Footer â€” pinned (Negrita pattern) */}
              <div className="flex-shrink-0 border-t border-border p-4 flex justify-end gap-3 bg-background">
                {editingEventId && (
                  <button
                    type="button"
                    onClick={() => handleDelete(editingEventId)}
                    className="flex h-10 items-center justify-center rounded-full border border-red-500/30 bg-red-500/10 px-4 text-sm font-semibold text-red-500 transition-colors hover:bg-red-500/20"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="h-10 rounded-full border border-input px-5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!isFormValid || !isTimeValid}
                  className={`flex h-10 flex-1 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition-colors
                    ${(!isFormValid || !isTimeValid)
                      ? 'bg-muted text-muted-foreground cursor-not-allowed'
                      : 'bg-primary hover:bg-primary/90 text-white'
                    }`}
                >
                  {editingEventId ? 'Salvar alterações' : (formData.type === 'blocked' ? 'Bloquear horário' :
                    repeatEnabled ? `Criar ${repeatConfig.count} agendamentos` : 'Criar agendamento')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* â”€â”€ Page Title (outside toolbar, like other pages) â”€â”€ */}
      <div className="col-span-full mb-2 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Agenda</h1>
          <p className="text-sm text-muted-foreground">
            {view === 'day'
              ? currentDate.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
              : view === 'month'
                ? `${monthNames[currentDate.getMonth()]} ${currentDate.getFullYear()}`
                : (() => {
                  const startOfWeek = new Date(currentDate);
                  startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());
                  const endOfWeek = new Date(startOfWeek);
                  endOfWeek.setDate(startOfWeek.getDate() + 6);
                  return `${formatNavDate(startOfWeek)} - ${formatNavDate(endOfWeek)}, ${endOfWeek.getFullYear()}`;
                })()
            }
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* New Appointment */}
          <button
            onClick={() => handleOpenModal()}
            className="flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-primary px-4 text-sm font-semibold text-white transition-all hover:bg-primary/90"
          >
            <Plus size={18} /> Novo
          </button>
          {/* Config */}
          <button
            onClick={() => setShowSettings(true)}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-input bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
            title="Configurações"
          >
            <Settings2 size={16} />
          </button>
          {/* History */}
          <button
            onClick={() => setShowHistory(true)}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-input bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
            title="Histórico"
          >
            <History size={16} />
          </button>
        </div>
      </div>

      {rescheduleRequests.length > 0 && (
        <section className="col-span-full rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
          <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground">Solicitações de remarcação</h2>
              <p className="text-xs text-muted-foreground">Aprove para mover a agenda ou recuse para manter o horário atual.</p>
            </div>
            <span className="inline-flex h-7 w-fit items-center rounded-full border border-amber-500/30 bg-background/50 px-3 text-xs font-bold text-amber-600">
              {rescheduleRequests.length} pendente{rescheduleRequests.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="grid gap-2 lg:grid-cols-2">
            {rescheduleRequests.slice(0, 4).map(request => {
              const busy = reviewingRescheduleId === request.id;
              const currentLabel = [request.currentDate, request.currentStartTime].filter(Boolean).join(' às ') || 'horário atual';
              const requestedLabel = [request.requestedDate, request.requestedStartTime].filter(Boolean).join(' às ');
              return (
                <div key={request.id} className="rounded-lg border border-border bg-card p-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-foreground">{request.clientName || 'Cliente'}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {currentLabel} → <strong className="text-foreground">{requestedLabel}</strong>
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {[request.professionalName, request.projectId ? 'Projeto vinculado' : null].filter(Boolean).join(' · ') || 'Profissional a definir'}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() => handleRejectReschedule(request)}
                        disabled={busy}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-input px-3 text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
                        Recusar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApproveReschedule(request)}
                        disabled={busy}
                        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-primary px-3 text-xs font-bold text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
                      >
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        Aprovar
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {rescheduleRequests.length > 4 && (
            <p className="mt-2 text-xs text-muted-foreground">Mostrando 4 primeiras solicitações. Resolva essas para ver as próximas.</p>
          )}
        </section>
      )}

      {/* â”€â”€ Toolbar (Enterprise bar â€” spans full width) â”€â”€ */}
      <header className="col-span-full flex flex-col gap-3 rounded-lg border border-border bg-card p-3 lg:flex-row lg:items-center lg:justify-between">
        {/* Left: Toggle + Stats */}
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setSidebarCollapsed(prev => !prev)}
            className="hidden h-9 w-9 items-center justify-center rounded-full border border-input text-muted-foreground transition-colors hover:bg-muted hover:text-primary lg:flex"
            title={sidebarCollapsed ? 'Mostrar sidebar' : 'Ocultar sidebar'}
          >
            {sidebarCollapsed ? <PanelLeft size={16} /> : <PanelLeftClose size={16} />}
          </button>

          {view !== 'month' && (
            <div className="hidden items-center gap-1.5 lg:flex">
              <button onClick={handlePrev} className="flex h-9 w-9 items-center justify-center rounded-full border border-input text-muted-foreground transition-colors hover:bg-muted">
                <ChevronLeft size={14} />
              </button>
              <button
                onClick={handleReset}
                className="h-9 min-w-[112px] rounded-full border border-input bg-card px-3.5 text-center text-xs font-bold text-foreground transition-colors hover:bg-muted"
              >
                {view === 'day' ? formatNavDate(currentDate) : 'Semana'}
              </button>
              <button onClick={handleNext} className="flex h-9 w-9 items-center justify-center rounded-full border border-input text-muted-foreground transition-colors hover:bg-muted">
                <ChevronRight size={14} />
              </button>
              {todayStats.total > 0 && (
                <div className="ml-1 flex h-8 items-center gap-2 rounded-full border border-border bg-muted/30 px-3 text-xs">
                  <strong className="text-foreground">{todayStats.total}</strong>
                  <span className="text-muted-foreground">•</span>
                  <span className="text-emerald-500 font-semibold">R$</span>
                  <strong className="text-foreground">{todayStats.revenue.toFixed(0)}</strong>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Search + Zoom */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
          {/* Search */}
          <div className="flex h-10 min-w-0 items-center gap-2 rounded-full border border-input bg-background px-3 sm:min-w-[260px]">
            <Search size={14} className="text-muted-foreground" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar cliente, sessão..."
              className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>

          <div className="flex h-10 items-center gap-1 rounded-full border border-input bg-card px-1">
            <button
              onClick={() => handleZoom(-10)}
              disabled={zoomLevel <= 50}
              className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-primary disabled:opacity-30"
              title="Diminuir zoom (Ctrl+Scroll)"
            >
              -
            </button>
            <span className="w-9 text-center text-[10px] font-bold tabular-nums text-muted-foreground">{zoomLevel}%</span>
            <button
              onClick={() => handleZoom(10)}
              disabled={zoomLevel >= 200}
              className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-primary disabled:opacity-30"
              title="Aumentar zoom (Ctrl+Scroll)"
            >
              +
            </button>
          </div>
        </div>
      </header>

      {/* â”€â”€ Sidebar (Aside) â”€â”€ */}
      {!sidebarCollapsed && (
        <aside style={{ gridRow: '3', gridColumn: '1' }} className="hidden min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card lg:flex">
          {/* Mini Calendar */}
          <div className="px-4 py-3 border-b border-border">
            <div className="flex items-center justify-between mb-2.5">
              <span className="font-bold text-sm text-foreground">
                {monthNames[sidebarCalDate.getMonth()]} {sidebarCalDate.getFullYear()}
              </span>
              <div className="flex gap-1.5">
                <button
                  onClick={() => setSidebarCalDate(prev => { const d = new Date(prev); d.setMonth(d.getMonth() - 1); return d; })}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-input text-muted-foreground transition-colors hover:bg-muted"
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  onClick={() => setSidebarCalDate(prev => { const d = new Date(prev); d.setMonth(d.getMonth() + 1); return d; })}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-input text-muted-foreground transition-colors hover:bg-muted"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>

            {/* Day-of-week headers */}
            <div className="grid grid-cols-7 gap-1 mb-1">
              {weekDays.map(d => (
                <div key={d} className="text-center text-[11px] font-semibold py-1 text-muted-foreground">{d}</div>
              ))}
            </div>

            {/* Day cells */}
            <div className="grid grid-cols-7 gap-1">
              {buildMiniCalendar.map((cell, i) => {
                const isSelected = isSameDay(cell.date, currentDate);
                const isToday = isSameDay(cell.date, new Date());
                const eventKey = `${cell.date.getFullYear()}-${cell.date.getMonth()}-${cell.date.getDate()}`;
                const hasEvents = (eventCountByDay[eventKey] || 0) > 0;

                return (
                  <button
                    key={i}
                    onClick={() => {
                      setCurrentDate(cell.date);
                      if (view !== 'day') setView('day');
                    }}
                    className={`relative py-1.5 rounded-lg text-xs font-bold transition-all text-center
                      ${!cell.inMonth ? 'opacity-30' : ''}
                      ${isSelected
                        ? 'bg-primary text-white scale-105'
                        : isToday
                          ? `border border-primary/50 text-primary bg-primary/10`
                          : 'text-foreground hover:bg-muted/50'
                      }
                    `}
                  >
                    {cell.day}
                    {/* Event dot */}
                    {hasEvents && !isSelected && (
                      <div className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-primary" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Appointments */}
          <div className="flex min-h-0 flex-1 flex-col px-4 py-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Agendamentos
              </div>
              <span className="inline-flex h-6 items-center rounded-full border border-border bg-muted/30 px-2 text-[10px] font-semibold text-muted-foreground">
                {sidebarAgendaEvents.length}
              </span>
            </div>

            {sidebarAgendaEvents.length === 0 ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/10 px-3 py-4 text-center">
                <CalendarIcon size={16} className="mx-auto mb-1 text-muted-foreground/60" />
                <p className="text-xs font-medium text-foreground">Nenhum agendamento</p>
                <p className="text-[10px] text-muted-foreground">Selecione um horário na agenda para criar.</p>
              </div>
            ) : (
              <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1 custom-scrollbar">
                {sidebarAgendaEvents.map(ev => {
                  const status = STATUS_OPTIONS.find(option => option.value === ev.status);
                  const statusBadgeClass = statusBadgeStyles[ev.status || ''] || 'border-border bg-muted/20 text-muted-foreground';
                  const techName = ev.technicianName || activeTechnicians.find(technician => technician.id === ev.technicianId)?.name;
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => handleOpenModal(ev)}
                      onContextMenu={(e) => {
                        if (ev.type === 'blocked') return;
                        e.preventDefault();
                        e.stopPropagation();
                        setSidebarContextMenu({ event: ev, position: { x: e.clientX, y: e.clientY } });
                      }}
                      className="w-full rounded-lg border border-border bg-muted/10 px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            {ev.type === 'blocked' ? <Lock size={12} className="shrink-0 text-muted-foreground" /> : <Clock size={12} className="shrink-0 text-primary" />}
                            <span>{ev.startTime} - {ev.endTime}</span>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {ev.client || ev.title || ev.serviceName || 'Agendamento'}
                          </p>
                          {(ev.serviceName || techName) && (
                            <p className="mt-0.5 truncate text-[10px] text-muted-foreground/80">
                              {[ev.serviceName, techName].filter(Boolean).join(' · ')}
                            </p>
                          )}
                        </div>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-semibold ${ev.type === 'blocked' ? 'border-border bg-card text-muted-foreground' : statusBadgeClass}`}>
                          {ev.type === 'blocked' ? 'Bloqueio' : status?.label || 'Agendado'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

        </aside>
      )}

      {/* Time Column (independent grid item, day view only) */}
      {view === 'day' && (
        <div
          ref={timeColRef}
          style={{ gridRow: '3', gridColumn: timeColumn }}
          className="hidden min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card lg:flex"
        >
          {/* Header */}
          <div className="flex h-12 shrink-0 items-center justify-center border-b border-border">
            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Hora</span>
          </div>
          {/* Time labels body (syncs vertically with grid via scrollRef) */}
          <div className="flex-1 overflow-hidden relative">
            {/* Spacer to align with grid content below sticky header */}
            <div style={{ height: `${timeSpacerH}px` }} />
            <div className="relative" style={{ height: `${(END_HOUR - START_HOUR) * HOUR_HEIGHT}px` }}>
              {HOUR_LABELS.map((label, i) => {
                const hourTop = i * HOUR_HEIGHT;
                const halfTop = hourTop + SLOT_HEIGHT;
                const h = START_HOUR + i;
                const halfLabel = `${String(h).padStart(2, '0')}:30`;
                return (
                  <React.Fragment key={label}>
                    <div className="absolute left-0 right-0 flex flex-col items-center" style={{ top: `${hourTop}px`, transform: 'translateY(-100%)' }}>
                      <span className="text-[11px] font-semibold text-muted-foreground leading-tight">{label}</span>
                      <div className="w-6 border-t border-border mt-0.5" />
                    </div>
                    {h < END_HOUR && (
                      <div className="absolute left-0 right-0 flex flex-col items-center" style={{ top: `${halfTop}px`, transform: 'translateY(-100%)' }}>
                        <span className="text-[10px] text-muted-foreground/50 leading-tight">{halfLabel}</span>
                        <div className="w-4 border-t border-border/40 mt-0.5" />
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
              {/* Current time indicator */}
              {isSameDay(currentDate, now) && (now.getHours() * 60 + now.getMinutes()) >= START_HOUR * 60 && (now.getHours() * 60 + now.getMinutes()) <= END_HOUR * 60 && (
                <div className="absolute left-0 right-0 z-10 pointer-events-none text-center" style={{ top: `${((now.getHours() * 60 + now.getMinutes() - START_HOUR * 60) / 60) * HOUR_HEIGHT - 7}px` }}>
                  <span className="text-[9px] font-bold text-red-500 bg-card px-1 rounded">
                    {now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="col-span-full flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card [grid-row:3] lg:[grid-column:var(--agenda-content-col)]">
        {/* Main Top Bar (Day nav + controls) */}
        <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2.5 lg:hidden">
          <div className="flex items-center gap-2 lg:hidden">
            <div className="flex items-center gap-1.5">
              <button onClick={handlePrev} className="flex h-9 w-9 items-center justify-center rounded-full border border-input text-muted-foreground transition-colors hover:bg-muted">
                <ChevronLeft size={14} />
              </button>
              <button
                onClick={handleReset}
                className="h-9 min-w-[110px] rounded-full border border-input bg-card px-3.5 text-center text-xs font-bold text-foreground transition-colors hover:bg-muted"
              >
                {view === 'day' ? formatNavDate(currentDate) :
                  view === 'month' ? monthNames[currentDate.getMonth()] : 'Semana'}
              </button>
              <button onClick={handleNext} className="flex h-9 w-9 items-center justify-center rounded-full border border-input text-muted-foreground transition-colors hover:bg-muted">
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Grid Content */}
        <div className="flex-1 overflow-hidden flex flex-col">
          {view === 'month' ? renderMonthView() : view === 'week' ? renderWeekView() : renderDayView()}
        </div>
      </div>

      {sidebarContextMenu && (
        <AgendaEventContextMenu
          event={sidebarContextMenu.event}
          position={sidebarContextMenu.position}
          onClose={() => setSidebarContextMenu(null)}
          onStatusChange={handleStatusChange}
          onEdit={() => handleOpenModal(sidebarContextMenu.event)}
          onDelete={(id) => handleDelete(id)}
          onMerge={handleMerge}
        />
      )}

      {/* â”€â”€ History Modal â”€â”€ */}
      <HistoryModal
        isOpen={showHistory}
        onClose={() => setShowHistory(false)}
        title="Histórico de agendamentos"
        items={events.map(eventToHistoryItem)}
        members={members}
        itemType="event"
      />

      {/* â”€â”€ Settings Modal (Floating) â”€â”€ */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-background border border-border sm:rounded-lg shadow-md w-full max-w-xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[85vh] p-0">
            {/* Header */}
            <div className="flex-shrink-0 px-6 pb-2 pt-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-base font-semibold text-foreground">
                  <Settings2 className="w-5 h-5 text-primary" />
                  Configurações
                </div>
                <button onClick={() => setShowSettings(false)} className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                  <X size={16} />
                </button>
              </div>
              <p className="text-sm text-muted-foreground">Personalize sua agenda</p>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-4 space-y-5">

              {/* ══ Section: Horário ══ */}
              <div className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Clock size={14} className="text-primary" />
                  <h4 className="text-sm font-semibold">Horário de funcionamento</h4>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-[11px] text-muted-foreground mb-1 block">Início</label>
                    <CustomDropdown value={String(agendaSettings.startHour)} onChange={v => setAgendaSettings(prev => ({ ...prev, startHour: Number(v) }))} options={Array.from({ length: 12 }, (_, i) => i + 5).map(h => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }))} />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground mb-1 block">Término</label>
                    <CustomDropdown value={String(agendaSettings.endHour)} onChange={v => setAgendaSettings(prev => ({ ...prev, endHour: Number(v) }))} options={Array.from({ length: 12 }, (_, i) => i + 12).map(h => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }))} />
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="text-[11px] text-muted-foreground mb-1 block">Intervalo</label>
                    <CustomDropdown value={String(agendaSettings.slotInterval)} onChange={v => setAgendaSettings(prev => ({ ...prev, slotInterval: Number(v) as 15 | 30 | 60 }))} options={[{ value: '15', label: '15 min' }, { value: '30', label: '30 min' }, { value: '60', label: '60 min' }]} />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground mb-1 block">Pausa</label>
                    <CustomDropdown value={String(agendaSettings.bufferMinutes)} onChange={v => setAgendaSettings(prev => ({ ...prev, bufferMinutes: Number(v) }))} options={[{ value: '0', label: 'Sem' }, { value: '5', label: '5 min' }, { value: '10', label: '10 min' }, { value: '15', label: '15 min' }]} />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground mb-1 block">Duração padrão</label>
                    <CustomDropdown value={String(agendaSettings.defaultDuration)} onChange={v => setAgendaSettings(prev => ({ ...prev, defaultDuration: Number(v) }))} options={[{ value: '30', label: '30 min' }, { value: '45', label: '45 min' }, { value: '60', label: '60 min' }, { value: '90', label: '90 min' }]} />
                  </div>
                </div>
              </div>

              {/* â•â• Section: Regras â•â• */}
              <div className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Shield size={14} className="text-primary" />
                  <h4 className="text-sm font-semibold">Regras de agendamento</h4>
                </div>
                <div className="space-y-1.5">
                  {[
                    { key: 'requireService' as const, label: 'Exigir sessão', desc: 'Obrigar escolha de sessão', icon: <PenTool size={13} /> },
                    { key: 'requireClient' as const, label: 'Exigir cliente', desc: 'Obrigar nome do cliente', icon: <User size={13} /> },
                    { key: 'allowOverbooking' as const, label: 'Permitir sobreposição', desc: 'Dois agendamentos no mesmo horário', icon: <AlertCircle size={13} /> },
                    { key: 'autoAssignTechnician' as const, label: 'Atribuir profissional automaticamente', desc: 'Selecionar profissional automaticamente', icon: <Zap size={13} /> },
                  ].map(item => (
                    <label key={item.key} className="flex cursor-pointer items-center justify-between rounded-lg border border-border p-2.5 transition-all hover:border-primary/30 hover:bg-primary/5">
                      <div className="flex items-center gap-2.5">
                        <span className="text-muted-foreground">{item.icon}</span>
                        <div>
                          <div className="text-sm font-semibold text-foreground">{item.label}</div>
                          <div className="text-[10px] text-muted-foreground">{item.desc}</div>
                        </div>
                      </div>
                      <div className="relative shrink-0 ml-3">
                        <input type="checkbox" className="sr-only peer" checked={agendaSettings[item.key]} onChange={e => setAgendaSettings(prev => ({ ...prev, [item.key]: e.target.checked }))} />
                        <div className="w-9 h-5 rounded-full transition-colors peer-checked:bg-primary bg-muted" />
                        <div className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform peer-checked:translate-x-4 shadow" />
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* ══ Section: Visual & Inteligência ══ */}
              <div className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <LayoutGrid size={14} className="text-primary" />
                  <h4 className="text-sm font-semibold">Visual e comportamento</h4>
                </div>
                <div className="space-y-1.5">
                  {[
                    { key: 'showBreakTime' as const, label: 'Mostrar intervalos', desc: 'Exibir horários de pausa na grade', icon: <Clock size={13} /> },
                    { key: 'showOffDays' as const, label: 'Mostrar folgas', desc: 'Exibir bloqueio visual nos dias de folga', icon: <Eye size={13} /> },
                    { key: 'compactView' as const, label: 'Visualização compacta', desc: 'Blocos menores para ver mais horários', icon: <LayoutGrid size={13} /> },
                    { key: 'colorByStatus' as const, label: 'Cor por status', desc: 'Colorir cartões pelo status do atendimento', icon: <Palette size={13} /> },
                    { key: 'weekStartsOnMonday' as const, label: 'Semana na segunda', desc: 'Segunda-feira como primeiro dia', icon: <CalendarIcon size={13} /> },
                  ].map(item => (
                    <label key={item.key} className="flex cursor-pointer items-center justify-between rounded-lg border border-border p-2.5 transition-all hover:border-primary/30 hover:bg-primary/5">
                      <div className="flex items-center gap-2.5">
                        <span className="text-muted-foreground">{item.icon}</span>
                        <div>
                          <div className="text-sm font-semibold text-foreground">{item.label}</div>
                          <div className="text-[10px] text-muted-foreground">{item.desc}</div>
                        </div>
                      </div>
                      <div className="relative shrink-0 ml-3">
                        <input type="checkbox" className="sr-only peer" checked={agendaSettings[item.key]} onChange={e => setAgendaSettings(prev => ({ ...prev, [item.key]: e.target.checked }))} />
                        <div className="w-9 h-5 rounded-full transition-colors peer-checked:bg-primary bg-muted" />
                        <div className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform peer-checked:translate-x-4 shadow" />
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* â•â• Section: Notificacoes â•â• */}
              <div className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Bell size={14} className="text-primary" />
                  <h4 className="text-sm font-semibold">Notificações e lembretes</h4>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] text-muted-foreground mb-1 block flex items-center gap-1">
                      <Timer size={11} /> Lembrete automático
                    </label>
                    <CustomDropdown value={String(agendaSettings.reminderMinutes)} onChange={v => setAgendaSettings(prev => ({ ...prev, reminderMinutes: Number(v) }))} options={[{ value: '0', label: 'Desabilitado' }, { value: '15', label: '15 min antes' }, { value: '30', label: '30 min antes' }, { value: '60', label: '1 hora antes' }, { value: '120', label: '2 horas antes' }]} />
                  </div>
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border p-2.5 transition-all hover:border-primary/30 hover:bg-primary/5">
                    <div className="flex items-center gap-2.5">
                      <span className="text-muted-foreground"><MessageCircle size={13} /></span>
                      <div>
                        <div className="text-sm font-semibold text-foreground">Lembrete via WhatsApp</div>
                        <div className="text-[10px] text-muted-foreground">Enviar lembrete automático ao cliente</div>
                      </div>
                    </div>
                    <div className="relative shrink-0 ml-3">
                      <input type="checkbox" className="sr-only peer" checked={agendaSettings.whatsappReminder} onChange={e => setAgendaSettings(prev => ({ ...prev, whatsappReminder: e.target.checked }))} />
                      <div className="w-9 h-5 rounded-full transition-colors peer-checked:bg-primary bg-muted" />
                      <div className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform peer-checked:translate-x-4 shadow" />
                    </div>
                  </label>
                </div>
              </div>

              {/* â•â• Section: Agendamento Online â•â• */}
              <div className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Globe size={14} className="text-primary" />
                  <h4 className="text-sm font-semibold">Agendamento online</h4>
                </div>
                <div className="space-y-2.5">
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border p-2.5 transition-all hover:border-primary/30 hover:bg-primary/5">
                    <div className="flex items-center gap-2.5">
                      <span className="text-muted-foreground"><Globe size={13} /></span>
                      <div>
                        <div className="text-sm font-semibold text-foreground">Habilitar agendamento online</div>
                        <div className="text-[10px] text-muted-foreground">Clientes agendam pelo app/site</div>
                      </div>
                    </div>
                    <div className="relative shrink-0 ml-3">
                      <input type="checkbox" className="sr-only peer" checked={agendaSettings.onlineBooking.enabled} onChange={e => setAgendaSettings(prev => ({ ...prev, onlineBooking: { ...prev.onlineBooking, enabled: e.target.checked } }))} />
                      <div className="w-9 h-5 rounded-full transition-colors peer-checked:bg-primary bg-muted" />
                      <div className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform peer-checked:translate-x-4 shadow" />
                    </div>
                  </label>

                  {agendaSettings.onlineBooking.enabled && (
                    <>
                      <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border p-2.5 transition-all hover:border-primary/30 hover:bg-primary/5">
                        <div className="flex items-center gap-2.5">
                          <span className="text-muted-foreground"><CheckCircle2 size={13} /></span>
                          <div>
                            <div className="text-sm font-semibold text-foreground">Confirmação automática</div>
                            <div className="text-[10px] text-muted-foreground">Confirmar agendamentos online automaticamente</div>
                          </div>
                        </div>
                        <div className="relative shrink-0 ml-3">
                          <input type="checkbox" className="sr-only peer" checked={agendaSettings.autoConfirmOnline} onChange={e => setAgendaSettings(prev => ({ ...prev, autoConfirmOnline: e.target.checked }))} />
                          <div className="w-9 h-5 rounded-full transition-colors peer-checked:bg-primary bg-muted" />
                          <div className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform peer-checked:translate-x-4 shadow" />
                        </div>
                      </label>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                        <label className="text-[11px] text-muted-foreground mb-1 block">Antecedência</label>
                          <CustomDropdown value={String(agendaSettings.onlineBooking.leadTimeMinutes)} onChange={v => setAgendaSettings(prev => ({ ...prev, onlineBooking: { ...prev.onlineBooking, leadTimeMinutes: Number(v) } }))} options={[{ value: '30', label: '30 min' }, { value: '60', label: '1 hora' }, { value: '120', label: '2 horas' }, { value: '240', label: '4 horas' }]} />
                        </div>
                        <div>
                          <label className="text-[11px] text-muted-foreground mb-1 block">Agendar até</label>
                          <CustomDropdown value={String(agendaSettings.onlineBooking.maxAdvanceDays)} onChange={v => setAgendaSettings(prev => ({ ...prev, onlineBooking: { ...prev.onlineBooking, maxAdvanceDays: Number(v) } }))} options={[{ value: '7', label: '7 dias' }, { value: '14', label: '14 dias' }, { value: '30', label: '30 dias' }, { value: '60', label: '60 dias' }]} />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="text-[11px] text-muted-foreground mb-1 block">Cancelamento</label>
                          <CustomDropdown value={String(agendaSettings.onlineBooking.cancellationMinutes)} onChange={v => setAgendaSettings(prev => ({ ...prev, onlineBooking: { ...prev.onlineBooking, cancellationMinutes: Number(v) } }))} options={[{ value: '60', label: '1 h antes' }, { value: '120', label: '2 h antes' }, { value: '240', label: '4 h antes' }, { value: '1440', label: '24 h antes' }]} />
                        </div>
                        <div className="flex items-end pb-0.5">
                          <label className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-border p-2">
                            <input type="checkbox" className="rounded border-input text-primary focus:ring-primary" checked={agendaSettings.onlineBooking.requireDeposit} onChange={e => setAgendaSettings(prev => ({ ...prev, onlineBooking: { ...prev.onlineBooking, requireDeposit: e.target.checked } }))} />
                            <span className="text-xs font-medium text-foreground">Exigir sinal</span>
                          </label>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Footer â€” pinned */}
            <div className="flex-shrink-0 border-t border-border p-4 flex justify-end gap-3 bg-background">
              <button
                onClick={() => setShowSettings(false)}
                className="h-10 rounded-full border border-input px-5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
              >
                Cancelar
              </button>
              <button
                onClick={async () => {
                  setSavingSettings(true);
                  const result = await saveAppSettings('agenda', agendaSettings);
                  setSavingSettings(false);
                  if (result.success) {
                    toast.success('Configurações salvas');
                    setShowSettings(false);
                  } else {
                    toast.error('Erro ao salvar', result.error || '');
                  }
                }}
                disabled={savingSettings}
                className="flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
              >
                {savingSettings && <Loader2 size={14} className="animate-spin" />}
                Salvar configurações
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
