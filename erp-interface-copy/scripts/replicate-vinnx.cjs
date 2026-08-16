const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const DEFAULT_MANIFEST = 'replica.copy-manifest.json';
const DEFAULT_COPY_MODE = 'manifest';

const ALWAYS_EXCLUDED = [
  '.git',
  '.vercel',
  '.agent',
  '.agents',
  '.claude',
  '.gemini',
  'node_modules',
  'dist',
  'dist-ssr',
  'dev-dist',
  'test-results',
  'playwright-report',
  'logs',
  'replica.config.json',
  'supabase/.temp',
  '.env',
  '.env.local',
  '.env.production',
];

const SECRET_KEYS = [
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
  'VERCEL_TOKEN',
  'VERCEL_PROJECT_ID',
  'VERCEL_TEAM_ID',
  'GITHUB_REPO_URL',
];

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 1) {
    const item = argv[i];
    if (!item.startsWith('--')) continue;
    const key = item.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) args[key] = true;
    else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function readJson(filePath) {
  if (!fs.existsSync(filePath)) {
    console.error(`Arquivo de configuracao nao encontrado: ${filePath}`);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function shellQuote(value) {
  const text = String(value);
  if (/^[A-Za-z0-9_./:=@-]+$/.test(text)) return text;
  return `"${text.replace(/"/g, '\\"')}"`;
}

function executableName(command) {
  return command;
}

function redactedArgs(args, redactions = []) {
  return args.map((arg) => {
    const text = String(arg);
    return redactions.some((value) => value && text === String(value)) ? '[REDACTED]' : text;
  });
}

function validateConfig(config, args) {
  const errors = [];
  const warnings = [];
  const production = config.verification?.profile === 'production' || args.production;

  if (!config || typeof config !== 'object') errors.push('Config invalida ou vazia.');
  if (!args.target && !config.targetPath && !args['in-place']) {
    errors.push('Defina targetPath no replica.config.json ou use --target. Use --in-place apenas se quiser preparar o projeto atual.');
  }
  if (!config.supabase?.url) errors.push('supabase.url e obrigatorio.');
  if (!config.supabase?.anonKey) errors.push('supabase.anonKey e obrigatorio.');
  if (!config.supabase?.serviceRoleKey) warnings.push('supabase.serviceRoleKey ausente: APIs server-side e seeds administrativos podem falhar.');
  if (!config.supabase?.databaseUrl) warnings.push('supabase.databaseUrl ausente: Prisma/diagnosticos de banco podem falhar.');
  if (!config.supabase?.directUrl) warnings.push('supabase.directUrl ausente: migrations/snapshots podem falhar.');
  if ((config.supabase?.linkProject || config.supabase?.pushDatabase) && !config.supabase?.projectRef) {
    errors.push('supabase.projectRef e obrigatorio quando supabase.linkProject=true ou supabase.pushDatabase=true.');
  }
  if (config.vercel?.setEnv && (!config.vercel?.token || !config.vercel?.projectId)) {
    errors.push('vercel.token e vercel.projectId sao obrigatorios quando vercel.setEnv=true.');
  }
  if ((config.vercel?.linkProject || config.vercel?.deployProduction) && (!config.vercel?.project || !config.vercel?.scope)) {
    errors.push('vercel.project e vercel.scope sao obrigatorios quando vercel.linkProject=true ou deployProduction=true.');
  }

  if (production) validateProductionConfig(config, errors);

  if (warnings.length) {
    console.warn('Avisos de configuracao:');
    warnings.forEach((warning) => console.warn(`- ${warning}`));
    console.warn('');
  }
  if (errors.length) {
    console.error('Erros de configuracao:');
    errors.forEach((error) => console.error(`- ${error}`));
    process.exit(1);
  }
}

function looksLikePlaceholder(value) {
  const text = String(value || '').trim();
  if (!text) return true;
  return /\b(COLE_AQUI|COLE-|cole-|gere-|placeholder|example|exemplo|fake|dummy|teste-ficticio|novo-project-ref|sua-org|sua-team|usuario-ou-time|PASSWORD_URL_ENCODED|YOUR-PASSWORD|SENHA_URL_ENCODED)\b/i.test(text)
    || /^prj_\.\.\.$/.test(text)
    || /^team_\.\.\.$/.test(text)
    || /<[^>]+>/.test(text)
    || /\[[^\]]+\]/.test(text);
}

function hasDatabasePassword(value) {
  try {
    const parsed = new URL(String(value || ''));
    return parsed.protocol.startsWith('postgres') && Boolean(parsed.username) && Boolean(parsed.password) && !looksLikePlaceholder(parsed.password);
  } catch {
    return false;
  }
}

function requireReal(errors, label, value) {
  if (looksLikePlaceholder(value)) errors.push(`${label} real e obrigatorio para verification.profile=production.`);
}

function validateProductionConfig(config, errors) {
  requireReal(errors, 'client.name', config.client?.name);
  requireReal(errors, 'client.slug', config.client?.slug);
  requireReal(errors, 'client.displayName', config.client?.displayName);
  requireReal(errors, 'targetPath', config.targetPath);
  requireReal(errors, 'github.repoUrl', config.github?.repoUrl);
  requireReal(errors, 'supabase.projectRef', config.supabase?.projectRef);
  requireReal(errors, 'supabase.url', config.supabase?.url);
  requireReal(errors, 'supabase.anonKey', config.supabase?.anonKey);
  requireReal(errors, 'supabase.serviceRoleKey', config.supabase?.serviceRoleKey);
  requireReal(errors, 'supabase.databaseUrl', config.supabase?.databaseUrl);
  requireReal(errors, 'supabase.directUrl', config.supabase?.directUrl);
  requireReal(errors, 'vercel.project', config.vercel?.project);
  requireReal(errors, 'vercel.scope', config.vercel?.scope);
  requireReal(errors, 'vercel.projectId', config.vercel?.projectId);
  requireReal(errors, 'verification.url', config.verification?.url);
  requireReal(errors, 'verification.diagnosticEmail', config.verification?.diagnosticEmail);
  requireReal(errors, 'verification.diagnosticPassword', config.verification?.diagnosticPassword);

  const env = config.env || {};
  ['CRON_SECRET', 'PUSH_API_SECRET', 'INTERNAL_API_SECRET', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'].forEach((key) => {
    requireReal(errors, `env.${key}`, env[key]);
  });

  if (config.copy?.mode && config.copy.mode !== 'manifest') {
    errors.push('copy.mode deve ser manifest em production.');
  }
  if (!config.supabase?.linkProject || !config.supabase?.pushDatabase) {
    errors.push('supabase.linkProject=true e supabase.pushDatabase=true sao obrigatorios em production.');
  }
  if (!config.vercel?.linkProject || !config.vercel?.setEnv || !config.vercel?.deployProduction) {
    errors.push('vercel.linkProject=true, vercel.setEnv=true e vercel.deployProduction=true sao obrigatorios em production.');
  }
  if (!config.installDependencies) {
    errors.push('installDependencies=true e obrigatorio em production.');
  }
  if (!config.vercel?.token && !process.env.VERCEL_TOKEN) {
    errors.push('vercel.token ou VERCEL_TOKEN no ambiente e obrigatorio em production para sincronizar env vars.');
  }
  if (!hasDatabasePassword(config.supabase?.databaseUrl)) {
    errors.push('supabase.databaseUrl deve ser uma connection string Postgres com senha URL-encoded em production.');
  }
  if (!hasDatabasePassword(config.supabase?.directUrl)) {
    errors.push('supabase.directUrl deve ser uma connection string Postgres com senha URL-encoded em production.');
  }
  const refFromUrl = String(config.supabase?.url || '').match(/^https:\/\/([a-z0-9-]+)\.supabase\.co/i)?.[1];
  if (refFromUrl && config.supabase?.projectRef && refFromUrl !== config.supabase.projectRef) {
    errors.push(`supabase.projectRef (${config.supabase.projectRef}) nao bate com supabase.url (${refFromUrl}).`);
  }
}

