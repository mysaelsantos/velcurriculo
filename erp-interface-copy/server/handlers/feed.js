// api/feed.js — Feed inteligente: Instagram, IA, campanhas e métricas

import crypto from 'node:crypto';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-v4-pro';
const REQUIRED_INSTAGRAM_SCOPE = 'instagram_business_basic';
const FEED_STAFF_ROLES = new Set(['ADMIN', 'MANAGER', 'SALES', 'SUPPORT', 'BARBER', 'ATTENDANT']);
const INSTAGRAM_CALLBACK_ACTION = 'instagram-callback';
const INSTAGRAM_CONFIG_ID = 'default';
const INTERNAL_FEED_ACTOR = 'internal:feed-secret';
const INSTAGRAM_SECRET_KEY_SETTING = 'instagram_config_encryption_key';
const INSTAGRAM_SECRET_KEY_VERSION = 'system-db-v1';
const ENV_INSTAGRAM_SECRET_KEY_VERSION = process.env.INSTAGRAM_CONFIG_ENCRYPTION_KEY_VERSION || 'env-v1';

function json(res, status, body) {
  res.status(status).json(body);
}

async function sbFetch(path, options = {}) {
  if (!SUPABASE_SERVICE_KEY) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured');
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  return response;
}

async function sbJson(path, options = {}) {
  const response = await sbFetch(path, options);
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Supabase ${response.status}: ${text}`);
  }
  if (response.status === 204) return null;
  return response.json();
}

async function sbOk(path, options = {}) {
  const response = await sbFetch(path, options);
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Supabase ${response.status}: ${text}`);
  }
  return response;
}

function feedSecretMatches(req) {
  return Boolean(req.headers['x-feed-secret'] && req.headers['x-feed-secret'] === process.env.FEED_API_SECRET);
}

async function requesterIdentity(req) {
  if (req._feedRequesterIdentity) return req._feedRequesterIdentity;
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.replace('Bearer ', '');
  const userResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_SERVICE_KEY, Authorization: `Bearer ${token}` },
  });
  if (!userResponse.ok) return null;
  const user = await userResponse.json();
  const staff = await sbJson(`users?email=eq.${encodeURIComponent(user.email)}&select=id,email,name,role&limit=1`);
  const profile = Array.isArray(staff) ? staff[0] : null;
  const identity = {
    authUserId: user.id || null,
    staffUserId: profile?.id || null,
    email: user.email || profile?.email || null,
    name: profile?.name || user.user_metadata?.name || null,
    role: String(profile?.role || '').toUpperCase(),
  };
  req._feedRequesterIdentity = identity;
  return identity;
}

async function requesterRole(req) {
  const identity = await requesterIdentity(req);
  return identity?.role || '';
}

async function verifyStaffJWT(req) {
  const role = await requesterRole(req);
  return FEED_STAFF_ROLES.has(role);
}

async function verifyAdminJWT(req) {
  const role = await requesterRole(req);
  return role === 'ADMIN';
}

async function canManageInstagramAppConfig(req) {
  if (feedSecretMatches(req)) return true;
  return (await requesterRole(req)) === 'ADMIN';
}

async function requireStaff(req, res) {
  if (feedSecretMatches(req)) return true;
  const ok = await verifyStaffJWT(req);
  if (!ok) json(res, 401, { error: 'Unauthorized' });
  return ok;
}

async function requireAdmin(req, res) {
  if (feedSecretMatches(req)) return true;
  const ok = await verifyAdminJWT(req);
  if (!ok) json(res, 403, { error: 'Forbidden' });
  return ok;
}

function oauthStateSecret() {
  return process.env.FEED_OAUTH_STATE_SECRET || process.env.FEED_API_SECRET || SUPABASE_SERVICE_KEY;
}

async function getStoredInstagramConfig() {
  try {
    return (await sbJson(`instagram_oauth_config?id=eq.${INSTAGRAM_CONFIG_ID}&select=*&limit=1`))?.[0] || null;
  } catch (error) {
    if (String(error.message || '').includes('instagram_oauth_config')) return null;
    throw error;
  }
}

function envInstagramConfig() {
  return {
    clientId: process.env.META_INSTAGRAM_APP_ID || process.env.INSTAGRAM_APP_ID || '',
    clientSecret: process.env.META_INSTAGRAM_APP_SECRET || process.env.INSTAGRAM_APP_SECRET || '',
    redirectUri: process.env.META_INSTAGRAM_REDIRECT_URI || process.env.INSTAGRAM_REDIRECT_URI || '',
    rawScope: process.env.META_INSTAGRAM_SCOPE || REQUIRED_INSTAGRAM_SCOPE,
  };
}

function fromBase64Url(value) {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64');
}

function toBase64Url(buffer) {
  return Buffer.from(buffer).toString('base64url');
}

function parseInstagramConfigEncryptionKey(raw, label = 'chave de criptografia do Instagram') {
  const value = String(raw || '').trim();
  if (!value) return null;
  const unprefixed = value.replace(/^base64:/i, '').replace(/^hex:/i, '');
  let key = null;
  if (/^(?:hex:)?[0-9a-f]{64}$/i.test(value) || /^[0-9a-f]{64}$/i.test(unprefixed)) {
    key = Buffer.from(unprefixed, 'hex');
  } else {
    key = fromBase64Url(unprefixed);
  }
  if (key.length !== 32) {
    const error = new Error(`${label} deve ter 32 bytes em base64url ou hex.`);
    error.statusCode = 500;
    throw error;
  }
  return key;
}

