import assert from 'node:assert/strict';
import {portalAuthReturn,portalAuthRedirect} from '../shared/portalAuthReturn';
assert.equal(portalAuthRedirect('https://app.velcurriculo.com.br'),'https://app.velcurriculo.com.br/auth/callback');
assert.equal(portalAuthRedirect('http://127.0.0.1:3005'),'http://127.0.0.1:3005/auth/callback');
assert.deepEqual(portalAuthReturn({pathname:'/auth/callback',hash:'#access_token=controlled&type=recovery'}),{callback:true,recovery:true});
assert.deepEqual(portalAuthReturn({pathname:'/auth/callback/',hash:''}),{callback:true,recovery:false});
assert.deepEqual(portalAuthReturn({pathname:'/',hash:'#type=recovery'}),{callback:false,recovery:false});
assert.deepEqual(portalAuthReturn({pathname:'/auth/callback',hash:'#type=signup'}),{callback:true,recovery:false});
console.log('PASS pathname survives token consumption; recovery intent is scoped to Auth callback');
