const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) args[key] = true;
    else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function shellQuote(value) {
  const text = String(value);
  if (/^[A-Za-z0-9_./:=@-]+$/.test(text)) return text;
  return `"${text.replace(/"/g, '\\"')}"`;
}

function run(command, args, options = {}) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const executable = process.platform === 'win32' ? 'cmd.exe' : command;
  const finalArgs = process.platform === 'win32'
    ? ['/d', '/s', '/c', [command, ...args].map(shellQuote).join(' ')]
    : args;
  const result = spawnSync(executable, finalArgs, { stdio: 'inherit', ...options });
  return result.status === 0;
}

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

function unique(values) {
  return values.filter(Boolean).filter((value, index, array) => array.indexOf(value) === index);
}

function request(url, options = {}) {
  return new Promise((resolve) => {
    const parsed = new URL(url);
    const lib = parsed.protocol === 'https:' ? https : http;
    const body = options.body === undefined ? null : JSON.stringify(options.body);
    const req = lib.request(parsed, {
      method: options.method || 'GET',
      timeout: 15000,
      headers: {
        ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}),
        ...(options.headers || {}),
      },
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk.toString(); });
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 400, status: res.statusCode, body: data }));
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, status: 'timeout', body: '' });
    });
    req.on('error', (error) => resolve({ ok: false, status: 'error', body: error.message }));
    if (body) req.write(body);
    req.end();
  });
}

function printResult(label, res) {
  console.log(`${label} -> ${res.status}`);
}

async function verifyUrls(baseUrl, { strict = false, profile = 'standard' } = {}) {
  const env = envValues();
  const base = baseUrl.replace(/\/+$/, '');
  const failures = [];
  const cronSecrets = unique([env.PUSH_API_SECRET, env.CRON_SECRET]);
  const internalSecrets = unique([env.INTERNAL_API_SECRET]);

  const publicPaths = ['/', '/api/manifest', '/barber-manifest.webmanifest', '/api/barber-manifest'];
  for (const item of publicPaths) {
    const res = await request(`${base}${item}`);
    printResult(`${item} publico`, res);
    if (!res.ok) failures.push(`${item} publico`);
    if (item.includes('manifest') && res.ok) {
      try {
        const parsed = JSON.parse(res.body);
        if (!parsed.name || !Array.isArray(parsed.icons)) failures.push(`${item} manifest incompleto`);
      } catch {
        if (item.startsWith('/api/')) failures.push(`${item} manifest invalido`);
      }
    }
  }

  const protectedNoSecret = [
    { path: '/api/billing-health', method: 'GET' },
    { path: '/api/subscription-cron', method: 'GET' },
    { path: '/api/subscription-reconcile', method: 'GET' },
    { path: '/api/push-cron', method: 'GET' },
    { path: '/api/fiscal-reconcile', method: 'GET' },
    { path: '/api/fiscal-emit', method: 'POST', body: {} },
    { path: '/api/send-fiscal-email', method: 'POST', body: {} },
    { path: '/api/push-send', method: 'POST', body: {} },
    { path: '/api/push-broadcast', method: 'POST', body: {} },
  ];

  for (const item of protectedNoSecret) {
    const res = await request(`${base}${item.path}`, { method: item.method, body: item.body });
    printResult(`${item.path} sem segredo`, res);
    if (res.status !== 401) failures.push(`${item.path} sem segredo esperado 401`);
  }

  if (!cronSecrets.length) {
    failures.push('CRON_SECRET/PUSH_API_SECRET ausente para smoke autenticado');
  } else {
    let authenticated = false;
    let lastStatus = null;
    for (const secret of cronSecrets) {
      const res = await request(`${base}/api/billing-health`, { headers: { Authorization: `Bearer ${secret}` } });
      lastStatus = res.status;
      if (res.ok) {
        authenticated = true;
        break;
      }
      if (profile === 'production' && res.status === 500) {
        failures.push('/api/billing-health com segredo retornou 500; production exige Supabase real, service role valida e schema aplicado');
      }
    }
    console.log(`/api/billing-health com segredo -> ${authenticated ? 200 : lastStatus}`);
    if (!authenticated) failures.push('/api/billing-health com segredo');
  }

  if (!internalSecrets.length) {
    failures.push('INTERNAL_API_SECRET ausente para smoke fiscal autenticado');
  } else {
    const internalSecret = internalSecrets[0];
    const fiscalEmit = await request(`${base}/api/fiscal-emit`, {
      method: 'POST',
      headers: { 'x-internal-secret': internalSecret },
      body: {},
    });
    printResult('/api/fiscal-emit com segredo e payload invalido', fiscalEmit);
    if (fiscalEmit.status === 401 || fiscalEmit.status === 403 || String(fiscalEmit.status).startsWith('5')) {
      failures.push('/api/fiscal-emit com segredo deveria passar auth e falhar controlado');
    }

    const fiscalEmail = await request(`${base}/api/send-fiscal-email`, {
      method: 'POST',
      headers: { 'x-internal-secret': internalSecret },
      body: {},
    });
    printResult('/api/send-fiscal-email com segredo e payload invalido', fiscalEmail);
    if (fiscalEmail.status === 401 || fiscalEmail.status === 403 || String(fiscalEmail.status).startsWith('5')) {
      failures.push('/api/send-fiscal-email com segredo deveria passar auth e falhar controlado');
    }
  }

  if (cronSecrets.length) {
    const pushSecret = cronSecrets[0];
    const pushSend = await request(`${base}/api/push-send`, {
      method: 'POST',
      headers: { 'x-push-secret': pushSecret },
      body: {},
    });
    printResult('/api/push-send com segredo e payload invalido', pushSend);
    if (pushSend.status === 401 || pushSend.status === 403 || String(pushSend.status).startsWith('5')) {
      failures.push('/api/push-send com segredo deveria falhar controlado');
    }
  }

  if (strict && failures.length) return failures;
  return failures;
}

