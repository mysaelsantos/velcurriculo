import { logServerError } from '../http/safeLogging.js';
import type { VercelRequest, VercelResponse } from '../http/vercelTypes.js';
import { dentroDoLimite, ipDaRequisicao, tokenDeServicoValido } from '../http/protection.js';
import { getSafeErrorMessage } from './validation.js';
import { wavStats } from '../../shared/voiceWav.js';
import { fixDomainWords, looksLikeSubtitleJunk } from '../../shared/voiceText.js';
import { VOICE_PROVIDER_TIMEOUT_MS } from '../../shared/voiceRequestPolicy.js';

/**
 * Transcrição de áudio (voz → texto) por Whisper hospedado no Groq.
 *
 * Duas razões para existir no servidor, mesmo o ditado rodando no navegador quando dá:
 *  - aparelho sem WebGPU (ou que falha ao baixar o modelo local) cai aqui — medido: `whisper-base`
 *    em WASM de 1 thread não produz texto a tempo no celular;
 *  - qualidade: `large-v3-turbo` acerta "currículo"; `tiny`/`base` escrevem "corrículo".
 *
 * Vive dentro de `api/enhance-text` (tarefa `transcribe_audio`) porque o projeto já usa as 12
 * funções do plano da Vercel. O áudio NÃO é gravado: passa pela memória e volta como texto.
 *
 * ATENÇÃO — o Groq devolve texto inventado ("E aí") com `no_speech_prob = 0` quando recebe
 * silêncio digital, então a métrica dele não protege. O silêncio é barrado AQUI, antes de pagar
 * e antes de enviar (`wavStats`).
 */

const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

/** Frases por hora por IP (0 desliga). Cada frase falada é uma chamada paga. */
const limitePorHora = () => {
  const n = Number.parseInt(process.env.TRANSCRIBE_RATE_LIMIT_PER_HOUR ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : 240;
};

/** Corpo máximo da Vercel é 4,5 MB; em base64 sobram ~3,2 MB de áudio. */
export const MAX_AUDIO_BYTES = 3_200_000;
export const MAX_AUDIO_BASE64 = Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 8;

const MIME_PERMITIDOS = new Set([
  'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/webm', 'audio/ogg', 'audio/opus',
  'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/mpeg', 'audio/mp3', 'audio/flac',
]);

const EXTENSAO: Record<string, string> = {
  'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/webm': 'webm', 'audio/ogg': 'ogg',
  'audio/opus': 'ogg', 'audio/mp4': 'mp4', 'audio/m4a': 'm4a', 'audio/x-m4a': 'm4a', 'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3', 'audio/flac': 'flac',
};

/** Dica de vocabulário (<= 224 tokens): reduz erro em termos do produto sem afetar o resto. */
export const VOCAB_PROMPT = 'Currículo profissional em português do Brasil. Experiência, formação, habilidades, cursos, Excel, atendimento ao cliente, notas fiscais, CNH, LinkedIn, WhatsApp.';

export type TranscribeInput = { audio: Uint8Array; mimeType: string; language?: string; prompt?: string };
export type TranscribeResult = {
  text: string;
  durationS: number | null;
  /** Por que não houve texto: o áudio foi barrado antes (ou depois) de falar com o provedor. */
  skipped?: 'curto' | 'silencio' | 'lixo';
};

export type TranscribeDeps = { fetch?: typeof fetch; apiKey?: string; model?: string };

/** Falha de provedor com a classe que importa para a resposta HTTP. */
export class TranscribeError extends Error {
  constructor(public kind: 'config' | 'limite' | 'provedor' | 'entrada', message: string) {
    super(message);
  }
}

type GroqSegment = { text?: string; avg_logprob?: number; no_speech_prob?: number; compression_ratio?: number };
type GroqVerbose = { text?: string; duration?: number; segments?: GroqSegment[] };

/** Mesma regra do Whisper original: descarta o trecho que parece silêncio E tem baixa confiança, ou repetitivo. */
export const segmentoSuspeito = (s: GroqSegment) => (
  ((s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -1) || (s.compression_ratio ?? 0) > 2.4
);

export async function transcribeAudio(input: TranscribeInput, deps: TranscribeDeps = {}): Promise<TranscribeResult> {
  const apiKey = deps.apiKey ?? process.env.GROQ_API_KEY ?? '';
  if (!apiKey) throw new TranscribeError('config', 'GROQ_API_KEY ausente');

  // Barra o silêncio antes de pagar: só dá para medir WAV PCM16 (é o que o ditado envia).
  const stats = /wav|wave/.test(input.mimeType) ? wavStats(input.audio, 0.008) : null;
  if (stats) {
    if (stats.durationS < 0.3) return { text: '', durationS: stats.durationS, skipped: 'curto' };
    if (stats.activeRatio < 0.05) return { text: '', durationS: stats.durationS, skipped: 'silencio' };
  }

  const form = new FormData();
  form.append('file', new Blob([input.audio as BlobPart], { type: input.mimeType }), `audio.${EXTENSAO[input.mimeType] ?? 'wav'}`);
  form.append('model', deps.model ?? process.env.GROQ_STT_MODEL ?? 'whisper-large-v3-turbo');
  form.append('language', input.language && /^[a-z]{2}$/.test(input.language) ? input.language : 'pt');
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');
  form.append('prompt', input.prompt ?? VOCAB_PROMPT);

  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(GROQ_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(VOICE_PROVIDER_TIMEOUT_MS),
    });
  } catch (error) {
    throw new TranscribeError('provedor', `rede/timeout: ${getSafeErrorMessage(error)}`);
  }

  if (response.status === 429) throw new TranscribeError('limite', 'Groq 429');
  if (response.status === 401 || response.status === 403) throw new TranscribeError('config', `Groq ${response.status}`);
  if (response.status === 400) throw new TranscribeError('entrada', 'Groq 400 (áudio não aceito)');
  if (!response.ok) throw new TranscribeError('provedor', `Groq ${response.status}`);

  let data:GroqVerbose;
  try {data=await response.json() as GroqVerbose;}
  catch {throw new TranscribeError('provedor','Resposta de transcrição inválida ou interrompida');}
  const kept = Array.isArray(data.segments) && data.segments.length
    ? data.segments.filter((s) => !segmentoSuspeito(s)).map((s) => s.text ?? '').join(' ')
    : data.text ?? '';
  const text = fixDomainWords(kept.replace(/\s+/g, ' ').trim());
  const durationS = typeof data.duration === 'number' ? data.duration : stats?.durationS ?? null;

  if (text && looksLikeSubtitleJunk(text)) return { text: '', durationS, skipped: 'lixo' };
  return { text, durationS };
}

