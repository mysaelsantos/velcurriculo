#!/usr/bin/env node
/* eslint-disable no-console */

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const dotenv = require('dotenv');
const { createClient } = require('@supabase/supabase-js');

dotenv.config({ path: path.join(process.cwd(), '.env.local') });
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const internalSecret = process.env.INTERNAL_API_SECRET;
const realMode = process.argv.includes('--real');
const preflightOnly = process.argv.includes('--preflight');
const defaultSmokeUnitId = '11111111-1111-4111-8111-111111111111';
const configuredSmokeUnitId = process.env.TATTOO_FISCAL_SMOKE_UNIT_ID || process.env.TATTOO_FISCAL_UNIT_ID;
const smokeUnitId = realMode ? configuredSmokeUnitId : (configuredSmokeUnitId || defaultSmokeUnitId);

function requireEnv(value, label) {
  if (!value) throw new Error(`${label} ausente.`);
}

function ok(message) {
  console.log(`OK ${message}`);
}

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

async function callFiscalHandler(handler, body, { dryRun = true } = {}) {
  const req = {
    method: 'POST',
    headers: { 'x-internal-secret': internalSecret },
    body: { ...body, dryRun },
  };
  const res = createMockRes();
  await handler(req, res);
  return { status: res.statusCode, body: res.body };
}

async function assertHomologationFiscalReady(admin, unitId) {
  if (!realMode) return;
  if (!preflightOnly && process.env.TATTOO_FISCAL_REAL_SMOKE !== '1') {
    throw new Error('Smoke fiscal real bloqueado. Defina TATTOO_FISCAL_REAL_SMOKE=1 somente em homologacao.');
  }

  const { data: settingsRows, error: settingsError } = await admin
    .from('fiscal_settings')
    .select('*')
    .or(`unitId.eq.${unitId},unitId.is.null`);
  if (settingsError) throw settingsError;
  const settings = (settingsRows || []).find((row) => row.unitId === unitId) || (settingsRows || []).find((row) => !row.unitId);
  if (!settings) throw new Error('Smoke fiscal real bloqueado: fiscal_settings nao configurado.');
  if (settings.apiProvider !== 'focus_nfe') throw new Error(`Smoke fiscal real bloqueado: provedor '${settings.apiProvider || 'nenhum'}' nao suportado.`);
  if (settings.apiEnvironment !== 'sandbox') throw new Error('Smoke fiscal real bloqueado: apiEnvironment precisa ser sandbox.');

  let emitter = null;
  if (settings.defaultEmitterId) {
    const { data, error } = await admin
      .from('invoice_emitters')
      .select('*')
      .eq('id', settings.defaultEmitterId)
      .eq('active', true)
      .maybeSingle();
    if (error) throw error;
    emitter = data;
  }
  if (!emitter) {
    const { data, error } = await admin
      .from('invoice_emitters')
      .select('*')
      .or(`unitId.eq.${unitId},unitId.is.null`)
      .eq('active', true)
      .eq('type', 'company')
      .limit(5);
    if (error) throw error;
    emitter = (data || []).find((row) => row.unitId === unitId) || (data || [])[0];
  }
  if (!emitter) throw new Error('Smoke fiscal real bloqueado: nenhum emitente ativo encontrado.');
  const apiKey = settings.apiKey || emitter.focusNfeToken;
  if (!apiKey) throw new Error('Smoke fiscal real bloqueado: apiKey em fiscal_settings ou focusNfeToken do emitente ausente.');
  if (emitter.nfseEnvironment && emitter.nfseEnvironment !== 'homologacao') {
    throw new Error('Smoke fiscal real bloqueado: emitente NFS-e precisa estar em homologacao.');
  }
  const missing = [];
  if (!emitter.cnpj) missing.push('CNPJ');
  if (!emitter.municipalRegistration) missing.push('Inscricao Municipal');
  if (!emitter.ibgeMunicipio) missing.push('Codigo IBGE');
  if (missing.length) throw new Error(`Smoke fiscal real bloqueado: emitente sem ${missing.join(', ')}.`);
}

