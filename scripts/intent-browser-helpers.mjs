/** Test fixtures use the authenticated developer-card entry; production UI is not modified. */
export async function mockDeveloperAccess(page){await page.route('**/api/profile?route=workspace-entry',route=>route.fulfill({contentType:'application/json',headers:{'set-cookie':'vel_workspace=test-fixture; Path=/; HttpOnly; SameSite=Strict; Max-Age=900'},body:JSON.stringify({expiresAt:Date.now()+900000})}));}
export async function collapseComposer(page){const composer=page.locator('.vel-resume-dock .vel-composer-glass');if(await composer.getAttribute('data-collapsed')==='false')await composer.locator(':scope > div').first().click();await page.waitForFunction(()=>document.querySelector('.vel-resume-dock .vel-composer-glass')?.getAttribute('data-collapsed')==='true');}
export async function openIntentPanel(page){
 const card=page.getByRole('region',{name:'Modo desenvolvedor'});
 if(!await card.isVisible()){
   // O menu lateral fechado é inerte (fora da árvore de acessibilidade): o item "Modo desenvolvedor"
   // só pode ser encontrado depois de abrir o menu. Sem o item, fecha o menu e usa o código.
   let reopened=false;
   const menu=page.getByRole('button',{name:'Menu',exact:true});
   if(await menu.isVisible()){
     await menu.click();
     const reopen=page.getByRole('button',{name:'Modo desenvolvedor',exact:true});
     try{await reopen.waitFor({state:'visible',timeout:1500});await reopen.click();reopened=true;}
     catch{await page.locator('.vel-drawer-backdrop').click({position:{x:5,y:5}});await page.getByRole('navigation',{name:'Menu'}).waitFor({state:'hidden'});}
   }
   if(!reopened){const chat=page.getByRole('button',{name:/^Conversa/});if(await chat.isVisible())await chat.click();await collapseComposer(page);const input=page.getByRole('textbox',{name:'Mensagem para a Vel'});await input.fill('314159');await input.press('Enter');}
   await card.waitFor({state:'visible'});
 }
 const panel=card.getByRole('region',{name:'Medições de interpretação'});
 if(!await panel.isVisible())await card.getByRole('button',{name:/^Teste de interpretação /}).click();
 await panel.waitFor({state:'visible'});return panel;
}
export async function closeIntentPanel(page){const card=page.getByRole('region',{name:'Modo desenvolvedor'});if(await card.isVisible())await card.getByRole('button',{name:'Ir para a conversa',exact:true}).click();await collapseComposer(page);}
