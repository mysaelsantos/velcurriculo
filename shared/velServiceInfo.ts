import { BASE_PRICE_LABEL } from './paymentPricing.js';
import { resolveVelGreetingReply } from './velConversation.js';
import { resolveBackstageReply } from './velBackstageReplies.js';

export const VEL_PRICE_REPLY = `Custa ${BASE_PRICE_LABEL}, em um pagamento único por Pix para o currículo de uma pessoa. Você pode atualizar o próprio currículo e baixar novas versões em PDF, Word e PNG sem pagar novamente. Para outra pessoa, é necessário um novo pagamento.`;
export const VEL_VISUAL_REACTION_RULE = 'As reações visuais anexadas ao chat são responsabilidade da interface. Não anuncie essas imagens nem comente espontaneamente sobre os GIFs, figurinhas ou stickers anexados à resposta. Só explique essas reações se a pessoa perguntar sobre elas. Essa regra não restringe fatos do currículo nem dúvidas profissionais sobre criação de GIFs, figurinhas ou stickers.';
export const VEL_GIF_INFO = `${VEL_VISUAL_REACTION_RULE} O chat da Vel exibe GIFs animados automaticamente junto de algumas respostas. Você não escolhe ou envia arquivos GIF pelo JSON da resposta. Não diga que o chat não envia ou não suporta GIFs; responda de forma simples e natural, por exemplo: Mando sim 😬 De vez em quando aparece uma figurinha por aqui. Não prometa um GIF específico nem pesquisa, criação, upload ou envio de GIFs externos. Não informe a quantidade de GIFs disponíveis. Explique o funcionamento automático apenas se perguntarem como funciona.`;
export const VEL_GIF_REPLY = 'Mando sim 😬 De vez em quando aparece uma figurinha por aqui.';
export const VEL_DISCOUNT_REPLY = 'Se você tiver um cupom, informe o código para validar 😊 Se for aprovado, o desconto será aplicado no pagamento.';

// Whole-message grammar: conversational particles may surround the request,
// but a second subject or edit must continue through the interpretation engine.
export function resolveVelDiscountReply(message: string): string | null {
  let text = message.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 8; i++) {
    const before = text;
    text = text.replace(/^[\s,.!?…]+|[\s,.!?…]+$/g, '')
      .replace(/^(?:oi|ola|ei|bom dia|boa tarde|boa noite|vel|por favor|por gentileza)[, ]+/, '')
      .replace(/(?:[, ]+(?:ai|aqui|pra mim|para mim|por favor|por gentileza|vai|ne|filho|filha|amigo|amiga|moco|moca|chefe|patrao|patroa|querido|querida|vel|kk+|rs+)|\s*[😊😅😂🤣🙏])+$/u, '').trim();
    if (text === before) break;
  }
  const discount = /^(?:(?:(?:voce )?(?:pode|poderia|consegue|conseguiria)|da (?:pra|para)|tem como) )?(?:(?:(?:me )?(?:da|dar|faz|fazer|arruma|arrumar|concede|conceder|oferece|oferecer)|quero|(?:voce )?(?:tem|teria)|tenho|gostaria de|preciso de|rola|e o|mais|algum|um) )?(?:(?:um|mais|algum) )?(?:descont(?:o|inho)|cupom(?: de desconto)?)(?: (?:no|para o|pro|do) (?:curriculo|download|pdf|word|png|servico))?$/;
  const cheaper = /^(?:(?:voce )?(?:pode|poderia|consegue|conseguiria) (?:ser|ficar|fazer)|tem como (?:ser|ficar|fazer)|da (?:pra|para) (?:ser|ficar|fazer)|faz|fazer) (?:um pouco )?mais barato$/;
  const couponHelp = /^(?:como (?:eu )?(?:uso|usar|aplico|aplicar|utilizo|utilizar)|qual (?:e )?(?:o|um)) (?:um |o )?cupom(?: de desconto)?$/;
  return discount.test(text) || cheaper.test(text) || couponHelp.test(text) ? VEL_DISCOUNT_REPLY : null;
}