function normalizeRel(relPath) {
  return relPath.split(path.sep).join('/');
}

function wildcardToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

function matchesPattern(relPath, pattern) {
  const rel = normalizeRel(relPath);
  const normalized = pattern.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!normalized) return false;
  if (rel === normalized || rel.startsWith(`${normalized}/`)) return true;
  if (normalized.includes('*')) {
    const basename = path.posix.basename(rel);
    return wildcardToRegExp(normalized).test(rel) || wildcardToRegExp(normalized).test(basename);
  }
  return false;
}

function loadCopyManifest(root, config, args) {
  const mode = args['copy-mode'] || config.copy?.mode || DEFAULT_COPY_MODE;
  const manifestPath = path.resolve(args.manifest || config.copy?.manifest || DEFAULT_MANIFEST);
  if (mode === 'full') {
    return { mode, include: ['.'], exclude: ALWAYS_EXCLUDED };
  }
  if (!fs.existsSync(manifestPath)) {
    console.error(`Manifesto de copia nao encontrado: ${manifestPath}`);
    process.exit(1);
  }
  const manifest = readJson(manifestPath);
  return {
    mode: 'manifest',
    include: manifest.include || [],
    exclude: [...ALWAYS_EXCLUDED, ...(manifest.exclude || []), ...(config.copy?.exclude || [])],
  };
}

