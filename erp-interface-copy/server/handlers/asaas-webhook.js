// Vercel Serverless Function — ASAAS Webhook Handler
// Auth: x-asaas-access-token (configured in billing_gateway_config)
// Receives payment events from ASAAS and reconciles with local subscriptions

import { buildSubscriptionNotification, sendClientSubscriptionNotification } from '../lib/subscription-notifications.mjs';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function sbQuery(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: options.prefer || 'return=minimal',
      ...options.headers,
    },
  });
  if (!res.ok && res.status !== 404 && res.status !== 406) {
    const text = await res.text();
    throw new Error(`Supabase ${res.status}: ${text}`);
  }
  return res;
}

// Verify webhook authenticity via stored secret. Returns the gateway config
// that owns the incoming webhook token.
async function verifyWebhookSecret(req) {
  const token = req.headers['asaas-access-token'] || req.headers['x-asaas-access-token'];
  if (!token) return null;

  const res = await sbQuery(
    `billing_gateway_config?active=eq.true&webhookSecret=eq.${encodeURIComponent(token)}&select=*&limit=1`,
    { headers: { Prefer: 'return=representation' } }
  );
  const configs = await res.json();
  return configs?.[0] || null;
}

function asaasBaseUrl(config) {
  return config.environment === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
}

async function asaasRequest(config, path, method = 'GET', body = null) {
  const options = {
    method,
    headers: { 'Content-Type': 'application/json', 'access_token': config.apiKey },
  };
  if (body) options.body = JSON.stringify(body);
  const response = await fetch(`${asaasBaseUrl(config)}${path}`, options);
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(json.errors?.[0]?.description || `ASAAS ${response.status}: ${JSON.stringify(json)}`);
  }
  return json;
}

const COMMISSION_PAYMENT_EVENTS = new Set(['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED']);

function toNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function fetchRows(path) {
  const response = await sbQuery(path, { headers: { Prefer: 'return=representation' } });
  return await response.json();
}

function paymentPeriod(payment) {
  const sourceDate = payment.paymentDate || payment.confirmedDate || payment.creditDate || payment.dueDate || new Date().toISOString();
  return String(sourceDate).slice(0, 7);
}

async function calculateRuleCommission(rule, baseAmount) {
  let ratePercent = toNumber(rule.ratePercent, 0);
  let fixedAmount = rule.fixedAmount != null ? toNumber(rule.fixedAmount, 0) : null;

  if (rule.valueMode === 'tiered') {
    try {
      const tiers = await fetchRows(`commission_rule_tiers?ruleId=eq.${rule.id}&select=*&order=fromValue.asc`);
      const tier = (tiers || [])
        .filter(item => item.metric === 'revenue')
        .filter(item => baseAmount >= toNumber(item.fromValue, 0) && (item.toValue == null || baseAmount <= toNumber(item.toValue, Infinity)))
        .pop();
      if (tier) {
        ratePercent = tier.ratePercent != null ? toNumber(tier.ratePercent, 0) : ratePercent;
        fixedAmount = tier.fixedBonus != null ? toNumber(tier.fixedBonus, 0) : fixedAmount;
      }
    } catch (err) {
      console.warn('[asaas-webhook] Could not load commission tiers:', err.message);
    }
  }

  const amount = rule.valueMode === 'fixed'
    ? toNumber(rule.fixedAmount, 0)
    : roundMoney((baseAmount * ratePercent / 100) + (fixedAmount || 0));
  const cappedAmount = rule.capAmount != null ? Math.min(amount, toNumber(rule.capAmount, amount)) : amount;
  return { amount: roundMoney(cappedAmount), ratePercent, fixedAmount };
}

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

