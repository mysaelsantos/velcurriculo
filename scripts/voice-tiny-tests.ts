import assert from 'node:assert/strict';
import { readVoicePreference, readLocalVoiceProfile, resolveMode, writeVoicePreference } from '../services/voice/voiceMode';
import { BASE_GPU, TINY_FP16 } from '../services/voice/localProfiles';
import { LocalBackend } from '../services/voice/localBackend';
import { DictationSession } from '../services/voice/dictationSession';
import { voiceMeasurements, voiceTestStatus, publishVoiceTestStatus, releaseVoiceTestStatus, subscribeVoiceTestStatus } from '../services/voice/diagnostics';
import { VoiceError, type TranscriptionBackend, type DictationMode } from '../services/voice/types';
import { isNotebookVoiceServer, selectVoiceServer, voiceServerLabel } from '../services/voice/serverLabel';
import { nemotronLabProxy } from '../server/dev/nemotronLabProxy';

const tests: Array<[string, () => unknown | Promise<unknown>]> = [];
const test = (name: string, run: () => unknown | Promise<unknown>) => tests.push([name, run]);
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
let stored = new Map<string, string>();
let denied = false;
let events = 0;
let fakeUrl = new URL('https://velcurriculo.com.br/');
Object.defineProperty(globalThis, 'window', { configurable: true, value: {
  get location() { return { search: fakeUrl.search, href: fakeUrl.href }; },
  localStorage: {
    getItem(key: string) { if (denied) throw Error('blocked'); return stored.get(key) ?? null; },
    setItem(key: string, value: string) { if (denied) throw Error('blocked'); stored.set(key, value); },
  },
  history: { state: null, replaceState(_state: unknown, _title: string, url: URL) { fakeUrl = new URL(url); } },
  dispatchEvent() { events++; },
} });
const gpu = (supported: boolean, f16 = true, fallback = false) => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    gpu: supported ? { requestAdapter: async () => ({ features: new Set(f16 ? ['shader-f16'] : []), isFallbackAdapter: fallback }) } : undefined,
  } });
};

test('Groq continua padrão, mesmo com GPU disponível', async () => {
  gpu(true); assert.equal(readVoicePreference(), 'servidor');
  assert.deepEqual(await resolveMode('servidor'), { mode: 'server', allowServerFallback: true });
});
test('URL local antiga não reativa Tiny, mesmo com armazenamento bloqueado', () => {
  denied = true; fakeUrl.search = '?voz=local&vozModelo=tiny-fp16';
  assert.equal(readVoicePreference(), 'servidor'); assert.equal(readLocalVoiceProfile(), TINY_FP16); denied = false;
});
test('misto antigo e URL inválida mantêm somente o servidor', () => {
  fakeUrl.search = '?voz=misto&vozModelo=https://modelo.example';
  stored.set('vel.voz', 'misto');
  assert.equal(readVoicePreference(), 'servidor'); fakeUrl.search = '';
  assert.equal(readVoicePreference(), 'servidor'); assert.equal(readLocalVoiceProfile(), TINY_FP16);
});
test('preferência local legada resolve Groq sem baixar pesos', async () => {
  gpu(true); const result = await resolveMode('local', TINY_FP16);
  assert.equal(result.mode, 'server'); assert.equal(result.localProfile, undefined);
  assert.ok(!result.unavailable);
});
for (const [name, setup] of [
  ['sem GPU', () => gpu(false)], ['sem FP16', () => gpu(true, false)], ['adaptador fallback', () => gpu(true, true, true)],
  ['erro do driver', () => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { gpu: { requestAdapter: async () => { throw Error('driver'); } } } })],
] as const) {
  test(`${name}: preferências antigas usam Groq sem consultar a GPU`, async () => {
    setup(); const local = await resolveMode('local', TINY_FP16);
    assert.equal(local.mode, 'server'); assert.equal(local.unavailable, undefined);
    const mixed = await resolveMode('misto', TINY_FP16);
    assert.equal(mixed.mode, 'server'); assert.equal(mixed.notice, undefined);
  });
}
test('GPU disponível e Base legado não reativam modelos locais', async () => {
  gpu(true); assert.equal((await resolveMode('misto', TINY_FP16)).mode, 'server');
  gpu(true, false); assert.ok(!(await resolveMode('local', BASE_GPU)).unavailable);
});
test('trocar modo preserva parâmetros de UI e emite cancelamento sem reload', () => {
  fakeUrl.search = '?ui=vel&intentTest=1&voz=local'; writeVoicePreference('servidor');
  assert.equal(fakeUrl.searchParams.get('ui'), 'vel'); assert.equal(fakeUrl.searchParams.get('intentTest'), '1');
  assert.equal(readVoicePreference(), 'servidor'); assert.equal(events, 1);
});

