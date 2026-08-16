import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ResumeData } from '../../types.js';

export const STATUS_SECRET_BYTES = 32;

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;

  const objectValue = value as Record<string, unknown>;
  return `{${Object.keys(objectValue)
    .sort()
    .map(key => `${JSON.stringify(key)}:${stableJson(objectValue[key])}`)
    .join(',')}}`;
}

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export function normalizeResumeSnapshot(resume: ResumeData): ResumeData {
  return JSON.parse(JSON.stringify(resume)) as ResumeData;
}

export function hashResumeSnapshot(resume: ResumeData) {
  return hash(stableJson(normalizeResumeSnapshot(resume)));
}

export function createStatusSecret() {
  return randomBytes(STATUS_SECRET_BYTES).toString('hex');
}

export function hashStatusSecret(secret: string) {
  return hash(String(secret || '').trim());
}

export function statusSecretMatches(secret: string | undefined | null, expectedHash: string | undefined | null) {
  const received = hashStatusSecret(String(secret || ''));
  const expected = String(expectedHash || '');
  const receivedBuffer = Buffer.from(received);
  const expectedBuffer = Buffer.from(expected);

  return expectedBuffer.length > 0
    && receivedBuffer.length === expectedBuffer.length
    && timingSafeEqual(receivedBuffer, expectedBuffer);
}
