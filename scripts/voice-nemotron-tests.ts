import assert from 'node:assert/strict';
import { NemotronLabStream } from '../services/voice/nemotronLab';

Object.assign(globalThis, { window: { location: { href: 'http://localhost:3020/' } } });
class FakeSocket {
  readyState = 1; bufferedAmount = 0; sent: unknown[] = []; closed = false;
  onopen: any; onmessage: any; onclose: any; onerror: any;
  send(value: unknown) { this.sent.push(value); }
  close() { this.closed = true; this.onclose?.(); }
  message(data: unknown) { this.onmessage({ data: JSON.stringify(data) }); }
}
function setup() {
  const socket = new FakeSocket(), finals: any[] = [], errors: string[] = [], partials: string[] = [];
  let now = 0;
  const stream = new NemotronLabStream('cpu', { final: result => finals.push(result), partial: text => partials.push(text), error: text => errors.push(text) },
    url => { assert.equal(url, 'ws://localhost:3020/__nemotron/cpu/v1/audio/transcriptions/realtime'); return socket; }, () => now);
  return { stream, socket, finals, errors, partials, tick: (ms: number) => now += ms };
}
async function ready(s: ReturnType<typeof setup>) {
  const started = s.stream.prepare(); s.socket.onopen();
  const config = JSON.parse(s.socket.sent[0] as string);
  assert.equal(config.session.language, 'pt-BR'); assert.equal(config.session.sample_rate, 16000);
  s.socket.message({ type: 'session.updated' }); await started;
}
const voice = () => Float32Array.from({ length: 1024 }, (_, i) => 0.08 * Math.sin(i * 0.11));
{
  const s = setup(); await ready(s);
  for (let i = 0; i < 200; i++) { s.tick(64); s.stream.push(new Float32Array(1024)); }
  assert.equal(s.socket.sent.length, 1, 'Silence sends no audio and no commits');
  s.socket.message({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Frase inventada.' });
  assert.equal(s.finals.length, 0, 'Unsolicited final cannot be accepted');
  await s.stream.finish(); assert(s.socket.closed);
}
{
  const s = setup(); await ready(s);
  for (let i = 0; i < 6; i++) { s.tick(64); s.stream.push(voice()); }
  for (let i = 0; i < 12; i++) { s.tick(64); s.stream.push(new Float32Array(1024)); }
  assert.equal(s.socket.sent.filter(x => typeof x === 'string' && JSON.parse(x).type === 'input_audio_buffer.commit').length, 1);
  s.tick(75); s.socket.message({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Meu nome é Ana e Beatriz.' });
  s.socket.message({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Meu nome é Ana e Beatriz.' });
  assert.equal(s.finals.length, 1, 'One final per validated turn');
  assert.equal(s.finals[0].text, 'Meu nome é Ana e Beatriz.', 'Transcript is preserved');
  assert(s.finals[0].afterSpeechMs >= 700); assert(s.finals[0].finalizeMs >= 75);
  s.stream.dispose(); s.socket.message({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Resposta tardia.' });
  assert.equal(s.finals.length, 1);
}
{
  const s = setup(); const preparing = s.stream.prepare(); s.stream.dispose();
  await assert.rejects(preparing, /encerrado/); assert(s.socket.closed);
}
{
  const s = setup(); await ready(s); s.socket.bufferedAmount = 320001; s.stream.push(voice());
  assert.equal(s.errors.length, 1); assert(s.socket.closed, 'Backpressure stops instead of growing an unbounded queue');
}
console.log('PASS Nemotron: pt-BR config, PCM streaming, silence, commit, duplicate final, cancellation, late replies and bounded queue.');
