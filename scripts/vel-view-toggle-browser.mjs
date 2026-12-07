import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.DOWNLOAD_TEST_ORIGIN || 'http://127.0.0.1:3016';
await mkdir('artifacts/vel-view-toggle', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
// O Chrome devolve medidas com ruído de ponto flutuante (43.99999, 44.0000076): comparar com folga
// de 0,01px mantém qualquer diferença visível reprovada sem depender de igualdade exata.
const near = (actual, expected, message) => assert(Math.abs(actual - expected) < 0.01, `${message || 'medida'}: ${actual} != ${expected}`);
async function aligned(page) {
  await page.waitForFunction(() => {
    const active = document.querySelector('.vel-view-switch button[aria-pressed="true"]')?.getBoundingClientRect();
    const pill = document.querySelector('.vel-view-selection')?.getBoundingClientRect();
    return active && pill && ['x', 'y', 'width', 'height'].every(key => Math.abs(active[key] - pill[key]) < 1);
  });
}
try {
  for (const width of [320, 390, 1440]) for (const reducedMotion of ['no-preference', 'reduce']) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/__view_toggle_test', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>' }));
    await page.goto(origin + '/__view_toggle_test');
    await page.evaluate(async () => {
      const runtime = (await import('/@react-refresh')).default;
      runtime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;
      (await import('/scripts/vel-view-toggle-fixture.mjs')).mountViewToggleFixture();
    });
    const group = page.getByRole('group', { name: 'Visualização do currículo' });
    await group.waitFor(); await aligned(page); await page.waitForTimeout(450);
    near((await group.boundingBox()).height, 44, 'altura do seletor');
    near((await group.boundingBox()).width, Math.min(264,width-24), 'largura do seletor');
    assert.equal(await page.locator('.vel-view-toggle').evaluate(el=>getComputedStyle(el).animationFillMode),'none');
    await page.screenshot({path:`artifacts/vel-view-toggle/glass-${width}-${reducedMotion}.png`});
    const cv = group.getByRole('button', { name: 'Currículo', exact: true });
    const chat = group.getByRole('button', { name: 'Conversa', exact: true });
    const jobs = group.getByRole('button', { name: 'Vagas', exact: true });
    assert.equal(await group.getByRole('button').count(),3);
    await jobs.click(); await aligned(page);
    assert.equal(await jobs.getAttribute('aria-pressed'),'true');
    near((await cv.boundingBox()).height, 36, 'Currículo keeps its approved inner height');
    await chat.click(); await aligned(page);
    const chatBox = await chat.boundingBox();
    near(chatBox.height, 36, 'altura de Conversa');
    assert.equal(await group.locator('.vel-message-count').count(), 0, 'Conversation has no message counter');
    await chat.evaluate(element => element.style.fontSize = '26px');
    await page.waitForFunction(() => document.querySelector('.vel-view-switch').getBoundingClientRect().height > 44.5);
    await aligned(page);
    const tall = await chat.boundingBox();
    assert(tall.height > chatBox.height, 'Pill grows vertically when its content needs more room');
    await chat.evaluate(element => element.style.fontSize = '');
    await page.waitForFunction(() => Math.abs(document.querySelector('.vel-view-switch').getBoundingClientRect().height - 44) < 0.01);
    await aligned(page);
    near((await group.boundingBox()).height, 44, 'Returns to the header height after content shrinks');
    await cv.focus(); await page.keyboard.press('Enter'); await aligned(page);
    assert.equal(await cv.getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Tab'); await page.keyboard.press('Space'); await aligned(page);
    assert.equal(await chat.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
    await page.screenshot({ path: `artifacts/vel-view-toggle/${width}-${reducedMotion}.png` });
    console.log(`PASS toggle ${width}px/${reducedMotion}: compact width, no counter, font resize, keyboard and bounds`);
    await page.close();
  }
} finally { await browser.close(); }
