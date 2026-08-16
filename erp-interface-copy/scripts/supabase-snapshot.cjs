const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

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

function timestamp() {
  return new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
}

function commandName(command) {
  if (process.platform !== 'win32') return command;
  return command === 'npx' ? 'npx.cmd' : command;
}

function shellQuote(value) {
  const text = String(value);
  if (/^[A-Za-z0-9_./:=@-]+$/.test(text)) return text;
  return `"${text.replace(/"/g, '\\"')}"`;
}

function spawnCommand(command, args, options = {}) {
  const resolved = commandName(command);
  const needsCmdShim = process.platform === 'win32' && resolved.endsWith('.cmd');
  const executable = needsCmdShim ? 'cmd.exe' : resolved;
  const finalArgs = needsCmdShim
    ? ['/d', '/s', '/c', [resolved, ...args].map(shellQuote).join(' ')]
    : args;
  return spawnSync(executable, finalArgs, options);
}

function run(command, args, options = {}) {
  const result = spawnCommand(command, args, { stdio: 'inherit', ...options });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

function canRun(command, args) {
  const result = spawnCommand(command, args, { stdio: 'ignore' });
  return result.status === 0;
}

function dumpDatabase(dbUrl, filePath, { dataOnly = false, schemas = [], timeoutMs } = {}) {
  if (canRun('pg_dump', ['--version'])) {
    const args = [
      '--dbname', dbUrl,
      '--file', filePath,
      '--no-owner',
      '--no-privileges',
      dataOnly ? '--data-only' : '--schema-only',
    ];
    for (const schema of schemas) args.push('--schema', schema);
    if (dataOnly) args.push('--column-inserts');
    run('pg_dump', args, timeoutMs ? { timeout: timeoutMs } : {});
    return;
  }

  if (!canRun('docker', ['info'])) {
    console.error([
      'Nao foi possivel gerar o snapshot automaticamente.',
      'Instale/inicie o Docker Desktop ou instale o PostgreSQL client para disponibilizar o comando pg_dump.',
      'Depois rode novamente: npm run replica:snapshot',
    ].join('\n'));
    process.exit(1);
  }

  const args = ['supabase', 'db', 'dump', '--db-url', dbUrl];
  if (schemas.length) args.push('--schema', schemas.join(','));
  if (dataOnly) args.push('--data-only', '--use-copy');
  args.push('-f', filePath);
  run('npx', args, timeoutMs ? { timeout: timeoutMs } : {});
}

function normalizeBaseline(filePath) {
  if (!fs.existsSync(filePath)) return;
  let sql = fs.readFileSync(filePath, 'utf8');
  sql = sql.replace(/^CREATE SCHEMA public;$/gm, 'CREATE SCHEMA IF NOT EXISTS public;');
  sql = sql.replace(/^\\restrict\s+\S+\s*$/gm, '');
  sql = sql.replace(/^\\unrestrict\s+\S+\s*$/gm, '');
  fs.writeFileSync(filePath, sql);
}

const root = process.cwd();
const args = parseArgs(process.argv);
const env = {
  ...loadEnvFile(path.join(root, '.env')),
  ...loadEnvFile(path.join(root, '.env.local')),
  ...process.env,
};

const dbUrl = env.OLD_DB_URL || env.DIRECT_URL || env.DATABASE_URL;
if (!dbUrl) {
  console.error('Defina OLD_DB_URL, DIRECT_URL ou DATABASE_URL para gerar o snapshot do Supabase.');
  process.exit(1);
}

const migrationsDir = path.join(root, 'supabase', 'migrations');
fs.mkdirSync(migrationsDir, { recursive: true });

const requestedSchemas = (process.env.SNAPSHOT_SCHEMAS || 'public')
  .split(',')
  .map((schema) => schema.trim())
  .filter(Boolean);

const schemaFile = args.output ? path.resolve(args.output) : path.join(migrationsDir, `${timestamp()}_baseline_from_remote.sql`);
const timeoutMs = Number(args['timeout-ms'] || process.env.SNAPSHOT_TIMEOUT_MS || 0) || undefined;
fs.mkdirSync(path.dirname(schemaFile), { recursive: true });
console.log(`Gerando baseline do schema (${requestedSchemas.join(', ') || 'todos'}) em ${schemaFile}`);
dumpDatabase(dbUrl, schemaFile, { schemas: requestedSchemas, timeoutMs });
normalizeBaseline(schemaFile);

if (args['include-data']) {
  const seedFile = args['seed-output'] ? path.resolve(args['seed-output']) : path.join(root, 'supabase', 'seed.sql');
  fs.mkdirSync(path.dirname(seedFile), { recursive: true });
  console.log(`Gerando seed de dados em ${seedFile}`);
  dumpDatabase(dbUrl, seedFile, { dataOnly: true, schemas: requestedSchemas, timeoutMs });
}

console.log('Snapshot concluido. Revise o SQL gerado antes de aplicar em outro projeto.');
