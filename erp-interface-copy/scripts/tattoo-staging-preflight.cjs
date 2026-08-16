#!/usr/bin/env node
/* eslint-disable no-console */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const dotenv = require('dotenv');

const root = process.cwd();

dotenv.config({ path: path.join(root, '.env.local'), quiet: true });
dotenv.config({ quiet: true });

const failures = [];
const warnings = [];
const notes = [];

function ok(message) {
  notes.push(`OK ${message}`);
}

function warn(message) {
  warnings.push(`WARN ${message}`);
}

function fail(message) {
  failures.push(`FAIL ${message}`);
}

function fileExists(relativePath) {
  return fs.existsSync(path.join(root, relativePath));
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), 'utf8'));
}

function hasEnv(name) {
  return Boolean(process.env[name] && String(process.env[name]).trim());
}

function checkRequiredEnv(names, label) {
  const missing = names.filter((name) => !hasEnv(name));
  if (missing.length) {
    fail(`${label}: variaveis ausentes (${missing.join(', ')}).`);
    return;
  }
  ok(`${label}: variaveis essenciais presentes.`);
}

function checkPackageScripts() {
  if (!fileExists('package.json')) {
    fail('package.json ausente.');
    return;
  }

  const pkg = readJson('package.json');
  const scripts = pkg.scripts || {};
  const requiredScripts = [
    'build',
    'tattoo:quote-smoke',
    'tattoo:operational-smoke',
    'tattoo:fiscal-smoke',
    'tattoo:fiscal-real-preflight',
    'tattoo:fiscal-real-smoke',
    'replica:audit',
    'replica:doctor',
  ];
  const missing = requiredScripts.filter((name) => !scripts[name]);
  if (missing.length) {
    fail(`package.json: scripts ausentes (${missing.join(', ')}).`);
    return;
  }
  ok('package.json: scripts obrigatorios para staging encontrados.');
}

function checkVercelLink() {
  if (!fileExists('.vercel/project.json')) {
    fail('.vercel/project.json ausente; link Vercel precisa ser conferido antes do staging.');
    return;
  }

  const project = readJson('.vercel/project.json');
  if (!project.orgId || !project.projectId) {
    fail('.vercel/project.json sem orgId/projectId.');
    return;
  }
  ok('.vercel/project.json presente com orgId/projectId.');
}

function checkMigrations() {
  const migrationsDir = path.join(root, 'supabase', 'migrations');
  if (!fs.existsSync(migrationsDir)) {
    fail('supabase/migrations ausente.');
    return;
  }

  const migrations = fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();
  if (!migrations.length) {
    fail('supabase/migrations nao possui arquivos SQL.');
    return;
  }
  ok(`supabase/migrations: ${migrations.length} migration(s) SQL encontradas; ultima ${migrations[migrations.length - 1]}.`);
}

function checkDocs() {
  const docs = [
    'docs/plano-acao-homologacao-release.md',
    'docs/checklist-fechamento-produto.md',
    'docs/fiscal-homologacao.md',
    'docs/validacao-contabil.md',
    'docs/release-staging-producao.md',
  ];
  const missing = docs.filter((doc) => !fileExists(doc));
  if (missing.length) {
    fail(`docs vivos ausentes (${missing.join(', ')}).`);
    return;
  }

  const release = fs.readFileSync(path.join(root, 'docs/release-staging-producao.md'), 'utf8');
  if (!release.includes('## 2A. Staging tecnico sem fiscal real')) {
    fail('docs/release-staging-producao.md sem secao de staging tecnico sem fiscal real.');
    return;
  }
  ok('docs vivos presentes e runbook de staging tecnico registrado.');
}

function checkFiscalGuard() {
  if (process.env.TATTOO_FISCAL_REAL_SMOKE === '1') {
    fail('TATTOO_FISCAL_REAL_SMOKE=1 esta ativo; remova para staging tecnico sem fiscal real.');
  } else {
    ok('TATTOO_FISCAL_REAL_SMOKE nao esta armado.');
  }

  if (process.env.TATTOO_FISCAL_CONFIGURE_HOMOLOGATION === '1') {
    fail('TATTOO_FISCAL_CONFIGURE_HOMOLOGATION=1 esta ativo; nao configure fiscal no staging tecnico.');
  } else {
    ok('TATTOO_FISCAL_CONFIGURE_HOMOLOGATION nao esta armado.');
  }

  const fiscalKeys = [
    'TATTOO_FISCAL_UNIT_ID',
    'TATTOO_FISCAL_SMOKE_UNIT_ID',
    'TATTOO_FISCAL_API_KEY',
    'TATTOO_FISCAL_EMITTER_FOCUS_TOKEN',
  ];
  const present = fiscalKeys.filter(hasEnv);
  if (present.length) {
    warn(`variaveis fiscais detectadas sem imprimir valores (${present.join(', ')}); confirmar sandbox antes de qualquer smoke real.`);
  } else {
    ok('variaveis fiscais Focus NFe ausentes; fiscal real segue bloqueado.');
  }
}

function checkWorkspaceState() {
  const result = spawnSync('git', ['status', '--short'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status !== 0) {
    warn('git status --short nao pode ser lido; revisar manualmente antes de staging.');
    return;
  }

  const lines = result.stdout.trim() ? result.stdout.trim().split(/\r?\n/) : [];
  if (!lines.length) {
    ok('workspace Git limpo.');
    return;
  }

  warn(`workspace Git possui ${lines.length} entrada(s); registrar snapshot e nao apagar arquivos soltos sem decisao.`);
}

function main() {
  console.log('=== Artefact Ink staging tecnico preflight ===\n');

  checkPackageScripts();
  checkVercelLink();
  checkMigrations();
  checkDocs();
  checkRequiredEnv(
    [
      'VITE_SUPABASE_URL',
      'VITE_SUPABASE_ANON_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
      'DATABASE_URL',
      'DIRECT_URL',
      'INTERNAL_API_SECRET',
      'PUBLIC_SITE_URL',
      'VINNX_APP_URL',
    ],
    'ambiente local para preparar staging',
  );
  checkFiscalGuard();
  checkWorkspaceState();

  for (const message of notes) console.log(message);
  for (const message of warnings) console.log(message);

  if (failures.length) {
    for (const message of failures) console.log(message);
    console.log('\nPreflight de staging tecnico bloqueado.');
    process.exit(1);
  }

  console.log('\nPreflight de staging tecnico OK. Fiscal real permanece bloqueado ate homologacao Focus NFe e validacao contabil.');
}

main();
