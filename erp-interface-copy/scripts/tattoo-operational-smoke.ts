/* eslint-disable no-console */
import path from 'node:path';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: path.join(process.cwd(), '.env.local') });
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const artistEmail = process.env.TATTOO_SMOKE_ARTIST_EMAIL || 'tattoo-smoke-artist@artefact.local';
const artistPassword = process.env.TATTOO_SMOKE_ARTIST_PASSWORD || 'TattooSmoke123!';
const secondArtistEmail = process.env.TATTOO_SMOKE_SECOND_ARTIST_EMAIL || 'tattoo-smoke-second-artist@artefact.local';
const secondArtistPassword = process.env.TATTOO_SMOKE_SECOND_ARTIST_PASSWORD || 'TattooSmoke456!';
const adminEmail = process.env.TATTOO_SMOKE_ADMIN_EMAIL || 'tattoo-smoke-admin@artefact.local';
const adminPassword = process.env.TATTOO_SMOKE_ADMIN_PASSWORD || 'TattooAdmin123!';

function requireEnv(value: unknown, label: string) {
  if (!value) throw new Error(`${label} ausente.`);
}

function ok(message: string) {
  console.log(`OK ${message}`);
}

async function ensureAuthUser(admin: any, email: string, password: string, metadata: Record<string, unknown>) {
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: metadata,
  });
  if (!created.error) return created.data.user;
  if (!/already|registered|exists/i.test(created.error.message || '')) throw created.error;

  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const found = (data.users || []).find((user: any) => String(user.email || '').toLowerCase() === email.toLowerCase());
    if (found) {
      const updated = await admin.auth.admin.updateUserById(found.id, {
        password,
        email_confirm: true,
        user_metadata: { ...(found.user_metadata || {}), ...metadata },
      });
      if (updated.error) throw updated.error;
      return found;
    }
  }
  throw new Error(`Usuario auth nao encontrado apos conflito: ${email}`);
}

async function upsertOrThrow(client: any, table: string, payload: Record<string, unknown>, onConflict = 'id') {
  const { error } = await client.from(table).upsert(payload, { onConflict });
  if (error) throw new Error(`${table}: ${error.message}`);
}

