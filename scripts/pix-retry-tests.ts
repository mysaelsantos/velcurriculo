import assert from 'node:assert/strict';
import {createCipheriv,createHash,randomBytes} from 'node:crypto';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-key-never-used-remotely';
process.env.PAYMENT_REQUEST_ENCRYPTION_KEY='controlled-payment-key-never-used-remotely';
process.env.MERCADO_PAGO_ACCESS_TOKEN='controlled-provider-token';
process.env.APP_BASE_URL='https://controlled.example.invalid';
process.env.NODE_ENV='test';
let request:any, transaction:any, couponReads=0, finalizeFails=true,reservationDenied=false;
const providerCalls:any[]=[];
globalThis.fetch=(async(input:any,init:RequestInit={})=>{
  const url=new URL(String(input)),method=init.method||'GET';
  const body=typeof init.body==='string'?JSON.parse(init.body):null;
  const json=(value:any,status=200)=>new Response(value===null?null:JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
  if(url.hostname==='api.mercadopago.com') {
    providerCalls.push({body,key:new Headers(init.headers).get('X-Idempotency-Key')});
    return json({id:123,status:'pending',external_reference:body.external_reference,transaction_amount:body.transaction_amount,
      point_of_interaction:{transaction_data:{qr_code:'controlled-pix',qr_code_base64:'controlled-image'}}});
  }
  if(url.pathname.endsWith('/rpc/claim_pix_request')) {
    if(!request)request={request_key:body.key_value,fingerprint:body.fingerprint_value,external_reference:body.reference_value,
      secret:body.secret_value,created_at:new Date().toISOString(),response:null};
    request.owner=body.owner_value; return json(true);
  }
  if(url.pathname.endsWith('/payment_requests')) {
    if(method==='GET')return json(request);
    if(body?.response) {
      if(finalizeFails){finalizeFails=false;return json({message:'Controlled database outage'},503);}
      Object.assign(request,body);return json([{request_key:request.request_key}]);
    }
    Object.assign(request,body);return json(null,204);
  }
  if(url.pathname.endsWith('/coupons')) {
    couponReads++;
    // The coupon has become unavailable by the time the request is retried.
    return json(couponReads===1?[{code:'CONTROLLED',type:'fixed',value:1,is_active:true,max_uses:100,usage_count:0,max_uses_per_user:1,used_by:[]}]:[]);
  }
  if(url.pathname.endsWith('/rpc/check_coupon_resume'))return json(true);
  if(url.pathname.endsWith('/rpc/create_coupon_payment_intent')){
    if(reservationDenied)return json(null);
    transaction ||= {...body.input_value,id:'controlled-transaction'};return json(transaction);
  }
  if(url.pathname.endsWith('/transactions')) {
    if(method==='GET')return json(transaction?[transaction]:[]);
    transaction ||= {...body,id:'controlled-transaction'};return json([transaction]);
  }
  if(url.pathname.endsWith('/rpc/reconcile_resume_payment')) {
    transaction.payment_id=String(body.payment_value.id);return json(transaction);
  }
  throw new Error('Unexpected controlled request '+url.pathname);
}) as typeof fetch;
const {default:handler}=await import('../api/create-pix-payment.js');
const resume={personalInfo:{name:'Controlled User',email:'controlled@example.invalid'},style:{template:'template-modern',color:'#002e9e'},skills:['Excel']};
const body={email:resume.personalInfo.email,resume,coupon:'controlled',requestKey:'controlled-retry-request-1234'};
async function call(patch:any={}) {
  const res:any={statusCode:200,body:null,setHeader(){},status(code:number){this.statusCode=code;return this;},json(value:any){this.body=value;return this;}};
  await handler({method:'POST',headers:{},query:{},body:{...body,...patch}} as any,res);return res;
}
assert.equal((await call()).statusCode,503,'A storage interruption must not be reported as a completed checkout');
assert.equal(providerCalls.length,1);
const retry=await call();assert.equal(retry.statusCode,200);assert.equal(retry.body.amount,4);
assert.equal(couponReads,1,'Recovery uses the original validated offer, without rejecting a consumed/deactivated coupon');
assert.equal(providerCalls.length,2);assert.equal(providerCalls[0].key,providerCalls[1].key,'Provider retry cannot create another charge');
assert.deepEqual(providerCalls[0].body,providerCalls[1].body,'Amount, reference and expiration are unchanged');
const cached=await call();assert.equal(cached.statusCode,200);assert.deepEqual(cached.body,retry.body);
assert.equal(providerCalls.length,2,'Completed checkout retries return the same response without contacting provider');
// Persisted rows from before independent-key activation must still return the original checkout.
function legacySeal(text:string){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',createHash('sha256').update(process.env.SUPABASE_SERVICE_ROLE_KEY!).digest(),iv);
  return Buffer.concat([iv,cipher.update(text),cipher.final(),cipher.getAuthTag()]).toString('base64');
}
request.secret=legacySeal(retry.body.statusSecret);
request.response=legacySeal(JSON.stringify(retry.body));
const legacyRetry=await call();assert.equal(legacyRetry.statusCode,200);assert.deepEqual(legacyRetry.body,retry.body);
assert.equal(providerCalls.length,2,'Old checkout recovery must not call the payment provider again');
assert.equal(couponReads,1,'Old checkout recovery must not consume the coupon again');
const dedicatedKey=process.env.PAYMENT_REQUEST_ENCRYPTION_KEY;
delete process.env.PAYMENT_REQUEST_ENCRYPTION_KEY;
assert.equal((await call()).statusCode,503,'Missing independent key denies writes before claiming a request');
assert.equal(providerCalls.length,2);
process.env.PAYMENT_REQUEST_ENCRYPTION_KEY=dedicatedKey;
assert.equal((await call({product:'unrecognized'})).statusCode,400);
assert.equal((await call({resume:{...resume,experiences:[null]}})).statusCode,400);
request=null;transaction=null;couponReads=0;reservationDenied=true;
const deniedReservation=await call();assert.equal(deniedReservation.statusCode,400);
assert.equal(deniedReservation.body.message,'Este cupom não está disponível para este currículo.');
assert.equal(providerCalls.length,2,'An atomic identity/capacity denial must happen before calling the payment provider');
console.log('pix-retry: interrupted checkout, original offer, provider idempotency, new/legacy cached responses, missing-key denial and malformed requests PASS');
