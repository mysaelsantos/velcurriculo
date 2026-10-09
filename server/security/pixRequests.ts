import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { getSupabaseServerClient } from '../supabase/serverClient.js';
import { RequestSecurityError } from '../http/requestSecurity.js';

function key(secret = process.env.PAYMENT_REQUEST_ENCRYPTION_KEY) {
  if (!secret || secret.length < 32) throw new RequestSecurityError(503, 'Pagamento temporariamente indisponível.');
  return createHash('sha256').update(secret).digest();
}
const ENVELOPE_PREFIX = 'v1:';
const ENVELOPE_CONTEXT = Buffer.from('velcurriculo:pix-request:v1');
export function sealPaymentSecret(text: string) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(ENVELOPE_CONTEXT);
  return ENVELOPE_PREFIX + Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
}
export function openPaymentSecret(encoded: string) {
  const unavailable = () => new RequestSecurityError(503, 'Pagamento temporariamente indisponível.');
  if (typeof encoded !== 'string') throw unavailable();
  const versioned = encoded.startsWith(ENVELOPE_PREFIX);
  const payload = versioned ? encoded.slice(ENVELOPE_PREFIX.length) : encoded;
  // Strict decoding rejects unknown envelope versions and malformed persisted values.
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(payload)) throw unavailable();
  const bytes = Buffer.from(payload, 'base64');
  if (bytes.length < 28) throw unavailable();
  // The service key is retained exclusively for old, unversioned database values.
  const candidates = versioned ? [process.env.PAYMENT_REQUEST_ENCRYPTION_KEY]
    : [process.env.PAYMENT_REQUEST_ENCRYPTION_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY];
  for (const secret of new Set(candidates)) {
    if (!secret || secret.length < 32) continue;
    try {
      const decipher = createDecipheriv('aes-256-gcm', key(secret), bytes.subarray(0, 12));
      if (versioned) decipher.setAAD(ENVELOPE_CONTEXT);
      decipher.setAuthTag(bytes.subarray(-16));
      return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString('utf8');
    } catch { /* Authenticated decryption must succeed; never return partial plaintext. */ }
  }
  throw unavailable();
}
export async function beginPixRequest(requestKey: string, fingerprint: string, statusSecret: string) {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(requestKey)) throw new RequestSecurityError(400, 'Identificador de pedido inválido.');
  const db = getSupabaseServerClient(), owner = randomUUID();
  const digest = createHash('sha256').update(requestKey).digest('hex');
  const { data: claimed, error } = await db.rpc('claim_pix_request', { key_value: digest, fingerprint_value: fingerprint, owner_value: owner, reference_value: randomUUID(), secret_value: sealPaymentSecret(statusSecret) });
  if (error) throw error;
  let row: any;
  for (let i = 0; i < 40; i++) {
    const { data, error: readError } = await db.from('payment_requests').select('*').eq('request_key', digest).single();
    if (readError) throw readError;
    row = data;
    if (row.fingerprint !== fingerprint) throw new RequestSecurityError(409, 'O pedido pertence a outra versão do currículo.');
    if (row.response || claimed) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!claimed && !row?.response) throw new RequestSecurityError(409, 'O Pix está sendo preparado. Tente novamente em instantes.');
  return {
    key: digest, owner, reference: row.external_reference as string,
    createdAt: row.created_at as string,
    secret: openPaymentSecret(row.secret),
    response: row.response ? JSON.parse(openPaymentSecret(row.response)) : null,
  };
}
export async function finishPixRequest(request: { key: string; owner: string }, response: unknown) {
  const { data, error } = await getSupabaseServerClient().from('payment_requests')
    .update({ response: sealPaymentSecret(JSON.stringify(response)), lease_until: null }).eq('request_key', request.key).eq('owner', request.owner).is('response', null).select('request_key');
  if (error || !data?.length) throw new RequestSecurityError(503, 'Não foi possível concluir o pedido. Tente novamente.');
}
export async function releasePixRequest(request: { key: string; owner: string }) {
  await getSupabaseServerClient().from('payment_requests').update({ lease_until: new Date(0).toISOString() })
    .eq('request_key', request.key).eq('owner', request.owner).is('response', null);
}
