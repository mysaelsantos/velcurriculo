/** Limita a animação à mudança, preservando o texto antes e depois do cursor. */
export function dictationChange(previous: string, next: string): { start: number; end: number } {
  let start = 0;
  while (start < previous.length && start < next.length && previous[start] === next[start]) start += 1;
  let suffix = 0;
  while (suffix < previous.length - start && suffix < next.length - start
    && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix += 1;
  return { start, end: next.length - suffix };
}

/** Mesmo ritmo das palavras do chat: a espera total nunca passa de um segundo. */
export function dictationWordDelay(index: number, count: number): number {
  return index * (count > 1 ? Math.min(0.055, 1 / (count - 1)) : 0);
}
