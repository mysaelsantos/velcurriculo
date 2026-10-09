import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const origin=process.env.PROFILE_TEST_ORIGIN||'http://127.0.0.1:3005';
assert(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const user={id:'00000000-0000-4000-8000-000000000001',aud:'authenticated',role:'authenticated',email:'controlled@example.invalid',email_confirmed_at:new Date().toISOString(),app_metadata:{provider:'email'},user_metadata:{},created_at:new Date().toISOString()};
const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:user.id,aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'controlled-signature'].join('.');
try{
 for(const type of ['recovery','recovery-with-purchase','signup','no-session','empty-callback']){
  const context=await browser.newContext(),page=await context.newPage();const errors=[];
  if(type==='recovery-with-purchase')await context.addInitScript(()=>localStorage.setItem('@velcurriculo:profile_session_v1',JSON.stringify({token:'controlled-purchase'})));
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/auth/v1/user')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(user)});
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/portal/settings')return route.fulfill({contentType:'application/json',body:JSON.stringify({settings:[]})});
   if(url.pathname==='/api/portal/me')return route.fulfill({contentType:'application/json',body:JSON.stringify({access:'account',profile:{id:'controlled',email:user.email,name:'Controlled'},resumes:[],site:null,suggestedSlug:'controlled',jobs:[],savedJobs:[],applications:[],notifications:[]})});
   if(url.pathname.startsWith('/api/'))return route.fulfill({status:401,contentType:'application/json',body:'{"message":"controlled"}'});
   return route.continue();
  });
  const hash=type==='empty-callback'?'':type==='no-session'?'#type=recovery':`#access_token=${jwt}&refresh_token=controlled-refresh&expires_in=3600&token_type=bearer&type=${type.startsWith('recovery')?'recovery':type}`;
  await page.goto(origin+'/auth/callback'+hash,{waitUntil:'networkidle'});
  if(type.startsWith('recovery'))await page.getByRole('heading',{name:'Definir nova senha'}).waitFor();
  else {
   await page.locator('.vel-portal').waitFor();
   assert.equal(await page.getByRole('heading',{name:'Definir nova senha'}).count(),0);
  }
  assert.equal(new URL(page.url()).pathname,'/auth/callback');
  if(type==='recovery-with-purchase')assert.equal(await page.evaluate(()=>localStorage.getItem('@velcurriculo:profile_session_v1')),null);
  if(type!=='no-session')assert(!new URL(page.url()).hash.includes('access_token'));
  assert.deepEqual(errors,[]);
  console.log('PASS Auth callback '+type+' through actual router and SDK with controlled network');
  await context.close();
 }
}finally{await browser.close();}