/** Separate an explicit service request from edits, preserving quoted values. */
export function splitVelDiscountMessage(message: string): string[] {
  if (resolveVelDiscountReply(message)) return [message];
  const boundaries: Array<{start: number; end: number}> = [];
  const separator = /[.!?;]\s+(?:(?:e|mas)\s+)?|\n+|\s+(?:e(?: depois)?|mas)\s+|,\s*(?:(?:e|mas)\s+)?/giu;
  let quote = '', cursor = 0;
  for (const match of message.matchAll(separator)) {
    const at = match.index!;
    for (let i = cursor; i < at; i++) {
      const c = message[i];
      if (quote && c === quote && message[i - 1] !== '\\') quote = '';
      else if (!quote && (c === '"' || c === '“' || c === '‘' || c === "'" && (i === 0 || /[\s:=]/.test(message[i - 1])))) quote = c === '“' ? '”' : c === '‘' ? '’' : c;
    }
    cursor = at + match[0].length;
    if (!quote) boundaries.push({start: at, end: cursor});
  }
  // Prefer the longest service prefix, keeping "aí, filho" together.
  for (const {start, end} of boundaries.reverse()) {
    const left = message.slice(0, start).trim(), right = message.slice(end).trim();
    if (left && right && (resolveVelDiscountReply(left) || resolveVelDiscountReply(right))) {
      return [...splitVelDiscountMessage(left), ...splitVelDiscountMessage(right)];
    }
  }
  return [message];
}
const GIF_QUESTIONS = new Set([
  'voce envia gifs', 'voce manda gifs', 'voce usa gifs', 'voce tem gifs',
  'voce consegue enviar gifs', 'voce pode enviar gifs', 'voce pode mandar gifs',
  'voce envia gif', 'voce manda gif', 'voce envia figurinhas', 'voce manda figurinhas',
  'voce usa figurinhas', 'voce tem figurinhas', 'o chat envia gifs', 'o chat tem gifs',
  'como funcionam os gifs', 'como funcionam as figurinhas', 'quais gifs voce tem',
  'quais gifs voce usa', 'quais figurinhas voce tem',
]);

const PRICE_QUESTIONS = new Set([
  'qual o preco', 'qual e o preco', 'qual o valor', 'qual e o valor',
  'qual o custo', 'qual e o custo', 'quanto custa', 'quanto e',
  'quanto vou pagar', 'quanto eu vou pagar', 'quanto tenho que pagar',
  'quanto eu tenho que pagar', 'quanto preciso pagar', 'quanto devo pagar',
]);

// Match the whole question. An unknown subject or a second request stays in the
// interpretation/conversation flow, so a price answer cannot swallow an edit.
const SERVICE_SUBJECT = / (?:do |de |para |pra )?(?:(?:o |um |meu |esse |este )?curriculo(?: em (?:pdf|word|png|docx))?|velcurriculo|(?:o |esse |este )?servico|(?:o )?download(?: do curriculo)?|baixar(?: (?:o |meu )?curriculo)?(?: em)?(?: (?:pdf|word|png|docx))?|(?:o )?(?:pdf|word|png|docx))$/;

export function resolveVelServiceReply(message: string): string | null {
  const backstage = resolveBackstageReply(message);
  if (backstage) return backstage;
  const greeting = resolveVelGreetingReply(message);
  if (greeting) return greeting;
  const discount = resolveVelDiscountReply(message);
  if (discount) return discount;
  const text = message.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim()
    .replace(/^(?:oi|ola|bom dia|boa tarde|boa noite)[,!]?\s+/, '')
    .replace(/^por favor,?\s+/, '')
    .replace(/[.!?…]+$/, '').trim()
    .replace(/,? por favor$/, '');
  if (GIF_QUESTIONS.has(text)) return VEL_GIF_REPLY;
  const question = text.replace(SERVICE_SUBJECT, '');
  return PRICE_QUESTIONS.has(question) ? VEL_PRICE_REPLY : null;
}
