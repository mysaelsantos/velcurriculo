import { logServerError } from '../server/http/safeLogging.js';
import { protectRequest, limitSetting, safeRequestError } from '../server/http/requestSecurity.js';
import { beginPixRequest, finishPixRequest, releasePixRequest } from '../server/security/pixRequests.js';
import { randomUUID } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { BASE_PRICE, validateCoupon } from '../server/supabase/coupons.js';
import { createPixPayment } from '../server/mercadopago/client.js';
import { createPendingTransaction, findTransactionByExternalReference, syncTransactionFromPayment } from '../server/supabase/transactions.js';
import { hasSupabaseServerConfig } from '../server/supabase/serverClient.js';
import { isValidResumePayload, validateRequestBodySize } from '../server/http/guards.js';
import {normalizePaymentProduct} from '../shared/paymentProduct.js';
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

  let activeRequest: Awaited<ReturnType<typeof beginPixRequest>> | undefined;
  try {
    await protectRequest(req, 'pix-create', limitSetting('PIX_CREATE_RATE_LIMIT_PER_HOUR', 30));
    const body = req.body || {};
    if (!validateRequestBodySize(body)) return res.status(413).json({ message: 'Payload muito grande para pagamento.' });
    if (typeof body.email !== 'string' || body.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) return res.status(400).json({ message: 'Email válido obrigatório.' });
    if (['firstName', 'lastName'].some(key => body[key] !== undefined && (typeof body[key] !== 'string' || body[key].length > 120)) ||
      (body.coupon !== undefined && body.coupon !== null && (typeof body.coupon !== 'string' || body.coupon.length > 120))) return res.status(400).json({ message: 'Dados de pagamento inválidos.' });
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
    let statusSecret = createStatusSecret();
    const product = normalizePaymentProduct(body.product);
    if (!product) return res.status(400).json({ message: 'Produto inválido.' });
    const includesSite = product === 'pdf_plus_site';
    let finalAmount = includesSite ? BASE_PRICE + SITE_ADDON_PRICE : BASE_PRICE;
    let description = includesSite ? 'Curriculo Profissional + Site Curriculo' : 'Download Curriculo Profissional';
    let couponCode: string | null = null;
    const requestedCoupon = String(body.coupon || '').toUpperCase().trim();
    // The identity is the customer's intent, not mutable prices or current coupon usage.
    const request = await beginPixRequest(body.requestKey || randomUUID(), hashResumeSnapshot({ resume: resumeSnapshot, email: userEmail, product, couponCode: requestedCoupon } as any), statusSecret);
    if (request.response) return res.status(200).json(request.response);
    activeRequest = request;
    statusSecret = request.secret;
    const existing = await findTransactionByExternalReference(request.reference);
    if (existing) {
      if (existing.resume_hash !== resumeHash || existing.customer_email !== userEmail || existing.product !== product || (existing.coupon_code || '') !== requestedCoupon) throw new Error('Payment request mismatch.');
      finalAmount = Number(existing.amount);
      couponCode = existing.coupon_code || null;
    } else if (requestedCoupon) {
      const validation = await validateCoupon(body.coupon, userEmail,resumeSnapshot);
      if (!validation.valid || !validation.amount || !validation.coupon) {
        return res.status(400).json({ message: validation.message || 'Cupom invalido.' });
      }

      finalAmount = includesSite ? SITE_ADDON_PRICE + validation.amount : validation.amount;
      couponCode = validation.coupon.code;
    }
    if (couponCode) description += ` (Cupom ${couponCode} aplicado)`;
    const statusSecretHash = hashStatusSecret(statusSecret);
    const externalReference = request.reference;
    let notificationUrl: string;
    try {
      notificationUrl = `${requestOrigin(req)}/api/mercadopago/webhook?source_news=webhooks`;
    } catch (originError) {
      logServerError('[create-pix-payment]', originError);
      return res.status(503).json({ message: 'URL publica do webhook nao configurada.' });
    }
    const idempotencyKey = externalReference;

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
      idempotencyKey,
      product, resumeHash,
      expiresAt: new Date(new Date(request.createdAt).getTime() + 600_000).toISOString()
    });

    if (!payment.id || !payment.point_of_interaction?.transaction_data) {
      throw new Error('Falha ao obter dados do Pix.');
    }

    await syncTransactionFromPayment(payment);

    const result = {
      paymentId: payment.id,
      externalReference,
      qrCodeUrl: `data:image/png;base64,${payment.point_of_interaction.transaction_data.qr_code_base64}`,
      copyPasteCode: payment.point_of_interaction.transaction_data.qr_code,
      amount: finalAmount,
      couponCode,
      userEmail,
      statusSecret,
      product
    };
    await finishPixRequest(request, result);
    activeRequest = undefined;
    return res.status(200).json(result);
  } catch (error) {
    logServerError('[create-pix-payment]', error);
    const safe = safeRequestError(error);
    return res.status(safe.status).json({ message: safe.message });
  } finally {
    if (activeRequest) await releasePixRequest(activeRequest).catch(() => undefined);
  }
}
