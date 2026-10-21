import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { versionId } from '../features/vel/velServices.ts';
const origin = process.env.PROFILE_TEST_ORIGIN || 'http://127.0.0.1:3005';
assert(['localhost', '127.0.0.1'].includes(new URL(origin).hostname));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const output = 'artifacts/google-account';
await mkdir(output, { recursive: true });
const resume = { personalInfo: { name: 'Nome no currículo', jobTitle: 'Atendente', email: 'controlled@example.invalid', phone: '', address: '', profilePicture: '' }, summary: '', experiences: [], education: [], courses: [], languages: [], skills: [], style: { template: 'template-modern', color: '#002e9e' } };
const flow = { phase: 2, step: 'contact', done: ['name', 'role', 'bin'], bin: 'yes', view: 'cv', edit: false, open: true, list: false, dir: 1, expIdx: 0, eduIdx: 0, rateShown: false, period: { start: { m: 0, y: 2020 }, end: { m: 0, y: 2024 }, current: false }, msgs: [] };
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'controlled@example.invalid', app_metadata: { provider: 'google', providers: ['google'] }, user_metadata: { full_name: 'Pessoa Google', avatar_url: 'https://lh3.googleusercontent.com/test-photo' } };
try {
  for (const variant of [{ paid: false }, { paid: true }, { paid: true, signedIn: true }, { paid: true, legacy: true }, { paid: true, width: 320 }, { paid: true, fail: true }]) {
    const page = await browser.newPage({ viewport: { width: variant.width || 390, height: 844 } });
    const errors = [], authorizations = [];
    let fileStarted, releaseFile;
    const fileRequested = new Promise(resolve => { fileStarted = resolve; });
    const fileGate = new Promise(resolve => { releaseFile = resolve; });
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/auth/v1/authorize') {
        authorizations.push(url.href);
        assert.equal(url.searchParams.get('provider'), 'google');
        assert.equal(url.searchParams.get('code_challenge_method'), 's256');
        assert.equal(new URL(url.searchParams.get('redirect_to')).searchParams.get('next'), 'profile');
        return route.fulfill({ contentType: 'text/html', body: '<p>Controlled Google authorization</p>' });
      }
      if (url.pathname === '/auth/v1/logout') return route.fulfill({ contentType: 'application/json', body: '{}' });
      if (url.hostname === 'lh3.googleusercontent.com') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#4285f4"/></svg>' });
      if (url.origin !== origin || /\.(onnx|wasm)$/.test(url.pathname)) return route.abort();
      if (url.pathname === '/controlled.pdf') {
        fileStarted();
        await fileGate;
        return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\nControlled fixture\n%%EOF' });
      }
      if (url.pathname === '/api/profile' && url.searchParams.get('route') === 'download-authorize') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ renderToken: 'controlled' }) });
      if (url.pathname === '/api/pdf/render') return route.fulfill({ status: variant.fail ? 500 : 200, contentType: 'application/json', body: JSON.stringify(variant.fail ? { message: 'Controlled download failure' } : { files: [{ fileName: 'controlled.pdf', downloadUrl: origin + '/controlled.pdf' }] }) });
      if (url.pathname.startsWith('/api/')) return route.fulfill({ contentType: 'application/json', body: '{}' });
      return route.continue();
    });
    await page.addInitScript(({ resume, flow, key, variant, user }) => {
      sessionStorage.setItem('vel:intent:ai-enabled', '0');
      localStorage.setItem('vel:draft:v1', JSON.stringify({ resume, flow, t: Date.now() }));
      if (variant.paid) localStorage.setItem('vel:paid-snapshots:v1', JSON.stringify([key]));
      if (variant.signedIn || variant.legacy) {
        const currentUser = variant.legacy ? { ...user, app_metadata: { provider: 'email', providers: ['email'] } } : user;
        const token = ['e30', btoa(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, amr: [{ method: variant.legacy ? 'password' : 'oauth' }] })), 'fixture'].join('.');
        localStorage.setItem('sb-bfvfuffwbkgncbcwcvjc-auth-token', JSON.stringify({ access_token: token, refresh_token: 'fixture', expires_at: Math.floor(Date.now() / 1000) + 3600, user: currentUser }));
      }
    }, { resume, flow, key: versionId(resume), variant, user });
    await page.goto(origin + '/?ui=vel', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
    await page.locator('.vel-header-actions').getByRole('button', { name: 'Baixar currículo', exact: true }).click();
    const invite = page.locator('.vel-google-invite');
    assert.equal(await invite.count(), 0, 'Payment and opening the download options do not show the login invitation');
    if (variant.paid) {
      const pdf = page.locator('.vel-step-scroll').getByRole('button', { name: /^PDF / });
      if (variant.fail) {
        await page.clock.install();
        await Promise.all([page.waitForResponse(response => new URL(response.url()).pathname === '/api/pdf/render'), pdf.click()]);
        await pdf.getByText('Baixar', { exact: true }).waitFor();
        await page.clock.fastForward(2000);
        assert.equal(await invite.count(), 0, 'Failed downloads never show a success invitation');
      } else {
        const downloaded = page.waitForEvent('download');
        await pdf.click();
        await fileRequested;
        assert.equal(await invite.count(), 0, 'The invitation waits until the file has finished downloading');
        releaseFile();
        await downloaded;
        if (variant.signedIn) {
          await page.getByText('Como foi criar seu currículo?', { exact: true }).waitFor();
          assert.equal(await invite.count(), 0, 'Signed-in users proceed directly to rating');
        } else {
      await invite.waitFor();
      assert.equal(await invite.getByText('Download concluído', { exact: true }).count(), 0);
      assert.equal(await invite.locator('.vel-sticky-title').count(), 1, 'The invitation uses the same shared title as the other flow cards');
      assert.equal(await page.getByText('Baixar currículo', { exact: true }).count(), 0, 'Invite is its own step, separate from download options');
      assert.equal(await page.getByText('Como foi criar seu currículo?', { exact: true }).count(), 0, 'Rating waits for the invitation to be dismissed');
      assert.match(await invite.innerText(), /qualquer lugar/);
      assert.match(await invite.innerText(), /mesmo e-mail/);
      await invite.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${output}/paid-invite-${variant.width || 390}.png` });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
          if (!variant.legacy && !variant.width) {
            await invite.getByRole('button', { name: 'Entrar com Google', exact: true }).click();
            await page.getByText('Controlled Google authorization', { exact: true }).waitFor();
            assert.equal(authorizations.length, 1);
            assert.deepEqual(errors, []);
            await page.close();
            console.log('PASS dedicated post-download Google card and login');
            continue;
          }
          await invite.getByRole('button', { name: 'Agora não', exact: true }).click();
          await page.getByText('Como foi criar seu currículo?', { exact: true }).waitFor();
          assert.equal(await invite.count(), 0);
        }
      }
    }
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    const menu = page.getByRole('navigation', { name: 'Menu', exact: true });
    await menu.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
    assert.equal(await menu.getByText('Visitante', { exact: true }).count(), 0);
    assert.equal(await menu.getByText(resume.personalInfo.name, { exact: true }).count(), 0);
    if (variant.signedIn) {
      await menu.getByText('Pessoa Google', { exact: true }).waitFor();
      assert.equal(await menu.getByAltText('Foto da conta Google').getAttribute('src'), user.user_metadata.avatar_url);
      await page.screenshot({ path: `${output}/drawer-signed-in.png` });
      await page.evaluate(async () => { const { supabaseBrowser } = await import('/services/supabaseClient.ts'); await supabaseBrowser.auth.signOut({ scope: 'local' }); });
      await menu.getByRole('button', { name: 'Entrar com Google', exact: true }).waitFor();
      assert.equal(await menu.getByText('Pessoa Google', { exact: true }).count(), 0);
      assert.equal(await invite.count(), 0, 'Logging out does not create a new post-download step');
    } else await menu.getByRole('button', { name: 'Entrar com Google', exact: true }).waitFor();
    if (!variant.paid) {
      await page.screenshot({ path: `${output}/drawer-signed-out.png` });
      await menu.getByRole('button', { name: 'Entrar com Google', exact: true }).click();
      await page.getByText('Controlled Google authorization', { exact: true }).waitFor();
      assert.equal(authorizations.length, 1);
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log('PASS drawer and paid invitation ' + JSON.stringify(variant));
  }
} finally { await browser.close(); }
