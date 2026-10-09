import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

// ONNX imports this native runtime with ?import. Serve it unchanged before
// Vite's import analysis, which rejects JavaScript imports from public/.
export function ortAssetsPlugin(): Plugin {
  const assets = new Map([
    ['/ort/ort-wasm-simd-threaded.jsep.mjs', 'text/javascript'],
    ['/ort/ort-wasm-simd-threaded.jsep.wasm', 'application/wasm'],
  ]);
  return {
    name: 'ort-native-assets',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0];
        const contentType = assets.get(pathname);
        if (!contentType || !['GET', 'HEAD'].includes(req.method ?? '') || !server.config.publicDir) {
          next();
          return;
        }
        const file = path.join(server.config.publicDir, pathname.slice(1));
        if (!fs.existsSync(file)) {
          next();
          return;
        }
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'no-cache');
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        const stream = fs.createReadStream(file);
        stream.on('error', () => res.destroy());
        stream.pipe(res);
      });
    },
  };
}
