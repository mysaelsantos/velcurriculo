export type AiMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

export type GenerateTextOptions = {
  messages: AiMessage[];
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  responseFormat?: 'text' | 'json_object';
  thinking?: 'enabled' | 'disabled';
};

type GeminiContentPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

type GeminiPayload = {
  contents: Array<{
    role?: 'user' | 'model';
    parts: GeminiContentPart[];
  }>;
  generationConfig?: {
    temperature?: number;
    topK?: number;
    topP?: number;
    maxOutputTokens?: number;
    responseMimeType?: string;
  };
};

const DEEPSEEK_BASE_URL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-v4-pro';

/**
 * A SubQ (api.subq.ai) fala o mesmo protocolo, mas recusa com 400 qualquer `temperature`
 * diferente de 1 ("Unsupported value: 'temperature' must be 1"). Com ela, o campo nao vai:
 * ausente vale o padrao do provedor. Os demais campos (top_p, response_format, thinking) ela
 * aceita ou ignora — medido em 06/12/2026 com subq-savant-1.4.
 */
export const provedorTemTemperaturaFixa = (baseUrl: string) => {
  try {
    return /(^|\.)subq\.ai$/i.test(new URL(baseUrl).hostname);
  } catch {
    return false;
  }
};
const OMITIR_TEMPERATURA = provedorTemTemperaturaFixa(DEEPSEEK_BASE_URL);
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Falha de provedor/rede e uma coisa; falha de conteudo e outra.
 *
 * Sem esta marca, uma indisponibilidade do provedor chegava ao handler como erro qualquer e
 * o usuario recebia "envie um PDF mais legivel" — ou um 500 generico — por um arquivo
 * perfeito. O prefixo viaja na mensagem e o handler responde 5xx com texto de servico.
 */
const PROVIDER_FAILURE_PREFIX = 'AI_PROVIDER_FAILED';

export const isProviderFailure = (message: string) => message.startsWith(PROVIDER_FAILURE_PREFIX);

const providerFailure = (detalhe: string) => new Error(`${PROVIDER_FAILURE_PREFIX}: ${detalhe}`);

/**
 * 429 e 5xx sao transitorios por natureza ("high demand", instabilidade do provedor) e vale
 * repetir com espera. Antes so o 429 era repetido: um 503 momentaneo do Gemini derrubava a
 * importacao inteira na primeira tentativa.
 */
const deveTentarDeNovo = (status: number) => status === 429 || status >= 500;

/**
 * Teto de tempo do conjunto de chamadas de uma importacao.
 *
 * Existe porque repetir tem custo: sem prazo, tres tentativas de OCR com espera de 2s e 4s
 * mais tres extracoes passam facil dos `maxDuration` da funcao na Vercel, e o usuario recebe
 * um 504 sem corpo JSON — pior que um erro limpo, porque a interface nao tem o que mostrar.
 * Com o prazo, a ultima tentativa comeca apenas se couber no orcamento, e o pior caso vira
 * uma resposta 5xx legivel.
 */
export const AI_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Quanto tempo a chamada pode durar: o menor entre o teto por requisicao e o que sobra do
 * orcamento. Nunca menos de 2s, para nao abortar uma chamada que ja ia responder.
 */
export const timeoutDaChamada = (prazo?: number, agora = Date.now()) => (
  prazo === undefined
    ? AI_REQUEST_TIMEOUT_MS
    : Math.max(2_000, Math.min(AI_REQUEST_TIMEOUT_MS, prazo - agora))
);

/** Dá para iniciar outra tentativa sem estourar o prazo? */
const cabeOutraTentativa = (prazo?: number) => (
  prazo === undefined || Date.now() + AI_REQUEST_TIMEOUT_MS <= prazo
);

/**
 * Executa a requisicao convertendo falha de TRANSPORTE em falha de provedor.
 *
 * O `fetch` que lanca — rede caiu, DNS, timeout do `AbortSignal` — escapava sem marca e
 * chegava ao handler como erro qualquer: o usuario via 500 generico (ou, antes, 422 culpando
 * o arquivo) por uma indisponibilidade nossa. Medido: o timeout de 18s abortou um OCR lento e
 * a resposta saiu 500 com "The operation was aborted due to timeout".
 */
