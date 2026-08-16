import { createHash, randomBytes, randomUUID } from 'node:crypto';

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SESSION_DAYS = Number(process.env.PUBLIC_GUEST_SESSION_DAYS || 30);

function send(res, status, payload) {
  return res.status(status).json(payload);
}

function nowIso() {
  return new Date().toISOString();
}

function cleanText(value, max = 180) {
  return String(value || '').trim().slice(0, max);
}

function onlyDigits(value, max = 20) {
  return String(value || '').replace(/\D/g, '').slice(0, max);
}

function tokenHash(token) {
  return createHash('sha256').update(String(token || '')).digest('hex');
}

function createToken() {
  return randomBytes(32).toString('base64url');
}

function expiresAt() {
  return new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

function encodePath(path) {
  return String(path || '').split('/').map(encodeURIComponent).join('/');
}

async function supabaseRest(path, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) throw new Error('Supabase admin credentials missing');
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path.replace(/^\/+/, '')}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: options.prefer || 'return=representation',
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok && response.status !== 404 && response.status !== 406) {
    const message = typeof data === 'string' ? data : data?.message || `Supabase ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.payload = data;
    throw error;
  }
  return data;
}

async function supabaseStorage(path, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) throw new Error('Supabase admin credentials missing');
  const response = await fetch(`${SUPABASE_URL}/storage/v1/${path.replace(/^\/+/, '')}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const message = typeof data === 'string' ? data : data?.message || `Supabase storage ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.payload = data;
    throw error;
  }
  return data;
}

async function createSignedUrl(path, expiresIn = 3600) {
  if (!path) return null;
  const data = await supabaseStorage(`object/sign/quote-reference-assets/${encodePath(path)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn }),
  });
  const signed = data?.signedURL || data?.signedUrl || '';
  if (!signed) return null;
  if (/^https?:\/\//i.test(signed)) return signed;
  return `${SUPABASE_URL}/storage/v1${signed.startsWith('/') ? signed : `/${signed}`}`;
}

