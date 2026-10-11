import type { ProxyOptions } from 'vite';
import { VOICE_EXPERIMENTS_ENABLED } from '../../shared/voiceRuntimePolicy.js';

/** Only enabled explicitly in a loopback development server. Never emits credentials to JS. */
export function nemotronLabProxy(): Record<string, ProxyOptions> {
  if (!VOICE_EXPERIMENTS_ENABLED || process.env.VEL_NEMOTRON_LAB !== '1') return {};
  const token = process.env.VEL_NEMOTRON_TOKEN ?? '';
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Token privado do laboratório Nemotron ausente.');
  return Object.fromEntries(['cpu', 'vulkan'].map((backend, index) => [
    `/__nemotron/${backend}`, {
      target: `http://127.0.0.1:${8775 + index}`, ws: true,
      headers: { Authorization: `Bearer ${token}` },
      rewrite: (requestPath: string) => requestPath.replace(`/__nemotron/${backend}`, ''),
      bypass(request, response) {
        if (!response) return;
        if (request.headers.upgrade?.toLowerCase() === 'websocket') return;
        if (request.method === 'GET' && request.url?.split('?')[0] === `/__nemotron/${backend}/ready`) return;
        response.statusCode = 404; response.end(); return false;
      },
      configure(proxy) {
        proxy.on('proxyReqWs', (upstream, request, socket) => {
          // Cross-origin pages cannot spend notebook compute through a local WebSocket.
          const expected = `http://${request.headers.host}`;
          const route = request.url?.split('?')[0];
          let loopbackOrigin = false;
          try { loopbackOrigin = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(request.headers.origin ?? '').hostname); } catch { /* invalid origin */ }
          if (!loopbackOrigin || request.headers.origin !== expected || (route !== '/v1/audio/transcriptions/realtime' && route !== `/__nemotron/${backend}/v1/audio/transcriptions/realtime`)) { upstream.destroy(); socket.destroy(); }
        });
      },
    } satisfies ProxyOptions,
  ]));
}
