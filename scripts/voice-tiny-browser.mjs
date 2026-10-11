/** UI simulada; --real roda também os pesos FP16 reais e WAVs locais de teste. */
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.VOICE_TEST_ORIGIN ?? 'http://127.0.0.1:3016';
const output = path.resolve('artifacts/voice-tiny');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = []; const api = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/__voice_tiny_test*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>' }));
    await page.route('**/api/**', route => { api.push(route.request().url()); return route.abort(); });
    await page.addInitScript(() => Object.defineProperty(navigator, 'gpu', { configurable: true, value: {
      requestAdapter: async () => ({ features: new Set(['shader-f16']) }),
    } }));
    await page.goto(origin + '/__voice_tiny_test?voz=local&vozModelo=tiny-fp16');
    await page.evaluate(async () => {
      const runtime = (await import('/@react-refresh')).default;
      runtime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;
      (await import('/scripts/voice-tiny-hook-fixture.mjs')).mountVoiceTinyFixture();
    });
    const panel = page.getByRole('complementary', { name: 'Teste de voz', exact: true });
    assert.equal(await panel.count(), 0, 'A URL local não abre o painel automaticamente');
    await page.getByRole('button', { name: 'Abrir modo desenvolvedor' }).click();
    const developer = page.getByRole('region', { name: 'Modo desenvolvedor' });
    await developer.getByRole('button', { name: /^Teste de voz / }).click();
    const selector = panel.getByRole('combobox', { name: 'Motor de transcrição' });
    assert.equal(await selector.inputValue(), 'local');
    assert.equal(await page.evaluate(() => window.voiceTinyStarts.length), 0, 'Abrir o card não inicia captura/download');
    const launch = page.getByRole('button', { name: 'Iniciar conversa por voz' });
    await launch.click();
    await page.waitForFunction(() => window.voiceTinyStarts.length === 1);
    const initial = await page.evaluate(() => ({ profile: window.voiceTinyStarts[0].localProfile, fallback: window.voiceTinyStarts[0].allowServerFallback, partials: window.voiceTinyStarts[0].partials }));
    assert.equal(initial.profile.model, 'onnx-community/whisper-tiny'); assert.equal(initial.profile.precision, 'fp16');
    assert.equal(initial.fallback, false); assert.equal(initial.partials, false);
    await selector.selectOption('servidor');
    await page.waitForFunction(() => document.querySelector('.vel-voice-call').dataset.active === 'false');
    await launch.click();
    await page.waitForFunction(() => window.voiceTinyStarts.length === 2);
    assert.equal(await page.evaluate(() => window.voiceTinyStarts[1].mode), 'server');
    await selector.selectOption('misto'); await launch.click();
    await page.waitForFunction(() => window.voiceTinyStarts.length === 3);
    assert.equal(await page.evaluate(() => window.voiceTinyStarts[2].allowServerFallback), true);
    // Compatibilidade negativa: falha local deve ficar visível e não abrir a sessão Groq.
    await selector.selectOption('local');
    await page.evaluate(() => Object.defineProperty(navigator, 'gpu', { configurable: true, value: undefined }));
    await launch.click(); await panel.getByRole('alert').waitFor();
    assert.equal(await page.evaluate(() => window.voiceTinyStarts.length), 3);
    await selector.selectOption('misto');
    await panel.getByRole('alert').waitFor({ state: 'hidden' });
    await launch.click();
    await page.waitForFunction(() => window.voiceTinyStarts.length === 4);
    assert.equal(await page.evaluate(() => window.voiceTinyStarts[3].mode), 'server');
    assert.ok(await panel.getByRole('alert').textContent().then(text => text.includes('Groq')));
    await page.evaluate(() => window.recordVoiceTinyMeasurement({ session: 1, phase: 'final', provider: 'local', profile: 'Tiny FP16', elapsedMs: 1200, success: true }));
    await panel.getByText('1.20 s', { exact: true }).waitFor();
    await panel.getByRole('button', { name: 'Voltar à conversa para testar' }).click();
    assert.equal(await panel.count(), 0);
    await page.getByRole('button', { name: 'Abrir modo desenvolvedor' }).click();
    await developer.getByRole('button', { name: /^Teste de voz / }).click();
    await panel.getByText('1.20 s', { exact: true }).waitFor();
    assert.equal(await selector.inputValue(), 'misto', 'Modo persiste ao reabrir o card');
    await developer.getByRole('button', { name: 'Voltar às ferramentas' }).click();
    assert.equal(await panel.count(), 0);
    await developer.getByRole('button', { name: /^Teste de voz / }).click();
    const serverSelector = panel.getByRole('combobox', { name: 'Servidor de voz', exact: true });
    if (await serverSelector.count()) {
      await serverSelector.selectOption('notebook');
      await page.waitForFunction(() => document.querySelector('.vel-voice-call').dataset.active === 'false');
      assert.equal(await selector.inputValue(), 'servidor');
      const remoteChecks = await page.evaluate(async () => {
        const {RemoteBackend} = await import('/services/voice/remoteBackend.ts');
        let calls = 0, body;
        const backend = new RemoteBackend({fetchImpl: async (_url, request) => {
          calls++; body = JSON.parse(request.body);
          return Response.json({text:'',skipped:'silencio'});
        }});
        let message = '';
        try {await backend.final(new Float32Array(16000));} catch(error) {message=error.message;} finally {backend.dispose();}
        return {calls,body,message};
      });
      assert.equal(remoteChecks.calls,1); assert.equal(remoteChecks.body.provider,'notebook');
      assert.match(remoteChecks.message,/Tente repetir a frase/);
      assert.deepEqual(Object.keys(remoteChecks.body).sort(),['audio','language','mimeType','provider','task']);
      await serverSelector.selectOption('groq');
      assert.equal(await page.evaluate(() => sessionStorage.getItem('vel.voz.servidor')),'groq');
    }
    await page.evaluate(() => window.expireVoiceAccess());
    await page.waitForFunction(() => document.querySelector('select[aria-label="Motor de transcrição"]')?.disabled);
    assert.equal(await panel.getByRole('button', { name: 'Voltar à conversa para testar' }).isDisabled(), true);
    const overflow = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: innerWidth, elements: [...document.querySelectorAll('*')].filter(el => el.getBoundingClientRect().right > innerWidth).map(el => ({ tag: el.tagName, className: el.className, width: el.getBoundingClientRect().width })).slice(0, 12) }));
    assert.ok(overflow.width <= overflow.viewport, JSON.stringify(overflow));
    assert.deepEqual(api, []); assert.deepEqual(errors, []);
    await page.screenshot({ path: path.join(output, `panel-${width}.png`) });
    console.log(`PASS card desenvolvedor: Tiny/Groq/misto, cancelamento, reabertura, expiração e incompatibilidade: ${width}px`);
    await page.close();
  }
  if (process.argv.includes('--real')) {
    const page = await browser.newPage(); const api = []; const modelFiles = [];
    await page.route('**/__voice_tiny_real', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body>Validando Tiny FP16 real…</body>' }));
    await page.route('**/api/**', route => { api.push(route.request().url()); return route.abort(); });
    page.on('request', request => { if (/\.onnx(?:\?|$)/.test(new URL(request.url()).pathname)) modelFiles.push(request.url()); });
    page.on('console', message => { if (message.type() === 'error') console.error(message.text().slice(0, 500)); });
    await page.goto(origin + '/__voice_tiny_real');
    const support = await page.evaluate(async () => {
      const adapter = await navigator.gpu?.requestAdapter();
      return { adapter: !!adapter, fp16: adapter?.features.has('shader-f16'), info: adapter?.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture } : null };
    });
    assert.ok(support.fp16, 'Chrome desta máquina não oferece shader-f16; o teste real exige outro aparelho, sem simular GPU.');
    console.log('GPU real:', JSON.stringify(support));
    const prep = await page.evaluate(async () => {
      const { LocalBackend } = await import('/services/voice/localBackend.ts');
      const { TINY_FP16 } = await import('/services/voice/localProfiles.ts');
      window.tinyBackend = new LocalBackend({ ...TINY_FP16 }); const started = performance.now();
      await window.tinyBackend.prepare((loaded, total) => { document.body.textContent = `Tiny FP16: ${(loaded / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB`; });
      return performance.now() - started;
    });
    console.log(`Tiny preparado em ${Math.round(prep)} ms`);
    const results = [];
    for (const [filename, expected] of [
      ['name.wav', /marcos santos/i], ['age.wav', /23|vinte e tr[eê]s/i], ['skill.wav', /photoshop/i],
    ]) {
      const encoded = (await readFile(path.join(output, filename))).toString('base64');
      const result = await page.evaluate(async encoded => {
        const context = new AudioContext({ sampleRate: 16000 });
        try {
          const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
          const audio = await context.decodeAudioData(bytes.buffer); const samples = audio.getChannelData(0).slice();
          const started = performance.now(); const text = await window.tinyBackend.final(samples);
          return { text, elapsedMs: performance.now() - started, audioSeconds: audio.duration };
        } finally { await context.close(); }
      }, encoded);
      results.push({ filename, ...result, expectedMatched: expected.test(result.text) });
      console.log(filename, JSON.stringify(result));
    }
    const execution = await page.evaluate(async results => {
      const { emptyResume } = await import('/features/vel/velModel.ts');
      const { interpret, VEL_CATALOG_VERSION } = await import('/packages/intent-engine/src/vel.ts');
      const { executeVelGroups } = await import('/packages/intent-engine/src/execution.ts');
      const base = emptyResume(); base.personalInfo.name = 'Ana Silva'; base.personalInfo.age = '30'; base.skills = ['Excel', 'Photoshop'];
      const checks = [];
      for (const result of results) {
        const intent = await interpret({ message: result.text, context: base, domain: 'vel.resume', catalogVersion: VEL_CATALOG_VERSION });
        const outcome = executeVelGroups(base, intent.segments.filter(segment => segment.kind === 'edit').map(segment => segment.operations));
        const expected = structuredClone(base);
        if (result.filename === 'name.wav') expected.personalInfo.name = 'Marcos Santos';
        if (result.filename === 'age.wav') expected.personalInfo.age = '23';
        if (result.filename === 'skill.wav') expected.skills = ['Excel'];
        const correct = JSON.stringify(outcome.resume) === JSON.stringify(expected);
        const unchanged = JSON.stringify(outcome.resume) === JSON.stringify(base);
        checks.push({ filename: result.filename, correct, unchanged, kinds: intent.segments.map(segment => segment.kind) });
      }
      return checks;
    }, results);
    console.log('Execução do interpretador sobre saídas brutas:', JSON.stringify(execution));
    await page.evaluate(() => window.tinyBackend.dispose());
    assert.deepEqual(api, []);
    assert.ok(modelFiles.some(url => url.includes('encoder_model_fp16.onnx')));
    assert.ok(modelFiles.some(url => url.includes('decoder_model_merged_fp16.onnx')));
    assert.ok(modelFiles.every(url => !url.includes('whisper-base') && !url.includes('_q4') && !url.includes('_quantized')));
    await writeFile(path.join(output, 'real-report.json'), JSON.stringify({ measuredAt: new Date().toISOString(), origin, support, prepareMs: prep, modelFiles: [...new Set(modelFiles)], apiCalls: api.length, audioSource: 'System.Speech Microsoft Maria Desktop, synthetic pt-BR; not Android or quality benchmark', results, execution }, null, 2));
    assert.ok(execution.every(item => item.correct || item.unchanged), 'Uma transcrição levou a uma edição errada: bloquear publicação e conferir relatório.');
    // Smoke de execução não é aprovação de qualidade: preservar e relatar diferenças.
    assert.ok(results.every(result => result.text.trim()), 'O motor não devolveu texto em uma das gravações sintéticas.');
    console.log(`Qualidade observada: ${results.filter(result => result.expectedMatched).length}/${results.length} alvos literais reconhecidos; conferir real-report.json. Não certifica qualidade de edição.`);
    console.log('PASS execução do worker real Tiny FP16, três gravações sintéticas PT-BR, zero chamadas de transcrição ao servidor');
  }
} finally { await browser.close(); }
