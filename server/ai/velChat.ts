import type { VercelRequest, VercelResponse } from '../http/vercelTypes.js';
import { dentroDoLimite, ipDaRequisicao, tokenDeServicoValido } from '../http/protection.js';
import { cleanPrompt, generateTextWithAI, type AiMessage } from './client.js';
import { getSafeErrorMessage } from './validation.js';
import { sanitizeVelEdits, sanitizeVelOpen, type VelEdit, type VelOpen } from '../../shared/velChatEdits.js';
import { noDashes } from '../../shared/velText.js';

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
Fale em português do Brasil, com tom simpático e direto, como uma pessoa conversando. Respostas curtas: no máximo 3 frases, sem listas, sem markdown.
NUNCA use travessão (—), meia-risca (–) nem hífen solto (" - ") como pontuação, nem em respostas nem em textos do currículo. Use vírgula, ponto ou "e".
Se a mensagem for só um cumprimento ou conversa ("tudo bem?", "oi"), responda com simpatia em uma frase e volte ao que o app está esperando.

O que você faz:
1. Edita o currículo da pessoa quando ela pede (ex.: "melhore meu resumo", "troque a cor para verde", "adicione inglês avançado", "coloque que trabalhei na Loja X como vendedora de 2020 a 2022").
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
  "suggestions": [ até 3 pedidos curtos (máx. 40 caracteres) que a pessoa pode tocar a seguir, escritos como se fosse ela falando ],
  "open": { card a abrir, veja abaixo } ou null
}
Se a sua resposta termina perguntando ou sugerindo preencher uma parte do currículo, "open" NÃO pode ser null.

Operações de edição permitidas (use só estas):
{"op":"set","field":"name|jobTitle|email|phone|address|age|maritalStatus|cnh|linkedin|summary","value":"..."}
  - maritalStatus: "Solteiro(a)", "Casado(a)", "Divorciado(a)" ou "Viúvo(a)"; cnh: "Não possuo", "A", "B", "A+B", "C", "D" ou "E"; age: só números.
{"op":"style","template":"classic|modern|minimalist","color":"#RRGGBB"}  (os dois campos são opcionais)
{"op":"skills","add":["..."],"remove":["..."]}
{"op":"language","language":"Inglês","level":"Básico|Avançado|Fluente"}  (com "remove":true para tirar)
  - level: só existem esses três níveis, não existe Intermediário. Se a pessoa pedir outro nível, diga quais são os três e pergunte qual combina mais, sem editar ainda.
{"op":"course_add","name":"...","institution":"...","year":"2023"}
{"op":"experience_update","id":"<id existente>","changes":{"jobTitle":"...","company":"...","location":"...","startDate":"...","endDate":"...","description":"..."}}
{"op":"experience_add","fields":{"jobTitle":"...","company":"...","location":"...","startDate":"...","endDate":"...","description":"..."}}
{"op":"education_update","id":"<id existente>","changes":{"degree":"...","institution":"...","startDate":"...","endDate":"..."}}
{"op":"education_add","fields":{"degree":"...","institution":"...","startDate":"...","endDate":"..."}}

Quando editar, diga em "reply" o que mudou, em poucas palavras.

