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

import { createHash } from 'node:crypto';
import { hashResumeSnapshot } from '../server/security/resumeAuthorization.js';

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
let authorizedSnapshot:any=null,claimHash='hash-1';
let transactionReads=0, revokeDuringRender=false, failSecondClaim=false, claimCalls=0, loseTokenClaim=false;
const storedBytes=new Map<string,Buffer>();
const cache = new Map<string|null,any>();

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
      return json([{ payment_id: 'pay-1', customer_email: resume.personalInfo.email, resume_hash: claimHash,...(authorizedSnapshot?{authorized_snapshot:authorizedSnapshot,source_resume_hash:'hash-1'}:{}) }]);
    }
    if (method === 'PATCH' && body?.used_at) return json(loseTokenClaim?[]:[{id:'controlled-token'}]);
    if (method === 'PATCH' && body?.claimed_at===null) return json(null,204);
  }
  if (url.pathname.endsWith('/rest/v1/rpc/claim_paid_file_cache')) {
    claimCalls++;if(failSecondClaim&&claimCalls===2)return json({message:'Controlled outage'},503);
    return json(!cache.has('eq.' + body.cache_key_value));
  }
  if (url.pathname.endsWith('/rest/v1/paid_file_cache')) {
    if (method === 'PATCH') { cache.set(url.searchParams.get('cache_key'), body); return json([{cache_key:'test'}]); }
    return json([cache.get(url.searchParams.get('cache_key'))]);
  }
  if (url.pathname.includes('/storage/v1/object/sign/')) return json({signedURL:'/object/sign/test?token=controlled'});
  if (url.pathname.endsWith('/rest/v1/transactions')) {
    transactionReads++;
    return json(revokeDuringRender&&transactionReads>1?[]:[{ payment_id: 'pay-1', status: 'succeeded', resume_snapshot: resume }]);
  }
  if (url.pathname.includes('/storage/v1/object/')) {
    if(method==='POST') {storedBytes.set(url.pathname,Buffer.from(init.body as any));return json({ Key: url.pathname, Id: 'x' });}
    const bytes=storedBytes.get(url.pathname);if(bytes)return new Response(new Uint8Array(bytes),{status:200,headers:{'content-type':'application/pdf'}});
    return json({message:'Missing controlled file'},404);
  }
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
const ruim = await chamar(renderHandler, { body: { renderToken: 'a'.repeat(64), formats: ['pdf', 'exe'] } });
conferir(ruim.statusCode === 400, `formato invalido: 400 (veio ${ruim.statusCode})`);
conferir(!chamadas.some(c => c.url.includes('/render_tokens')), 'formato invalido NAO toca no token (nao o gasta)');
conferir(tokenDisponivel, 'token continua disponivel depois do pedido ruim');

chamadas = [];
const firstStart = performance.now();
// A purchased draft may already have files from the previous, misaligned renderer.
// Keep those cache rows: a fresh renderer must use its own namespace, not delete the
// purchase or accidentally serve the old PNG/PDF again.
const oldKeys = ['canva-2026-10-security-v1', 'canva-2026-10-text-alignment-v2'].flatMap(version => ['pdf', 'png', 'docx'].map(format => {
  const key = createHash('sha256').update(`${version}:hash-1:${format}`).digest('hex');
  cache.set(`eq.${key}`, { page_count: 1, files: [{ format, fileName: `old.${format}`, storagePath: `old/${format}` }] });
  return key;
}));
const pago = await chamar(renderHandler, { body: { renderToken: 'a'.repeat(64), formats: ['pdf', 'png', 'docx'] } });
conferir(pago.statusCode === 200, `render Canva pago: 200 (veio ${pago.statusCode} ${JSON.stringify(pago.body).slice(0, 120)})`);
const firstDownloadMs = Math.round(performance.now() - firstStart);
const formatos = (pago.body?.files || []).map((f: any) => f.format).sort().join(',');
conferir(formatos === 'docx,pdf,png', `os 3 formatos foram gerados (${formatos})`);
const uploads = chamadas.filter(c => c.method === 'POST' && c.url.includes('/storage/v1/object/') && !c.url.includes('/object/sign/'));
conferir(uploads.length === 3, `3 arquivos enviados ao bucket (${uploads.length})`);
conferir(chamadas.filter(c => c.url.endsWith('/rpc/claim_paid_file_cache')).every(c => !oldKeys.includes(c.body.cache_key_value)), 'nova exportacao nao reutiliza o cache desalinhado');
conferir(oldKeys.every(key => cache.has(`eq.${key}`)), 'cache antigo preservado sem alterar a compra');
conferir((pago.body?.files || []).every((file: any) => !file.storagePath.startsWith('old/')), 'download recebe arquivos novos para o mesmo hash pago');
conferir(chamadas.filter(c => c.url.includes('/render_tokens') && c.body?.claim_id).length === 1, 'um unico resgate do token para os 3 formatos');
conferir(chamadas.some(c => c.url.includes('/render_tokens') && c.body?.used_at), 'token marcado como usado no fim');
conferir(chamadas.some(c => c.url.includes('/pdf_renders') && c.body?.source === 'canva'), 'PDF registrado no admin com source canva');

const reuso = await chamar(renderHandler, { body: { renderToken: 'a'.repeat(64), formats: ['pdf'] } });
conferir(reuso.statusCode === 403, `token ja usado nao gera de novo: 403 (veio ${reuso.statusCode})`);

