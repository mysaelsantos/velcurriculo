export type RealtimeStatus = 'connecting' | 'connected' | 'degraded' | 'offline';

export type RealtimePayloadLike = {
  eventType?: 'INSERT' | 'UPDATE' | 'DELETE' | string;
  new?: Record<string, any> | null;
  old?: Record<string, any> | null;
};

export function getRealtimeRow(payload: RealtimePayloadLike): Record<string, any> | null {
  return (payload?.eventType === 'DELETE' ? payload.old : payload.new) || payload?.new || payload?.old || null;
}

export function sameRealtimeId(a: unknown, b: unknown) {
  return String(a ?? '') === String(b ?? '');
}

export function upsertById<T extends { id: unknown }>(
  rows: T[],
  incoming: T,
  sortFn?: (a: T, b: T) => number
) {
  const next = [incoming, ...rows.filter((row) => !sameRealtimeId(row.id, incoming.id))];
  return sortFn ? next.sort(sortFn) : next;
}

export function removeById<T extends { id: unknown }>(rows: T[], id: unknown) {
  return rows.filter((row) => !sameRealtimeId(row.id, id));
}

export function sortByDateDesc<T>(getDate: (row: T) => string | undefined | null) {
  return (a: T, b: T) => new Date(getDate(b) || 0).getTime() - new Date(getDate(a) || 0).getTime();
}

export function parseJsonArray<T = any>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
