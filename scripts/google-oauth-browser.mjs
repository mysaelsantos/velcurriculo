import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const origin=process.env.PROFILE_TEST_ORIGIN||'http://127.0.0.1:3005';
assert(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const output='artifacts/google-oauth';await mkdir(output,{recursive:true});
const user={id:'00000000-0000-4000-8000-000000000001',aud:'authenticated',role:'authenticated',email:'controlled@example.invalid',email_confirmed_at:new Date().toISOString(),app_metadata:{provider:'google',providers:['google']},user_metadata:{full_name:'Pessoa Google',avatar_url:'https://lh3.googleusercontent.com/test-photo'},created_at:new Date().toISOString()};
const token=(method='oauth',n=0)=>[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:user.id,aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600,amr:[{method}],n})).toString('base64url'),'controlled-signature'].join('.');
const dashboard={access:'account',profile:{id:'controlled-profile',email:user.email,name:user.user_metadata.full_name,avatarUrl:user.user_metadata.avatar_url,pinSet:false},resumes:[],site:null,suggestedSlug:'pessoa-google',jobs:[],savedJobs:[],applications:[],notifications:[]};
try{
 for(const entry of ['portal','profile','cancel','expired-code','legacy-email','empty-callback','admin','affiliate']){
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();
  const errors=[],authorizations=[],exchanges=[];let refreshes=0,meCalls=0;
  page.on('pageerror',error=>errors.push(error.message));
  if(entry==='legacy-email')await context.addInitScript(({user,jwt})=>{
    localStorage.setItem('sb-bfvfuffwbkgncbcwcvjc-auth-token',JSON.stringify({access_token:jwt,refresh_token:'controlled',expires_at:Math.floor(Date.now()/1000)+3600,user:{...user,app_metadata:{provider:'email',providers:['email','google']}}}));
    localStorage.setItem('@velcurriculo:profile_session_v1',JSON.stringify({token:'old-purchase'}));
  },{user,jwt:token('password')});
  await page.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   const json=(value,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
   if(url.pathname==='/auth/v1/authorize'){
    authorizations.push(url);
    assert.equal(url.searchParams.get('provider'),'google');assert.equal(url.searchParams.get('code_challenge_method'),'s256');assert(url.searchParams.get('code_challenge'));
    assert.equal(url.searchParams.get('prompt'),'select_account');assert.match(url.searchParams.get('scopes'),/email profile/);
    const callback=new URL(url.searchParams.get('redirect_to'));assert.equal(callback.origin,origin);assert.equal(callback.pathname,'/auth/callback');
    callback.searchParams.set(entry==='cancel'?'error':'code',entry==='cancel'?'access_denied':'controlled-code');
    return route.fulfill({status:302,headers:{location:callback.href},body:''});
   }
   if(url.pathname==='/auth/v1/token'){
    const body=request.postDataJSON();exchanges.push(body);
    if(url.searchParams.get('grant_type')==='pkce'){
     assert.equal(body.auth_code,'controlled-code');assert(body.code_verifier?.length>=43);
     if(entry==='expired-code')return json({error:'invalid_grant',error_description:'controlled expired code'},400);
    }else {assert.equal(url.searchParams.get('grant_type'),'refresh_token');refreshes++;}
    return json({access_token:token('oauth',refreshes),refresh_token:'controlled-refresh',expires_in:3600,token_type:'bearer',user});
   }
   if(url.pathname==='/auth/v1/user')return json(user);
   if(url.pathname==='/auth/v1/logout')return json({});
   if(url.hostname==='lh3.googleusercontent.com')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#4285f4"/></svg>'});
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/portal/settings')return json({settings:[{key:'navbar.default_tab',value:'perfil'}]});
   if(url.pathname==='/api/portal/me'){meCalls++;return json(dashboard);}
   if(url.pathname==='/api/portal/jobs')return json({jobs:[]});
   if(url.pathname==='/api/admin/dashboard')return json({message:'Conta sem permissão administrativa.'},403);
   if(url.pathname.startsWith('/api/'))return json({message:'controlled'},401);
   return route.continue();
  });
  const path=entry==='profile'?'/#/perfil':entry==='admin'?'/#/admin':entry==='affiliate'?'/#/meus-cupons':entry==='empty-callback'?'/auth/callback':'/#/portal';
  await page.goto(origin+path,{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Continuar com Google',exact:true}).waitFor();
  assert.equal(await page.locator('input[type="password"]').count(),0,'Only Google login is offered');
  if(['legacy-email','empty-callback'].includes(entry)){
   assert.equal(meCalls,0,'Legacy and empty callbacks cannot read private data');
   assert.equal(await page.evaluate(()=>localStorage.getItem('@velcurriculo:profile_session_v1')),null);
  }else{
   await page.getByRole('button',{name:'Continuar com Google',exact:true}).click();
   if(entry==='cancel'){
    await page.getByText('O login com Google foi cancelado. Tente novamente quando quiser.',{exact:true}).waitFor();assert.equal(meCalls,0);
   }else if(entry==='expired-code'){
    await page.getByText('O login com Google expirou ou foi interrompido. Tente novamente.',{exact:true}).waitFor();assert.equal(meCalls,0);
   }else if(entry==='affiliate'){
    await page.getByText('PIN de autorização do cupom',{exact:true}).waitFor();assert.equal(new URL(page.url()).hash,'#/meus-cupons');
   }else if(entry==='admin'){
    await page.getByText('Conta sem permissão administrativa.',{exact:true}).waitFor();assert.equal(new URL(page.url()).hash,'#/admin');
   }else{
    await page.waitForURL(origin+(entry==='profile'?'/#/perfil':'/#/portal'));
    if(entry==='portal'){
     await page.getByRole('heading',{name:'Pessoa Google',exact:true}).waitFor();
     assert.equal(await page.getByAltText('Foto do perfil Google').getAttribute('src'),user.user_metadata.avatar_url);
     await page.reload({waitUntil:'networkidle'});await page.getByRole('heading',{name:'Pessoa Google',exact:true}).waitFor();
     assert.equal(authorizations.length,1,'Reload restores session without another Google authorization');
     await page.evaluate(async()=>{const {supabaseBrowser}=await import('/services/supabaseClient.ts');await supabaseBrowser.auth.refreshSession();});
     assert.equal(refreshes,1);await page.getByRole('heading',{name:'Pessoa Google',exact:true}).waitFor();
     await page.screenshot({path:output+'/google-profile-mobile.png'});
     await page.getByRole('button',{name:'Sair',exact:true}).first().click();await page.getByRole('button',{name:'Continuar com Google',exact:true}).waitFor();
     assert.equal(await page.getByRole('heading',{name:'Pessoa Google',exact:true}).count(),0,'Logout removes private identity');
    }else {await page.getByRole('heading',{name:'Pessoa Google',exact:true}).waitFor();assert.equal(await page.getByAltText('Foto de perfil',{exact:true}).getAttribute('src'),user.user_metadata.avatar_url);}
    assert.equal(exchanges.length,entry==='portal'?2:1);
   }
  }
  assert.deepEqual(errors,[]);console.log('PASS Google OAuth browser '+entry+' (actual router and SDK, intercepted providers)');await context.close();
 }
}finally{await browser.close();}