const decodeBase64 = (value: string) => new Uint8Array(Buffer.from(value, 'base64'));

export async function handleTranscribeAudio(req: VercelRequest, res: VercelResponse, deps: TranscribeDeps = {}) {
  const start = performance.now();
  if (!tokenDeServicoValido(req)) {
    const permitido = await dentroDoLimite(ipDaRequisicao(req), limitePorHora(), 'stt');
    if (!permitido) return res.status(429).json({ message: 'Muitos áudios em pouco tempo. Tente de novo em alguns minutos.' });
  }

  const encoded = typeof req.body?.audio === 'string' ? req.body.audio : '';
  const mimeType = String(req.body?.mimeType ?? 'audio/wav').toLowerCase().split(';')[0].trim();
  if (!encoded) return res.status(400).json({ message: 'Áudio vazio.' });
  if (encoded.length > MAX_AUDIO_BASE64) return res.status(413).json({ message: 'Áudio longo demais. Fale em trechos menores.' });
  if (!MIME_PERMITIDOS.has(mimeType)) return res.status(415).json({ message: 'Formato de áudio não suportado.' });

  const audio = decodeBase64(encoded);
  if (audio.length === 0 || audio.length > MAX_AUDIO_BYTES) return res.status(413).json({ message: 'Áudio longo demais. Fale em trechos menores.' });

  const ready = performance.now();
  const timing = () => res.setHeader('Server-Timing', `guard;dur=${(ready-start).toFixed(1)}, provider;dur=${(performance.now()-ready).toFixed(1)}`);
  try {
    const result = await transcribeAudio({ audio, mimeType, language: typeof req.body?.language === 'string' ? req.body.language : 'pt' }, deps);
    timing();return res.status(200).json({ text: result.text, skipped: result.skipped ?? null });
  } catch (error) {
    timing();
    const kind = error instanceof TranscribeError ? error.kind : 'provedor';
    logServerError('[transcribe]', { kind, message: getSafeErrorMessage(error) });
    if (kind === 'config') return res.status(503).json({ message: 'A transcrição por voz não está disponível agora.' });
    if (kind === 'limite') return res.status(429).json({ message: 'Muitas solicitações no momento. Tente novamente em 1 minuto.' });
    if (kind === 'entrada') return res.status(422).json({ message: 'Não consegui ler esse áudio.' });
    return res.status(502).json({ message: 'Não consegui transcrever agora.' });
  }
}
