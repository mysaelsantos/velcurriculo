import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const origin=process.env.SWIPE_TEST_ORIGIN||'http://127.0.0.1:3020';
const browser=await chromium.launch({channel:'chrome',headless:true});
try{for(const width of [320,390]){
 const page=await browser.newPage({viewport:{width,height:width===320?568:844},hasTouch:true,isMobile:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==new URL(origin).origin)return r.abort();if(u.pathname.startsWith('/api/'))return r.fulfill({contentType:'application/json',body:'{}'});if(u.pathname.startsWith('/models/'))return r.abort();return r.continue();});
 await page.addInitScript(()=>{
  const connection=new EventTarget();Object.assign(connection,{saveData:true});Object.defineProperty(navigator,'connection',{configurable:true,value:connection});
  const resume={personalInfo:{name:'Pessoa de Teste',jobTitle:'Analista',email:'',phone:'',address:'',age:'23',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'Profissional com experiência em atendimento e organização.',experiences:Array.from({length:6},(_,i)=>({id:'e'+i,jobTitle:'Assistente administrativo',company:'Empresa '+i,location:'São Paulo',startDate:'2020',endDate:'2024',description:'Atendimento ao público e organização de processos. '.repeat(25)})),education:[],courses:[],languages:[],skills:[],style:{template:'template-modern',color:'#002e9e',showQRCode:false,showLinkedinQr:false}};
  const msgs=Array.from({length:20},(_,i)=>({id:'m'+i,role:i%2?'user':'asst',text:'Mensagem de teste para verificar a rolagem da conversa e preservar sua posição. '.repeat(2)}));
  localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume,flow:{phase:2,view:'cv',step:'contact',open:false,list:false,edit:false,dir:1,done:['name','role','bin'],msgs,bin:'yes',period:{start:{m:1,y:2020},end:{m:1,y:2024},current:false},expIdx:0,eduIdx:0,rateShown:false}}));
 });
 await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});const start=page.getByRole('button',{name:'Começar',exact:true});await page.getByRole('button',{name:/^(Começar|Continuar editando)$/}).first().waitFor();if(await start.isVisible())await start.click();await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
 await page.locator('.vel-panel-handle').click();await page.locator('.vel-composer-glass[data-collapsed="true"]').waitFor();await page.waitForTimeout(450);
 const frame=page.locator('.vel-page-frame'),chat=page.locator('.vel-view-layer').first();
 await page.waitForFunction(()=>Number(document.querySelector('.vel-page-frame')?.dataset.pageCount)>1);await frame.locator('canvas').first().waitFor();
 const touch=await page.context().newCDPSession(page);
 const view=async expected=>{await page.waitForFunction(v=>document.querySelector('.vel-preview-viewport')?.dataset.active===String(v==='cv'),expected,{timeout:7000});};
 const currentPage=()=>frame.getAttribute('data-page');
 const swipe=async({x=width*.7,y,dx=-width*.45,dy=0,cancel=false,multi=false,fast=false})=>{
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
  if(multi){await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1},{x:x-30,y:y+30,id:2}]});await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});return;}
  for(let i=1;i<=4;i++){await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/4,y:y+dy*i/4,id:1}]});if(!fast)await page.waitForTimeout(20);}
  await touch.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});await page.waitForTimeout(300);
 };
 const onPaper=async(extra={})=>{const b=await frame.boundingBox();return swipe({x:width*.7,y:b.y+b.height*.55,...extra});};
 await onPaper({fast:true});assert.equal(await currentPage(),'2');await view('cv');
 await onPaper({x:width*.3,dx:width*.45});assert.equal(await currentPage(),'1');await view('cv');
 await onPaper({cancel:true});assert.equal(await currentPage(),'1');await view('cv');
 await onPaper({multi:true});assert.equal(await currentPage(),'1');await view('cv');
 await onPaper({dx:-25,dy:90});assert.equal(await currentPage(),'1');await view('cv');
 const total=Number(await frame.getAttribute('data-page-count'));await page.getByRole('button',{name:'Página '+total,exact:true}).click();
 await onPaper();await view('chat');assert.equal(await currentPage(),String(total));
 await page.waitForTimeout(450);await chat.evaluate(e=>{e.scrollTop=e.scrollHeight;});const before=await chat.evaluate(e=>e.scrollTop);await swipe({x:width*.5,y:300,dx:15,dy:130});await view('chat');const after=await chat.evaluate(e=>({top:e.scrollTop,height:e.scrollHeight,client:e.clientHeight}));assert(after.top<before,`Vertical chat scroll preserved ${JSON.stringify({before,after})}`);
 await swipe({x:width*.25,y:300,dx:width*.45,cancel:true});await view('chat');
 await swipe({x:width*.25,y:300,dx:width*.45,multi:true});await view('chat');
 await swipe({x:width*.25,y:300,dx:width*.45,fast:true});await view('cv');assert.equal(await currentPage(),String(total));
 // Background changes views even while the preview has other pages available.
 await page.getByRole('button',{name:'Página 1',exact:true}).click();
 assert.equal(await page.evaluate(({x,y})=>Boolean(document.elementFromPoint(x,y)?.closest('.vel-page-frame,button')),{x:width*.5,y:30}),false);
 await swipe({x:width*.5,y:30,dx:-width*.3});await view('chat');assert.equal(await currentPage(),'1');
 // Inputs and cards never become tab gestures; focusing keeps background gestures off.
 const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});await input.focus();await swipe({x:width*.25,y:300,dx:width*.45});await view('chat');await input.evaluate(e=>e.blur());
 await page.getByRole('button',{name:'Currículo',exact:true}).click();await view('cv');
 await page.getByRole('button',{name:'Baixar currículo',exact:true}).click();const panel=page.locator('.vel-composer-glass');await page.getByText('Seu currículo está pronto',{exact:true}).waitFor();const pb=await panel.boundingBox();await swipe({x:width*.7,y:pb.y+70});await view('cv');
 // Desktop touch must retain page navigation and never activate screen navigation.
 await page.setViewportSize({width:1440,height:900});await page.waitForTimeout(400);await page.getByRole('button',{name:/^Conversa/}).click();await view('chat');await swipe({x:300,y:350,dx:220});await view('chat');
 await page.locator('.vel-panel-handle').click();await page.setViewportSize({width:844,height:390});await page.waitForTimeout(450);assert.equal(await page.locator('[data-view-swipe-enabled]').getAttribute('data-view-swipe-enabled'),'true','Phone landscape remains available');await swipe({x:140,y:160,dx:220});await view('cv');
 assert.deepEqual(errors,[]);await page.close();console.log(`PASS ${width}px: page priority, last-page delegation, background, fast/vertical/cancel/pinch, input/card guards, page persistence, landscape and desktop`);
}
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==new URL(origin).origin)return r.abort();if(u.pathname.startsWith('/api/'))return r.fulfill({contentType:'application/json',body:'{}'});if(u.pathname.startsWith('/models/'))return r.abort();return r.continue();});
 await page.addInitScript(()=>{
  const connection=new EventTarget();Object.assign(connection,{saveData:true});Object.defineProperty(navigator,'connection',{configurable:true,value:connection});
  localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume:{personalInfo:{name:'Ana Teste',jobTitle:'Analista',email:'',phone:'',address:'',age:'23',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-classic',color:'#0078e8',showQRCode:false}},flow:{phase:2,view:'cv',step:'contact',open:false,list:false,edit:false,dir:1,done:['name','role','bin','age'],msgs:[],bin:'no',period:{start:{m:1,y:2022},end:{m:1,y:2023},current:true},expIdx:0,eduIdx:0,rateShown:false}}));
 });
 await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});const start=page.getByRole('button',{name:'Começar',exact:true});await page.getByRole('button',{name:/^(Começar|Continuar editando)$/}).first().waitFor();if(await start.isVisible())await start.click();await page.getByRole('button',{name:'Continuar editando',exact:true}).click();await page.locator('.vel-panel-handle').click();await page.waitForTimeout(450);
 const frame=page.locator('.vel-page-frame');await frame.locator('canvas').first().waitFor();assert.equal(await frame.getAttribute('data-page-count'),'1');const touch=await page.context().newCDPSession(page);
 const move=async(x,y,dx)=>{await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let i=1;i<=4;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/4,y}]});await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(350);};
 const b=await frame.boundingBox();await move(270,b.y+b.height/2,-150);await page.locator('.vel-preview-viewport[data-active="false"]').waitFor({state:'attached'});
 await move(250,300,-140);await page.waitForFunction(()=>document.querySelector('[data-active-view]')?.dataset.activeView==='jobs');
 await move(250,300,-140);assert.equal(await page.locator('[data-active-view]').getAttribute('data-active-view'),'jobs','No screen after Jobs');
 await move(5,300,160);assert.equal(await page.locator('.vel-preview-viewport').getAttribute('data-active'),'false','System edge preserved');
 await move(80,300,180);await page.waitForFunction(()=>document.querySelector('[data-active-view]')?.dataset.activeView==='chat');
 await move(80,300,180);await page.locator('.vel-preview-viewport[data-active="true"]').waitFor();
 await page.getByRole('button',{name:'Menu',exact:true}).click();await move(100,180,170);assert.equal(await page.locator('.vel-preview-viewport').getAttribute('data-active'),'true','Drawer does not change views');
 await page.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name:'Novo currículo',exact:true}).click();await page.waitForTimeout(350);await move(80,220,180);assert.equal(await page.locator('.vel-view-toggle').count(),0,'Initial flow cannot open curriculum by swipe');assert.equal(await page.locator('.vel-preview-viewport').count(),0);
 await page.close();console.log('PASS single-page preview, wrong direction, system edge, drawer and initial-flow guards');
}finally{await browser.close();}
