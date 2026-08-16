// api/push.js — Handler unificado de Push Notifications
// Consolida push-subscribe, push-send e push-broadcast em uma única função
// Roteamento por query param: ?action=subscribe | send | broadcast

import webpush from 'web-push';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

let vapidConfigured = false;

function ensureVapidConfigured() {
  if (vapidConfigured) return;
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    throw new Error('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be configured to send push');
  }
  webpush.setVapidDetails(
    'mailto:vinnxoficialai@gmail.com',
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
  vapidConfigured = true;
}

// ── Supabase helpers ──────────────────────────────────────────
async function sbFetch(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  return res;
}

async function sbQuery(path) {
  const res = await sbFetch(path);
  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    throw new Error(`Supabase ${res.status}: ${text}`);
  }
  return res.ok ? await res.json() : [];
}

const SUBSCRIPTION_SELECT = 'id,endpoint,keys,"clientId","recipientType","recipientId"';

function normalizeBroadcastSegment(segment, filterCriteria) {
  if (segment === 'barbers' || segment === 'attendants' || segment === 'clients' || segment === 'all') return segment;
  if (segment === 'filter' || filterCriteria) return 'clients';
  return 'all';
}

function normalizeGenderFilter(gender) {
  const map = {
    M: 'M',
    F: 'F',
    O: 'O',
    Masculino: 'M',
    Feminino: 'F',
    Outro: 'O',
  };
  return map[gender] || '';
}

function getSubscriptionRecipient(sub) {
  const legacyClientId = String(sub.clientId || '');
  const rawRecipientId = String(sub.recipientId || '');
  const legacyIsProfessional = legacyClientId.startsWith('barber:') || rawRecipientId.startsWith('barber:');
  const legacyProfessionalId = legacyClientId.startsWith('barber:')
    ? legacyClientId.replace(/^barber:/, '')
    : rawRecipientId.replace(/^barber:/, '');
  return {
    type: sub.recipientType === 'barber' || legacyIsProfessional ? 'barber' : 'client',
    id: legacyIsProfessional ? legacyProfessionalId : (rawRecipientId || legacyClientId),
  };
}

async function loadPushSubscriptions() {
  try {
    return await sbQuery(`push_subscriptions?select=${SUBSCRIPTION_SELECT}`);
  } catch (err) {
    if (!/recipient(Type|Id)|Could not find|schema cache|column/i.test(err.message || '')) throw err;
    return sbQuery('push_subscriptions?select=id,endpoint,keys,"clientId"');
  }
}

async function insertBarberInboxNotifications({ recipientIds, type, title, body, imageUrl, targetUrl, sourceTable, sourceId }) {
  const uniqueRecipientIds = [...new Set((recipientIds || []).filter(Boolean).map(String))];
  if (!uniqueRecipientIds.length || !title) return;

  const rows = uniqueRecipientIds.map((recipientId) => ({
    recipientId,
    type: type || 'manual_push',
    title,
    body: body || '',
    imageUrl: imageUrl || null,
    targetUrl: targetUrl || '/#/profissional',
    sourceTable: sourceTable || null,
    sourceId: sourceId || null,
  }));

  let insertRes = await sbFetch('barber_notifications', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(rows),
  });

  if (!insertRes.ok) {
    const errText = await insertRes.text();
    if (/imageUrl|mediaUrl|schema cache|Could not find|column/i.test(errText)) {
      const legacyRows = rows.map(({ imageUrl: _imageUrl, ...row }) => row);
      insertRes = await sbFetch('barber_notifications', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(legacyRows),
      });
      if (insertRes.ok) return;
      console.warn('[push] barber inbox legacy insert failed:', await insertRes.text());
      return;
    }
    console.warn('[push] barber inbox insert failed:', errText);
  }
}

async function insertClientInboxNotifications({ recipientIds, type, title, body, imageUrl, targetUrl, sourceTable, sourceId }) {
  const uniqueRecipientIds = [...new Set((recipientIds || []).filter(Boolean).map(String))];
  if (!uniqueRecipientIds.length || !title) return;

  const rows = uniqueRecipientIds.map((recipientId) => ({
    recipientId,
    type: type || 'manual_push',
    title,
    body: body || '',
    imageUrl: imageUrl || null,
    targetUrl: targetUrl || '/#/site',
    sourceTable: sourceTable || null,
    sourceId: sourceId || null,
  }));

  let insertRes = await sbFetch('client_notifications', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(rows),
  });

  if (!insertRes.ok) {
    const errText = await insertRes.text();
    if (/imageUrl|mediaUrl|schema cache|Could not find|column/i.test(errText)) {
      const legacyRows = rows.map(({ imageUrl: _imageUrl, ...row }) => row);
      insertRes = await sbFetch('client_notifications', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(legacyRows),
      });
      if (insertRes.ok) return;
      console.warn('[push] client inbox legacy insert failed:', await insertRes.text());
      return;
    }
    console.warn('[push] client inbox insert failed:', errText);
  }
}

