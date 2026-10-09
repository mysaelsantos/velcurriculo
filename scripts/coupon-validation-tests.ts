import assert from 'node:assert/strict';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-key-not-a-live-secret';
process.env.NODE_ENV='test';
process.env.VERCEL_ENV='development';
let reads=0,eligible=true,row:any={code:'CONTROLLED',type:'fixed',value:1,max_uses:2,usage_count:0,max_uses_per_user:1,used_by:[],is_active:true,pin:'private-pin',pin_hash:'private-hash',commission_per_use:1};
globalThis.fetch=(async(input:any)=>{
 const url=new URL(String(input));assert.equal(url.hostname,'controlled.supabase.invalid');
 if(url.pathname.endsWith('/rpc/check_coupon_resume'))return new Response(JSON.stringify(eligible),{status:200,headers:{'content-type':'application/json'}});
 assert(url.pathname.endsWith('/coupons'));reads++;
 return new Response(JSON.stringify(row?[row]:[]),{status:200,headers:{'content-type':'application/json'}});
}) as typeof fetch;
const {validateCoupon}=await import('../server/supabase/coupons.js');
const {default:handler}=await import('../api/profile.js');
for(const code of [null,[],{},123,'x'.repeat(121)])assert.equal((await validateCoupon(code)).valid,false);
for(const email of [{},[],123,true,'invalid','x'.repeat(255)+'@example.invalid'])assert.equal((await validateCoupon('CONTROLLED',email)).valid,false);
assert.equal(reads,0,'Malformed input must not query the database');
const valid=await validateCoupon(' controlled ',' CONTROLLED@EXAMPLE.INVALID ');assert.equal(valid.valid,true);assert.equal(valid.amount,4);
assert.deepEqual(Object.keys(valid.coupon!).sort(),['code','isActive','type','value']);
assert(!JSON.stringify(valid).includes('private-'));
row.type='percentage';row.value=25;assert.equal((await validateCoupon('CONTROLLED')).amount,3.75);
row.value=100;assert.equal((await validateCoupon('CONTROLLED')).amount,0.01);
row.is_active=false;assert.equal((await validateCoupon('CONTROLLED')).valid,false);row.is_active=true;
row.usage_count=2;assert.equal((await validateCoupon('CONTROLLED')).valid,false);row.usage_count=0;
row.used_by=['controlled@example.invalid'];assert.equal((await validateCoupon('CONTROLLED',' CONTROLLED@EXAMPLE.INVALID ')).valid,false);
row.used_by=[];
const snapshot={personalInfo:{name:'Controlled User',email:'controlled@example.invalid'},style:{template:'template-modern',color:'#002e9e'},skills:[]};
eligible=false;const identityDenial=await validateCoupon('CONTROLLED','new@example.invalid',snapshot);
assert.equal(identityDenial.valid,false);assert.equal(identityDenial.message,'Este cupom não está disponível para este currículo.');
assert(!JSON.stringify(identityDenial).match(/telefone|idade|cidade|e-mail|tokens|fingerprint|experiências/i));
eligible=true;assert.equal((await validateCoupon('CONTROLLED','new@example.invalid',snapshot)).valid,true);
row=null;assert.equal((await validateCoupon('NONEXISTENT')).valid,false);
for(const body of [{code:'CONTROLLED',email:{}},{code:{},email:'controlled@example.invalid'}]){
 const response:any={statusCode:200,body:null,setHeader(){},status(code:number){this.statusCode=code;return this;},json(value:any){this.body=value;return this;}};
 const before:number=reads;await handler({method:'POST',query:{route:'coupons-validate'},headers:{},body} as any,response);
 assert.equal(response.statusCode,400);assert.equal(reads,before);
}
console.log('PASS coupon validation: fixed/percentage discounts, global/email limits, inactive/missing codes, private fields excluded and malformed inputs rejected before database access');