async function getClientByPhone(phone) {
  const rows = await supabaseRest(`clients?phone=eq.${encodeURIComponent(phone)}&select=*&limit=1`);
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function createGuestClient({ name, phone }) {
  const now = nowIso();
  const row = {
    id: randomUUID(),
    name,
    company: '',
    email: `guest.${phone}@artefact.local`,
    phone,
    status: 'ACTIVE',
    monthlyValue: 0,
    setupValue: 0,
    totalValue: 0,
    monthsActive: 0,
    isGuest: true,
    guestLastSeenAt: now,
    updatedAt: now,
  };
  const inserted = await supabaseRest('clients', {
    method: 'POST',
    body: JSON.stringify(row),
  });
  return Array.isArray(inserted) ? inserted[0] || row : row;
}

async function touchGuestClient(client, name) {
  const now = nowIso();
  const patch = {
    guestLastSeenAt: now,
    updatedAt: now,
  };
  if (!client.authUserId) patch.isGuest = true;
  if (name && (!client.name || String(client.name).toLowerCase().includes('visitante'))) patch.name = name;
  const updated = await supabaseRest(`clients?id=eq.${encodeURIComponent(client.id)}&select=*`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return Array.isArray(updated) ? updated[0] || { ...client, ...patch } : { ...client, ...patch };
}

async function createGuestSession({ clientId, phone, userAgent }) {
  const token = createToken();
  const session = {
    id: randomUUID(),
    clientId,
    phone,
    tokenHash: tokenHash(token),
    expiresAt: expiresAt(),
    lastUsedAt: nowIso(),
    userAgent: cleanText(userAgent, 500) || null,
  };
  const rows = await supabaseRest('public_guest_sessions', {
    method: 'POST',
    body: JSON.stringify(session),
  });
  return { token, session: Array.isArray(rows) ? rows[0] || session : session };
}

async function verifyGuestToken(rawToken) {
  const hash = tokenHash(rawToken);
  if (!rawToken || hash.length !== 64) {
    const error = new Error('Sessao visitante invalida.');
    error.status = 401;
    throw error;
  }
  const sessions = await supabaseRest(
    `public_guest_sessions?tokenHash=eq.${encodeURIComponent(hash)}&expiresAt=gt.${encodeURIComponent(nowIso())}&select=*&limit=1`
  );
  const session = Array.isArray(sessions) ? sessions[0] : null;
  if (!session) {
    const error = new Error('Sessao visitante expirada.');
    error.status = 401;
    throw error;
  }
  await supabaseRest(`public_guest_sessions?id=eq.${encodeURIComponent(session.id)}`, {
    method: 'PATCH',
    prefer: 'return=minimal',
    body: JSON.stringify({ lastUsedAt: nowIso(), updatedAt: nowIso() }),
  });
  const clients = await supabaseRest(`clients?id=eq.${encodeURIComponent(session.clientId)}&select=*&limit=1`);
  const client = Array.isArray(clients) ? clients[0] : null;
  if (!client) {
    const error = new Error('Visitante nao encontrado.');
    error.status = 404;
    throw error;
  }
  return { session, client, hash };
}

function normalizeArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeQuotePayload(input, client) {
  const now = nowIso();
  const serviceIds = normalizeArray(input.serviceIds).map(String).filter(Boolean);
  const serviceDetails = normalizeArray(input.serviceDetails);
  return {
    id: cleanText(input.id, 80) || randomUUID(),
    status: 'pending',
    clientId: client.id,
    clientName: cleanText(client.name || input.clientName || 'Visitante', 120),
    clientPhone: cleanText(client.phone || input.clientPhone || '', 32) || null,
    unitId: cleanText(input.unitId, 80) || null,
    unitName: cleanText(input.unitName, 160) || null,
    barberId: cleanText(input.barberId, 80) || null,
    barberName: cleanText(input.barberName, 160) || null,
    serviceId: cleanText(input.serviceId || serviceIds[0], 80) || null,
    serviceName: cleanText(input.serviceName, 220) || null,
    serviceIds,
    serviceDetails,
    bodyPlacement: cleanText(input.bodyPlacement, 220) || null,
    sizeCm: input.sizeCm !== undefined && input.sizeCm !== null && input.sizeCm !== '' ? Number(String(input.sizeCm).replace(',', '.')) || null : null,
    colorMode: ['black_gray', 'color', 'not_sure'].includes(input.colorMode) ? input.colorMode : null,
    description: cleanText(input.description, 2500) || null,
    notes: cleanText(input.notes, 1500) || null,
    referenceImagePaths: normalizeArray(input.referenceImagePaths).map(String).filter(Boolean),
    referenceImageUrls: normalizeArray(input.referenceImageUrls).map(String).filter(Boolean),
    preferredDate: cleanText(input.preferredDate, 40) || null,
    preferredTime: cleanText(input.preferredTime, 20) || null,
    requestedDuration: Number(input.requestedDuration) || null,
    createdAt: now,
    updatedAt: now,
  };
}

async function notifyArtist({ quote, client }) {
  if (!quote?.barberId) return;
  const now = nowIso();
  await supabaseRest('barber_notifications', {
    method: 'POST',
    prefer: 'return=minimal',
    body: JSON.stringify({
      id: randomUUID(),
      recipientId: quote.barberId,
      type: 'quote_request',
      title: 'Novo orçamento de tattoo',
      body: `${client.name || 'Visitante'} enviou uma solicitação para ${quote.serviceName || 'tattoo'}.`,
      read: false,
      targetUrl: '/#/profissional?view=quotes',
      sourceTable: 'tattoo_quote_requests',
      sourceId: quote.id,
      createdAt: now,
    }),
  }).catch((error) => console.warn('[public-guest] artist notification skipped:', error.message));
}

async function saveGuestPushSubscription({ session, client, subscription }) {
  if (!subscription?.endpoint || !subscription?.keys) return false;
  const body = {
    clientId: client.id,
    recipientType: 'client',
    recipientId: client.id,
    authUserId: 'guest',
    endpoint: subscription.endpoint,
    keys: subscription.keys,
    userAgent: subscription.userAgent || null,
    guestSessionId: session.id,
    isGuest: true,
    updatedAt: nowIso(),
  };
  try {
    await supabaseRest('push_subscriptions?on_conflict=endpoint', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: JSON.stringify(body),
    });
    return true;
  } catch (error) {
    if (/guestSessionId|isGuest|schema cache|Could not find|column/i.test(error.message || '')) {
      const { guestSessionId: _guestSessionId, isGuest: _isGuest, ...legacyBody } = body;
      await supabaseRest('push_subscriptions?on_conflict=endpoint', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: JSON.stringify(legacyBody),
      });
      return true;
    }
    throw error;
  }
}

async function handleStart(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const name = cleanText(req.body?.name, 120);
  const phone = onlyDigits(req.body?.phone);
  if (name.length < 2) return send(res, 400, { error: 'Informe seu nome.' });
  if (phone.length < 10) return send(res, 400, { error: 'Informe um celular valido.' });

  let client = await getClientByPhone(phone);
  client = client ? await touchGuestClient(client, name) : await createGuestClient({ name, phone });
  const { token, session } = await createGuestSession({
    clientId: client.id,
    phone,
    userAgent: req.body?.userAgent || req.headers?.['user-agent'],
  });
  return send(res, 200, {
    ok: true,
    guestToken: token,
    guestSessionId: session.id,
    client: {
      id: client.id,
      name: client.name,
      phone: client.phone,
      isGuest: true,
    },
  });
}

