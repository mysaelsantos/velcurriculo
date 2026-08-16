import type { CalendarEvent, WorkSchedule, WorkScheduleException } from '../types';

export interface EffectiveSchedule {
  startTime: string;
  endTime: string;
  breakStart?: string;
  breakEnd?: string;
  exception?: WorkScheduleException;
}

export interface EffectiveScheduleInput {
  memberId?: string | null;
  teamMemberId?: string | null;
  dateKey: string;
  dayOfWeek?: number;
  schedules: WorkSchedule[];
  exceptions?: WorkScheduleException[];
  fallbackStart?: string;
  fallbackEnd?: string;
  fallbackBreakStart?: string;
  fallbackBreakEnd?: string;
}

export function dateToKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function timeToMinutes(value?: string | null): number {
  if (!value) return 0;
  const [hours, minutes] = value.split(':').map(Number);
  return (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(minutes) ? minutes : 0);
}

export function minutesToTime(minutes: number): string {
  const safe = Math.max(0, minutes);
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

export function addMinutesToTimeValue(value: string, minutes: number): string {
  return minutesToTime(timeToMinutes(value) + minutes);
}

export function intervalsOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && endA > startB;
}

function idsMatch(record: { memberId?: string | null; teamMemberId?: string | null }, memberId?: string | null, teamMemberId?: string | null) {
  return (!!memberId && (record.memberId === memberId || record.teamMemberId === memberId))
    || (!!teamMemberId && (record.memberId === teamMemberId || record.teamMemberId === teamMemberId));
}

export function getEffectiveScheduleForDate(input: EffectiveScheduleInput): EffectiveSchedule | null {
  const {
    memberId,
    teamMemberId,
    dateKey,
    schedules,
    exceptions = [],
    fallbackStart = '08:00',
    fallbackEnd = '19:00',
    fallbackBreakStart = '',
    fallbackBreakEnd = '',
  } = input;
  const dayOfWeek = input.dayOfWeek ?? new Date(`${dateKey}T00:00:00`).getDay();
  const weekly = schedules.find((schedule) =>
    Number(schedule.dayOfWeek) === dayOfWeek && idsMatch(schedule, memberId, teamMemberId)
  );
  const exception = exceptions.find((item) =>
    item.status !== 'cancelled'
    && String(item.date).slice(0, 10) === dateKey
    && idsMatch(item, memberId, teamMemberId)
  );

  if (exception?.type === 'day_off' || exception?.type === 'blocked') return null;

  if (exception?.type === 'special_hours') {
    return {
      startTime: exception.startTime || weekly?.startTime || fallbackStart,
      endTime: exception.endTime || weekly?.endTime || fallbackEnd,
      breakStart: exception.breakStart ?? weekly?.breakStart ?? fallbackBreakStart,
      breakEnd: exception.breakEnd ?? weekly?.breakEnd ?? fallbackBreakEnd,
      exception,
    };
  }

  if (weekly?.isOff) return null;

  return {
    startTime: weekly?.startTime || fallbackStart,
    endTime: weekly?.endTime || fallbackEnd,
    breakStart: weekly?.breakStart ?? fallbackBreakStart,
    breakEnd: weekly?.breakEnd ?? fallbackBreakEnd,
  };
}

export function eventBlocksInterval(event: CalendarEvent | any, startMinutes: number, endMinutes: number, fallbackDuration = 30): boolean {
  if (event.status === 'cancelled' || event.status === 'no_show') return false;
  const eventStart = timeToMinutes(event.startTime || '00:00');
  const eventEnd = event.endTime ? timeToMinutes(event.endTime) : eventStart + (event.duration || fallbackDuration);
  return intervalsOverlap(startMinutes, endMinutes, eventStart, eventEnd);
}