test('seleções antigas não reativam notebook, nem proxy Nemotron com flag antiga', () => {
  selectVoiceServer('notebook');
  assert.equal(isNotebookVoiceServer(), false);
  assert.equal(voiceServerLabel(), 'Groq');
  writeVoicePreference('local');
  assert.equal(readVoicePreference(), 'servidor');
  assert.equal(fakeUrl.searchParams.has('vozModelo'), false);
  const previous = process.env.VEL_NEMOTRON_LAB;
  try { process.env.VEL_NEMOTRON_LAB = '1'; assert.deepEqual(nemotronLabProxy(), {}); }
  finally { if (previous === undefined) delete process.env.VEL_NEMOTRON_LAB; else process.env.VEL_NEMOTRON_LAB = previous; }
});

test('backend envia Tiny, revisão fixa e FP16 ao worker; português e finais sem streaming', async () => {
  const requests: any[] = [];
  const worker = { onmessage: null as null | ((event: MessageEvent) => void), onerror: null,
    postMessage(message: any) {
      requests.push(message);
      queueMicrotask(() => worker.onmessage?.({ data: message.type === 'load'
        ? { type: 'ready', id: message.id, loadMs: 3 } : { type: 'result', id: message.id, text: 'Nome alterado', ms: 4 } } as MessageEvent));
    }, terminate() {},
  };
  const backend = new LocalBackend({ ...TINY_FP16, workerFactory: () => worker as unknown as Worker });
  await backend.prepare(() => undefined); assert.equal(await backend.final(new Float32Array(16_000)), 'Nome alterado'); backend.dispose();
  assert.equal(requests[0].model, TINY_FP16.model); assert.equal(requests[0].revision, TINY_FP16.revision);
  assert.equal(requests[0].precision, 'fp16'); assert.equal(requests[0].device, 'webgpu');
  assert.equal(requests[1].stream, false); assert.equal(requests[1].language, 'portuguese');
});

