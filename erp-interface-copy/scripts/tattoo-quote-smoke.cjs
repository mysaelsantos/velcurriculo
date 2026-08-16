#!/usr/bin/env node
/* eslint-disable no-console */

const { randomUUID } = require('node:crypto');
const path = require('node:path');
const dotenv = require('dotenv');
const { createClient } = require('@supabase/supabase-js');

dotenv.config({ path: path.join(process.cwd(), '.env.local') });
dotenv.config();

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith('--')) continue;
    const key = item.slice(2);
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) args[key] = true;
    else {
      args[key] = next;
      index += 1;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const env = process.env;

const supabaseUrl = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
const anonKey = env.VITE_SUPABASE_ANON_KEY;
const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
const clientEmail = env.TATTOO_SMOKE_CLIENT_EMAIL || 'tattoo-smoke-client@artefact.local';
const clientPassword = env.TATTOO_SMOKE_CLIENT_PASSWORD || 'TattooSmoke123!';
const artistEmail = env.TATTOO_SMOKE_ARTIST_EMAIL || 'tattoo-smoke-artist@artefact.local';
const artistPassword = env.TATTOO_SMOKE_ARTIST_PASSWORD || 'TattooSmoke123!';
const outsiderEmail = env.TATTOO_SMOKE_OUTSIDER_EMAIL || 'tattoo-smoke-outsider@artefact.local';
const outsiderPassword = env.TATTOO_SMOKE_OUTSIDER_PASSWORD || 'TattooSmoke123!';
const appUrl = args.url || env.TATTOO_SMOKE_URL || '';

function requireEnv(value, label) {
  if (!value) throw new Error(`${label} ausente.`);
}

function ok(message) {
  console.log(`OK ${message}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(error) {
  const text = `${error?.message || ''} ${error?.cause?.code || ''} ${error?.code || ''}`;
  return /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|network/i.test(text);
}

async function withRetry(label, operation, attempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt >= attempts || !isTransientError(error)) break;
      console.log(`RETRY ${label} (${attempt}/${attempts})`);
      await sleep(500 * attempt);
    }
  }
  throw lastError;
}

async function ensureAuthUser(admin, email, password, metadata) {
  const created = await withRetry(`create auth user ${email}`, () => admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: metadata,
  }));

  if (!created.error) return created.data.user;
  if (!/already|registered|exists/i.test(created.error.message || '')) throw created.error;

  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await withRetry(`list auth users page ${page}`, () => admin.auth.admin.listUsers({ page, perPage: 1000 }));
    if (error) throw error;
    const found = (data.users || []).find((user) => String(user.email || '').toLowerCase() === email.toLowerCase());
    if (found) {
      await withRetry(`update auth user ${email}`, () => admin.auth.admin.updateUserById(found.id, {
        password,
        email_confirm: true,
        user_metadata: { ...(found.user_metadata || {}), ...metadata },
      }));
      return found;
    }
    if ((data.users || []).length < 1000) break;
  }

  throw new Error(`Usuario auth nao encontrado apos conflito: ${email}`);
}

async function signIn(email, password) {
  const client = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

async function upsertOrThrow(client, table, payload, onConflict = 'id') {
  const { error } = await client.from(table).upsert(payload, { onConflict });
  if (error) throw new Error(`${table}: ${error.message}`);
}

async function deleteOrThrow(query, label) {
  const { error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
}

async function deleteRescheduleNotifications(admin, requestIds, label) {
  if (!requestIds.length) return;
  await deleteOrThrow(
    admin
      .from('client_notifications')
      .delete()
      .eq('sourceTable', 'calendar_reschedule_requests')
      .in('sourceId', requestIds),
    label,
  );
}

async function prepareIdempotentFixtures(admin, clientId) {
  await deleteOrThrow(
    admin
      .from('client_notifications')
      .delete()
      .eq('recipientId', clientId)
      .eq('sourceTable', 'calendar_reschedule_requests'),
    'client_notifications reschedule cleanup',
  );

  const { data: projects, error: projectsError } = await admin
    .from('tattoo_projects')
    .select('id')
    .eq('clientId', clientId);
  if (projectsError) throw new Error(`tattoo_projects cleanup lookup: ${projectsError.message}`);

  const projectIds = (projects || []).map((project) => project.id);
  if (projectIds.length) {
    const { data: payments, error: paymentsError } = await admin
      .from('tattoo_project_payments')
      .select('id')
      .in('projectId', projectIds);
    if (paymentsError) throw new Error(`tattoo_project_payments cleanup lookup: ${paymentsError.message}`);

    const paymentIds = (payments || []).map((payment) => payment.id);
    const { data: projectReschedules, error: projectReschedulesError } = await admin
      .from('calendar_reschedule_requests')
      .select('id')
      .in('projectId', projectIds);
    if (projectReschedulesError) throw new Error(`calendar_reschedule_requests project cleanup lookup: ${projectReschedulesError.message}`);

    await deleteRescheduleNotifications(
      admin,
      (projectReschedules || []).map((request) => request.id),
      'client_notifications project reschedule cleanup',
    );

    await deleteOrThrow(admin.from('commissions').delete().in('projectId', projectIds), 'commissions project cleanup');
    if (paymentIds.length) {
      await deleteOrThrow(admin.from('commissions').delete().in('projectPaymentId', paymentIds), 'commissions payment cleanup');
    }
    await deleteOrThrow(admin.from('tattoo_project_payments').delete().in('projectId', projectIds), 'tattoo_project_payments cleanup');
    await deleteOrThrow(admin.from('tattoo_project_adjustments').delete().in('projectId', projectIds), 'tattoo_project_adjustments cleanup');
    await deleteOrThrow(admin.from('calendar_reschedule_requests').delete().in('projectId', projectIds), 'calendar_reschedule_requests project cleanup');
    await deleteOrThrow(admin.from('tattoo_project_sessions').delete().in('projectId', projectIds), 'tattoo_project_sessions cleanup');
    await deleteOrThrow(admin.from('calendar_events').delete().in('projectId', projectIds), 'calendar_events project cleanup');
    await deleteOrThrow(admin.from('tattoo_projects').delete().in('id', projectIds), 'tattoo_projects cleanup');
  }

  const { data: clientReschedules, error: clientReschedulesError } = await admin
    .from('calendar_reschedule_requests')
    .select('id')
    .eq('clientId', clientId);
  if (clientReschedulesError) throw new Error(`calendar_reschedule_requests client cleanup lookup: ${clientReschedulesError.message}`);

  await deleteRescheduleNotifications(
    admin,
    (clientReschedules || []).map((request) => request.id),
    'client_notifications client reschedule cleanup',
  );

  await deleteOrThrow(admin.from('calendar_reschedule_requests').delete().eq('clientId', clientId), 'calendar_reschedule_requests client cleanup');
  await deleteOrThrow(admin.from('calendar_events').delete().eq('clientId', clientId), 'calendar_events client cleanup');
  await deleteOrThrow(admin.from('tattoo_quote_requests').delete().eq('clientId', clientId), 'tattoo_quote_requests cleanup');
}

async function runBrowserSmoke(url) {
  if (!url) {
    console.log('SKIP browser smoke: informe --url para carregar a interface.');
    return;
  }
  const { chromium } = await import('@playwright/test');
  const errors = [];
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error' && !/favicon|manifest|AbortError|Failed to load resource.*status of 401/i.test(text)) errors.push(text);
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2500);
  await browser.close();
  if (errors.length) throw new Error(`Browser encontrou erro bloqueante:\n${errors.join('\n')}`);
  ok('browser carregou sem erro bloqueante');
}

async function main() {
  requireEnv(supabaseUrl, 'VITE_SUPABASE_URL');
  requireEnv(anonKey, 'VITE_SUPABASE_ANON_KEY');
  requireEnv(serviceRoleKey, 'SUPABASE_SERVICE_ROLE_KEY');

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const clientUser = await ensureAuthUser(admin, clientEmail, clientPassword, { name: 'Cliente Smoke Tattoo' });
  const artistUser = await ensureAuthUser(admin, artistEmail, artistPassword, { name: 'Artista Smoke Tattoo' });
  await ensureAuthUser(admin, outsiderEmail, outsiderPassword, { name: 'Pessoa Smoke Sem Acesso' });

  const unitId = '11111111-1111-4111-8111-111111111111';
  const serviceAId = 'tattoo-smoke-consulta';
  const serviceBId = 'tattoo-smoke-flash';
  const clientId = 'tattoo-smoke-client';
  const now = new Date().toISOString();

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
    name: 'Artista Smoke Tattoo',
    role: 'BARBER',
    phone: '(11) 98888-0000',
    updatedAt: now,
  });

  await upsertOrThrow(admin, 'unit_members', {
    id: '11111111-2222-4222-8222-111111111111',
    unitId,
    userId: artistUser.id,
    role: 'member',
    isPrimary: true,
  }, 'unitId,userId');

  await upsertOrThrow(admin, 'clients', {
    id: clientId,
    name: 'Cliente Smoke Tattoo',
    email: clientEmail,
    phone: '(11) 97777-0000',
    status: 'ACTIVE',
    monthlyValue: 0,
    setupValue: 0,
    totalValue: 0,
    monthsActive: 0,
    unitId,
    authUserId: clientUser.id,
    updatedAt: now,
  });

  await upsertOrThrow(admin, 'services', {
    id: serviceAId,
    name: 'Smoke Consulta Tattoo',
    description: 'Servico smoke de orcamento',
    price: 100,
    cost: 0,
    type: 'One-Time',
    active: true,
    duration: 30,
    category: 'tattoo',
    priceVaries: true,
    allowsOnlineBooking: true,
    bookingMode: 'quote',
    quoteSettings: {
      requireBodyPlacement: true,
      requireSizeCm: true,
      requireDescription: true,
      requireColorMode: true,
      requireReferenceImages: true,
      allowNotes: true,
    },
    updatedAt: now,
  });

  await upsertOrThrow(admin, 'services', {
    id: serviceBId,
    name: 'Smoke Flash Tattoo',
    description: 'Segundo servico smoke de orcamento',
    price: 180,
    cost: 0,
    type: 'One-Time',
    active: true,
    duration: 45,
    category: 'tattoo',
    priceVaries: true,
    allowsOnlineBooking: true,
    bookingMode: 'quote',
    quoteSettings: {
      requireBodyPlacement: true,
      requireSizeCm: true,
      requireDescription: true,
      requireColorMode: true,
      requireReferenceImages: true,
      allowNotes: true,
    },
    updatedAt: now,
  });

  await prepareIdempotentFixtures(admin, clientId);
  ok('fixtures idempotentes preparados');

  const client = await signIn(clientEmail, clientPassword);
  const artist = await signIn(artistEmail, artistPassword);
  const outsider = await signIn(outsiderEmail, outsiderPassword);

  const quoteId = randomUUID();
  const preferredDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const referencePath = `${clientId}/${quoteId}/${randomUUID()}.png`;
  const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64');
  const upload = await client.storage.from('quote-reference-assets').upload(referencePath, png1x1, {
    contentType: 'image/png',
    upsert: true,
  });
  if (upload.error) throw upload.error;
  const publicUrl = client.storage.from('quote-reference-assets').getPublicUrl(referencePath).data.publicUrl;
  const publicFetch = await fetch(publicUrl);
  if (publicFetch.ok) throw new Error('URL publica direta abriu imagem privada.');
  const clientSigned = await client.storage.from('quote-reference-assets').createSignedUrl(referencePath, 60);
  if (clientSigned.error || !clientSigned.data?.signedUrl) throw new Error('Cliente dono nao gerou signed URL da referencia.');

  const serviceDetails = [
    { serviceId: serviceAId, serviceName: 'Smoke Consulta Tattoo', adminPrice: 100, adminDuration: 30, bookingMode: 'quote', priceVaries: true },
    { serviceId: serviceBId, serviceName: 'Smoke Flash Tattoo', adminPrice: 180, adminDuration: 45, bookingMode: 'quote', priceVaries: true },
  ];

  const insertQuote = await client.from('tattoo_quote_requests').insert({
    id: quoteId,
    status: 'pending',
    clientId,
    clientName: 'Cliente Smoke Tattoo',
    clientPhone: '(11) 97777-0000',
    unitId,
    unitName: 'Artefact Smoke Unit',
    barberId: artistUser.id,
    barberName: 'Artista Smoke Tattoo',
    serviceId: serviceAId,
    serviceName: 'Smoke Consulta Tattoo + Smoke Flash Tattoo',
    serviceIds: [serviceAId, serviceBId],
    serviceDetails,
    bodyPlacement: 'Antebraco',
    sizeCm: 12,
    colorMode: 'black_gray',
    description: 'Smoke test de orcamento multi-servico',
    notes: 'Criado pelo smoke automatizado',
    referenceImagePaths: [referencePath],
    referenceImageUrls: [],
    preferredDate,
    preferredTime: '10:00',
    requestedDuration: 75,
    createdAt: now,
    updatedAt: now,
  });
  if (insertQuote.error) throw insertQuote.error;
  ok('orcamento criado pelo cliente');

  const quotedServiceDetails = [
    { ...serviceDetails[0], quotedPrice: 120, quotedDuration: 35, artistNote: 'Consulta e desenho inicial' },
    { ...serviceDetails[1], quotedPrice: 220, quotedDuration: 55, artistNote: 'Execucao flash' },
  ];
  const quoteNow = new Date().toISOString();
  const quoteUpdate = await artist
    .from('tattoo_quote_requests')
    .update({
      status: 'quoted',
      quotedPrice: 340,
      quotedDuration: 90,
      quotedServiceDetails,
      artistMessage: 'Proposta smoke pronta.',
      quotedAt: quoteNow,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      updatedAt: quoteNow,
    })
    .eq('id', quoteId)
    .select('*')
    .single();
  if (quoteUpdate.error) throw quoteUpdate.error;
  ok('orcamento respondido pelo artista');

  const artistSigned = await artist.storage.from('quote-reference-assets').createSignedUrl(referencePath, 60);
  if (artistSigned.error || !artistSigned.data?.signedUrl) throw new Error('Artista vinculado nao gerou signed URL da referencia.');
  const outsiderSigned = await outsider.storage.from('quote-reference-assets').createSignedUrl(referencePath, 60);
  if (!outsiderSigned.error && outsiderSigned.data?.signedUrl) throw new Error('Usuario nao relacionado conseguiu gerar signed URL.');
  ok('storage privado validado');

  const outsiderAccept = await outsider.rpc('accept_tattoo_quote_and_create_booking', { p_quote_id: quoteId });
  if (!outsiderAccept.error && outsiderAccept.data?.success) throw new Error('Usuario nao relacionado aceitou orcamento de outro cliente.');
  ok('ownership do aceite validado');

  const accept = await client.rpc('accept_tattoo_quote_and_create_booking', { p_quote_id: quoteId });
  if (accept.error || !accept.data?.success) throw new Error(accept.error?.message || accept.data?.message || 'Aceite falhou');
  ok('orcamento aceito e evento criado');

  const duplicateAccept = await client.rpc('accept_tattoo_quote_and_create_booking', { p_quote_id: quoteId });
  if (!duplicateAccept.error && duplicateAccept.data?.success) throw new Error('Segundo aceite criou duplicidade.');
  ok('duplo aceite bloqueado');

  const { data: finalQuote, error: finalQuoteError } = await admin
    .from('tattoo_quote_requests')
    .select('*')
    .eq('id', quoteId)
    .single();
  if (finalQuoteError) throw finalQuoteError;
  if (finalQuote.status !== 'accepted' || !finalQuote.calendarEventId) {
    throw new Error('Orcamento nao ficou accepted com calendarEventId.');
  }

  const { data: event, error: eventError } = await admin
    .from('calendar_events')
    .select('*')
    .eq('id', finalQuote.calendarEventId)
    .single();
  if (eventError) throw eventError;
  const eventServiceIds = Array.isArray(event.serviceIds) ? event.serviceIds : JSON.parse(event.serviceIds || '[]');
  const eventServiceSlots = Array.isArray(event.serviceSlots) ? event.serviceSlots : JSON.parse(event.serviceSlots || '[]');
  if (eventServiceIds.length !== 2 || eventServiceSlots.length !== 2) {
    throw new Error('Evento aceito nao preservou serviceIds/serviceSlots multi-servico.');
  }
  if (Number(event.finalPrice) !== 340 || Number(eventServiceSlots[0].quotedPrice) !== 120 || Number(eventServiceSlots[1].quotedPrice) !== 220) {
    throw new Error('Evento aceito nao preservou valores da proposta nos serviceSlots/finalPrice.');
  }
  ok('evento multi-servico validado');

  const { data: project, error: projectError } = await admin
    .from('tattoo_projects')
    .select('*')
    .eq('quoteId', quoteId)
    .single();
  if (projectError) throw projectError;
  if (project.status !== 'approved' || Number(project.approvedAmount) !== 340 || Number(project.plannedSessions) !== 1) {
    throw new Error('Projeto criado pelo aceite nao preservou status, valor aprovado ou cota de sessoes.');
  }

  const { data: projectSession, error: projectSessionError } = await admin
    .from('tattoo_project_sessions')
    .select('*')
    .eq('projectId', project.id)
    .eq('calendarEventId', finalQuote.calendarEventId)
    .single();
  if (projectSessionError) throw projectSessionError;
  if (projectSession.status !== 'scheduled' || Number(projectSession.quotaSessions) !== 1 || Number(projectSession.plannedMinutes) !== 90) {
    throw new Error('Sessao inicial do projeto nao preservou agenda, status ou cota esperada.');
  }

  const linkedEvent = await admin
    .from('calendar_events')
    .select('projectId, projectSessionId')
    .eq('id', finalQuote.calendarEventId)
    .single();
  if (linkedEvent.error) throw linkedEvent.error;
  if (linkedEvent.data.projectId !== project.id || linkedEvent.data.projectSessionId !== projectSession.id) {
    throw new Error('Evento aceito nao ficou vinculado ao projeto e sessao inicial.');
  }
  ok('projeto e sessao inicial criados pelo aceite');

  const rescheduleRequestId = randomUUID();
  const requestedDate = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const requestedStartTime = '14:00';
  const requestedEndTime = '15:30';
  const rescheduleInsert = await client.from('calendar_reschedule_requests').insert({
    id: rescheduleRequestId,
    eventId: finalQuote.calendarEventId,
    groupId: event.groupId || null,
    clientId,
    clientName: 'Cliente Smoke Tattoo',
    professionalId: artistUser.id,
    professionalName: 'Artista Smoke Tattoo',
    projectId: project.id,
    projectSessionId: projectSession.id,
    currentDate: event.date,
    currentStartTime: event.startTime,
    currentEndTime: event.endTime,
    requestedDate,
    requestedStartTime,
    requestedEndTime,
    requestedServiceSlots: [],
    reason: 'Smoke de remarcacao pelo cliente',
    status: 'pending',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  if (rescheduleInsert.error) throw rescheduleInsert.error;
  ok('cliente solicitou remarcacao');

  const approveReschedule = await artist.rpc('reschedule_calendar_booking_atomic', {
    p_event_id: finalQuote.calendarEventId,
    p_date_key: requestedDate,
    p_start_time: requestedStartTime,
    p_group_id: event.groupId || null,
    p_service_slots: null,
  });
  if (approveReschedule.error || approveReschedule.data?.success === false) {
    throw new Error(approveReschedule.error?.message || approveReschedule.data?.message || 'Aprovacao de remarcacao falhou');
  }

  const reviewedAt = new Date().toISOString();
  const rescheduleReview = await artist
    .from('calendar_reschedule_requests')
    .update({
      status: 'approved',
      reviewedBy: artistUser.id,
      reviewedByName: 'Artista Smoke Tattoo',
      reviewedAt,
      updatedAt: reviewedAt,
    })
    .eq('id', rescheduleRequestId)
    .select('*')
    .single();
  if (rescheduleReview.error) throw rescheduleReview.error;

  const rescheduleNotification = await artist.from('client_notifications').insert({
    recipientId: clientId,
    type: 'reschedule_approved',
    title: 'Remarcação aprovada',
    body: `Sua sessão foi remarcada para ${requestedDate} às ${requestedStartTime}.`,
    read: false,
    targetUrl: '/#/site?view=historico',
    sourceTable: 'calendar_reschedule_requests',
    sourceId: rescheduleRequestId,
    createdAt: reviewedAt,
  });
  if (rescheduleNotification.error) throw rescheduleNotification.error;

  const movedEvent = await admin
    .from('calendar_events')
    .select('date, startTime, endTime, projectId, projectSessionId')
    .eq('id', finalQuote.calendarEventId)
    .single();
  if (movedEvent.error) throw movedEvent.error;
  const movedDate = String(movedEvent.data.date || '').slice(0, 10);
  if (movedDate !== requestedDate || movedEvent.data.startTime !== requestedStartTime) {
    throw new Error('Evento nao foi movido para a data/hora solicitada na remarcacao.');
  }
  if (movedEvent.data.projectId !== project.id || movedEvent.data.projectSessionId !== projectSession.id) {
    throw new Error('Remarcacao perdeu vinculo com projeto/sessao.');
  }
  const movedSession = await admin
    .from('tattoo_project_sessions')
    .select('scheduledDate, startTime, endTime, calendarEventId')
    .eq('id', projectSession.id)
    .single();
  if (movedSession.error) throw movedSession.error;
  const movedSessionDate = String(movedSession.data.scheduledDate || '').slice(0, 10);
  if (
    movedSessionDate !== requestedDate ||
    movedSession.data.startTime !== requestedStartTime ||
    movedSession.data.endTime !== requestedEndTime ||
    movedSession.data.calendarEventId !== finalQuote.calendarEventId
  ) {
    throw new Error('Remarcacao moveu a agenda, mas nao sincronizou a sessao do projeto.');
  }
  const notificationCheck = await admin
    .from('client_notifications')
    .select('id')
    .eq('sourceTable', 'calendar_reschedule_requests')
    .eq('sourceId', rescheduleRequestId)
    .maybeSingle();
  if (notificationCheck.error || !notificationCheck.data) {
    throw new Error(notificationCheck.error?.message || 'Notificacao de remarcacao nao foi registrada.');
  }
  ok('equipe aprovou remarcacao, agenda moveu e cliente foi notificado');

  const outsideScheduleQuoteId = randomUUID();
  const outsideInsert = await client.from('tattoo_quote_requests').insert({
    id: outsideScheduleQuoteId,
    status: 'quoted',
    clientId,
    clientName: 'Cliente Smoke Tattoo',
    clientPhone: '(11) 97777-0000',
    unitId,
    unitName: 'Artefact Smoke Unit',
    barberId: artistUser.id,
    barberName: 'Artista Smoke Tattoo',
    serviceId: serviceAId,
    serviceName: 'Smoke Consulta Tattoo',
    serviceIds: [serviceAId],
    serviceDetails: [serviceDetails[0]],
    quotedServiceDetails: [{ ...serviceDetails[0], quotedPrice: 180, quotedDuration: 90 }],
    bodyPlacement: 'Antebraco',
    sizeCm: 12,
    colorMode: 'black_gray',
    description: 'Smoke test proposta fora do expediente',
    referenceImagePaths: [],
    referenceImageUrls: [],
    preferredDate,
    preferredTime: '18:00',
    quotedDate: preferredDate,
    quotedTime: '18:30',
    requestedDuration: 30,
    quotedPrice: 180,
    quotedDuration: 90,
    quotedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    createdAt: now,
    updatedAt: now,
  });
  if (outsideInsert.error) throw outsideInsert.error;
  const outsideAccept = await client.rpc('accept_tattoo_quote_and_create_booking', { p_quote_id: outsideScheduleQuoteId });
  if (outsideAccept.error || !outsideAccept.data?.success) {
    throw new Error(outsideAccept.error?.message || outsideAccept.data?.message || 'Aceite fora do expediente confirmado pelo artista falhou');
  }
  const outsideEventId = outsideAccept.data.event?.id;
  const outsideEvent = await admin.from('calendar_events').select('startTime, endTime, duration').eq('id', outsideEventId).single();
  if (outsideEvent.error) throw outsideEvent.error;
  if (outsideEvent.data.startTime !== '18:30' || Number(outsideEvent.data.duration) !== 90) {
    throw new Error('Evento fora do expediente nao respeitou quotedDate/quotedTime/duration.');
  }
  ok('aceite de proposta confirmada pelo artista fora do expediente validado');

  const occupiedQuoteId = randomUUID();
  const occupiedInsert = await client.from('tattoo_quote_requests').insert({
    id: occupiedQuoteId,
    status: 'quoted',
    clientId,
    clientName: 'Cliente Smoke Tattoo',
    clientPhone: '(11) 97777-0000',
    unitId,
    unitName: 'Artefact Smoke Unit',
    barberId: artistUser.id,
    barberName: 'Artista Smoke Tattoo',
    serviceId: serviceAId,
    serviceName: 'Smoke Consulta Tattoo',
    serviceIds: [serviceAId],
    serviceDetails: [serviceDetails[0]],
    quotedServiceDetails: [{ ...serviceDetails[0], quotedPrice: 120, quotedDuration: 35 }],
    bodyPlacement: 'Antebraco',
    sizeCm: 12,
    colorMode: 'black_gray',
    description: 'Smoke test horario ocupado',
    referenceImagePaths: [],
    referenceImageUrls: [],
    preferredDate: requestedDate,
    preferredTime: requestedStartTime,
    requestedDuration: 35,
    quotedPrice: 120,
    quotedDate: requestedDate,
    quotedTime: requestedStartTime,
    quotedDuration: 35,
    quotedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    createdAt: now,
    updatedAt: now,
  });
  if (occupiedInsert.error) throw occupiedInsert.error;
  const occupiedAccept = await client.rpc('accept_tattoo_quote_and_create_booking', { p_quote_id: occupiedQuoteId });
  if (!occupiedAccept.error && occupiedAccept.data?.success) throw new Error('Aceite em horario ocupado criou evento.');
  const occupiedCheck = await admin.from('tattoo_quote_requests').select('status, calendarEventId').eq('id', occupiedQuoteId).single();
  if (occupiedCheck.error) throw occupiedCheck.error;
  if (occupiedCheck.data.status !== 'quoted' || occupiedCheck.data.calendarEventId) {
    throw new Error('Orcamento em horario ocupado mudou de estado indevidamente.');
  }
  ok('horario ocupado bloqueado sem criar evento');

  await runBrowserSmoke(appUrl);
  console.log('Tattoo quote smoke OK.');
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
