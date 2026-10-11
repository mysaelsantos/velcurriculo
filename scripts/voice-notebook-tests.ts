import assert from 'node:assert/strict';
import { transcribeAudio, TranscribeError, handleTranscribeAudio } from '../server/ai/transcribe.js';
import { createHash, createHmac } from 'node:crypto';
import { encodeWavPcm16 } from '../shared/voiceWav.js';
const audio = encodeWavPcm16(Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i / 10) * .2 * (1 + Math.sin(i / 1000)) / 2), 16000);
const token = 'test-notebook-token-private-at-least-32-characters';
let calls = 0;
const result = await transcribeAudio({ audio, mimeType: 'audio/wav', language: 'pt' }, {
  provider: 'notebook', notebookToken: token, notebookUrl: 'http://127.0.0.1:8765',
  fetch: async (url, request) => {
    calls++;
    assert.equal(url, 'http://127.0.0.1:8765/v1/audio/transcriptions');
    assert.equal((request?.headers as Record<string, string>).Authorization, `Bearer ${token}`);
    assert.equal(request?.redirect, 'error');
    const body = JSON.parse(request?.body as string);
    assert.deepEqual(Buffer.from(body.audio, 'base64'), Buffer.from(audio));
    assert.equal(body.language, 'pt');
    return Response.json({ text: 'Mude o nome para Marcos Santos.', duration: 1 });
  },
});
assert.equal(result.text, 'Mude o nome para Marcos Santos.');
assert.equal(calls, 1);
for (const notebookUrl of ['http://example.com', 'https://user:pass@example.com', 'file:///tmp/model', 'https://example.com?token=123']) {
  await assert.rejects(transcribeAudio({ audio, mimeType: 'audio/wav' }, { provider: 'notebook', notebookToken: token, notebookUrl }), error => error instanceof TranscribeError && error.kind === 'config');
}
await assert.rejects(transcribeAudio({ audio, mimeType: 'audio/wav' }, { provider: 'notebook', notebookToken: '' }), error => error instanceof TranscribeError && error.kind === 'config');
await assert.rejects(transcribeAudio({ audio, mimeType: 'audio/wav' }, {
  provider: 'notebook', notebookToken: token, fetch: async () => new Response('', { status: 503 }),
}), error => error instanceof TranscribeError && error.kind === 'limite');
await transcribeAudio({ audio, mimeType: 'audio/wav' }, {
  provider: 'groq', apiKey: 'test-groq-key', fetch: async (url, request) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/audio/transcriptions');
    assert(request?.body instanceof FormData);
    assert.equal((request.body as FormData).get('model'), 'whisper-large-v3-turbo');
    return Response.json({ text: 'Coloque a idade como 23 anos.', duration: 1 });
  },
});
console.log('PASS notebook transport: private token, WAV payload, closed URL policy, failure without silent Groq fallback, original Groq multipart');

// The experiment transport above is preserved for offline tests only.
// No developer session or old environment can reactivate it through the site.
process.env.NODE_ENV = 'test'; delete process.env.VERCEL;
process.env.TRANSCRIBE_RATE_LIMIT_PER_HOUR = '0';
const codeHash = createHash('sha256').update('controlled').digest('hex');
process.env.INTERNAL_WORKSPACE_CODE_HASH = codeHash;
process.env.INTERNAL_WORKSPACE_SESSION_SECRET = 'a'.repeat(64);
const cookie = (exp: number) => {
  const payload = Buffer.from(JSON.stringify({v:1, exp, id:'b'.repeat(32)})).toString('base64url');
  const signed = createHmac('sha256', Buffer.from('a'.repeat(64),'hex')).update('workspace/v1:'+codeHash+':'+payload).digest('base64url');
  return 'vel_workspace='+payload+'.'+signed;
};
async function route(provider: unknown, session = '') {
  let status = 200, data: any, providerCalls = 0;
  const req: any = {method:'POST',headers:{cookie:session},body:{audio:Buffer.from(audio).toString('base64'),mimeType:'audio/wav',...(provider === undefined ? {} : {provider})}};
  const res: any = {setHeader(){},status(value:number){status=value;return this;},json(value:unknown){data=value;return this;}};
  await handleTranscribeAudio(req,res,{provider:'groq',apiKey:'controlled',notebookToken:token,notebookUrl:'http://127.0.0.1:8765',fetch:async(url)=>{
    providerCalls++; assert.equal(url,'https://api.groq.com/openai/v1/audio/transcriptions');
    return Response.json({text:'Mude o nome para Marcos Santos.',duration:1});
  }});
  return {status,data,providerCalls};
}
const now = Math.floor(Date.now()/1000);
assert.equal((await route(undefined)).providerCalls,1,'Public requests still use Groq');
for (const session of ['',cookie(now-1),cookie(now+60)+'tampered']) {
  const result = await route('notebook',session); assert.equal(result.status,400); assert.equal(result.providerCalls,0);
}
assert.equal((await route('https://attacker.invalid',cookie(now+60))).status,400);
const approved = await route('notebook',cookie(now+60));
assert.equal(approved.status,400); assert.equal(approved.providerCalls,0);
assert.equal((await route('groq')).providerCalls,1);
process.env.VEL_STT_PROVIDER='notebook';
assert.equal((await route(undefined)).providerCalls,1,'Stale notebook environment cannot reactivate experiment');
delete process.env.VEL_STT_PROVIDER;
console.log('PASS Groq-only route: notebook rejected even with developer session; stale environment ignored');
