/** Document URLs, client navigation, accessibility, draft and checkout preservation. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.PROFILE_TEST_ORIGIN || 'http://127.0.0.1:3001';
const output = new URL('../../artifacts/public-information/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const documents = [['/termos', 'Termos e condições'], ['/privacidade', 'Política de privacidade'], ['/cookies', 'Cookies e armazenamento'], ['/como-funciona', 'Como funciona a Vel']];
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 1440, height: 900 }]) {
    const page = await browser.newPage({ viewport }), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ contentType: 'application/json', body: '{}' });
      return route.continue();
    });
    for (const [path, title] of documents) {
      await page.goto(origin + path + '?ui=vel', { waitUntil: 'networkidle' });
      await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.title(), `${title} | Vel Currículos`);
      assert.equal(await page.locator('.vel-public-page').evaluate(el => el.contains(document.activeElement)), true);
      const geometry = await page.locator('.vel-public-scroll').evaluate(el => ({ width: el.clientWidth, scrollWidth: el.scrollWidth, height: el.clientHeight, scrollHeight: el.scrollHeight }));
      assert(geometry.scrollHeight > geometry.height, 'Document must scroll inside the full-screen page');
      assert(geometry.scrollWidth <= geometry.width, 'Document must not overflow horizontally');
      assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), 'https://velcurriculo.com.br' + path);
      const logoBox = await page.getByRole('link', { name: 'Voltar à Vel Currículos', exact: true }).boundingBox();
      assert(logoBox.y >= 16 && logoBox.x + logoBox.width <= viewport.width - 15);
      assert(await page.locator('.vel-public-top-blur [style*="backdrop-filter"]').count() > 0, 'Use the shared gradual blur');
      if (viewport.width < 700) {
        const mobileNav = page.locator('.vel-public-mobile-pages');
        const active = mobileNav.locator('[aria-current="page"]');
        await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.vel-public-mobile-pages [aria-current="page"] .vel-bottom-nav-label')).opacity) === 1);
        assert.equal(await active.getAttribute('href'), path, 'Toggle selection follows the document URL');
        const toggleBox = await mobileNav.boundingBox();
        assert(toggleBox.x >= 15 && toggleBox.x + toggleBox.width <= viewport.width - 15, 'Toggle fits the mobile header margins');
        for (const item of await mobileNav.getByRole('link').all()) {
          const box = await item.boundingBox();
          assert(box.width >= 44 && box.height >= 44, 'Every toggle icon remains easy to tap');
        }
        const labelFits = await active.locator('.vel-bottom-nav-label').evaluate(el => el.firstElementChild.scrollWidth <= el.clientWidth + 1);
        assert(labelFits, 'Selected toggle label is fully visible');
        await page.getByRole('button', { name: 'Nesta página' }).click();
        const toc = page.locator('#vel-public-toc');
        await toc.getByRole('link').last().click();
        await page.waitForFunction(() => {
          const sections = document.querySelectorAll('.vel-public-section');
          const top = sections[sections.length - 1].getBoundingClientRect().y;
          return top >= 120 && top < innerHeight - 60;
        });
        const position = await page.locator('.vel-public-section').last().boundingBox();
        assert(position.y >= 120 && position.y < viewport.height - 60, `Index target stays below header blur: ${path} ${viewport.width} y=${position.y}`);
        assert.equal(new URL(page.url()).hash, '', 'Index must not enter editor hash routing');
      }
      await page.locator('.vel-public-scroll').evaluate(el => { el.scrollTop = el.scrollHeight; });
      await page.screenshot({ path: fileURLToPath(new URL(`${path.slice(1)}-${viewport.width}-end.png`, output)) });
      const footerBox = await page.locator('.vel-public-related').boundingBox();
      assert(footerBox.y + footerBox.height <= viewport.height - 60, 'Last content clears the bottom blur');
    }
    await page.goto(origin + '/?ui=vel', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Começar', exact: true }).waitFor();
    await page.evaluate(() => { window.documentIdentity = {}; window.originalWorkspace = document.querySelector('.vel-root'); });
    const before = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    const initialLinks = page.locator('.vel-intro-information');
    await initialLinks.getByRole('link', { name: 'Privacidade', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: 'Política de privacidade', exact: true }).waitFor();
    await page.locator('.vel-public-scroll').evaluate(el => { el.scrollTop = 0; });
    if (viewport.width < 700) await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.vel-public-mobile-pages')).opacity) === 1);
    await page.screenshot({ path: fileURLToPath(new URL(`privacy-${viewport.width}.png`, output)) });
    assert.equal(await page.evaluate(() => document.querySelector('.vel-root') === window.originalWorkspace), true, 'Workspace stays mounted');
    assert.equal(await page.evaluate(() => document.querySelector('.vel-root').closest('[hidden]').hasAttribute('inert')), true);
    const pageNav = page.locator(viewport.width < 700 ? '.vel-public-mobile-pages' : '.vel-public-sidebar nav');
    await pageNav.getByRole('link', { name: 'Termos', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: 'Termos e condições', exact: true }).waitFor();
    await page.goBack();
    await page.getByRole('heading', { level: 1, name: 'Política de privacidade', exact: true }).waitFor();
    await page.goForward();
    await page.getByRole('heading', { level: 1, name: 'Termos e condições', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Voltar à Vel Currículos', exact: true }).click();
    await initialLinks.waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation').length), before);
    assert.equal(await page.evaluate(() => !!window.documentIdentity && document.querySelector('.vel-root') === window.originalWorkspace), true, 'Return never reloads editor');
    assert.equal(await initialLinks.getByRole('link', { name: 'Privacidade', exact: true }).evaluate(el => el === document.activeElement), true, 'Restore keyboard focus');
    await page.getByRole('button', { name: 'Começar', exact: true }).click();
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    for (const [label, title] of [['Termos', 'Termos e condições'], ['Privacidade', 'Política de privacidade'], ['Cookies', 'Cookies e armazenamento'], ['Como funciona', 'Como funciona a Vel']]) {
      await menu.click();
      const drawer = page.locator('.vel-drawer-information');
      const link = drawer.getByRole('link', { name: label, exact: true });
      const box = await link.boundingBox();
      assert(box.y >= 0 && box.y + box.height < viewport.height, 'Drawer document links stay inside the screen');
      await link.click();
      await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
      await page.mouse.move(viewport.width / 2, viewport.height / 2);
      await page.mouse.wheel(0, 600);
      await page.waitForFunction(() => document.querySelector('.vel-public-scroll').scrollTop > 0);
      await page.getByRole('link', { name: 'Voltar à Vel Currículos', exact: true }).click();
      assert.equal(await menu.evaluate(el => el === document.activeElement), true, 'Closed drawer returns focus to menu');
    }
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(`PASS public documents ${viewport.width}: direct URLs, native scroll, blur, drawer, focus, back/forward, no reload`);
    await page.close();
  }
  // A real persisted draft starts directly at checkout; reading never checks the acceptance box.
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.route('**/api/**', route => route.fulfill({ contentType: 'application/json', body: '{}' }));
  await page.addInitScript(() => {
    const FORM_STEPS = ['name','role','bin','exp','period','edu','courses','contact','address','age','marital','cnh','style','photo','langs','skills','summary'];
    const resume = { personalInfo: { name: 'Ana Teste', jobTitle: '', email: 'controlled@example.invalid', phone: '', address: '', age: '', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '' }, summary: '', experiences: [], education: [], courses: [], languages: [], skills: [], style: { template: 'template-modern', color: '#002e9e' } };
    localStorage.setItem('vel:draft:v1', JSON.stringify({ resume, flow: { phase: 2, step: 'pay', done: FORM_STEPS, bin: 'yes', view: 'cv', edit: false, open: true, list: false, dir: 1, expIdx: 0, eduIdx: 0, rateShown: false, period: { start: { m: 0, y: 2020 }, end: { m: 0, y: 2024 }, current: false }, msgs: [{ role: 'user', text: 'Mensagem que precisa continuar aqui' }] }, t: Date.now() }));
  });
  await page.goto(origin + '/?ui=vel', { waitUntil: 'domcontentloaded' });
  // Use the restored draft offer when present.
  const continueButton = page.getByRole('button', { name: 'Continuar editando', exact: true });
  await continueButton.click();
  await page.getByRole('link', { name: 'Termos e Condições de Uso.', exact: true }).waitFor();
  assert.equal(await page.getByRole('checkbox').getAttribute('aria-checked'), 'false');
  const draftBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1')).resume);
  const checkoutUrl=page.url();
  await page.getByRole('link', { name: 'Termos e Condições de Uso.', exact: true }).click();
  await page.getByText('Termos e Condições de Uso', { exact: true }).waitFor();
  assert.equal(page.url(),checkoutUrl,'Checkout terms stay in the card');
  assert.equal(await page.locator('.vel-public-page').count(),0);
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  assert.equal(await page.getByRole('checkbox').getAttribute('aria-checked'), 'false');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1')).resume), draftBefore);
  await page.getByPlaceholder('Cupom de desconto', { exact: true }).fill('TESTE');
  for (const accepted of [false, true]) {
    if (accepted) await page.getByRole('checkbox').click();
    await page.getByRole('link', { name: 'Como usamos seus dados', exact: true }).click();
    await page.locator('.vel-step-scroll').getByText('Como usamos seus dados', { exact: true }).waitFor();
    assert.equal(page.url(), checkoutUrl, 'Checkout privacy stays in the card');
    assert.equal(await page.locator('.vel-public-page').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Li e concordo', exact: true }).count(), 0, 'Privacy cannot accept the purchase terms');
    assert.equal(await page.locator('.vel-step-scroll').getByText('10. Crianças, adolescentes e atualizações', { exact: true }).count(), 1, 'All privacy sections are available');
    await page.getByRole('button', { name: 'Voltar ao pagamento', exact: true }).click();
    assert.equal(await page.getByRole('checkbox').getAttribute('aria-checked'), String(accepted));
    assert.equal(await page.getByPlaceholder('Cupom de desconto', { exact: true }).inputValue(), 'TESTE');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1')).resume), draftBefore);
  }
  console.log('PASS checkout: draft preserved and reading documents never changes acceptance');
} finally { await browser.close(); }
