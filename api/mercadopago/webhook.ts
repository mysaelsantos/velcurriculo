import { createHmac, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../../server/http/vercelTypes.js';
import { getPayment } from '../../server/mercadopago/client.js';
import { syncTransactionFromPayment } from '../../server/supabase/transactions.js';

function parseSignature(header: string | undefined) {
  const parts = Object.fromEntries(
    String(header || '')
      .split(',')
      .map(part => part.trim().split('='))
      .filter(([key, value]) => key && value)
  );
  return {
    ts: parts.ts,
    v1: parts.v1
  };
}

function queryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function signatureIsValid(req: VercelRequest, paymentId: string) {
  const secret = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
  if (!secret) {
    const isProduction = process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
    if (isProduction) {
      console.error('[mercadopago/webhook] MERCADO_PAGO_WEBHOOK_SECRET missing in production.');
      return false;
    }
    console.warn('[mercadopago/webhook] MERCADO_PAGO_WEBHOOK_SECRET missing; accepting only outside production after API re-fetch.');
    return true;
  }

  const { ts, v1 } = parseSignature(req.headers['x-signature'] as string | undefined);
  const requestId = req.headers['x-request-id'];
  if (!ts || !v1 || !requestId || Array.isArray(requestId)) return false;

  const signatureTemplate = `id:${paymentId};request-id:${requestId};ts:${ts};`;
  const expected = createHmac('sha256', secret).update(signatureTemplate).digest('hex');
  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(v1);

  return expectedBuffer.length === receivedBuffer.length && timingSafeEqual(expectedBuffer, receivedBuffer);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed.' });

  const paymentId = queryValue(req.query['data.id']) || req.body?.data?.id || req.body?.id;
  if (!paymentId) return res.status(200).json({ ok: true, ignored: true });

  try {
    if (!signatureIsValid(req, String(paymentId))) {
      return res.status(401).json({ message: 'Webhook signature inválida.' });
    }

    const payment = await getPayment(String(paymentId));
    await syncTransactionFromPayment(payment);
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('[mercadopago/webhook]', error);
    return res.status(500).json({ ok: false });
  }
}