function shouldExclude(root, sourcePath, excludePatterns) {
  const rel = normalizeRel(path.relative(root, sourcePath));
  const name = path.basename(sourcePath);
  if (!rel || rel === '.') return false;
  if (name === '.env.replica.example') return false;
  if (name === '.env' || name.startsWith('.env.')) return true;
  return excludePatterns.some((pattern) => matchesPattern(rel, pattern) || matchesPattern(name, pattern));
}

function copyEntry(root, sourcePath, targetPath, excludePatterns, copied) {
  if (!fs.existsSync(sourcePath)) return;
  if (shouldExclude(root, sourcePath, excludePatterns)) return;
  const stat = fs.statSync(sourcePath);
  if (stat.isDirectory()) {
    fs.mkdirSync(targetPath, { recursive: true });
    for (const entry of fs.readdirSync(sourcePath)) {
      copyEntry(root, path.join(sourcePath, entry), path.join(targetPath, entry), excludePatterns, copied);
    }
    return;
  }
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.copyFileSync(sourcePath, targetPath);
  copied.count += 1;
}

function copyProject(source, target, manifest) {
  fs.mkdirSync(target, { recursive: true });
  const copied = { count: 0 };
  for (const item of manifest.include) {
    const sourcePath = path.resolve(source, item);
    const targetPath = path.resolve(target, item);
    copyEntry(source, sourcePath, targetPath, manifest.exclude, copied);
  }
  return copied.count;
}

function flattenEnv(config) {
  const displayName = config.client?.displayName || config.client?.name;
  const shortName = config.client?.shortName || config.client?.slug;
  const values = {
    ...(config.env || {}),
    ...(displayName ? { VITE_APP_DISPLAY_NAME: displayName, APP_DISPLAY_NAME: displayName } : {}),
    ...(shortName ? { VITE_APP_SHORT_NAME: shortName, APP_SHORT_NAME: shortName } : {}),
    ...(config.github?.repoUrl ? { GITHUB_REPO_URL: config.github.repoUrl } : {}),
    ...(config.supabase?.url ? { VITE_SUPABASE_URL: config.supabase.url, SUPABASE_URL: config.supabase.url } : {}),
    ...(config.supabase?.anonKey ? { VITE_SUPABASE_ANON_KEY: config.supabase.anonKey, SUPABASE_PUBLISHABLE_KEY: config.supabase.anonKey } : {}),
    ...(config.supabase?.serviceRoleKey ? { SUPABASE_SERVICE_ROLE_KEY: config.supabase.serviceRoleKey } : {}),
    ...(config.supabase?.databaseUrl ? { DATABASE_URL: config.supabase.databaseUrl } : {}),
    ...(config.supabase?.directUrl ? { DIRECT_URL: config.supabase.directUrl } : {}),
    ...(config.vercel?.token ? { VERCEL_TOKEN: config.vercel.token } : {}),
    ...(config.vercel?.projectId ? { VERCEL_PROJECT_ID: config.vercel.projectId } : {}),
    ...(config.vercel?.teamId ? { VERCEL_TEAM_ID: config.vercel.teamId } : {}),
    ...(config.verification?.diagnosticEmail ? { SUPABASE_DIAGNOSTIC_EMAIL: config.verification.diagnosticEmail } : {}),
    ...(config.verification?.diagnosticPassword ? { SUPABASE_DIAGNOSTIC_PASSWORD: config.verification.diagnosticPassword } : {}),
  };
  if (values.VAPID_PUBLIC_KEY && !values.VITE_VAPID_PUBLIC_KEY) values.VITE_VAPID_PUBLIC_KEY = values.VAPID_PUBLIC_KEY;
  return values;
}

