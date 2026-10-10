/**
 * Copia o runtime WASM do onnxruntime-web para `public/ort/`.
 *
 * O ditado por voz (Whisper no navegador) carrega esses dois arquivos do próprio site, em vez do
 * CDN de terceiros. Eles têm ~21 MB e vêm do `node_modules` (versão fixada pelo
 * `@huggingface/transformers` 3.8.1), então NÃO são versionados: `public/ort/` está no .gitignore e
 * esta cópia roda antes do `dev` e do `build` (`predev` / `prebuild`).
 *
 * Falha alto de propósito: sem esses arquivos o ditado local quebra só em produção.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {createHash} from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
const target = path.join(root, 'public', 'ort');
const files = ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'];

fs.mkdirSync(target, { recursive: true });

for (const name of files) {
  const from = path.join(source, name);
  const to = path.join(target, name);
  if (!fs.existsSync(from)) {
    console.error(`[copy-ort] arquivo ausente: ${from}\nRode "npm install" (precisa de @huggingface/transformers 3.8.1).`);
    process.exit(1);
  }
  // Evita regravar 21 MB a cada `npm run dev` quando já está igual.
  const digest=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  if (fs.existsSync(to) && fs.statSync(to).size === fs.statSync(from).size && digest(to)===digest(from)) continue;
  fs.copyFileSync(from, to);
  console.log(`[copy-ort] ${name} (${(fs.statSync(to).size / 1048576).toFixed(1)} MB)`);
}
