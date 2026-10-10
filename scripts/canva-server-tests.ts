/**
 * Motor Canva no SERVIDOR (server/canva): o que o bot do WhatsApp entrega.
 *
 * Cada verificacao foi pensada para FALHAR com o defeito que ela vigia (memoria
 * "guardas que nao guardam"): pagina em branco, texto ausente (fonte nao carregada), marca
 * d'agua ausente na previa ou presente no arquivo pago, Word sem texto editavel, PDF com
 * paginas faltando e as tres correcoes do desenho (linha de base, traco do icone, espacos).
 */
import { strFromU8, unzipSync } from 'fflate';
import { createRequire } from 'node:module';
import { PERFIS } from './resume-showcase-profiles';
import { baselineOffsetFromHhea, loadDocumentPhotos, pageSvg } from '../server/canva/svgRender';
import { buildCanvaModel, renderCanvaFiles } from '../server/canva/canvaFiles';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
// pngjs vem do qrcode (sem tipos publicados); so usamos PNG.sync.read.
const { PNG } = require('pngjs') as { PNG: { sync: { read(b: Buffer): { width: number; height: number; data: Buffer } } } };

let falhas = 0;
let verificacoes = 0;
const conferir = (ok: unknown, nome: string) => {
  verificacoes++;
  if (!ok) {
    falhas++;
    console.log(`FAIL ${nome}`);
  }
};

/** Pixels "de tinta" (nao brancos) numa regiao: prova que algo foi desenhado ali. */
function tinta(png: Buffer, regiao?: { x: number; y: number; w: number; h: number }) {
  const img = PNG.sync.read(png);
  const { x = 0, y = 0, w = img.width, h = img.height } = regiao || {};
  let n = 0;
  for (let j = y; j < y + h; j++) {
    for (let i = x; i < x + w; i++) {
      const o = (j * img.width + i) * 4;
      if (img.data[o + 3] > 0 && (img.data[o] < 235 || img.data[o + 1] < 235 || img.data[o + 2] < 235)) n++;
    }
  }
  return { n, width: img.width, height: img.height };
}

// 1) metricas das fontes (as constantes medidas contra o Konva)
const offset = (arquivo: string) => baselineOffsetFromHhea(readFileSync(resolve('public', 'fonts', 'docx', arquivo)));
conferir(Math.abs(offset('Poppins-Regular.ttf') - 0.25) < 1e-4, 'Poppins: meio da caixa em = 0,2500');
conferir(Math.abs(offset('Lato-Regular.ttf') - 0.3225) < 1e-3, 'Lato: meio da caixa em = 0,3225');

