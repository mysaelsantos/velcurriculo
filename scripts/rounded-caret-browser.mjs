/** Vite em execução; valida o cursor global sem acessar APIs reais. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.CARET_TEST_ORIGIN ?? 'http://127.0.0.1:3001';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 500, height: 850 } });
  await page.route('**/api/**', route => route.fulfill({ contentType: 'application/json', body: '{}' }));
  await page.goto(`${origin}/?ui=vel`);
  await page.getByRole('button', { name: 'Começar', exact: true }).click();
  await page.getByRole('button', { name: /Começar do zero/ }).click();
  const name = page.getByPlaceholder('Ex.: maria da silva');
  await name.fill('Maria da Silva');
  const caret = page.locator('.app-text-caret[data-visible="true"]');
  await caret.waitFor({ state: 'visible' });
  assert.equal(await caret.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(138, 148, 166)');
  assert.equal(await caret.evaluate(el => getComputedStyle(el).width), '2.5px');
  assert.equal(await caret.evaluate(el => getComputedStyle(el).borderRadius), '999px');

  // Campos inseridos depois da inicialização recebem o cursor sem configuração local.
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'caret-qa';
    host.style.cssText = 'position:fixed;inset:0;z-index:9999;background:white;padding:24px;overflow:auto';
    host.innerHTML = `<style>#caret-qa input,#caret-qa textarea{display:block;margin:12px 0;width:320px;padding:12px 18px;border:2px solid #ddd;font:18px/24px Arial;border-radius:28px;box-sizing:border-box}#caret-qa input{height:52px}</style>
      <input id="text"><input id="search" type="search"><input id="url" type="url"><input id="tel" type="tel"><input id="password" type="password"><input id="email" type="email"><input id="number" type="number"><textarea id="area" style="height:100px"></textarea>`;
    document.body.append(host);
  });
  const settle = () => page.waitForTimeout(80);
  const visible = () => caret.count();
  for (const type of ['text', 'search', 'url', 'tel', 'password']) {
    await page.locator(`#${type}`).fill('João da Silva');
    await settle();
    assert.equal(await visible(), 1, `${type}: cursor ausente`);
    assert.equal(await page.locator('.app-text-caret').count(), 1, 'cursor duplicado');
    const [fieldBox, caretBox] = await Promise.all([page.locator(`#${type}`).boundingBox(), caret.boundingBox()]);
    assert(caretBox.y > fieldBox.y && caretBox.y + caretBox.height < fieldBox.y + fieldBox.height, `${type}: cursor fora do campo`);
    if (type === 'password') assert(!await page.locator('div[data-rounded-caret-ui]').textContent().then(text => text.includes('João')), 'senha exposta no espelho');
  }
  for (const type of ['email', 'number']) {
    await page.locator(`#${type}`).focus(); await settle();
    assert.equal(await visible(), 0, `${type}: não fornece seleção nativa`);
    assert.equal(await page.locator(`#${type}`).evaluate(el => getComputedStyle(el).caretColor), 'rgb(138, 148, 166)');
  }
  await page.locator('#text').fill('Texto longo '.repeat(50)); await settle();
  assert.equal(await visible(), 1, 'cursor perdeu a rolagem horizontal');
  await page.keyboard.press('Home'); await settle();
  assert.equal(await visible(), 1);
  await page.keyboard.press('Shift+ArrowRight'); await settle();
  assert.equal(await visible(), 0, 'cursor apareceu durante seleção');
  await page.locator('#area').fill('Linha de teste\n'.repeat(20)); await settle();
  assert.equal(await visible(), 1, 'cursor perdeu a rolagem vertical');
  await page.keyboard.press('Control+Home'); await settle();
  assert.equal(await visible(), 1, 'cursor perdeu a primeira linha');

  await page.evaluate(() => {
    const modal = document.createElement('div');
    modal.id = 'caret-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:10000;background:white;padding:60px';
    modal.innerHTML = '<input id="modalText" style="font:18px Arial;padding:16px;transform:scale(.85);transform-origin:left top">';
    document.body.append(modal);
  });
  await settle();
  assert.equal(await visible(), 0, 'cursor do fundo apareceu sobre o modal');
  await page.locator('#modalText').fill('Modal'); await settle();
  assert.equal(await visible(), 1, 'cursor ausente no modal');
  await page.locator('#modalText').evaluate(el => { el.readOnly = true; }); await settle();
  assert.equal(await visible(), 0);
  await page.locator('#modalText').evaluate(el => { el.readOnly = false; }); await settle();
  assert.equal(await visible(), 1);
  await page.emulateMedia({ forcedColors: 'active' }); await settle();
  assert.equal(await visible(), 0, 'alto contraste deve usar cursor nativo');
  assert.notEqual(await page.locator('#modalText').evaluate(el => getComputedStyle(el).caretColor), 'rgba(0, 0, 0, 0)');
  await page.emulateMedia({ forcedColors: 'none', reducedMotion: 'reduce' }); await settle();
  assert.equal(await visible(), 1);
  assert.equal(await caret.evaluate(el => getComputedStyle(el).animationName), 'none');
  await page.locator('#modalText').evaluate(el => el.remove()); await settle();
  assert.equal(await page.locator('.app-text-caret').count(), 0, 'cursor órfão após fechar campo');
  console.log('OK: cursor global, cards, modal, senha, seleção, rolagem e acessibilidade.');
} finally {
  await browser.close();
}
