import {
  CalendarEvent,
  ScheduleChangeRequest,
  SchedulePublication,
  TeamMember,
  TimeEntry,
  VacationPeriod,
  WorkSchedule,
  WorkScheduleException,
} from '../types';

export interface EffectiveSchedule {
  memberId: string;
  date: string;
  dayOfWeek: number;
  startTime?: string;
  endTime?: string;
  breakStart?: string;
  breakEnd?: string;
  isOff: boolean;
  source: 'weekly' | 'exception' | 'vacation' | 'missing';
  reason?: string;
}

export interface WorkScheduleMetrics {
  weekDays: string[];
  dailyCoverage: {
    date: string;
    label: string;
    plannedHours: number;
    bookedHours: number;
    occupancy: number;
    activeMembers: number;
    appointments: number;
  }[];
  memberUtilization: {
    memberId: string;
    name: string;
    plannedHours: number;
    bookedHours: number;
    recordedHours: number;
    occupancy: number;
    appointments: number;
    offDays: number;
  }[];
  conflicts: WorkScheduleAlert[];
  recommendations: WorkScheduleRecommendation[];
  pendingRequests: ScheduleChangeRequest[];
  publication?: SchedulePublication;
  totals: {
    plannedHours: number;
    bookedHours: number;
    recordedHours: number;
    occupancy: number;
    activeMembers: number;
    conflicts: number;
  };
}

export interface WorkScheduleAlert {
  id: string;
  tone: 'red' | 'amber' | 'blue';
  title: string;
  description: string;
  memberId?: string;
  date?: string;
}

export interface WorkScheduleRecommendation {
  id: string;
  action: 'extend_day' | 'review_idle' | 'copy_previous' | 'resolve_conflict';
  title: string;
  description: string;
  memberId?: string;
  date?: string;
}

interface BuildWorkScheduleMetricsInput {
  members: TeamMember[];
  schedules: WorkSchedule[];
  exceptions: WorkScheduleException[];
  requests: ScheduleChangeRequest[];
  publications: SchedulePublication[];
  calendarEvents: CalendarEvent[];
  vacations: VacationPeriod[];
  timeEntries: TimeEntry[];
  weekStart: Date;
  selectedUnitId?: string;
}

const dayLabels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];

export const toDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const getMonday = (date: Date) => {
  const next = new Date(date);
  next.setHours(12, 0, 0, 0);
  const day = next.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  next.setDate(next.getDate() + diff);
  return next;
};

export const addDays = (date: Date, days: number) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

export const timeToMinutes = (value?: string) => {
  if (!value || !value.includes(':')) return 0;
  const [hours, minutes] = value.split(':').map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return 0;
  return hours * 60 + minutes;
};

export const minutesToHours = (minutes: number) => Math.round((minutes / 60) * 10) / 10;

const minutesBetween = (start?: string, end?: string) => Math.max(0, timeToMinutes(end) - timeToMinutes(start));

const getScheduleMinutes = (schedule?: Pick<EffectiveSchedule, 'startTime' | 'endTime' | 'breakStart' | 'breakEnd' | 'isOff'>) => {
  if (!schedule || schedule.isOff) return 0;
  const gross = minutesBetween(schedule.startTime, schedule.endTime);
  const breakMinutes = schedule.breakStart && schedule.breakEnd ? minutesBetween(schedule.breakStart, schedule.breakEnd) : 0;
  return Math.max(0, gross - breakMinutes);
};

const getEventDateKey = (event: CalendarEvent) => {
  const date = new Date(event.year, event.month, event.date, 12, 0, 0, 0);
  return toDateKey(date);
};

const isBlockingVacation = (vacation: VacationPeriod) => {
  const status = String(vacation.status).toLowerCase();
  return status === 'approved' || status === 'in_progress';
};

