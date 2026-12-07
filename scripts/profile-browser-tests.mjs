import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
// Perfil embutido (página e modal) sobre a sessão Google do Supabase, que substituiu o login por
// e-mail/código e o token em localStorage em 2026. O Supabase é controlado no navegador, como em
// portal-browser-tests.mjs; /api/portal/me é respondido pela rota interceptada.
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href : 'playwright');
const origin=process.env.PROFILE_TEST_ORIGIN || 'http://127.0.0.1:3005';
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname));
const browser=await chromium.launch({channel:'chrome',headless:true});
const token=[Buffer.from('{}').toString('base64url'),Buffer.from(JSON.stringify({amr:[{method:'oauth'}]})).toString('base64url'),'controlled'].join('.');
const profile={id:'controlled-profile',email:'controlled@example.invalid',name:'Controlled Recovery'};
const dashboard={access:'account',profile,resumes:[],site:null,suggestedSlug:'controlled-recovery',jobs:[],savedJobs:[],applications:[],notifications:[]};
const signIn='Continuar com Google';
try {
 for(const variant of ['page','modal']) {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  let status=503,release,defer=false,getCount=0,malformed=false,offline=false;
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/portal/me') {
    getCount++;
    if(offline)return route.abort();
    if(defer)await new Promise(resolve=>{release=resolve;});
    return route.fulfill({status,contentType:'application/json',body:malformed?'invalid-json':JSON.stringify(status===200?dashboard:{message:'Serviço temporariamente indisponível.'})}).catch(()=>{});
   }
   if(url.pathname.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:'{}'});
   return route.continue();
  });
  await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
  await page.evaluate(async({variant,token})=>{
   const resources=performance.getEntriesByType('resource').map(entry=>entry.name);
   const reactModule=await import(resources.find(url=>/\/react.js\?/.test(url)));
   const React=reactModule.default??reactModule;
   const client=await import(resources.find(url=>/\/react-dom_client.js\?/.test(url)));
   const createRoot=client.createRoot??client.default.createRoot;
   const {supabaseBrowser}=await import(resources.filter(url=>/\/services\/supabaseClient\.ts(?:\?|$)/.test(url)).at(-1)||'/services/supabaseClient.ts');
   if(!supabaseBrowser)throw new Error('Supabase client unavailable in the test server');
   window.authSession={access_token:token,user:{id:'controlled-auth-user',app_metadata:{provider:'google'}}};
   window.signOutCalls=0;
   supabaseBrowser.auth.getSession=async()=>({data:{session:window.authSession},error:null});
   // A revogação lenta não pode segurar a saída da interface.
   supabaseBrowser.auth.signOut=()=>{window.signOutCalls++;window.authSession=null;return new Promise(()=>{});};
   supabaseBrowser.auth.onAuthStateChange=()=>({data:{subscription:{unsubscribe(){}}}});
   const {default:Component}=await import(variant==='page'?'/components/ProfilePage.tsx':'/components/ProfileModal.tsx');
   document.getElementById('root')?.remove();
   const host=document.createElement('div');host.id='profile-test';document.body.append(host);
   const root=createRoot(host);let mount=0;
   window.setProfileOpen=open=>root.render(React.createElement(Component,{key:mount,isOpen:open,onClose(){},showToast(){},embedded:true}));
   window.mountProfile=()=>{mount++;window.setProfileOpen(true);};
   window.unmountProfile=()=>root.render(null);
   window.signInAgain=()=>{window.authSession={access_token:token,user:{id:'controlled-auth-user',app_metadata:{provider:'google'}}};window.mountProfile();};
   window.mountProfile();
  },{variant,token});
  const signOuts=()=>page.evaluate(()=>window.signOutCalls);
  // Uma falha temporária mantém a sessão e só a tentativa explícita busca de novo.
  await page.getByRole('button',{name:'Tentar novamente',exact:true}).waitFor();
  assert.equal(getCount,1);assert.equal(await signOuts(),0,variant+': transient outage must preserve the session');
  status=200;
  await page.getByRole('button',{name:'Tentar novamente',exact:true}).click();
  await page.getByText('Controlled Recovery',{exact:true}).first().waitFor();
  assert.equal(getCount,2,variant+': only explicit retry adds a dashboard request');
  for(const failure of ['rate-limit','server','malformed','offline']) {
   status=failure==='rate-limit'?429:failure==='server'?500:200;
   malformed=failure==='malformed';offline=failure==='offline';
   await page.evaluate(()=>window.mountProfile());
   await page.getByRole('button',{name:'Tentar novamente',exact:true}).waitFor();
   assert.equal(await signOuts(),0,failure+': session survives');
   status=200;malformed=false;offline=false;
   await page.getByRole('button',{name:'Tentar novamente',exact:true}).click();
   await page.getByText('Controlled Recovery',{exact:true}).first().waitFor();
  }
  if(variant==='modal') {
   await page.evaluate(()=>window.setProfileOpen(false));
   await page.getByText('Controlled Recovery',{exact:true}).first().waitFor({state:'hidden'});
   await page.evaluate(()=>window.setProfileOpen(true));
   await page.getByText('Controlled Recovery',{exact:true}).first().waitFor();
  }
  // Sair é imediato mesmo com a revogação no Supabase pendente.
  await page.getByRole('button',{name:variant==='page'?'Sair da Conta':'Sair',exact:true}).click();
  await page.getByRole('button',{name:signIn,exact:true}).waitFor({timeout:3000});
  assert.equal(await signOuts(),1,'Logout signs out of Supabase');
  // Um 401 encerra a sessão que fez o pedido.
  status=401;
  await page.evaluate(()=>window.signInAgain());
  await page.getByRole('button',{name:signIn,exact:true}).waitFor();
  await page.waitForFunction(()=>window.signOutCalls===2);
  // A resposta de um perfil desmontado não pode encerrar a sessão de outra tela.
  status=401;defer=true;
  await page.evaluate(()=>window.signInAgain());
  await page.waitForRequest(request=>request.url().endsWith('/api/portal/me'));
  await page.evaluate(()=>window.unmountProfile());
  release?.();defer=false;
  await page.waitForTimeout(300);
  assert.equal(await signOuts(),2,'A stale 401 from an unmounted profile is ignored');
  // Armazenamento bloqueado não derruba a interface.
  status=200;
  await page.evaluate(()=>{Storage.prototype.getItem=()=>{throw new Error('Controlled blocked storage');};Storage.prototype.setItem=()=>{throw new Error('Controlled full storage');};window.signInAgain();});
  await page.getByText('Controlled Recovery',{exact:true}).first().waitFor();
  assert.deepEqual(errors,[],variant+': no uncaught errors');
  console.log('PASS',variant,'transient outage, explicit retry, immediate logout, invalid session, stale response and unavailable storage');
  await page.close();
 }
}finally{await browser.close();}
