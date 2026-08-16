// Vercel Serverless Function: Billing gateway health audit
// Auth: Bearer CRON_SECRET/PUSH_API_SECRET or x-push-secret

import { sendAuthError, verifySecretAuth } from '../lib/api-auth.mjs';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function sbQuery(path, options = {}) {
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
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(data?.message || `Supabase ${response.status}`);
  }
  return data;
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = verifySecretAuth(req, ['CRON_SECRET', 'PUSH_API_SECRET']);
  if (!auth.ok) return sendAuthError(res, auth);
  if (!SUPABASE_SERVICE_KEY) return res.status(500).json({ error: 'SUPABASE_SERVICE_ROLE_KEY not configured' });

  try {
    const [units, configs, transfers] = await Promise.all([
      sbQuery('units?select=id,name,city,status,deletedAt&order=name.asc'),
      sbQuery('billing_gateway_config?select=id,unitId,provider,environment,active,webhookSecret,webhookUrl,autoCharge,sendNotifications&active=eq.true'),
      sbQuery('subscription_unit_transfers?select=id,toUnitId,status,error,prepareAt,effectiveDate,updatedAt&status=in.(scheduled,card_ready,preparing,prepared,payment_failed,failed)&order=updatedAt.desc'),
    ]);

    const activeUnits = (units || []).filter(unit => unit.status !== 'inactive' && !unit.deletedAt);
    const globalConfig = (configs || []).find(config => !config.unitId) || null;
    const unitRows = activeUnits.map(unit => {
      const config = (configs || []).find(item => item.unitId === unit.id) || null;
      const pendingTransfers = (transfers || []).filter(item => item.toUnitId === unit.id && ['scheduled', 'card_ready', 'preparing', 'prepared', 'payment_failed'].includes(item.status));
      const failedTransfers = (transfers || []).filter(item => item.toUnitId === unit.id && item.status === 'failed');
      return {
        unitId: unit.id,
        unitName: unit.name,
        hasGateway: !!config,
        hasWebhookSecret: !!config?.webhookSecret,
        environment: config?.environment || null,
        autoCharge: config?.autoCharge ?? null,
        sendNotifications: config?.sendNotifications ?? null,
        pendingTransfers: pendingTransfers.length,
        failedTransfers: failedTransfers.length,
      };
    });

    const problems = [];
    for (const row of unitRows) {
      if (!row.hasGateway) problems.push({ severity: 'blocker', unitId: row.unitId, unitName: row.unitName, message: 'Unidade sem gateway Asaas proprio.' });
      else if (!row.hasWebhookSecret) problems.push({ severity: 'warning', unitId: row.unitId, unitName: row.unitName, message: 'Gateway sem webhookSecret registrado.' });
      if (row.failedTransfers > 0) problems.push({ severity: 'blocker', unitId: row.unitId, unitName: row.unitName, message: `${row.failedTransfers} transferencia(s) com falha.` });
    }
    if (globalConfig) {
      problems.push({ severity: 'info', unitId: null, unitName: 'Global', message: 'Gateway global ativo. Use apenas como legado/fallback; novas trocas exigem gateway por unidade.' });
    }

    return res.status(200).json({
      success: true,
      ready: unitRows.length > 0 && unitRows.every(row => row.hasGateway && row.hasWebhookSecret && row.failedTransfers === 0),
      summary: {
        activeUnits: activeUnits.length,
        activeGatewayConfigs: (configs || []).length,
        unitsReady: unitRows.filter(row => row.hasGateway && row.hasWebhookSecret).length,
        globalGatewayActive: !!globalConfig,
        pendingTransfers: (transfers || []).filter(item => item.status !== 'failed').length,
        failedTransfers: (transfers || []).filter(item => item.status === 'failed').length,
      },
      units: unitRows,
      problems,
    });
  } catch (error) {
    console.error('[billing-health] Error:', error);
    return res.status(500).json({ success: false, error: error.message || 'Internal error' });
  }
}
