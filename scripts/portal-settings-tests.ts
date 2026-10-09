import assert from 'node:assert/strict';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-token';process.env.NODE_ENV='test';
const rows=[{key:'theme.primary_color',value:'#002e9e'}, {key:'hero_2.title',value:'Public banner'},
 {key:'sections.hero_2_visible',value:'true'}, {key:'mercadopago.access_key',value:'private-provider-key'},
 {key:'owner_email',value:'private@example.invalid'}, {key:'pix_key',value:'private-pix-key'},
 {key:'theme.access_key',value:'private-theme-key'}];
let writes=0;
let missingTable=false;
globalThis.fetch=(async(_input:any,init:RequestInit={})=>{
 if((init.method||'GET')!=='GET')writes++;
 if(missingTable)return new Response(JSON.stringify({code:'PGRST205',message:'controlled missing relation'}),{status:404,headers:{'content-type':'application/json'}});
 return new Response(JSON.stringify(rows),{status:200,headers:{'content-type':'application/json'}});
}) as typeof fetch;
const {getPortalSettings,savePortalSettings}=await import('../server/supabase/profiles.js');
assert.deepEqual((await getPortalSettings()).map(row=>row.key),rows.slice(0,3).map(row=>row.key),'Unknown credentials cannot become public merely because their key avoids a blacklist');
await assert.rejects(()=>savePortalSettings([{key:'mercadopago.access_key',value:'forged'}]),(error:any)=>error.status===400);
await assert.rejects(()=>savePortalSettings([null] as any),(error:any)=>error.status===400);
await assert.rejects(()=>savePortalSettings({unexpected:true}),(error:any)=>error.status===400);
await assert.rejects(()=>savePortalSettings([{key:'hero.title',value:{unexpected:true} as any}]),(error:any)=>error.status===400);
assert.equal(writes,0,'Invalid settings must not execute a mutation');
await savePortalSettings([{key:'hero_2.title',value:'Preserved duplicate'}]);
assert.equal(writes,1);
missingTable=true;
await assert.rejects(()=>savePortalSettings([{key:'hero.title',value:'Cannot persist'}]),(error:any)=>error.status===503,'A missing table cannot report a successful save');
console.log('portal-settings: private keys, public appearance, duplicate sections and request validation PASS');
