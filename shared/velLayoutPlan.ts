import { isSinglePageLayoutRequest } from './velLayoutRequest.js';

/** Separates a layout command without splitting the conjunctions or punctuation inside field values. */
export function resolveSinglePageRequestPlan(raw: string): { remainingMessage: string } | null {
  if (isSinglePageLayoutRequest(raw)) return { remainingMessage: '' };
  if (raw.length > 4000) return null;
  const source = raw.trim().replace(/^(?:por favor|por gentileza)[, ]+/iu, '');
  const separators: Array<{ start: number; end: number }> = [];
  const boundary = /;\s*|\n+|,\s*|\.\s+|\s+(?:e(?:\s+(?:depois|tamb[eé]m))?|depois)\s+/giu;
  let quote = '', cursor = 0;
  for (const match of source.matchAll(boundary)) {
    for (; cursor < match.index!; cursor++) {
      const c = source[cursor];
      if (quote && c === quote && source[cursor - 1] !== '\\') quote = '';
      else if (!quote && (c === '"' || c === '“' || c === '‘' || (c === "'" && (cursor === 0 || /[\s:=]/.test(source[cursor - 1]))))) quote = c === '“' ? '”' : c === '‘' ? '’' : c;
    }
    if (!quote) separators.push({ start: match.index!, end: match.index! + match[0].length });
    if (separators.length > 40) return null;
  }
  const parts = Array.from({ length: separators.length + 1 }, (_, i) => ({ start: i ? separators[i - 1].end : 0, end: i < separators.length ? separators[i].start : source.length }));
  const ranges: Array<{ first: number; last: number }> = [];
  for (let first = 0; first < parts.length; first++) {
    for (let last = parts.length - 1; last >= first; last--) {
      const candidate = source.slice(parts[first].start, parts[last].end);
      if (isSinglePageLayoutRequest(candidate)) { ranges.push({ first, last }); first = last; break; }
    }
  }
  if (!ranges.length) return null;
  const remaining: string[] = [];
  let first = 0;
  for (const range of [...ranges, { first: parts.length, last: parts.length - 1 }]) {
    if (range.first > first) remaining.push(source.slice(parts[first].start, parts[range.first - 1].end).trim().replace(/^(?:e(?: (?:depois|tamb[eé]m))?|depois)\s+/iu, ''));
    first = range.last + 1;
  }
  return { remainingMessage: remaining.join('; ') };
}
