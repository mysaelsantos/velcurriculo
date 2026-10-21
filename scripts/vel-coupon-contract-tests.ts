import assert from 'node:assert/strict';
import {validateCoupon,createPixPayment} from '../features/vel/velServices';
import {emptyResume} from '../features/vel/velModel';
const original=globalThis.fetch;
const resume=emptyResume();resume.personalInfo.name='Ana Silva';resume.personalInfo.email='ana@example.com';resume.personalInfo.profilePicture='data:image/png;base64,TEST';
let payload:any;
try{
  globalThis.fetch=(async(_url,init)=>{payload=JSON.parse(String(init?.body));return new Response(JSON.stringify({valid:true,coupon:{isActive:true},discount:1,amount:4}),{status:200});}) as typeof fetch;
  assert.deepEqual(await validateCoupon(' demo10 ',' Ana@Example.COM ',resume),{ok:true,code:'DEMO10',discount:1});
  assert.equal(payload.code,'DEMO10');assert.equal(payload.email,'ana@example.com');assert.equal(payload.resume.personalInfo.profilePicture,'');assert.equal(resume.personalInfo.profilePicture,'data:image/png;base64,TEST');
  for(const discount of [undefined,'NaN',-1,0,5,500]){
    globalThis.fetch=(async()=>new Response(JSON.stringify({valid:true,discount}),{status:200})) as typeof fetch;
    assert.equal((await validateCoupon('DEMO10',resume.personalInfo.email,resume)).ok,false,`Desconto inválido: ${discount}`);
  }
  globalThis.fetch=(async()=>new Response(JSON.stringify({valid:true,coupon:{isActive:false},discount:1}),{status:200})) as typeof fetch;
  assert.equal((await validateCoupon('DEMO10',resume.personalInfo.email,resume)).ok,false);
  for(const reason of ['already_used','inactive','not_found','limit_reached','not_eligible','validation_error','unknown_server_reason']){
    globalThis.fetch=(async()=>new Response(JSON.stringify({valid:false,reason,message:'Recusa controlada'}),{status:400})) as typeof fetch;
    assert.deepEqual(await validateCoupon('DEMO10',resume.personalInfo.email,resume),{ok:false,message:'Recusa controlada',reason:reason==='unknown_server_reason'?'validation_error':reason});
  }
  for(const coupon of ['demo10',null]){
    globalThis.fetch=(async(_url,init)=>{payload=JSON.parse(String(init?.body));return new Response(JSON.stringify({paymentId:'simulated',amount:coupon?4:5,copyPasteCode:'not-a-real-pix'}),{status:200});}) as typeof fetch;
    const session=await createPixPayment(resume,coupon);assert.equal(payload.coupon,coupon?'DEMO10':null);assert.equal(session.couponCode,payload.coupon);assert.equal(session.amount,coupon?4:5);
  }
  console.log('PASS coupon contract: normalized code/email, original resume preserved, malformed discounts rejected, inactive coupon and Pix coupon identity');
}finally{globalThis.fetch=original;}