async function upsertOrThrow(client, table, payload, onConflict = 'id') {
  const { error } = await client.from(table).upsert(payload, { onConflict });
  if (error) throw new Error(`${table}: ${error.message}`);
}

async function assertUnitExists(admin, unitId) {
  const { data, error } = await admin
    .from('units')
    .select('id')
    .eq('id', unitId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error(`Unidade ${unitId} nao encontrada para smoke fiscal real.`);
}

async function main() {
  requireEnv(supabaseUrl, 'VITE_SUPABASE_URL');
  requireEnv(serviceRoleKey, 'SUPABASE_SERVICE_ROLE_KEY');
  requireEnv(internalSecret, 'INTERNAL_API_SECRET');
  if (realMode) requireEnv(smokeUnitId, 'TATTOO_FISCAL_SMOKE_UNIT_ID ou TATTOO_FISCAL_UNIT_ID');

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { default: fiscalHandler } = await import(pathToFileURL(path.join(process.cwd(), 'server/handlers/fiscal-emit.js')).href);

  const now = new Date().toISOString();
  const unitId = smokeUnitId;
  const clientId = 'tattoo-smoke-client';
  const singleProjectId = 'tattoo-smoke-fiscal-single';
  const multiProjectId = 'tattoo-smoke-fiscal-multi';
  const incompleteProjectId = 'tattoo-smoke-fiscal-incomplete';
  const projectComandaId = '11111111-2026-4000-8000-000000000501';
  const projectComandaServiceItemId = '11111111-2026-4000-8000-000000000502';
  const projectComandaProductItemId = '11111111-2026-4000-8000-000000000503';

  if (realMode) {
    await assertUnitExists(admin, unitId);
    await assertHomologationFiscalReady(admin, unitId);
    if (preflightOnly) {
      console.log('Tattoo project fiscal real preflight OK.');
      return;
    }
  } else {
    await upsertOrThrow(admin, 'units', {
      id: unitId,
      name: 'Artefact Smoke Unit',
      tradeName: 'Artefact Smoke Unit',
      address: 'Rua Smoke, 123',
      city: 'Sao Paulo',
      state: 'SP',
      phone: '(11) 99999-0000',
      status: 'active',
      updatedAt: now,
    });
  }

  await upsertOrThrow(admin, 'clients', {
    id: clientId,
    name: 'Cliente Smoke Tattoo',
    email: 'tattoo-smoke-client@artefact.local',
    phone: '(11) 97777-0000',
    status: 'ACTIVE',
    monthlyValue: 0,
    setupValue: 0,
    totalValue: 0,
    monthsActive: 0,
    unitId,
    updatedAt: now,
  });

  await admin.from('invoices').delete().in('projectId', [singleProjectId, multiProjectId, incompleteProjectId]);
  await admin.from('invoices').delete().eq('comandaId', projectComandaId);
  await admin.from('comanda_items').delete().eq('comandaId', projectComandaId);
  await admin.from('comandas').delete().eq('id', projectComandaId);
  await admin.from('tattoo_project_sessions').delete().in('projectId', [singleProjectId, multiProjectId, incompleteProjectId]);
  await admin.from('tattoo_project_payments').delete().in('projectId', [singleProjectId, multiProjectId, incompleteProjectId]);
  await admin.from('tattoo_projects').delete().in('id', [singleProjectId, multiProjectId, incompleteProjectId]);

  await upsertOrThrow(admin, 'tattoo_projects', {
    id: singleProjectId,
    clientId,
    clientName: 'Cliente Smoke Tattoo',
    title: 'Smoke fiscal sessao unica',
    status: 'in_progress',
    unitId,
    approvedAmount: 500,
    signalAmount: 0,
    paidAmount: 500,
    balanceAmount: 0,
    plannedSessions: 1,
    completedSessions: 0,
    remainingSessions: 1,
    plannedHours: 2,
    completedHours: 0,
    remainingHours: 2,
    createdAt: now,
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'tattoo_project_payments', {
    id: 'tattoo-smoke-fiscal-single-payment',
    projectId: singleProjectId,
    amount: 500,
    method: 'pix',
    status: 'received',
    receivedAt: now,
    fiscalTrigger: 'single_session_payment',
    commissionStatus: 'not_applicable',
    createdAt: now,
    updatedAt: now,
  });

  const single = await callFiscalHandler(fiscalHandler, { projectId: singleProjectId, type: 'nfse_project', unitId }, { dryRun: !realMode });
  if (single.status !== 200 || (!realMode && !single.body?.dryRun) || single.body?.invoice?.projectId !== singleProjectId) {
    throw new Error(`${realMode ? 'Smoke fiscal real' : 'Dry-run fiscal'} de sessao unica falhou: ${JSON.stringify(single.body)}`);
  }
  if (!realMode && (Number(single.body.invoice.totalAmount) !== 500 || single.body.invoice.items?.length !== 1)) {
    throw new Error('Invoice de sessao unica nao preservou valor ou item consolidado.');
  }
  ok(realMode ? 'emissao fiscal real de projeto de sessao unica enviada em homologacao' : 'dry-run fiscal de projeto de sessao unica preparado');

  await upsertOrThrow(admin, 'comandas', {
    id: projectComandaId,
    clientId,
    clientName: 'Cliente Smoke Tattoo',
    barberId: 'tattoo-smoke-fiscal-artist',
    barberName: 'Artista Smoke Fiscal',
    status: 'closed',
    totalAmount: 620,
    discountAmount: 0,
    finalAmount: 620,
    paymentMethod: 'pix',
    unitId,
    projectId: singleProjectId,
    openedAt: now,
    closedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'comanda_items', {
    id: projectComandaServiceItemId,
    comandaId: projectComandaId,
    type: 'service',
    itemId: 'tattoo-smoke-fiscal-service',
    name: 'Servico de projeto ja faturado pelo projeto',
    quantity: 1,
    unitPrice: 500,
    totalPrice: 500,
    barberId: 'tattoo-smoke-fiscal-artist',
    barberName: 'Artista Smoke Fiscal',
    projectId: singleProjectId,
    createdAt: now,
  });
  await upsertOrThrow(admin, 'comanda_items', {
    id: projectComandaProductItemId,
    comandaId: projectComandaId,
    type: 'product',
    itemId: 'tattoo-smoke-fiscal-product',
    name: 'Produto vendido junto ao projeto',
    quantity: 1,
    unitPrice: 120,
    totalPrice: 120,
    barberId: 'tattoo-smoke-fiscal-artist',
    barberName: 'Artista Smoke Fiscal',
    createdAt: now,
  });
  const projectComandaNfseSkip = await callFiscalHandler(fiscalHandler, { comandaId: projectComandaId, type: 'auto_close_nfse', unitId }, { dryRun: true });
  if (projectComandaNfseSkip.status !== 200 || projectComandaNfseSkip.body?.status !== 'skipped_project_comanda') {
    throw new Error(`Auto-close NFS-e de comanda de projeto deveria ser ignorado: ${JSON.stringify(projectComandaNfseSkip.body)}`);
  }
  const projectComandaAuto = await callFiscalHandler(fiscalHandler, { comandaId: projectComandaId, type: 'auto_close', unitId }, { dryRun: true });
  if (
    projectComandaAuto.status !== 200
    || !projectComandaAuto.body?.dryRun
    || projectComandaAuto.body?.invoice?.docType !== 'nfce'
    || Number(projectComandaAuto.body?.invoice?.totalProducts || 0) !== 120
    || Number(projectComandaAuto.body?.invoice?.totalServices || 0) !== 0
  ) {
    throw new Error(`Auto-close de comanda de projeto deveria faturar apenas produto: ${JSON.stringify(projectComandaAuto.body)}`);
  }
  ok('auto-close fiscal de comanda de projeto ignora servico e preserva produto');

  await upsertOrThrow(admin, 'tattoo_projects', {
    id: incompleteProjectId,
    clientId,
    clientName: 'Cliente Smoke Tattoo',
    title: 'Smoke fiscal multi incompleto',
    status: 'in_progress',
    unitId,
    approvedAmount: 1200,
    signalAmount: 0,
    paidAmount: 600,
    balanceAmount: 600,
    plannedSessions: 2,
    completedSessions: 1,
    remainingSessions: 1,
    plannedHours: 4,
    completedHours: 2,
    remainingHours: 2,
    createdAt: now,
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'tattoo_project_sessions', {
    id: 'tattoo-smoke-fiscal-incomplete-session-1',
    projectId: incompleteProjectId,
    title: 'Sessao 1',
    status: 'completed',
    scheduledDate: '2026-05-21',
    plannedMinutes: 120,
    actualMinutes: 120,
    quotaSessions: 1,
    quotaHours: 2,
    completedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'tattoo_project_sessions', {
    id: 'tattoo-smoke-fiscal-incomplete-session-2',
    projectId: incompleteProjectId,
    title: 'Sessao 2',
    status: 'scheduled',
    scheduledDate: '2026-05-28',
    plannedMinutes: 120,
    actualMinutes: 0,
    quotaSessions: 1,
    quotaHours: 2,
    createdAt: now,
    updatedAt: now,
  });
  const incomplete = await callFiscalHandler(fiscalHandler, { projectId: incompleteProjectId, type: 'nfse_project', unitId }, { dryRun: !realMode });
  if (incomplete.status !== 400 || !/múltiplas sessões/i.test(incomplete.body?.error || '')) {
    throw new Error(`Projeto multi-sessao incompleto deveria bloquear NF consolidada: ${JSON.stringify(incomplete.body)}`);
  }
  ok('dry-run fiscal bloqueia projeto multi-sessao incompleto');

  await upsertOrThrow(admin, 'tattoo_projects', {
    id: multiProjectId,
    clientId,
    clientName: 'Cliente Smoke Tattoo',
    title: 'Smoke fiscal multi completo',
    status: 'completed',
    unitId,
    approvedAmount: 1200,
    signalAmount: 200,
    paidAmount: 1200,
    balanceAmount: 0,
    plannedSessions: 2,
    completedSessions: 2,
    remainingSessions: 0,
    plannedHours: 4,
    completedHours: 4,
    remainingHours: 0,
    completedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  for (const index of [1, 2]) {
    await upsertOrThrow(admin, 'tattoo_project_sessions', {
      id: `tattoo-smoke-fiscal-multi-session-${index}`,
      projectId: multiProjectId,
      title: `Sessao ${index}`,
      status: 'completed',
      scheduledDate: index === 1 ? '2026-05-21' : '2026-05-28',
      plannedMinutes: 120,
      actualMinutes: 120,
      quotaSessions: 1,
      quotaHours: 2,
      completedAt: now,
      createdAt: now,
      updatedAt: now,
    });
  }

  const multi = await callFiscalHandler(fiscalHandler, { projectId: multiProjectId, type: 'nfse_project', unitId }, { dryRun: !realMode });
  const description = multi.body?.invoice?.items?.[0]?.description || '';
  if (multi.status !== 200 || (!realMode && !multi.body?.dryRun) || multi.body?.invoice?.projectId !== multiProjectId) {
    throw new Error(`${realMode ? 'Smoke fiscal real' : 'Dry-run fiscal'} multi-sessao falhou: ${JSON.stringify(multi.body)}`);
  }
  if (!realMode && (Number(multi.body.invoice.totalAmount) !== 1200 || !description.includes('Sessão 1') || !description.includes('Sessão 2'))) {
    throw new Error('Invoice consolidada nao preservou valor ou descricao das sessoes.');
  }
  ok(realMode ? 'emissao fiscal real de projeto multi-sessao consolidado enviada em homologacao' : 'dry-run fiscal de projeto multi-sessao consolidado preparado');

  console.log(realMode ? 'Tattoo project fiscal real homologation smoke OK.' : 'Tattoo project fiscal dry-run smoke OK.');
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
