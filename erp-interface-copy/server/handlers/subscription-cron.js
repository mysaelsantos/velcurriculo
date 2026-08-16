// Vercel Serverless Function — Subscription Daily Cron
// 1. Applies pending plan changes when scheduled date has passed
// 2. Resets usesThisMonth to 0 on the 1st of each month
// Auth: Vercel CRON_SECRET (Authorization: Bearer) or x-push-secret header

import { buildSubscriptionNotification, sendClientSubscriptionNotification } from '../lib/subscription-notifications.mjs';
import { sendAuthError, verifySecretAuth } from '../lib/api-auth.mjs';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

function asaasBaseUrl(config) {
  return config.environment === 'production' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
}

async function sbFetch(path, options = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: options.prefer || 'return=representation',
      ...options.headers,
    },
  });
  if (!response.ok && response.status !== 404 && response.status !== 406) {
    const text = await response.text();
    throw new Error(`Supabase ${response.status}: ${text}`);
  }
  return response;
}

async function getGatewayConfig(unitId, allowGlobalFallback = true) {
  if (unitId) {
    const exactRes = await sbFetch(`billing_gateway_config?active=eq.true&unitId=eq.${encodeURIComponent(unitId)}&select=*&limit=1`);
    const exact = await exactRes.json();
    if (exact?.[0]) return exact[0];
  }
  if (allowGlobalFallback) {
    const globalRes = await sbFetch('billing_gateway_config?active=eq.true&unitId=is.null&select=*&limit=1');
    const global = await globalRes.json();
    if (global?.[0]) return global[0];
  }
  if (!unitId && allowGlobalFallback) {
    const anyRes = await sbFetch('billing_gateway_config?active=eq.true&select=*&limit=1');
    const any = await anyRes.json();
    return any?.[0] || null;
  }
  return null;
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

async function cancelPendingCharges(config, gatewaySubId, dueDateOnOrAfter) {
  const payments = await asaasRequest(config, `/subscriptions/${gatewaySubId}/payments?status=PENDING&limit=50`);
  const cancelledIds = [];
  for (const payment of (payments.data || [])) {
    if (dueDateOnOrAfter && payment.dueDate && payment.dueDate < dueDateOnOrAfter) continue;
    await asaasRequest(config, `/payments/${payment.id}`, 'DELETE');
    cancelledIds.push(payment.id);
  }
  return cancelledIds;
}

function recurrenceToAsaas(recurrence) {
  return {
    monthly: 'MONTHLY',
    quarterly: 'QUARTERLY',
    semiannual: 'SEMIANNUALLY',
    annual: 'YEARLY',
  }[recurrence] || 'MONTHLY';
}

export default async function handler(req, res) {
  // CORS
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = verifySecretAuth(req, ['CRON_SECRET', 'PUSH_API_SECRET']);
  if (!auth.ok) return sendAuthError(res, auth);

  const headers = {
    apikey: SUPABASE_SERVICE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
    'Content-Type': 'application/json',
  };

  try {
    // ── Step 0: Prepare scheduled unit transfers (D-1) ──
    let unitTransfersPrepared = 0;
    let unitTransferErrors = 0;
    const now = new Date().toISOString();
    try {
      const transferRes = await sbFetch(
        `subscription_unit_transfers?status=in.(scheduled,card_ready)&prepareAt=lte.${encodeURIComponent(now)}&select=*`
      );
      const transfers = transferRes.ok ? await transferRes.json() : [];
      for (const transfer of (transfers || [])) {
        try {
          await sbFetch(`subscription_unit_transfers?id=eq.${transfer.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'preparing', updatedAt: new Date().toISOString() }),
            prefer: 'return=minimal',
          });

          const subRes = await sbFetch(`subscriptions?id=eq.${transfer.subscriptionId}&select=*&limit=1`);
          const sub = (await subRes.json())?.[0];
          if (!sub) throw new Error('Assinatura local não encontrada.');

          const planRes = await sbFetch(`subscription_plans?id=eq.${sub.planId}&select=*&limit=1`);
          const plan = (await planRes.json())?.[0];
          if (!plan) throw new Error('Plano da assinatura não encontrado.');

          const currentConfig = await getGatewayConfig(transfer.fromUnitId || sub.unitId || null, true);
          const targetConfig = await getGatewayConfig(transfer.toUnitId, false);
          if (!targetConfig) throw new Error('Gateway da unidade destino não configurado.');

          let oldPendingPaymentIds = Array.isArray(transfer.oldPendingPaymentIds) ? transfer.oldPendingPaymentIds : [];
          if (transfer.oldGatewaySubscriptionId && currentConfig) {
            try {
              const cancelled = await cancelPendingCharges(currentConfig, transfer.oldGatewaySubscriptionId, transfer.effectiveDate);
              oldPendingPaymentIds = [...new Set([...oldPendingPaymentIds, ...cancelled])];
            } catch (cleanupErr) {
              console.warn(`[subscription-cron] Transfer ${transfer.id}: pending cleanup failed`, cleanupErr.message);
            }
          }

          const price = Number(plan.creditPrice) || Number(plan.price) || 0;
          const asaasSub = await asaasRequest(targetConfig, '/subscriptions', 'POST', {
            customer: transfer.targetGatewayCustomerId,
            billingType: 'CREDIT_CARD',
            value: price,
            nextDueDate: transfer.effectiveDate,
            cycle: recurrenceToAsaas(plan.recurrence),
            description: `Plano ${plan.name} (troca de unidade)`,
            externalReference: `unit-transfer:${transfer.id}`,
            creditCardToken: transfer.targetCreditCardToken,
            fine: { value: targetConfig.finePercent || 0, type: 'PERCENTAGE' },
            interest: { value: targetConfig.interestPercent || 0, type: 'PERCENTAGE' },
          });

          let oldGatewayCancelledAt = transfer.oldGatewayCancelledAt || null;
          let transferError = null;
          if (transfer.oldGatewaySubscriptionId && currentConfig && !oldGatewayCancelledAt) {
            try {
              await asaasRequest(currentConfig, `/subscriptions/${transfer.oldGatewaySubscriptionId}`, 'DELETE');
              oldGatewayCancelledAt = new Date().toISOString();
            } catch (deleteErr) {
              if (String(deleteErr.message || '').includes('404') || String(deleteErr.message || '').toLowerCase().includes('not found')) {
                oldGatewayCancelledAt = new Date().toISOString();
              } else {
                transferError = `Assinatura nova preparada, mas o cancelamento da assinatura antiga falhou: ${deleteErr.message}`;
                console.warn(`[subscription-cron] Transfer ${transfer.id}: old subscription delete will be retried`, deleteErr.message);
              }
            }
          }

          await sbFetch(`subscription_unit_transfers?id=eq.${transfer.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'prepared',
              newGatewaySubscriptionId: asaasSub.id,
              oldGatewayCancelledAt,
              oldPendingPaymentIds,
              error: transferError,
              updatedAt: new Date().toISOString(),
            }),
            prefer: 'return=minimal',
          });
          unitTransfersPrepared++;
          console.log(`[subscription-cron] Unit transfer prepared: ${transfer.id} -> ${asaasSub.id}`);
        } catch (transferErr) {
          unitTransferErrors++;
          console.error(`[subscription-cron] Unit transfer ${transfer.id} failed:`, transferErr.message);
          await sbFetch(`subscription_unit_transfers?id=eq.${transfer.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              status: 'failed',
              error: transferErr.message,
              updatedAt: new Date().toISOString(),
            }),
            prefer: 'return=minimal',
          });
        }
      }
    } catch (e) {
      console.warn('[subscription-cron] Unit transfer step failed:', e.message);
    }

    try {
      const retryRes = await sbFetch(
        'subscription_unit_transfers?status=in.(prepared,payment_failed,completed)&oldGatewaySubscriptionId=not.is.null&oldGatewayCancelledAt=is.null&select=*'
      );
      const retryTransfers = retryRes.ok ? await retryRes.json() : [];
      for (const transfer of (retryTransfers || [])) {
        try {
          const currentConfig = await getGatewayConfig(transfer.fromUnitId || null, true);
          if (!currentConfig) continue;
          await asaasRequest(currentConfig, `/subscriptions/${transfer.oldGatewaySubscriptionId}`, 'DELETE');
          await sbFetch(`subscription_unit_transfers?id=eq.${transfer.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              oldGatewayCancelledAt: new Date().toISOString(),
              error: null,
              updatedAt: new Date().toISOString(),
            }),
            prefer: 'return=minimal',
          });
        } catch (deleteErr) {
          if (String(deleteErr.message || '').includes('404') || String(deleteErr.message || '').toLowerCase().includes('not found')) {
            await sbFetch(`subscription_unit_transfers?id=eq.${transfer.id}`, {
              method: 'PATCH',
              body: JSON.stringify({
                oldGatewayCancelledAt: new Date().toISOString(),
                error: null,
                updatedAt: new Date().toISOString(),
              }),
              prefer: 'return=minimal',
            });
          } else {
            console.warn(`[subscription-cron] Retry old subscription delete failed for transfer ${transfer.id}:`, deleteErr.message);
          }
        }
      }
    } catch (e) {
      console.warn('[subscription-cron] Unit transfer old subscription cleanup retry failed:', e.message);
    }

    // ── Step 1: Apply pending plan changes (DAILY) ──
    let planChanges = 0;
    const pendingRes = await fetch(
      `${SUPABASE_URL}/rest/v1/subscriptions?pendingPlanId=not.is.null&planChangeScheduledAt=lte.${encodeURIComponent(now)}&status=in.(active,pending_payment)&select=id,clientId,pendingPlanId,pendingPlanName`,
      { headers: { ...headers, Prefer: 'return=representation' } }
    );
    if (pendingRes.ok) {
      const pendingSubs = await pendingRes.json();
      for (const ps of (pendingSubs || [])) {
        await fetch(`${SUPABASE_URL}/rest/v1/subscriptions?id=eq.${ps.id}`, {
          method: 'PATCH',
          headers: { ...headers, Prefer: 'return=minimal' },
          body: JSON.stringify({
            planId: ps.pendingPlanId,
            pendingPlanId: null,
            pendingPlanName: null,
            planChangeScheduledAt: null,
            usesThisMonth: 0,
            updatedAt: now,
          }),
        });
        if (ps.clientId) {
          const subscriptionRef = { id: ps.id, clientId: ps.clientId };
          const notification = buildSubscriptionNotification('subscription_plan_change_applied', {
            subscription: subscriptionRef,
            planName: ps.pendingPlanName,
            newPlanName: ps.pendingPlanName,
          });
          await sendClientSubscriptionNotification({
            clientId: ps.clientId,
            subscription: subscriptionRef,
            notification,
          });
        }
        planChanges++;
        console.log(`[subscription-cron] Applied plan change: sub ${ps.id} → plan ${ps.pendingPlanId}`);
      }
    }

    // ── Step 2: Reset usesThisMonth (ONLY on the 1st of the month) ──
    let resetCount = 0;
    const today = new Date();
    if (today.getUTCDate() === 1) {
      const response = await fetch(
        `${SUPABASE_URL}/rest/v1/subscriptions?status=in.(active,pending_payment,overdue)`,
        {
          method: 'PATCH',
          headers: { ...headers, Prefer: 'return=representation' },
          body: JSON.stringify({
            usesThisMonth: 0,
            updatedAt: new Date().toISOString(),
          }),
        }
      );

      if (!response.ok) {
        const text = await response.text();
        console.error('[subscription-cron] Supabase reset error:', text);
      } else {
        const updated = await response.json();
        resetCount = Array.isArray(updated) ? updated.length : 0;
      }
    }

    console.log(`[subscription-cron] Plan changes: ${planChanges}, Resets: ${resetCount} (day=${today.getUTCDate()})`);

    // ── Step 3 (N3): Auto-retry overdue subscriptions (DAILY) ──
    let retryCount = 0;
    try {
      // Find overdue subs with few failed attempts and a gateway ID
      const overdueRes = await fetch(
        `${SUPABASE_URL}/rest/v1/subscriptions?status=eq.overdue&failedAttempts=lte.2&gatewaySubscriptionId=not.is.null&select=id,gatewaySubscriptionId,failedAttempts,clientName,unitId`,
        { headers: { ...headers, Prefer: 'return=representation' } }
      );
      if (overdueRes.ok) {
        const overdueSubs = await overdueRes.json();
        for (const sub of (overdueSubs || [])) {
          try {
            const config = await getGatewayConfig(sub.unitId || null, true);
            if (!config) throw new Error('Gateway da assinatura não configurado.');
            await asaasRequest(config, `/subscriptions/${sub.gatewaySubscriptionId}`, 'PUT', {
              updatePendingPayments: true,
            });
            // Note: Do NOT increment failedAttempts here — the webhook PAYMENT_OVERDUE handler
            // is the source of truth. Incrementing here would cause double-counting.
            // Just mark the subscription as touched for audit trail via updatedAt
            await fetch(`${SUPABASE_URL}/rest/v1/subscriptions?id=eq.${sub.id}`, {
              method: 'PATCH',
              headers: { ...headers, Prefer: 'return=minimal' },
              body: JSON.stringify({
                updatedAt: new Date().toISOString(),
              }),
            });
            retryCount++;
            console.log(`[subscription-cron] Auto-retry triggered: ${sub.id} (${sub.clientName || 'unknown'}) current failedAttempts=${sub.failedAttempts || 0}`);
            await new Promise(r => setTimeout(r, 200));
          } catch (e) {
            console.warn(`[subscription-cron] Retry failed for ${sub.id}:`, e.message);
          }
        }
      }
    } catch (e) {
      console.warn('[subscription-cron] Auto-retry step failed:', e.message);
    }

    // ── Step 4 (N4): Pre-dunning push notifications (3d and 1d before) ──
    let pushCount = 0;
    try {
      // Find active subs with nextPaymentDate 3 or 1 days away
      const activeSubs = await fetch(
        `${SUPABASE_URL}/rest/v1/subscriptions?status=eq.active&nextPaymentDate=not.is.null&select=id,clientId,nextPaymentDate,clientName,planId,paymentMethod`,
        { headers: { ...headers, Prefer: 'return=representation' } }
      );
      if (activeSubs.ok) {
        const subs = await activeSubs.json();
        const nowMs = Date.now();
        for (const sub of (subs || [])) {
          if (!sub.clientId || !sub.nextPaymentDate) continue;
          const dueMs = new Date(sub.nextPaymentDate).getTime();
          const daysUntil = Math.ceil((dueMs - nowMs) / (1000 * 60 * 60 * 24));

          if (daysUntil === 3 || daysUntil === 1) {
            try {
              let plan = null;
              if (sub.planId) {
                const planRes = await fetch(
                  `${SUPABASE_URL}/rest/v1/subscription_plans?id=eq.${sub.planId}&select=name,price,creditPrice&limit=1`,
                  { headers: { ...headers, Prefer: 'return=representation' } }
                );
                if (planRes.ok) {
                  const planRows = await planRes.json();
                  plan = planRows?.[0] || null;
                }
              }
              const subscriptionRef = {
                id: sub.id,
                clientId: sub.clientId,
                nextPaymentDate: sub.nextPaymentDate,
                paymentMethod: sub.paymentMethod,
              };
              const notification = buildSubscriptionNotification('subscription_due_soon', {
                subscription: subscriptionRef,
                plan,
                dueDate: sub.nextPaymentDate,
                sourceId: `${sub.id}-${daysUntil}d`,
              });
              await sendClientSubscriptionNotification({
                clientId: sub.clientId,
                subscription: subscriptionRef,
                notification,
              });
              pushCount++;
            } catch (e) {
              console.warn(`[subscription-cron] Push failed for ${sub.clientId}:`, e.message);
            }
          }
        }
      }
    } catch (e) {
      console.warn('[subscription-cron] Pre-dunning step failed:', e.message);
    }

    console.log(`[subscription-cron] Retries: ${retryCount}, Pre-dunning pushes: ${pushCount}`);

    return res.status(200).json({
      success: true,
      unitTransfersPrepared,
      unitTransferErrors,
      planChanges,
      resetCount,
      retryCount,
      pushCount,
      isFirstOfMonth: today.getUTCDate() === 1,
      runAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('[subscription-cron] Error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