function envInstagramConfigEncryptionKey() {
  const raw = process.env.INSTAGRAM_CONFIG_ENCRYPTION_KEY || process.env.FEED_CONFIG_ENCRYPTION_KEY || '';
  const key = parseInstagramConfigEncryptionKey(raw, 'INSTAGRAM_CONFIG_ENCRYPTION_KEY');
  return key ? { key, version: ENV_INSTAGRAM_SECRET_KEY_VERSION, source: 'environment' } : null;
}

async function getPrivateSetting(key) {
  try {
    return (await sbJson(`app_private_settings?key=eq.${encodeURIComponent(key)}&select=key,value&limit=1`))?.[0] || null;
  } catch (error) {
    if (String(error.message || '').includes('app_private_settings')) {
      const missing = new Error('Tabela privada de configuracoes tecnicas ausente. Aplique a migration app_private_settings antes de salvar um novo App Secret.');
      missing.statusCode = 503;
      throw missing;
    }
    throw error;
  }
}

async function savePrivateSetting(key, value, description) {
  await sbOk('app_private_settings', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      key,
      value,
      description,
      updated_at: new Date().toISOString(),
    }),
  });
}

async function createPrivateSettingIfMissing(key, value, description) {
  try {
    await savePrivateSetting(key, value, description);
    return value;
  } catch (error) {
    if (!String(error.message || '').includes('Supabase 409')) throw error;
    const stored = await getPrivateSetting(key);
    if (!stored?.value) throw error;
    return stored.value;
  }
}

async function databaseInstagramConfigEncryptionKey({ create = false } = {}) {
  const stored = await getPrivateSetting(INSTAGRAM_SECRET_KEY_SETTING);
  if (stored?.value) {
    return {
      key: parseInstagramConfigEncryptionKey(stored.value, 'Chave tecnica do Instagram salva no sistema'),
      version: INSTAGRAM_SECRET_KEY_VERSION,
      source: 'system',
    };
  }
  if (!create) return null;
  const generated = crypto.randomBytes(32).toString('base64url');
  const value = await createPrivateSettingIfMissing(
    INSTAGRAM_SECRET_KEY_SETTING,
    generated,
    'Chave tecnica usada pelo backend para criptografar o App Secret do Instagram.'
  );
  return {
    key: parseInstagramConfigEncryptionKey(value, 'Chave tecnica do Instagram salva no sistema'),
    version: INSTAGRAM_SECRET_KEY_VERSION,
    source: 'system',
  };
}

async function instagramConfigEncryptionKey({ create = false, includeEnvFallback = true } = {}) {
  const systemKey = await databaseInstagramConfigEncryptionKey({ create });
  if (systemKey) return systemKey;
  if (includeEnvFallback) return envInstagramConfigEncryptionKey();
  return null;
}

async function requireInstagramConfigEncryptionKey() {
  const keyInfo = await instagramConfigEncryptionKey({ create: true });
  if (!keyInfo) {
    const error = new Error('Chave de criptografia do Instagram ausente. O sistema nao conseguiu gerar a configuracao tecnica automaticamente.');
    error.statusCode = 503;
    throw error;
  }
  return keyInfo;
}

async function encryptInstagramAppSecret(secret) {
  const keyInfo = await requireInstagramConfigEncryptionKey();
  const key = keyInfo.key;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    app_secret: '',
    app_secret_encrypted: toBase64Url(encrypted),
    app_secret_iv: toBase64Url(iv),
    app_secret_tag: toBase64Url(tag),
    app_secret_key_version: keyInfo.version,
    app_secret_encrypted_at: new Date().toISOString(),
  };
}

async function decryptInstagramAppSecret(row) {
  if (!row?.app_secret_encrypted) return row?.app_secret || '';
  let systemCandidate = null;
  try {
    systemCandidate = await instagramConfigEncryptionKey({ create: false, includeEnvFallback: false });
  } catch (error) {
    if (error.statusCode !== 503) throw error;
  }
  const candidates = [systemCandidate, envInstagramConfigEncryptionKey()].filter(Boolean);
  if (!candidates.length) {
    const error = new Error('Chave de criptografia do Instagram ausente no sistema.');
    error.statusCode = 503;
    throw error;
  }
  for (const candidate of candidates) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', candidate.key, fromBase64Url(row.app_secret_iv));
      decipher.setAuthTag(fromBase64Url(row.app_secret_tag));
      return Buffer.concat([
        decipher.update(fromBase64Url(row.app_secret_encrypted)),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      // Try the next candidate. This keeps backward compatibility with secrets
      // encrypted by an older environment-managed key.
    }
  }
  const error = new Error('Nao foi possivel descriptografar o App Secret do Instagram com as chaves configuradas.');
  error.statusCode = 500;
  throw error;
}

function instagramSecretStorage(existing, env) {
  if (existing?.app_secret_encrypted) return 'encrypted';
  if (existing?.app_secret) return 'legacy';
  if (env?.clientSecret) return 'environment';
  return 'missing';
}

async function instagramSecretWritePayload(existing, appSecret, appSecretInput) {
  if (!appSecret) {
    return {
      app_secret: '',
      app_secret_encrypted: null,
      app_secret_iv: null,
      app_secret_tag: null,
      app_secret_key_version: null,
      app_secret_encrypted_at: null,
    };
  }

  if (appSecretInput) return await encryptInstagramAppSecret(appSecret);
  if (existing?.app_secret_encrypted) return {};
  if (existing?.app_secret) return await encryptInstagramAppSecret(appSecret);
  return await encryptInstagramAppSecret(appSecret);
}