async function handleReferenceUpload(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const { session, client } = await verifyGuestToken(req.body?.guestToken);
  const quoteId = cleanText(req.body?.quoteId, 80) || randomUUID();
  const files = normalizeArray(req.body?.files).slice(0, 8);
  const paths = [];

  for (const item of files) {
    const base64 = String(item?.base64 || '').replace(/^data:[^,]+,/, '');
    if (!base64) continue;
    const contentType = cleanText(item?.contentType, 80) || 'application/octet-stream';
    const extension = cleanText(item?.extension || item?.name?.split('.').pop() || 'bin', 12).replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
    const bytes = Buffer.from(base64, 'base64');
    if (!bytes.length) continue;
    if (bytes.length > 10 * 1024 * 1024) return send(res, 413, { error: 'Imagem muito grande.' });
    const path = `${client.id}/${quoteId}/${randomUUID()}.${extension}`;
    await supabaseStorage(`object/quote-reference-assets/${encodePath(path)}`, {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
        'x-upsert': 'true',
      },
      body: bytes,
    });
    paths.push(path);
  }

  await saveGuestPushSubscription({ session, client, subscription: req.body?.pushSubscription }).catch(() => false);
  return send(res, 200, { ok: true, quoteId, paths });
}

async function handleQuote(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const { session, client } = await verifyGuestToken(req.body?.guestToken);
  await saveGuestPushSubscription({ session, client, subscription: req.body?.pushSubscription }).catch((error) => {
    console.warn('[public-guest] push subscription skipped:', error.message);
  });

  const payload = normalizeQuotePayload(req.body?.quote || req.body, client);
  if (!payload.unitId || !payload.barberId || !payload.serviceId || !payload.preferredDate || !payload.preferredTime) {
    return send(res, 400, { error: 'Complete unidade, artista, projeto, data e horario.' });
  }

  const rows = await supabaseRest('tattoo_quote_requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const quote = Array.isArray(rows) ? rows[0] || payload : payload;
  await notifyArtist({ quote, client });
  return send(res, 200, { ok: true, quote });
}

async function mapQuoteForGuest(row) {
  const paths = normalizeArray(row.referenceImagePaths);
  const signed = [];
  for (const path of paths) {
    try {
      const url = await createSignedUrl(path, 3600);
      if (url) signed.push(url);
    } catch (error) {
      console.warn('[public-guest] signed url skipped:', error.message);
    }
  }
  return {
    ...row,
    referenceDisplayUrls: [...signed, ...normalizeArray(row.referenceImageUrls)],
  };
}

async function handleQuotes(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const token = req.body?.guestToken || req.query?.guestToken;
  const { client } = await verifyGuestToken(token);
  const rows = await supabaseRest(
    `tattoo_quote_requests?clientId=eq.${encodeURIComponent(client.id)}&select=*&order=createdAt.desc&limit=100`
  );
  const quotes = await Promise.all((Array.isArray(rows) ? rows : []).map(mapQuoteForGuest));
  return send(res, 200, { ok: true, quotes });
}

async function handleAcceptQuote(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const { session, hash } = await verifyGuestToken(req.body?.guestToken);
  const quoteId = cleanText(req.body?.quoteId, 80);
  if (!quoteId) return send(res, 400, { error: 'quoteId is required' });
  const resultRows = await supabaseRest('rpc/accept_guest_tattoo_quote_and_create_booking', {
    method: 'POST',
    body: JSON.stringify({
      p_quote_id: quoteId,
      p_guest_session_id: session.id,
      p_token_hash: hash,
    }),
  });
  const result = Array.isArray(resultRows) ? resultRows[0] : resultRows;
  if (!result?.success) return send(res, 409, result || { success: false, message: 'Nao foi possivel aceitar a proposta.' });
  return send(res, 200, result);
}

async function handleDeclineQuote(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const { client } = await verifyGuestToken(req.body?.guestToken);
  const quoteId = cleanText(req.body?.quoteId, 80);
  if (!quoteId) return send(res, 400, { error: 'quoteId is required' });
  const rows = await supabaseRest(
    `tattoo_quote_requests?id=eq.${encodeURIComponent(quoteId)}&clientId=eq.${encodeURIComponent(client.id)}&status=eq.quoted&select=*`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status: 'declined', updatedAt: nowIso() }),
    }
  );
  const quote = Array.isArray(rows) ? rows[0] : null;
  if (!quote) return send(res, 404, { error: 'Orcamento nao encontrado.' });
  return send(res, 200, { ok: true, quote });
}

async function handleSubscribe(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const { session, client } = await verifyGuestToken(req.body?.guestToken);
  const saved = await saveGuestPushSubscription({ session, client, subscription: req.body?.subscription });
  return send(res, 200, { ok: true, saved });
}

export default async function handler(req, res) {
  try {
    const action = req.query?.action;
    if (action === 'start') return handleStart(req, res);
    if (action === 'quote') return handleQuote(req, res);
    if (action === 'quotes') return handleQuotes(req, res);
    if (action === 'acceptQuote') return handleAcceptQuote(req, res);
    if (action === 'declineQuote') return handleDeclineQuote(req, res);
    if (action === 'referenceUpload') return handleReferenceUpload(req, res);
    if (action === 'subscribe') return handleSubscribe(req, res);
    return send(res, 404, { error: 'Unknown guest action' });
  } catch (error) {
    console.error('[public-guest] failed:', error?.message || error);
    return send(res, error.status || 500, {
      error: error?.message || 'Guest request failed',
      detail: error?.payload || undefined,
    });
  }
}
