export type IntentKind = 'edit' | 'open' | 'conversation' | 'generate' | 'clarify' | 'ignore';
export interface Descriptor {
  id: string; aliases: string[]; examples: string[]; negatives: string[];
  operations: string[]; extractor: string; validator: string; limit: number; card: string;
}
export interface Segment<O = unknown> {
  text: string; kind: IntentKind; target?: string; operations: O[];
  evidence: 'rule' | 'semantic' | 'none'; similarity?: number; reason?: string;
}
export interface InterpretRequest<C = unknown> {
  message: string; domain: string; context: C; catalogVersion: string;
}
export interface InterpretResult<O = unknown> { version: string; segments: Segment<O>[] }
export interface SemanticBank {
  version: string; model: string; dimension: number;
  queryVersion?: number;
  entries: Array<{ id: string; vectors: number[][]; negatives: number[][]; threshold: number; margin: number }>;
}
export type Embed = (texts: string[], signal?: AbortSignal) => Promise<number[][]>;
export function normalize(text: string) { return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim(); }
export function cosine(a: number[], b: number[]) {
  if (a.length !== b.length || !a.length) return -1;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  return na && nb ? dot / Math.sqrt(na * nb) : -1;
}
/** Max over unique exemplars: adding a repeated synonym must not amplify a score. */
export function rank(vector: number[], bank: SemanticBank) {
  if (vector.length !== bank.dimension || !vector.every(Number.isFinite)) return [];
  return bank.entries.map(entry => ({
    id: entry.id, score: Math.max(-1, ...entry.vectors.map(v => cosine(vector, v))),
    negative: Math.max(-1, ...entry.negatives.map(v => cosine(vector, v))),
    threshold: entry.threshold, margin: entry.margin,
  })).sort((a, b) => b.score - a.score);
}