async function instagramConfig(req) {
  const stored = await getStoredInstagramConfig();
  const env = envInstagramConfig();
  const clientId = stored?.app_id || env.clientId;
  const clientSecret = stored ? ((await decryptInstagramAppSecret(stored)) || env.clientSecret) : env.clientSecret;
  const redirectUri = stored?.redirect_uri || env.redirectUri || expectedInstagramRedirectUri(req);
  const rawScope = stored?.scope || env.rawScope || REQUIRED_INSTAGRAM_SCOPE;
  const scopes = rawScope.split(/[\s,]+/).map((item) => item.trim()).filter(Boolean);
  const missingEnv = [
    !clientId && 'App ID',
    !clientSecret && 'App Secret',
    !redirectUri && 'URL de retorno',
  ].filter(Boolean);

  return {
    clientId,
    clientSecret,
    redirectUri,
    rawScope,
    scopes,
    missingEnv,
    configured: missingEnv.length === 0,
    source: stored ? 'database' : 'environment',
    hasStoredConfig: Boolean(stored),
    secretStorage: instagramSecretStorage(stored, env),
  };
}

function maskConfigValue(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (text.length <= 8) return `${text.slice(0, 2)}...${text.slice(-2)}`;
  return `${text.slice(0, 6)}...${text.slice(-4)}`;
}

function publicInstagramAppConfig(config, expectedRedirectUriValue, canManage = false) {
  const payload = {
    source: config.source,
    configured: config.configured,
    missingFields: config.missingEnv,
    appId: canManage ? config.clientId || '' : maskConfigValue(config.clientId),
    hasAppSecret: Boolean(config.clientSecret),
    redirectUri: config.redirectUri || '',
    expectedRedirectUri: expectedRedirectUriValue || '',
    scope: config.rawScope || REQUIRED_INSTAGRAM_SCOPE,
    scopes: config.scopes,
  };
  if (canManage) payload.secretStorage = config.secretStorage;
  return payload;
}

function normalizeConfigValue(value) {
  return String(value || '').trim();
}

function normalizeScopeValue(value) {
  const scopes = String(value || REQUIRED_INSTAGRAM_SCOPE)
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  return scopes.length ? Array.from(new Set(scopes)).sort().join(' ') : REQUIRED_INSTAGRAM_SCOPE;
}

function materialInstagramConfigChanges(previous, next) {
  const checks = [
    ['appId', normalizeConfigValue(previous.appId), normalizeConfigValue(next.appId)],
    ['appSecret', normalizeConfigValue(previous.appSecret), normalizeConfigValue(next.appSecret)],
    ['redirectUri', normalizeConfigValue(previous.redirectUri), normalizeConfigValue(next.redirectUri)],
    ['scope', normalizeScopeValue(previous.scope), normalizeScopeValue(next.scope)],
  ];
  return checks.filter(([, before, after]) => before !== after).map(([field]) => field);
}

function publicConfigAuditSnapshot(config) {
  return {
    app_id: normalizeConfigValue(config.appId),
    has_app_secret: Boolean(normalizeConfigValue(config.appSecret)),
    redirect_uri: normalizeConfigValue(config.redirectUri),
    scope: normalizeScopeValue(config.scope),
  };
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
}

async function instagramConfigAuditActor(req) {
  if (feedSecretMatches(req)) {
    return {
      actorId: INTERNAL_FEED_ACTOR,
      userId: null,
      email: null,
      role: 'INTERNAL',
      source: 'internal',
    };
  }
  const identity = await requesterIdentity(req);
  const actorId = identity?.staffUserId || identity?.authUserId || identity?.email || 'unknown';
  return {
    actorId,
    userId: isUuid(identity?.authUserId) ? identity.authUserId : null,
    email: identity?.email || null,
    role: identity?.role || null,
    source: 'admin_panel',
  };
}

async function recordInstagramConfigAudit(req, { previous, next, changedFields, requiresReconnect }) {
  const actor = await instagramConfigAuditActor(req);
  const oldConfig = publicConfigAuditSnapshot(previous);
  const newConfig = publicConfigAuditSnapshot(next);
  const metadata = {
    changed_fields: changedFields,
    requires_reconnect: requiresReconnect,
    old_config: oldConfig,
    new_config: newConfig,
  };

  await sbOk('instagram_oauth_config_audit', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      config_id: INSTAGRAM_CONFIG_ID,
      action: 'upsert',
      changed_fields: changedFields,
      requires_reconnect: requiresReconnect,
      old_config: oldConfig,
      new_config: newConfig,
      changed_by: actor.actorId,
      changed_by_email: actor.email,
      changed_by_role: actor.role,
      source: actor.source,
    }),
  });

  await sbOk('audit_logs', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      user_id: actor.userId,
      user_email: actor.email,
      action: 'instagram_oauth_config.upsert',
      table_name: 'instagram_oauth_config',
      record_id: INSTAGRAM_CONFIG_ID,
      old_data: oldConfig,
      new_data: metadata,
    }),
  });

  return actor;
}

