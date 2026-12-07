import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { emptyResume,FORM_STEPS } from '../features/vel/velModel.ts';
const origin=process.env.PROFILE_TEST_ORIGIN||'http://127.0.0.1:3005';
assert(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href:'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const account=n=>({id:`00000000-0000-4000-8000-00000000000${n}`,email:`account-${n}@example.invalid`,aud:'authenticated',role:'authenticated',app_metadata:{provider:'google',providers:['google']},user_metadata:{full_name:`Conta ${n}`}});
const token=n=>['e30',Buffer.from(JSON.stringify({sub:account(n).id,exp:Math.floor(Date.now()/1000)+3600,amr:[{method:'oauth'}]})).toString('base64url'),'fixture'].join('.');
const owner=request=>JSON.parse(Buffer.from((request.headers().authorization||'').replace('Bearer ','').split('.')[1]||'e30','base64url').toString()).sub;
const make=(n,name)=>{
 const r=emptyResume();Object.assign(r.personalInfo,{name,jobTitle:'Atendente',email:account(n).email,phone:'37999991234'});
 r.experiences=[{id:'1',company:'Loja Central',jobTitle:'Atendente',location:'',startDate:'2020',endDate:'Atual',description:''}];
 const time=new Date(Date.now()-10000).toISOString();
 return {id:`cloud-${n}`,paymentId:`paid-${n}`,resume:r,paidResume:structuredClone(r),createdAt:time,updatedAt:time,flow:{phase:2,view:'chat',step:'summary',done:FORM_STEPS,bin:'yes',open:false,list:false,edit:false,dir:1,expIdx:0,eduIdx:0,rateShown:true,period:{start:{m:0,y:2020},end:{m:0,y:2024},current:false},msgs:[{role:'user',text:`Conversa privada da conta ${n}.`}]}};
};
const remote=new Map([[account(1).id,make(1,'Ana Silva')],[account(2).id,make(2,'Bruno Costa')]]);
let holdNext=false,started,release;
let gate,requestStarted;
const writes=[],errors=[];
async function setup(){
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  const json=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  if(url.pathname==='/auth/v1/user')return json(account(owner(request)===account(2).id?2:1));
  if(url.pathname==='/auth/v1/logout')return json({});
  if(url.origin!==origin||/\.(onnx|wasm)$/.test(url.pathname))return route.abort();
  if(url.pathname==='/api/profile'&&url.searchParams.get('route')==='resume-conversations'){
   const id=owner(request),thread=remote.get(id);assert(thread,'Only a verified fixture account can read its own history');
   if(request.method()==='PUT'||request.method()==='DELETE'){
    const body=request.postDataJSON();assert.equal(body.paymentId,thread.paymentId,'A request cannot write another account’s purchase');
    const deletedAt=thread.deletedAt||(request.method()==='DELETE'?new Date().toISOString():undefined);
    writes.push({owner:id,body,method:request.method()});remote.set(id,{...body,paidResume:thread.paidResume,createdAt:thread.createdAt,updatedAt:new Date().toISOString(),...(deletedAt?{deletedAt}:{})});
    return json({saved:true,...(deletedAt?{deletedAt}:{})});
   }
   const result=structuredClone(thread);
   if(holdNext){holdNext=false;started();await gate;return json({conversations:[result]}).catch(()=>{});}
   return json({conversations:[result]});
  }
  if(url.pathname.startsWith('/api/'))return json({});
  return route.continue();
 });
 await page.addInitScript(({user,jwt})=>{
  sessionStorage.setItem('vel:intent:ai-enabled','0');
  if(!localStorage.getItem('cloud-fixture')){localStorage.setItem('cloud-fixture','1');localStorage.setItem('sb-bfvfuffwbkgncbcwcvjc-auth-token',JSON.stringify({access_token:jwt,refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,user}));}
 },{user:account(1),jwt:token(1)});
 await page.goto(origin+'/?ui=vel',{waitUntil:'networkidle'});
 if(await page.getByRole('button',{name:'Começar',exact:true}).isVisible())await page.getByRole('button',{name:'Começar',exact:true}).click();
 return page;
}
async function open(page,name){await page.getByRole('button',{name:'Menu',exact:true}).click();await page.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name}).click();}
try{
 const first=await setup();
 await open(first,/Atendente · Ana Silva/);
 await first.locator('.vel-view-layer[data-active="true"]').getByText('Conversa privada da conta 1.',{exact:true}).waitFor();
 await first.getByRole('button',{name:'Etapas',exact:true}).click();
 await first.locator('.vel-step-scroll').getByRole('button',{name:/\bNome\b/}).click();
 await first.getByPlaceholder('Ex.: maria da silva',{exact:true}).fill('Ana Souza');
 await first.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1'))?.resume.personalInfo.name==='Ana Souza');
 const deadline=Date.now()+10000;
 while(!writes.some(w=>w.body.resume.personalInfo.name==='Ana Souza')){assert(Date.now()<deadline,'Edited conversations must sync to the account');await new Promise(resolve=>setTimeout(resolve,50));}
 const saved=writes.find(w=>w.body.resume.personalInfo.name==='Ana Souza');
 assert(saved.body.flow.msgs.some(m=>m.text==='Conversa privada da conta 1.'));
 assert.equal(saved.body.paidResume,undefined,'The client cannot submit a replacement for its purchased identity anchor');
 assert.equal(remote.get(account(1).id).paidResume.personalInfo.name,'Ana Silva','The remote paid anchor remains immutable');
 const second=await setup();
 await open(second,/Atendente · Ana Souza/);
 await second.locator('.vel-view-layer[data-active="true"]').getByText('Conversa privada da conta 1.',{exact:true}).waitFor();
 await second.close();
 console.log('PASS cloud conversations: restore purchase and messages, edit, sync, and restore on a second isolated device');
 await first.getByRole('button',{name:'Menu',exact:true}).click();
 await first.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name:'Opções do currículo de Ana Souza',exact:true}).click();
 await first.getByRole('menuitem',{name:'Excluir',exact:true}).click();
 await first.getByRole('alertdialog').getByRole('button',{name:'Excluir currículo',exact:true}).click();
 const deletionDeadline=Date.now()+10000;
 while(!writes.some(w=>w.method==='DELETE')){assert(Date.now()<deletionDeadline,'Deleted conversations must sync to the account');await new Promise(resolve=>setTimeout(resolve,50));}
 const afterDeletion=await setup();
 await afterDeletion.getByRole('button',{name:'Menu',exact:true}).click();
 assert.equal(await afterDeletion.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name:/Atendente · Ana/}).count(),0,'Another isolated device does not restore a deleted chat');
 assert.equal(remote.get(account(1).id).paidResume.personalInfo.name,'Ana Silva','Deleting a chat retains the purchased original');
 await afterDeletion.close();
 console.log('PASS cloud deletion: verified DELETE, retained purchase and no reappearance on a different device');
 gate=new Promise(resolve=>{release=resolve;});requestStarted=new Promise(resolve=>{started=resolve;});holdNext=true;
 await first.reload({waitUntil:'domcontentloaded'});await requestStarted;
 await first.evaluate(async()=>{const {supabaseBrowser}=await import('/services/supabaseClient.ts');await supabaseBrowser.auth.signOut({scope:'local'});});
 release();
 if(await first.getByRole('button',{name:'Começar',exact:true}).isVisible())await first.getByRole('button',{name:'Começar',exact:true}).click();
 await first.getByRole('button',{name:'Menu',exact:true}).click();
 const menu=first.getByRole('navigation',{name:'Menu',exact:true});
 await menu.getByRole('button',{name:'Entrar com Google',exact:true}).waitFor();
 assert.equal(await menu.getByRole('button',{name:/Atendente · Ana/}).count(),0,'Logout hides account history even if a prior fetch completes late');
 await first.evaluate(async({jwt})=>{const {supabaseBrowser}=await import('/services/supabaseClient.ts');const result=await supabaseBrowser.auth.setSession({access_token:jwt,refresh_token:'fixture'});if(result.error)throw result.error;},{jwt:token(2)});
 await menu.getByRole('button',{name:/Atendente · Bruno Costa/}).waitFor();
 assert.equal(await menu.getByRole('button',{name:/Atendente · Ana/}).count(),0,'Switching accounts cannot reveal the previous account’s cached chats');
 await menu.getByRole('button',{name:/Atendente · Bruno Costa/}).click();
 await first.locator('.vel-view-layer[data-active="true"]').getByText('Conversa privada da conta 2.',{exact:true}).waitFor();
 assert.deepEqual(errors,[]);await first.close();
 console.log('PASS account isolation: logout, aborted late response, a different Google account and correct restored messages');
}finally{await browser.close();}
