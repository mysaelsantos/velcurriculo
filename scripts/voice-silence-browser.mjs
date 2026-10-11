/** Runs the real capture -> segmentation -> request -> hook -> resume pipeline with injected PCM. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.VOICE_TEST_ORIGIN ?? 'http://127.0.0.1:3041';
await mkdir('artifacts/voice-silence', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const page = await browser.newPage({ viewport }), errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/api/enhance-text') {
        const body = route.request().postDataJSON(); requests.push(body.task);
        assert.equal(body.provider, undefined, 'old notebook preference leaked into the request');
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body.task === 'transcribe_audio' ? { text: 'Minha idade é 24 anos.' } : { reply: '', edits: [] }) });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ contentType: 'application/json', body: '{}' });
      return route.continue();
    });
    await page.addInitScript(() => {
      localStorage.setItem('vel.voz', 'local');
      sessionStorage.setItem('vel.voz.servidor', 'notebook');
      const connection = new EventTarget(); Object.assign(connection, { saveData: true }); Object.defineProperty(navigator, 'connection', { configurable: true, value: connection });
      localStorage.setItem('vel:draft:v1', JSON.stringify({ t: Date.now(), resume: {
        personalInfo: { name: 'Ana Silva', jobTitle: 'Recepcionista', email: '', phone: '', address: '', age: '30', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '' },
        summary: 'Atendimento ao público.', experiences: [], education: [], courses: [], languages: [], skills: [], style: { template: 'template-modern', color: '#0078e8', showQRCode: false },
      }, flow: { phase: 2, view: 'chat', step: 'contact', open: true, list: false, edit: false, dir: 1, done: ['name', 'role', 'bin', 'age'], msgs: [], bin: 'no', period: { start: { m: 1, y: 2022 }, end: { m: 10, y: 2026 }, current: true }, expIdx: 0, eduIdx: 0, rateShown: false } }));
    });
    await page.goto(origin + '/?ui=vel&voz=local&vozModelo=tiny-fp16', { waitUntil: 'networkidle' });
    const restore = page.getByRole('button', { name: 'Continuar editando', exact: true }); if (await restore.isVisible()) await restore.click();
    await page.getByRole('button', { name: /^Conversa/ }).click();
    const composer = page.locator('.vel-composer-glass');
    if (await composer.getAttribute('data-collapsed') === 'false') await composer.locator(':scope > div').first().click();
    await page.waitForFunction(() => document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed') === 'true');
    await page.evaluate(async () => {
      const loaded = performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname === '/services/voice/dictationSession.ts').at(-1)?.name;
      const { DictationSession } = await import(loaded ?? '/services/voice/dictationSession.ts');
      const original = DictationSession.prototype.start;
      DictationSession.prototype.start = function () {
        this.options.startCapture = async callback => {
          window.voicePcm = callback; window.voiceCaptureStarts = (window.voiceCaptureStarts ?? 0) + 1;
          return { contextRate: 16000, setMuted() {}, stop: async () => { window.voiceCaptureStops = (window.voiceCaptureStops ?? 0) + 1; } };
        };
        return original.call(this);
      };
      window.feedVoice = (kind, seconds) => {
        let seed = 12345;
        for (let at = 0; at < 16000 * seconds; at += 1024) {
          const chunk = Float32Array.from({ length: Math.min(1024, 16000 * seconds - at) }, (_, i) => {
            const t = (at + i) / 16000;
            if (kind === 'hum') return .04 * Math.sin(2 * Math.PI * 220 * t);
            if (kind === 'dc') return .1;
            if (kind === 'static') { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return .04 * (seed / 0xffffffff * 2 - 1); }
            if (kind === 'voice') return .3 * (.65 + .3 * Math.sin(2 * Math.PI * 3 * t)) * Math.sin(2 * Math.PI * 220 * t);
            return 0;
          });
          window.voicePcm(chunk);
        }
      };
    });
    const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1')));
    const before = await read();
    await page.getByRole('button', { name: 'Iniciar conversa por voz' }).click();
    await page.waitForFunction(() => window.voicePcm && document.querySelector('.vel-voice-call [role="status"]')?.textContent.includes('Ouvindo'));
    for (const kind of ['silence', 'hum', 'static', 'dc']) {
      await page.evaluate(kind => { window.feedVoice('silence', 1); window.feedVoice(kind, 45); }, kind);
      await page.waitForTimeout(50);
      assert.deepEqual((await read()).resume, before.resume); assert.deepEqual((await read()).flow.msgs, before.flow.msgs);
      assert.deepEqual(requests, [], `No speech ${kind} reached the server`);
    }
    // A genuine utterance after the idle period, then the same words on a new utterance.
    for (let i = 0; i < 2; i++) {
      await page.evaluate(() => { window.feedVoice('silence', 1); window.feedVoice('voice', .6); window.feedVoice('silence', 1); });
      await page.waitForFunction(count => JSON.parse(localStorage.getItem('vel:draft:v1')).flow.msgs.filter(x => x.role === 'user' && x.text === 'Minha idade é 24 anos.').length === count, i + 1);
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.age === '24');
      await page.waitForFunction(() => document.querySelector('.vel-voice-call [role="status"]')?.textContent.includes('Pode falar'));
    }
    assert.deepEqual(requests, ['transcribe_audio', 'transcribe_audio']);
    await page.evaluate(() => window.feedVoice('silence', 90)); await page.waitForTimeout(100);
    assert.equal((await read()).flow.msgs.filter(x => x.role === 'user').length, 2);
    assert.equal(await page.evaluate(() => window.voiceCaptureStarts), 1);
    await page.getByRole('button', { name: 'Encerrar conversa por voz' }).click();
    assert.equal(await page.evaluate(() => window.voiceCaptureStops), 1);
    assert.deepEqual(errors, []);
    await page.screenshot({ path: `artifacts/voice-silence/idle-${viewport.width}.png` });
    await page.close();
    console.log(`PASS ${viewport.width}: idle silence/hum/static/DC -> zero requests/messages; two real repeated utterances -> two requests, one capture.`);
  }
} finally { await browser.close(); }