// ── Auth helpers ──────────────────────────────────────────────
function verifySecret(req) {
  const secret = req.headers['x-push-secret'];
  return secret && secret === process.env.PUSH_API_SECRET;
}

async function verifyStaffJWT(req) {
  const authHeader = req.headers['authorization'];
  if (!authHeader?.startsWith('Bearer ')) return false;
  const token = authHeader.replace('Bearer ', '');
  const verifyRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_SERVICE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!verifyRes.ok) return false;
  const user = await verifyRes.json();
  const staff = await sbQuery(`users?email=eq.${encodeURIComponent(user.email)}&select=id&limit=1`);
  return Array.isArray(staff) && staff.length > 0;
}

// ── ACTION: subscribe ─────────────────────────────────────────
// POST  → save subscription (clientId for legacy clients, or recipientType/recipientId)
// DELETE → remove subscription by endpoint
async function handleSubscribe(req, res) {
  if (req.method === 'DELETE') {
    const { endpoint } = req.body;
    if (!endpoint) return res.status(400).json({ error: 'endpoint is required' });

    const deleteRes = await sbFetch(
      `push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`,
      { method: 'DELETE', headers: { Prefer: 'return=minimal' } }
    );
    return deleteRes.ok
      ? res.status(200).json({ ok: true })
      : res.status(500).json({ error: 'Failed to delete subscription' });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    if (!SUPABASE_SERVICE_KEY) {
      return res.status(500).json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not configured' });
    }

    const { clientId, authUserId, endpoint, keys, userAgent, recipientType, recipientId } = req.body;
    const clientIdString = String(clientId || '');
    const legacyBarberClientId = clientIdString.startsWith('barber:');
    const normalizedRecipientType = recipientType === 'barber' || legacyBarberClientId ? 'barber' : 'client';
    const normalizedRecipientId = recipientId || (legacyBarberClientId ? clientIdString.replace(/^barber:/, '') : clientId);
    const legacyClientId = clientId || (normalizedRecipientType === 'barber' && normalizedRecipientId ? `barber:${normalizedRecipientId}` : null);

    if (!endpoint || !keys) return res.status(400).json({ error: 'endpoint and keys are required' });
    if (!normalizedRecipientId || legacyClientId === 'anonymous') return res.status(400).json({ error: 'Valid recipient is required (login first)' });

    let upsertRes = await sbFetch('push_subscriptions?on_conflict=endpoint', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({
        clientId: legacyClientId,
        recipientType: normalizedRecipientType,
        recipientId: normalizedRecipientId,
        authUserId: authUserId || 'anonymous',
        endpoint,
        keys,
        userAgent: userAgent || null,
        updatedAt: new Date().toISOString(),
      }),
    });

    if (!upsertRes.ok) {
      const errText = await upsertRes.text();
      // Backward compatibility for deployments where recipientType/recipientId
      // have not been migrated yet. Barbers still work through clientId=barber:<id>.
      if (/recipient(Type|Id)|Could not find|schema cache|column/i.test(errText)) {
        upsertRes = await sbFetch('push_subscriptions?on_conflict=endpoint', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({
            clientId: legacyClientId,
            authUserId: authUserId || 'anonymous',
            endpoint,
            keys,
            userAgent: userAgent || null,
            updatedAt: new Date().toISOString(),
          }),
        });
        if (upsertRes.ok) return res.status(200).json({ ok: true, legacyRecipientMode: true });

        const legacyErrText = await upsertRes.text();
        console.error('[push/subscribe] Legacy Supabase error:', legacyErrText);
        return res.status(500).json({
          error: 'Failed to save subscription',
          detail: legacyErrText || errText,
        });
      }
      console.error('[push/subscribe] Supabase error:', errText);
      return res.status(500).json({ error: 'Failed to save subscription', detail: errText });
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('[push/subscribe] Error:', error);
    return res.status(500).json({ error: error.message });
  }
}

