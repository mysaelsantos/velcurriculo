const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const crypto = require('node:crypto');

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

function slugify(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function secret() {
  return crypto.randomBytes(32).toString('base64url');
}

function askFactory(defaults) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return {
    ask(label, fallback = '') {
      return new Promise((resolve) => {
        const suffix = fallback ? ` [${fallback}]` : '';
        rl.question(`${label}${suffix}: `, (answer) => resolve(answer.trim() || fallback));
      });
    },
    close() {
      rl.close();
    },
    defaults,
  };
}

async function main() {
  const args = parseArgs(process.argv);
  const output = path.resolve(args.output || args.config || 'replica.config.json');
  if (fs.existsSync(output) && !args.force) {
    console.error(`${output} ja existe. Use --force para sobrescrever.`);
    process.exit(1);
  }

  const defaultName = args.name || 'Novo Cliente ERP';
  const defaultSlug = args.slug || slugify(defaultName);
  const qa = askFactory();

  console.log('\n=== Replica Init ===');
  console.log('Preencha somente dados do novo projeto. Segredos gerados aqui sao temporarios/local-only.\n');

  const name = await qa.ask('Nome do cliente/projeto', defaultName);
  const slug = slugify(await qa.ask('Slug do projeto', defaultSlug || slugify(name)));
  const targetPath = await qa.ask('Pasta destino fora do repo', `../${slug}`);
  const supabaseUrl = await qa.ask('SUPABASE_URL', args.supabaseUrl || '');
  const anonKey = await qa.ask('VITE_SUPABASE_ANON_KEY', args.anonKey || '');
  const serviceRoleKey = await qa.ask('SUPABASE_SERVICE_ROLE_KEY', args.serviceRoleKey || '');
  const databaseUrl = await qa.ask('DATABASE_URL ou Session Pooler', args.databaseUrl || '');
  const directUrl = await qa.ask('DIRECT_URL ou Direct Connection', args.directUrl || databaseUrl);
  const publicUrl = await qa.ask('URL publica/Vercel prevista', args.url || `https://${slug}.vercel.app`);
  const diagnosticEmail = await qa.ask('Email diagnostico para smoke production', args.diagnosticEmail || '');
  const diagnosticPassword = await qa.ask('Senha diagnostico para smoke production', args.diagnosticPassword || '');
  const githubRepoUrl = await qa.ask('GitHub repo URL', args.githubRepoUrl || '');
  const vercelProject = await qa.ask('Vercel project slug', args.vercelProject || slug);
  const vercelScope = await qa.ask('Vercel scope/team', args.vercelScope || '');
  qa.close();

  const projectRef = supabaseUrl.match(/^https:\/\/([a-z0-9-]+)\.supabase\.co/i)?.[1] || '';
  const config = {
    client: {
      name,
      slug,
      displayName: name,
      shortName: slug.slice(0, 12).toUpperCase(),
    },
    targetPath,
    installDependencies: true,
    copy: {
      mode: 'manifest',
      manifest: 'replica.copy-manifest.json',
    },
    github: {
      repoUrl: githubRepoUrl,
    },
    supabase: {
      projectRef,
      url: supabaseUrl,
      anonKey,
      serviceRoleKey,
      databaseUrl,
      directUrl,
      linkProject: Boolean(args.production),
      pushDatabase: Boolean(args.production),
      includeSeed: false,
    },
    vercel: {
      project: vercelProject,
      scope: vercelScope,
      projectId: '',
      teamId: '',
      token: '',
      linkProject: Boolean(args.production),
      setEnv: Boolean(args.production),
      deployProduction: Boolean(args.production),
    },
    env: {
      VINNX_APP_URL: publicUrl,
      PUBLIC_SITE_URL: `${publicUrl.replace(/\/+$/, '')}/#/site`,
      VITE_API_BASE_URL: '',
      CORS_ORIGINS: publicUrl,
      CRON_SECRET: secret(),
      PUSH_API_SECRET: secret(),
      INTERNAL_API_SECRET: secret(),
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
      FISCAL_EMAIL_FROM: '',
      FISCAL_EMAIL_FROM_NAME: name,
    },
    verification: {
      profile: args.production ? 'production' : 'standard',
      url: publicUrl,
      diagnosticEmail,
      diagnosticPassword,
    },
  };

  fs.writeFileSync(output, `${JSON.stringify(config, null, 2)}\n`);
  console.log(`\nConfig criada: ${output}`);
  console.log('Revise os campos vazios antes de rodar replica:prepare.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
