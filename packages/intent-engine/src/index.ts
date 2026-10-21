export type IntentKind = 'edit' | 'open' | 'conversation' | 'generate' | 'clarify' | 'ignore';
export interface Descriptor {
  id: string; aliases: string[]; examples: string[]; negatives: string[];
  operations: string[]; extractor: string; validator: string; limit: number; card: string;
}
export interface Segment<O = unknown> {
  text: string; kind: IntentKind; target?: string; operations: O[];
  evidence: 'rule' | 'semantic' | 'none'; similarity?: number; reason?: string;
  choices?: Array<{ id: string; label: string; message: string }>;
  pending?: PendingIntent<O>;
  subfield?: string;
  extraction?: { field: string; value: string; start: number; end: number; reference?: string };
  extractions?: Array<{ field: string; value: string; start: number; end: number; reference?: string }>;
  requiresExtraction?: boolean;
  issue?: 'missing_value' | 'ambiguous_target' | 'unsupported' | 'invalid_value' | 'condition' | 'stale_context';
}
export interface PendingIntent<O = unknown> {
  message: string; target: string; operations: O[];
  slot: 'level' | 'target' | 'collection' | 'company' | 'jobTitle' | 'confirm' | 'value';
  fingerprint?: string; targetIds?: string[]; options?: string[];
  requestId?:string;
  taskId?:number;
}
export interface DialogueContext<O = unknown> {
  session: string; revision: number; touchedAt: number;
  pending?: PendingIntent<O>; lastTargets?: string[];
  queued?:PendingIntent<O>[];
  selected?: Partial<Record<string,string>>; preferredName?: string;
  focus?: 'experiences' | 'education' | 'courses' | 'languages' | 'skills';
}
export interface InterpretRequest<C = unknown> {
  message: string; domain: string; context: C; catalogVersion: string;
  requestedAt?: number; dialogue?: DialogueContext;
  intake?: 'name' | 'jobTitle' | 'experiences';
}
export interface InterpretResult<O = unknown> {
  version: string; segments: Segment<O>[];
  groups?: Array<{ id: string; atomic: true; segment: number; operations: O[] }>;
  dialogue?: DialogueContext<O>;
  control?: 'cancel' | 'undo';
  controlTarget?:string;
  controlItemId?:string;
  continued?:boolean;
}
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
