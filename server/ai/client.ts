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
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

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

export async function generateTextWithAI(options: GenerateTextOptions, maxTries = 3) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error('DEEPSEEK_API_KEY missing.');

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxTries; attempt += 1) {
    const response = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        messages: options.messages,
        temperature: options.temperature,
        top_p: options.topP,
        max_tokens: options.maxTokens,
        response_format: options.responseFormat === 'json_object' ? { type: 'json_object' } : undefined,
        thinking: { type: options.thinking || 'disabled' },
        stream: false,
      }),
    });

    if (response.ok) {
      const result: any = await response.json();
      const content = result?.choices?.[0]?.message?.content;
      if (typeof content === 'string' && content.trim()) return content.trim();
      throw new Error('A IA retornou uma resposta vazia.');
    }

    const message = await parseProviderError(response);
    lastError = new Error(response.status === 429 ? 'RESOURCE_EXHAUSTED' : message);

    if (response.status !== 429 || attempt === maxTries - 1) break;
    await wait(Math.pow(2, attempt + 1) * 1000);
  }

  throw lastError || new Error('Falha ao contactar a API.');
}

export async function generateVisionWithGemini(payload: GeminiPayload, maxTries = 3) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('VISION_MODEL_MISSING');
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxTries; attempt += 1) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (response.ok) return response.json();

    const message = await parseProviderError(response);
    if (isGeminiKeyRestrictionError(message)) {
      lastError = new Error('VISION_KEY_RESTRICTION_REQUIRED');
      break;
    }
    lastError = new Error(response.status === 429 ? 'RESOURCE_EXHAUSTED' : message);

    if (response.status !== 429 || attempt === maxTries - 1) break;
    await wait(Math.pow(2, attempt + 1) * 1000);
  }

  throw lastError || new Error('Falha ao contactar a API visual.');
}
