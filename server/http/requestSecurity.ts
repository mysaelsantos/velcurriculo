import { createHash } from 'node:crypto';
import type { VercelRequest } from './vercelTypes.js';
import { getSupabaseServerClient, hasSupabaseServerConfig } from '../supabase/serverClient.js';
import { ipDaRequisicao, tokenDeServicoValido } from './protection.js';

export class RequestSecurityError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function checkAuthServiceError(error: unknown) {
  const candidate=error as {status?:number; name?:string} | null;
  if (candidate && (Number(candidate.status)>=500 || candidate.name==='AuthRetryableFetchError')) {
    throw new RequestSecurityError(503,'Autenticação temporariamente indisponível. Tente novamente.');
  }
}
export function limitSetting(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
export async function consumeLimit(key: string, limit: number, seconds: number) {
  if (!hasSupabaseServerConfig()) throw new RequestSecurityError(503, 'Serviço temporariamente indisponível. Tente novamente.');
  const { data, error } = await getSupabaseServerClient().rpc('api_rate_limit_check', {
    chave_value: key, limite_por_janela: limit, janela_segundos: seconds,
  });
  if (error || typeof data !== 'boolean') throw new RequestSecurityError(503, 'Serviço temporariamente indisponível. Tente novamente.');
  if (!data) throw new RequestSecurityError(429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.');
}
export async function protectRequest(req: VercelRequest, scope: string, limit: number, seconds = 3600) {
  if (tokenDeServicoValido(req)) return;
  const ip = ipDaRequisicao(req);
  // Tests and local development do not have a trusted proxy. Production must fail closed.
  if (!ip && process.env.NODE_ENV !== 'production' && process.env.VERCEL_ENV !== 'production') return;
  if (!ip) throw new RequestSecurityError(503, 'Serviço temporariamente indisponível.');
  const digest = createHash('sha256').update(ip).digest('hex');
  await consumeLimit(`${scope}:${digest}`, limit, seconds);
}
export async function recordLoginFailure(req: VercelRequest, account: unknown) {
  const ip = ipDaRequisicao(req);
  if (!ip) return;
  const db = getSupabaseServerClient();
  for (const [scope, value] of [['ip', ip], ['pair', `${ip}:${String(account || '').trim().toLowerCase()}`]]) {
    const { error } = await db.rpc('record_auth_failure', { key_value: `${scope}:${createHash('sha256').update(value).digest('hex')}` });
    if (error) throw new RequestSecurityError(503, 'Serviço temporariamente indisponível.');
  }
}
export async function protectLogin(req: VercelRequest, account: unknown) {
  const ip = ipDaRequisicao(req);
  if (!ip && process.env.NODE_ENV !== 'production' && process.env.VERCEL_ENV !== 'production') return;
  if (!ip) throw new RequestSecurityError(503, 'Serviço temporariamente indisponível.');
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  const { data, error } = await getSupabaseServerClient().rpc('check_auth_failures', { ip_key: 'ip:' + hash(ip), pair_key: 'pair:' + hash(ip + ':' + String(account || '').trim().toLowerCase()), ip_limit: limitSetting('AUTH_IP_LIMIT', 100), pair_limit: limitSetting('AUTH_PAIR_LIMIT', 15) });
  if (error) throw new RequestSecurityError(503, 'Serviço temporariamente indisponível.');
  if (data !== true) throw new RequestSecurityError(429, 'Muitas tentativas. Aguarde alguns minutos.');
}
export function safeRequestError(error: unknown) {
  if (error instanceof RequestSecurityError) return { status: error.status, message: error.message };
  if ((error as any)?.status === 503) return { status: 503, message: 'Serviço temporariamente indisponível. Tente novamente.' };
  return { status: 500, message: 'Não foi possível concluir. Tente novamente em instantes.' };
}
