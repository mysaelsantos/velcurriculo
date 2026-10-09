import assert from 'node:assert/strict';
const values = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => values.set(key, value),
} });
const { rememberDownloadProof, profilePaymentProofs,downloadPaidResume } = await import('../services/paidDownloads.js');
const resume: any = {personalInfo: {name: 'Controlled'}, style: {color: '#002e9e'}};
const payment = {paymentId: '101', externalReference: 'controlled-reference', statusSecret: 'controlled-secret'};
rememberDownloadProof(resume, payment);
rememberDownloadProof(resume, {bearer: 'temporary-profile-session'});
assert.deepEqual(profilePaymentProofs(), [payment], 'A profile download must preserve the durable payment proof');
assert(!values.get('vel:download-proofs:v1')?.includes('temporary-profile-session'), 'Do not persist a session bearer in download convenience storage');
rememberDownloadProof(resume, {whatsappCode: 'controlled-code'});
assert.deepEqual(profilePaymentProofs(), [payment]);
const persisted=JSON.parse(values.get('vel:download-proofs:v1')!);
assert.deepEqual(persisted[0].proof,payment,'Payment recovery survives a new browser session');
const second:any={...resume,personalInfo:{name:'Second controlled'}};
rememberDownloadProof(second,{publicSlug:'second-controlled-slug'});
const secondKey=JSON.parse(values.get('vel:download-proofs:v1')!)[0].key;
rememberDownloadProof(second,{bearer:'temporary-second-session'});
// A new purchase from another tab must be preferred over an older in-memory bearer.
values.set('vel:download-proofs:v1',JSON.stringify([{key:secondKey,proof:payment},...persisted]));
rememberDownloadProof(second,{publicSlug:'second-controlled-slug'});
assert.deepEqual(JSON.parse(values.get('vel:download-proofs:v1')!)[0].proof,payment);
rememberDownloadProof({...resume, savedAt: 'later'}, {publicSlug: 'controlled-slug'});
assert.deepEqual(profilePaymentProofs(), [payment]);
values.set('vel:download-proofs:v1', '[null,{},[]]');
assert.deepEqual(profilePaymentProofs(), [payment]);
console.log('download-proofs: durable purchase recovery, transient bearer and alternative downloads PASS');
const originalFetch=globalThis.fetch;
try{
 globalThis.fetch=async()=>new Response(JSON.stringify({message:'Expired'}),{status:401});
 await assert.rejects(()=>downloadPaidResume(resume,'pdf',{bearer:'expired'}),(error:any)=>error.status===401,'An expired session must retain its status so the portal logs out');
 for(const files of [[],[null],[{fileName:'file.pdf'}]]){
  let calls=0;
  globalThis.fetch=async()=>new Response(JSON.stringify(++calls===1?{renderToken:'controlled'}:{files}),{status:200});
  await assert.rejects(()=>downloadPaidResume(resume,'pdf',{bearer:'controlled'}),/entregar/);
  assert.equal(calls,2,'Malformed file delivery must stop before downloading bytes');
 }
}finally{globalThis.fetch=originalFetch;}
console.log('PASS expired download authorization and malformed file responses fail without false success');