const buscarComMarcacao = async (url: string, init: RequestInit): Promise<Response> => {
  try {
    return await fetch(url, init);
  } catch (error) {
    const detalhe = error instanceof Error ? error.message : String(error);
    throw providerFailure(`falha de transporte: ${detalhe}`);
  }
};

export function cleanPrompt(value: unknown, maxLength: number) {
  return String(value || '')
    .slice(0, maxLength)
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, '')
    .replace(/"""/g, "'''")
    .trim();
}

const parseProviderError = async (response: Response) => {
  const body: any = await response.json().catch(() => ({}));
  return body?.error?.message || body?.message || response.statusText;
};

const isGeminiKeyRestrictionError = (message: string) => (
  /unrestricted keys|restrict your key|temporary service disruptions/i.test(message)
);

export async function generateTextWithAI(options: GenerateTextOptions, maxTries = 3, prazo?: number) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error('DEEPSEEK_API_KEY missing.');

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxTries; attempt += 1) {
    let response: Response;
    try {
      response = await buscarComMarcacao(`${DEEPSEEK_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        // O sinal aborta a requisicao que ficar pendurada: sem ele, uma conexao travada
        // consome o orcamento inteiro e a funcao morre no teto da plataforma.
        signal: AbortSignal.timeout(timeoutDaChamada(prazo)),
        body: JSON.stringify({
          model: DEEPSEEK_MODEL,
          messages: options.messages,
          temperature: OMITIR_TEMPERATURA ? undefined : options.temperature,
          top_p: options.topP,
          max_tokens: options.maxTokens,
          response_format: options.responseFormat === 'json_object' ? { type: 'json_object' } : undefined,
          thinking: { type: options.thinking || 'disabled' },
          stream: false,
        }),
      });
    } catch (error) {
      lastError = error as Error;
      if (attempt === maxTries - 1 || !cabeOutraTentativa(prazo)) break;
      await wait(Math.pow(2, attempt + 1) * 1000);
      continue;
    }

    if (response.ok) {
      const result: any = await response.json();
      const content = result?.choices?.[0]?.message?.content;
      if (typeof content === 'string' && content.trim()) return content.trim();
      throw providerFailure('A IA retornou uma resposta vazia.');
    }

    const message = await parseProviderError(response);
    lastError = response.status === 429
      ? new Error('RESOURCE_EXHAUSTED')
      : providerFailure(`${response.status}: ${message}`);

    if (!deveTentarDeNovo(response.status) || attempt === maxTries - 1 || !cabeOutraTentativa(prazo)) break;
    await wait(Math.pow(2, attempt + 1) * 1000);
  }

  throw lastError || new Error('Falha ao contactar a API.');
}

export async function generateVisionWithGemini(payload: GeminiPayload, maxTries = 3, prazo?: number) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('VISION_MODEL_MISSING');
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxTries; attempt += 1) {
    let response: Response;
    try {
      response = await buscarComMarcacao(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(timeoutDaChamada(prazo)),
        body: JSON.stringify(payload),
      });
    } catch (error) {
      lastError = error as Error;
      if (attempt === maxTries - 1 || !cabeOutraTentativa(prazo)) break;
      await wait(Math.pow(2, attempt + 1) * 1000);
      continue;
    }

    if (response.ok) return response.json();

    const message = await parseProviderError(response);
    if (isGeminiKeyRestrictionError(message)) {
      lastError = new Error('VISION_KEY_RESTRICTION_REQUIRED');
      break;
    }
    lastError = response.status === 429
      ? new Error('RESOURCE_EXHAUSTED')
      : providerFailure(`${response.status}: ${message}`);

    if (!deveTentarDeNovo(response.status) || attempt === maxTries - 1 || !cabeOutraTentativa(prazo)) break;
    await wait(Math.pow(2, attempt + 1) * 1000);
  }

  throw lastError || new Error('Falha ao contactar a API visual.');
}