function formatEnvValue(value) {
  const escaped = String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/"/g, '\\"');
  return `"${escaped}"`;
}

function writeEnv(target, config) {
  const values = flattenEnv(config);
  const lines = SECRET_KEYS
    .filter((key) => values[key])
    .map((key) => `${key}=${formatEnvValue(values[key])}`);
  fs.writeFileSync(path.join(target, '.env.local'), `${lines.join('\n')}\n`);
  return lines.length;
}

function run(command, args, cwd, options = {}) {
  const displayArgs = redactedArgs(args, options.redact || []);
  console.log(`\n> ${command} ${displayArgs.join(' ')}`);
  const result = spawnSync(executableName(command), args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0 && !options.allowFailure) process.exit(result.status || 1);
  return result.status === 0;
}

function databasePassword(config) {
  for (const value of [config.supabase?.directUrl, config.supabase?.databaseUrl]) {
    try {
      const parsed = new URL(String(value || ''));
      if (parsed.password) return decodeURIComponent(parsed.password);
    } catch {
      // Ignore malformed optional connection strings; validation handles required modes.
    }
  }
  return '';
}

function migrationDbUrl(config) {
  return config.supabase?.directUrl || config.supabase?.databaseUrl || '';
}

function ensureSupabaseConfig(target) {
  const configFile = path.join(target, 'supabase', 'config.toml');
  if (fs.existsSync(configFile)) return;
  fs.mkdirSync(path.join(target, 'supabase'), { recursive: true });
  run('npx', ['supabase', 'init', '--yes'], target);
}

function supabasePasswordArgs(config) {
  const password = databasePassword(config);
  return password ? { args: ['--password', password], redact: [password] } : { args: [], redact: [] };
}

function runSupabaseMigrations(target, config) {
  const password = supabasePasswordArgs(config);
  const dbUrl = migrationDbUrl(config);
  const redactions = [...password.redact, dbUrl].filter(Boolean);

  if (config.supabase?.linkProject) {
    ensureSupabaseConfig(target);
    run(
      'npx',
      ['supabase', 'link', '--project-ref', config.supabase.projectRef, '--yes', ...password.args],
      target,
      { redact: redactions }
    );
    run('npx', ['supabase', 'migration', 'list', '--linked', ...password.args], target, { redact: redactions, allowFailure: true });
    const dbArgs = ['db', 'push', '--linked', '--include-all', '--yes', ...password.args];
    if (config.supabase.includeSeed) dbArgs.push('--include-seed');
    run('npx', ['supabase', ...dbArgs, '--dry-run'], target, { redact: redactions });
    run('npx', ['supabase', ...dbArgs], target, { redact: redactions });
    return;
  }

  if (!dbUrl) {
    console.error('supabase.directUrl ou supabase.databaseUrl e obrigatorio para supabase.pushDatabase=true sem linkProject.');
    process.exit(1);
  }
  const dbArgs = ['db', 'push', '--db-url', dbUrl, '--include-all', '--yes'];
  if (config.supabase.includeSeed) dbArgs.push('--include-seed');
  run('npx', ['supabase', 'migration', 'list', '--db-url', dbUrl], target, { redact: redactions, allowFailure: true });
  run('npx', ['supabase', ...dbArgs, '--dry-run'], target, { redact: redactions });
  run('npx', ['supabase', ...dbArgs], target, { redact: redactions });
}

