import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin=process.env.PROFILE_TEST_ORIGIN || 'http://127.0.0.1:3005';
const browser=await chromium.launch({channel:'chrome',headless:true});
const storageKey='@velcurriculo:profile_session_v1';
const dashboard={profile:{id:'controlled-profile',email:'controlled@example.invalid',name:'Controlled Recovery'},resumes:[],site:null,suggestedSlug:'controlled-recovery'};
try {
 for(const variant of ['page','modal']) {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  let status=503, release, defer=false, getCount=0, logoutRelease,malformed=false,offline=false;
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/profile/me') {
    getCount++;
    if(offline)return route.abort();
    if(defer)await new Promise(resolve=>{release=resolve;});
    return route.fulfill({status,contentType:'application/json',body:malformed?'invalid-json':JSON.stringify(status===200?dashboard:{message:'Serviço temporariamente indisponível.'})}).catch(()=>{});
   }
   if(url.pathname==='/api/profile/logout') {
    await new Promise(resolve=>{logoutRelease=resolve;});
    return route.fulfill({contentType:'application/json',body:'{"ok":true}'}).catch(()=>{});
   }
   if(url.pathname==='/api/profile/login')return route.fulfill({contentType:'application/json',body:JSON.stringify({token:'controlled-token',expiresAt:'2099-01-01'})});
   if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});
   return route.continue();
  });
  await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
  await page.evaluate(async({storageKey,variant})=>{
   const resources=performance.getEntriesByType('resource').map(entry=>entry.name);
   const reactModule=await import(resources.find(url=>/\/react.js\?/.test(url)));
   const React=reactModule.default??reactModule;
   const client=await import(resources.find(url=>/\/react-dom_client.js\?/.test(url)));
   const createRoot=client.createRoot??client.default.createRoot;
   const {default:Component}=await import(variant==='page'?'/components/ProfilePage.tsx':'/components/ProfileModal.tsx');
   document.getElementById('root')?.remove();
   const host=document.createElement('div');host.id='profile-test';document.body.append(host);
   const root=createRoot(host);let mount=0;
   window.setProfileOpen=open=>root.render(React.createElement(Component,{key:mount,isOpen:open,onClose(){},showToast(){},embedded:true}));
   window.mountProfile=()=>{mount++;window.setProfileOpen(true);};
   window.unmountProfile=()=>root.render(null);
   localStorage.setItem(storageKey,JSON.stringify({token:'controlled-token',expiresAt:'2099-01-01'}));
   window.mountProfile();
  },{storageKey,variant});
  await page.waitForResponse(response=>response.url().endsWith('/api/profile/me'));
  await page.waitForFunction(()=>document.body.innerText.includes('Entrar')||document.body.innerText.includes('Tentar novamente'));
  assert(await page.evaluate(key=>localStorage.getItem(key),storageKey),variant+': transient outage must preserve the session');
  await page.getByRole('button',{name:'Tentar novamente',exact:true}).waitFor();
  status=200;
  await page.getByRole('button',{name:'Tentar novamente',exact:true}).click();
  await page.getByText('Controlled Recovery',{exact:true}).first().waitFor();
  assert.equal(getCount,2,variant+': only explicit retry adds a dashboard request');
  for(const failure of ['rate-limit','server','malformed','offline']) {
   status=failure==='rate-limit'?429:failure==='server'?500:200;
   malformed=failure==='malformed';offline=failure==='offline';
   await page.evaluate(()=>window.mountProfile());
   await page.getByRole('button',{name:'Tentar novamente',exact:true}).waitFor();
   assert(await page.evaluate(key=>localStorage.getItem(key),storageKey),failure+': session survives');
   status=200;malformed=false;offline=false;
   await page.getByRole('button',{name:'Tentar novamente',exact:true}).click();
   await page.getByText('Controlled Recovery',{exact:true}).first().waitFor();
  }
  if(variant==='modal') {
   await page.evaluate(()=>window.setProfileOpen(false));
   await page.getByText('Controlled Recovery',{exact:true}).first().waitFor({state:'hidden'});
   await page.evaluate(key=>{localStorage.removeItem(key);window.setProfileOpen(true);},storageKey);
   await page.getByRole('button',{name:'Entrar',exact:true}).waitFor({timeout:3000});
   await page.evaluate(key=>{localStorage.setItem(key,JSON.stringify({token:'controlled-token'}));window.mountProfile();},storageKey);
   await page.getByText('Controlled Recovery',{exact:true}).first().waitFor();
  }
  await page.getByRole('button',{name:variant==='page'?'Sair da Conta':'Sair',exact:true}).click();
  await page.getByRole('button',{name:'Entrar',exact:true}).waitFor({timeout:3000});
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),storageKey),null,'Logout is immediate even if revocation is slow');
  logoutRelease?.();
  // A 401 invalidates only the session which made that request.
  status=401;
  await page.evaluate(key=>{localStorage.setItem(key,JSON.stringify({token:'controlled-token'}));window.mountProfile();},storageKey);
  await page.getByRole('button',{name:'Entrar',exact:true}).waitFor();
  await page.waitForFunction(key=>localStorage.getItem(key)===null,storageKey);
  // A response from an unmounted profile cannot erase a newer login in another view.
  status=401;defer=true;
  await page.evaluate(key=>{localStorage.setItem(key,JSON.stringify({token:'controlled-token'}));window.mountProfile();},storageKey);
  await page.waitForRequest(request=>request.url().endsWith('/api/profile/me'));
  await page.evaluate(key=>{window.unmountProfile();localStorage.setItem(key,JSON.stringify({token:'newer-session'}));},storageKey);
  release?.();defer=false;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(JSON.parse(await page.evaluate(key=>localStorage.getItem(key),storageKey)).token,'newer-session');
  // Invalid convenience state and blocked storage must not crash either profile UI.
  await page.evaluate(key=>{localStorage.setItem(key,'null');sessionStorage.setItem('@velcurriculo:profile_setup_context_v1','null');window.mountProfile();},storageKey);
  await page.getByRole('button',{name:'Entrar',exact:true}).waitFor();
  await page.evaluate(()=>{window.unmountProfile();Storage.prototype.getItem=()=>{throw new Error('Controlled blocked storage');};Storage.prototype.setItem=()=>{throw new Error('Controlled full storage');};window.mountProfile();});
  await page.getByRole('button',{name:'Entrar',exact:true}).waitFor();
  status=200;
  await page.locator('#profile-test input').nth(0).fill('controlled@example.invalid');
  await page.locator('#profile-test input').nth(1).fill('654321');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await page.getByText('Controlled Recovery',{exact:true}).first().waitFor();
  assert.deepEqual(errors,[],variant+': no uncaught errors');
  console.log('PASS',variant,'transient outage, explicit retry, immediate logout, invalid session, stale response and unavailable storage');
  await page.close();
 }
}finally{await browser.close();}