async function saveInstagramAppConfig(req) {
  const existing = await getStoredInstagramConfig();
  const env = envInstagramConfig();
  const body = req.body || {};
  const existingSecret = existing ? await decryptInstagramAppSecret(existing) : '';
  const previous = {
    appId: existing?.app_id || env.clientId || '',
    appSecret: existingSecret || env.clientSecret || '',
    redirectUri: existing?.redirect_uri || env.redirectUri || expectedInstagramRedirectUri(req),
    scope: existing?.scope || env.rawScope || REQUIRED_INSTAGRAM_SCOPE,
  };
  const appId = String(body.appId || previous.appId || '').trim();
  const appSecretInput = typeof body.appSecret === 'string' ? body.appSecret.trim() : '';
  const appSecret = appSecretInput || previous.appSecret || '';
  const redirectUri = String(body.redirectUri || previous.redirectUri || expectedInstagramRedirectUri(req)).trim();
  const scope = String(body.scope || previous.scope || REQUIRED_INSTAGRAM_SCOPE).trim() || REQUIRED_INSTAGRAM_SCOPE;
  const changedFields = materialInstagramConfigChanges(previous, { appId, appSecret, redirectUri, scope });
  const requiresReconnect = changedFields.length > 0;

  const missing = [
    !appId && 'App ID',
    !appSecret && 'App Secret',
    !redirectUri && 'URL de retorno',
  ].filter(Boolean);
  if (missing.length) {
    const error = new Error(`Campos obrigatorios ausentes: ${missing.join(', ')}`);
    error.statusCode = 400;
    throw error;
  }

  const secretPayload = await instagramSecretWritePayload(existing, appSecret, appSecretInput);
  const configPayload = {
    id: INSTAGRAM_CONFIG_ID,
    app_id: appId,
    redirect_uri: redirectUri,
    scope,
    updated_at: new Date().toISOString(),
    updated_by: (await instagramConfigAuditActor(req)).actorId,
    ...secretPayload,
  };

  await sbOk('instagram_oauth_config?on_conflict=id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(configPayload),
  });

  if (requiresReconnect) {
    await disconnectInstagramConnections();
  }

  await recordInstagramConfigAudit(req, {
    previous,
    next: { appId, appSecret, redirectUri, scope },
    changedFields,
    requiresReconnect,
  });

  return {
    requiresReconnect,
    changedFields,
  };
}

function requestOrigin(req) {
  const forwardedProto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = forwardedProto || (process.env.VERCEL || process.env.NODE_ENV === 'production' ? 'https' : 'http');
  const forwardedHost = String(req.headers?.['x-forwarded-host'] || '').split(',')[0].trim();
  const host = forwardedHost || req.headers?.host || '';
  return host ? `${proto}://${host}` : '';
}

function toOrigin(value) {
  if (!value) return '';
  try {
    return new URL(String(value).split('/#/')[0]).origin;
  } catch {
    return '';
  }
}

function configuredAppOrigin(req) {
  const candidates = [
    process.env.VINNX_APP_URL,
    process.env.PUBLIC_SITE_URL,
    requestOrigin(req),
  ];
  for (const value of candidates) {
    const origin = toOrigin(value);
    if (origin) return origin;
  }
  return '';
}

function expectedInstagramRedirectUri(req) {
  const origin = configuredAppOrigin(req) || requestOrigin(req);
  return origin ? `${origin}/api/feed?action=${INSTAGRAM_CALLBACK_ACTION}` : '';
}

function publicInstagramConnection(connection) {
  if (!connection) return null;
  return {
    id: connection.id,
    provider: connection.provider,
    providerAccountId: connection.providerAccountId,
    username: connection.username,
    accountType: connection.accountType,
    status: connection.status,
    tokenExpiresAt: connection.tokenExpiresAt,
    lastSyncAt: connection.lastSyncAt,
    lastError: sanitizeExternalError(connection.lastError),
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt,
  };
}