function hasSupabaseMigrations(target) {
  const dir = path.join(target, 'supabase', 'migrations');
  return fs.existsSync(dir) && fs.readdirSync(dir).some((file) => file.endsWith('.sql'));
}

function isSameOrInside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!!relative && !relative.startsWith('..') && !path.isAbsolute(relative));
}

function assertReplicaHygiene(target, options = {}) {
  const forbidden = ['replica.config.json', '.env', '.env.production', '.vercel', 'dist'];
  if (!options.allowNodeModules) forbidden.push('node_modules');
  const failures = forbidden.filter((item) => fs.existsSync(path.join(target, item)));
  if (failures.length) {
    console.error(`Replica contem arquivo/pasta proibido(a): ${failures.join(', ')}`);
    process.exit(1);
  }
  run('npm', ['run', 'replica:audit', '--silent'], target);
}

const args = parseArgs(process.argv);
const configPath = path.resolve(args.config || 'replica.config.json');
const config = readJson(configPath);
const source = process.cwd();
const target = path.resolve(args.target || config.targetPath || source);
const production = config.verification?.profile === 'production' || args.production;

validateConfig(config, args);

if (target === source && !args['in-place']) {
  console.error('Recusando preparar a replica dentro do projeto atual. Defina targetPath/--target ou use --in-place explicitamente.');
  process.exit(1);
}

if (target !== source && isSameOrInside(source, target)) {
  console.error('Recusando criar a replica dentro do repositorio atual. Use uma pasta irma/externa ou --in-place explicitamente.');
  process.exit(1);
}

if (target !== source) {
  if (fs.existsSync(target)) {
    const targetStat = fs.statSync(target);
    if (!targetStat.isDirectory()) {
      console.error(`Destino ja existe e nao e uma pasta: ${target}`);
      process.exit(1);
    }
    if (fs.readdirSync(target).length > 0 && !args['allow-non-empty-target']) {
      console.error(`Recusando usar pasta destino preenchida: ${target}. Use outra pasta vazia ou --allow-non-empty-target explicitamente.`);
      process.exit(1);
    }
  }
  const manifest = loadCopyManifest(source, config, args);
  console.log(`Copiando projeto para ${target} usando modo ${manifest.mode}`);
  const copied = copyProject(source, target, manifest);
  console.log(`Arquivos copiados: ${copied}`);
}

const envCount = writeEnv(target, config);
console.log(`Arquivo .env.local criado com ${envCount} variaveis.`);

if (!hasSupabaseMigrations(target)) {
  console.warn('Nenhuma migration em supabase/migrations. Rode npm run replica:snapshot no projeto matriz antes do db push.');
}

assertReplicaHygiene(target, { allowNodeModules: Boolean(args['skip-install']) });

if (!args['skip-install'] && config.installDependencies !== false) {
  run('npm', ['install'], target);
}

if (config.supabase?.pushDatabase) {
  runSupabaseMigrations(target, config);
} else if (config.supabase?.linkProject) {
  const password = supabasePasswordArgs(config);
  ensureSupabaseConfig(target);
  run(
    'npx',
    ['supabase', 'link', '--project-ref', config.supabase.projectRef, '--yes', ...password.args],
    target,
    { redact: password.redact }
  );
}

if (production || (config.verification?.diagnosticEmail && config.verification?.diagnosticPassword)) {
  run('npm', ['run', 'replica:create-diagnostic-user', '--silent'], target);
}

if (config.vercel?.linkProject || config.vercel?.deployProduction) {
  run('vercel', ['link', '--yes', '--project', config.vercel.project, '--scope', config.vercel.scope], target);
}

if (config.vercel?.setEnv) {
  run('node', ['scripts/vercel-env-setup.cjs'], target);
}

if (config.vercel?.deployProduction) {
  run('vercel', ['--prod', '--yes'], target);
}

console.log('\nReplica preparada.');
