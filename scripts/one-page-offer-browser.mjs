import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { PERFIS } from './resume-showcase-profiles.ts';
import { FORM_STEPS } from '../features/vel/velModel.ts';
import { buildCanvasDocument, analyzeCanvasPageAdjustment } from '../services/canvaDocument.ts';
import { collapseComposer } from './intent-browser-helpers.mjs';
import { versionId } from '../features/vel/velServices.ts';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'error' });
const output = `artifacts/one-page-offer-${Date.now()}`;
await mkdir(output, { recursive: true });
let browser;
try {
  await server.listen();
  const origin = process.env.ONE_PAGE_ORIGIN || `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const mode of (process.env.ONE_PAGE_MODES?.split(',') || ['vel', 'classic'])) for (const scenario of (process.env.ONE_PAGE_SCENARIOS?.split(',') || ['accept', 'dismiss', 'single', 'long', 'import', 'import-qr', 'cancel', 'paid'])) {
    if (scenario === 'paid' && mode === 'classic') continue;
    const page = await browser.newPage({ viewport: { width: Number(process.env.ONE_PAGE_WIDTH || 390), height: 900 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const resume = structuredClone(PERFIS[0].resume);
    resume.personalInfo.profilePicture = '/perfil.png';
    resume.experiences = Array.from({ length: scenario === 'single' ? 1 : scenario === 'long' ? 10 : 4 }, (_, i) => ({ ...resume.experiences[0], id: `offer-${i}` }));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/api/analyze-resume-pdf') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...resume, ...(scenario === 'import-qr' ? { _meta: { socials: [{ id: 'unknown', raw: '@desconhecido' }] } } : {}) }) });
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, body: '{}' });
      return route.continue();
    });
    await page.addInitScript(({ mode, resume, done, ai, paid }) => {
      sessionStorage.setItem('vel:intent:ai-enabled', ai ? '1' : '0');
      if (paid) localStorage.setItem('vel:paid-snapshots:v1', JSON.stringify([paid]));
      const key = mode === 'vel' ? 'vel:draft:v1' : 'inProgressResume';
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(mode === 'classic' ? { resumeData: resume, currentStep: 7, isFinished: false } : {
        t: Date.now(), resume, flow: { phase: 2, view: 'cv', step: 'summary', open: true, list: false, edit: false, dir: 1, done, msgs: [], bin: 'yes', period: { start: { m: 1, y: 2022 }, end: { m: 10, y: 2026 }, current: true }, expIdx: 0, eduIdx: 0, rateShown: false },
      }));
    }, { mode, resume, done: FORM_STEPS.filter(x => x !== 'summary'), ai: scenario.startsWith('import'), paid: scenario === 'paid' ? versionId(resume) : null });
    const read = () => page.evaluate(mode => { const saved = JSON.parse(localStorage.getItem(mode === 'vel' ? 'vel:draft:v1' : 'inProgressResume')); return mode === 'vel' ? saved.resume : saved.resumeData; }, mode);
    await page.goto(origin + '/?ui=' + mode);
    await page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
    const before = await read();
    if (scenario === 'paid') { await page.waitForTimeout(500); assert.equal(await page.getByTestId('resume-one-page-offer').count(), 0); assert.deepEqual(await read(), before); await page.close(); console.log('PASS vel/paid'); continue; }
    if (scenario.startsWith('import')) {
      if (mode === 'vel') {
        await collapseComposer(page);
        const input = page.getByRole('textbox', { name: 'Mensagem para a Vel' });
        await input.fill('Importar currículo'); await input.press('Enter');
        await page.getByText('Selecionar arquivo', { exact: true }).waitFor();
      } else {
        await page.getByRole('button', { name: 'Começar agora', exact: true }).click();
        await page.getByRole('button', { name: /Importar com IA/ }).click();
      }
      const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 20; return c.toDataURL('image/png').split(',')[1]; });
      await page.locator(mode === 'vel' ? 'input[type=file][accept^=".pdf,.docx"]' : '[data-modal-scroll-allowed] input[type=file]').setInputFiles({ name: 'curriculo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await page.getByRole('button', { name: /Analisar arquivo/ }).click();
      if (mode === 'classic') {
        const review = page.getByRole('button', { name: 'Manter como está', exact: true });
        await review.waitFor(); assert.equal(await page.getByTestId('resume-one-page-offer').count(), 0);
        await review.click();
      }
      if (scenario === 'import-qr') {
        const card = page.locator('[data-import-social-card="unknown"]');
        await card.waitFor(); assert.equal(await page.getByTestId('resume-one-page-offer').count(), 0);
        await card.getByRole('button', { name: 'Não usar este @', exact: true }).click();
        await page.locator('[data-import-social-card="complete"]').getByRole('button', { name: 'Pronto', exact: true }).click();
      }
    } else {
      if (mode === 'classic') await page.locator('#form-wizard').scrollIntoViewIfNeeded();
      try { await page.getByRole('button', { name: mode === 'vel' ? /Pular.*Continuar/ : 'Concluir', exact: mode === 'classic' }).click(); }
      catch (error) {
        console.log('Completion buttons', await page.evaluate(() => [...document.querySelectorAll('button')].map(b => ({ text: b.textContent, aria: b.getAttribute('aria-label'), hidden: b.closest('[aria-hidden="true"]')?.className })).slice(-20)));
        await page.screenshot({ path: `${output}/${mode}-${scenario}-completion-failure.png`, fullPage: true }); throw error;
      }
    }
    const offer = page.getByTestId('resume-one-page-offer');
    if (scenario === 'cancel') {
      if (mode === 'vel') await page.getByRole('button', { name: 'Baixar currículo', exact: true }).click();
      else { await page.reload(); await page.getByRole('button', { name: 'Continuar editando', exact: true }).click(); }
      await page.waitForTimeout(800); assert.equal(await offer.count(), 0); assert.deepEqual(await read(), before);
      assert.deepEqual(errors, []); await page.close(); console.log(`PASS ${mode}/cancel`); continue;
    }
    if (['single', 'long'].includes(scenario)) {
      await page.waitForTimeout(1000);
      assert.equal(await offer.count(), 0);
      assert.deepEqual(await read(), before);
    } else {
      try { await offer.waitFor(); } catch (error) {
        console.log('Offer diagnostics', mode, scenario, analyzeCanvasPageAdjustment(await read()), await page.locator('.vel-step-scroll').innerText().catch(() => ''), errors);
        console.log(await page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1') || '{}').flow));
        await page.screenshot({ path: `${output}/${mode}-${scenario}-failure.png` }); throw error;
      }
      await page.screenshot({ path: `${output}/${mode}-${scenario}.png` });
      const offered = await read();
      assert.equal(buildCanvasDocument(offered).pages.length, 2);
      if (mode === 'classic') {
        await page.waitForTimeout(2300);
        assert.equal(await page.locator('.preview-conversion-modal-root').count(), 0, 'Aviso de pagamento não cobre a oferta');
      }
      if (scenario === 'dismiss') {
        await offer.getByRole('button', { name: 'Manter duas páginas' }).click();
        assert.deepEqual(await read(), offered);
      } else {
        await offer.getByRole('button', { name: 'Deixar em uma página', exact: true }).click();
        await page.waitForFunction(mode => { const d = JSON.parse(localStorage.getItem(mode === 'vel' ? 'vel:draft:v1' : 'inProgressResume')); return (mode === 'vel' ? d.resume : d.resumeData).style.spacingScale < 1; }, mode);
        const after = await read();
        assert.equal(buildCanvasDocument(after).pages.length, 1);
        assert.deepEqual(after.personalInfo, offered.personalInfo);
        assert.deepEqual(after.experiences, offered.experiences);
      }
      await offer.waitFor({ state: 'detached' });
      await page.reload();
      await page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
      assert.equal(await offer.count(), 0, 'Oferta não reaparece ao reabrir rascunho');
    }
    assert.deepEqual(errors, []);
    await page.close(); console.log(`PASS ${mode}/${scenario}`);
  }
  console.log(output);
} finally { await browser?.close(); await server.close(); }
