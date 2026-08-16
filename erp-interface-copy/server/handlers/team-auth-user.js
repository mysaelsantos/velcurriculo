import { requireUserAuth } from '../lib/api-auth.mjs';

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const ROLE_ALIASES = {
  Admin: 'ADMIN',
  Manager: 'MANAGER',
  'Sales Executive': 'SALES',
  Barber: 'BARBER',
  Attendant: 'ATTENDANT',
  Support: 'SUPPORT',
  ADMIN: 'ADMIN',
  MANAGER: 'MANAGER',
  SALES: 'SALES',
  BARBER: 'BARBER',
  ATTENDANT: 'ATTENDANT',
  SUPPORT: 'SUPPORT',
};

function normalizeRole(role) {
  return ROLE_ALIASES[role] || ROLE_ALIASES[String(role || '').toUpperCase()] || 'SUPPORT';
}

function send(res, status, payload) {
  return res.status(status).json(payload);
}

async function authAdminFetch(path, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    throw new Error('Supabase admin credentials missing');
  }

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

async function createAuthUser({ email, password, name, role }) {
  return authAdminFetch('users', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { name, role },
    }),
  });
}

async function updateAuthUser(userId, { password, name, role }) {
  const body = {
    email_confirm: true,
    user_metadata: { name, role },
  };
  if (password) body.password = password;

  return authAdminFetch(`users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { error: 'Method not allowed' });
  }

  const auth = await requireUserAuth(req);
  if (!auth.ok) return send(res, auth.status || 401, { error: auth.error || 'Unauthorized' });
  if (auth.user.role !== 'ADMIN') return send(res, 403, { error: 'Apenas administradores podem criar usuários de equipe.' });

  const body = req.body || {};
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '').trim();
  const name = String(body.name || '').trim();
  const role = normalizeRole(body.role);

  if (!email || !email.includes('@')) return send(res, 400, { error: 'E-mail inválido.' });
  if (!name) return send(res, 400, { error: 'Nome obrigatório.' });
  if (!password || password.length < 6) return send(res, 400, { error: 'A senha deve ter pelo menos 6 caracteres.' });

  try {
    const existing = await findAuthUserByEmail(email);
    if (existing?.id) {
      await updateAuthUser(existing.id, { password, name, role });
      return send(res, 200, { userId: existing.id, email, existed: true });
    }

    const created = await createAuthUser({ email, password, name, role });
    const user = created?.user || created;
    if (!user?.id) throw new Error('Supabase Auth não retornou o usuário criado.');
    return send(res, 200, { userId: user.id, email, existed: false });
  } catch (error) {
    const message = error?.message || 'Não foi possível criar o usuário de autenticação.';
    const payload = JSON.stringify(error?.payload || {});
    if ((error?.status === 422 || error?.status === 409) && /already|exist|registered/i.test(`${message} ${payload}`)) {
      const existing = await findAuthUserByEmail(email);
      if (existing?.id) {
        await updateAuthUser(existing.id, { password, name, role });
        return send(res, 200, { userId: existing.id, email, existed: true });
      }
    }
    console.error('[team-auth-user] failed:', message);
    return send(res, error?.status && error.status < 500 ? error.status : 500, { error: message });
  }
}
