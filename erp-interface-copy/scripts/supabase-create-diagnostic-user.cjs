const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  return fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .reduce((acc, line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return acc;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (!match) return acc;
      let value = match[2].trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      acc[match[1]] = value;
      return acc;
    }, {});
}

function envValues() {
  const root = process.cwd();
  return {
    ...loadEnvFile(path.join(root, '.env')),
    ...loadEnvFile(path.join(root, '.env.local')),
    ...process.env,
  };
}

function requireEnv(env, keys) {
  const missing = keys.filter((key) => !env[key]);
  if (missing.length) {
    console.error(`Variaveis ausentes para bootstrap da replica: ${missing.join(', ')}`);
    process.exit(1);
  }
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const message = typeof data === 'string' ? data : data?.message || `HTTP ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.payload = data;
    throw error;
  }
  return data;
}

function authHeaders(serviceRoleKey) {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
  };
}

function restHeaders(serviceRoleKey, prefer = '') {
  return {
    ...authHeaders(serviceRoleKey),
    ...(prefer ? { Prefer: prefer } : {}),
  };
}

async function authAdminFetch(env, pathPart, options = {}) {
  const base = (env.SUPABASE_URL || env.VITE_SUPABASE_URL).replace(/\/+$/, '');
  return requestJson(`${base}/auth/v1/admin/${pathPart.replace(/^\/+/, '')}`, {
    ...options,
    headers: {
      ...authHeaders(env.SUPABASE_SERVICE_ROLE_KEY),
      ...(options.headers || {}),
    },
  });
}

async function restFetch(env, pathPart, options = {}) {
  const base = (env.SUPABASE_URL || env.VITE_SUPABASE_URL).replace(/\/+$/, '');
  return requestJson(`${base}/rest/v1/${pathPart.replace(/^\/+/, '')}`, {
    ...options,
    headers: {
      ...restHeaders(env.SUPABASE_SERVICE_ROLE_KEY),
      ...(options.headers || {}),
    },
  });
}

async function findAuthUserByEmail(env, email) {
  const target = email.toLowerCase();
  for (let page = 1; page <= 20; page += 1) {
    const data = await authAdminFetch(env, `users?page=${page}&per_page=1000`);
    const users = Array.isArray(data?.users) ? data.users : [];
    const found = users.find((user) => String(user.email || '').toLowerCase() === target);
    if (found) return found;
    if (users.length < 1000) break;
  }
  return null;
}

async function ensureAuthUser(env, email, password, name) {
  const existing = await findAuthUserByEmail(env, email);
  const body = {
    email,
    email_confirm: true,
    user_metadata: {
      name,
      role: 'ADMIN',
      source: 'replica-bootstrap',
    },
  };

  if (password) body.password = password;

  if (existing?.id) {
    const updated = await authAdminFetch(env, `users/${encodeURIComponent(existing.id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
    return updated?.user || updated || existing;
  }

  const created = await authAdminFetch(env, 'users', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return created?.user || created;
}

async function upsertRows(env, table, rows, conflictKey) {
  const payload = Array.isArray(rows) ? rows : [rows];
  return restFetch(env, `${table}?on_conflict=${encodeURIComponent(conflictKey)}`, {
    method: 'POST',
    headers: restHeaders(env.SUPABASE_SERVICE_ROLE_KEY, 'resolution=merge-duplicates,return=representation'),
    body: JSON.stringify(payload),
  });
}

async function ensureAdminProfile(env, authUser, email, name) {
  const now = new Date().toISOString();
  const userId = authUser?.id;
  if (!userId) throw new Error('Supabase Auth nao retornou id do usuario admin.');

  await upsertRows(env, 'users', {
    id: userId,
    email,
    name,
    role: 'ADMIN',
    status: 'Active',
    updatedAt: now,
  }, 'id');

  await upsertRows(env, 'team_members', {
    userId,
    baseSalary: 0,
    commissionRate: 0,
    subscriptionCommission: 0,
    productCommission: 0,
    compensationProfile: 'commission',
    joinDate: now,
    contractType: 'PJ',
    paymentPreference: 'Mensal',
    salary: 0,
    updatedAt: now,
  }, 'userId');
}

async function ensureBranding(env) {
  const now = new Date().toISOString();
  const displayName = env.APP_DISPLAY_NAME || env.VITE_APP_DISPLAY_NAME || 'VINNX ERP';
  const shortName = env.APP_SHORT_NAME || env.VITE_APP_SHORT_NAME || displayName;
  const description = `${displayName} - ERP interno`;

  await upsertRows(env, 'app_settings', {
    id: 'default',
    company: {
      name: displayName,
      email: '',
      phone: '',
      address: '',
      logo: '',
      primaryColor: '#00bf62',
    },
    updatedAt: now,
  }, 'id');

  await upsertRows(env, 'store_settings', [
    { key: 'store_name', value: displayName, updated_at: now },
    { key: 'pwa_store_name', value: displayName, updated_at: now },
    { key: 'pwa_store_short_name', value: shortName, updated_at: now },
    { key: 'pwa_store_description', value: description, updated_at: now },
    { key: 'seo.title', value: displayName, updated_at: now },
    { key: 'seo.description', value: description, updated_at: now },
    { key: 'barber_app.pwa.name', value: `${shortName} Profissional`, updated_at: now },
    { key: 'barber_app.pwa.short_name', value: 'Profissional', updated_at: now },
  ], 'key');
}

function crc32(buffer) {
  let crc = ~0;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return ~crc >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type);
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  typeBuffer.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 8 + data.length);
  return chunk;
}

