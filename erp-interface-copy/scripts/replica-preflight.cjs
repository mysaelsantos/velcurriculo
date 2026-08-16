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

function command(command, args = [], options = {}) {
  const executable = process.platform === 'win32' ? 'cmd.exe' : command;
  const finalArgs = process.platform === 'win32'
    ? ['/d', '/s', '/c', [command, ...args].map(shellQuote).join(' ')]
    : args;
  return spawnSync(executable, finalArgs, {
    encoding: 'utf8',
    stdio: options.stdio || 'pipe',
    timeout: options.timeout || 30000,
    cwd: options.cwd || process.cwd(),
  });
}

function firstLine(text) {
  return String(text || '').trim().split(/\r?\n/)[0] || '';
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
      acc[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, '');
      return acc;
    }, {});
}

const results = [];
function add(level, label, detail = '') {
  results.push({ level, label, detail });
}
function ok(label, detail = '') { add('OK', label, detail); }
function info(label, detail = '') { add('INFO', label, detail); }
function warn(label, detail = '') { add('WARN', label, detail); }
function fail(label, detail = '') { add('FAIL', label, detail); }

function checkCommand(label, commandNameValue, args) {
  const result = command(commandNameValue, args);
  if (result.status === 0) ok(label, firstLine(result.stdout || result.stderr));
  else fail(`${label} indisponivel`, firstLine(result.stderr || result.stdout));
}

