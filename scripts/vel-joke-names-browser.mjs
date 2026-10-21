import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { collapseComposer } from './intent-browser-helpers.mjs';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const origin = process.env.JOKE_TEST_ORIGIN || 'http://127.0.0.1:3000';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
async function start(width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.on('pageerror', error => { throw error; });
  await page.goto(origin + '/?ui=vel');
  await page.getByRole('button', { name: 'Começar', exact: true }).click();
  await page.getByText('Começar do zero', { exact: true }).click();
  await page.getByPlaceholder('Ex.: maria da silva').waitFor();
  await page.waitForTimeout(500);
  return page;
}
async function observe(page) {
  await page.evaluate(() => {
    window.prankTimes = {};
    new MutationObserver(() => {
      if (!window.prankTimes.shown && document.querySelector('[data-chat-gif="prank"]')) window.prankTimes.shown = performance.now();
      if (window.prankTimes.shown && !window.prankTimes.opened && document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed') === 'false') window.prankTimes.opened = performance.now();
    }).observe(document.querySelector('.vel-root') || document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-collapsed'] });
  });
}
try {
  await mkdir('artifacts/joke-names', { recursive: true });
  for (const width of [390, 1440]) {
    const page = await start(width);
    await observe(page);
    if (width === 390) {
      await page.getByPlaceholder('Ex.: maria da silva').fill('Irineu Voce Nao Sabe Nem Eu');
      await page.getByRole('button', { name: 'Continuar', exact: true }).click();
    } else {
      await collapseComposer(page);
      const input = page.getByRole('textbox', { name: 'Mensagem para a Vel' });
      await input.fill('Meu nome é Batman Sudre');
      await input.press('Enter');
    }
    const image = page.locator('[data-chat-gif="prank"]');
    await image.waitFor({ state: 'visible' });
    const firstName = width === 390 ? 'Irineu' : 'Batman';
    assert.ok((await image.locator('..').textContent()).replace(/\s/g, '').includes(`Prazer,${firstName}!...peraaí,kkkkkk`));
    await page.waitForTimeout(5900);
    const age = await page.evaluate(() => performance.now() - window.prankTimes.shown);
    if (age < 6900) assert.equal(await page.locator('.vel-composer-glass').getAttribute('data-collapsed'), 'true', 'Card must remain collapsed before 7 seconds');
    await page.screenshot({ path: `artifacts/joke-names/${width}-reaction.png` });
    await page.waitForFunction(() => window.prankTimes.opened);
    const elapsed = await page.evaluate(() => window.prankTimes.opened - window.prankTimes.shown);
    assert.ok(elapsed >= 6900 && elapsed < 8500, `Reopen delay ${elapsed}ms`);
    await image.evaluate(img => img.decode());
    assert.equal(await page.getByPlaceholder('Ex.: maria da silva').inputValue(), '');
    await page.screenshot({ path: `artifacts/joke-names/${width}-reopened.png` });
    // Someone with a real name in the catalogue can confirm without a loop.
    await collapseComposer(page);
    await page.getByRole('button', { name: 'É meu nome mesmo', exact: true }).click();
    await page.waitForFunction(() => document.body.textContent.replace(/\s/g, '').includes('Qualcargovocêestábuscando?'));
    assert.equal(await page.locator('[data-chat-gif="prank"]').count(), 1);
    console.log(`${width}px: ${width === 390 ? 'card' : 'chat'} reaction, GIF, ${Math.round(elapsed)}ms reopen, empty field and real-name confirmation passed.`);
    await page.close();
  }
  // A new answer must supersede the delayed reopen.
  const page = await start(390);
  await collapseComposer(page);
  const input = page.getByRole('textbox', { name: 'Mensagem para a Vel' });
  await input.fill('Cuca Beludo'); await input.press('Enter');
  await page.locator('[data-chat-gif="prank"]').waitFor({ state: 'visible' });
  await input.fill('Oi'); await input.press('Enter');
  await page.waitForTimeout(7500);
  assert.equal(await page.locator('.vel-composer-glass').getAttribute('data-collapsed'), 'true');
  await page.locator('.vel-composer-glass').getByRole('button', { name: 'Etapas', exact: true }).click();
  await page.getByText('Nome', { exact: true }).click();
  await page.getByPlaceholder('Ex.: maria da silva').fill('Maria Silva');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.waitForFunction(() => document.body.textContent.replace(/\s/g, '').includes('Prazer,Maria!'));
  console.log('New input cancels delayed reopen; normal name proceeds to job title.');
  await page.close();
  const profanityPage = await start(390);
  await profanityPage.getByPlaceholder('Ex.: maria da silva').fill('porra');
  await profanityPage.getByRole('button', { name: 'Continuar', exact: true }).click();
  await profanityPage.locator('[data-chat-gif="prank"]').waitFor({ state: 'visible' });
  // Manually choosing a different card cancels the old pending reopen too.
  await profanityPage.locator('.vel-composer-glass').getByRole('button', { name: 'Etapas', exact: true }).click();
  await profanityPage.getByText('Cargo', { exact: true }).click();
  await profanityPage.waitForTimeout(7500);
  assert.equal(await profanityPage.getByPlaceholder('Ex.: maria da silva').count(), 0, 'Old timer must not replace the manually chosen job-title card');
  console.log('Single-word profanity triggers the reaction; manual card navigation cancels delayed reopen.');
  await profanityPage.close();
} finally { await browser.close(); }