async function findSubscriptionSaleRule({ subscription, planId, sellerId, unitId, payment }) {
  const rules = await fetchRows('commission_rules?sourceType=eq.subscription_sale&active=eq.true&select=*&order=priority.asc');
  if (!rules?.length) return null;
  const ids = rules.map(rule => rule.id).filter(Boolean);
  const targets = ids.length
    ? await fetchRows(`commission_rule_targets?ruleId=in.(${ids.join(',')})&select=*`)
    : [];
  const targetsByRule = new Map();
  (targets || []).forEach((target) => {
    const rows = targetsByRule.get(target.ruleId) || [];
    rows.push(target);
    targetsByRule.set(target.ruleId, rows);
  });

  const paymentDate = payment.paymentDate || payment.confirmedDate || payment.creditDate || new Date().toISOString().slice(0, 10);
  return rules.find((rule) => {
    if (rule.unitId && rule.unitId !== unitId) return false;
    const eligibleMemberIds = asArray(rule.eligibleMemberIds);
    if (eligibleMemberIds.length && !eligibleMemberIds.includes(sellerId)) return false;
    if (rule.effectiveFrom && paymentDate < rule.effectiveFrom) return false;
    if (rule.effectiveTo && paymentDate > rule.effectiveTo) return false;

    const ruleTargets = targetsByRule.get(rule.id) || [];
    const planTargets = ruleTargets.filter(target => target.targetType === 'subscription_plan');
    if (planTargets.length && !planTargets.some(target => target.targetId === planId)) return false;
    return true;
  }) || null;
}

async function ensureSubscriptionSaleCommission({ subscription, payment, updates = {} }) {
  return { skipped: true, reason: 'studio_commission_model_replaces_subscription_sale' };

  const sellerId = subscription.soldBy;
  if (!sellerId) return { skipped: true, reason: 'no_seller' };

  const unitId = updates.unitId || subscription.unitId;
  if (!unitId) return { skipped: true, reason: 'no_unit' };

  const planId = updates.planId || subscription.planId;
  const plans = await fetchRows(`subscription_plans?id=eq.${planId}&select=*&limit=1`);
  const plan = plans?.[0] || null;
  const baseAmount = toNumber(payment.netValue ?? payment.value ?? plan?.price, 0);
  if (baseAmount <= 0) return { skipped: true, reason: 'no_amount' };

  const commissionId = `comm-sub-sale-${payment.id}`;
  const existing = await fetchRows(`commissions?id=eq.${encodeURIComponent(commissionId)}&select=id&limit=1`);
  if (existing?.length) return { skipped: true, reason: 'already_exists' };

  const rule = await findSubscriptionSaleRule({ subscription, planId, sellerId, unitId, payment });
  let amount = 0;
  let ratePercent = null;
  let fixedAmount = null;
  let ruleId = null;
  let ruleVersion = null;

  if (rule) {
    const calculated = await calculateRuleCommission(rule, baseAmount);
    amount = calculated.amount;
    ratePercent = calculated.ratePercent;
    fixedAmount = calculated.fixedAmount;
    ruleId = rule.id;
    ruleVersion = rule.ruleVersion || 1;
  } else {
    const fallbackType = plan?.saleCommissionType || subscription.saleCommissionType;
    const fallbackValue = toNumber(plan?.saleCommission ?? subscription.saleCommission, 0);
    if (fallbackType === 'fixed') {
      amount = roundMoney(fallbackValue);
      fixedAmount = amount;
    } else if (fallbackType === 'percentage') {
      ratePercent = fallbackValue;
      amount = roundMoney(baseAmount * fallbackValue / 100);
    }
  }

  if (amount <= 0) return { skipped: true, reason: 'no_commission_rule' };

  const commission = {
    id: commissionId,
    employeeId: sellerId,
    amount,
    source: `Venda assinatura ${plan?.name || planId}`,
    period: paymentPeriod(payment),
    status: 'pending',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ruleId,
    ruleVersion,
    sourceType: 'subscription_sale',
    calculationMode: 'individual',
    baseAmount,
    ratePercent,
    quantityWeight: 1,
    unitId,
    metadata: {
      subscriptionId: subscription.id,
      planId,
      asaasPaymentId: payment.id,
      billingEvent: payment.status,
      fixedAmount,
    },
  };

  await sbQuery('commissions', {
    method: 'POST',
    body: JSON.stringify(commission),
  });
  return { created: true, commissionId, amount };
}

