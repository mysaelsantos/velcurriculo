import assert from 'node:assert/strict';
import type {ResumeData} from '../types';
process.env.SUPABASE_URL='https://controlled.supabase.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='controlled-service-key-never-used-remotely';
process.env.PAYMENT_REQUEST_ENCRYPTION_KEY='controlled-payment-key-never-used-remotely';
process.env.MERCADO_PAGO_ACCESS_TOKEN='controlled-provider-token';
process.env.APP_BASE_URL='https://controlled.example.invalid';process.env.NODE_ENV='test';
const storage=new Map<string,string>();
Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:(key:string)=>storage.get(key)||null,setItem:(key:string,value:string)=>storage.set(key,value)}});
const requests=new Map<string,any>(),transactions=new Map<string,any>(),provider=new Map<string,any>();
let providerCalls=0;
let localHandler:any;
const json=(body:unknown,status=200)=>new Response(status===204?null:JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
globalThis.fetch=(async(input:any,init:RequestInit={})=>{
 const url=new URL(String(input),'https://controlled.example.invalid'),method=init.method||'GET';
 const body=typeof init.body==='string'?JSON.parse(init.body):null;
 if(url.origin==='https://controlled.example.invalid'&&url.pathname==='/api/create-pix-payment'){
  const response:any={statusCode:200,data:null,setHeader(){},status(value:number){this.statusCode=value;return this;},json(value:any){this.data=value;return this;}};
  await localHandler({method,headers:{},query:{},body},response);return json(response.data,response.statusCode);
 }
 if(url.hostname==='api.mercadopago.com'){
  providerCalls++;const key=new Headers(init.headers).get('X-Idempotency-Key')!;
  if(!provider.has(key))provider.set(key,{id:1000+provider.size,status:'pending',external_reference:body.external_reference,
   transaction_amount:body.transaction_amount,metadata:body.metadata,
   point_of_interaction:{transaction_data:{qr_code:'controlled-pix',qr_code_base64:'controlled-image'}}});
  return json(provider.get(key));
 }
 if(url.pathname.endsWith('/rpc/claim_pix_request')){
  const previous=requests.get(body.key_value);
  if(previous)return json(false);
  requests.set(body.key_value,{request_key:body.key_value,fingerprint:body.fingerprint_value,external_reference:body.reference_value,
   secret:body.secret_value,owner:body.owner_value,response:null,created_at:new Date().toISOString()});return json(true);
 }
 if(url.pathname.endsWith('/payment_requests')){
  const request=requests.get(url.searchParams.get('request_key')?.replace(/^eq\./,'')||'');
  if(method==='GET')return json(request);
  assert(request);Object.assign(request,body);return json(body.response?[{request_key:request.request_key}]:null,body.response?200:204);
 }
 if(url.pathname.endsWith('/transactions')){
  if(method==='GET'){
   const reference=url.searchParams.get('external_reference')?.replace(/^eq\./,'');
   return json(reference&&transactions.has(reference)?[transactions.get(reference)]:[]);
  }
  if(!transactions.has(body.external_reference))transactions.set(body.external_reference,{...body,id:'controlled-'+transactions.size});
  return json([transactions.get(body.external_reference)]);
 }
 if(url.pathname.endsWith('/rpc/reconcile_resume_payment')){
  const transaction=transactions.get(body.payment_value.external_reference);assert(transaction);
  transaction.payment_id=String(body.payment_value.id);return json(transaction);
 }
 throw new Error('Unexpected controlled request '+url.pathname);
}) as typeof fetch;
localHandler=(await import('../api/create-pix-payment.js')).default;
const {createPixPayment}=await import('../features/vel/velServices');
const resume={personalInfo:{name:'Controlled User',email:'controlled@example.invalid'},style:{template:'template-modern',color:'#002e9e'},skills:['Excel']} as ResumeData;
const vel=await createPixPayment(resume,null);
assert(vel.paymentId);assert.equal(providerCalls,1,'Vel checkout must reach the provider with a valid product');
assert.equal((await createPixPayment(resume,null)).paymentId,vel.paymentId);
assert.equal(providerCalls,1,'Vel retry must reuse the same checkout');
console.log('PASS actual Vel service and API agree on product and retry identity');
const {buildCheckoutPayload}=await import('../services/paymentCheckout');
async function checkout(body:unknown){return fetch('/api/create-pix-payment',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});}
const classicPayload=buildCheckoutPayload(resume,'pdf',null);
assert.equal(classicPayload.product,'pdf_only');
const classic=await(await checkout(classicPayload)).json();assert.equal(classic.paymentId,vel.paymentId);
assert.equal(providerCalls,1,'Classic and Vel must share the same intent for the same purchase');
const withSite=await(await checkout(buildCheckoutPayload(resume,'pdf_plus_site',null))).json();
assert(withSite.paymentId);assert.notEqual(withSite.paymentId,vel.paymentId);assert.equal(withSite.amount,15);
assert.equal(providerCalls,2);
const edited=structuredClone(resume);edited.style.color='#ff0000';
assert.notEqual(buildCheckoutPayload(edited,'pdf',null).requestKey,classicPayload.requestKey);
assert.notEqual(buildCheckoutPayload(resume,'pdf','OTHER').requestKey,classicPayload.requestKey);
const legacy=await checkout({...classicPayload,product:'pdf'});assert.equal(legacy.status,200,'Previously shipped PDF clients remain compatible');
assert.equal((await checkout({...classicPayload,product:'forged'})).status,400);
assert.equal((await checkout({...classicPayload,coupon:{code:'forged'}})).status,400);
assert.equal(providerCalls,2,'Invalid product and completed retries cannot contact the provider');
console.log('PASS classic/Vel shared intent, site price, changed snapshot/coupon, legacy product and invalid-product rejection; no live payments');
