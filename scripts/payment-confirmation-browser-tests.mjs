import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { versionId } from '../features/vel/velServices.ts';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.PROFILE_TEST_ORIGIN || 'http://127.0.0.1:3041';
const output = '../artifacts/payment-confirmation';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const resume = {
  personalInfo: { name: 'Ana Teste', jobTitle: 'Atendente', email: 'controlled@example.invalid', phone: '', address: '', age: '', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '' },
  summary: '', experiences: [], education: [], courses: [], languages: [], skills: [], style: { template: 'template-modern', color: '#002e9e' },
};
const flow = { phase: 2, step: 'pix', done: ['name', 'role', 'bin'], bin: 'yes', view: 'cv', edit: false, open: true, list: false, dir: 1, expIdx: 0, eduIdx: 0, rateShown: false, period: { start: { m: 0, y: 2020 }, end: { m: 0, y: 2024 }, current: false }, msgs: [] };
try {
  for (const variant of [
    { width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 900 },
    { width: 390, height: 844, reducedMotion: 'reduce', reload: true },
  ]) {
    const page = await browser.newPage({ viewport: { width: variant.width, height: variant.height }, reducedMotion: variant.reducedMotion || 'no-preference' });
    const pix = { paymentId: 'controlled-confirmation', copyPasteCode: 'controlled-code', amount: 5, createdAt: Date.now(), snapshotKey: versionId(resume), resume, externalReference: 'controlled-reference', statusSecret: 'controlled-secret' };
    const errors = [], requests = [], heldStatus = [];
    const waitForStatus = async count => {
      const deadline = Date.now() + 5000;
      while (heldStatus.length < count) {
        if (Date.now() > deadline) throw new Error(`Expected ${count} status requests, got ${heldStatus.length}`);
        await new Promise(resolve => setTimeout(resolve, 20));
      }
    };
    let paid = false, hold = false, downloads = 0;
    page.on('pageerror', error => errors.push(error.message));
    page.on('download', () => downloads++);
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || /\.(onnx|wasm)$/.test(url.pathname)) return route.abort();
      const json = value => route.fulfill({ contentType: 'application/json', body: JSON.stringify(value) });
      if (url.pathname === '/controlled-confirmed.pdf') return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\nControlled browser fixture\n%%EOF' });
      if (!url.pathname.startsWith('/api/')) return route.continue();
      requests.push(url.pathname + url.search);
      if (url.pathname === '/api/get-payment-status') {
        assert.equal(route.request().postDataJSON().paymentId, pix.paymentId);
        if (hold) await new Promise(resolve => heldStatus.push(resolve));
        return json({ status: paid ? 'succeeded' : 'pending' });
      }
      if (url.pathname === '/api/profile' && url.searchParams.get('route') === 'download-authorize') {
        assert(paid, 'Download requires server-confirmed payment');
        const body = route.request().postDataJSON();
        assert.equal(body.paymentId, pix.paymentId);
        assert.equal(body.statusSecret, pix.statusSecret);
        return json({ renderToken: 'controlled-render-token' });
      }
      if (url.pathname === '/api/pdf/render') {
        assert.equal(route.request().postDataJSON().renderToken, 'controlled-render-token');
        return json({ files: [{ fileName: 'controlled-confirmed.pdf', downloadUrl: origin + '/controlled-confirmed.pdf' }] });
      }
      return json({});
    });
    await page.addInitScript(({ resume, flow, pix }) => {
      if (localStorage.getItem('vel:draft:v1')) return;
      sessionStorage.setItem('vel:intent:ai-enabled', '0');
      localStorage.setItem('vel:draft:v1', JSON.stringify({ resume, flow, pix, t: Date.now() }));
      localStorage.setItem('vel:pix-session:v1', JSON.stringify(pix));
    }, { resume, flow, pix });
    await page.goto(origin + '/?ui=vel', { waitUntil: 'networkidle' });
    await page.clock.install();
    await page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
    const confirmation = page.locator('.payment-confirmation');
    const panel = page.locator('.vel-composer-glass');
    await page.getByRole('button', { name: /Já fiz o pagamento/ }).click();
    await page.getByText('Ainda não recebemos a confirmação. Pode levar alguns segundos depois do pagamento.', { exact: true }).waitFor();
    assert.equal(await confirmation.count(), 0, 'Pending never shows a green confirmation');

    // A slow background poll overlaps a manual check. Both return the same success.
    hold = true; paid = true;
    await page.clock.fastForward(3100);
    await waitForStatus(1);
    await page.getByRole('button', { name: /Já fiz o pagamento/ }).click();
    await waitForStatus(2);
    hold = false;
    heldStatus[0]();
    await confirmation.waitFor();
    heldStatus[1]();
    assert.equal(await page.locator('.vel-step-scroll').getByText('Baixar currículo', { exact: true }).count(), 0);
    assert.equal(requests.filter(url => url.includes('download-authorize')).length, 0, 'Wait for thank-you card before auto-download');
    for (const button of await page.getByRole('button', { name: 'Baixar currículo', exact: true }).all()) assert(await button.isDisabled());
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.vel-composer-glass')).backgroundColor === 'rgb(7, 131, 76)' && getComputedStyle(document.querySelector('.payment-confirmation p')).opacity === '1');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: `${output}/confirmed-${variant.width}${variant.reload ? '-reduced' : ''}.png` });
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('savedResumes')).length), 1, 'Concurrent success responses save one purchase');
    assert.equal(await page.evaluate(() => localStorage.getItem('vel:pix-session:v1')), null);
    const downloaded = page.waitForEvent('download');
    if (variant.reload) {
      const motion = await confirmation.locator('.payment-confirmation-check').evaluate(element => getComputedStyle(element).animationName);
      assert.equal(motion, 'none');
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /^(Continuar editando|Revisar e baixar)$/ }).click();
      await page.locator('.vel-step-scroll').getByText('Baixar currículo', { exact: true }).waitFor();
      await page.locator('.vel-step-scroll').getByRole('button', { name: /^PDF / }).click();
    } else {
      await page.locator('.vel-step-scroll').getByText('Baixar currículo', { exact: true }).waitFor();
      assert.equal(await panel.getAttribute('data-payment-confirmed'), 'false');
    }
    await downloaded;
    assert.equal(downloads, 1, 'One automatic download for concurrent confirmations');
    assert.equal(requests.filter(url => url.includes('download-authorize')).length, 1);
    assert.equal(requests.filter(url => url === '/api/pdf/render').length, 1);
    assert.equal(requests.filter(url => url.includes('create-pix-payment')).length, 0);
    await page.locator('.vel-google-invite').waitFor();
    assert.equal(await page.locator('.vel-step-scroll').getByText('Baixar currículo', { exact: true }).count(), 0);
    assert.equal(await page.getByText('Como foi criar seu currículo?', { exact: true }).count(), 0, 'The invitation is a dedicated step after the download');
    await page.screenshot({ path: `${output}/post-download-google-${variant.width}${variant.reload ? '-reduced' : ''}.png` });
    await page.locator('.vel-google-invite').getByRole('button', { name: 'Agora não', exact: true }).click();
    await page.getByText('Como foi criar seu currículo?', { exact: true }).waitFor();
    assert.equal(await page.locator('.vel-google-invite').count(), 0, 'Dismissing the invitation opens the separate rating step');
    assert.equal(errors.length, 0, errors.join('\n'));
    await page.close();
    console.log(`PASS production flow ${variant.width}${variant.reload ? ' reduced motion + reload' : ''}: pending, server success, full green card, concurrent confirmations, authorized download`);
  }
} finally { await browser.close(); }
