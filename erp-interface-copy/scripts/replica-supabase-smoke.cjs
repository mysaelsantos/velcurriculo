const fs = require('node:fs');
const path = require('node:path');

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

function requireValue(value, label) {
  if (!value) throw new Error(`${label} ausente.`);
  return value;
}

async function main() {
  const env = envValues();
  const supabaseUrl = requireValue(env.SUPABASE_URL || env.VITE_SUPABASE_URL, 'SUPABASE_URL/VITE_SUPABASE_URL').replace(/\/+$/, '');
  const anonKey = requireValue(env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY, 'VITE_SUPABASE_ANON_KEY/SUPABASE_PUBLISHABLE_KEY');
  const serviceRoleKey = requireValue(env.SUPABASE_SERVICE_ROLE_KEY, 'SUPABASE_SERVICE_ROLE_KEY');
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
  };

  await requestJson(`${supabaseUrl}/rest/v1/app_settings?select=id,company&limit=1`, { headers });
  await requestJson(`${supabaseUrl}/rest/v1/users?select=id,email,role&limit=1`, { headers });
  await requestJson(`${supabaseUrl}/rest/v1/team_members?select=id,userId&limit=1`, { headers });

  const publicSettings = await requestJson(`${supabaseUrl}/rest/v1/store_settings?select=key,value&limit=1`, {
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
    },
  });
  if (!Array.isArray(publicSettings)) throw new Error('store_settings publico nao retornou uma lista.');

  if (env.SUPABASE_DIAGNOSTIC_EMAIL && env.SUPABASE_DIAGNOSTIC_PASSWORD) {
    const tokenPayload = await requestJson(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: env.SUPABASE_DIAGNOSTIC_EMAIL,
        password: env.SUPABASE_DIAGNOSTIC_PASSWORD,
      }),
    });
    const accessToken = requireValue(tokenPayload?.access_token, 'access_token diagnostico');
    const profile = await requestJson(
      `${supabaseUrl}/rest/v1/users?select=id,email,role&email=eq.${encodeURIComponent(env.SUPABASE_DIAGNOSTIC_EMAIL.toLowerCase())}&limit=1`,
      {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );
    const row = Array.isArray(profile) ? profile[0] : null;
    if (!row || row.role !== 'ADMIN') throw new Error('Usuario diagnostico nao possui perfil ADMIN em public.users.');
  }

  console.log('Supabase smoke OK.');
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