tokenDisponivel = true;
chamadas = [];
const repeatStart = performance.now();
const cached = await chamar(renderHandler, {body:{renderToken:'b'.repeat(64),formats:['pdf','png','docx']}});
const repeatedDownloadMs = Math.round(performance.now()-repeatStart);
conferir(cached.statusCode===200,'nova autorizacao entrega mesma versao paga do cache');
conferir(!chamadas.some(c=>c.method==='POST'&&c.url.includes('/storage/v1/object/')&&!c.url.includes('/object/sign/')),'download repetido nao sobe arquivos novamente');
conferir((cached.body?.files||[]).length===3,'cache preserva PDF PNG e Word');
const fs = await import('node:fs');fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/security-download-performance.json',JSON.stringify({environment:'real Canva rendering; controlled database/storage mocks; same three formats',firstDownloadMs,repeatedDownloadMs},null,2));
console.log('Download timings:',{firstDownloadMs,repeatedDownloadMs});

// Legacy clients keep their response fields while reusing the private PDF.
tokenDisponivel=true;chamadas=[];
const legacyPaid=await chamar(renderHandler,{body:{renderToken:'c'.repeat(64)}});
conferir(legacyPaid.statusCode===200&&typeof legacyPaid.body?.pdfBase64==='string','legacy paid PDF contract preserved');
tokenDisponivel=true;chamadas=[];
const legacyCached=await chamar(renderHandler,{body:{renderToken:'d'.repeat(64)}});
conferir(legacyCached.statusCode===200&&legacyCached.body?.pdfBase64===legacyPaid.body?.pdfBase64,'legacy PDF repeated delivery preserves original bytes');
conferir(!chamadas.some(c=>c.method==='POST'&&c.url.includes('/storage/v1/object/')&&!c.url.includes('/object/sign/')),'legacy repeated delivery does not render/upload again');

// Partial cache acquisition must release every acquired lease on failure.
cache.clear();tokenDisponivel=true;chamadas=[];claimCalls=0;failSecondClaim=true;
const partial=await chamar(renderHandler,{body:{renderToken:'e'.repeat(64),formats:['pdf','png','docx']}});
conferir(partial.statusCode===503,'partial cache acquisition fails temporarily');
conferir(chamadas.filter(c=>c.method==='DELETE'&&c.url.includes('/paid_file_cache')).length===2,'both acquired leases released after a partial acquisition failure');
conferir(chamadas.some(c=>c.body?.claimed_at===null),'render token lease released after failure');
failSecondClaim=false;

// Re-check payment immediately before delivery, including already cached files.
tokenDisponivel=true;chamadas=[];transactionReads=0;revokeDuringRender=true;
const revoked=await chamar(renderHandler,{body:{renderToken:'f'.repeat(64),formats:['pdf']}});
conferir(revoked.statusCode===403,'refund during preparation prevents delivery');
conferir(!chamadas.some(c=>c.body?.used_at),'revoked delivery does not consume token');
revokeDuringRender=false;

tokenDisponivel=true;chamadas=[];loseTokenClaim=true;
const lost=await chamar(renderHandler,{body:{renderToken:'a'.repeat(64),formats:['pdf']}});
conferir(lost.statusCode===503,'lost token ownership cannot report a completed delivery');
loseTokenClaim=false;

// Revised downloads use only the exact server-authorized payload and keep the paid anchor.
authorizedSnapshot={...structuredClone(resume),personalInfo:{...resume.personalInfo,name:resume.personalInfo.name+' de Souza'},style:{...resume.style,color:'#ef4444'}};
claimHash=hashResumeSnapshot(authorizedSnapshot);tokenDisponivel=true;chamadas=[];
const revised=await chamar(renderHandler,{body:{renderToken:'d'.repeat(64),formats:['pdf'],resume:{personalInfo:{name:'Unrelated attacker'}}}});
conferir(revised.statusCode===200,'a new version for the purchased person renders without a second payment');
conferir(chamadas.some(c=>c.url.includes('/pdf_renders')&&c.body?.customer_name===authorizedSnapshot.personalInfo.name),'renderer uses the authorized revised snapshot instead of arbitrary request data');
conferir(chamadas.filter(c=>c.url.includes('/rest/v1/transactions')).every(c=>new URL(c.url).searchParams.get('resume_hash')==='eq.hash-1'),'payment checks stay bound to the immutable original hash');
tokenDisponivel=true;claimHash='forged-hash';chamadas=[];
const forgedRevision=await chamar(renderHandler,{body:{renderToken:'d'.repeat(64),formats:['pdf']}});
conferir(forgedRevision.statusCode===403,'tampering with the revised hash prevents rendering');
authorizedSnapshot={...authorizedSnapshot,personalInfo:{...authorizedSnapshot.personalInfo,name:'Unrelated Person'}};
claimHash=hashResumeSnapshot(authorizedSnapshot);tokenDisponivel=true;chamadas=[];
const unrelatedRevision=await chamar(renderHandler,{body:{renderToken:'d'.repeat(64),formats:['pdf']}});
conferir(unrelatedRevision.statusCode===403,'a revised token cannot render a different person under an old purchase');
authorizedSnapshot=null;claimHash='hash-1';

console.log(`canva-routes: ${verificacoes - falhas}/${verificacoes} PASS`);
if (falhas || verificacoes < 16) process.exit(1);
