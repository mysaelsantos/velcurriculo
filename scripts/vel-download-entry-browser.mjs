/** Real UI, synthetic drafts and paid markers. Never creates a payment or downloads a resume. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { versionId } from '../features/vel/velServices.ts';
import { collapseComposer } from './intent-browser-helpers.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.DOWNLOAD_TEST_ORIGIN || 'http://127.0.0.1:3041';
const output = 'artifacts/vel-download-entry';
await mkdir(output, { recursive: true });
const resume = {
  personalInfo: { name: 'Ana Teste', jobTitle: 'Atendente', email: 'controlled@example.invalid', phone: '', address: '', age: '', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '' },
  summary: '', experiences: [], education: [], courses: [], languages: [], skills: [], style: { template: 'template-modern', color: '#002e9e' },
};
if (process.env.DOWNLOAD_TEST_COMPACT === '1') Object.assign(resume.style, { fontScale: .95, spacingScale: .9 });
const draft = { resume, flow: { phase: 2, step: 'contact', done: ['name', 'role', 'bin'], bin: 'yes', view: 'cv', edit: false, open: true, list: false, dir: 1, expIdx: 0, eduIdx: 0, rateShown: false, period: { start: { m: 0, y: 2020 }, end: { m: 0, y: 2024 }, current: false }, msgs: [{ role: 'user', text: 'Histórico preservado' }] } };
const key = versionId(resume);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const pages = [];
async function createPage(viewport, initialDraft = draft, pix = null, reducedMotion = 'no-preference') {
  const page = await browser.newPage({ viewport, reducedMotion, isMobile: viewport.width < 700, hasTouch: viewport.width < 700 }), errors = [], calls = [];
  pages.push(page);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (/\.(onnx|wasm)$/.test(url.pathname)) return route.abort();
    if (url.pathname.startsWith('/api/')) {
      calls.push(url.pathname);
      return route.fulfill({ contentType: 'application/json', body: url.pathname === '/api/check-pix-status' ? '{"status":"pending","approved":false}' : '{}' });
    }
    return route.continue();
  });
  await page.addInitScript(({ initialDraft, pix }) => {
    sessionStorage.setItem('vel:intent:ai-enabled', '0');
    if (initialDraft) localStorage.setItem('vel:draft:v1', JSON.stringify({ ...initialDraft, pix, t: Date.now() }));
    if (pix) localStorage.setItem('vel:pix-session:v1', JSON.stringify(pix));
  }, { initialDraft, pix });
  await page.goto(origin + '/?ui=vel', { waitUntil: 'domcontentloaded' });
  await page.locator('.vel-header-actions').waitFor();
  return { page, errors, calls };
}
const read = page => page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1')));
const header = page => page.getByRole('group', { name: 'Ações do currículo', exact: true });
async function waitStep(page, step) { await page.waitForFunction(step => JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow.step === step, step); }
async function waitToggleAlignment(page) {
  await page.waitForFunction(() => {
    const button = document.querySelector('.vel-view-switch button[aria-pressed="true"]')?.getBoundingClientRect();
    const selection = document.querySelector('.vel-view-selection')?.getBoundingClientRect();
    return button && selection && ['x', 'y', 'width', 'height'].every(key => Math.abs(button[key] - selection[key]) < 1);
  });
}
async function assertUntouched(page, expected) {
  const after = await read(page);
  assert.deepEqual(after.resume, expected.resume);
  assert.deepEqual(after.flow.done, expected.flow.done, 'Opening a download card cannot complete pending fields');
  assert.deepEqual(after.flow.msgs, expected.flow.msgs, 'Opening a download card cannot send a chat message');
}
try {
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const { page, errors, calls } = await createPage(viewport);
    assert.equal(await header(page).getByRole('button', { name: 'Baixar currículo', exact: true }).count(), 0, 'No download before the restored preview is accepted');
    const initialPlus = await header(page).getByRole('button', { name: 'Novo currículo', exact: true }).boundingBox();
    // Instala a observação antes do clique: esperar a visibilidade do botão pode
    // consumir a animação inteira em máquinas ocupadas e produzir falso negativo.
    // Página em segundo plano tem requestAnimationFrame estrangulado (~1 quadro/s): traz para frente
    // e amostra por timer, que mede o tempo real da transição.
    await page.bringToFront();
    const capture = header(page).evaluate(async element => {
      const deadline = performance.now() + 30000;
      while (element.getAttribute('data-expanded') !== 'true') {
        if (performance.now() > deadline) throw new Error('Download header did not expand');
        await new Promise(resolve => setTimeout(resolve, 16));
      }
      const frames = [], started = performance.now();
      // Pelo menos 600 ms e, sob carga, até a pílula assentar em 88 px (máximo 8 s).
      while (performance.now() - started < 600 || (Math.abs(element.getBoundingClientRect().width - 88) > .05 && performance.now() - started < 8000)) {
        const button = element.querySelector('.vel-header-new');
        frames.push({ width: element.getBoundingClientRect().width, plusRight: button.getBoundingClientRect().right, iconVisible: (() => { const pill = element.getBoundingClientRect(), icon = element.querySelector('.vel-header-download').getBoundingClientRect(); return Math.max(0, Math.min(icon.right, pill.right) - Math.max(icon.left, pill.left)) / icon.width; })() });
        await new Promise(resolve => setTimeout(resolve, 16));
      }
      return frames;
    });
    await page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
    await header(page).getByRole('button', { name: 'Baixar currículo', exact: true }).waitFor();
    const frames = await capture;
    assert(frames.some(frame => frame.width > 44 && frame.width < 87.5), 'Circle grows gradually into a pill');
    assert(Math.abs(frames.at(-1).width - 88) < .1, `Pill settles at 88px (last ${frames.at(-1).width})`);
    // O ícone não esmaece: a pílula (overflow hidden) cresce para a esquerda e o revela aos poucos.
    assert(frames.some(frame => frame.iconVisible > 0 && frame.iconVisible < 1) && Math.abs(frames.at(-1).iconVisible - 1) < .01, 'Download icon appears during the expansion');
    assert(frames.every(frame => Math.abs(frame.plusRight - initialPlus.x - initialPlus.width) < .1), 'Plus keeps its position during the animation');
    for (const button of await header(page).getByRole('button').all()) {
      const box = await button.boundingBox();
      assert.equal(box.width, 44); assert.equal(box.height, 44);
      assert(box.x >= 0 && box.x + box.width <= viewport.width);
    }
    const logo = await page.getByRole('img', { name: 'Vel currículo', exact: true }).first().boundingBox();
    const pill = await header(page).boundingBox();
    assert(logo && logo.x + logo.width <= pill.x, 'Expanding pill does not cover the logo');
    assert.equal(await page.locator('.vel-view-toggle').count(), 1, 'Download follows preview/toggle availability');
    const toggleBox = await page.locator('.vel-view-toggle > div').boundingBox();
    assert(Math.abs(toggleBox.width - Math.min(264, viewport.width - 24)) < .01, `Toggle width ${toggleBox.width}`);
    assert.equal(toggleBox.height, pill.height, 'View toggle matches the header buttons vertically');
    const glassSurfaces=await page.locator('.vel-header-actions, .vel-view-switch, button[aria-label="Menu"]').evaluateAll(els=>els.map(el=>{const s=getComputedStyle(el);return {blur:s.backdropFilter,background:s.backgroundImage,shadow:s.boxShadow};}));
    assert.equal(glassSurfaces.length,3);assert(glassSurfaces.every(s=>s.blur==='blur(16px) saturate(1.2)'&&s.background.includes('linear-gradient')),'Header and toggle use the same glass');
    assert.deepEqual(glassSurfaces[0],glassSurfaces[1]);assert.deepEqual(glassSurfaces[1],glassSurfaces[2]);
    assert.equal(await page.locator('.vel-view-toggle').evaluate(el=>getComputedStyle(el).animationFillMode),'none','Toggle entrance releases its backdrop root');
    if (viewport.width < 700) assert(toggleBox.y >= pill.y + pill.height + 15, 'Mobile toggle clears the header actions');
    const viewSwitch = page.getByRole('group', { name: 'Visualização do currículo' });
    await viewSwitch.getByRole('button', { name: /^Conversa/ }).click();
    await waitToggleAlignment(page);
    await page.screenshot({ path: `${output}/toggle-chat-${viewport.width}.png` });
    await viewSwitch.getByRole('button', { name: 'Currículo', exact: true }).click();
    await waitToggleAlignment(page);
    await page.screenshot({ path: `${output}/toggle-cv-${viewport.width}.png` });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    let before = await read(page);
    assert(before.flow.done.length < 17);
    const entryButton = header(page).getByRole('button', { name: 'Baixar currículo', exact: true });
    if (viewport.width < 700) {
      const normal = await entryButton.evaluate(element => getComputedStyle(element).backgroundColor);
      await entryButton.tap();
      assert.equal(await entryButton.evaluate(element => getComputedStyle(element).backgroundColor), normal, 'Releasing a tap restores the background without another tap or blur');
    } else await entryButton.click();
    await waitStep(page, 'pay');
    await page.getByRole('link', { name: 'Como usamos seus dados', exact: true }).waitFor();
    await assertUntouched(page, before);
    await page.screenshot({ path: `${output}/checkout-${viewport.width}.png` });
    const checkoutUrl = page.url();
    await page.getByRole('link', { name: 'Como usamos seus dados', exact: true }).click();
    await page.locator('.vel-step-scroll').getByText('Como usamos seus dados', { exact: true }).waitFor();
    assert.equal(page.url(), checkoutUrl);
    assert.equal(await page.locator('.vel-public-page').count(), 0);
    await page.waitForFunction(() => {
      const element = document.querySelector('.vel-step-scroll');
      return element?.getAttribute('data-scrollable') === 'true' && element.scrollWidth <= element.clientWidth;
    });
    const scroll = await page.locator('.vel-step-scroll').evaluate(element => ({ width: element.clientWidth, scrollWidth: element.scrollWidth }));
    assert(scroll.scrollWidth <= scroll.width, 'Privacy fits inside the card');
    await page.screenshot({ path: `${output}/privacy-${viewport.width}.png` });
    await page.getByRole('button', { name: 'Voltar ao pagamento', exact: true }).click();
    await page.getByRole('link', { name: 'Como usamos seus dados', exact: true }).waitFor();
    if (viewport.width >= 1200) {
      const sidebar = page.getByRole('complementary', { name: 'Etapas do currículo', exact: true });
      await sidebar.getByRole('button', { name: /Baixar currículo/ }).click();
    } else {
      await collapseComposer(page);
      await page.getByRole('button', { name: 'Etapas', exact: true }).click();
      await page.getByText('Etapas do currículo', { exact: true }).waitFor();
      await page.locator('.vel-step-scroll').getByRole('button', { name: /Baixar currículo/ }).click();
    }
    await waitStep(page, 'pay');
    await assertUntouched(page, before);
    // A second tab may record a purchase after the UI mounted. Click reads the current marker.
    await page.evaluate(key => localStorage.setItem('vel:paid-snapshots:v1', JSON.stringify([key])), key);
    const downloadButton = header(page).getByRole('button', { name: 'Baixar currículo', exact: true });
    await downloadButton.focus(); await page.keyboard.press('Enter');
    await waitStep(page, 'download');
    for (const format of ['PDF', 'Word (.docx)', 'Imagem (PNG)']) await page.locator('.vel-step-scroll').getByText(format, { exact: true }).first().waitFor();
    await assertUntouched(page, before);
    await page.screenshot({ path: `${output}/formats-${viewport.width}.png` });
    if (viewport.width < 1200) {
      await page.getByRole('button', { name: 'Conversa', exact: false }).click();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('vel:draft:v1')).flow.view === 'chat');
      await downloadButton.click();
      await waitStep(page, 'download');
      assert.equal((await read(page)).flow.view, 'chat', 'Opening formats preserves the selected view');
    }
    // Editing a paid version creates a different snapshot and must reopen payment.
    if (viewport.width >= 1200) {
      const sidebar = page.getByRole('complementary', { name: 'Etapas do currículo', exact: true });
      const group = sidebar.getByRole('button', { name: 'Dados pessoais', exact: true });
      if (await group.getAttribute('aria-expanded') !== 'true') await group.click();
      await sidebar.getByRole('button', { name: /\bNome\b/ }).click();
    }
    else {
      await collapseComposer(page);
      await page.getByRole('button', { name: 'Etapas', exact: true }).click();
      await page.locator('.vel-step-scroll').getByRole('button', { name: /\bNome\b/ }).click();
    }
    const nameInput = page.getByPlaceholder('Ex.: maria da silva', { exact: true });
    await nameInput.fill('Ana Teste Revisada'); await nameInput.blur();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name === 'Ana Teste Revisada');
    before = await read(page);
    await downloadButton.click(); await waitStep(page, 'pay');
    await assertUntouched(page, before);
    await header(page).getByRole('button', { name: 'Novo currículo', exact: true }).click();
    await page.getByRole('button', { name: 'Continuar neste', exact: true }).click();
    await assertUntouched(page, before);
    await header(page).getByRole('button', { name: 'Novo currículo', exact: true }).click();
    await page.getByRole('button', { name: 'Começar um novo', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.vel-header-actions')?.getAttribute('data-expanded') === 'false');
    assert.equal(await header(page).getByRole('button', { name: 'Baixar currículo', exact: true }).count(), 0, 'New resume returns the pill to a circle');
    assert.equal(calls.filter(path => /create-pix|render-paid|download/.test(path)).length, 0, 'No purchase or file generation merely by opening the cards');
    assert.deepEqual(errors, []);
    console.log(`PASS download entries ${viewport.width}: animated pill, incomplete resume, list/sidebar, fresh paid marker, formats, version change, keyboard and preserved data`);
    await page.close();
  }
  const pix = { paymentId: 'controlled-pix', copyPasteCode: 'controlled-code', amount: 5, snapshotKey: key, createdAt: Date.now(), resume };
  const pending = await createPage({ width: 390, height: 844 }, draft, pix);
  await pending.page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
  await waitStep(pending.page, 'pix');
  await header(pending.page).getByRole('button', { name: 'Baixar currículo', exact: true }).click();
  await waitStep(pending.page, 'pix');
  assert.equal((await read(pending.page)).pix.paymentId, pix.paymentId);
  assert.equal(pending.calls.filter(path => /create-pix/.test(path)).length, 0, 'Reuse a matching Pix instead of creating another');
  assert.deepEqual(pending.errors, []);
  await pending.page.close();
  const reduced = await createPage({ width: 390, height: 844 }, draft, null, 'reduce');
  await reduced.page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
  assert(await header(reduced.page).evaluate(element => parseFloat(getComputedStyle(element).transitionDuration) <= .00001), 'Reduced motion makes expansion instantaneous, including the shared override');
  assert.equal(await reduced.page.locator('.vel-header-download svg').evaluate(element => getComputedStyle(element).animationName), 'none');
  assert.deepEqual(reduced.errors, []);
  await reduced.page.close();
  const noEmailDraft = { ...draft, resume: { ...resume, personalInfo: { ...resume.personalInfo, email: '' } } };
  const noEmail = await createPage({ width: 390, height: 844 }, noEmailDraft);
  await noEmail.page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
  await header(noEmail.page).getByRole('button', { name: 'Baixar currículo', exact: true }).click();
  await waitStep(noEmail.page, 'pay');
  await noEmail.page.getByPlaceholder('Seu e-mail (para o comprovante)', { exact: true }).waitFor();
  await assertUntouched(noEmail.page, noEmailDraft);
  assert.deepEqual(noEmail.errors, []);
  await noEmail.page.close();
  const fresh = await createPage({ width: 390, height: 844 }, null);
  await fresh.page.getByRole('button', { name: 'Começar', exact: true }).click();
  assert.equal(await header(fresh.page).getByRole('button', { name: 'Baixar currículo', exact: true }).count(), 0);
  assert.equal(await header(fresh.page).evaluate(element => element.getBoundingClientRect().width), 44);
  await collapseComposer(fresh.page);
  await fresh.page.getByRole('button', { name: 'Etapas', exact: true }).click();
  assert.equal(await fresh.page.locator('.vel-step-scroll').getByRole('button', { name: /Baixar currículo/ }).count(), 0);
  assert.deepEqual(fresh.errors, []);
  console.log('PASS matching Pix, reduced motion and fresh resume without a preview');
} finally { await browser.close(); }
