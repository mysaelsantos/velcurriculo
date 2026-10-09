import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const origin=process.env.PROFILE_TEST_ORIGIN||'http://127.0.0.1:3005';
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const storageKey='@velcurriculo:profile_session_v1';
const profile={id:'controlled-profile',email:'controlled@example.invalid',name:'Controlled User',pinSet:true};
const job={id:'controlled-job',title:'Controlled opportunity',company:'Example',description:'Description',status:'published',tags:[],featured:false,createdAt:'2026-10-08',applyUrl:'https://example.invalid/apply'};
const resume={id:'controlled-resume',profileId:profile.id,product:'pdf_plus_site',resumeHash:'controlled-hash',createdAt:'2026-10-08',resumeSnapshot:{personalInfo:{name:'Controlled Resume',jobTitle:'Developer'},experiences:[],education:[],skills:[]}};
const initial={access:'account',profile,resumes:[resume],site:null,suggestedSlug:'controlled-user',jobs:[job],savedJobs:[],applications:[],notifications:[]};
try{
 for(const scenario of ['anonymous','purchase','recovery','account']){
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],calls=[];
  page.on('pageerror',error=>errors.push(error.message));
  let dashboardStatus=scenario==='recovery'?503:200,malformed=false,saveFails=false,siteFails=true,applicationFails=true,hold=false,release;
  const dashboard=structuredClone({...initial,access:scenario==='account'?'account':'purchase'});
  await page.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin!==origin)return route.abort();
   if(!url.pathname.startsWith('/api/'))return route.continue();
   calls.push({path:url.pathname,method:request.method(),body:request.postData()?request.postDataJSON():null,token:request.headers().authorization});
   const fulfill=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)}).catch(()=>{});
   if(url.pathname==='/api/portal/settings')return fulfill({settings:[{key:'hero.title',value:'Controlled portal'},{key:'theme.card_radius',value:'0'},{key:'theme.btn_radius',value:'9999'},{key:'seo.description',value:'Controlled description'},{key:'pwa_store_bg_color',value:'#123456'}]});
   if(url.pathname==='/api/portal/jobs')return fulfill({jobs:[job]});
   if(url.pathname==='/api/portal/me')return fulfill(malformed==='nested'?{...dashboard,resumes:[{}]}:malformed?{}:dashboardStatus===200?dashboard:{message:'Controlled temporary failure'},dashboardStatus);
   if(url.pathname==='/api/profile/login')return fulfill({token:'controlled-purchase',expiresAt:'2099-01-01'});
   if(url.pathname==='/api/profile/logout')return fulfill({ok:true});
   if(url.pathname==='/api/portal/saved-job'){
    if(hold)await new Promise(resolve=>{release=resolve;});
    const {saved,jobId}=request.postDataJSON();
    return fulfill(saveFails?{message:'Controlled save failure'}:{saved,jobId,item:saved?{id:'controlled-saved',jobId,profileId:profile.id,createdAt:'2026-10-08'}:null},saveFails?503:200);
   }
   if(url.pathname.endsWith('/site'))return fulfill(siteFails?{message:'Controlled site failure'}:{site:{...request.postDataJSON(),id:'controlled-site',profileId:profile.id}},siteFails?503:200);
   if(url.pathname==='/api/portal/job-application')return fulfill(applicationFails?{message:'Controlled tracking failure'}:{application:{...request.postDataJSON(),id:'controlled-application',profileId:profile.id,createdAt:'2026-10-08'}},applicationFails?503:200);
   return fulfill({message:'Unexpected controlled API'},500);
  });
  await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
  await page.evaluate(async({scenario,storageKey})=>{
   const resources=performance.getEntriesByType('resource').map(entry=>entry.name);
   const reactModule=await import(resources.find(url=>/\/react.js\?/.test(url))),React=reactModule.default??reactModule;
   const client=await import(resources.find(url=>/\/react-dom_client.js\?/.test(url)));
   const {supabaseBrowser}=await import('/services/supabaseClient.ts');
   if(supabaseBrowser){
    const controlled={access_token:'controlled-account',user:{id:'controlled-auth-user'}};
    supabaseBrowser.auth.getSession=async()=>({data:{session:scenario==='account'?controlled:null},error:null});
    supabaseBrowser.auth.signOut=async()=>({error:null});
    supabaseBrowser.auth.onAuthStateChange=callback=>{window.emitPortalAuth=(event,token)=>callback(event,{...controlled,access_token:token});return {data:{subscription:{unsubscribe(){}}}};};
   }
   localStorage.removeItem(storageKey);
   if(['purchase','recovery'].includes(scenario))localStorage.setItem(storageKey,JSON.stringify({token:'controlled-purchase'}));
   const {default:Portal}=await import('/components/portal/VelPortal.tsx');
   document.getElementById('root')?.remove();const host=document.createElement('div');document.body.append(host);
   const root=(client.createRoot??client.default.createRoot)(host);let mount=0;
   window.remountPortal=()=>root.render(React.createElement(Portal,{key:++mount}));window.remountPortal();
  },{scenario,storageKey});
  await page.getByText('Controlled portal',{exact:true}).waitFor();
  assert.equal(await page.getByText('Agendar',{exact:true}).count(),0);
  assert.equal(await page.getByText('Assinaturas',{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>document.querySelector('meta[name="description"]').content),'Controlled description');
  assert.equal(await page.locator('.vel-portal-card').first().evaluate(node=>getComputedStyle(node).borderRadius),'0px');
  assert.equal(calls.filter(call=>call.path==='/api/portal/jobs').length,0,'Public jobs load only when requested');
  if(scenario==='anonymous'){
   assert.equal(calls.filter(call=>call.path==='/api/portal/me').length,0,'Anonymous mount does not load private data');
   await page.getByRole('button',{name:'Vagas',exact:true}).click();await page.getByText(job.title,{exact:true}).waitFor();
   await page.getByRole('button',{name:'Salvar',exact:true}).click();await page.getByRole('heading',{name:'Meu Perfil'}).waitFor();
   assert.equal(calls.filter(call=>call.method!=='GET'&&/^\/api\/(portal|profile)\//.test(call.path)).length,0,'Anonymous action requires login before mutation');
   await page.getByRole('button',{name:'Usar PIN',exact:true}).click();await page.getByLabel('E-mail',{exact:true}).fill(profile.email);await page.getByLabel('PIN',{exact:true}).fill('1234');
   await page.locator('form').getByRole('button',{name:'Entrar',exact:true}).click();await page.getByRole('button',{name:'Currículos',exact:true}).click();await page.getByText('Controlled Resume',{exact:true}).waitFor();
  }else if(scenario==='recovery'){
   await page.getByText('Controlled temporary failure',{exact:true}).waitFor();
   assert(await page.evaluate(key=>localStorage.getItem(key),storageKey),'Outage preserves session');
   dashboardStatus=200;await page.getByRole('button',{name:'Tentar novamente',exact:true}).click();await page.getByText('Controlled Resume',{exact:true}).waitFor();
   for(const invalid of [true,'nested']){
    malformed=invalid;await page.evaluate(()=>window.remountPortal());await page.getByText('Não foi possível carregar seu portal. Tente novamente.',{exact:true}).waitFor();
    assert(await page.evaluate(key=>localStorage.getItem(key),storageKey),'Malformed response preserves session');
    malformed=false;await page.getByRole('button',{name:'Tentar novamente',exact:true}).click();await page.getByText('Controlled Resume',{exact:true}).waitFor();
   }
   await page.getByRole('button',{name:'Sair',exact:true}).click();
   assert.equal(await page.evaluate(key=>localStorage.getItem(key),storageKey),null);
   assert.equal(await page.getByText('Controlled Resume',{exact:true}).count(),0,'Logout clears private data immediately');
  }else if(scenario==='purchase'){
   await page.getByText('Controlled Resume',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Avisos',exact:true}).click();await page.getByRole('heading',{name:'Seus avisos',exact:true}).waitFor();
   assert.equal(calls.filter(call=>call.path.includes('notifications')).length,0,'Purchase session does not load account notices');
   await page.getByRole('button',{name:'Site',exact:true}).click();await page.getByLabel('Apresentação',{exact:true}).fill('Preserved site draft');
   await page.getByRole('button',{name:'Salvar site',exact:true}).click();await page.getByText('Controlled site failure',{exact:true}).waitFor();
   assert.equal(await page.getByLabel('Apresentação',{exact:true}).inputValue(),'Preserved site draft');
   siteFails=false;await page.getByRole('button',{name:'Salvar site',exact:true}).click();await page.getByText('Site salvo.',{exact:true}).waitFor();
   assert.equal(calls.find(call=>call.path==='/api/profile/site').token,'Bearer controlled-purchase');
  }else{
   await page.getByText('Controlled Resume',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Vagas',exact:true}).click();await page.getByText(job.title,{exact:true}).waitFor();
   saveFails=true;await page.getByRole('button',{name:'Salvar',exact:true}).click();await page.getByText('Controlled save failure',{exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Salva',exact:true}).count(),0,'Failed API cannot claim saved state');
   saveFails=false;hold=true;await page.getByRole('button',{name:'Salvar',exact:true}).click();
   await page.waitForFunction(()=>document.querySelector('.vel-portal-actions button:disabled'));
   await page.evaluate(()=>window.emitPortalAuth('TOKEN_REFRESHED','controlled-refreshed'));
   assert.equal(await page.getByText('Controlled Resume',{exact:true}).count(),0,'Refresh keeps the selected tab');
   assert(release,'Save reached API');release();hold=false;await page.getByRole('button',{name:'Salva',exact:true}).waitFor();
   await page.getByRole('button',{name:'Acompanhar',exact:true}).click();
   const dialog=page.getByRole('dialog');await dialog.getByLabel('Anotações (opcional)').fill('Preserved tracking note');
   assert.equal(await page.evaluate(()=>document.activeElement.closest('dialog')!==null),true,'Focus stays inside modal');
   await dialog.getByRole('button',{name:'Salvar no perfil',exact:true}).click();await dialog.getByText('Controlled tracking failure',{exact:true}).waitFor();
   assert.equal(await dialog.getByLabel('Anotações (opcional)').inputValue(),'Preserved tracking note');
   applicationFails=false;await dialog.getByRole('button',{name:'Salvar no perfil',exact:true}).click();await page.getByText('Registro salvo no seu perfil.',{exact:true}).waitFor();
   const submitted=calls.filter(call=>call.path==='/api/portal/job-application').at(-1);
   assert.equal(submitted.body.status,'started','Tracking is not falsely recorded as an external application');
   assert.equal(submitted.token,'Bearer controlled-refreshed','Following action uses refreshed token');
   hold=true;await page.getByRole('button',{name:'Salva',exact:true}).click();
   await page.waitForFunction(()=>document.querySelector('.vel-portal-actions button:disabled'));
   await page.getByRole('button',{name:'Sair',exact:true}).click();release();
   await page.getByRole('button',{name:'Salvar',exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Salva',exact:true}).count(),0,'Late response cannot restore a logged out profile');
  }
  assert.deepEqual(errors,[],'No uncaught browser errors');console.log('PASS portal '+scenario);await page.close();
 }
}finally{await browser.close();}