function checkOptionalCommand(label, commandNameValue, args, detail) {
  const result = command(commandNameValue, args);
  if (result.status === 0) ok(label, firstLine(result.stdout || result.stderr));
  else warn(`${label} indisponivel`, detail);
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function checkNodeVersion(root) {
  const localNode = firstLine(command('node', ['--version']).stdout);
  const pkg = readJsonIfExists(path.join(root, 'package.json'));
  const typesNode = pkg?.devDependencies?.['@types/node'] || '';
  const vercelLocal = readJsonIfExists(path.join(root, '.vercel', 'project.json'));

  if (localNode) ok('Node.js local', localNode);
  if (typesNode) info('@types/node', typesNode);
  if (vercelLocal?.settings?.nodeVersion) info('Node Vercel local', vercelLocal.settings.nodeVersion);

  const inspect = command('vercel', ['project', 'inspect', '--yes'], { timeout: 60000 });
  if (inspect.status === 0) {
    const match = `${inspect.stdout}\n${inspect.stderr}`.match(/Node\.js Version\s+([^\r\n]+)/i);
    const remoteVersion = match?.[1]?.trim();
    if (remoteVersion) {
      if (vercelLocal?.settings?.nodeVersion && remoteVersion !== vercelLocal.settings.nodeVersion) {
        warn('Node Vercel divergente', `local .vercel=${vercelLocal.settings.nodeVersion}; projeto=${remoteVersion}`);
      } else {
        ok('Node Vercel projeto', remoteVersion);
      }
    }
  } else {
    info('Vercel project inspect pulado', 'Sem login/scope ou projeto nao linkado.');
  }
}

function hasSql(root) {
  const dir = path.join(root, 'supabase', 'migrations');
  return fs.existsSync(dir) && fs.readdirSync(dir).some((file) => file.endsWith('.sql'));
}

function checkConfig(root, args) {
  const configPath = path.resolve(args.config || 'replica.config.json');
  const examplePath = path.join(root, 'replica.config.example.json');
  if (fs.existsSync(examplePath)) ok('replica.config.example.json presente');
  else fail('replica.config.example.json ausente');

  if (!fs.existsSync(configPath)) {
    info('replica.config.json ausente', 'Normal para matriz sem preparacao ativa. Use replica:init para criar.');
    return;
  }
  const config = readJsonIfExists(configPath);
  if (!config) {
    fail('replica.config.json invalido');
    return;
  }
  if (config.client?.name && config.client?.slug) ok('Cliente configurado', `${config.client.name} (${config.client.slug})`);
  else warn('client.name/client.slug ausentes');
  if (config.targetPath) ok('targetPath configurado', config.targetPath);
  else fail('targetPath ausente');
  if (config.copy?.mode === 'manifest') ok('Copia por manifesto configurada');
  else warn('copy.mode nao esta em manifest');
  if (config.verification?.profile) info('Perfil de verificacao', config.verification.profile);
  if (config.supabase?.url && config.supabase?.anonKey) ok('Supabase publico configurado');
  else fail('Supabase publico incompleto');
  if (config.vercel?.project || config.vercel?.projectId) ok('Vercel configurada');
  else info('Vercel nao configurada', 'Pode ser preenchido depois.');
  if (config.verification?.profile === 'production') {
    const productionRequired = [
      ['github.repoUrl', config.github?.repoUrl],
      ['supabase.projectRef', config.supabase?.projectRef],
      ['supabase.serviceRoleKey', config.supabase?.serviceRoleKey],
      ['supabase.databaseUrl', config.supabase?.databaseUrl],
      ['supabase.directUrl', config.supabase?.directUrl],
      ['vercel.projectId', config.vercel?.projectId],
      ['verification.url', config.verification?.url],
      ['verification.diagnosticEmail', config.verification?.diagnosticEmail],
      ['verification.diagnosticPassword', config.verification?.diagnosticPassword],
      ['env.CRON_SECRET', config.env?.CRON_SECRET],
      ['env.PUSH_API_SECRET', config.env?.PUSH_API_SECRET],
      ['env.INTERNAL_API_SECRET', config.env?.INTERNAL_API_SECRET],
      ['env.VAPID_PUBLIC_KEY', config.env?.VAPID_PUBLIC_KEY],
      ['env.VAPID_PRIVATE_KEY', config.env?.VAPID_PRIVATE_KEY],
    ];
    productionRequired.forEach(([label, value]) => (value ? ok(`Production ${label}`) : fail(`Production ${label} ausente`)));
  }
}

function main() {
  const args = parseArgs(process.argv);
  const root = process.cwd();
  const env = {
    ...loadEnvFile(path.join(root, '.env')),
    ...loadEnvFile(path.join(root, '.env.local')),
    ...process.env,
  };
  if (env.VAPID_PUBLIC_KEY && !env.VITE_VAPID_PUBLIC_KEY) env.VITE_VAPID_PUBLIC_KEY = env.VAPID_PUBLIC_KEY;

  checkCommand('npm', 'npm', ['--version']);
  checkCommand('Git', 'git', ['--version']);
  checkOptionalCommand('GitHub CLI', 'gh', ['--version'], 'Necessario para automacoes de repo/push.');
  checkOptionalCommand('Supabase CLI', 'npx', ['supabase', '--version'], 'Necessario para link/db push.');
  checkOptionalCommand('Vercel CLI', 'vercel', ['--version'], 'Necessario para link/deploy/env.');
  checkNodeVersion(root);

  if (command('pg_dump', ['--version']).status === 0) ok('pg_dump disponivel', firstLine(command('pg_dump', ['--version']).stdout));
  else if (command('docker', ['info']).status === 0) ok('Docker disponivel', 'Snapshot Supabase pode usar Docker.');
  else warn('Snapshot Supabase bloqueado', 'Instale/inicie Docker ou pg_dump.');

  const requiredEnv = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'DATABASE_URL', 'DIRECT_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
  const recommendedEnv = ['CRON_SECRET', 'PUSH_API_SECRET', 'INTERNAL_API_SECRET', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VITE_VAPID_PUBLIC_KEY'];
  const instagramEnv = ['META_INSTAGRAM_APP_ID', 'META_INSTAGRAM_APP_SECRET', 'META_INSTAGRAM_REDIRECT_URI'];
  for (const key of requiredEnv) env[key] ? ok(`Env ${key}`) : fail(`Env ${key} ausente`);
  for (const key of recommendedEnv) env[key] ? ok(`Env ${key}`) : warn(`Env ${key} ausente`);
  for (const key of instagramEnv) {
    env[key]
      ? ok(`Fallback Instagram ${key}`)
      : info(`Instagram ${key} pelo painel`, 'Configuração principal fica no admin da Artefact; env é apenas fallback legado.');
  }
  if (env.META_INSTAGRAM_SCOPE && !env.META_INSTAGRAM_SCOPE.split(/[\s,]+/).includes('instagram_business_basic')) {
    warn('Fallback Instagram META_INSTAGRAM_SCOPE sem instagram_business_basic', env.META_INSTAGRAM_SCOPE);
  }

  if (hasSql(root)) ok('supabase/migrations contem SQL');
  else warn('supabase/migrations sem baseline');
  if (fs.existsSync(path.join(root, 'replica.copy-manifest.json'))) ok('replica.copy-manifest.json presente');
  else fail('replica.copy-manifest.json ausente');
  if (fs.existsSync(path.join(root, '.env.replica.example'))) ok('.env.replica.example presente');
  else fail('.env.replica.example ausente');

  checkConfig(root, args);

  const audit = command('npm', ['run', 'replica:audit', '--silent'], { timeout: 60000 });
  if (audit.status === 0) ok('replica:audit passou');
  else fail('replica:audit falhou', firstLine(audit.stdout || audit.stderr));

  console.log('\n=== VINNX Replica Preflight ===\n');
  for (const item of results) {
    const suffix = item.detail ? ` - ${item.detail}` : '';
    console.log(`[${item.level}] ${item.label}${suffix}`);
  }

  const failCount = results.filter((item) => item.level === 'FAIL').length;
  const warnCount = results.filter((item) => item.level === 'WARN').length;
  const infoCount = results.filter((item) => item.level === 'INFO').length;
  console.log(`\nResumo: ${failCount} falha(s), ${warnCount} aviso(s), ${infoCount} info.`);
  process.exit(failCount ? 1 : 0);
}

main();
