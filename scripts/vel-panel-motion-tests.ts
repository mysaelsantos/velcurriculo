import assert from 'node:assert/strict';
import { afterPanelLayout, panelScrollBehavior } from '../features/vel/velPanelMotion';

// Relógio controlado: verifica pedidos que chegam durante movimento e cancelamento.
const saved = Object.getOwnPropertyDescriptors(globalThis);
let time = 0, serial = 0, height = 200, viewportHeight = 800, reduced = false;
const frames = new Map<number, FrameRequestCallback>();
Object.defineProperties(globalThis, {
  performance: { configurable: true, value: { now: () => time } },
  window: { configurable: true, value: {
    get visualViewport() { return { height: viewportHeight, offsetTop: 0 }; },
    matchMedia: () => ({ matches: reduced }),
  } },
  requestAnimationFrame: { configurable: true, value: (fn: FrameRequestCallback) => { frames.set(++serial, fn); return serial; } },
  cancelAnimationFrame: { configurable: true, value: (id: number) => frames.delete(id) },
});
const panel = { getBoundingClientRect: () => ({ top: 800 - height, height }) } as HTMLElement;
const tick = (count = 1) => {
  for (let i = 0; i < count; i++) {
    time += 16;
    const queued = [...frames.values()];
    frames.clear();
    queued.forEach(fn => fn(time));
  }
};
let passed = 0;
const test = (name: string, run: () => void) => {
  frames.clear(); height = 200; viewportHeight = 800; time = 0;
  run(); passed++; console.log(`PASS ${name}`);
};
try {
  test('um único pedido após o painel se acomodar', () => {
    let calls = 0;
    afterPanelLayout(panel, () => calls++);
    for (let i = 0; i < 20; i++) { height += 4; tick(); }
    assert.equal(calls, 0);
    tick(10); assert.equal(calls, 1); assert.equal(frames.size, 0);
  });
  test('o teclado ainda se movendo adia a rolagem', () => {
    let calls = 0;
    afterPanelLayout(panel, () => calls++);
    for (let i = 0; i < 20; i++) { viewportHeight -= 10; tick(); }
    assert.equal(calls, 0);
    tick(10); assert.equal(calls, 1);
  });
  test('trocar de card ou tocar manualmente cancela o pedido', () => {
    let calls = 0;
    const cancel = afterPanelLayout(panel, () => calls++);
    tick(2); cancel(); tick(100);
    assert.equal(calls, 0); assert.equal(frames.size, 0);
  });
  test('uma sequência rápida executa somente o destino mais recente', () => {
    const destinations: string[] = [];
    let cancel = () => {};
    for (const name of ['nome', 'contato', 'redes']) {
      cancel(); cancel = afterPanelLayout(panel, () => destinations.push(name)); tick(2);
    }
    tick(10); assert.deepEqual(destinations, ['redes']);
  });
  test('layout que continua mudando não deixa trabalho infinito', () => {
    let calls = 0;
    afterPanelLayout(panel, () => calls++);
    for (let i = 0; i < 100; i++) { height++; tick(); }
    assert.equal(calls, 1); assert.equal(frames.size, 0);
  });
  test('cancelar depois da conclusão é seguro', () => {
    let calls = 0;
    const cancel = afterPanelLayout(panel, () => calls++);
    tick(10); cancel(); cancel(); tick(10); assert.equal(calls, 1);
  });
  test('preferência de movimento reduzido também vale para a rolagem', () => {
    reduced = false; assert.equal(panelScrollBehavior(), 'smooth');
    reduced = true; assert.equal(panelScrollBehavior(), 'instant');
  });
  console.log(`${passed} testes aprovados`);
} finally {
  for (const name of ['performance', 'window', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    if (saved[name]) Object.defineProperty(globalThis, name, saved[name]);
    else Reflect.deleteProperty(globalThis, name);
  }
}