const isDateInRange = (dateKey: string, start?: string, end?: string) => {
  if (!start || !end) return false;
  const date = new Date(`${dateKey}T12:00:00`);
  const startDate = new Date(`${String(start).split('T')[0]}T12:00:00`);
  const endDate = new Date(`${String(end).split('T')[0]}T12:00:00`);
  return date >= startDate && date <= endDate;
};

const memberMatchesVacation = (vacation: VacationPeriod, member: TeamMember) => {
  return vacation.employeeId === member.id || vacation.employeeId === member.teamMemberId || (vacation as any).teamMemberId === member.teamMemberId;
};

const memberMatchesId = (member: TeamMember, id?: string) => {
  return !!id && (id === member.id || id === member.teamMemberId);
};

const findEffectiveSchedule = (
  member: TeamMember,
  dateKey: string,
  schedules: WorkSchedule[],
  exceptions: WorkScheduleException[],
  vacations: VacationPeriod[],
): EffectiveSchedule => {
  const dayOfWeek = new Date(`${dateKey}T12:00:00`).getDay();
  const vacation = vacations.find(v => isBlockingVacation(v) && memberMatchesVacation(v, member) && isDateInRange(dateKey, v.startDate, v.endDate));
  if (vacation) {
    return { memberId: member.id, date: dateKey, dayOfWeek, isOff: true, source: 'vacation', reason: vacation.notes || 'Férias aprovadas' };
  }

  const exception = exceptions.find(e => (memberMatchesId(member, e.memberId) || memberMatchesId(member, e.teamMemberId)) && e.date === dateKey && e.status === 'active');
  if (exception) {
    return {
      memberId: member.id,
      date: dateKey,
      dayOfWeek,
      startTime: exception.startTime,
      endTime: exception.endTime,
      breakStart: exception.breakStart,
      breakEnd: exception.breakEnd,
      isOff: exception.type === 'day_off' || exception.type === 'blocked',
      source: 'exception',
      reason: exception.reason,
    };
  }

  const weekly = schedules.find(s => (memberMatchesId(member, s.memberId) || memberMatchesId(member, s.teamMemberId)) && s.dayOfWeek === dayOfWeek);
  if (weekly) {
    return {
      memberId: member.id,
      date: dateKey,
      dayOfWeek,
      startTime: weekly.startTime,
      endTime: weekly.endTime,
      breakStart: weekly.breakStart,
      breakEnd: weekly.breakEnd,
      isOff: weekly.isOff,
      source: 'weekly',
      reason: weekly.templateName,
    };
  }

  return { memberId: member.id, date: dateKey, dayOfWeek, isOff: true, source: 'missing' };
};

const getMemberEventsForDay = (events: CalendarEvent[], member: TeamMember, dateKey: string) => {
  return events.filter(event => {
    if (event.type !== 'appointment') return false;
    if (event.status === 'cancelled' || event.status === 'no_show') return false;
    if (getEventDateKey(event) !== dateKey) return false;
    if (memberMatchesId(member, event.technicianId)) return true;
    return event.serviceSlots?.some(slot => memberMatchesId(member, slot.technicianId));
  });
};

const getBookedMinutes = (events: CalendarEvent[], member: TeamMember, dateKey: string) => {
  return getMemberEventsForDay(events, member, dateKey).reduce((sum, event) => {
    const slots = event.serviceSlots?.filter(slot => memberMatchesId(member, slot.technicianId)) || [];
    if (slots.length > 0) {
      return sum + slots.reduce((slotSum, slot) => slotSum + (slot.duration || minutesBetween(slot.startTime, slot.endTime)), 0);
    }
    return sum + (event.duration || minutesBetween(event.startTime, event.endTime));
  }, 0);
};

const getRecordedMinutes = (entries: TimeEntry[], member: TeamMember, dateKey: string) => {
  return entries
    .filter(entry => (entry.employeeId === member.id || entry.employeeId === member.teamMemberId) && String(entry.date).startsWith(dateKey))
    .reduce((sum, entry) => sum + (entry.totalMinutes || 0), 0);
};

