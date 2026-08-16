const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const ROLE_ALIASES = {
  ADMIN: 'ADMIN',
  MANAGER: 'MANAGER',
  SALES: 'SALES',
  'SALES EXECUTIVE': 'SALES',
  SUPPORT: 'SUPPORT',
  BARBER: 'BARBER',
  ATTENDANT: 'ATTENDANT',
};

function headerValue(req, name) {
  const headers = req.headers || {};
  const value = headers[name.toLowerCase()] ?? headers[name] ?? headers[name.toUpperCase()];
  return Array.isArray(value) ? value[0] : value;
}

export function bearerToken(req) {
  const auth = String(headerValue(req, 'authorization') || '');
  return auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
}

function providedSecrets(req) {
  return [
    bearerToken(req),
    headerValue(req, 'x-push-secret'),
    headerValue(req, 'x-internal-secret'),
    req.query?.secret,
  ].filter(Boolean).map(String);
}

export function isSecretAuthorized(req, allowedEnvKeys) {
  const provided = providedSecrets(req);
  return allowedEnvKeys.some((key) => {
    const expected = process.env[key];
    return expected && provided.includes(expected);
  });
}

export function verifySecretAuth(req, allowedEnvKeys) {
  const configured = allowedEnvKeys.filter((key) => process.env[key]);
  if (!configured.length) {
    return { ok: false, status: 500, error: `${allowedEnvKeys.join('/')} not configured` };
  }
  if (!isSecretAuthorized(req, configured)) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }
  return { ok: true };
}

export function sendAuthError(res, auth) {
  return res.status(auth.status || 401).json({ error: auth.error || 'Unauthorized' });
}

function normalizeRole(role) {
  const key = String(role || '').toUpperCase();
  return ROLE_ALIASES[key] || 'SUPPORT';
}

async function supabaseRest(path, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    throw new Error('Supabase admin credentials missing');
  }
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok && response.status !== 404 && response.status !== 406) {
    throw new Error(data?.message || `Supabase ${response.status}`);
  }
  return data;
}

export async function requireUserAuth(req) {
  const token = bearerToken(req);
  if (!token) return { ok: false, status: 401, error: 'Unauthorized' };
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    return { ok: false, status: 500, error: 'Supabase admin credentials missing' };
  }

  const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${token}`,
    },
  });
  if (!userResponse.ok) return { ok: false, status: 401, error: 'Unauthorized' };

  const authUser = await userResponse.json();
  const userId = authUser.id;
  const rows = await supabaseRest(`users?id=eq.${encodeURIComponent(userId)}&select=id,name,role,email&limit=1`);
  const profile = Array.isArray(rows) ? rows[0] : null;
  const role = normalizeRole(profile?.role || authUser.user_metadata?.role);

  return {
    ok: true,
    token,
    user: {
      id: profile?.id || userId,
      name: profile?.name || authUser.user_metadata?.name || authUser.email,
      email: profile?.email || authUser.email,
      role,
    },
  };
}

function legacyRouteForModule(moduleKey) {
  return moduleKey === 'comanda' ? '/comanda' : '/nota-fiscal';
}

function readPermission(matrix, moduleKey, action) {
  if (!matrix || typeof matrix !== 'object') return undefined;
  if (matrix.all === true) return true;

  const direct = matrix[moduleKey];
  if (typeof direct === 'boolean') return action === 'view' ? direct : undefined;
  if (direct && typeof direct === 'object' && !Array.isArray(direct) && typeof direct[action] === 'boolean') {
    return direct[action];
  }

  const legacyRouteKey = legacyRouteForModule(moduleKey);
  const legacyRoute = matrix[legacyRouteKey];
  if (typeof legacyRoute === 'boolean') return action === 'view' ? legacyRoute : undefined;
  const pageValue = matrix.pages && typeof matrix.pages === 'object' ? matrix.pages[legacyRouteKey] : undefined;
  if (typeof pageValue === 'boolean') return action === 'view' ? pageValue : undefined;

  return undefined;
}

function defaultPermission(role, moduleKey, action) {
  if (role === 'ADMIN') return true;
  if (role === 'MANAGER' && moduleKey === 'invoices') return true;
  if (moduleKey === 'comanda' && action === 'closeComanda') {
    return ['ADMIN', 'MANAGER', 'ATTENDANT'].includes(role);
  }
  return false;
}

async function loadPermissionContext(user) {
  const roleRows = await supabaseRest(`role_permissions?role=eq.${encodeURIComponent(user.role)}&select=permissions&limit=1`)
    .catch(() => []);
  const overrideRows = await supabaseRest(`member_permission_overrides?userId=eq.${encodeURIComponent(user.id)}&select=permissions&limit=1`)
    .catch(() => []);
  return {
    rolePermissions: Array.isArray(roleRows) ? roleRows[0]?.permissions : null,
    overridePermissions: Array.isArray(overrideRows) ? overrideRows[0]?.permissions : null,
  };
}

async function hasAction(user, moduleKey, action) {
  if (user.role === 'ADMIN') return true;
  const { rolePermissions, overridePermissions } = await loadPermissionContext(user);
  const roleValue = readPermission(rolePermissions, moduleKey, action);
  const overrideValue = readPermission(overridePermissions, moduleKey, action);
  if (typeof overrideValue === 'boolean') return overrideValue;
  if (typeof roleValue === 'boolean') return roleValue;
  return defaultPermission(user.role, moduleKey, action);
}

export async function requireFiscalPermission(req, action) {
  const auth = await requireUserAuth(req);
  if (!auth.ok) return auth;

  const allowed = action === 'cancelInvoice'
    ? await hasAction(auth.user, 'invoices', 'cancelInvoice')
    : action === 'autoCloseInvoice'
      ? (await hasAction(auth.user, 'invoices', 'issueInvoice')) || (await hasAction(auth.user, 'comanda', 'closeComanda'))
      : await hasAction(auth.user, 'invoices', 'issueInvoice');

  if (!allowed) return { ok: false, status: 403, error: 'Forbidden' };
  return auth;
}
