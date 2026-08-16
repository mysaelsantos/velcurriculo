const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');

const DEFAULT_TARGET = ['production', 'preview', 'development'];
const SENSITIVE_KEYS = new Set([
  'SUPABASE_SERVICE_ROLE_KEY',
  'DATABASE_URL',
  'DIRECT_URL',
  'CRON_SECRET',
  'PUSH_API_SECRET',
  'INTERNAL_API_SECRET',
  'VAPID_PRIVATE_KEY',
  'ASAAS_API_KEY',
  'FOCUSNFE_API_KEY',
  'FOCUSNFE_WEBHOOK_SECRET',
  'RESEND_API_KEY',
  'SENDGRID_API_KEY',
  'DEEPSEEK_API_KEY',
  'FEED_API_SECRET',
  'FEED_OAUTH_STATE_SECRET',
  'GEMINI_API_KEY',
  'META_INSTAGRAM_APP_SECRET',
  'INSTAGRAM_APP_SECRET',
  'SUPABASE_DIAGNOSTIC_PASSWORD',
]);
const ENV_KEYS = [
  'VITE_APP_DISPLAY_NAME',
  'VITE_APP_SHORT_NAME',
  'APP_DISPLAY_NAME',
  'APP_SHORT_NAME',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'DATABASE_URL',
  'DIRECT_URL',
  'VINNX_APP_URL',
  'PUBLIC_SITE_URL',
  'VITE_API_BASE_URL',
  'CORS_ORIGINS',
  'CRON_SECRET',
  'PUSH_API_SECRET',
  'INTERNAL_API_SECRET',
  'VAPID_PUBLIC_KEY',
  'VITE_VAPID_PUBLIC_KEY',
  'VAPID_PRIVATE_KEY',
  'ASAAS_API_KEY',
  'ASAAS_ENVIRONMENT',
  'FOCUSNFE_API_KEY',
  'FOCUSNFE_WEBHOOK_SECRET',
  'FISCAL_EMAIL_FROM',
  'FISCAL_EMAIL_FROM_NAME',
  'RESEND_API_KEY',
  'SENDGRID_API_KEY',
  'FEED_API_SECRET',
  'FEED_OAUTH_STATE_SECRET',
  'DEEPSEEK_API_KEY',
  'DEEPSEEK_BASE_URL',
  'DEEPSEEK_MODEL',
  'GEMINI_API_KEY',
  'META_INSTAGRAM_APP_ID',
  'META_INSTAGRAM_APP_SECRET',
  'META_INSTAGRAM_REDIRECT_URI',
  'META_INSTAGRAM_SCOPE',
  'INSTAGRAM_APP_ID',
  'INSTAGRAM_APP_SECRET',
  'INSTAGRAM_REDIRECT_URI',
  'SUPABASE_DIAGNOSTIC_EMAIL',
  'SUPABASE_DIAGNOSTIC_PASSWORD',
];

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

function readConfig() {
  const root = process.cwd();
  const env = {
    ...loadEnvFile(path.join(root, '.env')),
    ...loadEnvFile(path.join(root, '.env.local')),
    ...process.env,
  };
  if (env.VAPID_PUBLIC_KEY && !env.VITE_VAPID_PUBLIC_KEY) env.VITE_VAPID_PUBLIC_KEY = env.VAPID_PUBLIC_KEY;
  if (env.VITE_SUPABASE_ANON_KEY && !env.SUPABASE_PUBLISHABLE_KEY) env.SUPABASE_PUBLISHABLE_KEY = env.VITE_SUPABASE_ANON_KEY;
  return {
    token: env.VERCEL_TOKEN,
    projectId: env.VERCEL_PROJECT_ID,
    teamId: env.VERCEL_TEAM_ID || env.VERCEL_ORG_ID,
    values: env,
  };
}

function apiReq(token, method, requestPath, body) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'api.vercel.com',
      port: 443,
      path: requestPath,
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
    };
    const req = https.request(options, (resp) => {
      let data = '';
      resp.on('data', (c) => (data += c));
      resp.on('end', () => {
        try { resolve({ status: resp.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: resp.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function main() {
  const { token, projectId, teamId, values } = readConfig();
  if (!token || !projectId) {
    console.error('Configure VERCEL_TOKEN e VERCEL_PROJECT_ID no ambiente antes de rodar este script.');
    process.exit(1);
  }

  const query = new URLSearchParams({ upsert: 'true' });
  if (teamId) query.set('teamId', teamId);
  const envVars = ENV_KEYS
    .filter((key) => values[key])
    .map((key) => ({
      key,
      value: values[key],
      type: SENSITIVE_KEYS.has(key) ? 'sensitive' : 'plain',
      target: DEFAULT_TARGET,
    }));

  if (!envVars.length) {
    console.error('Nenhuma variavel conhecida encontrada em .env/.env.local/process.env para sincronizar.');
    process.exit(1);
  }

  console.log('=== Sincronizando env vars na Vercel ===\n');
  const failures = [];
  for (const v of envVars) {
    const r = await apiReq(token, 'POST', `/v10/projects/${projectId}/env?${query.toString()}`, [v]);
    const failed = Array.isArray(r.body?.failed) && r.body.failed.length > 0;
    const ok = (r.status === 200 || r.status === 201) && !failed;
    console.log('UPSERT', v.key, '->', ok ? 'OK' : ('ERRO ' + r.status + ' ' + JSON.stringify(r.body)));
    if (!ok) {
      failures.push(v.key);
    }
  }

  if (failures.length) {
    console.error(`\nFalha ao sincronizar ${failures.length} variavel(is): ${failures.join(', ')}`);
    process.exit(1);
  }

  console.log(`\n=== Concluido: ${envVars.length} variaveis sincronizadas ===`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