function sanitizeExternalError(value) {
  if (!value) return '';
  return String(value)
    .replace(/(access_token=)[^&\s"]+/gi, '$1[redacted]')
    .replace(/("access_token"\s*:\s*")[^"]+/gi, '$1[redacted]')
    .replace(/(client_secret=)[^&\s"]+/gi, '$1[redacted]')
    .replace(/("client_secret"\s*:\s*")[^"]+/gi, '$1[redacted]')
    .slice(0, 1000);
}

function daysUntil(dateValue) {
  if (!dateValue) return null;
  const time = new Date(dateValue).getTime();
  if (!Number.isFinite(time)) return null;
  return Math.ceil((time - Date.now()) / (24 * 60 * 60 * 1000));
}

function check(key, label, status, detail = '') {
  return { key, label, status, detail };
}

function redirectToInstagramIntegration(req, res, params = {}) {
  const query = new URLSearchParams(params);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const origin = configuredAppOrigin(req);
  res.statusCode = 302;
  res.setHeader('Location', `${origin}/#/integracoes/instagram-feed${suffix}`);
  res.end();
}

async function readExternalError(response) {
  const contentType = response.headers?.get?.('content-type') || '';
  try {
    if (contentType.includes('application/json')) {
      const body = await response.json();
      return sanitizeExternalError(body?.error?.message || body?.error_description || body?.message || JSON.stringify(body));
    }
  } catch {
    return `HTTP ${response.status}`;
  }
  return sanitizeExternalError(await response.text().catch(() => `HTTP ${response.status}`));
}

function compactReason(reason, fallback) {
  const clean = String(reason || fallback || 'instagram_error').replace(/\s+/g, '_').replace(/[^\w.-]+/g, '').slice(0, 80);
  return clean || fallback;
}

async function upsertInstagramConnection(payload) {
  await sbOk('instagram_connections?on_conflict=providerAccountId', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({
      provider: 'instagram',
      ...payload,
      updatedAt: new Date().toISOString(),
    }),
  });
}

async function disconnectInstagramConnections(exceptProviderAccountId = '') {
  const exceptFilter = exceptProviderAccountId
    ? `&providerAccountId=neq.${encodeURIComponent(exceptProviderAccountId)}`
    : '';
  await sbOk(`instagram_connections?provider=eq.instagram${exceptFilter}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      status: 'disconnected',
      accessToken: null,
      tokenExpiresAt: null,
      lastError: null,
      updatedAt: new Date().toISOString(),
    }),
  });
}

function createOAuthState() {
  const secret = oauthStateSecret();
  if (!secret) throw new Error('FEED_OAUTH_STATE_SECRET or SUPABASE_SERVICE_ROLE_KEY is required for Instagram OAuth');
  const payload = Buffer.from(JSON.stringify({
    nonce: crypto.randomBytes(12).toString('hex'),
    ts: Date.now(),
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function verifyOAuthState(state) {
  const secret = oauthStateSecret();
  if (!secret || !state || typeof state !== 'string') return false;
  const [payload, signature] = state.split('.');
  if (!payload || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);
  if (expectedBuffer.length !== signatureBuffer.length || !crypto.timingSafeEqual(expectedBuffer, signatureBuffer)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Number.isFinite(data.ts) && Date.now() - data.ts < 10 * 60 * 1000;
  } catch {
    return false;
  }
}

function normalizeMediaType(mediaType) {
  const type = String(mediaType || '').toUpperCase();
  if (type.includes('VIDEO') || type.includes('REELS')) return 'video';
  if (type.includes('CAROUSEL')) return 'carousel';
  return 'image';
}

function shortCaption(caption = '') {
  const clean = String(caption || '').replace(/\s+/g, ' ').trim();
  return clean.length > 150 ? `${clean.slice(0, 147)}...` : clean;
}

function heuristicSuggestion({ caption = '', services = [], barbers = [] }) {
  const text = caption.toLowerCase();
  const categories = [
    ['flash', 'barba'],
    ['fine line', 'sobrancelha'],
    ['fineline', 'sobrancelha'],
    ['colorida', 'quimica'],
    ['colorido', 'quimica'],
    ['tattoo', 'corte'],
    ['tatuagem', 'corte'],
    ['plano', 'promocao'],
    ['promo', 'promocao'],
    ['transform', 'transformacao'],
    ['cover', 'transformacao'],
    ['retoque', 'transformacao'],
  ];
  const category = categories.find(([needle]) => text.includes(needle))?.[1] || 'geral';
  const service = services.find((item) => text.includes(String(item.name || '').toLowerCase()));
  const barber = barbers.find((item) => text.includes(String(item.name || '').split(' ')[0].toLowerCase()));
  return {
    category,
    serviceId: service?.id || null,
    barberId: barber?.id || null,
    unitId: null,
    ctaLabel: category === 'promocao' ? 'Aproveitar promoção' : 'Enviar minha ideia',
    shortCaption: shortCaption(caption),
    tags: [category].filter(Boolean),
    confidence: service || barber ? 0.72 : 0.45,
    campaign: {
      title: category === 'promocao' ? 'Nova promoção disponível' : 'Novo projeto no estúdio',
      body: shortCaption(caption) || 'Veja a novidade e envie sua ideia pelo app.',
      segment: { segment: 'clients' },
    },
  };
}

async function callDeepSeek(payload) {
  if (!process.env.DEEPSEEK_API_KEY) return null;
  const response = await fetch(process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: DEEPSEEK_MODEL,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'Voce classifica posts de um estudio de tattoo para um app de agendamento. Responda apenas JSON valido.',
        },
        {
          role: 'user',
          content: JSON.stringify({
            task: 'Classifique o post e sugira CTA, sessao/projeto, profissional, unidade, tags e campanha push.',
            expectedShape: {
              category: 'corte|barba|transformacao|promocao|plano|sobrancelha|quimica|geral (use corte=tattoo, barba=flash, sobrancelha=fine line, quimica=colorida)',
              serviceId: 'id ou null',
              barberId: 'id ou null',
              unitId: 'id ou null',
              ctaLabel: 'texto curto',
              shortCaption: 'ate 150 caracteres',
              tags: ['tag'],
              confidence: 0.0,
              campaign: { title: 'string', body: 'string', segment: { segment: 'clients' } },
            },
            ...payload,
          }),
        },
      ],
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`DeepSeek ${response.status}: ${text}`);
  }
  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content || '{}';
  return JSON.parse(content);
}

async function suggestForPost(post) {
  const [services, barbers] = await Promise.all([
    sbJson('services?select=id,name,active&active=eq.true'),
    sbJson('users?select=id,name,role&role=eq.BARBER'),
  ]);
  const basePayload = { post, services, barbers };
  let response = null;
  try {
    response = await callDeepSeek(basePayload);
  } catch (error) {
    console.warn('[feed/ai] DeepSeek failed; using heuristic:', error.message);
  }
  return response || heuristicSuggestion({ caption: post.caption || '', services, barbers });
}

async function applySuggestion(postId, suggestion, source = 'ai') {
  const confidence = Math.max(0, Math.min(1, Number(suggestion.confidence || 0)));
  await sbOk(`feed_posts?id=eq.${encodeURIComponent(postId)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      category: suggestion.category || 'geral',
      shortCaption: suggestion.shortCaption || null,
      ctaLabel: suggestion.ctaLabel || 'Agendar esse estilo',
      aiConfidence: confidence,
      aiTags: suggestion.tags || [],
      updatedAt: new Date().toISOString(),
    }),
  });

  if (confidence >= 0.6 && (suggestion.serviceId || suggestion.barberId || suggestion.unitId)) {
    await sbOk(`feed_post_mappings?postId=eq.${encodeURIComponent(postId)}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=minimal' },
    });
    await sbOk('feed_post_mappings', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        postId,
        serviceId: suggestion.serviceId || null,
        barberId: suggestion.barberId || null,
        unitId: suggestion.unitId || null,
        confidence,
        source,
        updatedAt: new Date().toISOString(),
      }),
    });
  }

  const aiRows = await sbJson('ai_feed_suggestions', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      postId,
      provider: 'deepseek',
      model: DEEPSEEK_MODEL,
      prompt: 'feed-post-classification',
      response: suggestion,
      confidence,
      status: confidence >= 0.6 ? 'auto_applied' : 'draft',
    }),
  });

  const aiSuggestionId = aiRows?.[0]?.id;
  if (suggestion.campaign?.title) {
    await sbOk('feed_campaign_drafts', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        postId,
        aiSuggestionId: aiSuggestionId || null,
        title: suggestion.campaign.title,
        body: suggestion.campaign.body || '',
        imageUrl: null,
        segment: suggestion.campaign.segment || { segment: 'clients' },
      }),
    });
  }
  return { suggestion, aiSuggestionId };
}

async function handleSuggest(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!(await requireStaff(req, res))) return;
  const { postId, post } = req.body || {};
  const sourcePost = postId
    ? (await sbJson(`feed_posts?id=eq.${encodeURIComponent(postId)}&select=*&limit=1`))?.[0]
    : post;
  if (!sourcePost) return json(res, 404, { error: 'Post not found' });
  const suggestion = await suggestForPost(sourcePost);
  const result = postId ? await applySuggestion(postId, suggestion) : { suggestion };
  return json(res, 200, result);
}

async function handleInstagramAuthUrl(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
  if (!(await requireStaff(req, res))) return;
  const config = await instagramConfig(req);
  if (!config.configured) {
    return json(res, 400, {
      error: 'Credenciais do Instagram nao configuradas no painel admin.',
      missingEnv: config.missingEnv,
      expectedRedirectUri: expectedInstagramRedirectUri(req),
    });
  }
  const scope = encodeURIComponent(config.rawScope);
  const state = createOAuthState();
  const url = `https://www.instagram.com/oauth/authorize?enable_fb_login=0&force_authentication=1&client_id=${encodeURIComponent(config.clientId)}&redirect_uri=${encodeURIComponent(config.redirectUri)}&response_type=code&scope=${scope}&state=${encodeURIComponent(state)}`;
  return json(res, 200, { url });
}

async function handleInstagramStatus(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
  if (!(await requireStaff(req, res))) return;

  const validate = ['1', 'true', 'yes'].includes(String(req.query?.validate || '').toLowerCase());
  const config = await instagramConfig(req);
  const expectedRedirect = expectedInstagramRedirectUri(req);
  let dbError = '';
  let connection = null;
  try {
    connection = (await sbJson('instagram_connections?select=*&order=updatedAt.desc&limit=1'))?.[0] || null;
  } catch (error) {
    dbError = error.message;
  }

  const tokenDaysLeft = daysUntil(connection?.tokenExpiresAt);
  const tokenExpired = tokenDaysLeft !== null && tokenDaysLeft <= 0;
  const tokenExpiringSoon = tokenDaysLeft !== null && tokenDaysLeft > 0 && tokenDaysLeft <= 7;
  let profile = null;
  let mediaPreview = [];
  let validationError = '';
  let mediaError = '';
  let tokenCheckedAt = null;

  if (validate && connection?.accessToken) {
    tokenCheckedAt = new Date().toISOString();
    const profileRes = await fetch(`https://graph.instagram.com/me?fields=id,username,account_type,media_count&access_token=${encodeURIComponent(connection.accessToken)}`);
    if (profileRes.ok) {
      profile = await profileRes.json();
      const fields = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp';
      const mediaRes = await fetch(`https://graph.instagram.com/me/media?fields=${encodeURIComponent(fields)}&limit=6&access_token=${encodeURIComponent(connection.accessToken)}`);
      if (mediaRes.ok) {
        const mediaPayload = await mediaRes.json();
        mediaPreview = (mediaPayload.data || []).map((item) => ({
          id: item.id,
          mediaType: item.media_type,
          mediaUrl: item.media_url || item.thumbnail_url || null,
          thumbnailUrl: item.thumbnail_url || item.media_url || null,
          permalink: item.permalink || null,
          timestamp: item.timestamp || null,
        }));
      } else {
        mediaError = sanitizeExternalError(await mediaRes.text());
      }

      await sbOk(`instagram_connections?id=eq.${encodeURIComponent(connection.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          providerAccountId: String(profile.id || connection.providerAccountId || ''),
          username: profile.username || connection.username || null,
          accountType: String(profile.account_type || connection.accountType || 'business').toLowerCase(),
          status: 'connected',
          lastError: mediaError || null,
          metadata: { rawMe: profile, tokenCheckedAt },
          updatedAt: new Date().toISOString(),
        }),
      });
      connection = { ...connection, username: profile.username || connection.username, accountType: String(profile.account_type || connection.accountType || 'business').toLowerCase(), status: 'connected', lastError: mediaError || null, updatedAt: new Date().toISOString() };
    } else {
      validationError = sanitizeExternalError(await profileRes.text());
      await sbOk(`instagram_connections?id=eq.${encodeURIComponent(connection.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ status: 'error', lastError: validationError, updatedAt: new Date().toISOString() }),
      });
      connection = { ...connection, status: 'error', lastError: validationError, updatedAt: new Date().toISOString() };
    }
  }

  const checks = [
    check(
      'environment',
      'Credenciais Meta',
      config.configured && !dbError ? 'pass' : 'fail',
      dbError || (config.configured ? `Credenciais configuradas no ${config.source === 'database' ? 'painel admin' : 'ambiente'}.` : `Faltando: ${config.missingEnv.join(', ')}`)
    ),
    check(
      'redirect',
      'URL de retorno',
      config.redirectUri ? (config.redirectUri === expectedRedirect ? 'pass' : 'warning') : 'fail',
      config.redirectUri
        ? (config.redirectUri === expectedRedirect ? config.redirectUri : `Configurada: ${config.redirectUri}. Esperada neste ambiente: ${expectedRedirect || 'indisponivel'}.`)
        : `Configure a URL de retorno no painel admin como ${expectedRedirect || 'a URL publica de /api/feed?action=instagram-callback'}.`
    ),
    check(
      'scope',
      'Permissao de leitura',
      config.scopes.includes(REQUIRED_INSTAGRAM_SCOPE) ? 'pass' : 'warning',
      config.scopes.length ? config.scopes.join(', ') : REQUIRED_INSTAGRAM_SCOPE
    ),
    check(
      'connection',
      'Conta conectada',
      connection?.status === 'connected' ? 'pass' : (connection ? 'warning' : 'fail'),
      connection?.username ? `@${connection.username}` : (connection?.lastError || 'Nenhuma conta conectada.')
    ),
    check(
      'token',
      'Token de acesso',
      !connection?.accessToken ? 'fail' : validationError || tokenExpired ? 'fail' : tokenExpiringSoon ? 'warning' : validate ? 'pass' : 'idle',
      validationError || (tokenDaysLeft === null ? (connection?.accessToken ? 'Token armazenado; validade nao informada.' : 'Token ausente.') : `${tokenDaysLeft} dia(s) ate expirar.`)
    ),
    check(
      'media',
      'Leitura de midia',
      !connection?.accessToken ? 'idle' : mediaError ? 'warning' : validate && profile ? (mediaPreview.length > 0 ? 'pass' : 'warning') : 'idle',
      mediaError || (validate && profile ? (mediaPreview.length > 0 ? `${mediaPreview.length} item(ns) lidos no teste.` : 'Conexao valida, mas nenhuma midia foi retornada no teste.') : 'Execute a validacao para testar /me/media.')
    ),
  ];

  const failed = checks.some((item) => item.status === 'fail');
  const canManageAppConfig = await canManageInstagramAppConfig(req);
  return json(res, 200, {
    ok: !failed && connection?.status === 'connected',
    configured: config.configured && !dbError,
    canManageAppConfig,
    appConfig: publicInstagramAppConfig(config, expectedRedirect, canManageAppConfig),
    connected: connection?.status === 'connected',
    validate,
    missingEnv: config.missingEnv,
    expectedRedirectUri: expectedRedirect,
    requiredScope: REQUIRED_INSTAGRAM_SCOPE,
    scopes: config.scopes,
    redirectUri: config.redirectUri || null,
    connection: publicInstagramConnection(connection),
    tokenDaysLeft,
    tokenCheckedAt,
    profile,
    mediaPreview,
    checks,
  });
}

async function handleInstagramCallback(req, res) {
  const oauthError = req.query?.error_description || req.query?.error_reason || req.query?.error;
  if (oauthError) {
    return redirectToInstagramIntegration(req, res, { instagram: 'error', reason: compactReason(oauthError, 'oauth_denied') });
  }
  const code = req.query?.code || req.body?.code;
  const state = req.query?.state || req.body?.state;
  if (!code) return redirectToInstagramIntegration(req, res, { instagram: 'error', reason: 'missing_code' });
  if (!verifyOAuthState(state)) return redirectToInstagramIntegration(req, res, { instagram: 'error', reason: 'invalid_state' });
  const config = await instagramConfig(req);
  if (!config.configured) return redirectToInstagramIntegration(req, res, { instagram: 'error', reason: 'missing_env' });

  const tokenRes = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: 'authorization_code',
      redirect_uri: config.redirectUri,
      code,
    }),
  });
  if (!tokenRes.ok) {
    const detail = await readExternalError(tokenRes);
    console.warn('[feed/instagram-callback] token exchange failed:', detail);
    return redirectToInstagramIntegration(req, res, { instagram: 'error', reason: `token_exchange_failed_${tokenRes.status}` });
  }
  const token = await tokenRes.json();

  const longRes = await fetch(`https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(config.clientSecret)}&access_token=${encodeURIComponent(token.access_token)}`);
  if (!longRes.ok) {
    const detail = await readExternalError(longRes);
    console.warn('[feed/instagram-callback] long token exchange failed:', detail);
    return redirectToInstagramIntegration(req, res, { instagram: 'error', reason: `long_token_exchange_failed_${longRes.status}` });
  }
  const longToken = await longRes.json();
  const accessToken = longToken.access_token || token.access_token;
  if (!accessToken) return redirectToInstagramIntegration(req, res, { instagram: 'error', reason: 'missing_access_token' });

  const meRes = await fetch(`https://graph.instagram.com/me?fields=id,username,account_type&access_token=${encodeURIComponent(accessToken)}`);
  const me = meRes.ok ? await meRes.json() : { id: token.user_id };
  const expiresIn = Number(longToken.expires_in || 0);
  const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;
  const providerAccountId = String(me.id || token.user_id || '');
  if (!providerAccountId) return redirectToInstagramIntegration(req, res, { instagram: 'error', reason: 'missing_instagram_account_id' });

  if (!meRes.ok) {
    const detail = await readExternalError(meRes);
    console.warn('[feed/instagram-callback] profile lookup failed:', detail);
    return redirectToInstagramIntegration(req, res, { instagram: 'error', reason: `profile_lookup_failed_${meRes.status}` });
  }

  await upsertInstagramConnection({
    providerAccountId,
    username: me.username || null,
    accountType: String(me.account_type || 'business').toLowerCase(),
    accessToken,
    tokenExpiresAt: expiresAt,
    status: 'connected',
    lastError: null,
    metadata: { rawMe: me },
  });
  await disconnectInstagramConnections(providerAccountId);

  res.statusCode = 302;
  res.setHeader('Location', `${configuredAppOrigin(req)}/#/integracoes/instagram-feed?instagram=connected`);
  res.end();
}

