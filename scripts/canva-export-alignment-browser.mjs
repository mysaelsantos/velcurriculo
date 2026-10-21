/** Compare actual server PNGs with Konva, using the same geometry and font files.
 * Region measurements catch misplaced text even when whole-page pixel differences are small.
 * Run with node --import tsx; PLAYWRIGHT_MODULE_PATH can select a bundled runtime.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { buildCanvaModel, rasterizeSvg, renderCanvaFiles } from '../server/canva/canvaFiles.ts';
import { loadDocumentPhotos, pageSvg } from '../server/canva/svgRender.ts';
import { PERFIS } from './resume-showcase-profiles.ts';
import { A4_WIDTH_PX } from '../shared/a4.ts';
import jsQR from 'jsqr';

const { PNG } = createRequire(import.meta.url)('pngjs');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const output = resolve('artifacts', 'canva-export-alignment', `run-${Date.now()}`);
await mkdir(output, { recursive: true });
const rows = [], pdfRows = [], failures = [];
let qrScans = 0;
const check = (ok, message) => { if (!ok) failures.push(message); };
const leaves = (nodes, ox = 0, oy = 0) => nodes.flatMap(node => node.visible === false ? [] : node.type === 'group'
  ? leaves(node.children, ox + node.x, oy + node.y)
  : [{ ...node, x: ox + node.x, y: oy + node.y }]);
const fromUrl = value => Buffer.from(value.split(',')[1], 'base64');

// Subtract the same renderer's background: works with both white and dark headers,
// without counting pill shapes, lines or QR ink as text.
function inkBounds(image, background, node) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, count = 0, sumY = 0;
  const bands = [];
  const scale = image.width / A4_WIDTH_PX;
  for (let y = Math.max(0, Math.floor(node.y * scale) - 2); y < Math.min(image.height, Math.ceil((node.y + node.height) * scale) + 2); y++) {
    let rowCount = 0;
    for (let x = Math.max(0, Math.floor(node.x * scale) - 2); x < Math.min(image.width, Math.ceil((node.x + node.width) * scale) + 2); x++) {
      const i = (y * image.width + x) * 4;
      if (Math.max(...[0, 1, 2].map(c => Math.abs(image.data[i + c] - background.data[i + c]))) < 75) continue;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); count++; sumY += y; rowCount++;
    }
    if (rowCount) {
      if (!bands.length || y - bands.at(-1).y1 > 3) bands.push({ y0: y, y1: y, count: rowCount });
      else { bands.at(-1).y1 = y; bands.at(-1).count += rowCount; }
    }
  }
  return count ? { x0, y0, x1, y1, centerY: (y0 + y1) / 2, centroidY: sumY / count, count, bands } : null;
}

const skills = ['Pacote Office (Word, Excel, PowerPoint, Outlook)', 'Organização', 'Gestão De Tempo', "Wilcom's Embroiderystudio", 'Corel Drwan', 'Photoshop'];
const cases = ['template-modern', 'template-classic', 'template-minimalist'].map(template => {
  const resume = structuredClone(PERFIS.find(item => item.resume.style.template === template).resume);
  resume.personalInfo.profilePicture = '';
  resume.skills = skills;
  return { label: template, resume };
});
const long = structuredClone(cases[0].resume);
long.skills = [skills[0], 'Organização, comunicação e atendimento ao cliente com planejamento de atividades e acompanhamento de equipes de trabalho '.repeat(3), ...skills.slice(1)];
cases.push({ label: 'modern-multiline', resume: long });
cases.push({ label: 'modern-multipage', resume: structuredClone(PERFIS.find(item => item.slug === '05-bullets-multipagina').resume) });
// Ajuste ativo: mede as fontes fracionárias e a nova composição em todos os exports.
for (const template of ['template-modern', 'template-classic', 'template-minimalist']) {
  const resume = structuredClone(PERFIS[0].resume);
  resume.style.template = template;
  resume.style.fitToOnePage = true;
  resume.personalInfo.profilePicture = '/perfil.png';
  const count = template === 'template-minimalist' ? 5 : 4;
  resume.experiences = Array.from({ length: count }, (_, i) => ({ ...resume.experiences[0], id: `fit-${i}` }));
  cases.push({ label: `${template}-fit`, resume });
}
for (const [index, scales] of [{fontScale:.95,spacingScale:1},{fontScale:1,spacingScale:.8},{fontScale:.9,spacingScale:.8}].entries()) {
  const resume = structuredClone(cases[5 + index].resume);
  delete resume.style.fitToOnePage;
  Object.assign(resume.style, scales);
  cases.push({label: 'manual-' + index,resume});
}
const noFit = structuredClone(PERFIS.find(item => item.slug === '07-curriculo-longo').resume);
noFit.style.fitToOnePage = true;
cases.push({ label: 'fit-fallback', resume: noFit });

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: true, open: false }, logLevel: 'error' });
let browser;
try {
  await vite.listen();
  const address = vite.httpServer.address();
  assert(address && typeof address !== 'string');
  browser = await chromium.launch({ channel: process.env.CANVA_BROWSER_CHANNEL || 'chrome', headless: true });
  const page = await browser.newPage();
  const browserErrors = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  await page.goto(`http://127.0.0.1:${address.port}/scripts/canva-docx-browser-renderer.html`);
  await page.waitForFunction(() => document.body.dataset.ready === 'true');
  await page.evaluate(async () => {
    // These are the fonts used by the server, not OS fallback fonts.
    for (const [family, weight, file] of [
      ['Poppins', '400', 'Poppins-Regular.ttf'], ['Poppins', '500', 'Poppins-Medium.ttf'],
      ['Poppins', '600', 'Poppins-SemiBold.ttf'], ['Poppins', '700', 'Poppins-Bold.ttf'],
      ['Lato', '400', 'Lato-Regular.ttf'], ['Lato', '700', 'Lato-Bold.ttf'],
    ]) {
      const face = new FontFace(family, `url(/fonts/docx/${file})`, { weight });
      document.fonts.add(await face.load());
    }
    await document.fonts.ready;
  });

  const seed = await buildCanvaModel(cases[0].resume);
  const matrix = structuredClone(seed);
  const nodes = [];
  for (const [fi, fontFamily] of ['Poppins', 'Lato'].entries()) {
    for (const [ai, verticalAlign] of ['top', 'middle', 'bottom'].entries()) {
      for (const [li, lines] of [['Texto Ágil'], ['Texto Ágil', '', 'Segunda linha']].entries()) {
        const y = 50 + (fi * 6 + ai * 2 + li) * 75;
        const base = { id: `${fontFamily}-${verticalAlign}-${li}`, name: '', x: 30, y, width: 320, height: 66, rotation: 0, locked: true, visible: true };
        nodes.push({ ...base, id: `${base.id}-bg`, type: 'rect', fill: '#e5e7eb', cornerRadius: 20 });
        nodes.push({ ...base, type: 'text', text: lines.join('\n'), rawText: lines.join('\n'), fontFamily, fontSize: 15, fontWeight: '400', fill: '#222222', align: 'center', verticalAlign,
          lineHeight: 1.3, layout: { lines, measuredHeight: lines.length * 19.5, overflow: false } });
      }
    }
  }
  matrix.pages = [{ ...seed.pages[0], nodes: [{ id: 'nested-group', name: '', type: 'group', x: 35, y: 20, width: 400, height: 960, rotation: 0, locked: true, visible: true, children: nodes }] }];
  cases.push({ label: 'alignment-matrix', document: matrix });

  // Konva draws glyphs separately for justify and letterSpacing, but whole lines
  // otherwise. Exercise kerning, ligatures, combining accents and XML characters.
  const typography = structuredClone(seed), typographyNodes = [];
  for (const [fontFamily, fontWeight] of [['Poppins', '400'], ['Poppins', '500'], ['Poppins', '600'], ['Poppins', '700'], ['Lato', '400'], ['Lato', '700']]) {
    for (const align of ['left', 'center', 'right', 'justify']) {
      for (const letterSpacing of [0, 2]) {
        const text = 'AVATAR To office fi fl Ágio & "ação"'.normalize('NFD');
        typographyNodes.push({ id: `${fontFamily}-${fontWeight}-${align}-${letterSpacing}`, name: '', type: 'text', x: 30,
          y: 30 + (typographyNodes.length % 16) * 65, width: 680, height: 50, rotation: 0, visible: true, locked: true,
          text, rawText: text, fontFamily, fontWeight, fontSize: 18, fill: '#222222', align, verticalAlign: 'middle', letterSpacing,
          lineHeight: 1.3, layout: { lines: [text], measuredHeight: 23.4, overflow: false } });
      }
    }
  }
  typography.pages = Array.from({ length: 3 }, (_, i) => ({ ...seed.pages[0], id: `typography-${i}`, nodes: typographyNodes.slice(i * 16, (i + 1) * 16) }));
  cases.push({ label: 'typography-matrix', document: typography });

  const integrity = structuredClone(seed);
  const integrityText = 'Primeira linha\nLinha intermediária\nÚltima linha';
  integrity.pages = [{ ...seed.pages[0], nodes: [{ ...typographyNodes[0], id: 'three-lines', y: 30, height: 110,
    text: integrityText, rawText: integrityText, layout: { lines: integrityText.split('\n'), measuredHeight: 70.2, overflow: false } }] }];
  cases.push({ label: 'text-integrity', document: integrity });

  for (const item of cases) {
    const model = item.document || await buildCanvaModel(item.resume);
    if (item.label.endsWith('-fit')) check(model.metadata.fitToOnePage?.status === 'adjusted', `${item.label}: fixture must exercise adjustment`);
    if (item.label === 'fit-fallback') check(model.metadata.fitToOnePage?.status === 'cannot-fit', 'fallback fixture must exceed the safe limit');
    const photos = await loadDocumentPhotos(model);
    const reference = await page.evaluate(async model => {
      const { exportCanvasDocument } = await import('/services/canvaExport.ts');
      const full = await exportCanvasDocument(model, { pixelRatio: 2, mimeType: 'image/png' });
      const background = await exportCanvasDocument(model, { pixelRatio: 2, mimeType: 'image/png', hiddenNodeTypes: ['text'] });
      return { full, background };
    }, model);
    assert.equal(reference.full.pages.length, model.pages.length);
    check(reference.full.diagnostics.missingAssets.length === 0, `${item.label}: missing browser assets`);
    const files = item.resume ? (await renderCanvaFiles(item.resume, { formats: ['png', 'pdf', 'docx'] })).files : [];
    for (const file of files) await writeFile(join(output, `${item.label}-${file.page || 1}.${file.format}`), file.bytes);
    const pdf = files.find(file => file.format === 'pdf');
    const pdfPages = pdf ? await page.evaluate(async base64 => {
      const pdfjs = await import('/node_modules/pdfjs-dist/build/pdf.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
      const document = await pdfjs.getDocument({ data: Uint8Array.from(atob(base64), char => char.charCodeAt(0)) }).promise;
      const images = [];
      try {
        for (let i = 1; i <= document.numPages; i++) {
          const pdfPage = await document.getPage(i), canvas = window.document.createElement('canvas');
          canvas.width = 1588; canvas.height = 2246;
          const viewport = pdfPage.getViewport({ scale: 1588 / pdfPage.getViewport({ scale: 1 }).width });
          await pdfPage.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          images.push(canvas.toDataURL('image/png'));
        }
      } finally { await document.destroy(); }
      return images;
    }, pdf.bytes.toString('base64')) : [];
    if (pdf) check(pdfPages.length === model.pages.length, `${item.label}: PDF lost a page`);
    for (const [pi, canvasPage] of model.pages.entries()) {
      const serverBytes = files.find(file => file.format === 'png' && file.page === pi + 1)?.bytes
        || await rasterizeSvg(pageSvg(model, pi, photos), 1588);
      const serverBackground = await rasterizeSvg(pageSvg(model, pi, photos, { hideText: true }), 1588);
      const browserBytes = fromUrl(reference.full.pages[pi].dataUrl);
      const browserBackground = fromUrl(reference.background.pages[pi].dataUrl);
      await writeFile(join(output, `${item.label}-${pi + 1}-preview.png`), browserBytes);
      await writeFile(join(output, `${item.label}-${pi + 1}-server.png`), serverBytes);
      await writeFile(join(output, `${item.label}-${pi + 1}-background.png`), serverBackground);
      const actual = PNG.sync.read(serverBytes), expected = PNG.sync.read(browserBytes);
      const bg = PNG.sync.read(serverBackground), refBg = PNG.sync.read(browserBackground);
      const pdfImage = pdf ? PNG.sync.read(fromUrl(pdfPages[pi])) : null;
      if (item.resume?.style.fitToOnePage || item.resume?.style.fontScale || item.resume?.style.spacingScale) {
        for (const qr of canvasPage.nodes.filter(node => node.type === 'qrGroup')) {
          for (const [index, entry] of qr.items.entries()) for (const [renderer, img] of [['preview', expected], ['server', actual], ['pdf', pdfImage]]) {
            if (!img) continue;
            const m = qr.metrics, scale = img.width / canvasPage.width;
            const left = Math.round((qr.x + m.padding + index * (m.qrSize + m.gap) - 4) * scale);
            const top = Math.round((qr.y + m.padding + m.itemIconSize + m.iconToQrGap - 4) * scale);
            const size = Math.round((m.qrSize + 8) * scale), crop = new Uint8ClampedArray(size * size * 4);
            for (let y = 0; y < size; y++) crop.set(img.data.subarray(((top + y) * img.width + left) * 4, ((top + y) * img.width + left + size) * 4), y * size * 4);
            check(jsQR(crop, size, size)?.data === entry.value, `${item.label}/${renderer}/${entry.id}: QR lost its destination`);
            qrScans++;
          }
        }
      }
      if (pdfImage) await writeFile(join(output, `${item.label}-${pi + 1}-pdf.png`), fromUrl(pdfPages[pi]));
      assert.equal(actual.width, expected.width); assert.equal(actual.height, expected.height);
      const texts = leaves(canvasPage.nodes).filter(node => node.type === 'text' && node.text.trim());
      for (const node of texts) {
        const a = inkBounds(actual, bg, node), b = inkBounds(expected, refBg, node);
        const delta = a && b ? Math.abs(a.centerY - b.centerY) : Infinity;
        const horizontalDelta = a && b ? Math.abs((a.x0 + a.x1 - b.x0 - b.x1) / 2) : Infinity;
        const widthDelta = a && b ? Math.abs((a.x1 - a.x0) - (b.x1 - b.x0)) : Infinity;
        const inkRatio = a && b ? a.count / b.count : 0;
        rows.push({ case: item.label, page: pi + 1, id: node.id, align: node.verticalAlign || 'top', box: { x: node.x, y: node.y, width: node.width, height: node.height }, delta, horizontalDelta, widthDelta, inkRatio, actual: a, preview: b });
        check(delta <= 1.5, `${item.label}/p${pi + 1}/${node.id}: vertical ink center differs ${delta}px`);
        // Rasterizers differ at glyph edges by about 1 px. That does not justify
        // shrinking a name by 9 px or justified text by tens of pixels.
        check(horizontalDelta <= 3, `${item.label}/p${pi + 1}/${node.id}: horizontal ink center differs ${horizontalDelta}px`);
        check(widthDelta <= 4, `${item.label}/p${pi + 1}/${node.id}: ink width differs ${widthDelta}px`);
        check(inkRatio >= 0.75 && inkRatio <= 1.3, `${item.label}/p${pi + 1}/${node.id}: ink quantity differs (${inkRatio})`);
        check(a?.bands.length === b?.bands.length, `${item.label}/p${pi + 1}/${node.id}: missing or unexpected line of text`);
        if (node.id.startsWith('skills-pill-text-') || item.label === 'alignment-matrix') {
          check(horizontalDelta <= 1.5, `${item.label}/p${pi + 1}/${node.id}: horizontal ink center differs ${horizontalDelta}px`);
        }
        if (pdfImage) {
          const p = inkBounds(pdfImage, bg, node);
          const pdfDelta = p && a ? Math.abs(p.centerY - a.centerY) : Infinity;
          const pdfWidthDelta = p && a ? Math.abs((p.x1 - p.x0) - (a.x1 - a.x0)) : Infinity;
          pdfRows.push({ case: item.label, page: pi + 1, id: node.id, delta: pdfDelta, widthDelta: pdfWidthDelta });
          check(pdfDelta <= 2 && pdfWidthDelta <= 3, `${item.label}/PDF/p${pi + 1}/${node.id}: PDF changed text position or width (${pdfDelta}/${pdfWidthDelta}px)`);
          check(p?.bands.length === a?.bands.length, `${item.label}/PDF/p${pi + 1}/${node.id}: PDF lost a line`);
        }
      }
      if (item.label === 'text-integrity') {
        const mutant = structuredClone(model);
        mutant.pages[0].nodes[0].layout.lines[1] = '';
        const missing = PNG.sync.read(await rasterizeSvg(pageSvg(mutant, 0, photos), 1588));
        const intactInk = inkBounds(actual, bg, texts[0]), missingInk = inkBounds(missing, bg, texts[0]);
        check(intactInk.bands.length === 3 && missingInk.bands.length === 2, 'Integrity guard did not detect the missing middle line');
        check(intactInk.centerY === missingInk.centerY, 'Missing-line fixture no longer proves the weakness of bounding-box checks');
      }
      console.log(`${item.label}/p${pi + 1}: ${texts.length} text regions checked`);
    }
  }
  check(browserErrors.length === 0, `Browser errors: ${browserErrors.join(', ')}`);
} finally {
  try { await browser?.close(); } finally { await vite.close(); }
}
check(rows.filter(row => row.id.startsWith('skills-pill-text-')).length >= 18, 'Pill metrics did not exercise enough skills');
check(rows.some(row => row.case === 'modern-multiline' && row.id === 'skills-pill-text-1' && row.actual?.y1 - row.actual?.y0 > 30), 'Multiline skill fixture did not wrap');
check(rows.filter(row => row.case === 'alignment-matrix').length === 12, 'Alignment matrix was incomplete');
check(rows.filter(row => row.case === 'typography-matrix').length === 48, 'Typography matrix was incomplete');
check(pdfRows.length === rows.filter(row => !['alignment-matrix', 'typography-matrix', 'text-integrity'].includes(row.case)).length, 'PDF regions were not checked');
check(qrScans >= 18, 'QR scans must exercise the adjusted exports');
await writeFile(join(output, 'report.json'), JSON.stringify({ rows, pdfRows, qrScans, failures }, null, 2));
console.log(`Alignment: ${rows.length} PNG and ${pdfRows.length} PDF text regions; ${qrScans} QR scans; ${failures.length} failure(s). Artifacts: ${output}`);
assert.equal(failures.length, 0, failures.join('\n'));
