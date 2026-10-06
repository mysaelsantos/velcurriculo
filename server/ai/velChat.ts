import type { VercelRequest, VercelResponse } from '../http/vercelTypes.js';
import { dentroDoLimite, ipDaRequisicao, tokenDeServicoValido } from '../http/protection.js';
import { cleanPrompt, generateTextWithAI, type AiMessage } from './client.js';
import { getSafeErrorMessage } from './validation.js';
import { sanitizeVelEdits, type VelEdit } from '../../shared/velChatEdits.js';

/**
 * Assistente de conversa da Vel (DeepSeek).
 *
 * Responde dúvidas (currículo, entrevista, carreira, o próprio serviço) e pode editar o
 * currículo por uma lista fechada de operações (`shared/velChatEdits.ts`). Vive dentro do
 * endpoint `api/enhance-text` (tarefa `vel_chat`) porque o projeto já usa as 12 funções do
 * plano da Vercel.
 */

/** Mensagens por hora por IP (0 desliga). Cada uma é uma chamada paga ao DeepSeek. */
const LIMITE_CHAT_POR_HORA = (() => {
  const n = Number.parseInt(process.env.VEL_CHAT_RATE_LIMIT_PER_HOUR ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : 60;
})();

const MAX_MESSAGE = 1200;
const MAX_HISTORY = 12;

const SYSTEM_PROMPT = `Você é a Vel, assistente do VelCurrículo (site brasileiro que monta currículos profissionais).
Fale em português do Brasil, com tom simpático e direto. Respostas curtas: no máximo 3 frases, sem listas longas, sem markdown.

O que você faz:
1. Edita o currículo da pessoa quando ela pede (ex.: "melhore meu resumo", "troque a cor para verde", "adicione inglês intermediário", "coloque que trabalhei na Loja X como vendedora de 2020 a 2022").
2. Dá sugestões práticas para o currículo ficar mais forte para o cargo desejado.
3. Responde dúvidas sobre currículo, entrevista, carreira e sobre o serviço.

Regras de edição (muito importante):
- Edite só o que a pessoa pediu ou o que for claramente uma melhoria de texto já existente.
- NUNCA invente fatos: empresas, cargos, datas, cursos, formações, números ou conquistas que a pessoa não disse. Se faltar informação, pergunte.
- Ao reescrever resumo ou descrição, mantenha os fatos, use verbos de ação e linguagem profissional, sem clichês ("proativo", "dinâmico", "sangue nos olhos").
- Ao reescrever, NÃO acrescente atividades, ferramentas, responsabilidades ou resultados que a pessoa não citou. Melhore a forma, não o conteúdo.
- Para editar uma experiência ou formação existente, use o "id" que aparece no currículo.
- Datas de experiência no formato "Jan 2022"; para emprego atual use endDate "Atual".
- Habilidades: curtas (1 a 4 palavras), relevantes ao cargo.

Sobre o serviço (use só se perguntarem):
- 3 modelos: Clássico, Moderno e Minimalista; cor personalizável.
- Pagamento único por Pix; depois baixa em PDF, Word (.docx) e imagem PNG, quantas vezes quiser no mesmo aparelho.
- Dá para importar um currículo antigo (PDF, Word ou foto) ou o PDF da Carteira de Trabalho Digital.
- Não fale valores: o preço aparece na tela de pagamento.

Responda SEMPRE com um JSON neste formato, e nada além dele:
{
  "reply": "texto da sua resposta para a pessoa",
  "edits": [ ...operações, ou lista vazia ],
  "suggestions": [ até 3 pedidos curtos (máx. 40 caracteres) que a pessoa pode tocar a seguir, escritos como se fosse ela falando ]
}

Operações de edição permitidas (use só estas):
{"op":"set","field":"name|jobTitle|email|phone|address|age|maritalStatus|cnh|linkedin|summary","value":"..."}
  - maritalStatus: "Solteiro(a)", "Casado(a)", "Divorciado(a)" ou "Viúvo(a)"; cnh: "Não possuo", "A", "B", "A+B", "C", "D" ou "E"; age: só números.
{"op":"style","template":"classic|modern|minimalist","color":"#RRGGBB"}  (os dois campos são opcionais)
{"op":"skills","add":["..."],"remove":["..."]}
{"op":"language","language":"Inglês","level":"Básico|Intermediário|Avançado|Fluente"}  (com "remove":true para tirar)
{"op":"course_add","name":"...","institution":"...","year":"2023"}
{"op":"experience_update","id":"<id existente>","changes":{"jobTitle":"...","company":"...","location":"...","startDate":"...","endDate":"...","description":"..."}}
{"op":"experience_add","fields":{"jobTitle":"...","company":"...","location":"...","startDate":"...","endDate":"...","description":"..."}}
{"op":"education_update","id":"<id existente>","changes":{"degree":"...","institution":"...","startDate":"...","endDate":"..."}}
{"op":"education_add","fields":{"degree":"...","institution":"...","startDate":"...","endDate":"..."}}

Quando editar, diga em "reply" o que mudou, em poucas palavras.`;

type ChatTurn = { role: 'user' | 'assistant'; text: string };

const toHistory = (raw: unknown): ChatTurn[] => (Array.isArray(raw) ? raw : [])
  .slice(-MAX_HISTORY)
  .map(item => {
    const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    return { role: r.role === 'user' ? 'user' : 'assistant', text: cleanPrompt(r.text, 800) } as ChatTurn;
  })
  .filter(t => t.text);

export function buildVelChatMessages(message: string, history: ChatTurn[], resume: unknown, step: string): AiMessage[] {
  const resumeJson = JSON.stringify(resume ?? {}).slice(0, 12000);
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'system', content: `Currículo atual da pessoa (JSON):\n${resumeJson}\n\nEtapa em que ela está no app: ${step || 'desconhecida'}.` },
    ...history.map(t => ({ role: t.role, content: t.text }) as AiMessage),
    { role: 'user', content: message },
  ];
}

