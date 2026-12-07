import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const origin=process.env.SWIPE_TEST_ORIGIN||'http://127.0.0.1:3005';
assert(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const browser=await chromium.launch({channel:'chrome',headless:true});
const out='artifacts/vel-panel-audit';await mkdir(out,{recursive:true});
const results=[];
try{
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/__panel_audit_test',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>'}));
 await page.goto(origin+'/__panel_audit_test');
 await page.evaluate(async()=>{const runtime=(await import('/@react-refresh')).default;runtime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;(await import('/scripts/vel-panel-gesture-audit-fixture.tsx')).mountPanelGestureAuditFixture();});
 const panel=page.locator('.vel-composer-glass'),handle=panel.locator('.vel-panel-handle');await handle.waitFor();
 const flush=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const state=()=>panel.evaluate(node=>({height:node.getBoundingClientRect().height,dragging:node.dataset.dragging,open:document.querySelector('[data-fixture-open]').dataset.fixtureOpen,commits:Number(document.querySelector('[data-fixture-commits]').dataset.fixtureCommits),renders:Number(document.querySelector('[data-fixture-renders]').dataset.fixtureRenders)}));
 const reset=async()=>{await page.mouse.up();await page.evaluate(()=>{const button=document.querySelector('#toggle-disabled');if(button.getAttribute('aria-pressed')==='true')button.click();document.querySelector('#toggle-mounted').click();});await flush();await page.evaluate(()=>{document.querySelector('#toggle-mounted').click();});await flush();await page.waitForTimeout(550);};
 const check=async(name,run)=>{try{await run();results.push({name,passed:true});console.log('PASS '+name);}catch(error){results.push({name,passed:false,error:error.message});console.log('FAIL '+name+': '+error.message);}finally{await reset();}};
 await check('StrictMode: geometry subscribers follow all frames without rebuilding the form',async()=>{
  const b=await handle.boundingBox();await page.mouse.move(195,b.y+10);await page.mouse.down();await flush();const start=await state();
  for(const delta of [60,120,180]){await page.mouse.move(195,b.y+10-delta);await flush();const held=await state();assert(Math.abs(held.height-(76+delta))<1);assert.equal(held.renders,start.renders);}
  await page.mouse.up();await page.waitForTimeout(550);assert.equal((await state()).open,'true');
 });
 await check('Secondary mouse button does not open a card',async()=>{await handle.click({button:'right'});await flush();assert.equal((await state()).open,'false');assert.equal((await state()).commits,0);});
 await check('Native touch can transfer capture from the textarea to the card',async()=>{
  const touch=await page.context().newCDPSession(page),field=panel.getByRole('textbox',{name:'Mensagem'}),box=await field.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  await page.evaluate(()=>{window.pointerAudit=[];for(const type of ['pointerdown','pointermove','pointerup','pointercancel','gotpointercapture','lostpointercapture'])document.addEventListener(type,event=>window.pointerAudit.push({type,target:event.target.className||event.target.tagName,id:event.pointerId,y:event.clientY}),{capture:true});});
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-80,id:1}]});
  await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-140,id:1}]});await flush();
  const events=await page.evaluate(()=>window.pointerAudit);
  assert.equal((await state()).dragging,'true',JSON.stringify(events));assert(Math.abs((await state()).height-216)<1);
  assert(events.some(event=>event.type==='lostpointercapture'&&event.target==='vel-message-input'),'The native textarea relinquishes its implicit capture');
  assert(events.some(event=>event.type==='gotpointercapture'&&event.target==='vel-text-composer'),'The card acquires the same pointer');
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await flush();assert.equal((await state()).open,'true');assert.equal((await state()).commits,1);await touch.detach();
 });
 await check('A second pointer cannot steal or finish the first pointer gesture',async()=>{
  await handle.dispatchEvent('pointerdown',{pointerId:10,button:0,isPrimary:true,clientY:750});
  await handle.dispatchEvent('pointermove',{pointerId:10,button:0,isPrimary:true,clientY:650});await flush();
  const before=await state();
  await handle.dispatchEvent('pointerdown',{pointerId:11,button:0,isPrimary:false,clientY:700});
  await handle.dispatchEvent('pointermove',{pointerId:11,button:0,isPrimary:false,clientY:500});
  await handle.dispatchEvent('pointerup',{pointerId:11,button:0,isPrimary:false,clientY:500});await flush();
  assert.equal((await state()).height,before.height);assert.equal((await state()).dragging,'true');assert.equal((await state()).commits,0);
  await handle.dispatchEvent('pointercancel',{pointerId:10,isPrimary:true});
 });
 await check('A secondary pointer cancel leaves the initiating gesture active',async()=>{
  await handle.dispatchEvent('pointerdown',{pointerId:10,button:0,isPrimary:true,clientY:750});
  await handle.dispatchEvent('pointermove',{pointerId:10,isPrimary:true,clientY:650});await flush();
  await handle.dispatchEvent('pointercancel',{pointerId:11,isPrimary:false});await flush();assert.equal((await state()).dragging,'true');
  await handle.dispatchEvent('pointercancel',{pointerId:10,isPrimary:true});await flush();assert.equal((await state()).dragging,'false');assert.equal((await state()).commits,0);
 });
 await check('A fast release uses its final coordinates and commits once',async()=>{
  await handle.dispatchEvent('pointerdown',{pointerId:10,button:0,isPrimary:true,clientY:750});
  await handle.dispatchEvent('pointermove',{pointerId:10,isPrimary:true,clientY:730});
  await handle.dispatchEvent('pointerup',{pointerId:10,button:0,isPrimary:true,clientY:690});await flush();
  assert.equal((await state()).open,'true');assert.equal((await state()).commits,1);await page.waitForTimeout(550);assert.equal((await state()).height,400);
 });
 await check('A text-bar press released outside never leaves a pending drag',async()=>{
  const bar=panel.locator('.vel-text-composer');await bar.dispatchEvent('pointerdown',{pointerId:10,button:0,isPrimary:true,clientX:180,clientY:750});
  await page.locator('body').dispatchEvent('pointerup',{pointerId:10,button:0,isPrimary:true,clientX:180,clientY:750});
  await bar.dispatchEvent('pointermove',{pointerId:10,isPrimary:true,clientX:180,clientY:650});await flush();assert.equal((await state()).dragging,'false');assert.equal((await state()).commits,0);
 });
 await check('An external expansion cancels a pending text-bar press',async()=>{
  const bar=panel.locator('.vel-text-composer');await bar.dispatchEvent('pointerdown',{pointerId:10,button:0,isPrimary:true,clientX:180,clientY:750});
  await handle.evaluate(node=>node.click());await flush();
  await bar.dispatchEvent('pointermove',{pointerId:10,isPrimary:true,clientX:180,clientY:650});await flush();
  assert.equal((await state()).open,'true');assert.equal((await state()).dragging,'false');assert.equal((await state()).commits,1);
 });
 await check('Lost pointer capture cancels the gesture instead of freezing the card',async()=>{
  const b=await handle.boundingBox();await page.mouse.move(195,b.y+10);await page.mouse.down();await page.mouse.move(195,b.y-100);await flush();
  await handle.evaluate(node=>{for(let id=1;id<10;id++)if(node.hasPointerCapture(id))node.releasePointerCapture(id);});
  await page.mouse.move(195,b.y-110);await flush();assert.equal((await state()).dragging,'false');assert.equal((await state()).commits,0);
 });
 await check('Disabling the gesture midway restores the resting card',async()=>{
  const b=await handle.boundingBox();await page.mouse.move(195,b.y+10);await page.mouse.down();await page.mouse.move(195,b.y-100);await flush();
  await page.evaluate(()=>document.querySelector('#toggle-disabled').click());await flush();assert.equal((await state()).dragging,'false');
  await page.mouse.up();assert.equal((await state()).commits,0);await page.evaluate(()=>document.querySelector('#toggle-disabled').click());
 });
 await check('Losing window focus cancels an unfinished gesture',async()=>{
  const b=await handle.boundingBox();await page.mouse.move(195,b.y+10);await page.mouse.down();await page.mouse.move(195,b.y-100);await flush();
  assert.equal((await state()).dragging,'true');await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await flush();assert.equal((await state()).dragging,'false');assert.equal((await state()).commits,0);
 });
 await check('Hiding the document cancels an unfinished gesture',async()=>{
  const b=await handle.boundingBox();await page.mouse.move(195,b.y+10);await page.mouse.down();await page.mouse.move(195,b.y-100);await flush();assert.equal((await state()).dragging,'true');
  await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;});await flush();
  assert.equal((await state()).dragging,'false');assert.equal((await state()).commits,0);
 });
 await check('A stationary title tap keeps the card open',async()=>{
  await handle.click();await page.waitForTimeout(550);const before=await state();
  await panel.locator('.vel-sticky-title').click();await flush();assert.equal((await state()).open,'true');assert.equal((await state()).commits,before.commits);assert.equal((await state()).dragging,'false');
 });
 await check('Unmounting with a queued frame leaves no stale gesture after remount',async()=>{
  await handle.dispatchEvent('pointerdown',{pointerId:10,button:0,isPrimary:true,clientY:750});
  await handle.dispatchEvent('pointermove',{pointerId:10,isPrimary:true,clientY:650});
  await page.evaluate(()=>document.querySelector('#toggle-mounted').click());await flush();
  await page.evaluate(()=>document.querySelector('#toggle-mounted').click());await flush();assert.equal((await state()).dragging,'false');assert.equal((await state()).height,76);assert.equal((await state()).commits,0);
 });
 assert.deepEqual(errors,[]);
}finally{await browser.close();await writeFile(`${out}/${process.env.PANEL_AUDIT_LABEL||'current'}.json`,JSON.stringify(results,null,2));}
assert(results.every(item=>item.passed),'Panel gesture audit found regressions');