Abrir um card do app (campo opcional "open" no JSON):
{"open": {"step": "exp|edu|courses|contact|address|age|marital|cnh|style|photo|langs|skills|summary|pay", "mode": "card|button", "label": "texto curto do botão", "new": true}}
- Cards: exp = experiências, edu = formação, courses = cursos, contact = telefone/e-mail/LinkedIn, address = endereço, age = idade, marital = estado civil, cnh = CNH, style = modelo e cor, photo = foto, langs = idiomas, skills = habilidades, summary = resumo, pay = pagar e baixar.
- "new": true só em exp ou edu, quando for para incluir um item novo.
- mode "card": abre na hora. Use quando a pessoa pede claramente para preencher, adicionar ou trocar algo que ela mesma precisa digitar ou escolher e ela NÃO te deu os dados (ex.: "quero colocar uma experiência", "vou mudar minha foto", "quero baixar"). Na resposta, diga algo como "Abri aqui para você".
- mode "button": botão para tocar. Use quando você sugere ou pergunta (ex.: "Quer me contar onde trabalhou?" com botão "Adicionar experiência"), ou depois de revisar e apontar o que falta (o botão leva ao item mais importante).
- Não use "open" quando a resposta for só conversa, quando você mesmo já fez a edição pedida, ou quando a pessoa já te deu os dados (edite em vez de abrir).
- Label curto, até 24 caracteres, começando com verbo quando couber ("Adicionar experiência", "Colocar telefone").`;

type ChatTurn = { role: 'user' | 'assistant'; text: string };

const toHistory = (raw: unknown): ChatTurn[] => (Array.isArray(raw) ? raw : [])
  .slice(-MAX_HISTORY)
  .map(item => {
    const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    return { role: r.role === 'user' ? 'user' : 'assistant', text: cleanPrompt(r.text, 800) } as ChatTurn;
  })
  .filter(t => t.text);

/** O que o app está esperando em cada etapa da conversa inicial, para a IA puxar de volta. */
const STEP_HINT: Record<string, string> = {
  name: 'O app está esperando o NOME COMPLETO da pessoa. Não edite o nome a partir desta mensagem; responda e peça o nome completo.',
  role: 'O app está esperando o CARGO que a pessoa busca. Não edite o cargo a partir desta mensagem; responda e pergunte o cargo.',
  start: 'O app está esperando a pessoa escolher como começar: do zero, importando um currículo ou pela Carteira de Trabalho Digital.',
};

export function buildVelChatMessages(message: string, history: ChatTurn[], resume: unknown, step: string): AiMessage[] {
  const resumeJson = JSON.stringify(resume ?? {}).slice(0, 12000);
  const hint = STEP_HINT[step] ? `\n${STEP_HINT[step]}` : '';
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'system', content: `Currículo atual da pessoa (JSON):\n${resumeJson}\n\nEtapa em que ela está no app: ${step || 'desconhecida'}.${hint}` },
    ...history.map(t => ({ role: t.role, content: t.text }) as AiMessage),
    { role: 'user', content: message },
  ];
}

export type VelChatResult = { reply: string; edits: VelEdit[]; suggestions: string[]; open: VelOpen | null };

/** Lê a resposta do modelo sem confiar no formato: JSON quebrado vira só texto, sem edição. */
export function parseVelChatReply(raw: string): VelChatResult {
  let data: Record<string, unknown> = {};
  try {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    data = JSON.parse(start >= 0 && end > start ? raw.slice(start, end + 1) : raw);
  } catch {
    return { reply: noDashes(cleanPrompt(raw, 800)), edits: [], suggestions: [], open: null };
  }
  const reply = noDashes(cleanPrompt(data.reply, 800));
  const suggestions = (Array.isArray(data.suggestions) ? data.suggestions : [])
    .map(s => noDashes(cleanPrompt(s, 48)))
    .filter(Boolean)
    .slice(0, 3);
  return { reply: reply || 'Pronto.', edits: sanitizeVelEdits(data.edits), suggestions, open: sanitizeVelOpen(data.open) };
}

/**
 * Reserva para quando o modelo pergunta sobre uma parte do currículo mas esquece o "open":
 * a última frase da resposta, se for pergunta, aponta o card certo como botão (nunca abre sozinho).
 */
const OPEN_BY_TOPIC: Array<[RegExp, Record<string, unknown>]> = [
  [/trabalh|experi[eê]ncia|emprego|empresa/i, { step: 'exp', new: true, label: 'Adicionar experiência' }],
  [/estud|forma[cç][aã]o|escola|faculdade/i, { step: 'edu', label: 'Formação' }],
  [/curso/i, { step: 'courses', label: 'Adicionar curso' }],
  [/telefone|whats|e-?mail|contato|linkedin/i, { step: 'contact', label: 'Colocar contato' }],
  [/resumo|sobre voc[eê]/i, { step: 'summary', label: 'Escrever resumo' }],
  [/habilidade/i, { step: 'skills', label: 'Escolher habilidades' }],
  [/idioma|ingl[eê]s|espanhol/i, { step: 'langs', label: 'Adicionar idioma' }],
  [/foto/i, { step: 'photo', label: 'Colocar foto' }],
];

export function inferVelOpen(result: VelChatResult): VelChatResult {
  if (result.open || result.edits.length) return result;
  // Disse que abriu mas não mandou o card: abre pelo assunto da resposta.
  if (/\babri\b/i.test(result.reply)) {
    const hit = OPEN_BY_TOPIC.find(([re]) => re.test(result.reply));
    if (hit) return { ...result, open: sanitizeVelOpen({ ...hit[1], mode: 'card' }) };
  }
  const last = result.reply.split(/(?<=[.!])\s+/).pop() || '';
  if (!last.trim().endsWith('?')) return result;
  const hit = OPEN_BY_TOPIC.find(([re]) => re.test(last));
  return hit ? { ...result, open: sanitizeVelOpen({ ...hit[1], mode: 'button' }) } : result;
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
    return res.status(200).json(inferVelOpen(parseVelChatReply(raw)));
  } catch (error: any) {
    console.error('[vel-chat]', { message: getSafeErrorMessage(error) });
    return res.status(error?.message === 'RESOURCE_EXHAUSTED' ? 429 : 502).json({
      message: error?.message === 'RESOURCE_EXHAUSTED'
        ? 'Muitas solicitações no momento. Tente novamente em 1 minuto.'
        : 'Não consegui responder agora.',
    });
  }
}
