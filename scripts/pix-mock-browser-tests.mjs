import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { collapseComposer } from './intent-browser-helpers.mjs';
import { versionId } from '../features/vel/velServices.ts';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.PROFILE_TEST_ORIGIN || 'http://127.0.0.1:3041';
const output = '../artifacts/pix-mock';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const resume = {
  personalInfo: { name: 'Ana Teste', jobTitle: 'Atendente', email: 'controlled@example.invalid', phone: '', address: '', age: '', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '' },
  summary: '', experiences: [], education: [], courses: [], languages: [], skills: [], style: { template: 'template-modern', color: '#002e9e' },
};
const draft = { resume, flow: { phase: 2, step: 'contact', done: ['name', 'role', 'bin'], bin: 'yes', view: 'cv', edit: false, open: true, list: false, dir: 1, expIdx: 0, eduIdx: 0, rateShown: false, period: { start: { m: 0, y: 2020 }, end: { m: 0, y: 2024 }, current: false }, msgs: [{ role: 'user', text: 'Histórico preservado' }] } };
const storage = page => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => /paid|proof|pix|savedResumes/.test(key))));
const readDraft = page => page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1')));
const screenshot = async (page, name) => {
  await page.locator('.vel-composer-glass').evaluate(element => Promise.all(element.getAnimations({ subtree: true })
    .filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity)
    .map(animation => animation.finished.catch(() => {}))));
  await page.screenshot({ path: `${output}/${name}.png` });
};
try {
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const page = await browser.newPage({ viewport });
    const errors = [], requests = [];
    let lifetime = 900000;
    page.on('pageerror', error => errors.push(error.message));
    page.on('download', () => errors.push('Mock unexpectedly downloaded a real file'));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || /\.(onnx|wasm)$/.test(url.pathname)) return route.abort();
      if (url.pathname.startsWith('/api/')) {
        requests.push(url.pathname + url.search);
        const entry = url.pathname === '/api/profile' && url.searchParams.get('route') === 'workspace-entry';
        const expiresAt = entry ? await page.evaluate(() => Date.now()) + lifetime : 0;
        return route.fulfill({ contentType: 'application/json', headers: entry ? { 'set-cookie': 'vel_workspace=fixture; Path=/; HttpOnly; SameSite=Strict; Max-Age=900' } : {}, body: JSON.stringify(entry ? { expiresAt } : { status: 'pending' }) });
      }
      return route.continue();
    });
    const pendingPix = viewport.width === 1440 ? { paymentId: 'controlled-real-pix', copyPasteCode: 'controlled-real-code', amount: 5, createdAt: Date.now(), snapshotKey: versionId(resume), resume } : null;
    await page.addInitScript(({ draft, pendingPix }) => {
      sessionStorage.setItem('vel:intent:ai-enabled', '0');
      localStorage.setItem('vel:draft:v1', JSON.stringify({ ...draft, pix: pendingPix, t: Date.now() }));
      if (pendingPix) localStorage.setItem('vel:pix-session:v1', JSON.stringify(pendingPix));
    }, { draft, pendingPix });
    await page.goto(origin + '/?ui=vel', { waitUntil: 'networkidle' });
    if (viewport.width === 390) await page.clock.install();
    await page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
    const developer = page.getByRole('region', { name: 'Modo desenvolvedor' });
    const controls = page.getByRole('region', { name: 'Simulação de Pix' });
    const panel = page.locator('.vel-step-scroll');
    assert.equal(await page.getByRole('button', { name: /^Simular Pix / }).count(), 0, 'Mock controls require developer access');
    const enter = async () => {
      await collapseComposer(page);
      const message = page.getByRole('textbox', { name: 'Mensagem para a Vel' });
      await message.fill('314159'); await message.press('Enter');
      await developer.waitFor({ state: 'visible' });
    };
    await enter();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('vel:draft:v1'))?.flow.open === false);
    const before = await readDraft(page), paidBefore = await storage(page), callsBefore = requests.length;
    await developer.getByRole('button', { name: /^Simular Pix / }).click();
    await controls.waitFor({ state: 'visible' });
    await controls.getByRole('button', { name: 'Simular pagamento', exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('img[alt="QR Code Pix"]')?.naturalWidth > 0);
    assert(await panel.getByText(/^Aguardando pagamento/).isVisible());
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await screenshot(page, `waiting-${viewport.width}`);
    await page.getByRole('button', { name: /Já fiz o pagamento/ }).click();
    assert.equal(await panel.getByText('Baixar currículo', { exact: true }).count(), 0, 'Checking alone must not grant a simulated payment');
    await controls.getByRole('button', { name: 'Expirar agora', exact: true }).click();
    await panel.getByText('Código expirado', { exact: true }).waitFor();
    assert.equal(await controls.getByRole('button', { name: 'Simular pagamento', exact: true }).count(), 0);
    await screenshot(page, `expired-${viewport.width}`);
    await page.getByRole('button', { name: 'Gerar novo Pix', exact: true }).click();
    await controls.getByRole('button', { name: 'Simular pagamento', exact: true }).waitFor();
    if (viewport.width === 390) {
      await page.clock.fastForward(31000);
      await panel.getByText('Código expirado', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Gerar novo Pix', exact: true }).click();
      await controls.getByRole('button', { name: 'Simular pagamento', exact: true }).waitFor();
    }
    await controls.getByRole('button', { name: 'Simular pagamento', exact: true }).click();
    await page.locator('.payment-confirmation').waitFor();
    assert.equal(await panel.getByText('Baixar currículo', { exact: true }).count(), 0, 'Show confirmation before download');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.vel-composer-glass')).backgroundColor === 'rgb(7, 131, 76)' && getComputedStyle(document.querySelector('.payment-confirmation p')).opacity === '1');
    await page.screenshot({ path: `${output}/confirmed-${viewport.width}.png` });
    await panel.getByText('Baixar currículo', { exact: true }).waitFor();
    await panel.getByRole('button', { name: /^PDF / }).getByText('✓ Baixado', { exact: true }).waitFor();
    await screenshot(page, `download-${viewport.width}`);
    for (const format of [/Word \(\.docx\)/, /Imagem \(PNG\)/, /^PDF /]) {
      await panel.getByRole('button', { name: format }).click();
      await panel.getByText('Como foi criar seu currículo?', { exact: true }).waitFor();
      await page.getByRole('button', { name: '5 estrelas', exact: true }).click();
      await page.getByRole('button', { name: /Enviar avaliação/ }).click();
      await panel.getByText('Baixar currículo', { exact: true }).waitFor();
    }
    assert.deepEqual(requests.slice(callsBefore), [], 'No APIs for mock generation, status, downloads or reviews');
    assert.deepEqual(await storage(page), paidBefore, 'Mock cannot persist payment proofs, history or Pix');
    assert.deepEqual((await readDraft(page)).resume, before.resume);
    assert.deepEqual((await readDraft(page)).flow, before.flow, 'The editing flow is not replaced by mock cards');
    await controls.getByRole('button', { name: 'Encerrar simulação', exact: true }).click();
    await developer.waitFor({ state: 'visible' });
    await screenshot(page, `developer-after-exit-${viewport.width}`);
    // Closing during generation cancels all delayed transitions.
    await developer.getByRole('button', { name: /^Simular Pix / }).click();
    await controls.getByRole('button', { name: 'Encerrar simulação', exact: true }).click();
    await developer.waitFor({ state: 'visible' });
    assert.equal(await controls.count(), 0);
    if (viewport.width === 390) {
      await page.keyboard.press('Escape'); lifetime = 2500; await enter();
      await developer.getByRole('button', { name: /^Simular Pix / }).click();
      await controls.waitFor({ state: 'visible' });
      await controls.waitFor({ state: 'hidden' });
      assert(await page.getByText('O acesso de desenvolvedor venceu. A simulação foi encerrada.', { exact: true }).isVisible());
    }
    assert.deepEqual(await storage(page), paidBefore);
    if (pendingPix) {
      const resumed = page.waitForRequest(req => new URL(req.url()).pathname === '/api/get-payment-status');
      await page.getByRole('button', { name: 'Pronto', exact: true }).click();
      await resumed;
      await panel.getByText('controlled-real-code', { exact: true }).waitFor();
      assert.deepEqual(await storage(page), paidBefore, 'Real Pix is preserved and its polling resumes after leaving mock');
      assert.equal(requests.filter(url => url.includes('create-pix-payment')).length, 0);
    }
    assert.equal(errors.length, 0, errors.join('\n'));
    await page.close();
    console.log(`PASS Pix mock ${viewport.width}: QR, manual/automatic expiry, regeneration, payment, downloads, review, exit and storage isolation`);
  }
} finally { await browser.close(); }
