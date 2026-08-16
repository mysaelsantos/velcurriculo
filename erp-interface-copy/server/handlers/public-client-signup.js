import { createHash, randomUUID } from 'node:crypto';

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const WINDOW_MS = Number(process.env.PUBLIC_SIGNUP_WINDOW_MS || 60 * 60 * 1000);
const IP_LIMIT = Number(process.env.PUBLIC_SIGNUP_IP_LIMIT_PER_WINDOW || process.env.PUBLIC_SIGNUP_IP_LIMIT_PER_HOUR || 30);
const EMAIL_LIMIT = Number(process.env.PUBLIC_SIGNUP_EMAIL_LIMIT_PER_WINDOW || process.env.PUBLIC_SIGNUP_EMAIL_LIMIT_PER_HOUR || 5);
const DISABLE_RATE_LIMIT = process.env.PUBLIC_SIGNUP_DISABLE_RATE_LIMIT === 'true';
const attempts = new Map();

function send(res, status, payload) {
  return res.status(status).json(payload);
}

function cleanText(value, max = 180) {
  return String(value || '').trim().slice(0, max);
}

function onlyDigits(value, max = 32) {
  return String(value || '').replace(/\D/g, '').slice(0, max);
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function hashToken(token) {
  return createHash('sha256').update(String(token || '')).digest('hex');
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function clientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'] || req.headers?.['X-Forwarded-For'];
  const firstForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return String(firstForwarded || req.socket?.remoteAddress || req.connection?.remoteAddress || 'unknown')
    .split(',')[0]
    .trim();
}

function checkRateLimit(key, limit) {
  if (DISABLE_RATE_LIMIT || limit <= 0) return null;
  const now = Date.now();
  const bucket = (attempts.get(key) || []).filter((time) => now - time < WINDOW_MS);
  if (bucket.length >= limit) {
    attempts.set(key, bucket);
    const retryMs = WINDOW_MS - (now - bucket[0]);
    return Math.max(1, Math.ceil(retryMs / 1000));
  }
  bucket.push(now);
  attempts.set(key, bucket);
  return null;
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

async function authAdminFetch(path, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) throw new Error('Supabase admin credentials missing');
  const response = await fetch(`${SUPABASE_URL}/auth/v1/admin/${path.replace(/^\/+/, '')}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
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
    const message = typeof data === 'string' ? data : data?.message || `Supabase Auth ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.payload = data;
    throw error;
  }
  return data;
}

async function findAuthUserByEmail(email) {
  const target = email.toLowerCase();
  for (let page = 1; page <= 20; page += 1) {
    const data = await authAdminFetch(`users?page=${page}&per_page=1000`);
    const users = Array.isArray(data?.users) ? data.users : [];
    const found = users.find((user) => String(user.email || '').toLowerCase() === target);
    if (found) return found;
    if (users.length < 1000) break;
  }
  return null;
}

async function createConfirmedAuthUser({ email, password, name, phone }) {
  const created = await authAdminFetch('users', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        name,
        phone,
        role: 'CLIENT',
        source: 'public-site',
      },
    }),
  });
  return created?.user || created;
}

