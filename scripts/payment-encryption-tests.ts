import assert from 'node:assert/strict';
import {createCipheriv,createHash,randomBytes} from 'node:crypto';
import {sealPaymentSecret,openPaymentSecret} from '../server/security/pixRequests.js';
import {RequestSecurityError} from '../server/http/requestSecurity.js';
const primary='controlled-independent-key-not-a-production-secret';
const legacy='controlled-service-key-not-a-production-secret';
process.env.PAYMENT_REQUEST_ENCRYPTION_KEY=primary;
process.env.SUPABASE_SERVICE_ROLE_KEY=legacy;
function oldValue(secret:string,text:string){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',createHash('sha256').update(secret).digest(),iv);
  return Buffer.concat([iv,cipher.update(text),cipher.final(),cipher.getAuthTag()]).toString('base64');
}
function denied(operation:()=>unknown){
  assert.throws(operation,(error:unknown)=>error instanceof RequestSecurityError&&error.status===503);
}
const current=sealPaymentSecret('controlled-secret');
assert(current.startsWith('v1:'));
assert.equal(openPaymentSecret(current),'controlled-secret');
assert.notEqual(sealPaymentSecret('controlled-secret'),current,'Each value has a fresh IV');
assert.equal(openPaymentSecret(oldValue(legacy,'old-service-value')),'old-service-value');
assert.equal(openPaymentSecret(oldValue(primary,'old-dedicated-value')),'old-dedicated-value');
const bytes=Buffer.from(current.slice(3),'base64');bytes[12]^=1;
denied(()=>openPaymentSecret('v1:'+bytes.toString('base64')));
denied(()=>openPaymentSecret(current.slice(3)));
denied(()=>openPaymentSecret('v1:'+oldValue(primary,'unbound-envelope')));
for(const malformed of ['','v2:AAAA','v1:AAAA','!!!!',current+'\n'])denied(()=>openPaymentSecret(malformed));
delete process.env.PAYMENT_REQUEST_ENCRYPTION_KEY;
denied(()=>sealPaymentSecret('must-not-use-service-key'));
denied(()=>openPaymentSecret(current));
assert.equal(openPaymentSecret(oldValue(legacy,'legacy-read-only')),'legacy-read-only');
process.env.PAYMENT_REQUEST_ENCRYPTION_KEY='short';
denied(()=>sealPaymentSecret('invalid-key'));
process.env.PAYMENT_REQUEST_ENCRYPTION_KEY=primary;
process.env.SUPABASE_SERVICE_ROLE_KEY='changed-service-key-not-used-to-decrypt-new-values';
assert.equal(openPaymentSecret(current),'controlled-secret');
console.log('PASS independent writes; legacy read compatibility; tamper/version/invalid-key denial; service-key independence');
