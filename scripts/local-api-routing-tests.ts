import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { LOCAL_API_MAX_BODY_BYTES, resolveLocalApiRoute } from '../server/dev/viteLocalApiPlugin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

const ok = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

const toRelative = (filePath: string) => path.relative(root, filePath).replaceAll(path.sep, '/');
const vercelConfig = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')) as {
  rewrites?: Array<{ source: string; destination: string }>;
};

const samplePathForRewrite = (source: string) => source.replace(/:([A-Za-z0-9_]+)/g, 'marcos');

ok(LOCAL_API_MAX_BODY_BYTES === Math.floor(4.5 * 1024 * 1024), 'limite local de body deve espelhar o limite de payload das Vercel Functions');

const analyzeRoute = resolveLocalApiRoute(root, '/api/analyze-resume-pdf');
ok(analyzeRoute, 'analyze-resume-pdf deveria resolver no dev local');
ok(toRelative(analyzeRoute!.filePath) === 'api/analyze-resume-pdf.ts', 'analyze-resume-pdf deveria apontar para o handler correto');

const skillsRoute = resolveLocalApiRoute(root, '/api/suggest-skills?x=1&x=2');
ok(skillsRoute, 'suggest-skills deveria resolver no dev local');
ok(Array.isArray(skillsRoute!.query.x), 'query duplicada deveria virar array');

const nestedRoute = resolveLocalApiRoute(root, '/api/pdf/preview');
ok(nestedRoute, 'rotas aninhadas devem resolver no dev local');
ok(toRelative(nestedRoute!.filePath) === 'api/pdf/preview.ts', 'rotas aninhadas devem apontar para o handler correto');

const profileRoute = resolveLocalApiRoute(root, '/api/profile/me');
ok(profileRoute, 'profile/me deveria resolver no dev local');
ok(toRelative(profileRoute!.filePath) === 'api/profile.ts', 'profile/me deveria apontar para profile.ts');
ok(profileRoute!.query.route === 'me', 'profile/me deveria injetar route=me');

const publicSiteRoute = resolveLocalApiRoute(root, '/api/public-site/marcos/pdf');
ok(publicSiteRoute, 'public-site pdf deveria resolver no dev local');
ok(publicSiteRoute!.query.route === 'public-site-pdf', 'public-site pdf deveria injetar route correta');
ok(publicSiteRoute!.query.slug === 'marcos', 'public-site pdf deveria preservar slug');

const missingRoute = resolveLocalApiRoute(root, '/api/nao-existe');
ok(missingRoute === null, 'rota inexistente deveria continuar 404');

const malformedSlugRoute = resolveLocalApiRoute(root, '/api/public-site/%E0%A4%A/pdf');
ok(malformedSlugRoute, 'slug malformado nao deveria quebrar o resolvedor local');
ok(malformedSlugRoute!.query.route === 'public-site-pdf', 'slug malformado ainda deveria preservar route do rewrite');

for (const rewrite of vercelConfig.rewrites || []) {
  if (!rewrite.source.startsWith('/api/') || !rewrite.destination.startsWith('/api/')) continue;

  const route = resolveLocalApiRoute(root, samplePathForRewrite(rewrite.source));
  ok(route, `rewrite ${rewrite.source} deveria resolver no dev local`);

  const expectedDestination = new URL(samplePathForRewrite(rewrite.destination), 'http://localhost');
  const expectedHandler = `api/${expectedDestination.pathname.replace(/^\/api\//, '')}.ts`;

  ok(toRelative(route!.filePath) === expectedHandler, `rewrite ${rewrite.source} deveria apontar para ${expectedHandler}`);

  expectedDestination.searchParams.forEach((value, key) => {
    ok(route!.query[key] === value, `rewrite ${rewrite.source} deveria injetar ${key}=${value}`);
  });
}

console.log('Local API routing tests passed');
