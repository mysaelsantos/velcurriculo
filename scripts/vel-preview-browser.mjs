/** Vite em execução; enquadramento e paginação da Vel, sem APIs reais. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.PREVIEW_TEST_ORIGIN ?? 'http://127.0.0.1:3001';
const output = new URL('../../artifacts/preview-fit/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.route('**/api/**', route => route.fulfill({ contentType: 'application/json', body: '{}' }));
  await page.goto(`${origin}/?ui=vel`);
  await page.evaluate(async () => {
    const { emptyResume } = await import('/features/vel/velModel.ts');
    const resume = emptyResume();
    resume.personalInfo.name = 'Maria da Silva';
    resume.personalInfo.jobTitle = 'Assistente administrativo';
    resume.summary = 'Profissional com experiência em atendimento e organização de processos administrativos.';
    resume.experiences = Array.from({ length: 6 }, (_, index) => ({
      id: `saved${index}`, jobTitle: 'Assistente administrativo', company: 'Empresa Exemplo', location: 'São Paulo, SP',
      startDate: 'Jan 2020', endDate: 'Dez 2024', description: 'Atendimento a clientes e organização de processos. '.repeat(25),
    }));
    localStorage.setItem('inProgressResume', JSON.stringify({ resumeData: resume }));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
  await page.waitForTimeout(700);
  await page.locator('div[style*="cursor: grab"]').last().click();
  await page.waitForTimeout(700);
  assert.equal(await page.getByText(/em qualquer parte do currículo para editar/).count(), 0);
  await page.getByRole('button', { name: 'Página 2', exact: true }).click();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.cachedCanvas = document.querySelector('.vel-preview-viewport canvas');
    window.cachedBitmap = window.cachedCanvas.toDataURL();
  });
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: /^Conversa/ }).click();
    assert.equal(await page.locator('.vel-preview-viewport').getAttribute('inert'), '');
    assert(await page.evaluate(() => window.cachedCanvas.isConnected && window.cachedCanvas === document.querySelector('.vel-preview-viewport canvas')), 'alternar desmontou o canvas');
    await page.getByRole('button', { name: 'Currículo', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Página 2', exact: true }).getAttribute('aria-current'), 'page', 'alternar perdeu a página selecionada');
    assert(await page.evaluate(() => window.cachedCanvas === document.querySelector('.vel-preview-viewport canvas') && window.cachedBitmap === window.cachedCanvas.toDataURL()), 'alternar recriou ou apagou o canvas');
  }
  await page.getByRole('button', { name: 'Página 1', exact: true }).click();
  await page.waitForTimeout(300);
  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 320, height: 568 }, { width: 844, height: 390 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(450);
    const geometry = await page.evaluate(() => {
      const stage = document.querySelector('.vel-preview-viewport');
      const paper = document.querySelector('.vel-page-frame > div > .flex > div');
      const root = document.querySelector('.vel-root');
      stage.scrollTop = 100; root.scrollTop = 100;
      return { stage: stage.getBoundingClientRect().toJSON(), paper: paper.getBoundingClientRect().toJSON(), scroll: root.scrollTop + stage.scrollTop };
    });
    assert.equal(geometry.scroll, 0, 'prévia ou tela ainda permite rolagem');
    assert(geometry.paper.top >= geometry.stage.top - 1 && geometry.paper.bottom <= geometry.stage.bottom + 1, 'folha cortada verticalmente');
    assert(geometry.paper.left >= geometry.stage.left - 1 && geometry.paper.right <= geometry.stage.right + 1, 'folha cortada horizontalmente');
    if (viewport.width === 390) await page.screenshot({ path: fileURLToPath(new URL('mobile.png', output)) });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(450);
  // A folha deve atravessar as margens de 16px durante o swipe, até a borda da tela.
  const mobileTouch = await page.context().newCDPSession(page);
  for (const direction of [-1, 1]) {
    const sheet = await page.locator('.vel-page-frame > div > .flex > div').boundingBox();
    const y = sheet.y + sheet.height / 2;
    await mobileTouch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y }] });
    await page.waitForTimeout(30);
    await mobileTouch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195 + direction * 160, y }] });
    await page.waitForTimeout(30);
    await page.screenshot({ path: fileURLToPath(new URL(direction < 0 ? 'swipe-left.png' : 'swipe-right.png', output)) });
    const visibleInMargin = await page.evaluate(({ x, y }) => {
      const frame = document.querySelector('.vel-preview-viewport .vel-page-frame');
      return frame.contains(document.elementFromPoint(x, y));
    }, { x: direction < 0 ? 8 : 382, y });
    await mobileTouch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(350);
    assert(visibleInMargin, 'margem lateral recortou a folha durante o swipe');
    assert.equal(await page.getByRole('button', { name: direction < 0 ? 'Página 2' : 'Página 1', exact: true }).getAttribute('aria-current'), 'page');
  }
  // Simula o teclado reduzindo só visualViewport, como Chrome Android e Safari.
  const viewportBox = page.locator('.vel-preview-viewport');
  const sheetBox = page.locator('.vel-page-frame > div > .flex > div');
  const fullSheet = await sheetBox.boundingBox();
  await page.getByRole('textbox', { name: 'Mensagem para a Vel' }).focus();
  await page.evaluate(() => {
    window.keyboardTestHeight = window.innerHeight;
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => window.keyboardTestHeight });
    window.resizeKeyboard = height => {
      window.keyboardTestHeight = height;
      window.visualViewport.dispatchEvent(new Event('resize'));
    };
  });
  // Inclui os primeiros quadros da animação, antes do limiar de teclado aberto.
  for (const height of [800, 760, 520, 480]) {
    await page.evaluate(height => window.resizeKeyboard(height), height);
    await page.waitForTimeout(80);
    assert(Math.abs((await sheetBox.boundingBox()).width - fullSheet.width) < 1, 'animação do teclado alterou a escala');
  }
  const keyboardSheet = await sheetBox.boundingBox();
  assert(Math.abs(keyboardSheet.width - fullSheet.width) < 1, 'teclado diminuiu a largura da folha');
  assert(Math.abs(keyboardSheet.height - fullSheet.height) < 1, 'teclado diminuiu a altura da folha');
  assert.equal(await viewportBox.getAttribute('data-scrollable'), 'true');
  await page.screenshot({ path: fileURLToPath(new URL('keyboard-top.png', output)) });
  const scrollArea = await viewportBox.boundingBox();
  // O gesto começa na folha e tem desvio horizontal: deve rolar sem paginar nem abrir edição.
  const startY = scrollArea.y + scrollArea.height - 35;
  await mobileTouch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 220, y: startY }] });
  for (let i = 1; i <= 5; i++) {
    await mobileTouch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 220 - i * 18, y: startY - i * 26 }] });
    await page.waitForTimeout(30);
  }
  await mobileTouch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(400);
  assert(await viewportBox.evaluate(el => el.scrollTop > 30), 'gesto vertical sobre a folha não rolou');
  assert.equal(await page.getByRole('button', { name: 'Página 1', exact: true }).getAttribute('aria-current'), 'page', 'rolagem vertical trocou de página');
  assert.equal(await page.getByPlaceholder('Ex.: maria da silva').count(), 0, 'rolagem abriu edição');
  assert.equal(await page.locator('.vel-page-frame').evaluate(el => getComputedStyle(el).transform), 'matrix(1, 0, 0, 1, 0, 0)', 'cancelamento deixou arraste ativo');
  await viewportBox.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await page.screenshot({ path: fileURLToPath(new URL('keyboard-bottom.png', output)) });
  const scrolledSheet = await sheetBox.boundingBox();
  const scrolledArea = await viewportBox.boundingBox();
  assert(scrolledSheet.y + scrolledSheet.height <= scrolledArea.y + scrolledArea.height - 20, 'fim da folha inacessível acima do teclado');
  // Swipe horizontal continua funcionando sobre a folha rolada, nos dois sentidos.
  for (const direction of [-1, 1]) {
    const y = scrolledArea.y + scrolledArea.height / 2;
    await mobileTouch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y }] });
    await page.waitForTimeout(30);
    await mobileTouch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195 + direction * 160, y }] });
    await page.waitForTimeout(30);
    await mobileTouch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(350);
    assert.equal(await page.getByRole('button', { name: direction < 0 ? 'Página 2' : 'Página 1', exact: true }).getAttribute('aria-current'), 'page', 'swipe com teclado aberto não paginou');
  }
  // Fechar devolve o enquadramento e remove o scroll; repetir não pode acumular encolhimento.
  for (let cycle = 0; cycle < 2; cycle++) {
    await page.evaluate(() => window.resizeKeyboard(window.innerHeight));
    await page.waitForTimeout(250);
    const restoredSheet = await sheetBox.boundingBox();
    assert(Math.abs(restoredSheet.width - fullSheet.width) < 1);
    assert(Math.abs(restoredSheet.y - fullSheet.y) < 1);
    assert.equal(await viewportBox.evaluate(el => el.scrollTop), 0);
    if (cycle === 0) {
      await page.evaluate(() => window.resizeKeyboard(500));
      await page.waitForTimeout(250);
      assert(Math.abs((await sheetBox.boundingBox()).width - fullSheet.width) < 1);
    }
  }
  await page.evaluate(() => {
    delete window.visualViewport.height;
    document.activeElement.blur();
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForTimeout(150);
  // Toque no nome ainda abre o card correspondente após o novo enquadramento.
  const paper = await page.locator('.vel-page-frame > div > .flex > div').boundingBox();
  await page.mouse.click(paper.x + paper.width * .2, paper.y + paper.width * .055);
  await page.getByPlaceholder('Ex.: maria da silva').waitFor({ state: 'visible' });
  assert.equal(await page.getByPlaceholder('Ex.: maria da silva').inputValue(), 'Maria da Silva');
  await page.locator('div[style*="cursor: grab"]').last().click();

  // Mesma prévia de produção, com estado controlado para testar entrada/saída da paginação.
  await page.evaluate(async () => {
    const resources = performance.getEntriesByType('resource').map(entry => entry.name);
    const reactModule = await import(resources.find(url => /\/react.js\?/.test(url)));
    const React = reactModule.default ?? reactModule;
    const client = await import(resources.find(url => /\/react-dom_client.js\?/.test(url)));
    const createRoot = client.createRoot ?? client.default.createRoot;
    const { default: Preview } = await import('/features/vel/VelResumePreview.tsx');
    const { emptyResume } = await import('/features/vel/velModel.ts');
    const base = emptyResume();
    base.personalInfo.name = 'Maria da Silva';
    base.personalInfo.jobTitle = 'Assistente administrativo';
    base.summary = 'Profissional com experiência em atendimento e organização.';
    window.previewBase = base;
    const host = document.createElement('div');
    host.id = 'preview-qa'; host.className = 'vel-root';
    host.style.cssText = 'position:fixed;inset:118px 16px 98px;z-index:1000;background:#eef0f4';
    document.body.append(host);
    function Fixture() {
      const [resume, setResume] = React.useState(base);
      window.setPreviewResume = setResume;
      return React.createElement(Preview, { resume, isPaid: true, showFillHints: false });
    }
    createRoot(host).render(React.createElement(Fixture));
  });
  const fixture = page.locator('#preview-qa');
  await fixture.locator('canvas').first().waitFor();
  await page.waitForTimeout(500);
  const before = await fixture.locator('.vel-page-frame > div > .flex > div').boundingBox();
  await page.evaluate(() => window.setPreviewResume({ ...window.previewBase, experiences: Array.from({ length: 6 }, (_, index) => ({
    id: `qa${index}`, jobTitle: 'Assistente administrativo', company: 'Empresa Exemplo', location: 'São Paulo, SP',
    startDate: 'Jan 2020', endDate: 'Dez 2024', description: 'Atendimento a clientes e organização de processos. '.repeat(25),
  })) }));
  await page.waitForFunction(() => document.querySelector('#preview-qa .vel-preview-pagination')?.dataset.visible === 'true');
  const samples = [];
  for (let i = 0; i < 6; i++) {
    samples.push(await fixture.locator('.vel-preview-pagination').evaluate(el => el.getBoundingClientRect().height));
    await page.waitForTimeout(80);
  }
  const after = await fixture.locator('.vel-page-frame > div > .flex > div').boundingBox();
  assert(after.y < before.y - 10, 'currículo não subiu para abrir espaço');
  assert(samples.some(height => height > 0 && height < 47), 'paginação apareceu sem transição');
  const secondPage = fixture.getByRole('button', { name: 'Página 2', exact: true });
  await secondPage.click();
  assert.equal(await secondPage.getAttribute('aria-current'), 'page');
  const touch = await page.context().newCDPSession(page);
  const swipe = async (fromX, toX) => {
    const y = after.y + after.height / 2;
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fromX, y }] });
    await page.waitForTimeout(30);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: toX, y }] });
    await page.waitForTimeout(30);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(350);
  };
  await swipe(280, 120);
  assert.equal(await fixture.getByRole('button', { name: 'Página 3', exact: true }).getAttribute('aria-current'), 'page', 'swipe não avançou');
  await swipe(120, 280);
  assert.equal(await secondPage.getAttribute('aria-current'), 'page', 'swipe não voltou');
  await page.screenshot({ path: fileURLToPath(new URL('pagination.png', output)) });
  await page.evaluate(() => window.setPreviewResume(window.previewBase));
  await page.waitForTimeout(750);
  assert.equal(await fixture.locator('.vel-preview-pagination').evaluate(el => el.getBoundingClientRect().height), 0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.equal(await fixture.locator('.vel-preview-pagination').evaluate(el => getComputedStyle(el).transitionDuration), '1e-05s');
  console.log('PASS: canvas, escala e página preservados; teclado animado, scroll por toque, swipe, edição e paginação.');
} finally { await browser.close(); }
