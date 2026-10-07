/**
 * Worker do ditado LOCAL: roda o Whisper no aparelho (WebGPU), sem enviar áudio a ninguém.
 *
 * Derivado de `whisper-lab/lab/stream.worker.js`, com três correções do relatório
 * `whisper-lab/VERIFICACAO-2026-10-07.md`:
 *  - falha ao carregar o modelo vira mensagem `error` (antes sumia e a tela ficava em "carregando");
 *  - não há fallback silencioso de dispositivo: quem decide cair para o servidor é a página;
 *  - sem `avg_logprob`/fallback de temperatura, que dependiam de internos da biblioteca e davam
 *    números errados nas passadas amostradas. A qualidade do texto vem do modelo + `fixDomainWords`.
 *
 * Fila única: o pipeline ONNX não aceita duas inferências simultâneas.
 */
import { pipeline, env, WhisperTextStreamer } from '@huggingface/transformers';

// Os pesos vêm do Hugging Face (cache do navegador). O runtime WASM é servido pelo próprio site
// (`public/ort/`, copiado por scripts/copy-ort.mjs) em vez do CDN de terceiros.
//
// ATENÇÃO — só no `npm run dev`: o Vite reescreve o `import()` dinâmico do ONNX Runtime
// acrescentando `?import` e recusa isso para arquivos de `public/` ("Failed to fetch dynamically
// imported module: /ort/…mjs?import"), então o modo LOCAL falha ao carregar e a sessão cai sozinha
// para o servidor. No build/`vite preview`/produção o import fica intacto e funciona (verificado).
// Para testar o modo local, use `npm run build && npm run preview`.
env.allowLocalModels = false;
if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = '/ort/';

export type WorkerRequest =
  | { type: 'load'; id: number; model: string; device: 'webgpu' | 'wasm' }
  | { type: 'transcribe'; id: number; audio: Float32Array; language: string; stream: boolean }
  | { type: 'dispose'; id: number };

export type WorkerResponse =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; id: number; loadMs: number }
  | { type: 'delta'; id: number; text: string }
  | { type: 'result'; id: number; text: string; ms: number }
  | { type: 'disposed'; id: number }
  | { type: 'error'; id: number; stage: 'load' | 'run'; message: string };

/** Só o que usamos do pipeline: os tipos da biblioteca ficam fundos demais para o `tsc` (TS2590). */
interface AsrPipeline {
  (audio: Float32Array, options: Record<string, unknown>): Promise<{ text?: string } | Array<{ text?: string }>>;
  tokenizer: unknown;
  dispose(): Promise<void>;
}
type PipelineFactory = (task: string, model: string, options: Record<string, unknown>) => Promise<AsrPipeline>;
type StreamerFactory = new (tokenizer: unknown, options: { skip_prompt: boolean; callback_function: (text: string) => void }) => unknown;

const ctx = self as unknown as {
  postMessage(message: WorkerResponse): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<WorkerRequest>) => void): void;
};

let asr: AsrPipeline | null = null;
const files = new Map<string, { loaded: number; total: number }>();

/** WebGPU: encoder fp32 + decoder q4 (receita da Hugging Face; q8 não tem todos os kernels na GPU). */
const dtypeFor = (device: 'webgpu' | 'wasm') => (device === 'webgpu'
  ? { encoder_model: 'fp32', decoder_model_merged: 'q4' }
  : { encoder_model: 'q8', decoder_model_merged: 'q8' });

const textOf = (output: { text?: string } | Array<{ text?: string }>) => (Array.isArray(output) ? output.map((o) => o.text ?? '').join(' ') : output.text ?? '').trim();

async function load(msg: Extract<WorkerRequest, { type: 'load' }>) {
  const started = performance.now();
  files.clear();
  asr = await (pipeline as unknown as PipelineFactory)('automatic-speech-recognition', msg.model, {
    device: msg.device,
    dtype: dtypeFor(msg.device),
    progress_callback: (p: { status?: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== 'progress' || !p.file) return;
      files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
      let loaded = 0;
      let total = 0;
      for (const f of files.values()) { loaded += f.loaded; total += f.total; }
      ctx.postMessage({ type: 'progress', loaded, total });
    },
  });
  ctx.postMessage({ type: 'ready', id: msg.id, loadMs: Math.round(performance.now() - started) });
}

async function transcribe(msg: Extract<WorkerRequest, { type: 'transcribe' }>) {
  if (!asr) throw new Error('modelo não carregado');
  const started = performance.now();

  // Texto "nascendo" durante a passada (token a token): é o que dá a sensação de ditado ao vivo.
  let streamed = '';
  let streamer: unknown;
  if (msg.stream) {
    try {
      streamer = new (WhisperTextStreamer as unknown as StreamerFactory)(asr.tokenizer, {
        skip_prompt: true,
        callback_function: (text) => {
          if (!text) return;
          streamed = text.startsWith(streamed) ? text : streamed + text;
          ctx.postMessage({ type: 'delta', id: msg.id, text: streamed });
        },
      });
    } catch {
      streamer = undefined; // sem streamer: cai no resultado único, sem quebrar
    }
  }

  const output = await asr(msg.audio, {
    language: msg.language,
    task: 'transcribe',
    chunk_length_s: 30,
    // Sem timestamps é mais rápido e não precisamos deles: o ditado só quer o texto.
    return_timestamps: false,
    ...(streamer ? { streamer } : {}),
  });
  ctx.postMessage({ type: 'result', id: msg.id, text: textOf(output) || streamed.trim(), ms: Math.round(performance.now() - started) });
}

let queue: Promise<void> = Promise.resolve();
ctx.addEventListener('message', (event) => {
  const msg = event.data;
  queue = queue
    .then(async () => {
      if (msg.type === 'load') return load(msg);
      if (msg.type === 'transcribe') return transcribe(msg);
      if (msg.type === 'dispose') {
        try { await asr?.dispose(); } catch { /* ignora */ }
        asr = null;
        ctx.postMessage({ type: 'disposed', id: msg.id });
      }
    })
    .catch((error: unknown) => {
      ctx.postMessage({
        type: 'error',
        id: msg.id,
        stage: msg.type === 'load' ? 'load' : 'run',
        message: error instanceof Error ? error.message : String(error),
      });
    });
});
