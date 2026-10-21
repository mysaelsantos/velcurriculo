import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.DOWNLOAD_TEST_ORIGIN || 'http://127.0.0.1:3016';
await mkdir('artifacts/vel-view-toggle', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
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
    assert.equal((await group.boundingBox()).height, 44);
    assert.equal((await group.boundingBox()).width, Math.min(312,width-24));
    assert.equal(await page.locator('.vel-view-toggle').evaluate(el=>getComputedStyle(el).animationFillMode),'none');
    await page.screenshot({path:`artifacts/vel-view-toggle/glass-${width}-${reducedMotion}.png`});
    const cv = group.getByRole('button', { name: 'Currículo', exact: true });
    const chat = group.getByRole('button', { name: 'Conversa 43', exact: true });
    const jobs = group.getByRole('button', { name: 'Vagas', exact: true });
    assert.equal(await group.getByRole('button').count(),3);
    await jobs.click(); await aligned(page);
    assert.equal(await jobs.getAttribute('aria-pressed'),'true');
    assert.equal((await cv.boundingBox()).height, 36, 'Currículo keeps its approved inner height');
    await chat.click(); await aligned(page);
    const chatBox = await chat.boundingBox();
    const badge = await group.locator('.vel-message-count').boundingBox();
    assert.equal(chatBox.height, 38);
    assert(badge.y - chatBox.y >= 5 && chatBox.y + chatBox.height - badge.y - badge.height >= 5, 'Counter has vertical breathing room');
    await page.getByRole('button', { name: 'Aumentar contador' }).click(); await aligned(page);
    assert.equal(await group.locator('.vel-message-count').textContent(), '12345678');
    const large = await group.getByRole('button', { name: 'Conversa 12345678' }).boundingBox();
    assert(large.width > chatBox.width, 'Selected pill grows horizontally with a wider counter');
    await group.locator('.vel-message-count').evaluate(element => element.style.fontSize = '26px');
    await page.waitForFunction(() => document.querySelector('.vel-view-switch').getBoundingClientRect().height > 44);
    await aligned(page);
    const tall = await group.getByRole('button', { name: 'Conversa 12345678' }).boundingBox();
    assert(tall.height > large.height, 'Pill grows vertically when its content needs more room');
    await group.locator('.vel-message-count').evaluate(element => element.style.fontSize = '');
    await page.waitForFunction(() => document.querySelector('.vel-view-switch').getBoundingClientRect().height === 44);
    await aligned(page);
    assert.equal((await group.boundingBox()).height, 44, 'Returns to the header height after content shrinks');
    await cv.focus(); await page.keyboard.press('Enter'); await aligned(page);
    assert.equal(await cv.getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Tab'); await page.keyboard.press('Space'); await aligned(page);
    assert.equal(await group.getByRole('button', { name: 'Conversa 12345678' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
    await page.screenshot({ path: `artifacts/vel-view-toggle/${width}-${reducedMotion}.png` });
    console.log(`PASS toggle ${width}px/${reducedMotion}: heights, content resize, counter, keyboard and bounds`);
    await page.close();
  }
} finally { await browser.close(); }
