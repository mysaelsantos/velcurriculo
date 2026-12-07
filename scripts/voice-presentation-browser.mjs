/** Vite em execução; usa Playwright instalado ou PLAYWRIGHT_MODULE_PATH. Sem microfone/API reais. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.VOICE_TEST_ORIGIN ?? 'http://127.0.0.1:3001';
const output = new URL('../../artifacts/voice-presentation/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.route('**/__voice_qa', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="font-family:Arial;margin:24px;background:#f5f7fa"><h2>Ditado por voz</h2><p>Mesmo efeito por palavras do chat</p><div style="position:relative;border-radius:22px;background:white;padding:0"><textarea aria-label="Mensagem" style="display:block;box-sizing:border-box;width:100%;height:130px;padding:14px 18px;border:none;resize:none;font:16px/22px Arial;color:#0f1729;overflow-y:auto;overflow-wrap:anywhere"></textarea></div></body></html>` }));
  await page.goto(`${origin}/__voice_qa`);
  await page.evaluate(async () => {
    const { DictationTextPresentation } = await import('/services/voice/textPresentation.ts');
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/features/vel/vel.css'; document.head.append(css);
    await new Promise(resolve => { css.onload = resolve; });
    window.presentation = new DictationTextPresentation();
    window.showText = (previous, next) => {
      const field = document.querySelector('textarea');
      field.value = next;
      window.presentation.reveal(field, previous, next);
    };
  });
  const first = 'Atuo como vendedora e tenho experiência com atendimento ao cliente.';
  await page.evaluate(text => window.showText('Atuo em São Paulo', text + ' em São Paulo'), first);
  assert.equal(await page.locator('textarea').inputValue(), first + ' em São Paulo');
  assert.equal(await page.locator('.vel-voice-transcript').getAttribute('aria-hidden'), 'true');
  assert.equal(await page.locator('.vel-voice-transcript').textContent(), first + ' em São Paulo');
  assert.equal(await page.locator('.vel-voice-transcript span').last().evaluate(el => el.style.animation), '', 'texto após o cursor animou');
  const maxAnimation=await page.locator('.vel-voice-word').evaluateAll(words=>Math.max(...words.map(word=>{const css=getComputedStyle(word);return (parseFloat(css.animationDuration)+parseFloat(css.animationDelay))*1000;})));
  assert(maxAnimation<=450.01,`Visual speech animation delayed the completed transcript: ${maxAnimation}ms`);
  const geometry = await page.evaluate(() => {
    const field = document.querySelector('textarea');
    const overlay = document.querySelector('.vel-voice-transcript');
    return { fieldHeight: field.scrollHeight, overlayHeight: overlay.scrollHeight, field: field.getBoundingClientRect().toJSON(), overlay: overlay.getBoundingClientRect().toJSON() };
  });
  assert.equal(geometry.field.x, geometry.overlay.x);
  assert.equal(geometry.field.y, geometry.overlay.y);
  assert.equal(geometry.fieldHeight, geometry.overlayHeight, 'quebra de linhas divergiu');
  await page.screenshot({ path: new URL('mobile-animation.png', output).pathname.replace(/^\/(\w:)/, '$1') });
  // Uma nova parcial não deve repetir a animação das palavras que já estavam na tela.
  // A captura acima pode levar mais que os 450 ms da animação; uma parcial nova garante palavras animando.
  const animation = await page.evaluate(() => {
    const current = document.querySelector('textarea').value;
    window.showText(current, current + ' Gosto de pessoas.');
    const span = document.querySelector('.vel-voice-word');
    window.firstAnimation = span.getAnimations()[0];
    const previous = document.querySelector('textarea').value;
    window.showText(previous, previous + ' Sei usar Excel.');
    return window.firstAnimation === document.querySelector('.vel-voice-word').getAnimations()[0];
  });
  assert.equal(animation, true, 'uma parcial reiniciou a animação anterior');
  await page.locator('textarea').click();
  assert.equal(await page.locator('.vel-voice-transcript').count(), 0, 'toque não devolveu o campo nativo');
  assert.equal(await page.locator('textarea').evaluate(el => el.style.getPropertyValue('-webkit-text-fill-color')), '');
  // Textos longos: rolagem, palavras extensas, quebras e Unicode.
  const long = ('Experiência com vendas 👩🏽‍💻 e atendimento.\n' + 'a'.repeat(70) + '\n').repeat(8);
  await page.evaluate(text => { window.showText('', text); const f = document.querySelector('textarea'); f.scrollTop = 110; f.dispatchEvent(new Event('scroll')); }, long);
  const scrolling = await page.evaluate(() => {
    const f = document.querySelector('textarea'); const o = document.querySelector('.vel-voice-transcript');
    return [f.scrollTop, o.scrollTop, f.scrollHeight, o.scrollHeight];
  });
  assert.equal(scrolling[0], scrolling[1], 'rolagem divergente');
  assert.equal(scrolling[2], scrolling[3], 'texto longo quebrou diferente');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => !document.querySelector('.vel-voice-transcript'));
  await page.evaluate(() => window.showText('', 'Texto sem animação.'));
  assert.equal(await page.locator('.vel-voice-transcript').count(), 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => window.showText('', 'Texto completo pronto para enviar.'));
  await page.waitForFunction(() => !document.querySelector('.vel-voice-transcript'));
  assert.equal(await page.locator('textarea').inputValue(), 'Texto completo pronto para enviar.');
  await page.evaluate(async () => { const fixture = await import('/scripts/voice-hook-browser-fixture.mjs'); fixture.mountDictationFixture(); });
  const field = page.getByRole('textbox', { name: 'Ditado integrado' });
  await field.focus();
  await field.evaluate(el => el.setSelectionRange(5, 5));
  await page.getByRole('button', { name: 'Microfone' }).click();
  await page.waitForFunction(() => document.querySelector('output').textContent === 'listening');
  await page.evaluate(() => window.voiceCallbacks.onText({ phrases: ['como vendedora'], tentative: '', pending: 0 }));
  assert.equal(await field.inputValue(), 'Atuo como vendedora em São Paulo');
  assert.equal(await field.evaluate(el => el.selectionStart), 'Atuo como vendedora'.length);
  assert.equal(await page.locator('.vel-voice-transcript').count(), 1, 'hook não iniciou animação');
  await field.fill('Minha edição manual');
  await page.waitForFunction(() => document.querySelector('output').textContent === 'idle');
  await page.evaluate(() => window.voiceCallbacks.onText({ phrases: ['resposta atrasada'], tentative: '', pending: 0 }));
  assert.equal(await field.inputValue(), 'Minha edição manual');
  assert.equal(await page.locator('.vel-voice-transcript').count(), 0);
  console.log('PASS navegador: valor completo, efeito incremental, cursor, layout, scroll, edição, Unicode, movimento reduzido e limpeza.');
} finally { await browser.close(); }