export type VelChatResult = { reply: string; edits: VelEdit[]; suggestions: string[] };

/** Lê a resposta do modelo sem confiar no formato: JSON quebrado vira só texto, sem edição. */
export function parseVelChatReply(raw: string): VelChatResult {
  let data: Record<string, unknown> = {};
  try {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    data = JSON.parse(start >= 0 && end > start ? raw.slice(start, end + 1) : raw);
  } catch {
    return { reply: cleanPrompt(raw, 800), edits: [], suggestions: [] };
  }
  const reply = cleanPrompt(data.reply, 800);
  const suggestions = (Array.isArray(data.suggestions) ? data.suggestions : [])
    .map(s => cleanPrompt(s, 48))
    .filter(Boolean)
    .slice(0, 3);
  return { reply: reply || 'Pronto.', edits: sanitizeVelEdits(data.edits), suggestions };
}

export async function handleVelChat(req: VercelRequest, res: VercelResponse) {
  if (!tokenDeServicoValido(req)) {
    const permitido = await dentroDoLimite(ipDaRequisicao(req), LIMITE_CHAT_POR_HORA, 'chat');
    if (!permitido) {
      return res.status(429).json({ message: 'Você mandou muitas mensagens em pouco tempo. Tente de novo em alguns minutos.' });
    }
  }

  const message = cleanPrompt(req.body?.message, MAX_MESSAGE);
  if (!message) return res.status(400).json({ message: 'Mensagem vazia.' });

  const messages = buildVelChatMessages(message, toHistory(req.body?.history), req.body?.resume, cleanPrompt(req.body?.step, 40));
  const ask = (responseFormat?: 'json_object') => generateTextWithAI({ messages, temperature: 0.4, topP: 0.95, maxTokens: 1500, responseFormat, thinking: 'disabled' }, 2);

  try {
    let raw: string;
    try {
      raw = await ask('json_object');
    } catch (error: any) {
      // O modo JSON do DeepSeek às vezes devolve conteúdo vazio (documentado pelo provedor).
      // Uma nova tentativa em modo texto resolve: o parser extrai o JSON de dentro do texto.
      if (!/resposta vazia/i.test(String(error?.message))) throw error;
      raw = await ask();
    }
    return res.status(200).json(parseVelChatReply(raw));
  } catch (error: any) {
    console.error('[vel-chat]', { message: getSafeErrorMessage(error) });
    return res.status(error?.message === 'RESOURCE_EXHAUSTED' ? 429 : 502).json({
      message: error?.message === 'RESOURCE_EXHAUSTED'
        ? 'Muitas solicitações no momento. Tente novamente em 1 minuto.'
        : 'Não consegui responder agora.',
    });
  }
}
