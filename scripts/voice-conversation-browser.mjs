/** Vite; captura/transcrições simuladas. Integra fila, ações reais, animações e botão de parar. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin = process.env.VOICE_TEST_ORIGIN ?? 'http://127.0.0.1:3007';
const output = new URL('../../artifacts/voice-conversation/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    const aiRequests = [];
    let holdGeneration=false,releaseGeneration;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/api/enhance-text') {
        aiRequests.push(route.request().postDataJSON());
        if(holdGeneration)await new Promise(resolve=>{releaseGeneration=resolve;});
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ reply: 'Revisei o resumo.', edits: [{op:'set',field:'summary',value:'Profissional com experiência em atendimento ao público.'}], suggestions: [], open: null }) });
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ contentType: 'application/json', body: '{}' });
      return route.continue();
    });
    await page.addInitScript(() => {
      localStorage.setItem('vel:draft:v1', JSON.stringify({ t: Date.now(), resume: {
        personalInfo: { name: 'Ana Silva', jobTitle: 'Recepcionista', email: '', phone: '', address: '', age: '30', maritalStatus: '', cnh: '', linkedin: '', profilePicture: '' },
        summary: 'Atendimento ao público.', experiences: [], education: [], courses: [], languages: [], skills: ['Photoshop','Excel'], style: { template: 'template-modern', color: '#065f46', showQRCode: false },
      }, flow: { phase: 2, view: 'chat', step: 'contact', open: true, list: false, edit: false, dir: 1, done: ['name', 'role', 'bin', 'age'], msgs: [], bin: 'no', period: { start: { m: 1, y: 2022 }, end: { m: 10, y: 2026 }, current: true }, expIdx: 0, eduIdx: 0, rateShown: false } }));
    });
    await page.goto(origin + '/?ui=vel', { waitUntil: 'networkidle' });
    const start = page.getByRole('button', { name: 'Começar', exact: true });
    if (await start.isVisible()) await start.click();
    const resume = page.getByRole('button', { name: 'Continuar editando', exact: true });
    if (await resume.isVisible()) await resume.click();
    await page.getByRole('button', { name: /^Conversa/ }).click();
    const composer = page.locator('.vel-composer-glass');
    if (await composer.getAttribute('data-collapsed') === 'false') await composer.locator(':scope > div').first().click();
    await page.waitForFunction(() => document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed') === 'true');
    await page.waitForTimeout(650);
    const surfaces=await page.locator('.vel-composer-glass, .vel-header-actions, .vel-view-switch, button[aria-label="Menu"]').evaluateAll(els=>els.map(el=>{const s=getComputedStyle(el);return {blur:s.backdropFilter,background:s.backgroundImage,shadow:s.boxShadow};}));
    assert.equal(surfaces.length,4);assert(surfaces.every(s=>s.blur==='blur(16px) saturate(1.2)'));for(const surface of surfaces)assert.deepEqual(surface,surfaces[0],'Text bar shares the same glass as header and toggle');
    await page.evaluate(async () => {
      // Usa a mesma instância que o app carregou, inclusive com o timestamp de HMR do Vite.
      const loaded = performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname === '/services/voice/dictationSession.ts').at(-1)?.name;
      const { DictationSession } = await import(loaded ?? '/services/voice/dictationSession.ts');
      DictationSession.prototype.start = async function () {
        if (this.options.callbacks.onUtterance) {
          window.voiceCallbacks = this.options.callbacks;
          window.voiceStarts = (window.voiceStarts ?? 0) + 1;
        } else window.dictationCallbacks = this.options.callbacks;
        this.options.callbacks.onState('listening');
      };
      DictationSession.prototype.stop = async function () { this.options.callbacks.onState('idle'); };
      const original = DictationSession.prototype.cancel;
      DictationSession.prototype.cancel = function () { if (this.options.callbacks.onUtterance) window.voiceStops = (window.voiceStops ?? 0) + 1; original.call(this); };
    });
    const field = page.getByRole('textbox', { name: 'Mensagem para a Vel' });
    await page.getByRole('button', { name: 'Ditar mensagem', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Iniciar conversa por voz' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Enviar', exact: true }).count(), 0);
    await page.screenshot({ path: new URL(`dual-mode-${viewport.width}.png`, output).pathname.replace(/^\/(\w:)/, '$1') });
    // O microfone dita no campo; a frase ainda não altera o currículo.
    await page.getByRole('button', { name: 'Ditar mensagem', exact: true }).click();
    await page.waitForFunction(() => window.dictationCallbacks);
    await page.evaluate(() => window.dictationCallbacks.onText({ phrases: ['Meu nome é Beatriz Souza'], tentative: '', pending: 0 }));
    await page.waitForFunction(() => document.querySelector('.vel-message-input').value === 'Meu nome é Beatriz Souza');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name), 'Ana Silva', 'ditado enviou automaticamente');
    await page.getByRole('button', { name: 'Parar ditado', exact: true }).click();
    await page.getByRole('button', { name: 'Enviar', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Iniciar conversa por voz' }).count(), 0, 'texto manteve botão de chamada');
    await page.screenshot({ path: new URL(`dual-mode-send-${viewport.width}.png`, output).pathname.replace(/^\/(\w:)/, '$1') });
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name === 'Beatriz Souza');
    await page.getByRole('button', { name: 'Iniciar conversa por voz' }).waitFor();
    await field.fill('   ');
    await page.getByRole('button', { name: 'Iniciar conversa por voz' }).waitFor();
    await field.fill('');
    await page.getByRole('button', { name: 'Iniciar conversa por voz' }).click();
    const stop = page.getByRole('button', { name: 'Encerrar conversa por voz' });
    await stop.waitFor();
    await page.waitForFunction(() => window.voiceCallbacks && document.querySelector('.vel-voice-call [role="status"]')?.textContent.includes('Ouvindo'));
    assert.equal(await page.getByRole('textbox', { name: 'Mensagem para a Vel' }).count(), 0, 'chamada manteve barra acessível');
    assert.equal(await composer.getAttribute('data-call-active'), 'true');
    const controls=page.getByRole('group',{name:'Controles da conversa por voz'});
    // Amostra a opacidade a cada quadro: sob carga, um único instante fixo pode cair antes ou depois do fade.
    const midFade=()=>page.evaluate(()=>new Promise(resolve=>{const ring=document.querySelector('.vel-call-loading-ring'),end=performance.now()+1500;const tick=()=>{const o=Number(getComputedStyle(ring).opacity);if(o>0&&o<1)return resolve(true);if(performance.now()>end)return resolve(false);requestAnimationFrame(tick);};tick();}));
    // A pílula cresce com uma transição de ~0,5 s: espera ela assentar em vez de um tempo fixo.
    await page.waitForFunction(()=>{const el=document.querySelector('[role="group"][aria-label="Controles da conversa por voz"]');if(!el)return false;const r=el.getBoundingClientRect();return r.width===88&&r.height===44&&!el.getAnimations({subtree:true}).some(a=>a instanceof CSSTransition);},null,{timeout:5000});
    const pillBox=await controls.boundingBox();assert.equal(pillBox.width,88);assert.equal(pillBox.height,44);
    const glass=await controls.evaluate(el=>getComputedStyle(el).backdropFilter);assert(glass.includes('blur'),'Voice controls need glass');
    const buttons=await controls.getByRole('button').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()));
    assert.equal(buttons[0].width,44);assert.equal(buttons[0].height,44);assert.equal(buttons[1].x,buttons[0].right,'Voice buttons share one pill');
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.vel-call-loading-ring')).opacity==='0');
    await page.evaluate(()=>window.voiceCallbacks.onText({phrases:[],tentative:'',pending:1}));
    await page.waitForFunction(()=>document.querySelector('.vel-call-pill').dataset.processing==='true');
    assert.equal(await controls.locator('.vel-call-loading-ring rect').evaluate(el=>getComputedStyle(el).animationName),'vel-call-loading');
    const dash=await controls.locator('.vel-call-loading-ring rect').evaluate(el=>getComputedStyle(el).strokeDashoffset);await page.waitForTimeout(80);
    assert.notEqual(await controls.locator('.vel-call-loading-ring rect').evaluate(el=>getComputedStyle(el).strokeDashoffset),dash,'Contour travels around the pill');
    assert(await midFade(),'Contour fades in');
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.vel-call-loading-ring')).opacity==='1');
    await page.evaluate(()=>window.voiceCallbacks.onText({phrases:[],tentative:'',pending:0}));
    await page.waitForFunction(()=>document.querySelector('.vel-call-pill').dataset.processing==='false');
    assert(await midFade(),'Contour fades out');
    assert.equal(await controls.locator('.vel-call-loading-ring rect').evaluate(el=>getComputedStyle(el).animationName),'vel-call-loading','Contour keeps moving during fade-out');
    await page.waitForFunction(()=>document.querySelector('.vel-call-pill').dataset.loadingRunning==='false');
    assert.equal(await controls.locator('.vel-call-loading-ring rect').evaluate(el=>getComputedStyle(el).animationName),'none','Invisible animation stops');
    await page.evaluate(()=>window.voiceCallbacks.onText({phrases:[],tentative:'',pending:1}));await page.waitForTimeout(50);
    await page.evaluate(()=>window.voiceCallbacks.onText({phrases:[],tentative:'',pending:0}));await page.waitForTimeout(50);
    await page.evaluate(()=>window.voiceCallbacks.onText({phrases:[],tentative:'',pending:1}));await page.waitForTimeout(350);
    assert.equal(await controls.getAttribute('data-loading-running'),'true','A new request cancels the previous fade-out stop');
    await page.evaluate(()=>window.voiceCallbacks.onText({phrases:[],tentative:'',pending:0}));
    const hiddenBar = await composer.evaluate(el => ({ y: new DOMMatrixReadOnly(getComputedStyle(el).transform).m42, opacity: getComputedStyle(el).opacity }));
    assert.ok(hiddenBar.y > 0 && Number(hiddenBar.opacity) === 0, 'barra não desceu ao entrar em chamada');
    await page.getByRole('button', { name: 'Silenciar microfone da chamada' }).click();
    assert.equal(await page.getByRole('button', { name: 'Ativar microfone da chamada' }).getAttribute('aria-pressed'), 'true');
    const muted=page.getByRole('button',{name:'Ativar microfone da chamada'});
    assert.deepEqual(await muted.evaluate(el=>{const s=getComputedStyle(el,'::before');return {top:s.top,right:s.right,bottom:s.bottom,left:s.left};}),{top:'3px',right:'3px',bottom:'3px',left:'3px'},'Muted circle has a margin on every side');
    await page.screenshot({path:new URL(`glass-muted-${viewport.width}.png`,output).pathname.replace(/^\/(\w:)/,'$1')});
    await page.getByRole('button', { name: 'Ativar microfone da chamada' }).click();
    await page.waitForTimeout(110); // O medidor atualiza no máximo uma vez a cada 90 ms.
    await page.evaluate(() => {
      window.voiceCallbacks.onLevel(0.1);
      window.voiceCallbacks.onText({ phrases: [], tentative: 'Meu nome é Beatriz', pending: 0 });
    });
    assert.equal(await page.locator('.vel-voice-conversation-status, .vel-voice-conversation-transcript').count(), 0, 'exibiu badge de status');
    await page.evaluate(() => window.voiceCallbacks.onNotice('A transcrição por voz não está disponível agora.'));
    await page.waitForFunction(() => document.querySelector('.vel-voice-call [role="status"]')?.textContent.includes('não está disponível'));
    assert.equal(await page.getByRole('alert').count(), 0, 'exibiu balão de erro');
    await page.waitForTimeout(700); // O brilho acompanha o envelope de ataque do áudio.
    await page.waitForFunction(() => {
      const beam = document.querySelector('.vel-call-light [data-voice-beam]');
      return Number(beam?.style.getPropertyValue(`--vb-level-${beam.getAttribute('data-voice-beam')}`)) > 0.45;
    });
    await page.screenshot({ path: new URL(`conversation-${viewport.width}.png`, output).pathname.replace(/^\/(\w:)/, '$1') });
    await page.evaluate(() => {
      window.voiceCallbacks.onUtterance('Meu nome é Carla Oliveira');
      window.voiceCallbacks.onUtterance('Meu cargo é Gerente de vendas');
      window.voiceCallbacks.onText({ phrases: [], tentative: '', pending: 0 });
    });
    await page.waitForFunction(() => {
      const draft = JSON.parse(localStorage.getItem('vel:draft:v1'));
      return draft.resume.personalInfo.name === 'Carla Oliveira' && draft.resume.personalInfo.jobTitle === 'Gerente de vendas';
    });
    assert.equal(await page.locator('.vel-message-input').inputValue(), '', 'voz escreveu na barra recolhida');
    assert.equal(await page.evaluate(() => window.voiceStarts), 1, 'reiniciou a captura entre falas');
    // Spoken requests are commands, not approval proposals. Each utterance must
    // update the real resume before any "sim", preserving the same capture.
    for (const [message, fieldName, expected] of [
      ['Coloca minha idade como 23 anos.', 'age', '23'],
      ['Eu estou com 24 anos.', 'age', '24'],
      ['Eu quero que você mude meu nome para Marcos Santos, pode ser?', 'name', 'Marcos Santos'],
      ['Queria que você trocasse o estado civil para casada.', 'maritalStatus', 'Casado(a)'],
      ['Troque o status de relacionamento para solteiro.', 'maritalStatus', 'Solteiro(a)'],
      ['Eu sou divorciado.', 'maritalStatus', 'Divorciado(a)'],
      ['Use o layout minimalista.', 'template', 'template-minimalist'],
      ['Mude a cor do currículo para a Azul.', 'color', '#0078e8'],
      ['Eu gostaria que você removesse a habilidade Photoshop.', 'skills', ['Excel']],
    ]) {
      const messagesBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1')).flow.msgs.length);
      await page.evaluate(text => window.voiceCallbacks.onUtterance(text), message);
      await page.waitForFunction(({fieldName, expected, messagesBefore}) => {
        const draft = JSON.parse(localStorage.getItem('vel:draft:v1'));
        const value = fieldName === 'skills' ? draft.resume.skills : ['color','template'].includes(fieldName) ? draft.resume.style[fieldName] : draft.resume.personalInfo[fieldName];
        return JSON.stringify(value) === JSON.stringify(expected) && draft.flow.msgs.length >= messagesBefore + 2 && draft.flow.msgs.at(-1).role === 'asst';
      }, {fieldName, expected, messagesBefore});
      const response = await page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1')).flow.msgs.at(-1));
      assert(!/posso|confirme|quer que|deseja|você quis dizer/i.test(response.text), `${message}: ${response.text}`);
      assert.equal(response.choices?.length ?? 0, 0, 'Pediu escolha antes de uma edição clara');
      assert.equal(response.action?.label, 'Desfazer', 'The edit needs undo, not an approval button');
    }
    assert.equal(aiRequests.length, 0, 'Edições comuns da chamada foram enviadas à IA');
    const beforeGreeting=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume);
    await page.evaluate(()=>window.voiceCallbacks.onUtterance('Oi, tudo bem?'));
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).flow.msgs.at(-1)?.text==='Oi! Tudo bem por aqui. Como posso ajudar com seu currículo?');
    const afterGreeting=await page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')));
    assert.deepEqual(afterGreeting.resume,beforeGreeting);
    assert.equal(afterGreeting.flow.msgs.at(-1).action,undefined,'Cumprimento abriu card');
    assert.equal(await composer.getAttribute('data-collapsed'),'true','Cumprimento expandiu card');
    assert.equal(aiRequests.length,0,'Cumprimento chamou IA');
    // Mixed use goes directly to scoped generation; the mock verifies routing,
    // not the quality of a live provider's generated text.
    await page.getByRole('button',{name:'Currículo',exact:true}).click();
    holdGeneration=true;
    await page.evaluate(() => window.voiceCallbacks.onUtterance('Eu quero que você revise meu resumo profissional.'));
    await page.waitForFunction(()=>document.querySelector('.vel-call-pill').dataset.processing==='true');
    await page.waitForTimeout(350);
    assert.equal(await page.locator('.vel-action-toast-dots').count(),0,'Call processing must not create a floating thinking pill');
    assert.equal(await page.locator('.vel-action-toast-position[data-visible="true"]').count(),0);
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.vel-call-loading-ring')).opacity==='1');
    assert.equal(await controls.locator('.vel-call-loading-ring rect').evaluate(el=>getComputedStyle(el).animationDuration),'2.8s');
    assert.equal(await controls.locator('.vel-call-loading-ring rect').evaluate(el=>getComputedStyle(el).strokeWidth),'2px');
    await page.screenshot({path:new URL(`loading-contour-${viewport.width}.png`,output).pathname.replace(/^\/(\w:)/,'$1')});
    const originalViewport=page.viewportSize();await page.setViewportSize({width:viewport.width,height:520});await page.waitForTimeout(100);
    assert.equal(await page.locator('.vel-action-toast-position[data-visible="true"]').count(),0,'No floating thinking pill on a short viewport');
    await page.setViewportSize(originalViewport);holdGeneration=false;releaseGeneration();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('vel:draft:v1')).resume.summary === 'Profissional com experiência em atendimento ao público.');
    assert.equal(aiRequests.length, 1);
    assert.equal(aiRequests[0].mode, 'generate');
    assert.equal(aiRequests[0].generation.target, 'summary');
    assert.equal(await page.evaluate(() => window.voiceStarts), 1, 'Direct edits restarted the microphone');
    // Presentation of action feedback: real edit, working undo and keyboard-accessible conversation link.
    await page.getByRole('button',{name:'Currículo',exact:true}).click();
    await page.evaluate(()=>window.voiceCallbacks.onUtterance('Coloque a idade como 26 anos'));
    const toast=page.locator('.vel-action-toast');await toast.getByRole('button',{name:'Desfazer',exact:true}).waitFor();
    await toast.getByRole('button',{name:'Abrir conversa',exact:true}).locator('span').evaluate(el=>{el.textContent='Qual é o valor correto? Informe somente o valor ou um comando completo.';});
    const toastBox=await toast.boundingBox();assert(toastBox.x>=0&&toastBox.x+toastBox.width<=viewport.width,'Multiline pill stays on screen');
    await page.waitForFunction(()=>document.querySelector('.vel-action-toast')?.dataset.multiline==='true');
    assert.equal(await toast.evaluate(el=>getComputedStyle(el).borderRadius),'20px');
    assert.equal(await page.locator('.vel-action-toast-blur .gradual-blur-inner > div').count(),5);
    assert(await toast.evaluate(el=>Number(getComputedStyle(el).zIndex)>Number(getComputedStyle(el.parentElement.querySelector('.vel-action-toast-blur')).zIndex)),'Feedback stays above its blur');
    await page.screenshot({path:new URL(`glass-pills-${viewport.width}.png`,output).pathname.replace(/^\/(\w:)/,'$1')});
    await toast.getByRole('button',{name:'Abrir conversa',exact:true}).locator('span').evaluate(el=>{el.textContent='Idade alterada.';});
    await page.waitForFunction(()=>document.querySelector('.vel-action-toast')?.dataset.multiline==='false');assert.equal(await toast.evaluate(el=>getComputedStyle(el).borderRadius),'999px');
    await toast.getByRole('button',{name:'Desfazer',exact:true}).click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.age==='24');
    await toast.getByRole('button',{name:'Abrir conversa',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.vel-preview-viewport').dataset.active==='false');
    // Uma ação abre um card; o controle continua visível fora da barra recolhida.
    await page.evaluate(() => window.voiceCallbacks.onUtterance('Editar resumo'));
    await page.waitForFunction(() => document.querySelector('.vel-composer-glass')?.getAttribute('data-collapsed') === 'false');
    assert.equal(await composer.evaluate(el=>getComputedStyle(el).backdropFilter),'none','Open card remains opaque');
    assert.equal(await page.getByRole('button', { name: 'Ditar o resumo' }).count(), 0, 'permitiu um segundo microfone simultâneo');
    await page.waitForTimeout(650); // Aguarda a transição do painel para conferir posição final.
    const micBounds = await stop.boundingBox(), panelBounds = await composer.boundingBox();
    assert.ok(micBounds.y + micBounds.height <= panelBounds.y, 'controle de encerrar ficou coberto pelo card');
    assert(await page.evaluate(()=>Number(getComputedStyle(document.querySelector('.vel-voice-call')).zIndex)<Number(getComputedStyle(document.querySelector('.vel-composer-glass')).zIndex)),'The glow stacking context must be behind the open card');
    assert.equal(await composer.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)','The open card must cover the light');
    await page.evaluate(()=>window.voiceCallbacks.onLevel(0.4));
    await page.screenshot({ path: new URL(`conversation-card-${viewport.width}.png`, output).pathname.replace(/^\/(\w:)/, '$1') });
    await stop.click();
    await page.getByRole('button', { name: 'Ditar o resumo' }).waitFor();
    await page.evaluate(() => window.voiceCallbacks.onUtterance('Meu nome é Não executar'));
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('vel:draft:v1')).resume.personalInfo.name), 'Marcos Santos');
    assert.equal(await page.evaluate(() => window.voiceStops), 1);
    await composer.locator(':scope > div').first().click();
    await field.waitFor();
    await page.getByRole('button', { name: 'Ditar mensagem', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Iniciar conversa por voz' }).waitFor();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: 'Iniciar conversa por voz' }).click();
    await stop.waitFor();
    await page.evaluate(()=>window.voiceCallbacks.onText({phrases:[],tentative:'',pending:1}));await page.waitForFunction(()=>document.querySelector('.vel-call-pill').dataset.processing==='true');
    assert.equal(await page.locator('.vel-call-loading-ring rect').evaluate(el=>getComputedStyle(el).animationName),'none','Reduced motion keeps a static contour');
    const reduced = await composer.evaluate(el => getComputedStyle(el).transitionDuration);
    assert.ok(reduced.split(',').every(duration => parseFloat(duration) <= 0.001), 'movimento reduzido não foi respeitado');
    await stop.click();
    assert.deepEqual(errors, []);
    await page.close();
  }
  const page = await browser.newPage();
  await page.route('**/__voice_queue_qa', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
  await page.goto(origin + '/__voice_queue_qa');
  await page.evaluate(async () => {
    const runtime = (await import('/@react-refresh')).default;
    runtime.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {};
    window.$RefreshSig$ = () => type => type;
    window.__vite_plugin_react_preamble_installed__ = true;
    const fixture = await import('/scripts/voice-conversation-hook-fixture.mjs'); fixture.mountConversationFixture();
  });
  const start = page.getByRole('button', { name: 'Iniciar conversa por voz' });
  const stop = page.getByRole('button', { name: 'Encerrar conversa por voz' });
  const waitListening = () => page.waitForFunction(() => document.querySelector('[role="status"]')?.textContent.includes('Ouvindo'));
  await start.click(); await waitListening();
  await page.evaluate(() => {
    window.delayVoiceAction = true;
    window.voiceCallbacks.onUtterance('Primeira');
    window.voiceCallbacks.onUtterance('Segunda');
  });
  await page.waitForFunction(() => window.releaseVoiceAction);
  assert.deepEqual(await page.evaluate(() => window.sentVoiceTurns), ['Primeira']);
  await page.evaluate(() => { window.setVoiceBusy(true); window.releaseVoiceAction(); });
  await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(() => window.sentVoiceTurns), ['Primeira'], 'não esperou resposta agendada');
  await page.evaluate(() => window.setVoiceBusy(false));
  await page.waitForFunction(() => window.sentVoiceTurns.length === 2);
  // Retentativa só depois do handler voltar a aceitar, sem loop de efeitos.
  await page.evaluate(() => { window.rejectVoiceOnce = true; window.voiceCallbacks.onUtterance('Terceira'); });
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.sentVoiceTurns.length), 2);
  await page.evaluate(() => window.setVoiceBusy(false));
  await page.waitForFunction(() => window.sentVoiceTurns.length === 3);
  // Stop descarta a fila; reiniciar enquanto a ação aceita termina conserva a nova sessão.
  await page.evaluate(() => {
    window.delayVoiceAction = true; window.releaseVoiceAction = null;
    window.voiceCallbacks.onUtterance('Quarta'); window.voiceCallbacks.onUtterance('Descartar');
    window.oldVoiceCallbacks = window.voiceCallbacks;
  });
  await page.waitForFunction(() => window.releaseVoiceAction);
  await stop.click(); await start.click(); await waitListening();
  await page.evaluate(() => {
    window.oldVoiceCallbacks.onUtterance('Ignorar sessão antiga');
    window.voiceCallbacks.onUtterance('Quinta'); window.releaseVoiceAction();
  });
  await page.waitForFunction(() => window.sentVoiceTurns.length === 5);
  assert.deepEqual(await page.evaluate(() => window.sentVoiceTurns), ['Primeira', 'Segunda', 'Terceira', 'Quarta', 'Quinta']);
  // Troca de currículo encerra sessão e descarta pedidos do currículo anterior.
  await page.evaluate(() => { window.setVoiceBusy(true); window.voiceCallbacks.onUtterance('Currículo anterior'); window.resetVoiceContext(); });
  await start.waitFor();
  await page.evaluate(() => window.setVoiceBusy(false)); await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.sentVoiceTurns.length), 5);
  // Parar enquanto prepara invalida inclusive o callback tardio de início da captura.
  await page.evaluate(() => { window.delayVoiceStart = true; });
  await start.click(); await stop.waitFor();
  await page.waitForFunction(() => window.releaseVoiceStart);
  await stop.click();
  await page.evaluate(() => { window.releaseVoiceStart(); window.voiceCallbacks.onUtterance('Preparação antiga'); window.delayVoiceStart = false; });
  await start.waitFor();
  assert.equal(await page.evaluate(() => window.sentVoiceTurns.length), 5);
  await start.click(); await waitListening();
  await page.evaluate(() => {
    window.setVoiceBusy(true);
    for (let i = 0; i < 13; i++) window.voiceCallbacks.onUtterance('Fila cheia ' + i);
  });
  await start.waitFor();
  assert.equal(await page.getByRole('alert').count(), 0, 'sobrecarga exibiu balão');
  await page.evaluate(() => window.unmountVoiceFixture());
  await page.close();
  console.log('PASS conversa no navegador: mobile/desktop, ações reais, animações, fila serial, espera da resposta, retentativa, stop/restart, contexto, preparação e sobrecarga.');
} finally { await browser.close(); }
