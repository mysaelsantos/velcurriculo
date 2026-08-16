#!/usr/bin/env node
/* eslint-disable no-console */

const path = require('node:path');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
const { createClient } = require('@supabase/supabase-js');

dotenv.config({ path: path.join(process.cwd(), '.env.local') });
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const allowConfigure = process.env.TATTOO_FISCAL_CONFIGURE_HOMOLOGATION === '1';

function fail(message) {
  throw new Error(message);
}

function required(name) {
  const value = process.env[name];
  if (!value || !String(value).trim()) fail(`${name} ausente.`);
  return String(value).trim();
}

function optional(name, fallback = null) {
  const value = process.env[name];
  return value && String(value).trim() ? String(value).trim() : fallback;
}

function boolEnv(name, fallback = false) {
  const value = optional(name);
  if (value === null) return fallback;
  return ['1', 'true', 'yes', 'sim'].includes(value.toLowerCase());
}

function onlyDigits(value) {
  return String(value || '').replace(/\D/g, '');
}

function validate() {
  if (!allowConfigure) {
    fail('Configuracao bloqueada. Defina TATTOO_FISCAL_CONFIGURE_HOMOLOGATION=1 somente em homologacao.');
  }
  if (!supabaseUrl) fail('VITE_SUPABASE_URL ou SUPABASE_URL ausente.');
  if (!serviceRoleKey) fail('SUPABASE_SERVICE_ROLE_KEY ausente.');

  const unitId = required('TATTOO_FISCAL_UNIT_ID');
  const cnpj = onlyDigits(required('TATTOO_FISCAL_EMITTER_CNPJ'));
  const ibgeMunicipio = onlyDigits(required('TATTOO_FISCAL_EMITTER_IBGE_MUNICIPIO'));
  const state = required('TATTOO_FISCAL_EMITTER_STATE').toUpperCase();
  const email = required('TATTOO_FISCAL_EMITTER_EMAIL');
  const apiKey = optional('TATTOO_FISCAL_API_KEY');
  const focusNfeToken = optional('TATTOO_FISCAL_EMITTER_FOCUS_TOKEN');

  if (cnpj.length !== 14) fail('TATTOO_FISCAL_EMITTER_CNPJ precisa ter 14 digitos.');
  if (ibgeMunicipio.length !== 7) fail('TATTOO_FISCAL_EMITTER_IBGE_MUNICIPIO precisa ter 7 digitos.');
  if (!/^[A-Z]{2}$/.test(state)) fail('TATTOO_FISCAL_EMITTER_STATE precisa ser UF com 2 letras.');
  if (!email.includes('@')) fail('TATTOO_FISCAL_EMITTER_EMAIL invalido.');
  if (!apiKey && !focusNfeToken) {
    fail('Informe TATTOO_FISCAL_API_KEY ou TATTOO_FISCAL_EMITTER_FOCUS_TOKEN com token sandbox.');
  }

  return { unitId, cnpj, ibgeMunicipio, state, email, apiKey, focusNfeToken };
}