export default async function handler(req, res) {
  // CORS
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    // Verify webhook secret
    const webhookConfig = await verifyWebhookSecret(req);
    if (!webhookConfig) {
      console.warn('[asaas-webhook] Invalid webhook secret — event ignored');
      // Return 200 to avoid ASAAS pausing the webhook queue (they count non-200 as failures)
      return res.status(200).json({ status: 'ignored', reason: 'invalid_secret' });
    }

    const payload = req.body;
    const { event, payment } = payload;

    // ═══ SUBSCRIPTION_* events have different payload structure ═══
    if (event?.startsWith('SUBSCRIPTION_')) {
      const subData = payload.subscription;
      if (!subData?.id) {
        return res.status(200).json({ status: 'ignored', reason: 'no_subscription_data' });
      }
      console.log(`[asaas-webhook] Subscription event: ${event}, Sub: ${subData.id}, Status: ${subData.status}`);

      // Find local subscription by gateway ID
      const subRes = await sbQuery(
        `subscriptions?gatewaySubscriptionId=eq.${subData.id}&select=*&limit=1`,
        { headers: { Prefer: 'return=representation' } }
      );
      const subs = await subRes.json();
      const localSub = subs?.[0];
      if (!localSub) {
        console.warn(`[asaas-webhook] No local subscription for ASAAS sub ${subData.id}`);
        return res.status(200).json({ status: 'no_local_sub' });
      }

      const subUpdates = { lastWebhookAt: new Date().toISOString(), updatedAt: new Date().toISOString() };

      switch (event) {
        case 'SUBSCRIPTION_DELETED':
        case 'SUBSCRIPTION_INACTIVATED':
          // Only cancel if not already cancelled (avoid re-processing)
          if (localSub.status !== 'cancelled') {
            subUpdates.status = 'cancelled';
            subUpdates.cancelledAt = new Date().toISOString();
            // Set endDate to end of current billing cycle if not already set
            if (!localSub.endDate && localSub.nextPaymentDate) {
              subUpdates.endDate = localSub.nextPaymentDate;
            }
            console.log(`[asaas-webhook] Subscription ${localSub.id} cancelled via ASAAS panel`);
          }
          break;
        case 'SUBSCRIPTION_UPDATED':
          // Sync changes from ASAAS panel
          // Note: price lives on subscription_plans, not subscriptions — value changes are logged only
          if (subData.value) {
            console.log(`[asaas-webhook] SUBSCRIPTION_UPDATED: ASAAS value=${subData.value} for sub ${localSub.id} (price lives on plan, not synced here)`);
          }
          if (subData.nextDueDate) {
            subUpdates.nextPaymentDate = subData.nextDueDate;
          }
          break;
      }

      if (Object.keys(subUpdates).length > 2) { // more than just lastWebhookAt + updatedAt
        await sbQuery(`subscriptions?id=eq.${localSub.id}`, {
          method: 'PATCH',
          body: JSON.stringify(subUpdates),
        });
        console.log(`[asaas-webhook] Subscription ${localSub.id} updated:`, Object.keys(subUpdates));
      }

      return res.status(200).json({ status: 'processed_subscription_event' });
    }

    if (!event || !payment) {
      return res.status(400).json({ error: 'Invalid payload: missing event or payment' });
    }

    console.log(`[asaas-webhook] Event: ${event}, Payment: ${payment.id}, Status: ${payment.status}`);

    // Idempotency check — payment events that can create commissions still run the
    // idempotent commission guard below, even when the billing event was logged.
    const existingRes = await sbQuery(
      `billing_events?asaasPaymentId=eq.${payment.id}&event=eq.${event}&select=id&limit=1`,
      { headers: { Prefer: 'return=representation' } }
    );
    const existing = await existingRes.json();
    const eventAlreadyProcessed = existing?.length > 0;
    if (eventAlreadyProcessed && !COMMISSION_PAYMENT_EVENTS.has(event)) {
      console.log('[asaas-webhook] Event already processed, skipping');
      return res.status(200).json({ status: 'already_processed' });
    }

    // Find subscription by gatewaySubscriptionId, pending unit transfer, or gatewayCustomerId
    let subscription = null;
    let unitTransfer = null;
    let unitTransferRole = null; // "new" = target gateway, "old" = current gateway being drained
    if (payment.subscription) {
      const newTransferRes = await sbQuery(
        `subscription_unit_transfers?newGatewaySubscriptionId=eq.${payment.subscription}&status=in.(prepared,payment_failed)&select=*&limit=1`,
        { headers: { Prefer: 'return=representation' } }
      );
      const newTransfers = await newTransferRes.json();
      if (newTransfers?.[0]) {
        unitTransfer = newTransfers[0];
        unitTransferRole = 'new';
        const transferSubRes = await sbQuery(
          `subscriptions?id=eq.${unitTransfer.subscriptionId}&select=*&limit=1`,
          { headers: { Prefer: 'return=representation' } }
        );
        const transferSubs = await transferSubRes.json();
        subscription = transferSubs?.[0] || null;
      }

      if (!unitTransfer) {
        const oldTransferRes = await sbQuery(
          `subscription_unit_transfers?oldGatewaySubscriptionId=eq.${payment.subscription}&status=in.(scheduled,card_ready,preparing,prepared,payment_failed)&select=*&limit=1`,
          { headers: { Prefer: 'return=representation' } }
        );
        const oldTransfers = await oldTransferRes.json();
        if (oldTransfers?.[0]) {
          unitTransfer = oldTransfers[0];
          unitTransferRole = 'old';
        }
      }

      const subRes = await sbQuery(
        `subscriptions?gatewaySubscriptionId=eq.${payment.subscription}&select=*&limit=1`,
        { headers: { Prefer: 'return=representation' } }
      );
      const subs = await subRes.json();
      subscription = subscription || subs?.[0] || null;
    }
    if (!subscription && payment.customer) {
      // Search for any non-cancelled subscription for this customer (not just active)
      const subRes = await sbQuery(
        `subscriptions?gatewayCustomerId=eq.${payment.customer}&status=neq.cancelled&select=*&order=createdAt.desc&limit=1`,
        { headers: { Prefer: 'return=representation' } }
      );
      const subs = await subRes.json();
      subscription = subs?.[0] || null;
    }

    let subscriptionPlan = null;
    if (subscription?.planId) {
      try {
        const planRes = await sbQuery(
          `subscription_plans?id=eq.${subscription.planId}&select=name,price,creditPrice,recurrence&limit=1`,
          { headers: { Prefer: 'return=representation' } }
        );
        const planRows = await planRes.json();
        subscriptionPlan = planRows?.[0] || null;
      } catch (planErr) {
        console.warn('[asaas-webhook] Could not load subscription plan for notification:', planErr.message);
      }
    }

    // Log the billing event
    const eventId = crypto.randomUUID();
    const baseEvent = {
      id: eventId,
      subscriptionId: subscription?.id || null,
      clientId: subscription?.clientId || payment.customer || null,
      asaasPaymentId: payment.id,
      event: event,
      status: payment.status,
      amount: payment.value ?? null,
      billingType: payment.billingType || null,
      dueDate: payment.dueDate || null,
      paymentDate: payment.paymentDate || null,
      invoiceUrl: payment.invoiceUrl || null,
      bankSlipUrl: payment.bankSlipUrl || null,
      pixQrCode: payment.pixQrCodePayload ? `https://api.asaas.com/v3/payments/${payment.id}/pixQrCode` : null,
      raw: payload,
      processedAt: new Date().toISOString(),
    };
    // Financial fields (F4) — may not exist if SQL migration hasn't run
    const extendedEvent = {
      ...baseEvent,
      netValue: payment.netValue ?? null,
      transactionReceiptUrl: payment.transactionReceiptUrl || null,
      creditDate: payment.creditDate || null,
      confirmedDate: payment.confirmedDate || null,
      invoiceNumber: payment.invoiceNumber || null,
    };

    if (!eventAlreadyProcessed) {
      try {
        await sbQuery('billing_events', {
          method: 'POST',
          body: JSON.stringify(extendedEvent),
        });
      } catch (insertErr) {
        // Fallback: retry without new columns (migration not yet applied)
        console.warn('[asaas-webhook] Extended INSERT failed, retrying base-only:', insertErr.message);
        await sbQuery('billing_events', {
          method: 'POST',
          body: JSON.stringify(baseEvent),
        });
      }
    } else {
      console.log('[asaas-webhook] Event already logged; continuing idempotent side effects');
    }

    // Asaas can generate the next subscription charge up to 40 days before due date.
    // If the client has a scheduled unit transfer, future charges from the old unit
    // must be removed and must not replace the current invoice URL locally.
    if (
      unitTransfer &&
      unitTransferRole === 'old' &&
      event === 'PAYMENT_CREATED' &&
      payment.id &&
      (!payment.dueDate || payment.dueDate >= unitTransfer.effectiveDate)
    ) {
      try {
        await asaasRequest(webhookConfig, `/payments/${payment.id}`, 'DELETE');
        const previousIds = Array.isArray(unitTransfer.oldPendingPaymentIds) ? unitTransfer.oldPendingPaymentIds : [];
        await sbQuery(`subscription_unit_transfers?id=eq.${unitTransfer.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            oldPendingPaymentIds: [...new Set([...previousIds, payment.id])],
            updatedAt: new Date().toISOString(),
          }),
        });
        console.log(`[asaas-webhook] Old unit charge ${payment.id} cancelled for transfer ${unitTransfer.id}`);
      } catch (e) {
        console.warn('[asaas-webhook] Failed to cancel old unit transfer charge:', e.message);
      }
      return res.status(200).json({ status: 'old_transfer_charge_cancelled' });
    }

    // Update subscription based on event type
    if (subscription) {
      const updates = {};
      const pendingSubscriptionNotifications = [];
      const queueSubscriptionNotification = (type, extra = {}) => {
        if (eventAlreadyProcessed) return;
        if (!subscription.clientId) return;
        pendingSubscriptionNotifications.push(buildSubscriptionNotification(type, {
          subscription,
          plan: subscriptionPlan,
          payment,
          ...extra,
        }));
      };
      updates.lastWebhookAt = new Date().toISOString();

      switch (event) {
        case 'PAYMENT_CONFIRMED':
        case 'PAYMENT_RECEIVED':
          // SOFT CANCEL GUARD: don't reactivate cancelled or paused subscriptions
          // When a subscription is soft-cancelled, Asaas may still confirm a pre-generated charge
          if (subscription.status === 'cancelled' || subscription.status === 'paused') {
            console.log(`[asaas-webhook] ${event} ignored — sub ${subscription.id} is ${subscription.status} (soft cancel guard)`);
            break;
          }
          updates.status = 'active';
          updates.lastPaymentDate = payment.paymentDate || new Date().toISOString();
          updates.failedAttempts = 0;
          updates.currentInvoiceUrl = payment.invoiceUrl || subscription.currentInvoiceUrl;
          if (unitTransfer && unitTransferRole === 'new') {
            updates.unitId = unitTransfer.toUnitId;
            updates.gatewaySubscriptionId = unitTransfer.newGatewaySubscriptionId;
            updates.gatewayCustomerId = unitTransfer.targetGatewayCustomerId;
            updates.creditCardToken = unitTransfer.targetCreditCardToken || subscription.creditCardToken || null;
            updates.cardBrand = unitTransfer.cardBrand || subscription.cardBrand || null;
            updates.cardLast4 = unitTransfer.cardLast4 || subscription.cardLast4 || null;
            updates.usesThisMonth = 0;
          }
          // Apply pending plan change if scheduled date has passed
          if (subscription.pendingPlanId && subscription.planChangeScheduledAt) {
            const scheduled = new Date(subscription.planChangeScheduledAt);
            if (scheduled <= new Date()) {
              updates.planId = subscription.pendingPlanId;
              updates.pendingPlanId = null;
              updates.pendingPlanName = null;
              updates.planChangeScheduledAt = null;
              updates.usesThisMonth = 0;
              console.log(`[asaas-webhook] Applied pending plan change for sub ${subscription.id}`);
            }
          }
          // Calculate next payment date proactively (avoids stale date between CONFIRMED and next CREATED)
          if (payment.dueDate) {
            try {
              const planId = updates.planId || subscription.planId;
              const planRes = await sbQuery(
                `subscription_plans?id=eq.${planId}&select=recurrence&limit=1`,
                { headers: { Prefer: 'return=representation' } }
              );
              const plans = await planRes.json();
              const recurrence = plans?.[0]?.recurrence || 'monthly';
              const nextDate = new Date(payment.dueDate);
              switch (recurrence) {
                case 'quarterly': nextDate.setMonth(nextDate.getMonth() + 3); break;
                case 'semiannual': nextDate.setMonth(nextDate.getMonth() + 6); break;
                case 'annual': nextDate.setFullYear(nextDate.getFullYear() + 1); break;
                default: nextDate.setMonth(nextDate.getMonth() + 1); // monthly
              }
              updates.nextPaymentDate = nextDate.toISOString().split('T')[0];
            } catch (e) {
              console.warn('[asaas-webhook] Could not calculate next payment date:', e.message);
            }
          }
          queueSubscriptionNotification('subscription_payment_received');
          if (subscription.pendingPlanId && updates.pendingPlanId === null) {
            queueSubscriptionNotification('subscription_plan_change_applied', {
              newPlanName: subscription.pendingPlanName || subscriptionPlan?.name,
            });
          }
          break;

        case 'PAYMENT_OVERDUE':
          // SOFT CANCEL GUARD: don't process overdue for already cancelled/paused subs
          if (subscription.status === 'cancelled' || subscription.status === 'paused') {
            console.log(`[asaas-webhook] PAYMENT_OVERDUE ignored — sub ${subscription.id} is ${subscription.status} (soft cancel guard)`);
            break;
          }
          updates.status = 'overdue';
          updates.failedAttempts = (subscription.failedAttempts || 0) + 1;

          queueSubscriptionNotification('subscription_overdue');
          queueSubscriptionNotification('subscription_benefits_suspended');

          // ── Auto-cancel after 3 consecutive failures (S3) ──
          if (updates.failedAttempts >= 3) {
            console.log(`[asaas-webhook] Auto-cancelling subscription ${subscription.id} after ${updates.failedAttempts} failed attempts`);
            updates.status = 'cancelled';
            updates.cancelledAt = new Date().toISOString();
            updates.endDate = subscription.nextPaymentDate || new Date().toISOString();
            updates.cancellationReason = 'Cancelado automaticamente por inadimplência (3 tentativas de pagamento falharam)';
            // SOFT CANCEL: cancel pending charges but keep Asaas sub alive
            // The daily hard-cancel cron will DELETE when endDate arrives
            if (subscription.gatewaySubscriptionId) {
              try {
                const config = webhookConfig;
                if (config) {
                  const baseUrl = config.environment === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
                  // Cancel pending charges (soft cancel approach)
                  try {
                    const pendingRes = await fetch(`${baseUrl}/subscriptions/${subscription.gatewaySubscriptionId}/payments?status=PENDING&limit=50`, {
                      headers: { 'Content-Type': 'application/json', 'access_token': config.apiKey },
                    });
                    if (pendingRes.ok) {
                      const pendingData = await pendingRes.json();
                      for (const p of (pendingData.data || [])) {
                        await fetch(`${baseUrl}/payments/${p.id}`, {
                          method: 'DELETE',
                          headers: { 'Content-Type': 'application/json', 'access_token': config.apiKey },
                        });
                      }
                    }
                  } catch (chErr) {
                    console.warn('[asaas-webhook] Pending charges cleanup failed:', chErr.message);
                  }
                  console.log(`[asaas-webhook] Soft auto-cancel: charges cleared for ${subscription.gatewaySubscriptionId}`);
                }
              } catch (gwErr) {
                console.warn('[asaas-webhook] ASAAS auto-cancel failed (non-fatal):', gwErr.message);
              }
            }
            queueSubscriptionNotification('subscription_cancelled', {
              dueDate: updates.endDate,
            });
          }
          break;

        case 'PAYMENT_REFUNDED':
          queueSubscriptionNotification('subscription_refunded');
          break;
        case 'PAYMENT_CHARGEBACK_REQUESTED':
          queueSubscriptionNotification('subscription_chargeback');
          queueSubscriptionNotification('subscription_benefits_suspended');
          break;
        case 'PAYMENT_DELETED':
          // Don't auto-cancel, just log
          break;

        case 'PAYMENT_CREATED':
        case 'PAYMENT_UPDATED':
          // SOFT CANCEL GUARD: don't update metadata for cancelled/paused subs
          // Asaas may generate new charges for soft-cancelled subs (40 days before next due date)
          if (subscription.status === 'cancelled' || subscription.status === 'paused') {
            console.log(`[asaas-webhook] ${event} ignored — sub ${subscription.id} is ${subscription.status} (soft cancel guard)`);
            break;
          }
          updates.currentInvoiceUrl = payment.invoiceUrl || subscription.currentInvoiceUrl;
          updates.currentBankSlipUrl = payment.bankSlipUrl || subscription.currentBankSlipUrl;
          // F6: Only update nextPaymentDate if the new date is AFTER the current one
          // Prevents PAYMENT_CREATED from overwriting a correct future date set by PAYMENT_CONFIRMED
          if (payment.dueDate) {
            const newDue = new Date(payment.dueDate);
            const currentNext = subscription.nextPaymentDate ? new Date(subscription.nextPaymentDate) : null;
            if (!currentNext || newDue > currentNext) {
              updates.nextPaymentDate = payment.dueDate;
            }
          }

          if (event === 'PAYMENT_CREATED' && payment.dueDate && subscription.clientId) {
            try {
              const dueDate = new Date(payment.dueDate);
              const now = new Date();
              const daysUntilDue = Math.ceil((dueDate - now) / (1000 * 60 * 60 * 24));
              if (daysUntilDue >= 0 && daysUntilDue <= 3) {
                queueSubscriptionNotification('subscription_due_soon');
              }
            } catch (notifErr) {
              console.warn('[asaas-webhook] Notification error (non-fatal):', notifErr.message);
            }
          }
          break;

        case 'PAYMENT_RECEIVED_IN_CASH_UNDONE':
          updates.status = 'overdue';
          updates.failedAttempts = (subscription.failedAttempts || 0) + 1;
          queueSubscriptionNotification('subscription_payment_pending');
          queueSubscriptionNotification('subscription_benefits_suspended');
          break;

        case 'PAYMENT_RESTORED':
          // Cobrança restaurada após remoção — reativar
          // Guard: não reativar subs já canceladas (auto-cancel por inadimplência)
          if (subscription.status !== 'cancelled') {
            updates.status = 'active';
            updates.failedAttempts = 0;
            queueSubscriptionNotification('subscription_reactivated');
          } else {
            console.log(`[asaas-webhook] PAYMENT_RESTORED ignored — subscription ${subscription.id} is cancelled`);
          }
          break;

        default:
          console.log(`[asaas-webhook] Unhandled event: ${event}`);
      }

      if (Object.keys(updates).length > 0) {
        updates.updatedAt = new Date().toISOString();
        await sbQuery(`subscriptions?id=eq.${subscription.id}`, {
          method: 'PATCH',
          body: JSON.stringify(updates),
        });
        console.log(`[asaas-webhook] Subscription ${subscription.id} updated:`, Object.keys(updates));
      }

      if (unitTransfer && unitTransferRole === 'new') {
        if (event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_RECEIVED') {
          await sbQuery(`clients?id=eq.${unitTransfer.clientId}`, {
            method: 'PATCH',
            body: JSON.stringify({ unitId: unitTransfer.toUnitId, updatedAt: new Date().toISOString() }),
          });
          await sbQuery(`subscription_unit_transfers?id=eq.${unitTransfer.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'completed',
              completedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }),
          });
          console.log(`[asaas-webhook] Unit transfer ${unitTransfer.id} completed`);
        } else if (event === 'PAYMENT_OVERDUE') {
          await sbQuery(`subscription_unit_transfers?id=eq.${unitTransfer.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'payment_failed',
              error: 'Pagamento da nova unidade atrasado ou recusado.',
              updatedAt: new Date().toISOString(),
            }),
          });
        }
      }

      if (pendingSubscriptionNotifications.length > 0) {
        await Promise.allSettled(pendingSubscriptionNotifications.map((notification) =>
          sendClientSubscriptionNotification({
            clientId: subscription.clientId,
            subscription,
            notification,
          })
        ));
      }

      if (COMMISSION_PAYMENT_EVENTS.has(event) && subscription.status !== 'cancelled' && subscription.status !== 'paused') {
        try {
          const commissionResult = await ensureSubscriptionSaleCommission({ subscription, payment, updates });
          if (commissionResult.created) {
            console.log(`[asaas-webhook] Subscription sale commission created: ${commissionResult.commissionId}`);
          } else {
            console.log(`[asaas-webhook] Subscription sale commission skipped: ${commissionResult.reason}`);
          }
        } catch (commissionErr) {
          console.warn('[asaas-webhook] Subscription sale commission failed:', commissionErr.message);
        }
      }

      // ── Auto-emit NFS-e for subscription after PAYMENT_CONFIRMED (unit-aware) ──
      if (COMMISSION_PAYMENT_EVENTS.has(event) && subscription.status !== 'cancelled' && subscription.status !== 'paused') {
        try {
          // Resolver fiscal_settings pela unitId da assinatura, sem fallback global.
          const subUnitId = updates.unitId || subscription.unitId || null;
          if (!subUnitId) {
            console.warn(`[asaas-webhook] Fiscal auto-emit skipped: subscription ${subscription.id} has no unitId`);
            return res.status(200).json({ status: 'processed', eventId });
          }
          let fs = null;
          if (subUnitId) {
            const fsRes = await sbQuery(
              `fiscal_settings?select=autoEmitOnSubscription,apiProvider&unitId=eq.${subUnitId}&limit=1`,
              { headers: { Prefer: 'return=representation' } }
            );
            const fsList = await fsRes.json();
            fs = fsList?.[0];
          }
          if (fs?.autoEmitOnSubscription && fs?.apiProvider && fs.apiProvider !== 'none') {
            const period = new Date().toISOString().slice(0, 7).replace('-', '');
            const baseUrl = `${process.env.VINNX_APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000')}`;
            fetch(`${baseUrl}/api/fiscal-emit`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(process.env.INTERNAL_API_SECRET ? { 'x-internal-secret': process.env.INTERNAL_API_SECRET } : {}),
              },
              body: JSON.stringify({ type: 'nfse_subscription', subscriptionId: subscription.id, period, unitId: subUnitId }),
            }).catch(e => console.warn('[asaas-webhook] fiscal auto-emit non-fatal:', e.message));
            console.log(`[asaas-webhook] Fiscal auto-emit dispatched for sub ${subscription.id} period ${period} unit ${subUnitId || 'global'}`);
          }
        } catch (e) {
          console.warn('[asaas-webhook] Fiscal auto-emit check failed (non-fatal):', e.message);
        }
      }
    } else {
      console.warn(`[asaas-webhook] No matching subscription for payment ${payment.id}`);
    }

    return res.status(200).json({ status: 'processed', eventId });
  } catch (error) {
    console.error('[asaas-webhook] Error:', error);
    // CRITICAL: Always return 200 to ASAAS even on internal errors
    // ASAAS pauses the webhook queue after 15 consecutive non-200 responses
    return res.status(200).json({ status: 'error', error: error.message || 'Internal server error' });
  }
}