async function findGuestSessionByToken(token) {
  if (!token) return null;
  const rows = await supabaseRest(
    `public_guest_sessions?tokenHash=eq.${encodeURIComponent(hashToken(token))}&expiresAt=gt.${encodeURIComponent(new Date().toISOString())}&select=id,"clientId",phone,"expiresAt"&limit=1`
  );
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function syncClientProfile({ userId, name, email, phone, birthday, gender, cpfCnpj, guestClientId }) {
  const now = new Date().toISOString();
  const payload = {
    name,
    email,
    phone,
    company: '',
    status: 'ACTIVE',
    monthlyValue: 0,
    setupValue: 0,
    totalValue: 0,
    monthsActive: 0,
    authUserId: userId,
    birthday: birthday || null,
    gender: gender || null,
    cpfCnpj: cpfCnpj || null,
    isGuest: false,
    guestLastSeenAt: now,
    updatedAt: now,
  };

  const byEmail = await supabaseRest(`clients?email=eq.${encodeURIComponent(email)}&select=id,"authUserId"&limit=1`);
  const emailOwner = byEmail?.[0];
  if (guestClientId && emailOwner?.id && emailOwner.id !== guestClientId) {
    const error = new Error('Este e-mail já está vinculado a outro cadastro.');
    error.status = 409;
    throw error;
  }

  if (emailOwner?.id && emailOwner.id !== guestClientId && emailOwner.authUserId && emailOwner.authUserId !== userId) {
    const error = new Error('Este e-mail já está vinculado a outra conta.');
    error.status = 409;
    throw error;
  }

  if (guestClientId) {
    const guestRows = await supabaseRest(`clients?id=eq.${encodeURIComponent(guestClientId)}&select=id,"authUserId"&limit=1`);
    const guest = guestRows?.[0];
    if (!guest?.id) {
      const error = new Error('Sessão visitante inválida. Inicie novamente.');
      error.status = 401;
      throw error;
    }
    if (guest.authUserId && guest.authUserId !== userId) {
      const error = new Error('Este visitante já foi vinculado a outra conta.');
      error.status = 409;
      throw error;
    }
    return supabaseRest(`clients?id=eq.${encodeURIComponent(guestClientId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  const byAuth = await supabaseRest(`clients?authUserId=eq.${encodeURIComponent(userId)}&select=id&limit=1`);
  const existing = byAuth?.[0] || emailOwner;

  if (existing?.authUserId && existing.authUserId !== userId) {
    const error = new Error('Este e-mail já está vinculado a outra conta.');
    error.status = 409;
    throw error;
  }

  if (existing?.id) {
    return supabaseRest(`clients?id=eq.${encodeURIComponent(existing.id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  return supabaseRest('clients', {
    method: 'POST',
    body: JSON.stringify({ id: randomUUID(), ...payload, createdAt: now }),
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { error: 'Method not allowed' });
  }

  const body = req.body || {};
  if (body.website) return send(res, 400, { error: 'Cadastro inválido.' });

  const mode = body.mode === 'migration' ? 'migration' : 'signup';
  const email = normalizeEmail(body.email);
  const password = String(body.password || '');
  const name = cleanText(body.name);
  const phone = onlyDigits(body.phone, 16);
  const birthday = cleanText(body.birthday, 24);
  const gender = cleanText(body.gender, 40);
  const cpfCnpj = onlyDigits(body.cpfCnpj || body.cpf, 18);
  const guestToken = cleanText(body.guestToken, 256);

  if (!name || name.split(/\s+/).length < 2) return send(res, 400, { error: 'Informe nome e sobrenome.' });
  if (!isValidEmail(email)) return send(res, 400, { error: 'E-mail inválido.' });
  if (!password || password.length < 6) return send(res, 400, { error: 'A senha deve ter pelo menos 6 caracteres.' });
  if (mode === 'signup' && phone.length !== 11) return send(res, 400, { error: 'Telefone inválido.' });
  if (mode === 'signup' && cpfCnpj.length !== 11) return send(res, 400, { error: 'CPF inválido.' });

  const ipRetry = checkRateLimit(`ip:${clientIp(req)}`, IP_LIMIT);
  const emailRetry = checkRateLimit(`email:${email}`, EMAIL_LIMIT);
  const retryAfter = Math.max(ipRetry || 0, emailRetry || 0);
  if (retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
    return send(res, 429, {
      error: 'Muitas tentativas de cadastro. Aguarde um pouco e tente novamente.',
      retryAfter,
    });
  }

  try {
    const guestSession = mode === 'signup' && guestToken ? await findGuestSessionByToken(guestToken) : null;
    if (guestSession?.clientId) {
      const emailRows = await supabaseRest(`clients?email=eq.${encodeURIComponent(email)}&select=id&limit=1`);
      const emailOwner = Array.isArray(emailRows) ? emailRows[0] || null : null;
      if (emailOwner?.id && emailOwner.id !== guestSession.clientId) {
        return send(res, 409, { error: 'Este e-mail já está vinculado a outro cadastro.' });
      }
    }
    const existingAuthUser = await findAuthUserByEmail(email);
    if (existingAuthUser?.id) {
      return send(res, 409, { error: 'Este e-mail já está cadastrado. Faça login.' });
    }

    const user = await createConfirmedAuthUser({ email, password, name, phone });
    if (!user?.id) throw new Error('Supabase Auth não retornou o usuário criado.');

    if (mode === 'signup') {
      await syncClientProfile({ userId: user.id, name, email, phone, birthday, gender, cpfCnpj, guestClientId: guestSession?.clientId || null });
      if (guestSession?.id) {
        await supabaseRest(`public_guest_sessions?id=eq.${encodeURIComponent(guestSession.id)}`, {
          method: 'PATCH',
          prefer: 'return=minimal',
          body: JSON.stringify({ lastUsedAt: new Date().toISOString() }),
        }).catch(() => null);
      }
    }

    return send(res, 200, { userId: user.id, email, mode });
  } catch (error) {
    const payload = JSON.stringify(error?.payload || {});
    const duplicate = /already|exist|registered|duplicate|unique/i.test(`${error?.message || ''} ${payload}`);
    if (duplicate) {
      return send(res, 409, { error: 'Este e-mail já está cadastrado. Faça login.' });
    }
    console.error('[public-client-signup] failed:', error?.message || error);
    return send(res, error?.status && error.status < 500 ? error.status : 500, {
      error: error?.message || 'Não foi possível criar a conta.',
    });
  }
}