async function handleInstagramDisconnect(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!(await requireStaff(req, res))) return;
  await disconnectInstagramConnections();
  return json(res, 200, { ok: true });
}

async function handleInstagramAppConfig(req, res) {
  if (!(await requireAdmin(req, res))) return;
  if (req.method === 'GET') {
    const expectedRedirect = expectedInstagramRedirectUri(req);
    const config = await instagramConfig(req);
    return json(res, 200, publicInstagramAppConfig(config, expectedRedirect, true));
  }
  if (req.method === 'POST') {
    const saveResult = await saveInstagramAppConfig(req);
    const expectedRedirect = expectedInstagramRedirectUri(req);
    const config = await instagramConfig(req);
    return json(res, 200, { ok: true, ...saveResult, config: publicInstagramAppConfig(config, expectedRedirect, true) });
  }
  return json(res, 405, { error: 'Method not allowed' });
}

async function upsertInstagramMedia(media) {
  const type = normalizeMediaType(media.media_type);
  const rows = await sbJson('feed_posts?on_conflict=instagramMediaId', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({
      source: 'instagram',
      instagramMediaId: media.id,
      type,
      status: 'published',
      caption: media.caption || '',
      shortCaption: shortCaption(media.caption || ''),
      permalink: media.permalink || null,
      mediaUrl: media.media_url || media.thumbnail_url || null,
      thumbnailUrl: media.thumbnail_url || media.media_url || null,
      publishedAt: media.timestamp || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
  });
  const post = rows?.[0];
  if (!post?.id) return null;

  const mediaItems = media.children?.data?.length ? media.children.data : [media];
  await sbOk(`feed_post_media?postId=eq.${encodeURIComponent(post.id)}`, { method: 'DELETE' });
  const mediaRows = mediaItems
    .map((item, index) => ({
      postId: post.id,
      mediaType: normalizeMediaType(item.media_type) === 'video' ? 'video' : 'image',
      url: item.media_url || item.thumbnail_url,
      thumbnailUrl: item.thumbnail_url || item.media_url || null,
      position: index,
    }))
    .filter((item) => item.url);
  if (mediaRows.length) {
    await sbOk('feed_post_media', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(mediaRows),
    });
  }
  return post;
}

