/** Prova de leitura local. Não grava no banco, não publica e não envia candidaturas.
 * Uso: node --import tsx scripts/jobs-source-probe.ts nubank Nubank
 * Acesso público não equivale a uma licença geral de republicação.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const board = process.argv[2] || 'nubank';
const company = process.argv[3] || board;
if (!/^[a-zA-Z0-9_-]{1,100}$/.test(board)) throw new Error('Identificador de quadro inválido.');
const endpoint = `https://api.ashbyhq.com/posting-api/job-board/${board}`;
const sourceUrl = `https://jobs.ashbyhq.com/${board}`;
const observedAt = new Date().toISOString();

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}
function text(value: unknown): string { return typeof value === 'string' ? value.trim() : ''; }
function country(value: unknown): boolean {
  return ['br', 'bra', 'brazil', 'brasil'].includes(text(value).toLowerCase());
}
function brazilLocations(job: Record<string, unknown>): string[] {
  const primary = {location: job.location, address: object(job.address).postalAddress};
  const locations = [primary, ...(Array.isArray(job.secondaryLocations) ? job.secondaryLocations : [])];
  return [...new Set(locations.flatMap(raw => {
    const item = object(raw), address = object(item.address);
    if (!country(address.addressCountry)) return [];
    return [text(item.location) || [address.addressLocality, address.addressRegion, 'Brasil'].map(text).filter(Boolean).join(', ')];
  }))];
}
function checkedLink(value: unknown): string | null {
  try {
    const url = new URL(text(value));
    if (url.protocol !== 'https:' || url.hostname !== 'jobs.ashbyhq.com'
      || url.username || url.password || url.port || !url.pathname.startsWith(`/${board}/`)) return null;
    return url.href;
  } catch { return null; }
}

const response = await fetch(endpoint, {
  headers: {Accept: 'application/json'}, redirect: 'error', signal: AbortSignal.timeout(20_000),
});
if (!response.ok) throw new Error(`Fonte indisponível (HTTP ${response.status}); nenhum estado de vaga foi alterado.`);
const payload = object(await response.json());
if (!Array.isArray(payload.jobs)) throw new Error('Resposta sem lista de vagas; não interpretar como encerramento de vagas.');

const seen = new Set<string>();
const skipped = {unlisted: 0, outsideBrazilOrUnknown: 0, invalid: 0, duplicate: 0};
const candidates = payload.jobs.flatMap(raw => {
  const job = object(raw);
  if (job.isListed !== true) { skipped.unlisted++; return []; }
  const locations = brazilLocations(job);
  if (!locations.length) { skipped.outsideBrazilOrUnknown++; return []; }
  const jobUrl = checkedLink(job.jobUrl), applyUrl = checkedLink(job.applyUrl);
  const title = text(job.title), externalId = text(job.id) || jobUrl;
  if (!title || !jobUrl || !applyUrl || !externalId) { skipped.invalid++; return []; }
  const dedupeKey = `ashby:${board}:${externalId}`;
  if (seen.has(dedupeKey)) { skipped.duplicate++; return []; }
  seen.add(dedupeKey);
  // workplaceType é mais específico: isRemote também aparece true em vagas híbridas.
  const workMode = ({Remote: 'Remoto', Hybrid: 'Híbrido', OnSite: 'Presencial'} as Record<string, string>)[text(job.workplaceType)] || null;
  return [{
    dedupeKey, provider: 'ashby', board, externalId, company, title, locations,
    workMode, sourceUrl: jobUrl, applyUrl, observedAt,
    publishedAt: Number.isFinite(Date.parse(text(job.publishedAt))) ? text(job.publishedAt) : null,
    status: 'draft',
  }];
});

const modes = candidates.reduce<Record<string, number>>((acc, job) => {
  const key = job.workMode || 'Não informado'; acc[key] = (acc[key] || 0) + 1; return acc;
}, {});
const report = {
  observedAt, scope: 'Brasil; localização primária ou secundária explicitamente no Brasil',
  mode: 'local-read-only', endpoint, sourceUrl,
  limitations: [
    'Uma empresa de exemplo; não representa cobertura nacional ou todos os setores.',
    'Remoto em outro país não implica elegibilidade para residentes no Brasil.',
    'Publicação no quadro não comprova que a empresa ainda esteja efetivamente selecionando.',
    'Nenhuma licença de republicação ou parceria foi estabelecida por esta leitura.',
    'Não há sincronização, agendamento ou alteração do banco de produção.',
  ],
  totalReturned: payload.jobs.length, brazilCandidates: candidates.length, modes, skipped, candidates,
};
const destination = path.resolve('artifacts', 'jobs-source-probe');
await mkdir(destination, {recursive: true});
const output = path.join(destination, `${board}.json`);
await writeFile(output, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  output, totalReturned: report.totalReturned, brazilCandidates: candidates.length,
  modes, skipped, examples: candidates.slice(0, 3).map(({title, locations, workMode, applyUrl}) => ({title, locations, workMode, applyUrl})),
}, null, 2));
