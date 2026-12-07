import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin=process.env.PROFILE_TEST_ORIGIN || 'http://127.0.0.1:3005';
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
 const page=await browser.newPage();
 let privateRequests=0;
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(/\/auth\/v1\/(authorize|token)/.test(url.pathname)||url.hostname==='accounts.google.com')privateRequests++;
  if(url.origin!==origin)return route.abort();
  if(url.pathname==='/api/portal/settings')return route.fulfill({contentType:'application/json',body:JSON.stringify({settings:[{key:'loading.enabled',value:'false'},{key:'hero.title',value:'Saved portal title'}]})});
  if(url.pathname.startsWith('/api/')){if(['/api/profile/login','/api/profile/setup-pin','/api/portal/dashboard'].includes(url.pathname))privateRequests++;return route.fulfill({contentType:'application/json',body:'{}'});}
  return route.continue();
 });
 await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
 await page.evaluate(async()=>{
  const resources=()=>performance.getEntriesByType('resource').map(entry=>entry.name);
  const react=await import(resources().find(url=>/\/react.js\?/.test(url))),React=react.default??react;
  const client=await import(resources().find(url=>/\/react-dom_client.js\?/.test(url)));
  const {useStoreSettings,useFieldAppSettings}=await import('/portal-ui/hooks/useStoreCustomization.ts');
  const {QueryClient,QueryClientProvider}=await import(resources().find(url=>/\/@tanstack_react-query.js\?/.test(url)));
  const query=new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}}});
  query.setQueryData(['store-customization'],[{key:'hero.title',value:'Saved title'}]);
  function Probe(){const store=useStoreSettings(),field=useFieldAppSettings();return React.createElement('div',null,React.createElement('output',{id:'store-probe'},store('hero.title')),React.createElement('output',{id:'field-probe'},field('hero.title')));}
  document.getElementById('root')?.remove();const host=document.createElement('div');document.body.append(host);
  (client.createRoot??client.default.createRoot)(host).render(React.createElement(QueryClientProvider,{client:query},React.createElement(Probe)));
 });
 await page.locator('#store-probe').waitFor();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 for(const [type,id] of [['store-customizer-preview','store-probe'],['field-customizer-preview','field-probe']]){
  const result=await page.evaluate(async({type,id})=>{
   const send=async(origin,source,draft)=>{window.dispatchEvent(new MessageEvent('message',{origin,source,data:{type,draft}}));await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return document.getElementById(id).textContent;};
   const external=await send('https://controlled.invalid',window,{'hero.title':'Forged external'});
   const nullSource=await send(location.origin,null,{'hero.title':'Forged sender'});
   const malformed=await send(location.origin,window,{'hero.title':['Forged shape']});
   const good=await send(location.origin,window,{'hero.title':'Live title'});
   const cleared=await send(location.origin,window,{});
   return {external,nullSource,malformed,good,cleared};
  },{type,id});
  assert.deepEqual(result,{external:'Saved title',nullSource:'Saved title',malformed:'Saved title',good:'Live title',cleared:'Saved title'},type+': only the expected sender can supply a valid live draft');
 }
 // Exercise the dedicated inline hook in the actual PublicSite, framed as in the customizer.
 await page.evaluate(origin=>{
  const iframe=document.createElement('iframe');iframe.id='portal-preview-test';iframe.src=origin+'/#/portal';document.body.append(iframe);
 },origin);
 const portal=page.frameLocator('#portal-preview-test');
 await portal.getByText('Saved portal title',{exact:true}).waitFor();
 await page.locator('#portal-preview-test').evaluate(iframe=>iframe.contentWindow.postMessage({type:'store-customizer-preview',draft:{'sections.order':'["hero_2","hero"]','hero_2.title':'Duplicated banner','sections.hero_visible':'false','sections.footer_visible':'false','theme.btn_radius':'0','pwa_store_bg_color':'#abcdef'}},location.origin));
 await portal.getByText('Duplicated banner',{exact:true}).waitFor();
 await portal.getByText('Saved portal title',{exact:true}).waitFor({state:'hidden'});
 assert.equal(await portal.locator('footer').count(),0,'Section visibility is applied');
 assert.equal(await portal.locator('.vel-portal-button').evaluate(node=>getComputedStyle(node).borderRadius),'0px');
 assert.equal(await page.locator('#portal-preview-test').evaluate(async iframe=>JSON.parse(await(await iframe.contentWindow.fetch(iframe.contentDocument.querySelector('link[rel="manifest"]').href)).text()).background_color),'#abcdef','PWA background responds to live preview');
 await page.locator('#portal-preview-test').evaluate(iframe=>iframe.contentWindow.postMessage({type:'store-customizer-preview',draft:{}},location.origin));
 await portal.getByText('Saved portal title',{exact:true}).waitFor();
 await page.locator('#portal-preview-test').evaluate(async iframe=>{
  const frame=iframe.contentWindow;
  for(const [origin,source,draft] of [['https://controlled.invalid',window,{'hero.title':'Forged portal'}],[location.origin,frame,{'hero.title':'Forged sender'}],[location.origin,window,{'hero.title':{invalid:true}}]]) {
   frame.dispatchEvent(new frame.MessageEvent('message',{origin,source,data:{type:'store-customizer-preview',draft}}));
  }
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 });
 await portal.getByText('Saved portal title',{exact:true}).waitFor();
 await page.locator('#portal-preview-test').evaluate(iframe=>iframe.contentWindow.postMessage({type:'store-customizer-preview',draft:{'hero.title':'Live portal title'}},location.origin));
 await portal.getByText('Live portal title',{exact:true}).waitFor();
 await page.locator('#portal-preview-test').evaluate(iframe=>iframe.contentWindow.postMessage({type:'store-customizer-preview',draft:{}},location.origin));
 await portal.getByText('Saved portal title',{exact:true}).waitFor();
 for(const alias of ['#/site','#site']) {
  await page.locator('#portal-preview-test').evaluate(async(iframe,src)=>{
   iframe.src=src;
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  },origin+'/'+alias);
  await portal.getByText('Saved portal title',{exact:true}).waitFor();
 }
 await portal.getByRole('button',{name:'Entrar',exact:true}).first().click();
 // Desde o login com Google, a prévia mostra o botão do Google desabilitado e a sessão fica desligada.
 const google=portal.getByRole('button',{name:'Continuar com Google',exact:true});
 await google.waitFor();
 assert.equal(await google.isDisabled(),true,'Preview sign-in is disabled');
 // O React ignora cliques em botão com a prop disabled; o contorno real chama o handler direto.
 await google.evaluate(button=>{const key=Object.keys(button).find(name=>name.startsWith('__reactProps$'));button[key].onClick();});
 await page.waitForTimeout(500);
 assert.equal(privateRequests,0,'A preview cannot start private authentication even if its disabled button is bypassed');
 console.log('PASS preview hooks and actual PublicSite iframe reject invalid senders/drafts; live updates, reset and private-submit guard work');
}finally{await browser.close();}