function colorFromHex(value) {
  const hex = value.replace('#', '');
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
    255,
  ];
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  const x = ax + t * dx;
  const y = ay + t * dy;
  return Math.hypot(px - x, py - y);
}

function createDefaultIconPng(size, maskable = false) {
  const background = colorFromHex('#0f172a');
  const primary = colorFromHex('#00bf62');
  const foreground = colorFromHex('#ffffff');
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const center = size / 2;
  const radius = size * (maskable ? 0.32 : 0.39);
  const stroke = Math.max(8, size * 0.075);
  const leftX = size * 0.32;
  const topY = size * 0.34;
  const midX = size * 0.5;
  const midY = size * 0.7;
  const rightX = size * 0.68;

  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x += 1) {
      let color = Math.hypot(x - center, y - center) <= radius ? primary : background;
      const distance = Math.min(
        distanceToSegment(x, y, leftX, topY, midX, midY),
        distanceToSegment(x, y, midX, midY, rightX, topY),
      );
      if (distance <= stroke) color = foreground;
      const index = row + 1 + x * 4;
      raw[index] = color[0];
      raw[index + 1] = color[1];
      raw[index + 2] = color[2];
      raw[index + 3] = color[3];
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;

  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'binary'),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function storagePublicAssetExists(env, fileName) {
  const base = (env.SUPABASE_URL || env.VITE_SUPABASE_URL).replace(/\/+$/, '');
  const response = await fetch(`${base}/storage/v1/object/public/avatars/public/${fileName}`, { method: 'HEAD' });
  return response.ok;
}

async function ensureStorageBucket(env) {
  const base = (env.SUPABASE_URL || env.VITE_SUPABASE_URL).replace(/\/+$/, '');
  const headers = authHeaders(env.SUPABASE_SERVICE_ROLE_KEY);
  const current = await fetch(`${base}/storage/v1/bucket/avatars`, { headers });
  if (current.ok) return;

  const created = await fetch(`${base}/storage/v1/bucket`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ id: 'avatars', name: 'avatars', public: true }),
  });
  if (!created.ok && created.status !== 409) {
    throw new Error(`Nao foi possivel criar bucket avatars: HTTP ${created.status}`);
  }
}

async function uploadStorageAsset(env, fileName, bytes) {
  const base = (env.SUPABASE_URL || env.VITE_SUPABASE_URL).replace(/\/+$/, '');
  const response = await fetch(`${base}/storage/v1/object/avatars/public/${fileName}`, {
    method: 'POST',
    headers: {
      ...authHeaders(env.SUPABASE_SERVICE_ROLE_KEY),
      'Cache-Control': '3600',
      'Content-Type': 'image/png',
      'x-upsert': 'true',
    },
    body: bytes,
  });
  if (!response.ok) {
    throw new Error(`Nao foi possivel enviar asset ${fileName}: HTTP ${response.status}`);
  }
}

async function ensureStorageAssets(env) {
  await ensureStorageBucket(env);
  const assets = [
    ['pwa_icon_192.png', createDefaultIconPng(192, false)],
    ['pwa_icon_512.png', createDefaultIconPng(512, false)],
    ['pwa_icon_maskable_192.png', createDefaultIconPng(192, true)],
    ['pwa_icon_maskable_512.png', createDefaultIconPng(512, true)],
    ['company_logo_1770648773851', createDefaultIconPng(512, false)],
  ];

  let created = 0;
  for (const [fileName, bytes] of assets) {
    if (await storagePublicAssetExists(env, fileName)) continue;
    await uploadStorageAsset(env, fileName, bytes);
    created += 1;
  }
  return created;
}

async function main() {
  const env = envValues();
  requireEnv(env, [
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_DIAGNOSTIC_EMAIL',
    'SUPABASE_DIAGNOSTIC_PASSWORD',
  ]);
  if (!env.SUPABASE_URL && !env.VITE_SUPABASE_URL) {
    requireEnv(env, ['SUPABASE_URL']);
  }

  const email = env.SUPABASE_DIAGNOSTIC_EMAIL.trim().toLowerCase();
  const password = env.SUPABASE_DIAGNOSTIC_PASSWORD;
  const displayName = env.APP_DISPLAY_NAME || env.VITE_APP_DISPLAY_NAME || 'VINNX ERP';
  const adminName = env.SUPABASE_DIAGNOSTIC_NAME || `Administrador ${displayName}`;

  const authUser = await ensureAuthUser(env, email, password, adminName);
  await ensureAdminProfile(env, authUser, email, adminName);
  await ensureBranding(env);
  const createdAssets = await ensureStorageAssets(env);

  console.log(`Admin inicial criado/confirmado: ${email}`);
  console.log(`Branding inicial criado/confirmado: ${displayName}`);
  console.log(`Assets PWA/storage criados: ${createdAssets}`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
