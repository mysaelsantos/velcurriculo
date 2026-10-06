import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import type { ResumeData } from '../../types.js';
import { A4_HEIGHT_MM, A4_WIDTH_MM, A4_WIDTH_PX } from '../../shared/a4.js';
import { resumeFileName } from '../../shared/resumeFileName.js';
import { buildCanvasDocument, hydrateCanvasDocumentAssets, type CanvasDocument } from '../../services/canvaDocument.js';
import { createCanvaDocxBlob } from '../../services/canvaDocxExport.js';
import { createDocxFontAsset, DOCX_FONT_SOURCES } from '../../services/canvaDocxFonts.js';
import { FONT_FILES, loadDocumentPhotos, pageSvg } from './svgRender.js';

/**
 * Arquivos do curriculo gerados pelo MOTOR CANVA no servidor (o mesmo visual do site).
 *
 * Por que existe: o PNG e o Word do site sao montados no navegador do cliente. O bot do
 * WhatsApp nao tem navegador, entao desenhamos o mesmo modelo em SVG e rasterizamos com o
 * resvg em WASM (sem binario nativo: o canvas nativo falha no build da Vercel).
 *
 * Um unico desenho alimenta os tres formatos:
 *   - PNG  : a(s) pagina(s) completa(s);
 *   - Word : o mesmo DOCX do site - pagina sem texto como fundo + texto editavel por cima;
 *   - PDF  : as paginas completas em A4 (como o PDF Canva do site).
 */

export type CanvaFormat = 'pdf' | 'png' | 'docx';

export type CanvaFile = {
  format: CanvaFormat;
  fileName: string;
  contentType: string;
  bytes: Buffer;
  /** So para PNG: qual pagina (1..n). */
  page?: number;
};

export type CanvaRenderResult = {
  files: CanvaFile[];
  pageCount: number;
  template: string;
  renderMs: number;
};

/** 2x, o mesmo pixelRatio do export do navegador (1588 x 2246 por pagina A4). */
const FULL_WIDTH_PX = A4_WIDTH_PX * 2;

let wasmReady: Promise<void> | null = null;
function ensureWasm() {
  if (!wasmReady) {
    const require = createRequire(import.meta.url);
    const wasm = readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm'));
    wasmReady = initWasm(wasm).catch(error => {
      // initWasm so pode rodar uma vez por processo: "Already initialized" nao e falha.
      if (!/already initialized/i.test(String(error?.message || error))) {
        wasmReady = null;
        throw error;
      }
    });
  }
  return wasmReady;
}

let fontBuffers: Uint8Array[] | null = null;
const loadFontBuffers = () => {
  fontBuffers ??= FONT_FILES.map(file => new Uint8Array(readFileSync(path.resolve(process.cwd(), 'public', 'fonts', 'docx', file))));
  return fontBuffers;
};

export async function rasterizeSvg(svg: string, widthPx: number): Promise<Buffer> {
  await ensureWasm();
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: widthPx },
    font: { fontBuffers: loadFontBuffers(), loadSystemFonts: false, defaultFontFamily: 'Poppins' },
  });
  const rendered = resvg.render();
  const png = Buffer.from(rendered.asPng());
  rendered.free();
  resvg.free();
  return png;
}

const docxFontAssets = () => DOCX_FONT_SOURCES.map(source => createDocxFontAsset(
  source,
  new Uint8Array(readFileSync(path.resolve(process.cwd(), 'public', 'fonts', 'docx', source.fileName))),
));

const dataUrl = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`;

async function pdfFromPages(pages: Buffer[]): Promise<Buffer> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  pages.forEach((png, index) => {
    if (index > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(dataUrl(png), 'PNG', 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, 'FAST');
  });
  return Buffer.from(pdf.output('arraybuffer'));
}

export async function buildCanvaModel(resume: ResumeData): Promise<CanvasDocument> {
  return hydrateCanvasDocumentAssets(buildCanvasDocument(resume));
}

/** Gera os arquivos pedidos a partir do curriculo (o snapshot pago, no caso do bot). */
export async function renderCanvaFiles(
  resume: ResumeData,
  options: { formats: CanvaFormat[]; watermark?: string; widthPx?: number },
): Promise<CanvaRenderResult> {
  const startedAt = Date.now();
  const formats = [...new Set(options.formats)];
  const documentModel = await buildCanvaModel(resume);
  const photos = await loadDocumentPhotos(documentModel);
  const pageIndexes = documentModel.pages.map((_, index) => index);
  const width = options.widthPx || FULL_WIDTH_PX;
  const name = resume.personalInfo?.name;

  const needFull = formats.includes('png') || formats.includes('pdf');
  const fullPages = needFull
    ? await Promise.all(pageIndexes.map(index => rasterizeSvg(pageSvg(documentModel, index, photos, { watermark: options.watermark }), width)))
    : [];

  const files: CanvaFile[] = [];
  if (formats.includes('pdf')) {
    files.push({ format: 'pdf', fileName: resumeFileName(name, 'pdf'), contentType: 'application/pdf', bytes: await pdfFromPages(fullPages) });
  }
  if (formats.includes('png')) {
    const base = resumeFileName(name, 'png').replace(/\.png$/, '');
    fullPages.forEach((bytes, index) => files.push({
      format: 'png',
      fileName: fullPages.length > 1 ? `${base}-pagina-${index + 1}.png` : `${base}.png`,
      contentType: 'image/png',
      bytes,
      page: index + 1,
    }));
  }
  if (formats.includes('docx')) {
    // Word sem marca d'agua sempre: so e gerado para quem ja pagou.
    const backgrounds = await Promise.all(pageIndexes.map(index => rasterizeSvg(pageSvg(documentModel, index, photos, { hideText: true }), FULL_WIDTH_PX)));
    const blob = createCanvaDocxBlob(documentModel, backgrounds.map(dataUrl), { fontAssets: docxFontAssets() });
    files.push({
      format: 'docx',
      fileName: resumeFileName(name, 'docx'),
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: Buffer.from(await blob.arrayBuffer()),
    });
  }

  return {
    files,
    pageCount: documentModel.pages.length,
    template: documentModel.theme.template,
    renderMs: Date.now() - startedAt,
  };
}
