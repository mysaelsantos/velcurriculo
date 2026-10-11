import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH ?? 'C:/Users/User/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href);
const origin = process.env.NEMOTRON_TEST_ORIGIN ?? 'http://localhost:3020';
const backends = (process.env.NEMOTRON_TEST_BACKENDS ?? 'cpu').split(',');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = { origin, synthetic: true, realTimePacing: true, results: [], errors: [], paidRequests: [] };
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') console.log('Browser:', message.text()); });
  page.on('request', request => { if (request.url().includes('/api/enhance-text')) report.paidRequests.push(request.url()); });
  await page.goto(origin + '/?ui=vel', { waitUntil: 'domcontentloaded' });
  for (const backend of backends) {
    for (const name of ['name', 'age', 'skill', 'silence']) {
      const encoded = name === 'silence' ? null : (await readFile(`artifacts/voice-tiny/${name}.wav`)).toString('base64');
      const result = await page.evaluate(async ({ backend, encoded }) => {
        const { NemotronLabStream, NEMOTRON_LAB_AVAILABLE } = await import('/services/voice/nemotronLab.ts');
        if (!NEMOTRON_LAB_AVAILABLE) throw new Error('Lab flag missing');
        const context = new AudioContext({ sampleRate: 16000 });
        const finals = [], errors = []; let partialEvents = 0;
        const stream = new NemotronLabStream(backend, { partial: text => { if (text) partialEvents++; }, final: result => finals.push(result), error: message => errors.push(message) });
        const started = performance.now();
        try {
          await stream.prepare(); const prepareMs = performance.now() - started;
          const audio = encoded ? (await context.decodeAudioData(Uint8Array.from(atob(encoded), char => char.charCodeAt(0)).buffer)).getChannelData(0) : new Float32Array(16000 * 3);
          // Capture-like real-time frames; not a burst that hides notebook backlog.
          for (let i = 0; i < audio.length; i += 1024) { stream.push(audio.slice(i, i + 1024)); await new Promise(resolve => setTimeout(resolve, 64)); }
          for (let i = 0; i < 20; i++) { stream.push(new Float32Array(1024)); await new Promise(resolve => setTimeout(resolve, 64)); }
          await stream.finish();
          return { prepareMs, durationS: audio.length / 16000, finals, partialEvents, errors };
        } finally { stream.dispose(); await context.close(); }
      }, { backend, encoded });
      report.results.push({ backend, name, ...result }); console.log(JSON.stringify({ backend, name, ...result }));
    }
  }
  assert.deepEqual(report.errors, []); assert.deepEqual(report.paidRequests, []);
  assert(report.results.every(result => result.errors.length === 0), 'Inspect native engine failures in report');
  assert(report.results.filter(result => result.name === 'silence').every(result => result.finals.length === 0), 'Silence produced a final');
} finally {
  await writeFile(`artifacts/voice-nemotron/browser-${backends.join('-')}.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