// 2) as tres correcoes do desenho, no SVG
const moderno = PERFIS.find(p => p.resume.style.template === 'template-modern')!;
const minimalista = PERFIS.find(p => p.resume.style.template === 'template-minimalist' && p.resume.skills.length > 3)!;
{
  const doc = await buildCanvaModel(minimalista.resume);
  const svg = pageSvg(doc, 0, await loadDocumentPhotos(doc));
  conferir(/<text xml:space="preserve"/.test(svg), 'textos preservam espacos repetidos');
  conferir(svg.replace(/<[^>]*>/g, '').includes('  •  '), 'espaco duplo das habilidades chega ao SVG');
  // linha de base: a 1a linha de cada texto em y + alturaDaLinha/2 + fontSize * meioDaFonte (Konva)
  const walk = (n: any): any[] => (n.type === 'group' ? n.children.flatMap((c: any) => walk(c).map((d: any) => ({ ...d, x: d.x + n.x, y: d.y + n.y }))) : [n]);
  const textos = doc.pages[0].nodes.flatMap(walk).filter((n: any) => n.type === 'text' && (n.layout?.lines?.[0] || n.text));
  const meio: Record<string, number> = { Poppins: 0.25, Lato: 0.3225 };
  // todos os <text> do SVG (o mesmo texto pode aparecer mais de uma vez: cargo e titulo da experiencia)
  const noSvg = [...svg.matchAll(/<text xml:space="preserve" x="[^"]+" y="([^"]+)"[^>]*>(.*?)<\/text>/g)].map(m => ({ y: Number(m[1]), texto: m[2].replace(/<[^>]*>/g, '') }));
  const desvios = textos.map((n: any) => {
    const linha = String(n.layout?.lines?.[0] || String(n.text).split('\n')[0]).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const esperado = n.y + (n.fontSize * n.lineHeight) / 2 + n.fontSize * meio[String(n.fontFamily).split(',')[0].replace(/['"]/g, '').trim()];
    const candidatos = noSvg.filter(t => t.texto === linha).map(t => Math.abs(t.y - esperado));
    return candidatos.length ? Math.min(...candidatos) : Infinity;
  });
  conferir(textos.length > 10 && desvios.every(d => d < 0.05), `linha de base pela metrica da fonte em ${textos.length} textos (maior desvio ${Math.max(...desvios).toFixed(3)})`);
  const icone = svg.match(/<g transform="translate\([^)]*\) scale\(([\d.]+) [\d.]+\)[^"]*"[^>]*stroke-width="([\d.]+)"/);
  conferir(icone && Number(icone[2]) * Number(icone[1]) > 1.2, 'traco do icone com a espessura do Konva (nao afinado pela escala)');
}

// 3) render completo dos 3 templates
for (const perfil of PERFIS.filter((p, i, todos) => todos.findIndex(o => o.resume.style.template === p.resume.style.template) === i)) {
  const t = perfil.resume.style.template;
  const pago = await renderCanvaFiles(perfil.resume, { formats: ['png', 'pdf', 'docx'] });
  const previa = await renderCanvaFiles(perfil.resume, { formats: ['png'], watermark: 'PRÉVIA' });
  const pngs = pago.files.filter(f => f.format === 'png');

  conferir(pngs.length === pago.pageCount && pago.pageCount >= 1, `${t}: um PNG por pagina (${pngs.length}/${pago.pageCount})`);
  const pag = tinta(pngs[0].bytes);
  conferir(pag.width === 1588 && pag.height === 2246, `${t}: PNG em 1588x2246 (o mesmo do navegador)`);
  conferir(pag.n > 40_000, `${t}: pagina nao esta em branco (${pag.n} px de tinta)`);

  // texto de verdade: a pagina completa precisa ter bem mais tinta que o fundo sem texto
  const doc = await buildCanvaModel(perfil.resume);
  const fotos = await loadDocumentPhotos(doc);
  const { rasterizeSvg } = await import('../server/canva/canvaFiles');
  const fundo = tinta(await rasterizeSvg(pageSvg(doc, 0, fotos, { hideText: true }), 1588));
  conferir(pag.n - fundo.n > 20_000, `${t}: o texto foi desenhado (fontes carregadas): +${pag.n - fundo.n} px`);

  // marca d'agua: presente na previa (regiao central branca do corpo), ausente no pago
  const centro = { x: 300, y: 1500, w: 1000, h: 500 };
  const comMarca = tinta(previa.files[0].bytes, centro).n;
  const semMarca = tinta(pngs[0].bytes, centro).n;
  conferir(comMarca - semMarca > 5_000, `${t}: previa tem marca d'agua (+${comMarca - semMarca} px no centro)`);
  // ...e tambem no cabecalho escuro do Moderno (onde a marca escura sumia no azul)
  if (t === 'template-modern') {
    const cabecalho = { x: 600, y: 80, w: 700, h: 400 };
    const a = PNG.sync.read(previa.files[0].bytes);
    const b = PNG.sync.read(pngs[0].bytes);
    let mudou = 0;
    for (let j = cabecalho.y; j < cabecalho.y + cabecalho.h; j++) {
      for (let i = cabecalho.x; i < cabecalho.x + cabecalho.w; i++) {
        const o = (j * a.width + i) * 4;
        if (Math.abs(a.data[o] - b.data[o]) + Math.abs(a.data[o + 1] - b.data[o + 1]) + Math.abs(a.data[o + 2] - b.data[o + 2]) > 40) mudou++;
      }
    }
    conferir(mudou > 3_000, `${t}: marca d'agua visivel no cabecalho escuro (${mudou} px)`);
  }

  // Word: texto editavel + um fundo por pagina + fontes embutidas
  const docx = unzipSync(new Uint8Array(pago.files.find(f => f.format === 'docx')!.bytes));
  const xml = strFromU8(docx['word/document.xml']);
  const nome = String(perfil.resume.personalInfo.name);
  conferir(xml.includes(t === 'template-minimalist' ? nome.toUpperCase() : nome), `${t}: Word tem o nome como texto editavel`);
  conferir(Object.keys(docx).filter(k => k.startsWith('word/media/')).length === pago.pageCount, `${t}: Word com um fundo por pagina`);
  conferir(Object.keys(docx).filter(k => k.startsWith('word/fonts/')).length > 0, `${t}: Word com fontes embutidas`);

  // PDF: cabecalho e numero de paginas
  const pdf = pago.files.find(f => f.format === 'pdf')!.bytes.toString('latin1');
  conferir(pdf.startsWith('%PDF-'), `${t}: PDF valido`);
  conferir((pdf.match(/\/Type\s*\/Page[^s]/g) || []).length === pago.pageCount, `${t}: PDF com ${pago.pageCount} pagina(s)`);

  conferir(pago.renderMs < 15_000, `${t}: render em ${pago.renderMs} ms`);
  console.log(`${t.padEnd(20)} paginas=${pago.pageCount} render=${pago.renderMs}ms pdf=${Math.round(pago.files.find(f => f.format === 'pdf')!.bytes.length / 1024)}KB docx=${Math.round(pago.files.find(f => f.format === 'docx')!.bytes.length / 1024)}KB`);
}

// 4) seguranca: imagem externa nunca e buscada (SSRF), arquivo fora de public/ nunca e lido
{
  const resume = structuredClone(moderno.resume);
  resume.personalInfo.profilePicture = 'https://169.254.169.254/latest/meta-data/iam.png';
  const doc = await buildCanvaModel(resume);
  const fotos = await loadDocumentPhotos(doc);
  conferir([...fotos.values()].every(v => !v.includes('169.254')), 'foto com URL externa e bloqueada');
  resume.personalInfo.profilePicture = '/../../package.json';
  const fotos2 = await loadDocumentPhotos(await buildCanvaModel(resume));
  conferir(fotos2.size === 0, 'caminho fora de public/ nao e lido');
}

console.log(`canva-server: ${verificacoes - falhas}/${verificacoes} PASS`);
if (falhas || verificacoes < 30) {
  console.error(`canva-server: ${falhas} falha(s)${verificacoes < 30 ? ` | so ${verificacoes} verificacoes rodaram` : ''}`);
  process.exit(1);
}
