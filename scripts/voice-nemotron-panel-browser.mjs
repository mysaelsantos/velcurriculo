import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH ?? 'C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href);
const origin = process.env.NEMOTRON_TEST_ORIGIN ?? 'http://localhost:3020';
const mic = process.env.NEMOTRON_PANEL_MIC === '1';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: mic ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + process.cwd().replaceAll('\\', '/') + '/artifacts/voice-nemotron/name-with-pause.wav'] : [] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const paidRequests = []; page.on('request', request => { if (request.url().includes('/api/enhance-text')) paidRequests.push(request.url()); });
  await page.addInitScript(() => localStorage.setItem('vel:draft:v1', JSON.stringify({ t: Date.now(), resume: { personalInfo: { name: 'Teste controlado', jobTitle: 'Recepcionista', email: '', phone: '', address: '', age: '30', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '' }, summary: '', experiences: [], education: [], courses: [], languages: [], skills: ['Excel'], style: { template: 'template-modern', color: '#0078e8', showQRCode: false } }, flow: { phase: 2, view: 'chat', step: 'contact', open: true, list: false, edit: false, dir: 1, done: ['name', 'role', 'bin', 'age'], msgs: [], bin: 'no', period: { start: { m: 1, y: 2022 }, end: { m: 10, y: 2026 }, current: true }, expIdx: 0, eduIdx: 0, rateShown: false } })));
  await page.goto(origin + '/?ui=vel', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Começar', exact: true }).waitFor({ timeout: 25000 }).catch(async error => { await page.screenshot({ path: 'artifacts/voice-nemotron/panel-failure.png' }); console.log('UI errors', errors); throw error; });
  for (const name of ['Começar', 'Continuar editando']) { const button = page.getByRole('button', { name, exact: true }); if (await button.isVisible()) { await button.click(); await page.waitForTimeout(400); } }
  await page.getByRole('button', { name: /^Conversa/ }).click();
  const composer = page.locator('.vel-composer-glass');
  if (await composer.getAttribute('data-collapsed') === 'false') await composer.locator(':scope > div').first().click();
  await page.waitForFunction(() => document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed') === 'true');
  await page.getByRole('textbox', { name: 'Mensagem para a Vel' }).fill('270725');
  await page.getByRole('button', { name: 'Enviar', exact: true }).click();
  const developer = page.getByRole('region', { name: 'Modo desenvolvedor' });
  await developer.waitFor({ timeout: 20000 });
  await developer.getByRole('button', { name: /^Teste de voz / }).click();
  await page.getByRole('region', { name: 'Nemotron no notebook' }).waitFor();
  assert.equal(await page.getByRole('combobox', { name: 'Backend Nemotron' }).inputValue(), 'cpu');
  assert.equal(await page.getByRole('combobox', { name: 'Servidor de voz', exact: true }).inputValue(), 'groq');
  await page.getByRole('combobox', { name: 'Backend Nemotron' }).selectOption('vulkan');
  await page.getByRole('combobox', { name: 'Backend Nemotron' }).selectOption('cpu');
  await page.getByRole('button', { name: 'Testar microfone com Nemotron', exact: true }).scrollIntoViewIfNeeded();
  if (mic) {
    await page.getByRole('button', { name: 'Testar microfone com Nemotron', exact: true }).click();
    await page.getByRole('region', { name: 'Nemotron no notebook' }).getByText('Mude o nome para Marcos Santos', { exact: true }).waitFor({ timeout: 25000 });
    await page.getByRole('button', { name: 'Parar teste', exact: true }).click();
    await page.getByRole('button', { name: 'Testar microfone com Nemotron', exact: true }).waitFor({ timeout: 8000 });
  }
  await page.screenshot({ path: 'artifacts/voice-nemotron/developer-panel.png', fullPage: true });
  assert.deepEqual(errors, []);
  assert.deepEqual(paidRequests, []);
  await writeFile('artifacts/voice-nemotron/panel-report.json', JSON.stringify({ developerEntry: true, mobileViewport: true, cpuAndVulkanOptions: true, groqDefault: true, syntheticMicrophone: mic, paidRequests, errors }, null, 2));
  console.log('PASS actual developer card: Nemotron controls, CPU/Vulkan, Groq unchanged, mobile viewport, no JS errors.');
} finally { await browser.close(); }