// ── ACTION: send ──────────────────────────────────────────────
// POST → send push to a single recipient (clientId legacy, or recipientType/recipientId)
// Auth: x-push-secret OR staff JWT
async function handleSend(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const isSecret = verifySecret(req);
  if (!isSecret) {
    const isStaff = await verifyStaffJWT(req);
    if (!isStaff) return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const {
      clientId,
      recipientType,
      recipientId,
      title,
      body,
      tag,
      image,
      url,
      actions,
      campaignId,
      persistInbox,
      notificationType,
      sourceTable,
      sourceId,
    } = req.body;
    const normalizedRecipientType = recipientType === 'barber' ? 'barber' : 'client';
    const normalizedRecipientId = recipientId || clientId;
    const inboxType = notificationType || (campaignId ? 'push_campaign' : 'manual_push');
    const inboxSourceTable = sourceTable || (campaignId ? 'push_campaigns' : null);
    const inboxSourceId = sourceId || campaignId || tag || null;
    if (!normalizedRecipientId || !title) return res.status(400).json({ error: 'recipientId/clientId and title are required' });

    let subscriptions = [];
    if (recipientType && recipientId) {
      try {
        subscriptions = await sbQuery(
          `push_subscriptions?select=id,endpoint,keys&"recipientType"=eq.${encodeURIComponent(normalizedRecipientType)}&"recipientId"=eq.${encodeURIComponent(normalizedRecipientId)}`
        );
      } catch (err) {
        console.warn('[push/send] recipient lookup failed, falling back to legacy clientId:', err.message);
      }
    }

    if (!subscriptions?.length) {
      const legacyId = clientId || (normalizedRecipientType === 'barber' ? `barber:${normalizedRecipientId}` : normalizedRecipientId);
      subscriptions = await sbQuery(
        `push_subscriptions?select=id,endpoint,keys&"clientId"=eq.${encodeURIComponent(legacyId)}`
      );
    }

    if (!subscriptions?.length) {
      if (normalizedRecipientType === 'barber' && persistInbox !== false) {
        await insertBarberInboxNotifications({
          recipientIds: [normalizedRecipientId],
          type: inboxType,
          title,
          body,
          imageUrl: image,
          targetUrl: url || '/#/profissional',
          sourceTable: inboxSourceTable,
          sourceId: inboxSourceId,
        });
      }
      if (normalizedRecipientType === 'client' && persistInbox !== false) {
        await insertClientInboxNotifications({
          recipientIds: [normalizedRecipientId],
          type: inboxType,
          title,
          body,
          imageUrl: image,
          targetUrl: url || '/#/site',
          sourceTable: inboxSourceTable,
          sourceId: inboxSourceId,
        });
      }
      return res.status(200).json({ sent: 0, message: 'No subscriptions found' });
    }

    ensureVapidConfigured();

    const payload = JSON.stringify({
      title,
      body: body || '',
      tag: tag || 'vinnx-' + Date.now(),
      image: image || undefined,
      url: url || '/#/site',
      actions: actions || [],
    });

    let sent = 0, failed = 0;
    const errors = [];

    for (const sub of subscriptions) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload);
        sent++;
      } catch (err) {
        failed++;
        if (err?.statusCode === 410 || err?.statusCode === 404) {
          await sbFetch(`push_subscriptions?id=eq.${sub.id}`, { method: 'DELETE' });
        }
        errors.push({ endpoint: sub.endpoint?.substring(0, 40), status: err?.statusCode });
      }
    }

    // Log (non-blocking)
    try {
      const logBody = {
        campaignId: campaignId || null,
        clientId: normalizedRecipientType === 'client' ? normalizedRecipientId : clientId || null,
        recipientType: normalizedRecipientType,
        recipientId: normalizedRecipientId,
        type: notificationType || (
          tag?.startsWith('booking-') || tag?.startsWith('cancel-') || tag?.startsWith('reschedule-')
            ? 'transactional'
            : normalizedRecipientType === 'barber' ? 'barber' : 'manual'
        ),
        title,
        body: body || '',
        status: failed === subscriptions.length ? 'failed' : 'sent',
        errorDetail: errors.length ? JSON.stringify(errors) : null,
      };
      let logRes = await sbFetch('push_log', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(logBody),
      });
      if (!logRes.ok) {
        const { recipientType: _rt, recipientId: _rid, ...legacyLogBody } = logBody;
        await sbFetch('push_log', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify(legacyLogBody),
        });
      }
    } catch (logErr) {
      console.error('[push/send] Log insert failed:', logErr.message);
    }

    if (campaignId) {
      await sbFetch(`push_campaigns?id=eq.${campaignId}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          sentCount: sent,
          failedCount: failed,
          sentAt: new Date().toISOString(),
          status: 'sent',
        }),
      });
    }

    if (normalizedRecipientType === 'barber' && persistInbox !== false) {
      await insertBarberInboxNotifications({
        recipientIds: [normalizedRecipientId],
        type: inboxType,
        title,
        body,
        imageUrl: image,
        targetUrl: url || '/#/profissional',
        sourceTable: inboxSourceTable,
        sourceId: inboxSourceId,
      });
    }

    if (normalizedRecipientType === 'client' && persistInbox !== false) {
      await insertClientInboxNotifications({
        recipientIds: [normalizedRecipientId],
        type: inboxType,
        title,
        body,
        imageUrl: image,
        targetUrl: url || '/#/site',
        sourceTable: inboxSourceTable,
        sourceId: inboxSourceId,
      });
    }

    return res.status(200).json({ sent, failed, total: subscriptions.length });
  } catch (error) {
    console.error('[push/send] Error:', error);
    return res.status(500).json({ error: error.message });
  }
}

// ── ACTION: broadcast ─────────────────────────────────────────
// POST → broadcast push to all subscribers (or filtered segment)
// Auth: x-push-secret OR staff JWT
async function handleBroadcast(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const isSecret = verifySecret(req);
  if (!isSecret) {
    const isStaff = await verifyStaffJWT(req);
    if (!isStaff) return res.status(401).json({ error: 'Unauthorized — staff only' });
  }

  try {
    const { title, body, image, url, campaignId, filterCriteria, segment, persistInbox } = req.body;
    if (!title) return res.status(400).json({ error: 'title is required' });
    ensureVapidConfigured();

    const normalizedSegment = normalizeBroadcastSegment(segment, filterCriteria);
    let subscriptions = [];
    let targetProfessionalIds = new Set();
    let targetClientIds = new Set();

    if (normalizedSegment === 'all') {
      subscriptions = await loadPushSubscriptions();
    }

    if (normalizedSegment === 'clients') {
      const gender = normalizeGenderFilter(filterCriteria?.gender);
      const minVisits = filterCriteria?.minVisits !== undefined && filterCriteria.minVisits !== null && filterCriteria.minVisits !== ''
        ? parseInt(filterCriteria.minVisits, 10) || 0
        : null;
      const clients = await sbQuery('clients?select=id,gender,"totalVisits"&"authUserId"=not.is.null');
      targetClientIds = new Set((clients || [])
        .filter(client => !gender || normalizeGenderFilter(client.gender) === gender)
        .filter(client => minVisits === null || Number(client.totalVisits || 0) >= minVisits)
        .map(client => client.id));
      if (targetClientIds.size === 0) return res.status(200).json({ sent: 0, message: 'No matching clients' });
      const allSubscriptions = await loadPushSubscriptions();
      subscriptions = allSubscriptions.filter(sub => {
        const recipient = getSubscriptionRecipient(sub);
        return recipient.type === 'client' && targetClientIds.has(recipient.id);
      });
    }

    if (normalizedSegment === 'barbers' || normalizedSegment === 'attendants') {
      const role = normalizedSegment === 'barbers' ? 'BARBER' : 'ATTENDANT';
      const members = await sbQuery(`users?select=id,role&role=eq.${encodeURIComponent(role)}`);
      const targetMemberIds = new Set((members || []).map(member => member.id));
      targetProfessionalIds = targetMemberIds;
      if (targetMemberIds.size === 0) return res.status(200).json({ sent: 0, message: 'No matching professionals' });

      const allSubscriptions = await loadPushSubscriptions();
      subscriptions = allSubscriptions.filter(sub => {
        const recipient = getSubscriptionRecipient(sub);
        return recipient.type === 'barber' && targetMemberIds.has(recipient.id);
      });
    }

    if (!subscriptions?.length) {
      if (persistInbox !== false && targetProfessionalIds.size) {
        await insertBarberInboxNotifications({
          recipientIds: [...targetProfessionalIds],
          type: campaignId ? 'push_campaign' : 'manual_push',
          title,
          body,
          imageUrl: image,
          targetUrl: url || '/#/profissional',
          sourceTable: campaignId ? 'push_campaigns' : null,
          sourceId: campaignId || null,
        });
      }
      if (persistInbox !== false && targetClientIds.size) {
        await insertClientInboxNotifications({
          recipientIds: [...targetClientIds],
          type: campaignId ? 'push_campaign' : 'manual_push',
          title,
          body,
          imageUrl: image,
          targetUrl: url || '/#/site',
          sourceTable: campaignId ? 'push_campaigns' : null,
          sourceId: campaignId || null,
        });
      }
      return res.status(200).json({ sent: 0, message: 'No subscriptions found' });
    }

    const payload = JSON.stringify({
      title,
      body: body || '',
      tag: `${normalizedSegment}-` + Date.now(),
      image: image || undefined,
      url: url || '/#/site',
    });

    let sent = 0, failed = 0;

    for (const sub of subscriptions) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload);
        sent++;
      } catch (err) {
        failed++;
        if (err?.statusCode === 410 || err?.statusCode === 404) {
          await sbFetch(`push_subscriptions?id=eq.${sub.id}`, { method: 'DELETE' });
        }
      }
    }

    if (campaignId) {
      await sbFetch(`push_campaigns?id=eq.${campaignId}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          sentCount: sent,
          failedCount: failed,
          sentAt: new Date().toISOString(),
          status: 'sent',
        }),
      });
    }

    if (persistInbox !== false) {
      const subscriptionProfessionalIds = subscriptions
        .map(getSubscriptionRecipient)
        .filter(recipient => recipient.type === 'barber')
        .map(recipient => recipient.id);
      const inboxRecipientIds = targetProfessionalIds.size
        ? [...targetProfessionalIds]
        : subscriptionProfessionalIds;

      if (inboxRecipientIds.length) {
        await insertBarberInboxNotifications({
          recipientIds: inboxRecipientIds,
          type: campaignId ? 'push_campaign' : 'manual_push',
          title,
          body,
          imageUrl: image,
          targetUrl: url || '/#/profissional',
          sourceTable: campaignId ? 'push_campaigns' : null,
          sourceId: campaignId || null,
        });
      }

      const subscriptionClientIds = subscriptions
        .map(getSubscriptionRecipient)
        .filter(recipient => recipient.type === 'client')
        .map(recipient => recipient.id);
      const clientInboxRecipientIds = targetClientIds.size
        ? [...targetClientIds]
        : subscriptionClientIds;

      if (clientInboxRecipientIds.length) {
        await insertClientInboxNotifications({
          recipientIds: clientInboxRecipientIds,
          type: campaignId ? 'push_campaign' : 'manual_push',
          title,
          body,
          imageUrl: image,
          targetUrl: url || '/#/site',
          sourceTable: campaignId ? 'push_campaigns' : null,
          sourceId: campaignId || null,
        });
      }
    }

    // Log (non-blocking)
    try {
      await sbFetch('push_log', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          campaignId: campaignId || null,
          type: normalizedSegment === 'barbers' ? 'barber' : normalizedSegment === 'attendants' ? 'attendant' : 'broadcast',
          title,
          body: body || '',
          status: failed === subscriptions.length ? 'failed' : 'sent',
          errorDetail: normalizedSegment === 'all' ? null : JSON.stringify({ segment: normalizedSegment }),
        }),
      });
    } catch (logErr) {
      console.error('[push/broadcast] Log insert failed:', logErr.message);
    }

    return res.status(200).json({ sent, failed, total: subscriptions.length });
  } catch (error) {
    console.error('[push/broadcast] Error:', error);
    return res.status(500).json({ error: error.message });
  }
}

// ── Main router ───────────────────────────────────────────────
export default async function handler(req, res) {
  // CORS preflight
  if (req.method === 'OPTIONS') return res.status(200).end();

  const action = req.query?.action;

  try {
    if (action === 'subscribe') return await handleSubscribe(req, res);
    if (action === 'send')      return await handleSend(req, res);
    if (action === 'broadcast') return await handleBroadcast(req, res);
    return res.status(400).json({
      error: 'Missing or invalid ?action= parameter',
      valid: ['subscribe', 'send', 'broadcast'],
    });
  } catch (error) {
    console.error(`[push/${action}] Unhandled error:`, error);
    return res.status(500).json({ error: error.message });
  }
}
