import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {collapseComposer} from './intent-browser-helpers.mjs';
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE_PATH).href);
const origin=process.env.INTENT_TEST_ORIGIN||'http://127.0.0.1:3020';
const browser=await chromium.launch({channel:'chrome',headless:true});
try{for(const width of [390,1440]){for(const scenario of (process.env.IMPORT_SOCIAL_SCENARIOS?.split(',')||['overflow','known-choice','native-capacity'])){
 const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 let calls=0;
 const socialValues=scenario==='native-capacity'?[]:scenario==='overflow'?[['github','https://github.com/marcos'],['instagram','https://instagram.com/marcos'],['youtube','https://youtube.com/@marcos'],['x','https://x.com/marcos'],['tiktok','https://tiktok.com/@marcos'],[null,'@semplataforma']]:[['github','https://github.com/marcos'],[null,'@semplataforma']];
 const socials=socialValues.map(([platform,raw],i)=>({id:`s${i}`,raw,...(platform?{platform,url:raw}:{})}));
 const imported={personalInfo:{name:'Marcos de Teste',jobTitle:'Analista',phone:scenario==='native-capacity'?'31987654321':'',linkedin:''},summary:'Pessoa de teste para importação de redes.',experiences:[],education:[],courses:[],languages:[],skills:[],_meta:{socials}};
 await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin!==new URL(origin).origin)return route.abort();if(u.pathname==='/api/analyze-resume-pdf'){calls++;return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(imported)});}if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'{}'});return route.continue();});
 await page.addInitScript(capacity=>{sessionStorage.setItem('vel:intent:ai-enabled','1');localStorage.setItem('vel:draft:v1',JSON.stringify({t:Date.now(),resume:{personalInfo:{name:'Ana Silva',jobTitle:'Caixa',email:'',phone:'',address:'',age:'30',maritalStatus:'',cnh:'',linkedin:'',profilePicture:''},summary:'',experiences:[],education:[],courses:[],languages:[],skills:[],style:{template:'template-classic',color:'#0078e8',showQRCode:capacity,showLinkedinQr:false},...(capacity?{qrLinks:['github','instagram','youtube','x'].map((platform,i)=>({id:'original-'+i,platform,url:`https://${platform==='x'?'x':platform}.com/${platform==='youtube'?'@':''}marcos`}))}:{})},flow:{phase:2,view:'chat',step:'contact',open:true,list:false,edit:false,dir:1,done:['name','role','bin','age'],msgs:[],bin:'no',period:{start:{m:1,y:2022},end:{m:1,y:2023},current:true},expIdx:0,eduIdx:0,rateShown:false}}));},scenario==='native-capacity');
 await page.goto(origin+'/?ui=vel',{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:/^(Começar|Continuar editando)$/}).first().waitFor();const start=page.getByRole('button',{name:'Começar',exact:true});if(await start.isVisible())await start.click();await page.getByRole('button',{name:'Continuar editando',exact:true}).click();
 await collapseComposer(page);const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});await input.fill('Importar currículo');await input.press('Enter');
 await page.getByText('Selecionar arquivo',{exact:true}).waitFor();
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=20;return c.toDataURL('image/png').split(',')[1];});
 await page.locator('input[type="file"][accept^=".pdf,.docx"]').setInputFiles({name:'redes.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await page.getByRole('button',{name:/Analisar arquivo/}).click();
 const card=page.locator('[data-import-social-card]');if(scenario==='native-capacity')await page.locator('[data-import-social-card="overflow"]').waitFor();else await card.getByText('Qual é a plataforma desse @?',{exact:true}).waitFor();
 const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume);
 let r=await read();assert.equal(r.qrLinks.length,scenario==='known-choice'?1:4);assert.equal(r.style.template,'template-classic');assert.equal(r.style.color,'#0078e8');assert.equal(r.qrLinks.some(q=>q.url.includes('semplataforma')),false);
 if(scenario==='native-capacity'){
 assert.equal(r.personalInfo.phone.replace(/\D/g,''),'31987654321');assert.equal(r.style.showQRCode,false);assert.deepEqual(r.qrLinks.map(q=>q.id),['original-0','original-1','original-2','original-3']);
 await card.getByRole('checkbox').first().waitFor();assert.equal(await card.getByRole('checkbox').count(),5);
 await card.getByRole('checkbox',{name:/Mostrar GitHub:/}).uncheck();await card.getByRole('checkbox',{name:/Mostrar WhatsApp:/}).check();await card.getByRole('button',{name:'Mostrar 4 QR Codes',exact:true}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.style.showQRCode===true);
 r=await read();assert.equal(r.qrLinks.length,3);assert.deepEqual(r.qrLinks.map(q=>q.id),['original-1','original-2','original-3']);assert.equal(r.personalInfo.whatsappPhone.replace(/\D/g,''),'31987654321');
 }else if(scenario==='overflow'){
 await page.screenshot({path:`artifacts/import-social-initial-${width}.png`});
 await card.getByRole('button',{name:'Outra plataforma',exact:true}).click();await card.getByRole('textbox',{name:'Link da plataforma identificada'}).fill('https://rede-exemplo.com/semplataforma');
 await page.waitForTimeout(1200);await page.screenshot({path:`artifacts/import-social-card-${width}.png`});
 await card.getByRole('button',{name:'Usar este link',exact:true}).click();
 await page.locator('[data-import-social-card="overflow"]').waitFor();
 const overflow=page.locator('[data-import-social-card="overflow"]');
 assert.equal(await overflow.getByRole('checkbox').count(),6);
 await overflow.getByRole('checkbox',{name:/Mostrar GitHub:/}).uncheck();await overflow.getByRole('checkbox',{name:/Mostrar X /}).uncheck();
 await overflow.getByRole('checkbox',{name:/Mostrar TikTok:/}).check();await overflow.getByRole('checkbox',{name:/Mostrar Outro link/}).check();
 await overflow.getByRole('button',{name:'Mostrar 4 QR Codes',exact:true}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.qrLinks.some(q=>q.url==='https://rede-exemplo.com/semplataforma'));
 r=await read();assert.equal(r.qrLinks.length,4);assert(!r.qrLinks.some(q=>q.platform==='github'||q.platform==='x'));assert(r.qrLinks.some(q=>q.platform==='tiktok'));assert(r.qrLinks.some(q=>q.platform==='site'));
 await page.getByRole('button',{name:/Redes identificadas no arquivo/}).click();assert.equal(await page.locator('[data-import-social-card="overflow"]').getByRole('checkbox').count(),6);
 }else{
 await card.getByRole('button',{name:'Instagram',exact:true}).click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')).resume.qrLinks.some(q=>q.url==='https://instagram.com/semplataforma'));r=await read();assert.equal(r.qrLinks.length,2);assert.equal(r.qrLinks.filter(q=>q.platform==='instagram').length,1);
 }
 assert.equal(calls,1);assert.deepEqual(errors,[]);
 // Switching curriculum must discard pending import references.
 await page.getByRole('button',{name:'Menu',exact:true}).click();await page.getByRole('navigation',{name:'Menu',exact:true}).getByRole('button',{name:'Novo currículo',exact:true}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('vel:draft:v1')||'null')?.resume?.personalInfo?.name!=='Marcos de Teste');
 assert.equal(await page.locator('[data-import-social-card]').count(),0);
 await page.close();console.log(`PASS imported social cards ${width} ${scenario}: unknown @, chosen platform, capacity, preserved style and session isolation`);
}}}finally{await browser.close();}
