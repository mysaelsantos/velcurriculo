/** Real notebook HTTP inference and local edit execution, using synthetic PT-BR audio. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const origin = process.env.VOICE_TEST_ORIGIN ?? 'http://127.0.0.1:3000';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  const calls = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) calls.push(request.url()); });
  await page.route('**/__notebook_test', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body>Teste de voz no notebook</body></html>' }));
  await page.goto(origin + '/__notebook_test');
  assert.equal(await page.evaluate(async () => (await import('/services/voice/serverLabel.ts')).voiceServerLabel()), 'Notebook · Whisper Turbo');
  const results = [];
  for (const filename of ['name.wav', 'age.wav', 'skill.wav']) {
    const encoded = (await readFile('artifacts/voice-tiny/' + filename)).toString('base64');
    const result = await page.evaluate(async encoded => {
      const { RemoteBackend } = await import('/services/voice/remoteBackend.ts');
      const backend = new RemoteBackend();
      const audioContext = new AudioContext({ sampleRate: 16000 });
      try {
        const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
        const audio = await audioContext.decodeAudioData(bytes.buffer);
        const started = performance.now();
        const text = await backend.final(audio.getChannelData(0));
        return { text, responseMs: performance.now() - started };
      } finally { backend.dispose(); await audioContext.close(); }
    }, encoded);
    results.push({ filename, ...result });
    console.log(filename, JSON.stringify(result));
  }
  const execution = await page.evaluate(async results => {
    const { emptyResume } = await import('/features/vel/velModel.ts');
    const { interpret, VEL_CATALOG_VERSION } = await import('/packages/intent-engine/src/vel.ts');
    const { executeVelGroups } = await import('/packages/intent-engine/src/execution.ts');
    const base = emptyResume(); base.personalInfo.name = 'Ana Silva'; base.personalInfo.age = '30'; base.skills = ['Excel', 'Photoshop'];
    return Promise.all(results.map(async result => {
      const intent = await interpret({ message: result.text, context: base, domain: 'vel.resume', catalogVersion: VEL_CATALOG_VERSION });
      const outcome = executeVelGroups(base, intent.segments.filter(segment => segment.kind === 'edit').map(segment => segment.operations));
      const expected = structuredClone(base);
      if (result.filename === 'name.wav') expected.personalInfo.name = 'Marcos Santos';
      if (result.filename === 'age.wav') expected.personalInfo.age = '23';
      if (result.filename === 'skill.wav') expected.skills = ['Excel'];
      return { filename: result.filename, correct: JSON.stringify(outcome.resume) === JSON.stringify(expected), unchanged: JSON.stringify(outcome.resume) === JSON.stringify(base) };
    }));
  }, results);
  await writeFile('artifacts/voice-server/browser-report.json', JSON.stringify({ origin, sampleType: 'synthetic PT-BR; not Android certification', results, execution, calls, errors }, null, 2));
  assert.deepEqual(errors, []);
  assert.equal(calls.length, 3);
  assert.ok(execution.every(item => item.correct || item.unchanged), 'Wrong edit; inspect report');
  console.log('Notebook pipeline:', JSON.stringify(execution));
} finally { await browser.close(); }
