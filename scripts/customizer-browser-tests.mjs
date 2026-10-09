import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin=process.env.PROFILE_TEST_ORIGIN || 'http://127.0.0.1:3005';
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
 for(const scenario of ['skipped','malformed','server','concurrent','load-error']) {
  if(process.argv[2] && process.argv[2]!==scenario)continue;
  const page=await browser.newPage({viewport:{width:1400,height:1000}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  let rows=[{key:'hero.title',value:'Initial banner'}], release, postStarted, postCount=0, getCount=0;
  let loadFails=scenario==='load-error';
  await page.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin!==origin)return route.abort();
   if(request.isNavigationRequest() && request.frame()!==page.mainFrame())return route.fulfill({contentType:'text/html',body:'<html><body>Controlled preview</body></html>'});
   if(url.pathname==='/api/portal/settings'){
    getCount++;
    return route.fulfill({status:loadFails?503:200,contentType:'application/json',body:JSON.stringify(loadFails?{message:'Temporariamente indisponível.'}:{settings:rows})});
   }
   if(url.pathname==='/api/admin/portal-settings'){
    postCount++;
    const sent=request.postDataJSON().settings;
    if(scenario==='concurrent')await new Promise(resolve=>{release=resolve;postStarted?.();});
    if(scenario==='concurrent')rows=sent;
    return route.fulfill({status:scenario==='server'?503:200,contentType:'application/json',body:JSON.stringify(scenario==='malformed'?{}:scenario==='server'?{message:'Não foi possível salvar agora.'}:{settings:rows,skipped:scenario==='skipped'})});
   }
   if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});
   return route.continue();
  });
  await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
  await page.evaluate(async()=>{
   const resources=()=>performance.getEntriesByType('resource').map(entry=>entry.name);
   const reactModule=await import(resources().find(url=>/\/react.js\?/.test(url))),React=reactModule.default??reactModule;
   const client=await import(resources().find(url=>/\/react-dom_client.js\?/.test(url)));
   const createRoot=client.createRoot??client.default.createRoot;
   const {StoreCustomizer}=await import('/portal-ui/pages/StoreCustomizer.tsx');
   const {ToastProvider}=await import('/portal-ui/components/Toast.tsx');
   const {MemoryRouter}=await import(resources().find(url=>/\/react-router-dom.js\?/.test(url)));
   const {QueryClient,QueryClientProvider}=await import(resources().find(url=>/\/@tanstack_react-query.js\?/.test(url)));
   const query=new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false},mutations:{retry:false}}});
   document.getElementById('root')?.remove();
   const host=document.createElement('div');document.body.append(host);
   createRoot(host).render(React.createElement(MemoryRouter,null,React.createElement(QueryClientProvider,{client:query},React.createElement(ToastProvider,null,React.createElement(StoreCustomizer)))));
  });
  if(scenario==='load-error'){
   await page.getByRole('button',{name:'Tentar novamente',exact:true}).waitFor({timeout:4000});
   assert.equal(postCount,0);
   loadFails=false;
   await page.getByRole('button',{name:'Tentar novamente',exact:true}).click();
   await page.getByRole('button',{name:'Banner Principal',exact:true}).click();
   await page.locator('input[value="Initial banner"]').waitFor();
   assert.equal(getCount,2,'Recovery only makes an explicit retry');
  }else{
   await page.getByRole('button',{name:'Banner Principal',exact:true}).click();
   assert.match(await page.locator('iframe').getAttribute('src'),/#\/portal$/,'Customizer must preview the actual portal route');
   // The existing title identifies the actual controlled input without production test hooks.
   const loadedRequests=getCount;
   await page.locator('input[value="Initial banner"]').fill('First edit');
   assert.equal(postCount,0,'Typing does not save automatically');
   assert.equal(getCount,loadedRequests,'Typing does not add a settings read');
   const save=page.getByRole('button',{name:'Salvar',exact:true});
   await save.click();
   if(scenario==='concurrent'){
    await page.waitForFunction(()=>document.body.innerText.includes('Salvando...'));
    await page.locator('input[value="First edit"]').fill('Second edit');
    assert(release,'Save request reached the controlled API');release();
    await page.getByText(/configuração\(ões\) salva\(s\)/).waitFor();
    assert(await save.isEnabled(),'Editing during save must remain pending');
    await page.getByText('Não salvo',{exact:true}).waitFor();
    const secondRequest=new Promise(resolve=>{postStarted=resolve;});
    await save.click();
    await secondRequest;
    release();
    await page.waitForFunction(()=>document.querySelector('input[value="Second edit"]') && !document.body.innerText.includes('Salvando...'));
    assert(await save.isDisabled(),'The second edit becomes clean only after its own save');
   }else{
    await page.waitForFunction(()=>!document.body.innerText.includes('Salvando...'));
    assert(await save.isEnabled(),'Skipped persistence must preserve the unsaved draft');
    assert.equal(await page.getByText(/configuração\(ões\) salva\(s\)/).count(),0,'Skipped save must never show success');
   }
  }
  assert.deepEqual(errors,[],'No uncaught browser errors');
  console.log('PASS customizer '+scenario);await page.close();
 }
}finally{await browser.close();}