async function handleInstagramSync(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!(await requireStaff(req, res))) return;
  const connection = (await sbJson('instagram_connections?status=eq.connected&select=*&order=updatedAt.desc&limit=1'))?.[0];
  if (!connection?.accessToken) return json(res, 400, { error: 'Instagram is not connected' });

  const fields = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{id,media_type,media_url,thumbnail_url}';
  const igRes = await fetch(`https://graph.instagram.com/me/media?fields=${encodeURIComponent(fields)}&limit=25&access_token=${encodeURIComponent(connection.accessToken)}`);
  if (!igRes.ok) {
    const detail = sanitizeExternalError(await igRes.text());
    await sbOk(`instagram_connections?id=eq.${connection.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'error', lastError: detail, updatedAt: new Date().toISOString() }),
    });
    return json(res, 502, { error: 'Instagram sync failed', detail });
  }
  const payload = await igRes.json();
  const synced = [];
  for (const media of payload.data || []) {
    const post = await upsertInstagramMedia(media);
    if (post) {
      synced.push(post.id);
      if (post.aiEnabled !== false) {
        const suggestion = await suggestForPost({ ...post, caption: media.caption || post.caption || '' });
        await applySuggestion(post.id, suggestion);
      }
    }
  }
  await sbOk(`instagram_connections?id=eq.${connection.id}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'connected', lastSyncAt: new Date().toISOString(), lastError: null, updatedAt: new Date().toISOString() }),
  });
  return json(res, 200, { ok: true, synced: synced.length, postIds: synced });
}

