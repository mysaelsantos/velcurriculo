/** Synthetic JWT for intercepted tests only. Never accepted by a live provider. */
export function googleToken(label='controlled', method='oauth') {
  return [Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),
    Buffer.from(JSON.stringify({test_label:label,amr:[{method}],sub:'controlled-auth',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),
    'controlled-test-signature'].join('.');
}
export function tokenLabel(token?:string) {
  try{return JSON.parse(Buffer.from(token!.split('.')[1],'base64url').toString()).test_label;}catch{return token;}
}
export const googleMetadata={provider:'google',providers:['google']};
