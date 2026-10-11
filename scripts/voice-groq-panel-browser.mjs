/** Developer access is mocked; opening diagnostics must not activate any voice engine. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { mockDeveloperAccess, collapseComposer } from './intent-browser-helpers.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.VOICE_TEST_ORIGIN ?? 'http://127.0.0.1:3020';
await mkdir('artifacts/voice-groq', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [], voiceRequests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (/enhance-text|__nemotron|whisper/i.test(request.url())) voiceRequests.push(request.url());
    });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ contentType: 'application/json', body: '{}' });
      return route.continue();
    });
    await mockDeveloperAccess(page);
    await page.addInitScript(() => {
      localStorage.setItem('vel.voz', 'misto'); sessionStorage.setItem('vel.voz.servidor', 'notebook');
    });
    await page.goto(origin + '/?ui=vel&voz=local', { waitUntil: 'networkidle' });
    const start = page.getByRole('button', { name: 'Começar', exact: true });
    if (await start.isVisible()) await start.click();
    await collapseComposer(page);
    await page.getByRole('textbox', { name: 'Mensagem para a Vel' }).fill('314159');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    const developer = page.getByRole('region', { name: 'Modo desenvolvedor' });
    await developer.waitFor();
    await developer.getByRole('button', { name: /^Teste de voz / }).click();
    const panel = page.getByRole('complementary', { name: 'Teste de voz' });
    await panel.getByText('Transcrição pelo Groq · Whisper Large V3 Turbo.', { exact: true }).waitFor();
    assert.equal(await panel.getByRole('combobox').count(), 0);
    assert.equal(await panel.getByText(/Tiny|Nemotron|Notebook/).count(), 0);
    await panel.getByText('500 ms', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(voiceRequests, []);
    await page.screenshot({ path: `artifacts/voice-groq/panel-${width}.png` });
    await writeFile(`artifacts/voice-groq/panel-${width}.json`, JSON.stringify({ width, groqOnly: true, pauseMs: 500, errors, voiceRequests }, null, 2));
    await page.close();
    console.log(`PASS developer voice card ${width}: Groq only, 500 ms, no microphone/model/provider activation.`);
  }
} finally { await browser.close(); }
