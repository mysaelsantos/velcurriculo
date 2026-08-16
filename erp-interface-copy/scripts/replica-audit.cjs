const fs = require('node:fs');
const path = require('node:path');

const root = process.cwd();
const ignoredDirs = new Set(['.git', '.vercel', '.agent', '.agents', '.claude', '.gemini', 'node_modules', 'dist', 'dev-dist', 'test-results', 'playwright-report']);
const oldSupabaseRef = 'enjy' + 'flztvyomrlzddavk';
const oldVercelHost = 'vinnxbarber' + '-erp.vercel.app';
const checks = [
  { label: 'Referencia ao Supabase antigo', pattern: new RegExp(oldSupabaseRef, 'g') },
  { label: 'URL fixa do Supabase antigo', pattern: new RegExp(`https://${oldSupabaseRef.replace('.', '\\.')}\\.supabase\\.co`, 'g') },
  { label: 'URL fixa da Vercel antiga', pattern: new RegExp(oldVercelHost.replace(/\./g, '\\.'), 'g') },
  { label: 'Dominio antigo VINNX Barber', pattern: /(?:www\.|agenda\.|cliente\.|app\.|barbeiro\.|api\.)?vinnxbarber\.com\.br/g },
  { label: 'Placeholder de replica nao resolvido', pattern: /\{\{(?:VINNX_APP_URL|PUBLIC_SITE_URL|SUPABASE_URL|SUPABASE_PROJECT_REF|CLIENT_NAME|CLIENT_SLUG|VERCEL_PROJECT|GITHUB_REPO)\}\}/g },
  { label: 'Token Vercel em codigo', pattern: /vca_[A-Za-z0-9_-]{20,}/g },
  { label: 'Token Vercel em codigo', pattern: /vcp_[A-Za-z0-9_-]{20,}/g },
  { label: 'Token Supabase access em codigo', pattern: /sbp_[A-Za-z0-9]{20,}/g },
  { label: 'Service role em codigo', pattern: /sb_secret_[A-Za-z0-9_-]{20,}/g },
  { label: 'Publishable key Supabase fixa', pattern: /sb_publishable_[A-Za-z0-9_-]{20,}/g },
  { label: 'Connection string Postgres com senha', pattern: /postgres(?:ql)?:\/\/[^:\s]+:(?![\[<])[^@\s]+@/g },
  { label: 'Senha inline longa', pattern: /password\s*:\s*['"](?!\[)[^'"]{16,}['"]/g },
  { label: 'JWT service_role em codigo', pattern: /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.?[A-Za-z0-9_-]*/g },
];
const findings = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignoredDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!/\.(js|cjs|mjs|ts|tsx|json|html|md|sql|webmanifest)$/i.test(entry.name)) continue;
    const text = fs.readFileSync(full, 'utf8');
    const rel = path.relative(root, full);
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const check of checks) {
        if (check.pattern.test(line)) {
          findings.push({ file: rel, line: index + 1, label: check.label });
        }
        check.pattern.lastIndex = 0;
      }
    });
  }
}

walk(root);

if (!findings.length) {
  console.log('Replica audit OK: nenhum segredo ou URL antiga encontrado.');
  process.exit(0);
}

console.log('Replica audit encontrou pontos para revisar:\n');
for (const finding of findings) {
  console.log(`- ${finding.label}: ${finding.file}:${finding.line}`);
}
process.exit(1);
