/**
 * Rotas /api/pdf/preview e /api/pdf/render com o motor Canva (o que o bot do WhatsApp usa).
 *
 *   - previa Canva: so com token de servico; sempre com marca d'agua; imagem PNG;
 *   - previa padrao (site): continua igual (PDF do pdfmake);
 *   - render pago: formatos validados ANTES de resgatar o token (pedido ruim nao gasta o token);
 *     um resgate gera PDF + PNG + Word, todos no bucket, e o token e marcado como usado;
 *   - render sem `formats`: continua o PDF de sempre.
 * O banco e o storage sao simulados, mas os handlers sao os de producao.
 */
export {};

process.env.SUPABASE_URL = 'https://fake.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-role';
process.env.SERVICE_TOKEN = 'servico-do-bot';

const { default: previewHandler } = await import('../api/pdf/preview.js');
const { default: renderHandler } = await import('../api/pdf/render.js');
const { PERFIS } = await import('./resume-showcase-profiles.js');

const resume = PERFIS[0].resume;
let falhas = 0;
let verificacoes = 0;
const conferir = (ok: unknown, nome: string) => {
  verificacoes++;
  if (!ok) {
    falhas++;
    console.log(`FAIL ${nome}`);
  }
};

type Chamada = { url: string; method: string; body: any };
let chamadas: Chamada[] = [];
let tokenDisponivel = true;

globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.toString());
  const method = init.method || 'GET';
  let body: any = init.body;
  try { body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body; } catch { /* binario */ }
  chamadas.push({ url: url.toString(), method, body });
  const json = (d: unknown, status = 200) => new Response(d === null ? null : JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });

  if (url.pathname.endsWith('/rest/v1/render_tokens')) {
    if (method === 'PATCH' && body?.claim_id) {
      if (!tokenDisponivel) return json([]);
      tokenDisponivel = false;
      return json([{ payment_id: 'pay-1', customer_email: resume.personalInfo.email, resume_hash: 'hash-1' }]);
    }
    if (method === 'PATCH' && body?.used_at) return json(null, 204);
  }
  if (url.pathname.endsWith('/rest/v1/transactions')) return json([{ payment_id: 'pay-1', status: 'succeeded', resume_snapshot: resume }]);
  if (url.pathname.includes('/storage/v1/object/')) return json({ Key: url.pathname, Id: 'x' });
  if (url.pathname.endsWith('/rest/v1/pdf_renders')) return json(null, 201);
  throw new Error(`fetch nao mapeado: ${method} ${url}`);
}) as typeof fetch;

function gravador() {
  return {
    statusCode: 200,
    body: undefined as any,
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { this.headers[k] = v; return this; },
    status(c: number) { this.statusCode = c; return this; },
    json(v: unknown) { this.body = v; return this; },
  };
}
async function chamar(handler: any, req: Record<string, unknown>) {
  const res = gravador();
  await handler({ method: 'POST', headers: {}, query: {}, ...req }, res);
  return res;
}

// ---- previa
const semToken = await chamar(previewHandler, { body: { resume, options: { engine: 'canva' } } });
conferir(semToken.statusCode === 401, `previa Canva sem token de servico: 401 (veio ${semToken.statusCode})`);

const previa = await chamar(previewHandler, { headers: { 'x-service-token': 'servico-do-bot' }, body: { resume, options: { engine: 'canva' } } });
conferir(previa.statusCode === 200, `previa Canva com token: 200 (veio ${previa.statusCode})`);
conferir(previa.body?.watermarked === true, 'previa Canva sempre com marca d agua');
const png = Buffer.from(String(previa.body?.pages?.[0]?.pngBase64 || ''), 'base64');
conferir(png.subarray(1, 4).toString('latin1') === 'PNG', 'previa Canva e uma imagem PNG');
conferir(png.readUInt32BE(16) === 1100, `previa em 1100 px de largura (veio ${png.length > 20 ? png.readUInt32BE(16) : '?'})`);

// a marca d'agua nos PIXELS (o campo `watermarked` e fixo na resposta: nao prova nada sozinho)
{
  const { createRequire } = await import('node:module');
  const { PNG } = createRequire(import.meta.url)('pngjs') as { PNG: { sync: { read(b: Buffer): { width: number; data: Buffer } } } };
  const { renderCanvaFiles } = await import('../server/canva/canvaFiles.js');
  const limpa = (await renderCanvaFiles(resume, { formats: ['png'], widthPx: 1100 })).files[0].bytes;
  const a = PNG.sync.read(png);
  const b = PNG.sync.read(limpa);
  let diferentes = 0;
  for (let y = 900; y < 1400; y++) {
    for (let x = 150; x < 950; x++) {
      const o = (y * a.width + x) * 4;
      if (Math.abs(a.data[o] - b.data[o]) + Math.abs(a.data[o + 1] - b.data[o + 1]) + Math.abs(a.data[o + 2] - b.data[o + 2]) > 30) diferentes++;
    }
  }
  conferir(diferentes > 5_000, `a previa da ROTA tem marca d agua nos pixels (${diferentes} px diferentes da versao limpa)`);
}

const legado = await chamar(previewHandler, { body: { resume, options: {} } });
conferir(legado.statusCode === 200 && typeof legado.body?.pdfBase64 === 'string', 'previa padrao (site) continua sendo o PDF de sempre');

// ---- render pago
chamadas = [];
tokenDisponivel = true;
const ruim = await chamar(renderHandler, { body: { renderToken: 'tok', formats: ['pdf', 'exe'] } });
conferir(ruim.statusCode === 400, `formato invalido: 400 (veio ${ruim.statusCode})`);
conferir(!chamadas.some(c => c.url.includes('/render_tokens')), 'formato invalido NAO toca no token (nao o gasta)');
conferir(tokenDisponivel, 'token continua disponivel depois do pedido ruim');

chamadas = [];
const pago = await chamar(renderHandler, { body: { renderToken: 'tok', formats: ['pdf', 'png', 'docx'] } });
conferir(pago.statusCode === 200, `render Canva pago: 200 (veio ${pago.statusCode} ${JSON.stringify(pago.body).slice(0, 120)})`);
const formatos = (pago.body?.files || []).map((f: any) => f.format).sort().join(',');
conferir(formatos === 'docx,pdf,png', `os 3 formatos foram gerados (${formatos})`);
const uploads = chamadas.filter(c => c.method === 'POST' && c.url.includes('/storage/v1/object/'));
conferir(uploads.length === 3, `3 arquivos enviados ao bucket (${uploads.length})`);
conferir(chamadas.filter(c => c.url.includes('/render_tokens') && c.body?.claim_id).length === 1, 'um unico resgate do token para os 3 formatos');
conferir(chamadas.some(c => c.url.includes('/render_tokens') && c.body?.used_at), 'token marcado como usado no fim');
conferir(chamadas.some(c => c.url.includes('/pdf_renders') && c.body?.source === 'canva'), 'PDF registrado no admin com source canva');

const reuso = await chamar(renderHandler, { body: { renderToken: 'tok', formats: ['pdf'] } });
conferir(reuso.statusCode === 403, `token ja usado nao gera de novo: 403 (veio ${reuso.statusCode})`);

console.log(`canva-routes: ${verificacoes - falhas}/${verificacoes} PASS`);
if (falhas || verificacoes < 16) process.exit(1);