async function main() {
  const args = parseArgs(process.argv);
  const failures = [];
  const profile = args.profile || 'standard';
  const strict = Boolean(args.strict) || profile === 'production';

  if (!['standard', 'production'].includes(profile)) {
    failures.push(`profile invalido: ${profile}. Use standard ou production.`);
  }
  if (profile === 'production') {
    const env = envValues();
    if (args['skip-supabase']) failures.push('production nao permite --skip-supabase');
    if (args['skip-browser']) failures.push('production nao permite --skip-browser');
    if (!env.SUPABASE_DIAGNOSTIC_EMAIL || !env.SUPABASE_DIAGNOSTIC_PASSWORD) {
      failures.push('production exige SUPABASE_DIAGNOSTIC_EMAIL e SUPABASE_DIAGNOSTIC_PASSWORD');
    }
  }

  if (!args['skip-build'] && !run('npm', ['run', 'build'])) failures.push('build');
  if (!args['skip-typecheck'] && !run('npx', ['tsc', '--noEmit'])) failures.push('typecheck');
  if (!run('npm', ['run', 'replica:audit'])) failures.push('replica:audit');
  if (!args['skip-supabase'] && !run('node', ['scripts/replica-supabase-smoke.cjs'])) failures.push('replica-supabase-smoke');

  if (args.url) {
    const urlFailures = await verifyUrls(args.url, { strict, profile });
    failures.push(...urlFailures);
  } else if (strict) {
    failures.push('strict exige --url');
  } else {
    console.log('\nSem --url: pulando smoke test HTTP. Exemplo: npm run replica:verify -- --url http://localhost:3000');
  }

  if (args.url && !args['skip-browser'] && !run('npm', ['run', 'replica:browser-smoke', '--', '--url', args.url, ...(strict ? ['--strict'] : [])])) {
    failures.push('browser-smoke');
  }

  if (failures.length) {
    console.error(`\nReplica verify falhou em: ${failures.join(', ')}`);
    process.exit(1);
  }
  console.log('\nReplica verify OK.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
