import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { BASE_PRICE, validateCoupon } from '../server/supabase/coupons.js';
import { createPixPayment } from '../server/mercadopago/client.js';
import { createPendingTransaction, attachPaymentToTransaction } from '../server/supabase/transactions.js';
import { hasSupabaseServerConfig } from '../server/supabase/serverClient.js';
import { isValidResumePayload, validateRequestBodySize } from '../server/http/guards.js';
import {
  createStatusSecret,
  hashResumeSnapshot,
  hashStatusSecret,
  normalizeResumeSnapshot
} from '../server/security/resumeAuthorization.js';

const SITE_ADDON_PRICE = 10;

const firstHeaderValue = (value: string | string[] | undefined) => (
  Array.isArray(value) ? value[0] : value
);

export function requestOrigin(req: Pick<VercelRequest, 'headers'>) {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, '');
  const isProduction = process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
  if (isProduction) {
    throw new Error('APP_BASE_URL is required in production.');
  }
  const host = firstHeaderValue(req.headers['x-forwarded-host']) || firstHeaderValue(req.headers.host);
  if (!host) throw new Error('Host header is required outside production when APP_BASE_URL is absent.');
  const forwardedProto = firstHeaderValue(req.headers['x-forwarded-proto']);
  const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(?::\d+)?$/i.test(host);
  const proto = forwardedProto || (isLocalHost ? 'http' : 'https');
  return `${proto}://${host}`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed.' });

  try {
    const body = req.body || {};
    if (!validateRequestBodySize(body)) return res.status(413).json({ message: 'Payload muito grande para pagamento.' });
    if (!body.email) return res.status(400).json({ message: 'Email obrigatorio.' });
    if (!isValidResumePayload(body.resume)) return res.status(400).json({ message: 'Curriculo obrigatorio para criar o Pix.' });

    const userEmail = String(body.email).toLowerCase().trim();
    const customerName = [body.firstName, body.lastName].filter(Boolean).join(' ').trim() || 'Cliente';
    const resumeSnapshot = normalizeResumeSnapshot(body.resume);
    const resumeEmail = String(resumeSnapshot.personalInfo?.email || '').toLowerCase().trim();
    if (resumeEmail && resumeEmail !== userEmail) {
      return res.status(400).json({ message: 'Email do pagamento precisa ser o mesmo do curriculo.' });
    }
    if (!hasSupabaseServerConfig()) return res.status(503).json({ message: 'Backend de pagamento indisponivel.' });
    const resumeHash = hashResumeSnapshot(resumeSnapshot);
    const statusSecret = createStatusSecret();
    const statusSecretHash = hashStatusSecret(statusSecret);
    const product = body.product === 'pdf_plus_site' ? 'pdf_plus_site' : 'pdf_only';
    const includesSite = product === 'pdf_plus_site';
    let finalAmount = includesSite ? BASE_PRICE + SITE_ADDON_PRICE : BASE_PRICE;
    let description = includesSite ? 'Curriculo Profissional + Site Curriculo' : 'Download Curriculo Profissional';
    let couponCode: string | null = null;

    if (body.coupon && typeof body.coupon === 'string') {
      const validation = await validateCoupon(body.coupon, userEmail);
      if (!validation.valid || !validation.amount || !validation.coupon) {
        return res.status(400).json({ message: validation.message || 'Cupom invalido.' });
      }

      finalAmount = includesSite ? SITE_ADDON_PRICE + validation.amount : validation.amount;
      couponCode = validation.coupon.code;
      description += ` (Cupom ${couponCode} aplicado)`;
    }

    const externalReference = randomUUID();
    let notificationUrl: string;
    try {
      notificationUrl = `${requestOrigin(req)}/api/mercadopago/webhook?source_news=webhooks`;
    } catch (originError) {
      console.error('[create-pix-payment]', originError);
      return res.status(503).json({ message: 'URL publica do webhook nao configurada.' });
    }
    const idempotencyKey = randomUUID();

    await createPendingTransaction({
      externalReference,
      amount: finalAmount,
      customerName,
      customerEmail: userEmail,
      couponCode,
      resumeSnapshot,
      resumeHash,
      statusSecretHash,
      product
    });

    const payment = await createPixPayment({
      amount: finalAmount,
      description,
      email: userEmail,
      firstName: body.firstName || 'Cliente',
      lastName: body.lastName || 'VelCurriculo',
      externalReference,
      notificationUrl,
      idempotencyKey
    });

    if (!payment.id || !payment.point_of_interaction?.transaction_data) {
      throw new Error('Falha ao obter dados do Pix.');
    }

    await attachPaymentToTransaction(externalReference, String(payment.id), payment);

    return res.status(200).json({
      paymentId: payment.id,
      externalReference,
      qrCodeUrl: `data:image/png;base64,${payment.point_of_interaction.transaction_data.qr_code_base64}`,
      copyPasteCode: payment.point_of_interaction.transaction_data.qr_code,
      amount: finalAmount,
      couponCode,
      userEmail,
      statusSecret,
      product
    });
  } catch (error) {
    console.error('[create-pix-payment]', error);
    return res.status(500).json({ message: 'Erro ao processar pagamento.' });
  }
}