const sessionFixture = (fallback: boolean, failure: 'load' | 'run' | 'none', delayed = false) => {
  let push!: (audio: Float32Array) => void;
  let release!: () => void;
  const waits = new Promise<void>(resolve => { release = resolve; });
  const backends: DictationMode[] = [], turns: string[] = [], errors: string[] = [], notices: string[] = [];
  let stops = 0, finals = 0, partials = 0;
  const local: TranscriptionBackend = {
    kind: 'local', dispose() {},
    async prepare() { if (delayed) await waits; if (failure === 'load') throw new VoiceError('Falha local'); },
    async final() { finals++; if (failure === 'run') throw new VoiceError('Falha local'); return 'Idade 24'; },
    async partial() { partials++; return 'Idade'; },
  };
  const remote: TranscriptionBackend = { kind: 'server', dispose() {}, async prepare() {}, async final() { return 'Idade 24'; } };
  const session = new DictationSession({ mode: 'local', localProfile: TINY_FP16, allowServerFallback: fallback, partials: false,
    startCapture: async callback => { push = callback; return { contextRate: 16000, stop: async () => { stops++; } }; },
    createBackend: async mode => { backends.push(mode); return mode === 'local' ? local : remote; },
    callbacks: { onState() {}, onProgress() {}, onText() {}, onMode() {}, onLevel() {},
      onUtterance: text => turns.push(text), onError: text => errors.push(text), onNotice: text => notices.push(text) },
  });
  const say = (pause = true) => {
    const audio = Float32Array.from({ length: 16_000 * (pause ? 3 : 2) }, (_, i) =>
      i >= 32_000 ? 0 : .25 * (.65 + .3 * Math.sin(2 * Math.PI * 3 * i / 16_000)) * Math.sin(2 * Math.PI * 220 * i / 16_000));
    for (let i = 0; i < audio.length; i += 1024) push(audio.subarray(i, i + 1024));
  };
  return { session, say, release, backends, turns, errors, notices, counts: () => ({ stops, finals, partials }) };
};
const settled = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
for (const failure of ['load', 'run'] as const) {
  test(`somente local: falha de ${failure} encerra captura sem chamar servidor`, async () => {
    const f = sessionFixture(false, failure); await f.session.start(); if (failure === 'run') { f.say(); await settled(); }
    assert.deepEqual(f.backends, ['local']); assert.deepEqual(f.turns, []); assert.equal(f.errors.length, 1);
    assert.ok(f.counts().stops > 0); f.session.cancel();
  });
  test(`misto: falha de ${failure} usa Groq com aviso e entrega uma única fala`, async () => {
    const f = sessionFixture(true, failure); await f.session.start(); f.say(); await settled();
    assert.deepEqual(f.backends, ['local', 'server']); assert.deepEqual(f.turns, ['Idade 24']);
    assert.equal(f.errors.length, 0); assert.ok(f.notices.some(text => /Groq.*misto/.test(text))); f.session.cancel();
  });
}
test('cancelar preparação impede fallback atrasado e nova captura', async () => {
  const f = sessionFixture(true, 'load', true); const started = f.session.start(); await settled();
  f.session.cancel(); f.release(); await started;
  assert.deepEqual(f.backends, ['local']); assert.deepEqual(f.turns, []); assert.equal(f.errors.length, 0);
});
test('Tiny só calcula final; não retranscreve a janela enquanto a pessoa fala', async () => {
  const f = sessionFixture(false, 'none'); await f.session.start(); f.say(false);
  await new Promise(resolve => setTimeout(resolve, 400)); assert.equal(f.counts().partials, 0);
  await f.session.stop(); assert.equal(f.counts().finals, 1); assert.deepEqual(f.turns, ['Idade 24']);
});
test('diagnóstico registra motores e tempos, sem transcrições ou áudio', () => {
  const report = voiceMeasurements(); assert.ok(report.some(item => item.profile === 'Tiny FP16'));
  assert.ok(report.some(item => item.profile === 'Groq')); assert.ok(report.some(item => !item.success));
  assert.ok(!JSON.stringify(report).includes('Idade')); assert.ok(report.every(item => Number.isFinite(item.elapsedMs)));
});

let failed = 0;
test('estado compartilhado: progresso, notificações estáveis e limpeza da chamada correta', () => {
  const first = Symbol('first'), second = Symbol('second'); let notifications = 0;
  const unsubscribe = subscribeVoiceTestStatus(() => { notifications++; });
  publishVoiceTestStatus(first, { state: 'preparing', mode: 'local', progress: 42, notice: null });
  assert.equal(voiceTestStatus().progress, 42);
  const snapshot = voiceTestStatus();
  publishVoiceTestStatus(first, { ...snapshot });
  assert.equal(voiceTestStatus(), snapshot); assert.equal(notifications, 1);
  publishVoiceTestStatus(second, { state: 'listening', mode: 'server', progress: null, notice: 'Groq' });
  releaseVoiceTestStatus(first); assert.equal(voiceTestStatus().state, 'listening');
  releaseVoiceTestStatus(second); assert.equal(voiceTestStatus().state, 'idle');
  unsubscribe(); assert.equal(notifications, 3);
});
try {
  for (const [name, run] of tests) {
    try { await run(); console.log(`PASS ${name}`); } catch (error) { failed++; console.error(`FAIL ${name}`, error); }
  }
} finally {
  for (const [name, descriptor] of [['window', originalWindow], ['navigator', originalNavigator]] as const) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
  }
}
console.log(`voice-tiny: ${tests.length - failed} PASS / ${failed} FAIL`);
if (failed) process.exitCode = 1;