export function buildWorkScheduleMetrics(input: BuildWorkScheduleMetricsInput): WorkScheduleMetrics {
  const weekStart = getMonday(input.weekStart);
  const weekDays = Array.from({ length: 7 }, (_, index) => toDateKey(addDays(weekStart, index)));
  const eligibleMembers = input.members.filter(member => member.status === 'Active' && ['Technician', 'Admin', 'Manager'].includes(member.role));
  const publication = input.publications.find(item => item.weekStart === weekDays[0] && ((input.selectedUnitId && input.selectedUnitId !== 'all') ? item.unitId === input.selectedUnitId : !item.unitId));

  const dailyCoverage = weekDays.map(dateKey => {
    let plannedMinutes = 0;
    let bookedMinutes = 0;
    let activeMembers = 0;
    let appointments = 0;

    eligibleMembers.forEach(member => {
      const schedule = findEffectiveSchedule(member, dateKey, input.schedules, input.exceptions, input.vacations);
      const memberPlanned = getScheduleMinutes(schedule);
      plannedMinutes += memberPlanned;
      bookedMinutes += getBookedMinutes(input.calendarEvents, member, dateKey);
      appointments += getMemberEventsForDay(input.calendarEvents, member, dateKey).length;
      if (memberPlanned > 0) activeMembers += 1;
    });

    const date = new Date(`${dateKey}T12:00:00`);
    const occupancy = plannedMinutes > 0 ? Math.round((bookedMinutes / plannedMinutes) * 100) : 0;
    return {
      date: dateKey,
      label: dayLabels[date.getDay()],
      plannedHours: minutesToHours(plannedMinutes),
      bookedHours: minutesToHours(bookedMinutes),
      occupancy,
      activeMembers,
      appointments,
    };
  });

  const memberUtilization = eligibleMembers.map(member => {
    let plannedMinutes = 0;
    let bookedMinutes = 0;
    let recordedMinutes = 0;
    let appointments = 0;
    let offDays = 0;

    weekDays.forEach(dateKey => {
      const schedule = findEffectiveSchedule(member, dateKey, input.schedules, input.exceptions, input.vacations);
      const memberPlanned = getScheduleMinutes(schedule);
      plannedMinutes += memberPlanned;
      bookedMinutes += getBookedMinutes(input.calendarEvents, member, dateKey);
      recordedMinutes += getRecordedMinutes(input.timeEntries, member, dateKey);
      appointments += getMemberEventsForDay(input.calendarEvents, member, dateKey).length;
      if (memberPlanned === 0) offDays += 1;
    });

    return {
      memberId: member.id,
      name: member.name,
      plannedHours: minutesToHours(plannedMinutes),
      bookedHours: minutesToHours(bookedMinutes),
      recordedHours: minutesToHours(recordedMinutes),
      occupancy: plannedMinutes > 0 ? Math.round((bookedMinutes / plannedMinutes) * 100) : 0,
      appointments,
      offDays,
    };
  });

  const conflicts: WorkScheduleAlert[] = [];
  eligibleMembers.forEach(member => {
    weekDays.forEach(dateKey => {
      const schedule = findEffectiveSchedule(member, dateKey, input.schedules, input.exceptions, input.vacations);
      const events = getMemberEventsForDay(input.calendarEvents, member, dateKey);
      if (schedule.isOff && events.length > 0) {
        conflicts.push({
          id: `off-${member.id}-${dateKey}`,
          tone: 'red',
          title: `${member.name} tem agendamento em dia bloqueado`,
          description: `${events.length} atendimento(s) em ${dateKey} precisam de revisão.`,
          memberId: member.id,
          date: dateKey,
        });
      }
      events.forEach(event => {
        const startsBefore = !schedule.isOff && schedule.startTime && timeToMinutes(event.startTime) < timeToMinutes(schedule.startTime);
        const endsAfter = !schedule.isOff && schedule.endTime && timeToMinutes(event.endTime) > timeToMinutes(schedule.endTime);
        if (startsBefore || endsAfter) {
          conflicts.push({
            id: `outside-${event.id}-${member.id}`,
            tone: 'amber',
            title: 'Agendamento fora do expediente',
            description: `${member.name}: ${event.startTime}-${event.endTime} em ${dateKey}.`,
            memberId: member.id,
            date: dateKey,
          });
        }
      });
    });
  });

  dailyCoverage.forEach(day => {
    if (day.appointments > 0 && day.activeMembers === 0) {
      conflicts.push({
        id: `coverage-none-${day.date}`,
        tone: 'red',
        title: 'Agenda sem cobertura',
        description: `${day.appointments} atendimento(s) sem profissional escalado em ${day.date}.`,
        date: day.date,
      });
    } else if (day.appointments >= 3 && day.activeMembers < 2) {
      conflicts.push({
        id: `coverage-low-${day.date}`,
        tone: 'amber',
        title: 'Cobertura baixa',
        description: `${day.activeMembers} profissional(is) para ${day.appointments} atendimento(s) em ${day.date}.`,
        date: day.date,
      });
    }
  });

  const pendingRequests = input.requests.filter(request => request.status === 'pending' && weekDays.includes(request.date));
  if (pendingRequests.length > 0) {
    conflicts.push({
      id: 'pending-requests',
      tone: 'blue',
      title: 'Solicitações pendentes',
      description: `${pendingRequests.length} pedido(s) aguardando aprovação nesta semana.`,
    });
  }

  const recommendations: WorkScheduleRecommendation[] = [];
  dailyCoverage.filter(day => day.occupancy >= 85).slice(0, 2).forEach(day => {
    recommendations.push({
      id: `extend-${day.date}`,
      action: 'extend_day',
      title: `Abrir mais capacidade em ${day.label}`,
      description: `${day.occupancy}% de ocupação planejada. Considere ampliar horário ou reforçar a escala.`,
      date: day.date,
    });
  });
  memberUtilization.filter(member => member.plannedHours > 0 && member.occupancy <= 20).slice(0, 2).forEach(member => {
    recommendations.push({
      id: `idle-${member.memberId}`,
      action: 'review_idle',
      title: `Revisar escala de ${member.name.split(' ')[0]}`,
      description: `${member.occupancy}% de ocupação na semana. Pode haver janela ociosa ou oportunidade de remanejamento.`,
      memberId: member.memberId,
    });
  });
  if (!publication || publication.status !== 'published') {
    recommendations.push({
      id: 'publish-week',
      action: 'copy_previous',
      title: 'Publicar escala da semana',
      description: 'A escala ainda não está publicada para a equipe.',
      date: weekDays[0],
    });
  }
  if (conflicts.length > 0) {
    recommendations.push({
      id: 'resolve-conflicts',
      action: 'resolve_conflict',
      title: 'Resolver conflitos antes da publicação',
      description: `${conflicts.length} alerta(s) podem afetar atendimento ou agenda.`,
    });
  }

  const plannedMinutesTotal = dailyCoverage.reduce((sum, day) => sum + day.plannedHours, 0);
  const bookedHoursTotal = dailyCoverage.reduce((sum, day) => sum + day.bookedHours, 0);
  const recordedHoursTotal = memberUtilization.reduce((sum, member) => sum + member.recordedHours, 0);

  return {
    weekDays,
    dailyCoverage,
    memberUtilization,
    conflicts,
    recommendations,
    pendingRequests,
    publication,
    totals: {
      plannedHours: plannedMinutesTotal,
      bookedHours: bookedHoursTotal,
      recordedHours: recordedHoursTotal,
      occupancy: plannedMinutesTotal > 0 ? Math.round((bookedHoursTotal / plannedMinutesTotal) * 100) : 0,
      activeMembers: eligibleMembers.length,
      conflicts: conflicts.length,
    },
  };
}
