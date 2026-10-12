import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const origin = process.env.VOICE_TEST_ORIGIN || 'http://127.0.0.1:3000';
await mkdir('artifacts/vel-action-toast', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const width of [320, 390, 1440]) for (const reducedMotion of ['no-preference', 'reduce']) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.route('**/__toast_test', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0"></body>' }));
    await page.goto(origin + '/__toast_test');
    await page.evaluate(async () => {
      const runtime = (await import('/@react-refresh')).default;
      runtime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;
      (await import('/scripts/vel-action-toast-fixture.mjs')).mountActionToastFixture();
    });
    await page.waitForFunction(() => window.toastFixture);
    await page.evaluate(() => {
      window.toastOpacities = [];
      window.toastSample = setInterval(() => { const el = document.querySelector('.vel-action-toast'); if (el) window.toastOpacities.push(Number(getComputedStyle(el).opacity)); }, 16);
      window.toastFixture.show('Não entendi, Marcos. Pode repetir o que você quer fazer?');
    });
    const card = page.locator('.vel-action-toast'), position = page.locator('.vel-action-toast-position');
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.vel-action-toast')).opacity) === 1);
    if (reducedMotion === 'no-preference') assert(await page.evaluate(() => window.toastOpacities.some(n => n > 0 && n < 1)), 'Entry must animate');
    const band = await page.locator('.vel-action-toast-blur').boundingBox(), box = await card.boundingBox();
    assert(Math.abs(band.y + band.height - box.y - box.height/2) < 1); assert(Math.abs(band.height-box.height/2-40)<1); assert(band.y < box.y, 'Blur extends above the card without stacking below it');
    const fill=await page.locator('.vel-action-toast-blur-fill').boundingBox();assert(Math.abs(fill.y-box.y-box.height/2)<1);assert(Math.abs(fill.y+fill.height-box.y-box.height-120)<1,'Continuation extends below the notice without moving it');
    assert(Math.abs(box.y+box.height-(844-112))<1,'Card keeps its original bottom anchor');
    assert.equal(await page.locator('.vel-action-toast-blur-fill').evaluate(el=>getComputedStyle(el).maskImage.split('linear-gradient').length-1),2,'Bottom and side edges fade smoothly');
    assert.equal(await page.locator('.vel-action-toast-blur .gradual-blur-inner > div').count(), 5);
    const effects = await page.evaluate(() => ({ fill: getComputedStyle(document.querySelector('.vel-action-toast-blur-fill')).backdropFilter, last: getComputedStyle(document.querySelector('.vel-action-toast-blur .gradual-blur-inner').lastElementChild).backdropFilter, isolation: getComputedStyle(document.querySelector('.vel-action-toast-wrap')).isolation }));
    assert.equal(effects.fill, 'blur(32px)'); assert.equal(effects.last, 'blur(32px)'); assert.equal(effects.isolation, 'auto');
    await page.screenshot({ path: `artifacts/vel-action-toast/${width}-${reducedMotion}.png` });
    await card.getByRole('button', { name: 'Desfazer', exact: true }).click(); assert.equal(await page.evaluate(() => window.toastActions), 1);
    await page.evaluate(() => { window.toastOpacities = []; window.toastFixture.hide(); });
    if (reducedMotion === 'no-preference') {
      await page.waitForFunction(() => document.querySelector('.vel-action-toast-position')?.hasAttribute('inert'));
      assert.equal(await card.getByRole('button', { name: 'Desfazer', exact: true }).count(), 0, 'Exit controls are inaccessible');
    }
    await position.waitFor({ state: 'detached' });
    if (reducedMotion === 'no-preference') assert(await page.evaluate(() => window.toastOpacities.some(n => n > 0 && n < 1)), 'Exit must animate');
    await page.evaluate(() => window.toastFixture.show('Idade alterada.')); await card.waitFor();
    await page.evaluate(() => { window.toastFixture.hide(); setTimeout(() => window.toastFixture.show('Pedido novo.'), 50); });
    await page.waitForTimeout(350); assert.equal(await card.locator('.vel-action-toast-message').textContent(), 'Pedido novo.', 'Old exit cannot remove a new notice');
    await page.evaluate(() => window.toastFixture.reset()); await position.waitFor({ state: 'detached' });
    await page.waitForTimeout(320); assert.equal(await position.count(), 0, 'Session reset clears retained notices');
    assert.deepEqual(errors, []); await page.close(); console.log(`PASS toast ${width}/${reducedMotion}: blur band/fill, entry/exit, inert, rapid replacement and session reset`);
  }
} finally { await browser.close(); }