async function main() {
  const validated = validate();
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: unit, error: unitError } = await admin
    .from('units')
    .select('id,name,tradeName')
    .eq('id', validated.unitId)
    .maybeSingle();
  if (unitError) throw unitError;
  if (!unit) fail(`Unidade ${validated.unitId} nao encontrada. Crie/valide a unidade antes de configurar fiscal.`);

  const { data: existingSettings, error: settingsLookupError } = await admin
    .from('fiscal_settings')
    .select('id,defaultEmitterId')
    .eq('unitId', validated.unitId)
    .maybeSingle();
  if (settingsLookupError) throw settingsLookupError;

  const now = new Date().toISOString();
  const emitterId = optional('TATTOO_FISCAL_EMITTER_ID') || existingSettings?.defaultEmitterId || crypto.randomUUID();
  const emitterPayload = {
    id: emitterId,
    type: optional('TATTOO_FISCAL_EMITTER_TYPE', 'company'),
    name: required('TATTOO_FISCAL_EMITTER_NAME'),
    tradeName: optional('TATTOO_FISCAL_EMITTER_TRADE_NAME'),
    cnpj: validated.cnpj,
    taxRegime: optional('TATTOO_FISCAL_EMITTER_TAX_REGIME', 'simples'),
    municipalRegistration: required('TATTOO_FISCAL_EMITTER_MUNICIPAL_REGISTRATION'),
    stateRegistration: optional('TATTOO_FISCAL_EMITTER_STATE_REGISTRATION'),
    cnae: optional('TATTOO_FISCAL_EMITTER_CNAE'),
    address: required('TATTOO_FISCAL_EMITTER_ADDRESS'),
    city: required('TATTOO_FISCAL_EMITTER_CITY'),
    state: validated.state,
    zip: onlyDigits(optional('TATTOO_FISCAL_EMITTER_ZIP', '')),
    email: validated.email,
    phone: optional('TATTOO_FISCAL_EMITTER_PHONE'),
    nfseEnvironment: 'homologacao',
    nfseSeries: optional('TATTOO_FISCAL_NFSE_SERIES', '1'),
    nfseNextNumber: Number(optional('TATTOO_FISCAL_NFSE_NEXT_NUMBER', '1')),
    nfseIssRate: Number(optional('TATTOO_FISCAL_NFSE_ISS_RATE', '5')),
    defaultServiceCode: optional('TATTOO_FISCAL_DEFAULT_SERVICE_CODE'),
    nfceEnvironment: 'homologacao',
    nfceSeries: optional('TATTOO_FISCAL_NFCE_SERIES', '1'),
    certificateStatus: 'missing',
    focusNfeToken: validated.focusNfeToken,
    ibgeMunicipio: validated.ibgeMunicipio,
    active: true,
    unitId: validated.unitId,
    updatedAt: now,
  };

  const { error: emitterError } = await admin
    .from('invoice_emitters')
    .upsert(emitterPayload, { onConflict: 'id' });
  if (emitterError) throw emitterError;

  const settingsPayload = {
    autoEmitOnClose: boolEnv('TATTOO_FISCAL_AUTO_EMIT_ON_CLOSE', false),
    autoSendEmail: boolEnv('TATTOO_FISCAL_AUTO_SEND_EMAIL', false),
    defaultDocType: 'nfse',
    defaultEmitterId: emitterId,
    splitMixedComanda: true,
    apiProvider: 'focus_nfe',
    apiKey: validated.apiKey,
    apiEnvironment: 'sandbox',
    cancellationWindowHours: Number(optional('TATTOO_FISCAL_CANCELLATION_WINDOW_HOURS', '24')),
    emailTemplate: optional('TATTOO_FISCAL_EMAIL_TEMPLATE'),
    unitId: validated.unitId,
    autoEmitOnSubscription: false,
    includePlanDetails: true,
    pisRate: Number(optional('TATTOO_FISCAL_PIS_RATE', '0.0065')),
    cofinsRate: Number(optional('TATTOO_FISCAL_COFINS_RATE', '0.03')),
    updatedAt: now,
  };

  if (existingSettings) {
    const { error } = await admin
      .from('fiscal_settings')
      .update(settingsPayload)
      .eq('id', existingSettings.id);
    if (error) throw error;
  } else {
    const { error } = await admin
      .from('fiscal_settings')
      .insert(settingsPayload);
    if (error) throw error;
  }

  console.log(JSON.stringify({
    ok: true,
    unitId: validated.unitId,
    unitName: unit.tradeName || unit.name,
    emitterId,
    apiProvider: 'focus_nfe',
    apiEnvironment: 'sandbox',
    nfseEnvironment: 'homologacao',
    apiKey: validated.apiKey ? '[redacted]' : null,
    focusNfeToken: validated.focusNfeToken ? '[redacted]' : null,
    next: [
      `Defina TATTOO_FISCAL_SMOKE_UNIT_ID=${validated.unitId}`,
      'Rode npm run tattoo:fiscal-real-preflight',
      "Depois, em homologacao autorizada, rode $env:TATTOO_FISCAL_REAL_SMOKE='1'; npm run tattoo:fiscal-real-smoke",
    ],
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