async function deleteOrThrow(query: PromiseLike<{ error: any }>, label: string) {
  const { error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
}

async function main() {
  requireEnv(supabaseUrl, 'VITE_SUPABASE_URL');
  requireEnv(anonKey, 'VITE_SUPABASE_ANON_KEY');
  requireEnv(serviceRoleKey, 'SUPABASE_SERVICE_ROLE_KEY');

  const admin = createClient(supabaseUrl!, serviceRoleKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const artistUser = await ensureAuthUser(admin, artistEmail, artistPassword, { name: 'Artista Smoke Operacional' });
  const secondArtistUser = await ensureAuthUser(admin, secondArtistEmail, secondArtistPassword, { name: 'Segundo Artista Smoke' });
  const adminUser = await ensureAuthUser(admin, adminEmail, adminPassword, { name: 'Admin Smoke Operacional' });
  const now = new Date().toISOString();
  const unitId = '11111111-1111-4111-8111-111111111111';
  const clientId = 'tattoo-operational-client';
  const serviceId = 'tattoo-operational-session';
  const projectId = 'tattoo-operational-project';
  const sessionOneId = 'tattoo-operational-session-1';
  const sessionTwoId = 'tattoo-operational-session-2';
  const eventId = 'tattoo-operational-event';
  const paymentId = 'tattoo-operational-payment';
  const paidPreservePaymentId = 'tattoo-operational-paid-preserve-payment';
  const missingProjectPaymentId = 'tattoo-operational-missing-project-payment';
  const missingProjectId = 'tattoo-operational-missing-project';
  const recalcFailureProjectId = 'tattoo-operational-recalc-failure-project';
  const recalcFailurePaymentId = 'tattoo-operational-recalc-failure-payment';
  const recalcFailureSessionId = 'tattoo-operational-recalc-failure-session';
  const recalcFailureCompleteSessionId = 'tattoo-operational-recalc-failure-complete-session';
  const recalcFailureAdjustmentId = 'tattoo-operational-recalc-failure-adjustment';
  const stockRollbackProjectId = 'tattoo-operational-stock-rollback-project';
  const stockRollbackSessionId = 'tattoo-operational-stock-rollback-session';
  const stockRollbackComandaId = '11111111-9010-4010-8010-111111111111';
  const stockRollbackServiceItemId = '11111111-9010-4010-8010-222222222222';
  const stockRollbackProductItemId = '11111111-9010-4010-8010-333333333333';
  const stockRollbackProductId = '11111111-9010-4010-8010-444444444444';
  const projectSuccessProductItemId = '11111111-9010-4010-8010-555555555555';
  const commissionFailureProjectId = 'tattoo-operational-commission-failure-project';
  const commissionFailurePaymentId = 'tattoo-operational-commission-failure-payment';
  const commissionFailureExistingPaymentId = 'tattoo-operational-commission-failure-existing-payment';
  const projectRuleId = '11111111-4444-4444-8444-111111111111';
  const guestMemberId = 'tattoo-operational-guest';
  const inactiveGuestMemberId = 'tattoo-operational-inactive-guest';
  const unitlessGuestMemberId = 'tattoo-operational-unitless-guest';
  const artistUnitMemberId = '11111111-3333-4333-8333-111111111111';
  const secondArtistUnitMemberId = '11111111-3334-4334-8334-111111111111';
  const guestUnitMemberId = '11111111-5555-4555-8555-111111111111';
  const inactiveGuestUnitMemberId = '11111111-5556-4556-8556-111111111111';
  const guestComandaId = '11111111-6666-4666-8666-111111111111';
  const guestComandaItemId = '11111111-7777-4777-8777-111111111111';
  const tipSettingsId = '11111111-8888-4888-8888-111111111111';
  const tipScenarios = [
    { policy: 'exclude', comandaId: '11111111-9001-4001-8001-111111111111', itemId: '11111111-9001-4001-8001-222222222222', expectedTotal: 500, expectedBase: 1000, expectedTipRows: 0 },
    { policy: 'include_in_base', comandaId: '11111111-9002-4002-8002-111111111111', itemId: '11111111-9002-4002-8002-222222222222', expectedTotal: 550, expectedBase: 1100, expectedTipRows: 0 },
    { policy: 'artist_full', comandaId: '11111111-9003-4003-8003-111111111111', itemId: '11111111-9003-4003-8003-222222222222', expectedTotal: 600, expectedBase: 1000, expectedTipRows: 1 },
  ] as const;

  const { data: oldComandas, error: oldComandasError } = await admin.from('comandas').select('id').eq('appointmentId', eventId);
  if (oldComandasError) throw new Error(`comandas cleanup lookup: ${oldComandasError.message}`);
  const oldComandaIds = (oldComandas || []).map((row: any) => row.id);
  const tipComandaIds = tipScenarios.map(scenario => scenario.comandaId);
  await deleteOrThrow(admin.from('commissions').delete().in('comandaId', tipComandaIds), 'tip commissions cleanup');
  await deleteOrThrow(admin.from('comanda_items').delete().in('comandaId', tipComandaIds), 'tip comanda_items cleanup');
  await deleteOrThrow(admin.from('comandas').delete().in('id', tipComandaIds), 'tip comandas cleanup');
  await deleteOrThrow(admin.from('transactions').delete().like('id', `space-rental-${guestMemberId}-%`), 'guest transactions cleanup');
  await deleteOrThrow(admin.from('transactions').delete().like('id', `space-rental-${inactiveGuestMemberId}-%`), 'inactive guest transactions cleanup');
  await deleteOrThrow(admin.from('transactions').delete().like('id', `space-rental-${unitlessGuestMemberId}-%`), 'unitless guest transactions cleanup');
  await deleteOrThrow(admin.from('commissions').delete().like('id', `comm-${guestComandaId}-%`), 'guest commissions cleanup');
  await deleteOrThrow(admin.from('comanda_items').delete().eq('comandaId', guestComandaId), 'guest comanda_items cleanup');
  await deleteOrThrow(admin.from('comandas').delete().eq('id', guestComandaId), 'guest comandas cleanup');
  await deleteOrThrow(admin.from('unit_members').delete().eq('id', guestUnitMemberId), 'guest unit member cleanup');
  await deleteOrThrow(admin.from('unit_members').delete().eq('id', inactiveGuestUnitMemberId), 'inactive guest unit member cleanup');
  await deleteOrThrow(admin.from('unit_members').delete().eq('userId', guestMemberId), 'guest unit member by user cleanup');
  await deleteOrThrow(admin.from('unit_members').delete().eq('userId', inactiveGuestMemberId), 'inactive guest unit member by user cleanup');
  await deleteOrThrow(admin.from('unit_members').delete().eq('userId', unitlessGuestMemberId), 'unitless guest unit member by user cleanup');
  await deleteOrThrow(admin.from('tattoo_project_payments').delete().eq('id', missingProjectPaymentId), 'missing project payment cleanup');
  await deleteOrThrow(admin.from('tattoo_project_payments').delete().eq('id', recalcFailurePaymentId), 'recalc failure payment cleanup');
  await deleteOrThrow(admin.from('tattoo_project_sessions').delete().eq('projectId', recalcFailureProjectId), 'recalc failure sessions cleanup');
  await deleteOrThrow(admin.from('tattoo_project_adjustments').delete().eq('projectId', recalcFailureProjectId), 'recalc failure adjustments cleanup');
  await deleteOrThrow(admin.from('tattoo_projects').delete().eq('id', recalcFailureProjectId), 'recalc failure project cleanup');
  await deleteOrThrow(admin.from('product_movements').delete().eq('productId', stockRollbackProductId), 'stock rollback product movements cleanup');
  await deleteOrThrow(admin.from('commissions').delete().eq('projectId', stockRollbackProjectId), 'stock rollback commissions cleanup');
  await deleteOrThrow(admin.from('tattoo_project_payments').delete().eq('projectId', stockRollbackProjectId), 'stock rollback payments cleanup');
  await deleteOrThrow(admin.from('comanda_items').delete().eq('comandaId', stockRollbackComandaId), 'stock rollback comanda_items cleanup');
  await deleteOrThrow(admin.from('comandas').delete().eq('id', stockRollbackComandaId), 'stock rollback comanda cleanup');
  await deleteOrThrow(admin.from('tattoo_project_sessions').delete().eq('projectId', stockRollbackProjectId), 'stock rollback sessions cleanup');
  await deleteOrThrow(admin.from('tattoo_projects').delete().eq('id', stockRollbackProjectId), 'stock rollback project cleanup');
  await deleteOrThrow(admin.from('products').delete().eq('id', stockRollbackProductId), 'stock rollback product cleanup');
  await deleteOrThrow(admin.from('commissions').delete().eq('projectId', commissionFailureProjectId), 'commission failure commissions cleanup');
  await deleteOrThrow(admin.from('tattoo_project_payments').delete().eq('projectId', commissionFailureProjectId), 'commission failure payments cleanup');
  await deleteOrThrow(admin.from('tattoo_projects').delete().eq('id', commissionFailureProjectId), 'commission failure project cleanup');
  await deleteOrThrow(admin.from('commissions').delete().eq('projectId', projectId), 'commissions cleanup');
  if (oldComandaIds.length) await deleteOrThrow(admin.from('commissions').delete().in('comandaId', oldComandaIds), 'comanda commissions cleanup');
  await deleteOrThrow(admin.from('tattoo_project_payments').delete().eq('projectId', projectId), 'tattoo_project_payments cleanup');
  if (oldComandaIds.length) await deleteOrThrow(admin.from('comanda_items').delete().in('comandaId', oldComandaIds), 'comanda_items cleanup');
  if (oldComandaIds.length) await deleteOrThrow(admin.from('comandas').delete().in('id', oldComandaIds), 'comandas cleanup');
  await deleteOrThrow(admin.from('tattoo_project_sessions').delete().eq('projectId', projectId), 'tattoo_project_sessions cleanup');
  await deleteOrThrow(admin.from('tattoo_projects').delete().eq('id', projectId), 'tattoo_projects cleanup');
  await deleteOrThrow(admin.from('calendar_events').delete().eq('id', eventId), 'calendar_events cleanup');
  await deleteOrThrow(admin.from('unit_members').delete().in('id', [artistUnitMemberId, secondArtistUnitMemberId, guestUnitMemberId, inactiveGuestUnitMemberId]), 'unit_members deterministic cleanup');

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
  await upsertOrThrow(admin, 'users', {
    id: artistUser.id,
    email: artistEmail,
    name: 'Artista Smoke Operacional',
    role: 'BARBER',
    status: 'Active',
    phone: '(11) 98888-0000',
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'users', {
    id: adminUser.id,
    email: adminEmail,
    name: 'Admin Smoke Operacional',
    role: 'ADMIN',
    status: 'Active',
    phone: '(11) 95555-0000',
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'users', {
    id: secondArtistUser.id,
    email: secondArtistEmail,
    name: 'Segundo Artista Smoke',
    role: 'BARBER',
    status: 'Active',
    phone: '(11) 97777-0000',
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'team_members', {
    id: artistUser.id,
    userId: artistUser.id,
    baseSalary: 0,
    commissionRate: 0.2,
    subscriptionCommission: 0.2,
    productCommission: 0.1,
    compensationProfile: 'commission',
    guestRentalPeriod: null,
    guestRentalAmount: 0,
    specialCommissionEligible: false,
    contractType: 'PJ',
    paymentPreference: 'Mensal',
    joinDate: now,
    totalSales: 0,
    totalCommissions: 0,
    createdAt: now,
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'team_members', {
    id: secondArtistUser.id,
    userId: secondArtistUser.id,
    baseSalary: 0,
    commissionRate: 0.2,
    subscriptionCommission: 0.2,
    productCommission: 0.1,
    compensationProfile: 'commission',
    guestRentalPeriod: null,
    guestRentalAmount: 0,
    specialCommissionEligible: false,
    contractType: 'PJ',
    paymentPreference: 'Mensal',
    joinDate: now,
    totalSales: 0,
    totalCommissions: 0,
    createdAt: now,
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'commission_rules', {
    id: projectRuleId,
    name: 'Smoke walk-in projeto',
    description: 'Regra determinística do smoke operacional para o modelo de estúdio.',
    sourceType: 'project_payment',
    calculationMode: 'individual',
    calculationModel: 'studio_share',
    valueMode: 'percent',
    ratePercent: 50,
    studioRatePercent: 50,
    bookingChannel: 'walk_in',
    periodScope: 'month',
    priority: -1000,
    ruleVersion: 1,
    unitId,
    eligibleMemberIds: [artistUser.id, secondArtistUser.id],
    active: true,
    metadata: { smoke: true },
    createdAt: now,
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'users', {
    id: guestMemberId,
    email: 'tattoo-operational-guest@artefact.local',
    name: 'Guest Smoke',
    role: 'BARBER',
    status: 'Active',
    phone: '(11) 97777-0000',
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'team_members', {
    id: guestMemberId,
    userId: guestMemberId,
    baseSalary: 0,
    commissionRate: 0,
    subscriptionCommission: 0,
    productCommission: 0,
    compensationProfile: 'guest_rental',
    guestRentalPeriod: 'weekly',
    guestRentalAmount: 250,
    contractType: 'PJ',
    paymentPreference: 'Semanal',
    joinDate: now,
    totalSales: 0,
    totalCommissions: 0,
    createdAt: now,
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'users', {
    id: inactiveGuestMemberId,
    email: 'tattoo-operational-inactive-guest@artefact.local',
    name: 'Guest Inativo Smoke',
    role: 'BARBER',
    status: 'Inactive',
    phone: '(11) 97777-0001',
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'team_members', {
    id: inactiveGuestMemberId,
    userId: inactiveGuestMemberId,
    baseSalary: 0,
    commissionRate: 0,
    subscriptionCommission: 0,
    productCommission: 0,
    compensationProfile: 'guest_rental',
    guestRentalPeriod: 'weekly',
    guestRentalAmount: 250,
    contractType: 'PJ',
    paymentPreference: 'Semanal',
    joinDate: now,
    totalSales: 0,
    totalCommissions: 0,
    createdAt: now,
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'users', {
    id: unitlessGuestMemberId,
    email: 'tattoo-operational-unitless-guest@artefact.local',
    name: 'Guest Sem Unidade Smoke',
    role: 'BARBER',
    status: 'Active',
    phone: '(11) 97777-0002',
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'team_members', {
    id: unitlessGuestMemberId,
    userId: unitlessGuestMemberId,
    baseSalary: 0,
    commissionRate: 0,
    subscriptionCommission: 0,
    productCommission: 0,
    compensationProfile: 'guest_rental',
    guestRentalPeriod: 'weekly',
    guestRentalAmount: 250,
    contractType: 'PJ',
    paymentPreference: 'Semanal',
    joinDate: now,
    totalSales: 0,
    totalCommissions: 0,
    createdAt: now,
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'unit_members', {
    id: guestUnitMemberId,
    unitId,
    userId: guestMemberId,
    role: 'member',
    isPrimary: true,
  }, 'unitId,userId');
  await upsertOrThrow(admin, 'unit_members', {
    id: inactiveGuestUnitMemberId,
    unitId,
    userId: inactiveGuestMemberId,
    role: 'member',
    isPrimary: true,
  }, 'unitId,userId');
  await upsertOrThrow(admin, 'unit_members', {
    id: artistUnitMemberId,
    unitId,
    userId: artistUser.id,
    role: 'member',
    isPrimary: true,
  }, 'unitId,userId');
  await upsertOrThrow(admin, 'unit_members', {
    id: secondArtistUnitMemberId,
    unitId,
    userId: secondArtistUser.id,
    role: 'member',
    isPrimary: false,
  }, 'unitId,userId');
  await upsertOrThrow(admin, 'clients', {
    id: clientId,
    name: 'Cliente Smoke Operacional',
    email: 'tattoo-operational-client@artefact.local',
    phone: '(11) 96666-0000',
    status: 'ACTIVE',
    monthlyValue: 0,
    setupValue: 0,
    totalValue: 0,
    monthsActive: 0,
    unitId,
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'services', {
    id: serviceId,
    name: 'Smoke Sessao Operacional',
    description: 'Servico usado pelo smoke operacional',
    price: 300,
    cost: 0,
    type: 'One-Time',
    active: true,
    duration: 120,
    category: 'tattoo',
    allowsOnlineBooking: true,
    bookingMode: 'direct',
    updatedAt: now,
  });
  await upsertOrThrow(admin, 'products', {
    id: stockRollbackProductId,
    name: 'Produto Smoke Rollback Estoque',
    description: 'Produto usado para validar reversao de estoque no fechamento de comanda.',
    category: 'tattoo',
    costPrice: 10,
    sellPrice: 50,
    stock: 10,
    minStock: 1,
    active: true,
    unitId,
    updatedAt: now,
  });
  ok('fixtures operacionais preparados');

  const { supabase } = await import('../lib/supabase.ts');
  const dataService = await import('../lib/dataService.ts');
  const { teamService } = await import('../services/teamService.ts');
  const signIn = await supabase.auth.signInWithPassword({ email: artistEmail, password: artistPassword });
  if (signIn.error) throw signIn.error;

  const { data: originalSettings } = await admin
    .from('app_settings')
    .select('*')
    .order('updatedAt', { ascending: false })
    .limit(1)
    .maybeSingle();
  const setTipPolicy = async (policy: string) => {
    const payload = {
      financial: { ...((originalSettings?.financial as Record<string, unknown>) || {}), tipCommissionPolicy: policy },
      updatedAt: new Date().toISOString(),
    };
    if (originalSettings?.id) {
      const { error } = await admin.from('app_settings').update(payload).eq('id', originalSettings.id);
      if (error) throw new Error(`app_settings tip policy: ${error.message}`);
    } else {
      const { error } = await admin.from('app_settings').upsert({ id: tipSettingsId, ...payload }, { onConflict: 'id' });
      if (error) throw new Error(`app_settings tip policy: ${error.message}`);
    }
  };
  const restoreTipPolicy = async () => {
    if (originalSettings?.id) {
      const { error } = await admin
        .from('app_settings')
        .update({ financial: originalSettings.financial || {}, updatedAt: originalSettings.updatedAt || new Date().toISOString() })
        .eq('id', originalSettings.id);
      if (error) throw new Error(`app_settings restore: ${error.message}`);
    } else {
      const { error } = await admin.from('app_settings').delete().eq('id', tipSettingsId);
      if (error) throw new Error(`app_settings restore: ${error.message}`);
    }
  };

  const projectSave = await dataService.saveTattooProject({
    id: projectId,
    clientId,
    clientName: 'Cliente Smoke Operacional',
    title: 'Smoke operacional projeto multi-sessao',
    status: 'approved',
    unitId,
    primaryProfessionalId: artistUser.id,
    primaryProfessionalName: 'Artista Smoke Operacional',
    approvedAmount: 900,
    signalAmount: 100,
    paidAmount: 0,
    balanceAmount: 900,
    plannedSessions: 2,
    completedSessions: 0,
    remainingSessions: 2,
    plannedHours: 4,
    completedHours: 0,
    remainingHours: 4,
    createdAt: now,
    updatedAt: now,
  } as any);
  if (!projectSave.success) throw new Error(projectSave.error || 'Projeto operacional nao foi salvo.');

  const adminSignInForTeamService = await supabase.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
  if (adminSignInForTeamService.error) throw adminSignInForTeamService.error;
  const inactiveGuestFromService = await teamService.getById(inactiveGuestMemberId);
  if (!inactiveGuestFromService || inactiveGuestFromService.status !== 'Inactive' || inactiveGuestFromService.role !== 'Technician') {
    throw new Error('teamService nao preservou status Inactive ou mapeamento BARBER para Technician.');
  }
  const restoreArtistSession = await supabase.auth.signInWithPassword({ email: artistEmail, password: artistPassword });
  if (restoreArtistSession.error) throw restoreArtistSession.error;
  ok('teamService preservou status inativo e mapeou BARBER para Technician');

  const missingProjectPayment = await dataService.saveTattooProjectPayment({
    id: missingProjectPaymentId,
    projectId: missingProjectId,
    amount: 75,
    method: 'pix',
    bookingChannel: 'walk_in',
    status: 'received',
    receivedAt: now,
    fiscalTrigger: 'manual',
    commissionStatus: 'pending',
    notes: 'Pagamento para validar rollback quando totais do projeto falham.',
    createdAt: now,
    updatedAt: now,
  } as any);
  if (missingProjectPayment.success) {
    throw new Error('Pagamento de projeto inexistente foi salvo com sucesso indevidamente.');
  }
  const { data: orphanPayment } = await admin
    .from('tattoo_project_payments')
    .select('id')
    .eq('id', missingProjectPaymentId)
    .maybeSingle();
  if (orphanPayment) {
    throw new Error('Falha de recalculo deixou pagamento orfao salvo.');
  }
  ok('falha de recalculo de totais nao deixou pagamento orfao');

  await upsertOrThrow(admin, 'tattoo_projects', {
    id: recalcFailureProjectId,
    clientId,
    clientName: 'Cliente Smoke Operacional',
    title: 'Projeto para falha controlada de recalc',
    status: 'approved',
    unitId,
    bookingChannel: 'walk_in',
    primaryProfessionalId: artistUser.id,
    primaryProfessionalName: 'Artista Smoke Operacional',
    approvedAmount: 100,
    signalAmount: 0,
    paidAmount: 0,
    balanceAmount: 100,
    plannedSessions: 1,
    completedSessions: 0,
    remainingSessions: 1,
    plannedHours: 1,
    completedHours: 0,
    remainingHours: 1,
    createdAt: now,
    updatedAt: now,
  });
  const originalFrom = (supabase as any).from.bind(supabase);
  let forceRecalcFailureOnce = true;
  (supabase as any).from = (table: string) => {
    if (forceRecalcFailureOnce && table === 'tattoo_projects') {
      forceRecalcFailureOnce = false;
      return {
        select: () => ({
          eq: () => ({
            single: async () => ({ data: null, error: { message: 'forced recalc failure after payment save' } }),
          }),
        }),
      };
    }
    return originalFrom(table);
  };
  let recalcFailurePayment;
  try {
    recalcFailurePayment = await dataService.saveTattooProjectPayment({
      id: recalcFailurePaymentId,
      projectId: recalcFailureProjectId,
      amount: 75,
      method: 'pix',
      bookingChannel: 'walk_in',
      status: 'received',
      receivedAt: now,
      fiscalTrigger: 'manual',
      commissionStatus: 'pending',
      notes: 'Pagamento para validar rollback apos falha real de recalc.',
      createdAt: now,
      updatedAt: now,
    } as any);
  } finally {
    (supabase as any).from = originalFrom;
  }
  if (recalcFailurePayment.success || !/forced recalc failure/i.test(recalcFailurePayment.error || '')) {
    throw new Error(`Falha de recalc apos salvar pagamento nao foi propagada: ${recalcFailurePayment.error || 'sem erro'}`);
  }
  const { data: recalcFailurePaymentRow } = await admin
    .from('tattoo_project_payments')
    .select('id')
    .eq('id', recalcFailurePaymentId)
    .maybeSingle();
  if (recalcFailurePaymentRow) {
    throw new Error('Falha de recalc apos salvar pagamento deixou pagamento salvo.');
  }
  let { data: recalcFailureProject } = await admin.from('tattoo_projects').select('*').eq('id', recalcFailureProjectId).single();
  if (Number(recalcFailureProject.paidAmount || 0) !== 0 || Number(recalcFailureProject.balanceAmount || 0) !== 100) {
    throw new Error('Falha de recalc apos salvar pagamento alterou totais do projeto.');
  }
  ok('falha real de recalc apos salvar pagamento restaurou pagamento e totais');

  let sessionProjectQueryCount = 0;
  (supabase as any).from = (table: string) => {
    if (table === 'tattoo_projects') {
      sessionProjectQueryCount += 1;
      if (sessionProjectQueryCount === 2) {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: null, error: { message: 'forced recalc failure after session save' } }),
            }),
          }),
        };
      }
    }
    return originalFrom(table);
  };
  let recalcFailureSession;
  try {
    recalcFailureSession = await dataService.saveTattooProjectSession({
      id: recalcFailureSessionId,
      projectId: recalcFailureProjectId,
      professionalId: artistUser.id,
      professionalName: 'Artista Smoke Operacional',
      title: 'Sessao que deve ser revertida',
      status: 'completed',
      scheduledDate: '2026-05-21',
      plannedMinutes: 60,
      actualMinutes: 60,
      quotaSessions: 1,
      quotaHours: 1,
      completedAt: now,
      createdAt: now,
      updatedAt: now,
    } as any);
  } finally {
    (supabase as any).from = originalFrom;
  }
  if (recalcFailureSession.success || !/forced recalc failure/i.test(recalcFailureSession.error || '')) {
    throw new Error(`Falha de recalc apos salvar sessao nao foi propagada: ${recalcFailureSession.error || 'sem erro'}`);
  }
  const { data: recalcFailureSessionRow } = await admin
    .from('tattoo_project_sessions')
    .select('id')
    .eq('id', recalcFailureSessionId)
    .maybeSingle();
  if (recalcFailureSessionRow) {
    throw new Error('Falha de recalc apos salvar sessao deixou sessao salva.');
  }
  ({ data: recalcFailureProject } = await admin.from('tattoo_projects').select('*').eq('id', recalcFailureProjectId).single());
  if (Number(recalcFailureProject.completedSessions || 0) !== 0 || Number(recalcFailureProject.remainingSessions || 0) !== 1) {
    throw new Error('Falha de recalc apos salvar sessao alterou totais do projeto.');
  }
  ok('falha real de recalc apos salvar sessao restaurou sessao e totais');

  await upsertOrThrow(admin, 'tattoo_project_sessions', {
    id: recalcFailureCompleteSessionId,
    projectId: recalcFailureProjectId,
    professionalId: artistUser.id,
    professionalName: 'Artista Smoke Operacional',
    title: 'Sessao existente que deve ser restaurada',
    status: 'scheduled',
    scheduledDate: '2026-05-21',
    plannedMinutes: 60,
    actualMinutes: 0,
    quotaSessions: 1,
    quotaHours: 1,
    createdAt: now,
    updatedAt: now,
  });
  let completeProjectQueryCount = 0;
  (supabase as any).from = (table: string) => {
    if (table === 'tattoo_projects') {
      completeProjectQueryCount += 1;
      if (completeProjectQueryCount === 2) {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: null, error: { message: 'forced recalc failure after session completion' } }),
            }),
          }),
        };
      }
    }
    return originalFrom(table);
  };
  let recalcFailureCompleteSession;
  try {
    recalcFailureCompleteSession = await dataService.completeTattooProjectSession(recalcFailureCompleteSessionId, 60, { triggerFiscal: false } as any);
  } finally {
    (supabase as any).from = originalFrom;
  }
  if (recalcFailureCompleteSession.success || !/forced recalc failure/i.test(recalcFailureCompleteSession.error || '')) {
    throw new Error(`Falha de recalc apos concluir sessao nao foi propagada: ${recalcFailureCompleteSession.error || 'sem erro'}`);
  }
  const { data: restoredCompleteSession } = await admin
    .from('tattoo_project_sessions')
    .select('*')
    .eq('id', recalcFailureCompleteSessionId)
    .single();
  if (restoredCompleteSession.status !== 'scheduled' || Number(restoredCompleteSession.actualMinutes || 0) !== 0 || restoredCompleteSession.completedAt) {
    throw new Error('Falha de recalc apos concluir sessao nao restaurou snapshot anterior.');
  }
  ({ data: recalcFailureProject } = await admin.from('tattoo_projects').select('*').eq('id', recalcFailureProjectId).single());
  if (Number(recalcFailureProject.completedSessions || 0) !== 0 || Number(recalcFailureProject.remainingSessions || 0) !== 1) {
    throw new Error('Falha de recalc apos concluir sessao alterou totais do projeto.');
  }
  ok('falha real de recalc apos concluir sessao restaurou sessao e totais');

  let adjustmentProjectQueryCount = 0;
  (supabase as any).from = (table: string) => {
    if (table === 'tattoo_projects') {
      adjustmentProjectQueryCount += 1;
      if (adjustmentProjectQueryCount === 3) {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: null, error: { message: 'forced recalc failure after adjustment save' } }),
            }),
          }),
        };
      }
    }
    return originalFrom(table);
  };
  let recalcFailureAdjustment;
  try {
    recalcFailureAdjustment = await dataService.saveTattooProjectAdjustment({
      id: recalcFailureAdjustmentId,
      projectId: recalcFailureProjectId,
      type: 'sessions',
      deltaSessions: 1,
      deltaHours: 1,
      deltaAmount: 100,
      reason: 'Aditivo que deve ser revertido',
      createdBy: artistUser.id,
      createdAt: now,
    } as any);
  } finally {
    (supabase as any).from = originalFrom;
  }
  if (recalcFailureAdjustment.success || !/forced recalc failure/i.test(recalcFailureAdjustment.error || '')) {
    throw new Error(`Falha de recalc apos salvar aditivo nao foi propagada: ${recalcFailureAdjustment.error || 'sem erro'}`);
  }
  const { data: recalcFailureAdjustmentRow } = await admin
    .from('tattoo_project_adjustments')
    .select('id')
    .eq('id', recalcFailureAdjustmentId)
    .maybeSingle();
  if (recalcFailureAdjustmentRow) {
    throw new Error('Falha de recalc apos salvar aditivo deixou aditivo salvo.');
  }
  ({ data: recalcFailureProject } = await admin.from('tattoo_projects').select('*').eq('id', recalcFailureProjectId).single());
  if (Number(recalcFailureProject.plannedSessions || 0) !== 1 || Number(recalcFailureProject.plannedHours || 0) !== 1 || Number(recalcFailureProject.approvedAmount || 0) !== 100) {
    throw new Error('Falha de recalc apos salvar aditivo alterou escopo do projeto.');
  }
  ok('falha real de recalc apos salvar aditivo restaurou aditivo e escopo');

  const adjustmentCreate = await dataService.saveTattooProjectAdjustment({
    id: recalcFailureAdjustmentId,
    projectId: recalcFailureProjectId,
    type: 'sessions',
    deltaSessions: 1,
    deltaHours: 1,
    deltaAmount: 100,
    reason: 'Aditivo inicial para validar update liquido',
    createdBy: artistUser.id,
    createdAt: now,
  } as any);
  if (!adjustmentCreate.success) throw new Error(adjustmentCreate.error || 'Aditivo inicial nao foi salvo.');
  let { data: adjustmentProject } = await admin.from('tattoo_projects').select('*').eq('id', recalcFailureProjectId).single();
  if (Number(adjustmentProject.plannedSessions || 0) !== 2 || Number(adjustmentProject.plannedHours || 0) !== 2 || Number(adjustmentProject.approvedAmount || 0) !== 200) {
    throw new Error('Aditivo inicial nao aplicou escopo esperado.');
  }
  const adjustmentUpdate = await dataService.saveTattooProjectAdjustment({
    id: recalcFailureAdjustmentId,
    projectId: recalcFailureProjectId,
    type: 'sessions',
    deltaSessions: 2,
    deltaHours: 2,
    deltaAmount: 150,
    reason: 'Aditivo atualizado para validar delta liquido',
    createdBy: artistUser.id,
    createdAt: now,
  } as any);
  if (!adjustmentUpdate.success) throw new Error(adjustmentUpdate.error || 'Update de aditivo nao foi salvo.');
  ({ data: adjustmentProject } = await admin.from('tattoo_projects').select('*').eq('id', recalcFailureProjectId).single());
  if (Number(adjustmentProject.plannedSessions || 0) !== 3 || Number(adjustmentProject.plannedHours || 0) !== 3 || Number(adjustmentProject.approvedAmount || 0) !== 250) {
    throw new Error('Update de aditivo aplicou valor cheio em vez de delta liquido.');
  }
  let adjustmentUpdateFailureProjectQueryCount = 0;
  (supabase as any).from = (table: string) => {
    if (table === 'tattoo_projects') {
      adjustmentUpdateFailureProjectQueryCount += 1;
      if (adjustmentUpdateFailureProjectQueryCount === 3) {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: null, error: { message: 'forced recalc failure after adjustment update' } }),
            }),
          }),
        };
      }
    }
    return originalFrom(table);
  };
  let adjustmentUpdateFailure;
  try {
    adjustmentUpdateFailure = await dataService.saveTattooProjectAdjustment({
      id: recalcFailureAdjustmentId,
      projectId: recalcFailureProjectId,
      type: 'sessions',
      deltaSessions: 3,
      deltaHours: 3,
      deltaAmount: 200,
      reason: 'Aditivo que deve falhar apos update',
      createdBy: artistUser.id,
      createdAt: now,
    } as any);
  } finally {
    (supabase as any).from = originalFrom;
  }
  if (adjustmentUpdateFailure.success || !/forced recalc failure/i.test(adjustmentUpdateFailure.error || '')) {
    throw new Error(`Falha de recalc apos update de aditivo nao foi propagada: ${adjustmentUpdateFailure.error || 'sem erro'}`);
  }
  const { data: restoredAdjustment } = await admin
    .from('tattoo_project_adjustments')
    .select('*')
    .eq('id', recalcFailureAdjustmentId)
    .single();
  if (Number(restoredAdjustment.deltaSessions || 0) !== 2 || Number(restoredAdjustment.deltaHours || 0) !== 2 || Number(restoredAdjustment.deltaAmount || 0) !== 150) {
    throw new Error('Falha de recalc apos update de aditivo nao restaurou o aditivo anterior.');
  }
  ({ data: adjustmentProject } = await admin.from('tattoo_projects').select('*').eq('id', recalcFailureProjectId).single());
  if (Number(adjustmentProject.plannedSessions || 0) !== 3 || Number(adjustmentProject.plannedHours || 0) !== 3 || Number(adjustmentProject.approvedAmount || 0) !== 250) {
    throw new Error('Falha de recalc apos update de aditivo nao restaurou o escopo anterior.');
  }
  ok('update de aditivo aplicou delta liquido e rollback preservou snapshot');

  await upsertOrThrow(admin, 'tattoo_projects', {
    id: stockRollbackProjectId,
    clientId,
    clientName: 'Cliente Smoke Operacional',
    title: 'Projeto para rollback de estoque',
    status: 'approved',
    unitId,
    bookingChannel: 'walk_in',
    primaryProfessionalId: artistUser.id,
    primaryProfessionalName: 'Artista Smoke Operacional',
    approvedAmount: 300,
    signalAmount: 0,
    paidAmount: 0,
    balanceAmount: 300,
    plannedSessions: 1,
    completedSessions: 0,
    remainingSessions: 1,
    plannedHours: 1,
    completedHours: 0,
    remainingHours: 1,
    createdAt: now,
    updatedAt: now,
  });
  const stockComandaSave = await dataService.saveComanda({
    id: stockRollbackComandaId,
    clientId,
    clientName: 'Cliente Smoke Operacional',
    technicianId: artistUser.id,
    technicianName: 'Artista Smoke Operacional',
    status: 'open',
    totalAmount: 350,
    discountAmount: 0,
    finalAmount: 350,
    openedAt: now,
    projectId: stockRollbackProjectId,
    projectSessionId: stockRollbackSessionId,
    bookingChannel: 'walk_in',
    origin: 'manual',
    openedBy: artistUser.id,
    unitId,
  } as any);
  if (!stockComandaSave.success) throw new Error(stockComandaSave.error || 'Comanda de rollback de estoque nao foi salva.');
  const stockServiceItemSave = await dataService.saveComandaItem({
    id: stockRollbackServiceItemId,
    comandaId: stockRollbackComandaId,
    type: 'service',
    itemId: serviceId,
    name: 'Smoke Sessao Operacional',
    quantity: 1,
    unitPrice: 300,
    totalPrice: 300,
    projectId: stockRollbackProjectId,
    projectSessionId: stockRollbackSessionId,
    projectQuotaHours: 1,
    technicianId: artistUser.id,
    technicianName: 'Artista Smoke Operacional',
  } as any);
  if (!stockServiceItemSave.success) throw new Error(stockServiceItemSave.error || 'Servico da comanda de rollback nao foi salvo.');
  const stockProductItemSave = await dataService.saveComandaItem({
    id: stockRollbackProductItemId,
    comandaId: stockRollbackComandaId,
    type: 'product',
    itemId: stockRollbackProductId,
    name: 'Produto Smoke Rollback Estoque',
    quantity: 1,
    unitPrice: 50,
    totalPrice: 50,
    technicianId: artistUser.id,
    technicianName: 'Artista Smoke Operacional',
  } as any);
  if (!stockProductItemSave.success) throw new Error(stockProductItemSave.error || 'Produto da comanda de rollback nao foi salvo.');
  const stockRollbackClose = await dataService.closeComanda(stockRollbackComandaId, 'pix', 0, artistUser.id, 0);
  if (stockRollbackClose.success) {
    throw new Error(`Fechamento com sessao inexistente deveria falhar apos estoque: ${stockRollbackClose.error || 'sem erro'}`);
  }
  const { data: stockProductAfterRollback } = await admin.from('products').select('stock').eq('id', stockRollbackProductId).single();
  if (Number(stockProductAfterRollback.stock || 0) !== 10) {
    throw new Error('Rollback de fechamento nao restaurou estoque do produto.');
  }
  const { data: activeStockMovements } = await admin
    .from('product_movements')
    .select('id')
    .eq('productId', stockRollbackProductId)
    .eq('type', 'venda')
    .is('reversedAt', null);
  if ((activeStockMovements || []).length > 0) {
    throw new Error('Rollback de fechamento deixou movimento de venda ativo no estoque.');
  }
  const { data: stockRollbackComanda } = await admin.from('comandas').select('*').eq('id', stockRollbackComandaId).single();
  if (stockRollbackComanda.status !== 'open' || stockRollbackComanda.closedAt) {
    throw new Error('Rollback de fechamento nao restaurou comanda aberta.');
  }
  const { data: stockRollbackPayments } = await admin.from('tattoo_project_payments').select('id').eq('projectId', stockRollbackProjectId);
  if ((stockRollbackPayments || []).length > 0) {
    throw new Error('Rollback de fechamento deixou pagamento de projeto salvo.');
  }
  ok('falha apos baixa de estoque restaurou estoque, comanda e pagamento de projeto');

  let { data: project } = await admin.from('tattoo_projects').select('*').eq('id', projectId).single();
  if (Number(project.paidAmount) !== 100 || Number(project.balanceAmount) !== 800) {
    throw new Error(`Sinal nao reduziu saldo corretamente: paid=${project.paidAmount} balance=${project.balanceAmount}`);
  }
  ok('sinal reduziu saldo do projeto');
  const { data: signalPayment } = await admin.from('tattoo_project_payments').select('*').eq('id', `signal-${projectId}`).maybeSingle();
  if (!signalPayment || signalPayment.status !== 'received' || Number(signalPayment.amount) !== 100) {
    throw new Error('Sinal nao criou pagamento recebido deterministico no projeto.');
  }
  const { data: signalCommission } = await admin.from('commissions').select('*').eq('projectPaymentId', signalPayment.id).maybeSingle();
  if (!signalCommission || Number(signalCommission.amount) !== 50 || signalCommission.sourceType !== 'project_payment') {
    throw new Error('Sinal recebido nao gerou comissao de projeto pelo canal walk-in.');
  }
  ok('sinal criou pagamento deterministico e comissao walk-in');

  const sessionOneSave = await dataService.saveTattooProjectSession({
    id: sessionOneId,
    projectId,
    professionalId: artistUser.id,
    professionalName: 'Artista Smoke Operacional',
    title: 'Sessao 1',
    status: 'scheduled',
    scheduledDate: '2026-05-21',
    startTime: '10:00',
    endTime: '12:00',
    plannedMinutes: 120,
    actualMinutes: 0,
    quotaSessions: 1,
    quotaHours: 2,
    createdAt: now,
    updatedAt: now,
  } as any);
  if (!sessionOneSave.success) throw new Error(sessionOneSave.error || 'Sessao 1 nao foi salva.');

  const completeOne = await dataService.completeTattooProjectSession(sessionOneId, 120);
  if (!completeOne.success) throw new Error(completeOne.error || 'Sessao 1 nao foi concluida.');
  ({ data: project } = await admin.from('tattoo_projects').select('*').eq('id', projectId).single());
  if (Number(project.completedSessions) !== 1 || Number(project.remainingSessions) !== 1 || Number(project.completedHours) !== 2 || Number(project.remainingHours) !== 2) {
    throw new Error('Conclusao de sessao nao consumiu cota de sessoes/horas corretamente.');
  }
  ok('sessao concluida consumiu sessoes e horas do projeto');

  const paymentSave = await dataService.saveTattooProjectPayment({
    id: paymentId,
    projectId,
    amount: 300,
    method: 'pix',
    status: 'received',
    receivedAt: now,
    fiscalTrigger: 'manual',
    commissionStatus: 'pending',
    notes: 'Pagamento recebido pelo smoke operacional.',
    createdAt: now,
    updatedAt: now,
  } as any);
  if (!paymentSave.success) throw new Error(paymentSave.error || 'Pagamento de projeto nao foi salvo.');
  ({ data: project } = await admin.from('tattoo_projects').select('*').eq('id', projectId).single());
  if (Number(project.paidAmount) !== 400 || Number(project.balanceAmount) !== 500) {
    throw new Error(`Pagamento nao reduziu saldo corretamente: paid=${project.paidAmount} balance=${project.balanceAmount}`);
  }
  const { data: paymentCommission } = await admin.from('commissions').select('*').eq('projectPaymentId', paymentId).maybeSingle();
  if (!paymentCommission || Number(paymentCommission.amount) !== 150 || paymentCommission.sourceType !== 'project_payment') {
    throw new Error('Pagamento recebido nao gerou comissao walk-in de projeto.');
  }
  if (paymentCommission.employeeId !== artistUser.id) {
    throw new Error('Pagamento manual de projeto sem sessao nao usou o profissional principal.');
  }
  ok('pagamento recebido reduziu saldo e gerou comissao walk-in');

  await upsertOrThrow(admin, 'tattoo_projects', {
    id: commissionFailureProjectId,
    clientId,
    clientName: 'Cliente Smoke Operacional',
    title: 'Projeto para falha controlada de comissao',
    status: 'approved',
    unitId,
    bookingChannel: 'walk_in',
    primaryProfessionalId: secondArtistUser.id,
    primaryProfessionalName: 'Segundo Artista Smoke',
    approvedAmount: 100,
    signalAmount: 0,
    paidAmount: 0,
    balanceAmount: 100,
    plannedSessions: 1,
    completedSessions: 0,
    remainingSessions: 1,
    plannedHours: 1,
    completedHours: 0,
    remainingHours: 1,
    createdAt: now,
    updatedAt: now,
  });
  const deniedCommissionPayment = await dataService.saveTattooProjectPayment({
    id: commissionFailurePaymentId,
    projectId: commissionFailureProjectId,
    amount: 100,
    method: 'pix',
    bookingChannel: 'walk_in',
    status: 'received',
    receivedAt: now,
    fiscalTrigger: 'manual',
    commissionStatus: 'pending',
    notes: 'Pagamento criado para validar falha explicita de comissao por RLS.',
    createdAt: now,
    updatedAt: now,
  } as any);
  if (deniedCommissionPayment.success || !/Falha ao salvar comissao/i.test(deniedCommissionPayment.error || '')) {
    throw new Error(`Falha de comissao nao foi propagada: ${deniedCommissionPayment.error || 'sem erro'}`);
  }
  const { data: failedCommissionRows } = await admin.from('commissions').select('id').eq('projectPaymentId', commissionFailurePaymentId);
  if ((failedCommissionRows || []).length > 0) {
    throw new Error('Falha controlada de comissao deixou lancamento parcial no ledger.');
  }
  const { data: failedPaymentRow } = await admin.from('tattoo_project_payments').select('*').eq('id', commissionFailurePaymentId).maybeSingle();
  if (failedPaymentRow) {
    throw new Error('Falha controlada de comissao deixou pagamento novo salvo.');
  }
  let { data: failureProject } = await admin.from('tattoo_projects').select('*').eq('id', commissionFailureProjectId).single();
  if (Number(failureProject.paidAmount || 0) !== 0 || Number(failureProject.balanceAmount || 0) !== 100) {
    throw new Error('Falha em pagamento novo alterou totais do projeto.');
  }
  ok('falha de geracao de comissao em pagamento novo restaurou ledger e totais');

  await upsertOrThrow(admin, 'tattoo_project_payments', {
    id: commissionFailureExistingPaymentId,
    projectId: commissionFailureProjectId,
    amount: 40,
    tipAmount: 0,
    commissionBaseAmount: 40,
    tipCommissionPolicy: 'exclude',
    method: 'pix',
    bookingChannel: 'walk_in',
    status: 'pending',
    fiscalTrigger: 'manual',
    commissionStatus: 'pending',
    notes: 'Pagamento pendente para validar rollback de update.',
    createdAt: now,
    updatedAt: now,
  });
  await dataService.recalculateTattooProjectTotals(commissionFailureProjectId);
  const deniedExistingPayment = await dataService.saveTattooProjectPayment({
    id: commissionFailureExistingPaymentId,
    projectId: commissionFailureProjectId,
    amount: 90,
    method: 'pix',
    bookingChannel: 'walk_in',
    status: 'received',
    receivedAt: now,
    fiscalTrigger: 'manual',
    commissionStatus: 'pending',
    notes: 'Update recebido para validar rollback de falha de comissao.',
    createdAt: now,
    updatedAt: now,
  } as any);
  if (deniedExistingPayment.success || !/Falha ao salvar comissao/i.test(deniedExistingPayment.error || '')) {
    throw new Error(`Falha de comissao em pagamento existente nao foi propagada: ${deniedExistingPayment.error || 'sem erro'}`);
  }
  const { data: restoredExistingPayment } = await admin.from('tattoo_project_payments').select('*').eq('id', commissionFailureExistingPaymentId).single();
  if (restoredExistingPayment.status !== 'pending' || Number(restoredExistingPayment.amount || 0) !== 40 || restoredExistingPayment.receivedAt) {
    throw new Error('Falha em pagamento existente nao restaurou snapshot anterior.');
  }
  ({ data: failureProject } = await admin.from('tattoo_projects').select('*').eq('id', commissionFailureProjectId).single());
  if (Number(failureProject.paidAmount || 0) !== 0 || Number(failureProject.balanceAmount || 0) !== 100) {
    throw new Error('Falha em pagamento existente alterou totais do projeto.');
  }
  ok('falha de geracao de comissao em pagamento existente restaurou pagamento e totais');

  const paidPreserveSave = await dataService.saveTattooProjectPayment({
    id: paidPreservePaymentId,
    projectId,
    amount: 100,
    method: 'pix',
    status: 'received',
    receivedAt: now,
    fiscalTrigger: 'manual',
    commissionStatus: 'pending',
    notes: 'Pagamento de preservacao de comissao paga.',
    createdAt: now,
    updatedAt: now,
  } as any);
  if (!paidPreserveSave.success) throw new Error(paidPreserveSave.error || 'Pagamento de preservacao nao foi salvo.');
  const { data: paidPreserveCommission } = await admin.from('commissions').select('*').eq('projectPaymentId', paidPreservePaymentId).maybeSingle();
  if (!paidPreserveCommission || Number(paidPreserveCommission.amount) !== 50) {
    throw new Error('Pagamento de preservacao nao gerou comissao inicial.');
  }
  await upsertOrThrow(admin, 'commissions', {
    ...paidPreserveCommission,
    status: 'paid',
    paidAt: now,
    updatedAt: now,
  });
  const paidPreserveReprocess = await dataService.saveTattooProjectPayment({
    id: paidPreservePaymentId,
    projectId,
    amount: 200,
    method: 'pix',
    status: 'received',
    receivedAt: now,
    fiscalTrigger: 'manual',
    commissionStatus: 'pending',
    notes: 'Pagamento de preservacao reprocessado.',
    createdAt: now,
    updatedAt: now,
  } as any);
  if (!paidPreserveReprocess.success) throw new Error(paidPreserveReprocess.error || 'Reprocessamento de pagamento pago falhou.');
  const { data: preservedPaidCommission } = await admin.from('commissions').select('*').eq('projectPaymentId', paidPreservePaymentId).maybeSingle();
  if (!preservedPaidCommission || preservedPaidCommission.status !== 'paid' || Number(preservedPaidCommission.amount) !== 50) {
    throw new Error('Comissao paga foi alterada por reprocessamento.');
  }
  const paidPreserveTipReprocess = await dataService.saveTattooProjectPayment({
    id: paidPreservePaymentId,
    projectId,
    amount: 200,
    tipAmount: 25,
    tipCommissionPolicy: 'artist_full',
    method: 'pix',
    status: 'received',
    receivedAt: now,
    fiscalTrigger: 'manual',
    commissionStatus: 'pending',
    notes: 'Pagamento pago reprocessado com politica de gorjeta.',
    createdAt: now,
    updatedAt: now,
  } as any);
  if (!paidPreserveTipReprocess.success) throw new Error(paidPreserveTipReprocess.error || 'Reprocessamento com gorjeta de pagamento pago falhou.');
  const { data: paidPaymentRowsAfterTip } = await admin.from('commissions').select('*').eq('projectPaymentId', paidPreservePaymentId);
  if ((paidPaymentRowsAfterTip || []).length !== 1 || paidPaymentRowsAfterTip?.[0]?.status !== 'paid' || Number(paidPaymentRowsAfterTip?.[0]?.amount || 0) !== 50) {
    throw new Error('Reprocessamento com gorjeta criou ou alterou linhas em pagamento ja pago.');
  }
  ok('comissao paga preservada em reprocessamento e bloqueia gorjeta nova');

  const sessionTwoSave = await dataService.saveTattooProjectSession({
    id: sessionTwoId,
    projectId,
    professionalId: secondArtistUser.id,
    professionalName: 'Segundo Artista Smoke',
    title: 'Sessao 2',
    status: 'scheduled',
    scheduledDate: '2026-06-18',
    startTime: '14:00',
    endTime: '16:00',
    plannedMinutes: 120,
    actualMinutes: 0,
    quotaSessions: 1,
    quotaHours: 2,
    createdAt: now,
    updatedAt: now,
  } as any);
  if (!sessionTwoSave.success) throw new Error(sessionTwoSave.error || 'Sessao 2 nao foi salva.');

  await upsertOrThrow(admin, 'calendar_events', {
    id: eventId,
    title: 'Smoke Sessao Operacional',
    type: 'MEETING',
    status: 'scheduled',
    clientName: 'Cliente Smoke Operacional',
    clientId,
    barberId: secondArtistUser.id,
    barberName: 'Segundo Artista Smoke',
    serviceId,
    serviceName: 'Smoke Sessao Operacional',
    serviceIds: [serviceId],
    date: '2026-06-18T12:00:00.000Z',
    startTime: '14:00',
    endTime: '16:00',
    duration: 120,
    finalPrice: 300,
    source: 'smoke',
    unitId,
    projectId,
    projectSessionId: sessionTwoId,
    createdAt: now,
    updatedAt: now,
  });

  const comandaCreate = await dataService.createComandaFromAppointment(
    {
      id: eventId,
      type: 'appointment',
      status: 'scheduled',
      client: 'Cliente Smoke Operacional',
      clientId,
      technicianId: secondArtistUser.id,
      technicianName: 'Segundo Artista Smoke',
      serviceId,
      serviceIds: [serviceId],
      year: 2026,
      month: 4,
      date: 28,
      startTime: '14:00',
      endTime: '16:00',
      duration: 120,
      unitId,
      projectId,
      projectSessionId: sessionTwoId,
    } as any,
    [{ id: serviceId, name: 'Smoke Sessao Operacional', price: 300, duration: 120, active: true } as any],
    [{ id: clientId, name: 'Cliente Smoke Operacional', unitId } as any],
    artistUser.id,
  );
  if (!comandaCreate.success || !comandaCreate.comanda?.id) throw new Error(comandaCreate.error || 'Comanda de projeto nao foi criada.');

  const adminCloseSignIn = await supabase.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
  if (adminCloseSignIn.error) throw adminCloseSignIn.error;
  const projectProductItemSave = await dataService.saveComandaItem({
    id: projectSuccessProductItemId,
    comandaId: comandaCreate.comanda.id,
    type: 'product',
    itemId: stockRollbackProductId,
    name: 'Produto Smoke Rollback Estoque',
    quantity: 1,
    unitPrice: 50,
    totalPrice: 50,
    technicianId: secondArtistUser.id,
    technicianName: 'Segundo Artista Smoke',
  } as any);
  if (!projectProductItemSave.success) throw new Error(projectProductItemSave.error || 'Produto da comanda de projeto nao foi salvo.');
  const close = await dataService.closeComanda(comandaCreate.comanda.id, 'pix', 0, artistUser.id, 0);
  if (!close.success) throw new Error(close.error || 'Comanda de projeto nao foi fechada.');
  ({ data: project } = await admin.from('tattoo_projects').select('*').eq('id', projectId).single());
  if (Number(project.completedSessions) !== 2 || Number(project.remainingSessions) !== 0 || project.status !== 'completed') {
    throw new Error('Fechamento da comanda de projeto nao concluiu sessao/cota/projeto corretamente.');
  }
  const { data: comandaPayment } = await admin
    .from('tattoo_project_payments')
    .select('*')
    .eq('projectId', projectId)
    .eq('comandaId', comandaCreate.comanda.id)
    .maybeSingle();
  if (!comandaPayment || comandaPayment.status !== 'received' || Number(comandaPayment.amount) !== 300) {
    throw new Error('Comanda de projeto nao registrou pagamento recebido apenas do servico no projeto.');
  }
  const { data: comandaCommission } = await admin.from('commissions').select('*').eq('projectPaymentId', comandaPayment.id).maybeSingle();
  if (!comandaCommission || Number(comandaCommission.amount) !== 150 || comandaCommission.sourceType !== 'project_payment') {
    throw new Error('Pagamento da comanda de projeto nao gerou comissao walk-in.');
  }
  if (comandaCommission.employeeId !== secondArtistUser.id) {
    throw new Error('Pagamento de comanda vinculada a sessao nao usou o profissional da sessao.');
  }
  const reprocess = await dataService.syncAllClosedComandaCommissions(50);
  if (!reprocess.success) throw new Error(reprocess.error || 'Reprocessamento de comissoes falhou.');
  const { data: projectPaymentCommissions } = await admin.from('commissions').select('*').eq('projectPaymentId', comandaPayment.id);
  if ((projectPaymentCommissions || []).length !== 1) {
    throw new Error(`Reprocessamento duplicou comissao de pagamento de projeto: ${(projectPaymentCommissions || []).length}`);
  }
  const { data: staleComandaCommissions } = await admin.from('commissions').select('id').like('id', `comm-${comandaCreate.comanda.id}-%`);
  if ((staleComandaCommissions || []).length > 0) {
    throw new Error('Reprocessamento manteve comissao de item para comanda de projeto.');
  }
  ok('comanda de projeto registrou pagamento e reprocessou sem duplicar comissao');

  const rentalSync = await dataService.syncGuestRentalTransactionsForRange('2026-05-01', '2026-05-31');
  if (!rentalSync.success) throw new Error(rentalSync.error || 'Sync de aluguel guest falhou.');
  if (!rentalSync.skipped || !(rentalSync.warnings || []).some((message: string) => /sem unidade confirmada/i.test(message))) {
    throw new Error('Sync de aluguel guest nao sinalizou guest ativo sem unidade.');
  }
  const { data: guestTransactions } = await admin
    .from('transactions')
    .select('*')
    .like('id', `space-rental-${guestMemberId}-%`)
    .order('date', { ascending: true });
  if ((guestTransactions || []).length < 4 || Number(guestTransactions?.[0]?.amount || 0) !== 250 || guestTransactions?.[0]?.status !== 'PENDING') {
    throw new Error('Guest semanal nao gerou transacoes pendentes de aluguel.');
  }
  const { data: inactiveGuestTransactions } = await admin
    .from('transactions')
    .select('id')
    .like('id', `space-rental-${inactiveGuestMemberId}-%`);
  if ((inactiveGuestTransactions || []).length > 0) {
    throw new Error('Guest inativo gerou transacoes pendentes de aluguel.');
  }
  const { data: unitlessGuestTransactions } = await admin
    .from('transactions')
    .select('id')
    .like('id', `space-rental-${unitlessGuestMemberId}-%`);
  if ((unitlessGuestTransactions || []).length > 0) {
    throw new Error('Guest ativo sem unidade gerou transacoes pendentes de aluguel.');
  }
  ok('guest semanal ativo gerou aluguel; guest inativo/sem unidade nao gerou transacoes');

  (supabase as any).from = (table: string) => {
    if (table === 'unit_members') {
      return {
        select: () => ({
          in: async () => ({ data: null, error: { message: 'forced unit member lookup failure' } }),
        }),
      };
    }
    return originalFrom(table);
  };
  let rentalFailClosed;
  try {
    rentalFailClosed = await dataService.syncGuestRentalTransactionsForRange('2026-07-01', '2026-07-31');
  } finally {
    (supabase as any).from = originalFrom;
  }
  if (rentalFailClosed.success || !/forced unit member lookup failure/i.test(rentalFailClosed.error || '')) {
    throw new Error(`Falha fail-closed de aluguel guest nao foi propagada: ${rentalFailClosed.error || 'sem erro'}`);
  }
  const { data: julyGuestTransactions } = await admin
    .from('transactions')
    .select('id')
    .like('id', `space-rental-${guestMemberId}-2026-07%`);
  if ((julyGuestTransactions || []).length > 0) {
    throw new Error('Falha fail-closed de aluguel guest gerou transacao indevida.');
  }
  ok('falha em unit_members bloqueou aluguel guest sem gerar transacao');

  const guestComandaSave = await dataService.saveComanda({
    id: guestComandaId,
    clientId,
    clientName: 'Cliente Smoke Operacional',
    technicianId: guestMemberId,
    technicianName: 'Guest Smoke',
    status: 'open',
    totalAmount: 1000,
    discountAmount: 0,
    finalAmount: 1000,
    openedAt: now,
    bookingChannel: 'walk_in',
    origin: 'manual',
    openedBy: artistUser.id,
    unitId,
  } as any);
  if (!guestComandaSave.success) throw new Error(guestComandaSave.error || 'Comanda guest nao foi salva.');
  const guestItemSave = await dataService.saveComandaItem({
    id: guestComandaItemId,
    comandaId: guestComandaId,
    type: 'service',
    itemId: serviceId,
    name: 'Smoke Sessao Operacional',
    quantity: 1,
    unitPrice: 1000,
    totalPrice: 1000,
    technicianId: guestMemberId,
    technicianName: 'Guest Smoke',
  } as any);
  if (!guestItemSave.success) throw new Error(guestItemSave.error || 'Item guest nao foi salvo.');
  const guestClose = await dataService.closeComanda(guestComandaId, 'pix', 0, artistUser.id, 0);
  if (!guestClose.success) throw new Error(guestClose.error || 'Comanda guest nao foi fechada.');
  const { data: guestCommissions } = await admin.from('commissions').select('id').like('id', `comm-${guestComandaId}-%`);
  if ((guestCommissions || []).length > 0) {
    throw new Error('Atendimento de guest gerou comissao indevida.');
  }
  ok('atendimento guest nao gerou comissao por trabalho');

  try {
    for (const scenario of tipScenarios) {
      await setTipPolicy(scenario.policy);
      const comandaSave = await dataService.saveComanda({
        id: scenario.comandaId,
        clientId,
        clientName: 'Cliente Smoke Operacional',
        technicianId: artistUser.id,
        technicianName: 'Artista Smoke Operacional',
        status: 'open',
        totalAmount: 1000,
        discountAmount: 0,
        finalAmount: 1000,
        openedAt: now,
        bookingChannel: 'walk_in',
        origin: 'manual',
        openedBy: artistUser.id,
        unitId,
      } as any);
      if (!comandaSave.success) throw new Error(comandaSave.error || `Comanda de gorjeta ${scenario.policy} nao foi salva.`);

      const itemSave = await dataService.saveComandaItem({
        id: scenario.itemId,
        comandaId: scenario.comandaId,
        type: 'service',
        itemId: serviceId,
        name: 'Smoke Sessao Operacional',
        quantity: 1,
        unitPrice: 1000,
        totalPrice: 1000,
        technicianId: artistUser.id,
        technicianName: 'Artista Smoke Operacional',
      } as any);
      if (!itemSave.success) throw new Error(itemSave.error || `Item de gorjeta ${scenario.policy} nao foi salvo.`);

      const closeTip = await dataService.closeComanda(scenario.comandaId, 'pix', 0, artistUser.id, 100);
      if (!closeTip.success) throw new Error(closeTip.error || `Comanda de gorjeta ${scenario.policy} nao foi fechada.`);

      const { data: tipRows } = await admin.from('commissions').select('*').eq('comandaId', scenario.comandaId);
      const rows = tipRows || [];
      const totalCommission = rows.reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0);
      const serviceRow = rows.find((row: any) => row.sourceType === 'single_service');
      const tipRowsCount = rows.filter((row: any) => row.metadata?.tipCommission === true).length;
      if (Number(totalCommission) !== scenario.expectedTotal || Number(serviceRow?.baseAmount || 0) !== scenario.expectedBase || tipRowsCount !== scenario.expectedTipRows) {
        throw new Error(`Politica de gorjeta ${scenario.policy} divergente: total=${totalCommission}, base=${serviceRow?.baseAmount}, tipRows=${tipRowsCount}`);
      }
    }
  } finally {
    await restoreTipPolicy();
  }
  ok('politicas de gorjeta exclude/include_in_base/artist_full validadas');

  const { data: settingsRows } = await admin
    .from('app_settings')
    .select('key,value')
    .in('key', ['barber_app.agenda.allow_create_appointment', 'barber_app.permissions.show_financial_values']);
  const settings = Object.fromEntries((settingsRows || []).map((row: any) => [row.key, row.value]));
  if (settings['barber_app.agenda.allow_create_appointment'] === 'false') {
    throw new Error('Criacao de agendamento pelo profissional esta desativada nas configuracoes.');
  }
  if (settings['barber_app.permissions.show_financial_values'] === 'true') {
    console.warn('WARN valores financeiros amplos estao ativos por configuracao salva; o default de codigo permanece restrito.');
  }
  ok('configuracao do profissional permite agendamento e protege financeiro amplo');

  console.log('Tattoo operational smoke OK.');
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
