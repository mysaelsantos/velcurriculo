import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { collapseComposer } from './intent-browser-helpers.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.INTENT_TEST_ORIGIN || 'http://127.0.0.1:5173';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const base = {
  personalInfo: { name: 'Marcos Mzaio', jobTitle: 'Assistente administrativo', email: '', phone: '', address: '', age: '', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '' },
  summary: '', courses: [], experiences: [], skills: [], languages: [], education: [],
  style: { template: 'template-modern', color: '#002e9e', showQRCode: false },
};
const output = 'artifacts/intent-engine/browser';
fs.mkdirSync(output, { recursive: true });
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    let providerCalls = 0;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/enhance-text') providerCalls++;
        return route.fulfill({ contentType: 'application/json', body: '{}' });
      }
      return route.continue();
    });
    await page.addInitScript(resume => {
      window.drawnResumeText = [];
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
        window.drawnResumeText.push(String(text));
        return fillText.call(this, text, ...args);
      };
      sessionStorage.setItem('vel:intent:ai-enabled', '0');
      localStorage.setItem('vel:draft:v1', JSON.stringify({ t: Date.now(), resume, flow: {
        phase: 2, view: 'chat', step: 'bin', open: true, list: false, edit: false, dir: 1,
        done: ['name', 'role'], msgs: [], bin: null,
        period: { start: { m: 1, y: 2022 }, end: { m: 10, y: 2026 }, current: true },
        expIdx: 0, eduIdx: 0, rateShown: false,
      } }));
    }, base);
    await page.goto(origin + '/?ui=vel', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
    const input = page.getByRole('textbox', { name: 'Mensagem para a Vel' });
    const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1')));
    const send = async text => {
      await collapseComposer(page);
      await input.fill(text);
      await input.press('Enter');
      await page.waitForFunction(text => {
        const draft = JSON.parse(localStorage.getItem('vel:draft:v1'));
        return draft.flow.msgs.some(message => message.role === 'user' && message.text === text)
          && draft.flow.msgs.at(-1)?.role === 'asst';
      }, text);
    };
    await send('Meu cargo é Vendedor.');
    await send('Tchau.');
    await send('Não, o cargo que eu tô procurando é de analista.');
    let draft = await read();
    assert.equal(draft.resume.personalInfo.jobTitle, 'analista');
    assert.equal(draft.resume.personalInfo.name, base.personalInfo.name);
    assert(draft.flow.msgs.some(message => message.text === 'Atualizei cargo para Analista.'));
    await page.getByRole('button', { name: 'Desfazer', exact: true }).last().click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.jobTitle === 'Vendedor');
    await send('Meu nome é Marcos da Silva.');
    await send('Não, estou procurando uma vaga de Analista de Dados.');
    draft = await read();
    assert.equal(draft.resume.personalInfo.name, 'Marcos da Silva');
    assert.equal(draft.resume.personalInfo.jobTitle, 'Analista de Dados');
    await send('Não, o cargo que eu tô procurando é de analista ou assistente.');
    draft = await read();
    assert.equal(draft.resume.personalInfo.jobTitle, 'Analista de Dados');
    assert(draft.flow.msgs.at(-1).text.includes('Informe somente o cargo'));
    await send('Analista de Sistemas');
    assert.equal((await read()).resume.personalInfo.jobTitle, 'Analista de Sistemas');
    await page.getByRole('button', { name: 'Currículo', exact: true }).click();
    await page.locator('.vel-preview-viewport canvas').first().waitFor({ state: 'visible' });
    await page.waitForFunction(() => window.drawnResumeText.includes('Analista de Sistemas'));
    await page.screenshot({ path: `${output}/role-corrections-preview-${width}.png` });
    await page.getByRole('button', { name: /^Conversa/ }).click();
    await page.screenshot({ path: `${output}/role-corrections-chat-${width}.png` });
    assert.equal(providerCalls, 0);
    assert.deepEqual(errors, []);
    fs.writeFileSync(`${output}/role-corrections-${width}.json`, JSON.stringify({ width, providerCalls, errors, personalInfo: (await read()).resume.personalInfo }, null, 2));
    await page.close();
    console.log(`PASS role corrections ${width}: screenshot phrase, social turn, exact confirmation, undo, explicit target over previous name, ambiguity, pending answer and rendered preview; no AI provider`);
  }
} finally {
  await browser.close();
}
