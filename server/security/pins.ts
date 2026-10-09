import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
export async function hashPin(pin: string) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(pin, salt, 32) as Buffer;
  return `scrypt:${salt}:${key.toString('hex')}`;
}
export async function verifyPin(pin: string, encoded?: string | null) {
  const [scheme, salt, hex] = String(encoded || '').split(':');
  if (scheme !== 'scrypt' || !/^[a-f0-9]{32}$/.test(salt || '') || !/^[a-f0-9]{64}$/.test(hex || '')) return false;
  const candidate = await derive(pin, salt, 32) as Buffer;
  return timingSafeEqual(candidate, Buffer.from(hex, 'hex'));
}
