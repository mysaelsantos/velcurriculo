import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { PERFIS } from './resume-showcase-profiles.ts';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const output = resolve('artifacts', 'canva-fit-browser', `run-${Date.now()}`);
await mkdir(output, { recursive: true });
const vite = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: true, open: false }, logLevel: 'error' });
let browser;
try {
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const mode of ['classic', 'vel']) for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
      return route.continue();
    });
    const resume = structuredClone(PERFIS[0].resume);
    resume.personalInfo.profilePicture = '/perfil.png';
    resume.experiences = Array.from({ length: 4 }, (_, i) => ({ ...resume.experiences[0], id: `fit-${i}` }));
    await page.addInitScript(({ mode, resume }) => {
      sessionStorage.setItem('vel:intent:ai-enabled', '0');
      const key = mode === 'classic' ? 'inProgressResume' : 'vel:draft:v1';
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(mode === 'classic'
        ? { resumeData: resume, currentStep: 0, isFinished: false }
        : { t: Date.now(), resume, flow: { phase: 2, view: 'cv', step: 'style', open: true, list: false, edit: false, dir: 1, done: ['name', 'role', 'bin', 'exp', 'period', 'edu', 'courses', 'contact', 'address', 'age', 'marital', 'cnh'], msgs: [], bin: 'yes', period: { start: { m: 1, y: 2022 }, end: { m: 10, y: 2026 }, current: true }, expIdx: 0, eduIdx: 0, rateShown: false } }));
    }, { mode, resume });
    const load = async () => {
      await page.goto(`${origin}/?ui=${mode}`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Continuar editando', exact: true }).click();
      if (mode === 'vel') await page.getByRole('button', { name: 'Ajustar espaços e fontes', exact: true }).click();
    };
    await load();
    const card = page.getByTestId('resume-layout-card');
    const status = card.getByTestId('layout-adjustment-status');
    const read = () => page.evaluate(mode => {
      const saved = JSON.parse(localStorage.getItem(mode === 'classic' ? 'inProgressResume' : 'vel:draft:v1'));
      return mode === 'classic' ? saved.resumeData : saved.resume;
    }, mode);
    await card.waitFor();
    const before = await read();
    const auto = card.getByRole('button', { name: 'Ajustar em uma página', exact: true });
    await auto.waitFor();
    await auto.click();
    await status.filter({ hasText: 'Seu currículo está em uma página.' }).waitFor();
    assert.equal(await auto.count(), 0, 'Botão oculto quando já cabe');
    await page.screenshot({ path: join(output, mode + '-' + width + '-fit.png'), fullPage: mode === 'classic' });
    await card.getByRole('button', { name: 'Restaurar tamanho original' }).click();
    await auto.waitFor();
    const range = card.getByRole('slider');
    // O cartão pode ainda estar se movendo depois do ajuste: mede a barra só com a posição estável.
    await range.evaluate(el => new Promise(resolve => { let last = '', since = performance.now(); const end = since + 5000; const tick = () => { const r = el.getBoundingClientRect(), key = r.x + ',' + r.y + ',' + r.width; if (key !== last) { last = key; since = performance.now(); } if (performance.now() - since > 300 || performance.now() > end) return resolve(); requestAnimationFrame(tick); }; tick(); }));
    const box = await range.boundingBox();
    await page.mouse.move(box.x + box.width - 8, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {steps:8});
    await page.mouse.up();
    assert(Number(await range.inputValue()) < 100, 'Barra responde a arrastar');
    await range.fill('90');
    await card.getByRole('button', { name: 'Fontes', exact: true }).click();
    assert.equal(await range.inputValue(), '100', 'Fontes independentes dos espaços');
    await range.fill('95');
    await card.getByRole('button', { name: 'Espaços', exact: true }).click();
    assert.equal(await range.inputValue(), '90');
    await page.waitForFunction(mode => {
      const saved = JSON.parse(localStorage.getItem(mode === 'classic' ? 'inProgressResume' : 'vel:draft:v1'));
      const style = (mode === 'classic' ? saved.resumeData : saved.resume).style;
      return style.fontScale === .95 && style.spacingScale === .9;
    }, mode);
    const after = await read();
    assert.deepEqual(after, { ...before, style: { ...before.style, fontScale: .95, spacingScale: .9 } });
    await load();
    assert.equal(await range.inputValue(), '90', 'Persistência após recarregar');
    await card.getByRole('button', { name: 'Fontes', exact: true }).click();
    assert.equal(await range.inputValue(), '95');
    await range.focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await range.inputValue(), '96', 'Acessível por teclado');
    await card.getByRole('button', { name: 'Restaurar tamanho original' }).click();
    await auto.waitFor();
    await page.waitForFunction(mode => {
      const saved = JSON.parse(localStorage.getItem(mode === 'classic' ? 'inProgressResume' : 'vel:draft:v1'));
      const style = (mode === 'classic' ? saved.resumeData : saved.resume).style;
      return style.fontScale === undefined && style.spacingScale === undefined;
    }, mode);
    assert.deepEqual(await read(), before, 'Restaurar remove ajustes e recupera snapshot original');
    assert.deepEqual(errors, []);
    console.log(mode + '/' + width + ': controles independentes, ajuste, persistência, teclado e restauração PASS');
    await page.close();
  }
  for (const scenario of ['single', 'limit', 'long', 'mixed', 'rejected']) {
    const page = await browser.newPage({viewport:{width:390,height:900}});
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'{}'});
      return route.continue();
    });
    const resume=structuredClone(PERFIS[0].resume);
    resume.personalInfo.profilePicture='/perfil.png';
    resume.experiences=Array.from({length:scenario==='single'?1:scenario==='long'?10:4},(_,i)=>({...resume.experiences[0],id:'hidden-'+i}));
    if(scenario==='limit')resume.summary+=' Planejamento e atendimento.';
    if(scenario==='mixed')Object.assign(resume.style,{fitToOnePage:true,fontScale:1,spacingScale:1});
    if(scenario==='rejected'){
      resume.personalInfo.name='Texto longo '.repeat(120);
      Object.assign(resume.style,{fontScale:.85,spacingScale:.8});
    }
    await page.addInitScript(resume=>localStorage.setItem('inProgressResume',JSON.stringify({resumeData:resume,currentStep:0,isFinished:false})),resume);
    await page.goto(origin+'/?ui=classic');
    await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
    const card=page.getByTestId('resume-layout-card');
    await card.getByRole('status').filter({hasText:scenario==='single'?'está em uma página':scenario==='rejected'?'não pôde ser aplicado':scenario==='mixed'?'Pode caber em uma':'Ajuste os controles'}).waitFor();
    assert.equal(await card.getByRole('button',{name:'Ajustar em uma página',exact:true}).count(),scenario==='mixed'?1:0,scenario+': elegibilidade automática correta');
    if(scenario==='mixed')assert.equal(await page.getByTestId('fit-to-one-page-status').count(),0,'Sem status legado preso');
    if(scenario==='rejected')await page.getByTestId('fit-to-one-page-status').filter({hasText:'não pôde ser aplicado'}).waitFor();
    console.log(scenario + ': estados e diagnóstico PASS');
    await page.close();
  }
  await writeFile(join(output, 'result.txt'), 'PASS: classic/vel, 390/1440px, independent sliders, dragging, keyboard, persistence, exact restoration and conditional auto button\n');
  console.log(`Artifacts: ${output}`);
} finally {
  await browser?.close();
  await vite.close();
}
