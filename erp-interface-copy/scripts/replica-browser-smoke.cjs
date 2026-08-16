const fs = require('node:fs');
const path = require('node:path');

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
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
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

async function main() {
  const args = parseArgs(process.argv);
  const strict = Boolean(args.strict);
  const baseUrl = args.url || process.env.REPLICA_VERIFY_URL;
  if (!baseUrl) {
    console.error('Informe --url para rodar o browser smoke.');
    process.exit(1);
  }

  let chromium;
  try {
    ({ chromium } = await import('@playwright/test'));
  } catch {
    console.error('Playwright nao encontrado. Rode: npm install -D @playwright/test');
    process.exit(1);
  }

  const env = envValues();
  const email = args.email || env.SUPABASE_DIAGNOSTIC_EMAIL;
  const password = args.password || env.SUPABASE_DIAGNOSTIC_PASSWORD;
  const consoleErrors = [];
  const failed403 = [];
  const failedRequests = [];

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('response', (response) => {
    const url = response.url();
    if (response.status() === 403 && url.includes('/rest/v1/')) failed403.push(url);
    if (response.status() >= 500) failedRequests.push(`${response.status()} ${url}`);
  });

  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

    const title = await page.title();
    console.log(`Pagina carregada: ${title || baseUrl}`);

    if (email && password) {
      const loginUrl = `${baseUrl.replace(/\/+$/, '')}/#/login`;
      await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});

      const emailInput = page.locator('input[type="email"], input[name="email"], input[placeholder*="email" i], input[placeholder*="e-mail" i]').first();
      const passwordInput = page.locator('input[type="password"], input[name="password"], input[placeholder*="senha" i]').first();
      if (await emailInput.count() && await passwordInput.count()) {
        await emailInput.fill(email);
        await passwordInput.fill(password);
        const submit = page.locator('button[type="submit"], button:has-text("Entrar"), button:has-text("Login"), button:has-text("Acessar")').first();
        if (await submit.count()) await submit.click();
        else await passwordInput.press('Enter');
        await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
        await page.waitForTimeout(3000);
        console.log('Login diagnostico executado.');
      } else if (strict) {
        throw new Error('Campos de login nao encontrados.');
      } else {
        console.log('Campos de login nao encontrados; smoke seguiu sem login.');
      }
    } else {
      const msg = 'SUPABASE_DIAGNOSTIC_EMAIL/PASSWORD ausentes; smoke seguiu sem login.';
      if (strict) throw new Error(msg);
      console.log(msg);
    }

    if (consoleErrors.length) {
      console.log(`Console errors: ${consoleErrors.length}`);
      consoleErrors.slice(0, 8).forEach((item) => console.log(`- ${item}`));
      if (strict) throw new Error('Console errors encontrados.');
    }
    if (failed403.length) {
      console.log(`REST 403 encontrados: ${failed403.length}`);
      failed403.slice(0, 8).forEach((item) => console.log(`- ${item}`));
      throw new Error('REST 403 encontrado durante smoke.');
    }
    if (failedRequests.length) {
      console.log(`Responses 5xx: ${failedRequests.length}`);
      failedRequests.slice(0, 8).forEach((item) => console.log(`- ${item}`));
      throw new Error('Resposta 5xx encontrada durante smoke.');
    }
  } finally {
    await browser.close();
  }

  console.log('Replica browser smoke OK.');
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
