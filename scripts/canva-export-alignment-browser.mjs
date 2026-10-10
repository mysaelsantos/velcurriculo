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

const { PNG } = createRequire(import.meta.url)('pngjs');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const output = resolve('artifacts', 'canva-export-alignment', `run-${Date.now()}`);
await mkdir(output, { recursive: true });
const rows = [], failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const leaves = (nodes, ox = 0, oy = 0) => nodes.flatMap(node => node.visible === false ? [] : node.type === 'group'
  ? leaves(node.children, ox + node.x, oy + node.y)
  : [{ ...node, x: ox + node.x, y: oy + node.y }]);
const fromUrl = value => Buffer.from(value.split(',')[1], 'base64');

// Subtract the same renderer's background: works with both white and dark headers,
// without counting pill shapes, lines or QR ink as text.
function inkBounds(image, background, node) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, count = 0, sumY = 0;
  const scale = image.width / A4_WIDTH_PX;
  for (let y = Math.max(0, Math.floor(node.y * scale) - 2); y < Math.min(image.height, Math.ceil((node.y + node.height) * scale) + 2); y++) {
    for (let x = Math.max(0, Math.floor(node.x * scale) - 2); x < Math.min(image.width, Math.ceil((node.x + node.width) * scale) + 2); x++) {
      const i = (y * image.width + x) * 4;
      if (Math.max(...[0, 1, 2].map(c => Math.abs(image.data[i + c] - background.data[i + c]))) < 75) continue;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); count++; sumY += y;
    }
  }
  return count ? { x0, y0, x1, y1, centerY: (y0 + y1) / 2, centroidY: sumY / count, count } : null;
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

  for (const item of cases) {
    const model = item.document || await buildCanvaModel(item.resume);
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
      assert.equal(actual.width, expected.width); assert.equal(actual.height, expected.height);
      const texts = leaves(canvasPage.nodes).filter(node => node.type === 'text' && node.text.trim());
      for (const node of texts) {
        const a = inkBounds(actual, bg, node), b = inkBounds(expected, refBg, node);
        const delta = a && b ? Math.abs(a.centerY - b.centerY) : Infinity;
        const horizontalDelta = a && b ? Math.abs((a.x0 + a.x1 - b.x0 - b.x1) / 2) : Infinity;
        rows.push({ case: item.label, page: pi + 1, id: node.id, align: node.verticalAlign || 'top', box: { x: node.x, y: node.y, width: node.width, height: node.height }, delta, horizontalDelta, actual: a, preview: b });
        check(delta <= 1.5, `${item.label}/p${pi + 1}/${node.id}: vertical ink center differs ${delta}px`);
        if (node.id.startsWith('skills-pill-text-') || item.label === 'alignment-matrix') {
          check(horizontalDelta <= 1.5, `${item.label}/p${pi + 1}/${node.id}: horizontal ink center differs ${horizontalDelta}px`);
        }
      }
      console.log(`${item.label}/p${pi + 1}: ${texts.length} text regions checked`);
    }
  }
  check(browserErrors.length === 0, `Browser errors: ${browserErrors.join(', ')}`);
} finally {
  await browser?.close();
  await vite.close();
}
check(rows.filter(row => row.id.startsWith('skills-pill-text-')).length >= 18, 'Pill metrics did not exercise enough skills');
check(rows.some(row => row.case === 'modern-multiline' && row.id === 'skills-pill-text-1' && row.actual?.y1 - row.actual?.y0 > 30), 'Multiline skill fixture did not wrap');
check(rows.filter(row => row.case === 'alignment-matrix').length === 12, 'Alignment matrix was incomplete');
await writeFile(join(output, 'report.json'), JSON.stringify({ rows, failures }, null, 2));
console.log(`Alignment: ${rows.length} measured text regions; ${failures.length} failure(s). Artifacts: ${output}`);
assert.equal(failures.length, 0, failures.join('\n'));