async function handleApproveCampaign(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!(await requireStaff(req, res))) return;
  const { campaignId } = req.body || {};
  if (!campaignId) return json(res, 400, { error: 'campaignId is required' });
  const campaign = (await sbJson(`feed_campaign_drafts?id=eq.${encodeURIComponent(campaignId)}&select=*&limit=1`))?.[0];
  if (!campaign) return json(res, 404, { error: 'Campaign not found' });

  const origin = req.headers.origin || `https://${req.headers.host}`;
  const pushRes = await fetch(`${origin}/api/push?action=broadcast`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.PUSH_API_SECRET ? { 'x-push-secret': process.env.PUSH_API_SECRET } : {}),
      ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}),
    },
    body: JSON.stringify({
      title: campaign.title,
      body: campaign.body || '',
      image: campaign.imageUrl || undefined,
      url: '/#/site?tab=feed',
      segment: campaign.segment?.segment || 'clients',
      filterCriteria: campaign.segment?.filterCriteria || undefined,
      persistInbox: true,
    }),
  });
  const pushBody = pushRes.ok ? await pushRes.json() : { error: await pushRes.text() };
  if (!pushRes.ok) return json(res, 502, { error: 'Push send failed', detail: pushBody });
  await sbOk(`feed_campaign_drafts?id=eq.${campaignId}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'sent', sentAt: new Date().toISOString(), updatedAt: new Date().toISOString() }),
  });
  return json(res, 200, { ok: true, push: pushBody });
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  const action = req.query?.action;
  try {
    if (action === 'ai-suggest') return await handleSuggest(req, res);
    if (action === 'instagram-auth-url') return await handleInstagramAuthUrl(req, res);
    if (action === 'instagram-config') return await handleInstagramAppConfig(req, res);
    if (action === 'instagram-status') return await handleInstagramStatus(req, res);
    if (action === 'instagram-callback') return await handleInstagramCallback(req, res);
    if (action === 'instagram-disconnect') return await handleInstagramDisconnect(req, res);
    if (action === 'instagram-sync') return await handleInstagramSync(req, res);
    if (action === 'approve-campaign') return await handleApproveCampaign(req, res);
    return json(res, 400, { error: 'Invalid action', valid: ['ai-suggest', 'instagram-auth-url', 'instagram-config', 'instagram-status', 'instagram-callback', 'instagram-disconnect', 'instagram-sync', 'approve-campaign'] });
  } catch (error) {
    console.error(`[feed/${action}]`, error);
    return json(res, error.statusCode || 500, { error: error.message });
  }
}
